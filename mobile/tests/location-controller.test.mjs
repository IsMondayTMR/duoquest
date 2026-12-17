import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocationController } from '../src/location-controller.ts';
import { getPublicClaimEligibility } from '../src/adventure-state.ts';

const granted = { granted: true, canAskAgain: true };
const undecided = { granted: false, canAskAgain: true };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function settle() {
  // Flush the permission -> provider -> watch promise chain without real timers.
  for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
}

class FakeClock {
  value = 1_800_000_000_000;
  nextId = 0;
  tasks = new Map();
  now() { return this.value; }
  timeout(callback, ms) { return this.schedule(callback, ms, false); }
  interval(callback, ms) { return this.schedule(callback, ms, true); }
  clearTimeout(id) { this.tasks.delete(id); }
  clearInterval(id) { this.tasks.delete(id); }
  schedule(callback, ms, repeats) {
    const id = ++this.nextId;
    this.tasks.set(id, { callback, due: this.value + ms, ms, repeats });
    return id;
  }
  async advance(ms) {
    const target = this.value + ms;
    while (true) {
      const next = [...this.tasks].filter(([, task]) => task.due <= target)
        .sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0];
      if (!next) break;
      const [id, task] = next;
      this.value = task.due;
      if (task.repeats) task.due += task.ms;
      else this.tasks.delete(id);
      task.callback();
      await settle();
    }
    this.value = target;
    await settle();
  }
}

function harness({ permission = granted, requestResult = granted, deferRequest = false, deferWatch = false } = {}) {
  const clock = new FakeClock();
  const changes = [];
  const watches = [];
  const calls = { permission: 0, request: 0, services: 0 };
  const pendingRequest = deferred();
  const provider = { permission, enabled: true };
  const api = {
    async getPermission() { calls.permission += 1; return provider.permission; },
    async requestPermission() {
      calls.request += 1;
      const result = deferRequest ? await pendingRequest.promise : requestResult;
      provider.permission = result;
      return result;
    },
    async servicesEnabled() { calls.services += 1; return provider.enabled; },
    watch(onPosition, onError) {
      const pending = deferred();
      const watch = {
        onPosition, onError, removed: 0,
        subscription: { remove() { watch.removed += 1; } },
        complete() { pending.resolve(watch.subscription); },
      };
      watches.push(watch);
      if (!deferWatch) watch.complete();
      return pending.promise;
    },
  };
  const controller = createLocationController(api, state => changes.push(state), clock);
  function sample(overrides = {}) {
    return {
      coords: { longitude: -121.8863, latitude: 37.3382, accuracy: 8 },
      timestamp: clock.now(),
      ...overrides,
    };
  }
  return { controller, clock, changes, watches, calls, provider, pendingRequest, sample };
}

test('foreground alone does not request location; refusal keeps watching off', async () => {
  const h = harness({ permission: undecided, requestResult: { granted: false, canAskAgain: false } });
  h.controller.setActive(true);
  await settle();
  assert.equal(h.calls.permission, 0);
  assert.equal(h.calls.request, 0);
  h.controller.request();
  await settle();
  assert.equal(h.calls.request, 1);
  assert.equal(h.watches.length, 0);
  assert.deepEqual(h.controller.getSnapshot(), { phase: 'denied', fix: null, canAskAgain: false });
  await h.clock.advance(8_000);
  assert.equal(h.calls.request, 1, 'health checks must not reopen the permission dialog');
  h.controller.dispose();
  assert.equal(h.clock.tasks.size, 0);
});

test('one permission dialog survives repeated taps and its inactive/active transition', async () => {
  const h = harness({ permission: undecided, deferRequest: true });
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  assert.equal(h.calls.request, 1);
  h.controller.request();
  h.controller.setActive(false);
  assert.equal(h.controller.getSnapshot().phase, 'paused');
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  assert.equal(h.calls.request, 1);
  assert.equal(h.watches.length, 0);
  h.pendingRequest.resolve(granted);
  await settle();
  assert.equal(h.watches.length, 1);
  h.watches[0].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  h.controller.dispose();
});

