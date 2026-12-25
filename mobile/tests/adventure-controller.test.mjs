import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdventureController } from '../src/adventure-controller.ts';
import { AdventureApiError } from '../src/adventure-api.ts';
import { initialAdventureState, importServerReceipts, adventureReducer } from '../src/adventure-state.ts';
import { positionFix } from '../src/location-controller.ts';

const now = 1_800_000_000_000;
const fix = { coordinate: [-122, 37], accuracy: 8, timestamp: now, mocked: false };
const chest = {
  id: '12345678-1234-4321-8567-123456789abc', biome: 'forest', coordinate: fix.coordinate,
  startsAt: now - 1000, expiresAt: now + 60_000, claimed: false, isDevelopment: true,
  title: 'Chest', safeLabel: 'Test only', distanceMeters: 0,
};
const receipt = { eventId: chest.id, itemId: 'forest-head', obtainedAt: now };
const collected = importServerReceipts(initialAdventureState, [receipt]).state;
const wear = { type: 'equip', itemId: receipt.itemId };
const equipped = adventureReducer(collected, wear);

function harness(clock = () => now) {
  const h = { user: null, fix, state: initialAdventureState, starts: 0, searches: [], claims: [], equips: [] };
  const api = {
    getState: async () => h.state,
    listNearby: async origin => { h.searches.push(origin); return [chest]; },
    claimChest: async (id, position) => {
      h.claims.push({ id, position });
      h.state = collected;
      return { receipt, idempotent: false, alreadyOwned: false };
    },
    equipCosmetic: async (slot, item) => {
      h.equips.push([slot, item]);
      h.state = equipped;
      return h.state;
    },
    equipOutfit: async outfit => {
      h.equips.push(outfit);
      h.state = collected;
      return h.state;
    },
  };
  const service = {
    api, cachedUser: async () => h.user, startUser: async () => { h.starts++; return h.user = 'player'; },
  };
  const create = () => createAdventureController(service, () => h.fix, clock);
  return Object.assign(h, { api, create, c: create() });
}

test('pilot invitations can target only the active cloud identity with a confirmed inventory', async () => {
  const h = harness();
  const id = '29f9ba85-105e-421e-a5bf-95863a67c2f8';
  h.user = id;
  assert.equal(h.c.pilotUserId(), null);
  const restoring = h.c.restore();
  assert.equal(h.c.pilotUserId(), null);
  await restoring;
  assert.equal(h.c.pilotUserId(), id);
  assert.equal(JSON.stringify(h.c.getSnapshot()).includes(id), false);
  const other = '93daef50-8d2c-4351-becb-a7f7be52090b';
  h.c.sessionChanged(other);
  assert.equal(h.c.pilotUserId(), null);
  h.user = other;
  await h.c.restore();
  assert.equal(h.c.pilotUserId(), other);
  h.api.getState = async () => { throw new Error('offline'); };
  await h.c.restore();
  assert.equal(h.c.pilotUserId(), null);
  h.c.sessionChanged(null);
  assert.equal(h.c.pilotUserId(), null);
});

test('the pilot identifier is hidden for practice, malformed identities and background sessions', async () => {
  let active = true;
  const service = { cachedUser: async () => '29f9ba85-105e-421e-a5bf-95863a67c2f8', api: harness().api };
  for (const variant of [{ ...service, practice: true }, { ...service, cachedUser: async () => 'invalid' }, service]) {
    const c = createAdventureController(variant, () => fix, () => now, () => active);
    await c.restore();
    assert.equal(c.pilotUserId(), variant === service ? await service.cachedUser() : null);
    active = false;
    assert.equal(c.pilotUserId(), null);
    active = true;
  }
});

