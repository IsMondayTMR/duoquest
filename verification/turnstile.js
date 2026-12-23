// The page receives only a random attempt ID in the fragment. Supabase Auth
// validates the response. The page has no app identity or location data.
(() => {
  const id = location.hash.slice(1);
  const target = document.getElementById('challenge');
  const status = document.getElementById('status');
  const sitekey = target.dataset.sitekey;
  if (window.top !== window || !window.ReactNativeWebView ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) {
    status.textContent = '请在 DuoQuest 中开始验证。';
    return;
  }

  let finished = false;
  function send(type, token) {
    if (finished) return;
    finished = true;
    window.ReactNativeWebView.postMessage(JSON.stringify({ id, type, token }));
  }
  function fail() {
    send('failed');
    return true;
  }
  if (!sitekey || sitekey === 'REPLACE_WITH_PUBLIC_SITE_KEY') return fail();

  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.onerror = fail;
  script.onload = () => {
    try {
      window.turnstile.render(target, {
        sitekey,
        action: 'anonymous_signup',
        theme: 'light',
        size: 'compact',
        retry: 'never',
        'response-field': false,
        callback: token => send('verified', token),
        'error-callback': fail,
        'expired-callback': fail,
        'timeout-callback': fail,
        'unsupported-callback': fail,
      });
      status.textContent = '';
    } catch {
      fail();
    }
  };
  document.head.appendChild(script);
})();
