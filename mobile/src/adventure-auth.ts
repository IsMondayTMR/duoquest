import type { SupabaseClient } from '@supabase/supabase-js';
import { AdventureApiError } from './adventure-api.ts';
import type { SignupVerification } from './signup-verification.ts';

type AdventureAuth = Pick<SupabaseClient['auth'], 'getSession' | 'signInAnonymously'>;
type RetryStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};
type IdentityOptions = {
  now?: () => number;
  retryStore?: { storage: RetryStorage; namespace: string };
  verification?: SignupVerification;
};

// Local pacing for explicit sign-up retries only. The server decides when
// to accept new sign-ups, and the SDK error does not give us that time.
const SIGNUP_PAUSE_MS = 60_000;

// Supabase can return an Auth error or reject the request. Only expose known
// codes to the UI, never the server message or a guessed retry countdown.
function loginError(error: unknown, fallback: 'AUTH_ERROR' | 'AUTH_UNAVAILABLE') {
  if (error && typeof error === 'object') {
    const code = 'code' in error ? error.code : undefined;
    if (code === 'over_request_rate_limit' || ('status' in error && error.status === 429)) {
      return new AdventureApiError('AUTH_RATE_LIMITED');
    }
    if (code === 'captcha_failed') return new AdventureApiError('AUTH_CAPTCHA_FAILED');
    if (code === 'anonymous_provider_disabled') return new AdventureApiError('ANONYMOUS_DISABLED');
  }
  return new AdventureApiError(fallback);
}

export function createAdventureIdentity(auth: AdventureAuth, { now = Date.now, retryStore, verification }: IdentityOptions = {}) {
  let pendingStart: Promise<string | null> | null = null;
  let retryAt = 0;
  let loaded: Promise<void> | undefined;
  const key = 'duoquest-signup-retry-v1-' + retryStore?.namespace;

  function signupWaitSeconds() {
    const remaining = retryAt - now();
    return remaining > 0 && remaining <= SIGNUP_PAUSE_MS ? Math.ceil(remaining / 1000) : 0;
  }

  async function readDeadline() {
    if (!retryStore) return;
    try {
      const raw = await retryStore.storage.getItem(key);
      if (raw && /^\d{1,16}$/.test(raw)) {
        retryAt = Number(raw);
        if (!signupWaitSeconds()) retryAt = 0;
      }
    } catch {
      // An unavailable local preference must not prevent session recovery.
    }
  }

  async function signupFailed(error: unknown): Promise<never> {
    const safe = loginError(error, 'AUTH_UNAVAILABLE');
    if (safe.code === 'AUTH_RATE_LIMITED') {
      retryAt = now() + SIGNUP_PAUSE_MS;
      try {
        await retryStore?.storage.setItem(key, String(retryAt));
      } catch {
        // Keep enforcing the in-memory deadline even if persistence fails.
      }
    }
    throw safe;
  }

  // A failed session read must never be treated as permission to sign up.
  async function cachedUser(): Promise<string | null> {
    await (loaded ??= readDeadline());
    try {
      const { data, error } = await auth.getSession();
      if (error) throw error;
      return data.session?.user.id ?? null;
    } catch (error) {
      throw loginError(error, 'AUTH_ERROR');
    }
  }

  async function connect(canSignUp: () => boolean): Promise<string | null> {
    const checkActive = verification?.begin();
    const cached = await cachedUser();
    if (cached) return cached;
    // Closing the sheet can revoke a pending signup even without a CAPTCHA.
    // An existing session can still be restored. Never discard an SDK request
    // after it was sent, since it may already have created a guest.
    if (!canSignUp()) return null;
    if (signupWaitSeconds()) throw new AdventureApiError('AUTH_RATE_LIMITED');
    let captchaToken: string | undefined;
    if (verification) {
      checkActive?.();
      captchaToken = await verification.request();
      // A different login may have completed while the challenge was visible.
      const restored = await cachedUser();
      if (restored) return restored;
      if (!canSignUp()) return null;
      checkActive?.();
    }
    let response;
    try {
      response = await auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined);
    } catch (error) {
      return signupFailed(error);
    }
    const { data, error } = response;
    if (error || !data.user?.id || data.session?.user.id !== data.user.id) {
      return signupFailed(error);
    }
    return data.user.id;
  }

  // Only the explicit start action can reach sign-up. Share the in-flight
  // request across taps and allow a later manual retry after any failure.
  function startUser(canSignUp: () => boolean = () => true): Promise<string | null> {
    if (pendingStart) return pendingStart;
    const task = connect(canSignUp);
    pendingStart = task;
    const clear = () => { if (pendingStart === task) pendingStart = null; };
    void task.then(clear, clear);
    return task;
  }

  return { cachedUser, startUser, signupWaitSeconds, verification };
}