test('no account creation on launch, retry of a read, or missing configuration', async () => {
  const h = harness();
  await h.c.restore();
  await h.c.search();
  await h.c.claim(chest.id);
  assert.equal(h.starts, 0);
  assert.equal(h.searches.length + h.claims.length, 0);
  await Promise.all([h.c.start(), h.c.start()]);
  assert.equal(h.starts, 1);
  assert.equal(h.c.getSnapshot().inventory, initialAdventureState);
  assert.deepEqual(h.searches, []);
  const offline = createAdventureController(null, () => fix);
  await offline.start();
  assert.equal(offline.getSnapshot().inventory, null);
});

test('fractional GPS timestamps become integer milliseconds before eligibility and RPC validation', () => {
  assert.deepEqual(positionFix({
    coords: { longitude: -122, latitude: 37, accuracy: 8 }, timestamp: now + 0.7,
  }, now), fix);
});

test('a matching sign-in during first start or restore still loads the inventory', async () => {
  for (const operation of ['start', 'restore']) {
    const h = harness();
    h.user = 'player';
    h.state = collected;
    const pending = h.c[operation]();
    h.c.sessionChanged('player');
    await pending;
    assert.equal(h.c.getSnapshot().inventory, collected);
    assert.equal(h.c.getSnapshot().pending, null);
  }
});

test('a different sign-in before first identity resolution prevents a stale read and permits a fresh restore', async () => {
  for (const operation of ['start', 'restore']) {
    const h = harness();
    h.user = 'player';
    let reads = 0;
    h.api.getState = async () => { reads++; return h.state; };
    h.state = equipped;
    const pending = h.c[operation]();
    h.c.sessionChanged('other');
    await pending;
    assert.equal(reads, 0);
    assert.equal(h.c.getSnapshot().inventory, null);
    assert.equal(h.c.getSnapshot().pending, null);
    h.user = 'other';
    h.state = initialAdventureState;
    await h.c.restore();
    assert.equal(reads, 1);
    assert.equal(h.c.getSnapshot().inventory, initialAdventureState);
  }
});

test('search and claim take separate live fixes and reject invalid, stale, paused and mocked locations', async () => {
  const h = harness();
  await h.c.start();
  for (const invalid of [null, { ...fix, timestamp: now - 31_000 }, { ...fix, mocked: true }]) {
    h.fix = invalid;
    await h.c.search();
  }
  assert.deepEqual(h.searches, []);
  h.fix = fix;
  await h.c.search();
  assert.deepEqual(h.searches, [fix]);
  for (const invalid of [null, { ...fix, accuracy: 0 }, { ...fix, accuracy: 99 }, { ...fix, timestamp: now - 31_000 },
    { ...fix, mocked: true }, { ...fix, coordinate: [-122, 38] }]) {
    h.fix = invalid;
    await h.c.claim(chest.id);
  }
  h.fix = { ...fix, coordinate: [-122, 37.0001] };
  await h.c.claim('unknown');
  assert.deepEqual(h.claims, []);
  await Promise.all([h.c.claim(chest.id), h.c.claim(chest.id)]);
  await h.c.claim(chest.id);
  assert.deepEqual(h.claims, [{ id: chest.id, position: h.fix }]);
  assert.equal(h.c.getSnapshot().inventory, collected);
});

test('confirmed reward survives a failed follow-up read and resync never replays the claim', async () => {
  const h = harness();
  await h.c.start();
  await h.c.search();
  const read = h.api.getState;
  h.api.getState = async () => { throw Error('sensitive detail'); };
  await h.c.claim(chest.id);
  assert.deepEqual(h.c.getSnapshot().reward.receipt, receipt);
  assert.equal(h.c.getSnapshot().inventory, initialAdventureState);
  assert.ok(h.c.getSnapshot().syncError && !h.c.getSnapshot().syncError.includes('sensitive'));
  await h.c.claim(chest.id);
  h.api.getState = read;
  await h.c.restore();
  assert.equal(h.c.getSnapshot().syncError, null);
  assert.equal(h.c.getSnapshot().inventory, collected);
  assert.equal(h.claims.length, 1);
});

