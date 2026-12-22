import assert from 'node:assert/strict';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { createAdventureIdentity } from '../src/adventure-auth.ts';
import { createAdventureController } from '../src/adventure-controller.ts';
import { AdventureApiError } from '../src/adventure-api.ts';

const noSession = async () => ({ data: { session: null }, error: null });
const user = { id: 'player' };
const signedIn = { data: { user, session: { user } }, error: null };
const limited = { error: { code: 'over_request_rate_limit' } };

function retryStorage() {
  const saved = new Map();
  return {
    saved,
    async getItem(key) { return saved.get(key) ?? null; },
    async setItem(key, value) { saved.set(key, value); },
  };
}

test('the SDK and controller distinguish throttling from failed verification without live sign-ups', async () => {
  const requests = [];
  const replies = [
    [429, 'over_request_rate_limit', /过于频繁/],
    [429, 'unknown', /过于频繁/],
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
        return Response.json({ code, message: 'raw server details' }, {
          status, headers: { 'X-Supabase-Api-Version': '2024-01-01' },
        });
      },
    },
  });
  let reads = 0;
  let now = 1_800_000_000_000;
  const controller = createAdventureController({
    ...createAdventureIdentity(client.auth, { now: () => now }),
    api: { getState: async () => { reads++; } },
  }, () => null);
  for (const [index, [, , expected]] of replies.entries()) {
    await controller.start();
    const state = controller.getSnapshot();
    assert.match(state.error, expected);
    assert.doesNotMatch(state.error, /raw server details/);
    assert.equal(state.pending, null);
    assert.equal(state.inventory, null);
    if (replies[index][0] === 429) {
      assert.doesNotMatch(state.error, /网络/);
      await controller.start();
      assert.match(controller.getSnapshot().error, /过于频繁/);
    }
    await controller.restore();
    assert.equal(requests.length, index + 1);
    assert.deepEqual(requests[index], ['/auth/v1/signup', 'POST']);
    now += 60_000;
  }
  assert.equal(reads, 0);
});

test('concurrent starts share a failed request and only a manual retry can create a session', async () => {
  let attempts = 0;
  let now = 1_800_000_000_000;
  const identity = createAdventureIdentity({
    getSession: noSession,
    signInAnonymously: async () => {
      if (++attempts === 1) throw Object.assign(new Error('untrusted details'), { status: 429 });
      return signedIn;
    },
  }, { now: () => now });
  const first = identity.startUser();
  assert.equal(identity.startUser(), first);
  await assert.rejects(first, { code: 'AUTH_RATE_LIMITED' });
  assert.equal(identity.signupWaitSeconds(), 60);
  now += 59_999;
  assert.equal(identity.signupWaitSeconds(), 1);
  await assert.rejects(identity.startUser(), { code: 'AUTH_RATE_LIMITED' });
  now++;
  assert.equal(identity.signupWaitSeconds(), 0);
  assert.equal(await identity.cachedUser(), null);
  assert.equal(attempts, 1);
  assert.equal(await identity.startUser(), user.id);
  assert.equal(attempts, 2);
});

test('the project-specific pause survives relaunch and never blocks an existing session', async () => {
  const storage = retryStorage();
  let now = 1_800_000_000_000;
  let attempts = 0;
  let cached = null;
  const create = namespace => createAdventureIdentity({
    getSession: async () => ({ data: { session: cached }, error: null }),
    signInAnonymously: async () => ++attempts === 1 ? limited : signedIn,
  }, { now: () => now, retryStore: { storage, namespace } });
  await assert.rejects(create('one').startUser(), { code: 'AUTH_RATE_LIMITED' });
  assert.deepEqual([...storage.saved.values()], [String(now + 60_000)]);
  now += 12_180;
  const reopened = create('one');
  assert.equal(await reopened.cachedUser(), null);
  assert.equal(reopened.signupWaitSeconds(), 48);
  await assert.rejects(reopened.startUser(), { code: 'AUTH_RATE_LIMITED' });
  assert.equal(attempts, 1);
  assert.equal(await create('two').startUser(), user.id);
  cached = { user };
  assert.equal(await reopened.cachedUser(), user.id);
  assert.equal(await reopened.startUser(), user.id);
  assert.equal(attempts, 2);
  now += 47_820;
  cached = null;
  assert.equal(await create('one').startUser(), user.id);
  assert.equal(attempts, 3);
});

test('storage failure preserves the in-memory pause and invalid deadlines do not lock out a project', async () => {
  const now = 1_800_000_000_000;
  let calls = 0;
  const storage = {
    async getItem() { throw new Error('unavailable'); },
    async setItem() { throw new Error('unavailable'); },
  };
  const identity = createAdventureIdentity({
    getSession: noSession,
    signInAnonymously: async () => { calls++; return limited; },
  }, { now: () => now, retryStore: { storage, namespace: 'one' } });
  await assert.rejects(identity.startUser(), { code: 'AUTH_RATE_LIMITED' });
  await assert.rejects(identity.startUser(), { code: 'AUTH_RATE_LIMITED' });
  assert.equal(calls, 1);
  for (const raw of ['broken', String(now - 1), String(now + 60_001), 'Infinity', '1.80000003e12']) {
    const store = { ...storage, getItem: async () => raw };
    const reopened = createAdventureIdentity({
      getSession: noSession, signInAnonymously: async () => signedIn,
    }, { now: () => now, retryStore: { storage: store, namespace: 'one' } });
    assert.equal(await reopened.startUser(), user.id);
    assert.equal(reopened.signupWaitSeconds(), 0);
  }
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
  assert.equal(identity.signupWaitSeconds(), 0);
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
  assert.equal(identity.signupWaitSeconds(), 0);
  for (const session of [null, { user: { id: 'other' } }]) {
    const invalid = createAdventureIdentity({
      getSession: noSession,
      signInAnonymously: async () => ({ data: { user, session }, error: null }),
    });
    await assert.rejects(invalid.startUser(), { code: 'AUTH_UNAVAILABLE' });
  }
});
