import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { AuthClient } from '@supabase/supabase-js';
import { createAdventureIdentity } from '../src/adventure-auth.ts';
import { createAdventureController } from '../src/adventure-controller.ts';
import { createSignupVerification } from '../src/signup-verification.ts';

const page = 'https://verify.example.org/duoquest/';
const origin = new URL(page).origin;
const pageScript = fs.readFileSync(new URL('../../verification/turnstile.js', import.meta.url), 'utf8');
const session = { user: { id: 'guest' } };
const noSession = async () => ({ data: { session: null }, error: null });
const success = { data: { user: session.user, session }, error: null };
const nextTick = () => new Promise(resolve => setImmediate(resolve));

function fixture(raw = page) {
  let index = 0;
  const state = { time: 10_000, foreground: true, challenge: null, signups: 0 };
  const verification = createSignupVerification(raw,
    () => '00000000-0000-4000-8000-' + String(++index).padStart(12, '0'),
    () => state.foreground, () => state.time);
  const detach = verification?.attach(challenge => { state.challenge = challenge; });
  const auth = {
    getSession: noSession,
    async signInAnonymously() { state.signups++; return success; },
  };
  const identity = createAdventureIdentity(auth, { verification, now: () => state.time });
  return { state, auth, identity, verification, detach };
}

function reply(challenge, token = 'simulation-only') {
  return JSON.stringify({ type: 'verified', id: new URL(challenge.uri).hash.slice(1), token });
}

// Run the actual static page bridge without loading any remote scripts.
function renderPage(challenge, sitekey = 'simulation-only') {
  let callbacks;
  const window = {
    ReactNativeWebView: { postMessage: data => challenge.receive(origin, data) },
    turnstile: { render: (_, options) => { callbacks = options; } },
  };
  window.top = window;
  const document = {
    getElementById: () => ({ dataset: { sitekey } }),
    createElement: () => ({}),
    head: { appendChild: script => {
      assert.equal(new URL(script.src).origin, 'https://challenges.cloudflare.com');
      script.onload();
    } },
  };
  vm.runInNewContext(pageScript, { window, document, location: new URL(challenge.uri) });
  return callbacks;
}

test('blank disables verification, unsafe configuration blocks only new registrations', async () => {
  const disabled = fixture(' ');
  assert.equal(disabled.verification, undefined);
  assert.equal(await disabled.identity.startUser(), 'guest');
  for (const value of ['http://verify.example.org/', 'https://localhost/', 'https://sub.localhost/', 'https://127.0.0.1/',
    'https://user@verify.example.org/', page + '?key=x', page + '#fragment', 'file:///tmp/verify']) {
    const { auth, identity, state } = fixture(value);
    await assert.rejects(identity.startUser(), { code: 'AUTH_VERIFICATION_CONFIG' });
    assert.equal(state.signups, 0);
    auth.getSession = async () => success;
    assert.equal(await identity.startUser(), 'guest');
  }
});

test('closing and reopening during either session read invalidates the previous start', async () => {
  for (const pauseOn of [1, 2]) {
    const { state, identity, auth, verification, detach } = fixture(origin);
    let reads = 0;
    const deferred = Promise.withResolvers();
    auth.getSession = () => ++reads === pauseOn ? deferred.promise : noSession();
    const pending = identity.startUser();
    await nextTick();
    if (pauseOn === 2) {
      const challenge = state.challenge;
      assert.ok(challenge.uri.startsWith(origin + '/#'));
      challenge.receive(origin, reply(challenge));
      await nextTick();
    }
    assert.equal(reads, pauseOn);
    detach();
    verification.attach(challenge => { state.challenge = challenge; });
    deferred.resolve(await noSession());
    await assert.rejects(pending, { code: 'AUTH_VERIFICATION_CANCELLED' });
    assert.equal(state.challenge, null);
    assert.equal(state.signups, 0);
  }
});

test('closing, backgrounding and reset block a delayed guest signup with or without verification', async () => {
  for (const raw of ['', page]) {
    for (const reason of ['close', 'background', 'resume', 'reset']) {
      const { auth, identity, state } = fixture(raw);
      const deferred = Promise.withResolvers();
      auth.getSession = () => deferred.promise;
      let reads = 0;
      const controller = createAdventureController({
        ...identity, api: { getState: async () => { reads++; return {}; } },
      }, () => null, Date.now, () => state.foreground);
      const pending = controller.start();
      await nextTick();
      if (reason === 'reset') controller.reset();
      if (reason === 'background') state.foreground = false;
      if (reason === 'resume') {
        state.foreground = false;
        controller.cancelSignup();
        state.foreground = true;
      }
      if (reason === 'close') controller.cancelSignup();
      deferred.resolve(await noSession());
      await pending;
      assert.equal(state.signups, 0);
      assert.equal(state.challenge, null);
      assert.equal(reads, 0);
      assert.equal(controller.getSnapshot().pending, null);
      assert.equal(controller.getSnapshot().error, null);

      state.foreground = true;
      await controller.restore();
      assert.equal(state.signups, 0);
      assert.equal(state.challenge, null);
      const retry = controller.start();
      await nextTick();
      if (raw) state.challenge.receive(origin, reply(state.challenge));
      await retry;
      assert.equal(state.signups, 1);
      assert.equal(reads, 1);
    }
  }
});