test('background removes an active watch, ignores its callbacks, and resumes without a prompt', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  h.watches[0].onPosition(h.sample());
  h.controller.setActive(false);
  assert.equal(h.watches[0].removed, 1);
  assert.deepEqual(h.controller.getSnapshot(), { phase: 'paused', fix: null, canAskAgain: true });
  const pausedUpdates = h.changes.length;
  h.watches[0].onPosition(h.sample());
  h.watches[0].onError();
  await h.clock.advance(12_000);
  assert.equal(h.changes.length, pausedUpdates);
  assert.equal(h.watches.length, 1);
  h.controller.setActive(true);
  await settle();
  assert.equal(h.watches.length, 2);
  assert.equal(h.calls.request, 0);
  h.watches[1].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  h.controller.dispose();
  assert.equal(h.watches[1].removed, 1);
  assert.equal(h.clock.tasks.size, 0);
});

test('resuming ignores a recent cached fix delivered by the new foreground watch', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  const cached = h.sample();
  h.watches[0].onPosition(cached);
  h.controller.setActive(false);
  await h.clock.advance(12_000);
  h.controller.setActive(true);
  await settle();
  h.watches[1].onPosition(cached);
  assert.equal(h.controller.getSnapshot().phase, 'locating');
  assert.equal(h.controller.getSnapshot().fix, null);
  await h.clock.advance(25_000);
  assert.equal(h.controller.getSnapshot().phase, 'timeout');
  h.watches[1].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  h.controller.dispose();
});

test('older or duplicate callbacks cannot move the player back into claim range', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  const near = h.sample();
  const chest = {
    id: '12345678-1234-4321-8567-123456789abc', biome: 'forest',
    coordinate: [near.coords.longitude, near.coords.latitude],
    startsAt: near.timestamp - 1, expiresAt: near.timestamp + 60_000,
  };
  const gate = () => getPublicClaimEligibility(chest, h.controller.getSnapshot().fix, h.clock.now());
  const send = h.watches[0].onPosition;
  send(near);
  assert.equal(gate().eligible, true);
  await h.clock.advance(12_000);
  send(h.sample({ coords: { ...near.coords, longitude: near.coords.longitude + 0.002 } }));
  assert.equal(gate().reason, 'too-far');
  const away = h.controller.getSnapshot();
  send(near);
  send(h.sample());
  assert.equal(h.controller.getSnapshot(), away);
  assert.equal(gate().reason, 'too-far');
  await h.clock.advance(1);
  send(h.sample());
  assert.equal(gate().eligible, true);
  h.controller.dispose();
});

test('a future sample cannot block the first current fix with fractional milliseconds', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  h.watches[0].onPosition(h.sample({ timestamp: h.clock.now() + 1_000 }));
  assert.equal(h.controller.getSnapshot().fix, null);
  h.watches[0].onPosition(h.sample({ timestamp: h.clock.now() + 0.7 }));
  assert.equal(h.controller.getSnapshot().fix.timestamp, h.clock.now());
  h.controller.dispose();
});

test('a watch subscription that resolves after backgrounding is immediately removed', async () => {
  const h = harness({ deferWatch: true });
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  assert.equal(h.watches.length, 1);
  h.controller.setActive(false);
  h.watches[0].complete();
  await settle();
  assert.equal(h.watches[0].removed, 1);
  h.controller.setActive(true);
  await settle();
  h.watches[1].complete();
  await settle();
  h.watches[0].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'locating');
  h.watches[1].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  h.controller.dispose();
  assert.equal(h.watches[1].removed, 1);
});