test('a missing or conflicting receipt keeps the sync warning until the exact claim is restored', async () => {
  const h = harness();
  await h.c.start();
  await h.c.search();
  const changed = patch => importServerReceipts(initialAdventureState, [{ ...receipt, ...patch }]).state;
  const original = h.api.getState;
  h.api.getState = async () => changed({ obtainedAt: now + 1 });
  await h.c.claim(chest.id);
  assert.ok(h.c.getSnapshot().syncError);
  for (const stale of [initialAdventureState, changed({ itemId: 'forest-top' }), changed({ obtainedAt: now - 1 })]) {
    h.api.getState = async () => stale;
    h.c.sessionChanged('player');
    await h.c.restore();
    assert.ok(h.c.getSnapshot().syncError);
    assert.equal(h.c.getSnapshot().inventory, initialAdventureState);
    assert.deepEqual(h.c.getSnapshot().reward.receipt, receipt);
    await h.c.claim(chest.id);
  }
  h.api.getState = original;
  await h.c.restore();
  assert.equal(h.c.getSnapshot().syncError, null);
  assert.equal(h.c.getSnapshot().inventory, collected);
  assert.equal(h.claims.length, 1);
});

test('a confirmed reward awaiting sync cannot carry over to another account', async () => {
  const h = harness();
  await h.c.start();
  await h.c.search();
  h.api.getState = async () => initialAdventureState;
  await h.c.claim(chest.id);
  assert.ok(h.c.getSnapshot().syncError);
  h.c.sessionChanged('other');
  h.user = 'other';
  await h.c.restore();
  const snapshot = h.c.getSnapshot();
  assert.equal(snapshot.reward, null);
  assert.equal(snapshot.syncError, null);
  assert.equal(snapshot.inventory, initialAdventureState);
});