test('cancelling a guest signup does not discard a restored session or an already sent request', async () => {
  for (const phase of ['session', 'signup']) {
    const { auth, identity } = fixture('');
    const deferred = Promise.withResolvers();
    let attempts = 0;
    if (phase === 'session') auth.getSession = () => deferred.promise;
    auth.signInAnonymously = () => { attempts++; return deferred.promise; };
    const inventory = { owned: [] };
    const controller = createAdventureController({
      ...identity, api: { getState: async () => inventory },
    }, () => null);
    const start = controller.start();
    await nextTick();
    controller.cancelSignup();
    deferred.resolve(success);
    await start;
    assert.equal(attempts, phase === 'signup' ? 1 : 0);
    assert.equal(controller.getSnapshot().inventory, inventory);
    assert.equal(controller.getSnapshot().error, null);
  }
});

test('only explicit signup loads the challenge and an intervening session wins', async () => {
  const { auth, identity, state } = fixture();
  assert.equal(await identity.cachedUser(), null);
  assert.equal(state.challenge, null);
  const pending = identity.startUser();
  assert.equal(identity.startUser(), pending);
  await nextTick();
  const challenge = state.challenge;
  assert.ok(challenge);
  auth.getSession = async () => success;
  challenge.receive(challenge.uri, reply(challenge));
  assert.equal(await pending, 'guest');
  assert.equal(state.signups, 0);
  assert.equal(state.challenge, null);
});

test('navigation and messages are bound to one page, origin and attempt', async () => {
  const { state, verification } = fixture();
  const pending = verification.request();
  const first = state.challenge;
  assert.equal(first.allowNavigation(first.uri, true), true);
  for (const url of ['intent://launch', 'https://verify.example.org.invalid/', page + 'other',
    'https://challenges.cloudflare.com/', 'about:blank']) {
    assert.equal(first.allowNavigation(url, true), false);
  }
  assert.equal(first.allowNavigation('https://challenges.cloudflare.com/frame', false), true);
  assert.equal(first.allowNavigation('https://challenges.cloudflare.com.invalid/', false), false);
  verification.cancel();
  await assert.rejects(pending, { code: 'AUTH_VERIFICATION_CANCELLED' });
  const second = verification.request();
  const current = state.challenge;
  first.receive(origin, reply(first));
  first.fail();
  current.receive(origin, reply(first));
  current.receive('https://verify.example.org.invalid', reply(current));
  current.receive('https://challenges.cloudflare.com', reply(current));
  current.receive(origin, 'not JSON');
  assert.equal(state.challenge, current);
  current.receive(current.uri, reply(current));
  assert.equal(await second, 'simulation-only');
  assert.equal(state.challenge, null);
});

test('closing, backgrounding or timing out cannot register a guest from a late callback', async () => {
  for (const reason of ['close', 'background', 'timeout']) {
    const { identity, state, detach } = fixture();
    const pending = identity.startUser();
    await nextTick();
    const challenge = state.challenge;
    if (reason === 'close') detach();
    if (reason === 'background') state.foreground = false;
    if (reason === 'timeout') state.time += 180_000;
    challenge.receive(origin, reply(challenge));
    await assert.rejects(pending, {
      code: reason === 'timeout' ? 'AUTH_CAPTCHA_FAILED' : 'AUTH_VERIFICATION_CANCELLED',
    });
    assert.equal(state.signups, 0);
  }
});

test('page failure, invalid response and missing site key do not send a registration', async () => {
  const { identity, state } = fixture();
  for (const fail of [c => c.fail(), c => renderPage(c, 'REPLACE_WITH_PUBLIC_SITE_KEY'),
    c => renderPage(c)['expired-callback'](), c => renderPage(c)['error-callback'](),
    ...['', 'bad token', 'x'.repeat(2049), 42].map(token => c => c.receive(origin, reply(c, token)))]) {
    const pending = identity.startUser();
    await nextTick();
    fail(state.challenge);
    await assert.rejects(pending, { code: 'AUTH_CAPTCHA_FAILED' });
    assert.equal(state.signups, 0);
    assert.equal(state.challenge, null);
  }
});

test('a controller reset cancels pending verification before any signup or inventory call', async () => {
  const { identity, state } = fixture();
  const controller = createAdventureController({ ...identity, api: { getState: assert.fail } }, () => null);
  const start = controller.start();
  await nextTick();
  const challenge = state.challenge;
  controller.reset();
  challenge.receive(origin, reply(challenge));
  await start;
  assert.equal(state.signups, 0);
  assert.equal(state.challenge, null);
  assert.equal(controller.getSnapshot().pending, null);
  assert.equal(controller.getSnapshot().error, null);
});

test('simulated page responses reach the real SDK once each, including after refusal and throttling', async () => {
  const { verification, state } = fixture();
  const sent = [];
  const auth = new AuthClient({
    url: 'https://auth-test.invalid', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
    fetch: async (url, options) => {
      assert.equal(new URL(url).pathname, '/signup');
      sent.push(JSON.parse(options.body).gotrue_meta_security.captcha_token);
      const limited = sent.length === 2;
      return Response.json({ code: limited ? 'unknown' : 'captcha_failed', message: 'untrusted' },
        { status: limited ? 429 : 400, headers: { 'X-Supabase-Api-Version': '2024-01-01' } });
    },
  });
  const identity = createAdventureIdentity(auth, { verification, now: () => state.time });
  for (const [index, code] of ['AUTH_CAPTCHA_FAILED', 'AUTH_RATE_LIMITED', 'AUTH_CAPTCHA_FAILED'].entries()) {
    const pending = identity.startUser();
    await nextTick();
    const widget = renderPage(state.challenge);
    widget.callback('simulated-' + index);
    widget.callback('duplicate');
    await assert.rejects(pending, { code });
    if (index === 1) {
      await assert.rejects(identity.startUser(), { code: 'AUTH_RATE_LIMITED' });
      assert.equal(state.challenge, null);
      state.time += 60_000;
    }
  }
  assert.deepEqual(sent, ['simulated-0', 'simulated-1', 'simulated-2']);
});
