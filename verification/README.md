# Optional verification for new guests

This is an undeployed Cloudflare Turnstile prototype. The default Android builds leave it off. A blank `EXPO_PUBLIC_TURNSTILE_URL` preserves the existing registration flow. The app does not load this page for cached identities, on launch, during a retry pause or in the practice build.

## Before a pilot

1. Choose a dedicated HTTPS hostname controlled by the project. Restrict the widget to that hostname. Keep user content, analytics and other scripts off the verification origin.
2. Put only the **public site key** in the `data-sitekey` attribute of [index.html](index.html). Deploy it alongside [turnstile.js](turnstile.js) with valid TLS, no redirects and no URL parameters. The page loads the provider script directly. Its only input from the app is a random request ID in the URL fragment. It does not receive the player's identity, photos or location.
3. Set `EXPO_PUBLIC_TURNSTILE_URL` to that exact final page URL in the local app configuration. Rebuild the standard app. Check the page on a real device with the intended network and WebView version. Use an isolated test project for the first end-to-end trial.
4. The matching **secret** belongs only in [Supabase Auth CAPTCHA settings](https://supabase.com/docs/guides/auth/auth-captcha). Confirm that all supported registration clients can handle the challenge before enabling enforcement. Older builds and the optional command-line test signup cannot submit a token. Verify sign-up, refusal, refresh and retry before widening access.

The mobile prompt alone cannot enforce verification. Supabase Auth must accept the response. If enforcement needs to be rolled back, coordinate the server setting with clients before removing the page. A configured app still waits for a valid page even when the server setting is off. The separate signup budget, invitation list and chest switch remain independent.

## Verification scope

- [Mobile tests](../mobile/tests/signup-verification.test.mjs) run the page script with a simulated widget and check the Supabase SDK request against a simulated endpoint. Tokens stay in memory for one attempt. The app cancels pending verification on dismissal, backgrounding or a three-minute development timeout. A request already sent to Supabase cannot be recalled.
- [Local Auth tests](../supabase/tests/signup.auth.mjs) confirm that missing verification is rejected before the signup budget or user count changes. They use a disposable database and do not request a provider challenge.
- Real provider success, hosted Auth, Android hardware and native iOS remain unverified. Review [mobile WebView support](https://developers.cloudflare.com/turnstile/get-started/mobile-implementation/) and [token validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) when testing against the provider.