test('the next expiry removes only ended events and keeps the confirmed reward and inventory', async () => {
  let time = now;
  const h = harness(() => time);
  const short = { ...chest, expiresAt: now + 5000 };
  const neighbor = { ...chest, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
  h.api.listNearby = async () => [short, neighbor];
  await h.c.start();
  await h.c.search();
  assert.equal(h.c.expireChests(), 5000);
  await h.c.claim(short.id);
  time += 5000;
  assert.equal(h.c.expireChests(), 55000);
  assert.deepEqual(h.c.getSnapshot().chests, [neighbor]);
  time += 60_000;
  assert.equal(h.c.expireChests(), null);
  const state = h.c.getSnapshot();
  assert.deepEqual(state.chests, []);
  assert.deepEqual(state.reward.receipt, receipt);
  assert.equal(state.inventory, collected);
  assert.equal(h.claims.length, 1);
});

test('a search or tap crossing the cutoff cannot restore an expired marker or send a claim', async () => {
  let time = now;
  const h = harness(() => time);
  const pending = Promise.withResolvers();
  h.api.listNearby = () => pending.promise;
  await h.c.start();
  const search = h.c.search();
  time += 1000;
  pending.resolve([{ ...chest, expiresAt: time }]);
  await search;
  assert.deepEqual(h.c.getSnapshot().chests, []);
  h.api.listNearby = async () => [{ ...chest, expiresAt: time + 1 }];
  await h.c.search();
  time++;
  await h.c.claim(chest.id);
  assert.deepEqual(h.c.getSnapshot().chests, []);
  assert.equal(h.c.getSnapshot().error, new AdventureApiError('EVENT_NOT_AVAILABLE').message);
  assert.equal(h.claims.length, 0);
});

test('claim failures remove an unavailable chest, clear disabled events or preserve a retryable search', async () => {
  const neighbor = { ...chest, id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
  const both = [chest, neighbor];
  for (const [code, remaining] of [
    ['EVENT_NOT_AVAILABLE', [neighbor]], ['REWARD_POOL_EMPTY', [neighbor]],
    ['CLAIMS_DISABLED', []], ['LOCATION_TOO_FAR', both],
  ]) {
    const h = harness();
    h.api.listNearby = async () => both;
    let attempts = 0;
    h.api.claimChest = async () => { attempts++; throw new AdventureApiError(code); };
    await h.c.start();
    await h.c.search();
    await h.c.claim(chest.id);
    const state = h.c.getSnapshot();
    assert.deepEqual(state.chests ?? [], remaining, code);
    assert.equal(state.error, new AdventureApiError(code).message);
    assert.equal(state.inventory, initialAdventureState);
    assert.equal(state.reward, null);
    await h.c.claim(chest.id);
    assert.equal(attempts, remaining.includes(chest) ? 2 : 1, code);
  }
});

test('a late claim refusal cannot remove the same chest from a new session', async () => {
  const h = harness();
  const pending = Promise.withResolvers();
  h.api.claimChest = () => pending.promise;
  await h.c.start();
  await h.c.search();
  const oldRequest = h.c.claim(chest.id);
  h.user = 'other';
  h.c.sessionChanged(h.user);
  await h.c.restore();
  await h.c.search();
  pending.reject(new AdventureApiError('EVENT_NOT_AVAILABLE'));
  await oldRequest;
  assert.deepEqual(h.c.getSnapshot().chests, [chest]);
  assert.equal(h.c.getSnapshot().error, null);
});

test('failed claims grant nothing locally and retry reconciles the original server receipt', async () => {
  const h = harness();
  await h.c.start();
  await h.c.search();
  const claim = h.api.claimChest;
  h.api.claimChest = async (...args) => { await claim(...args); throw new AdventureApiError('NETWORK_ERROR'); };
  await h.c.claim(chest.id);
  assert.equal(h.c.getSnapshot().inventory, initialAdventureState);
  assert.equal(h.c.getSnapshot().reward, null);
  h.api.claimChest = async () => ({ receipt, idempotent: true, alreadyOwned: false });
  await h.c.claim(chest.id);
  assert.equal(h.c.getSnapshot().reward.idempotent, true);
  assert.equal(h.c.getSnapshot().inventory.owned.length, 1);
});

test('only owned changes are sent, single slots stay isolated and equipment restores on relaunch', async () => {
  const h = harness();
  h.state = collected;
  await h.c.start();
  await h.c.equip({ type: 'wear-set', setId: 'forest' });
  await h.c.equip({ type: 'equip', itemId: 'cafe-hand' });
  assert.deepEqual(h.equips, []);
  await h.c.equip(wear);
  assert.deepEqual(h.equips, [['head', 'forest-head']]);
  const reopened = h.create();
  await reopened.restore();
  assert.equal(reopened.getSnapshot().inventory, equipped);
  assert.equal(h.starts, 1);
  await reopened.equip({ type: 'clear' });
  assert.deepEqual(h.equips[1], initialAdventureState.wardrobe.equipped);
  assert.equal(reopened.getSnapshot().inventory, collected);
});

test('a failed equipment save does not change the avatar and recovery re-reads the server', async () => {
  const h = harness();
  h.state = collected;
  await h.c.start();
  h.api.equipCosmetic = async () => { throw new AdventureApiError('NETWORK_ERROR'); };
  await h.c.equip(wear);
  assert.equal(h.c.getSnapshot().inventory, collected);
  assert.ok(h.c.getSnapshot().syncError);
  h.state = equipped;
  await h.c.restore();
  assert.equal(h.c.getSnapshot().inventory, equipped);
  assert.equal(h.c.getSnapshot().syncError, null);
});

test('a sign-out or account change discards in-flight results and clears the last inventory', async () => {
  for (const id of [null, 'other']) {
    const h = harness();
    await h.c.start();
    await h.c.search();
    const request = h.c.claim(chest.id);
    h.c.sessionChanged(id);
    await request;
    assert.equal(h.c.getSnapshot().inventory, null);
    assert.equal(h.c.getSnapshot().chests, null);
    assert.equal(h.c.getSnapshot().reward, null);
  }
});
