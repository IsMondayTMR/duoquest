import { AdventureApiError } from './adventure-api.ts';

export type SignupChallenge = Readonly<{
  uri: string;
  allowNavigation: (url: string, topFrame?: boolean) => boolean;
  receive: (source: string, data: string) => void;
  fail: () => void;
}>;

// Use a dedicated HTTPS page controlled by the project. No credentials,
// custom schemes, redirects, parameters, local hosts or IP addresses.
function verificationPage(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || (url.origin !== value && url.origin + url.pathname !== value) ||
        url.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname) ||
        /\.(localhost|local)$/.test(url.hostname) ||
        !/^\/[A-Za-z0-9_./-]*$/.test(url.pathname)) return null;
    return url;
  } catch {
    return null;
  }
}

const MAX_WAIT_MS = 180_000;

export function createSignupVerification(raw: string | undefined, newId: () => string,
  isForeground: () => boolean, now = Date.now) {
  if (!raw?.trim()) return undefined;
  const page = verificationPage(raw.trim());
  let display: ((challenge: SignupChallenge | null) => void) | undefined;
  let cancelPending: (() => void) | undefined;
  let generation = 0;

  function cancel() {
    generation++;
    cancelPending?.();
  }

  // A quick reopen or return from the background cannot revive an earlier
  // sign-up, even if it was reading the session when the sheet closed.
  function begin() {
    const version = generation;
    return () => {
      if (version !== generation || !display || !isForeground()) {
        throw new AdventureApiError('AUTH_VERIFICATION_CANCELLED');
      }
    };
  }

  function attach(show: NonNullable<typeof display>) {
    display = show;
    return () => {
      if (display !== show) return;
      display = undefined;
      cancel();
    };
  }

  // Only the visible sign-up sheet can receive a challenge. Never retain the
  // response in React state, storage, a URL, or a retry queue.
  async function request() {
    if (!page) throw new AdventureApiError('AUTH_VERIFICATION_CONFIG');
    if (!display || !isForeground() || cancelPending) throw new AdventureApiError('AUTH_VERIFICATION_CANCELLED');
    const show = display;
    const id = newId();
    const uri = page.href + '#' + id;
    const started = now();
    return new Promise<string>((resolve, reject) => {
      function finish(token?: string, cancelled = false) {
        if (cancelPending !== abort) return;
        cancelPending = undefined;
        clearTimeout(timer);
        display?.(null);
        if (cancelled || !isForeground()) reject(new AdventureApiError('AUTH_VERIFICATION_CANCELLED'));
        else if (!token || now() < started || now() - started >= MAX_WAIT_MS) {
          reject(new AdventureApiError('AUTH_CAPTCHA_FAILED'));
        } else resolve(token);
      }
      const abort = () => finish(undefined, true);
      const fail = () => finish();
      const timer = setTimeout(fail, MAX_WAIT_MS);
      cancelPending = abort;
      show({
        uri,
        allowNavigation(url, topFrame) {
          if (url === uri || url === page.href) return true;
          // Android can omit isTopFrame for iframe loads.
          return topFrame !== true && (url === 'about:blank' || url === 'about:srcdoc' ||
            url.startsWith('https://challenges.cloudflare.com/'));
        },
        receive(source, data) {
          // Android can report the origin alone. Require the one-time ID too.
          if (![page.origin, page.origin + '/', page.href, uri].includes(source) ||
              typeof data !== 'string' || data.length > 2304) return;
          let message;
          try { message = JSON.parse(data); } catch { return; }
          if (message?.id !== id) return;
          const token = message.token;
          if (message.type !== 'verified' || typeof token !== 'string' ||
              !/^[!-~]{1,2048}$/.test(token)) return fail();
          finish(token);
        },
        fail,
      });
    });
  }

  return { attach, cancel, request, begin };
}

export type SignupVerification = NonNullable<ReturnType<typeof createSignupVerification>>;
