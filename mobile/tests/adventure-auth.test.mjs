import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { createAdventureIdentity } from '../src/adventure-auth.ts';
import { createAdventureController } from '../src/adventure-controller.ts';
import { AdventureApiError } from '../src/adventure-api.ts';

const noSession = async () => ({ data: { session: null }, error: null });
const user = { id: 'player' };
const signedIn = { data: { user, session: { user } }, error: null };

test('the SDK and controller distinguish throttling from failed verification without live sign-ups', async () => {
  const requests = [];
  const replies = [
    [429, 'over_request_rate_limit', /过于频繁/],
    [429, undefined, /过于频繁/],
    [400, 'captcha_failed', /人机验证/],
    [422, 'anonymous_provider_disabled', /尚未开启匿名登录/],
    [400, 'unknown_failure', /暂时无法开始冒险/],
  ];
  const client = createClient('https://auth-test.invalid', 'test-only', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (url, options) => {
        const [status, code] = replies[requests.length];
        requests.push([new URL(url).pathname, options.method]);
        return Response.json({ code, msg: 'raw server details' }, {
          status, headers: { 'X-Supabase-Api-Version': '2024-01-01' },
        });
      },
    },
  });
  let reads = 0;
  const controller = createAdventureController({
    ...createAdventureIdentity(client.auth),
    api: { getState: async () => { reads++; } },
  }, () => null);
  for (const [index, [, , expected]] of replies.entries()) {
    await controller.start();
    const state = controller.getSnapshot();
    assert.match(state.error, expected);
    assert.doesNotMatch(state.error, /raw server details/);
    assert.equal(state.pending, null);
    assert.equal(state.inventory, null);
    await controller.restore();
    assert.equal(requests.length, index + 1);
    assert.deepEqual(requests[index], ['/auth/v1/signup', 'POST']);
  }
  assert.equal(reads, 0);
});

test('concurrent starts share a failed request and only a manual retry can create a session', async () => {
  let attempts = 0;
  const identity = createAdventureIdentity({
    getSession: noSession,
    signInAnonymously: async () => {
      if (++attempts === 1) throw Object.assign(new Error('untrusted details'), { status: 429 });
      return signedIn;
    },
  });
  const first = identity.startUser();
  assert.equal(identity.startUser(), first);
  await assert.rejects(first, { code: 'AUTH_RATE_LIMITED' });
  assert.equal(await identity.cachedUser(), null);
  assert.equal(attempts, 1);
  assert.equal(await identity.startUser(), user.id);
  assert.equal(attempts, 2);
});

test('a cached identity, session read failure or refresh limit never starts a new signup', async () => {
  let attempts = 0;
  let read = async () => signedIn;
  const identity = createAdventureIdentity({
    getSession: () => read(),
    signInAnonymously: async () => { attempts++; return signedIn; },
  });
  assert.equal(await identity.startUser(), user.id);
  read = async () => ({ error: { code: 'over_request_rate_limit' } });
  await assert.rejects(identity.startUser(), { code: 'AUTH_RATE_LIMITED' });
  read = async () => { throw new Error('session unavailable'); };
  await assert.rejects(identity.startUser(), { code: 'AUTH_ERROR' });
  assert.equal(attempts, 0);
});

test('thrown CAPTCHA errors and mismatched identities never expose raw responses or grant access', async () => {
  const identity = createAdventureIdentity({
    getSession: noSession,
    signInAnonymously: async () => { throw { code: 'captcha_failed', message: 'untrusted details' }; },
  });
  await assert.rejects(identity.startUser(), error =>
    error instanceof AdventureApiError && error.code === 'AUTH_CAPTCHA_FAILED' && !error.message.includes('untrusted'));
  for (const session of [null, { user: { id: 'other' } }]) {
    const invalid = createAdventureIdentity({
      getSession: noSession,
      signInAnonymously: async () => ({ data: { user, session }, error: null }),
    });
    await assert.rejects(invalid.startUser(), { code: 'AUTH_UNAVAILABLE' });
  }
});
