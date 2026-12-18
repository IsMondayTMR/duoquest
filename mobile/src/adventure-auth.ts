import type { SupabaseClient } from '@supabase/supabase-js';
import { AdventureApiError } from './adventure-api.ts';

type AdventureAuth = Pick<SupabaseClient['auth'], 'getSession' | 'signInAnonymously'>;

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

export function createAdventureIdentity(auth: AdventureAuth) {
  let pendingStart: Promise<string> | null = null;

  // A failed session read must never be treated as permission to sign up.
  async function cachedUser(): Promise<string | null> {
    try {
      const { data, error } = await auth.getSession();
      if (error) throw error;
      return data.session?.user.id ?? null;
    } catch (error) {
      throw loginError(error, 'AUTH_ERROR');
    }
  }

  async function connect(): Promise<string> {
    const cached = await cachedUser();
    if (cached) return cached;
    let response;
    try {
      response = await auth.signInAnonymously();
    } catch (error) {
      throw loginError(error, 'AUTH_UNAVAILABLE');
    }
    const { data, error } = response;
    if (error || !data.user?.id || data.session?.user.id !== data.user.id) {
      throw loginError(error, 'AUTH_UNAVAILABLE');
    }
    return data.user.id;
  }

  // Only the explicit start action can reach sign-up. Share the in-flight
  // request across taps and allow a later manual retry after any failure.
  function startUser(): Promise<string> {
    if (pendingStart) return pendingStart;
    const task = connect();
    pendingStart = task;
    const clear = () => { if (pendingStart === task) pendingStart = null; };
    void task.then(clear, clear);
    return task;
  }

  return { cachedUser, startUser };
}