test('replacement and disposal prevent old fixes or errors from changing the current watch', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  h.controller.request();
  await settle();
  assert.equal(h.watches[0].removed, 1);
  const beforeOldCallbacks = h.changes.length;
  h.watches[0].onPosition(h.sample());
  h.watches[0].onError();
  assert.equal(h.changes.length, beforeOldCallbacks);
  assert.equal(h.watches[1].removed, 0);
  h.watches[1].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  h.controller.dispose();
  const afterDispose = h.changes.length;
  h.watches[1].onPosition(h.sample());
  h.watches[1].onError();
  h.controller.request();
  h.controller.setActive(true);
  await h.clock.advance(60_000);
  assert.equal(h.changes.length, afterDispose);
  assert.equal(h.watches[1].removed, 1);
  assert.equal(h.clock.tasks.size, 0);
});

test('no fix times out after 25 seconds and a fresh fix recovers the same watch', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  await h.clock.advance(24_999);
  assert.equal(h.controller.getSnapshot().phase, 'locating');
  await h.clock.advance(1);
  assert.equal(h.controller.getSnapshot().phase, 'timeout');
  assert.equal(h.controller.getSnapshot().fix, null);
  h.watches[0].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  assert.equal(h.watches.length, 1);
  assert.equal(h.watches[0].removed, 0);
  h.controller.dispose();
});

test('provider shutdown clears the current fix and watch, then recovers when services return', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  h.watches[0].onPosition(h.sample());
  h.provider.enabled = false;
  await h.clock.advance(4_000);
  assert.equal(h.controller.getSnapshot().phase, 'disabled');
  assert.equal(h.controller.getSnapshot().fix, null);
  assert.equal(h.watches[0].removed, 1);
  h.watches[0].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'disabled');
  h.provider.enabled = true;
  await h.clock.advance(4_000);
  assert.equal(h.watches.length, 2);
  assert.equal(h.controller.getSnapshot().phase, 'locating');
  h.watches[1].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  assert.equal(h.calls.request, 0);
  h.controller.dispose();
});

test('permission revocation clears the location and restoration does not request permission', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  h.watches[0].onPosition(h.sample());
  h.provider.permission = { granted: false, canAskAgain: false };
  await h.clock.advance(4_000);
  assert.deepEqual(h.controller.getSnapshot(), { phase: 'denied', fix: null, canAskAgain: false });
  assert.equal(h.watches[0].removed, 1);
  h.provider.permission = granted;
  await h.clock.advance(4_000);
  assert.equal(h.watches.length, 2);
  assert.equal(h.calls.request, 0);
  h.watches[1].onPosition(h.sample());
  assert.equal(h.controller.getSnapshot().phase, 'ready');
  h.controller.dispose();
});

test('stale, future and invalid coordinates never become a real fix', async () => {
  const h = harness();
  h.controller.setActive(true);
  h.controller.request();
  await settle();
  const invalid = [
    h.sample({ coords: { longitude: NaN, latitude: 37, accuracy: 5 } }),
    h.sample({ coords: { longitude: 181, latitude: 37, accuracy: 5 } }),
    h.sample({ coords: { longitude: 0, latitude: -91, accuracy: 5 } }),
    h.sample({ coords: { longitude: 0, latitude: Infinity, accuracy: 5 } }),
    h.sample({ timestamp: h.clock.now() - 60_001 }),
    h.sample({ timestamp: h.clock.now() + 10_001 }),
    h.sample({ timestamp: NaN }),
  ];
  for (const sample of invalid) h.watches[0].onPosition(sample);
  assert.equal(h.controller.getSnapshot().phase, 'locating');
  assert.equal(h.controller.getSnapshot().fix, null);
  h.watches[0].onPosition(h.sample({
    coords: { longitude: 0, latitude: 0, accuracy: -1 }, mocked: true,
  }));
  assert.deepEqual(h.controller.getSnapshot().fix, {
    coordinate: [0, 0], accuracy: null, timestamp: h.clock.now(), mocked: true,
  });
  h.controller.dispose();
});
