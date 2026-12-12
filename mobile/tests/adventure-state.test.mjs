import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialAdventureState, adventureReducer, claimAdventureEvent, getClaimEligibility, getPublicClaimEligibility,
  importServerReceipts, encodeAdventureState, decodeAdventureState, distanceMeters,
  DEFAULT_CLAIM_RULES, getOwnedSetCount, hasOwnedItem,
} from '../src/adventure-state.ts';
import { WARDROBE_ITEMS, initialWardrobeState, getActiveSetEffect } from '../src/wardrobe-state.ts';

const NOW = 1_800_000_000_000;
const COORDINATE = [-121.8863, 37.3382];
const id = index => `abcdef00-abcd-4000-8000-${String(index).padStart(12, '0')}`;
const event = (index = 1, itemId = 'forest-head', overrides = {}) => ({
  id: id(index), coordinate: [...COORDINATE], startsAt: NOW - 1_000,
  expiresAt: NOW + 60_000, rewardItemId: itemId, biome: 'forest', ...overrides,
});
const fix = (overrides = {}) => ({ coordinate: [...COORDINATE], accuracy: 8, timestamp: NOW, mocked: false, ...overrides });
const receipt = (index = 1, itemId = 'forest-head', obtainedAt = NOW) => ({ itemId, eventId: id(index), obtainedAt });
const localClaim = (state = initialAdventureState, e = event(), position = fix(), now = NOW, options = {}) =>
  claimAdventureEvent(state, e, position, now, options);
const envelope = state => ({ version: 1, ...state });
const encoded = state => JSON.stringify(envelope(state));
const forestReceipts = () => WARDROBE_ITEMS.filter(item => item.setId === 'forest')
  .map((item, index) => receipt(index + 1, item.id, NOW + index));

test('public cloud events can show position eligibility without exposing or inventing a reward', () => {
  const { rewardItemId, ...publicEvent } = event();
  const before = structuredClone(publicEvent);
  assert.equal(getPublicClaimEligibility(publicEvent, fix(), NOW).eligible, true);
  assert.deepEqual(publicEvent, before);
  assert.equal(Object.hasOwn(publicEvent, 'rewardItemId'), false);
  assert.equal(getClaimEligibility(publicEvent, fix(), NOW).reason, 'invalid-event');
  const result = localClaim(initialAdventureState, publicEvent);
  assert.equal(result.status, 'rejected');
  assert.equal(result.state, initialAdventureState);
  assert.equal(result.receipt, null);
});

test('public eligibility still rejects malformed identifiers, geometry, windows and biome tags', () => {
  const { rewardItemId, ...publicEvent } = event();
  for (const invalid of [
    { id: 'bad-id' }, { coordinate: [181, 0] }, { coordinate: [0, NaN] },
    { coordinate: [0] }, { startsAt: null }, { expiresAt: publicEvent.startsAt },
    { biome: '' }, { biome: ' forest ' },
  ]) {
    assert.deepEqual(getPublicClaimEligibility({ ...publicEvent, ...invalid }, fix(), NOW), {
      eligible: false, reason: 'invalid-event', distanceMeters: null,
    });
  }
});

test('public and complete events share all physical location and activity gates', () => {
  const cases = [
    { position: fix() },
    { position: null },
    { position: fix({ coordinate: [COORDINATE[0], COORDINATE[1] + 0.001] }) },
    { position: fix({ accuracy: DEFAULT_CLAIM_RULES.maxAccuracyMeters }) },
    { position: fix({ accuracy: DEFAULT_CLAIM_RULES.maxAccuracyMeters + 1 }) },
    { position: fix({ accuracy: null }) },
    { position: fix({ timestamp: NOW - DEFAULT_CLAIM_RULES.maxFixAgeMs }) },
    { position: fix({ timestamp: NOW - DEFAULT_CLAIM_RULES.maxFixAgeMs - 1 }) },
    { position: fix({ mocked: true }) },
    { position: fix({ mocked: true }), options: { allowMocked: true } },
    { position: fix(), eventOverrides: { startsAt: NOW + 1 } },
    { position: fix(), eventOverrides: { expiresAt: NOW } },
    { position: fix(), now: NaN },
  ];
  for (const entry of cases) {
    const complete = event(1, 'forest-head', entry.eventOverrides);
    const { rewardItemId, ...publicEvent } = complete;
    const now = entry.now === undefined ? NOW : entry.now;
    assert.deepEqual(
      getPublicClaimEligibility(publicEvent, entry.position, now, entry.options),
      getClaimEligibility(complete, entry.position, now, entry.options),
    );
  }
});

test('an empty adventure does not turn the preview art catalog into owned items', () => {
  assert.deepEqual(initialAdventureState, { owned: [], claims: [], wardrobe: initialWardrobeState });
  assert.equal(getOwnedSetCount(initialAdventureState), 0);
  assert.equal(hasOwnedItem(initialAdventureState, 'forest-head'), false);
  assert.equal(adventureReducer(initialAdventureState, { type: 'equip', itemId: 'forest-head' }), initialAdventureState);
  assert.equal(adventureReducer(initialAdventureState, { type: 'wear-set', setId: 'forest' }), initialAdventureState);
});

test('a nearby eligible local claim commits reward and event receipt together without auto-equipping', () => {
  const result = localClaim();
  assert.equal(result.status, 'claimed');
  assert.equal(result.reason, null);
  assert.deepEqual(result.receipt, receipt());
  assert.deepEqual(result.state.owned, [receipt()]);
  assert.deepEqual(result.state.claims, [receipt()]);
  assert.deepEqual(result.state.wardrobe, initialWardrobeState);
  assert.deepEqual(initialAdventureState.owned, []);
  assert.equal(hasOwnedItem(result.state, 'forest-head'), true);
  assert.deepEqual(decodeAdventureState(encodeAdventureState(result.state)), result.state);
});

test('replaying a claimed event never replaces reward/time, even after expiry without a fix', () => {
  const first = localClaim();
  const changedEvent = event(1, 'cafe-hand', { id: id(1).toUpperCase() });
  const retry = localClaim(first.state, changedEvent, null, NOW + 500_000);
  assert.equal(retry.status, 'already-claimed');
  assert.equal(retry.state, first.state);
  assert.deepEqual(retry.receipt, first.receipt);
  assert.equal(retry.state.owned.length, 1);
  assert.equal(retry.state.claims.length, 1);
});

test('different events with the same item preserve its first acquisition and record both claims', () => {
  const first = localClaim();
  const second = localClaim(first.state, event(2), fix({ timestamp: NOW + 10 }), NOW + 10);
  assert.equal(second.status, 'claimed');
  assert.deepEqual(second.state.owned, [receipt()]);
  assert.deepEqual(second.state.claims, [receipt(), receipt(2, 'forest-head', NOW + 10)]);
  assert.deepEqual(decodeAdventureState(encodeAdventureState(second.state)), second.state);
});

test('distance gates use the actual position and rejected claims are non-mutating', () => {
  const farFix = fix({ coordinate: [COORDINATE[0], COORDINATE[1] + 0.001], cameraCoordinate: COORDINATE });
  const eligibility = getClaimEligibility(event(), farFix, NOW);
  assert.equal(eligibility.reason, 'too-far');
  assert.ok(eligibility.distanceMeters > DEFAULT_CLAIM_RULES.maxDistanceMeters);
  const result = localClaim(initialAdventureState, event(), farFix);
  assert.equal(result.status, 'rejected');
  assert.equal(result.state, initialAdventureState);
  assert.equal(result.receipt, null);
  const near = getClaimEligibility(event(), fix({ coordinate: [COORDINATE[0], COORDINATE[1] + 0.0004] }), NOW);
  assert.equal(near.eligible, true);
  assert.ok(near.distanceMeters > 40 && near.distanceMeters < 50);
  assert.ok(distanceMeters([179.9999, 0], [-179.9999, 0]) < 30, 'date-line crossing must use the short geographic distance');
});

test('freshness and precision limits are inclusive and missing accuracy cannot claim', () => {
  assert.equal(getClaimEligibility(event(), fix({ timestamp: NOW - 30_000, accuracy: 50 }), NOW).eligible, true);
  const failures = [
    [fix({ timestamp: NOW - 30_001 }), 'stale-fix'],
    [fix({ timestamp: NOW + 1 }), 'stale-fix'],
    [fix({ accuracy: 50.001 }), 'inaccurate-fix'],
    [fix({ accuracy: null }), 'accuracy-unavailable'],
    [fix({ accuracy: NaN }), 'invalid-fix'],
    [fix({ accuracy: -1 }), 'invalid-fix'],
    [fix({ timestamp: Infinity }), 'invalid-fix'],
    [fix({ coordinate: [181, 0] }), 'invalid-fix'],
    [fix({ coordinate: [0, -91] }), 'invalid-fix'],
    [fix({ coordinate: [NaN, 0] }), 'invalid-fix'],
    [fix({ coordinate: [0] }), 'invalid-fix'],
    [fix({ mocked: undefined }), 'invalid-fix'],
    [null, 'location-unavailable'],
  ];
  for (const [position, reason] of failures) {
    const result = localClaim(initialAdventureState, event(), position);
    assert.equal(result.reason, reason);
    assert.equal(result.state, initialAdventureState);
  }
});

test('mocked locations are allowed only by the explicit development option', () => {
  const position = fix({ mocked: true });
  assert.equal(getClaimEligibility(event(), position, NOW).reason, 'mocked-fix');
  assert.equal(getClaimEligibility(event(), position, NOW, { allowMocked: false }).reason, 'mocked-fix');
  assert.equal(getClaimEligibility(event(), position, NOW, { allowMocked: 'true' }).reason, 'mocked-fix');
  assert.equal(localClaim(initialAdventureState, event(), position, NOW, { allowMocked: true }).status, 'claimed');
});

test('event start and expiry gates apply before a new claim can commit', () => {
  assert.equal(getClaimEligibility(event(1, 'forest-head', { startsAt: NOW }), fix(), NOW).eligible, true);
  assert.equal(localClaim(initialAdventureState, event(1, 'forest-head', { startsAt: NOW + 1 })).reason, 'not-started');
  assert.equal(localClaim(initialAdventureState, event(1, 'forest-head', { expiresAt: NOW })).reason, 'expired');
  assert.equal(localClaim(initialAdventureState, event(), fix(), NaN).reason, 'invalid-time');
  for (const invalid of [
    { id: 'dev-not-a-uuid' }, { coordinate: [0, 91] }, { coordinate: [Infinity, 0] },
    { rewardItemId: 'invented-sword' }, { startsAt: NOW + 60_000 }, { expiresAt: null }, { biome: '' },
  ]) {
    const result = localClaim(initialAdventureState, event(1, 'forest-head', invalid));
    assert.equal(result.reason, 'invalid-event');
    assert.equal(result.state, initialAdventureState);
  }
});

test('one-click set requires all pieces owned, and equipment actions never alter receipts', () => {
  const partial = importServerReceipts(initialAdventureState, forestReceipts().slice(0, 5)).state;
  assert.equal(adventureReducer(partial, { type: 'wear-set', setId: 'forest' }), partial);
  let owned = importServerReceipts(initialAdventureState, forestReceipts()).state;
  assert.equal(getOwnedSetCount(owned), 6);
  assert.equal(getActiveSetEffect(owned.wardrobe), null, 'ownership alone must not enable the effect');
  const worn = adventureReducer(owned, { type: 'wear-set', setId: 'forest' });
  assert.ok(getActiveSetEffect(worn.wardrobe));
  assert.equal(adventureReducer(worn, { type: 'equip', itemId: 'cafe-hand' }), worn);
  owned = importServerReceipts(worn, [receipt(7, 'cafe-hand')]).state;
  const mixed = adventureReducer(owned, { type: 'equip', itemId: 'cafe-hand' });
  assert.equal(getActiveSetEffect(mixed.wardrobe), null);
  const missing = adventureReducer(worn, { type: 'unequip', slot: 'back' });
  assert.equal(getActiveSetEffect(missing.wardrobe), null);
  const cleared = adventureReducer(mixed, { type: 'clear' });
  assert.deepEqual(cleared.wardrobe, initialWardrobeState);
  assert.deepEqual(cleared.owned, mixed.owned);
  assert.deepEqual(cleared.claims, mixed.claims);
  assert.deepEqual(decodeAdventureState(encodeAdventureState(mixed)), mixed);
});

test('receipt import is idempotent and canonicalizes UUID case without granting duplicates', () => {
  const value = receipt(10);
  const upper = { ...value, eventId: value.eventId.toUpperCase() };
  const first = importServerReceipts(initialAdventureState, [value, upper]);
  assert.equal(first.status, 'imported');
  assert.equal(first.state.claims.length, 1);
  assert.equal(first.state.owned.length, 1);
  const retry = importServerReceipts(first.state, [upper]);
  assert.equal(retry.status, 'unchanged');
  assert.equal(retry.state, first.state);
  assert.equal(importServerReceipts(first.state, []).state, first.state);
  value.itemId = 'cafe-hand';
  assert.equal(first.state.claims[0].itemId, 'forest-head', 'caller mutation must not alter accepted state');
});

test('a receipt conflict or malformed later receipt rejects the whole batch atomically', () => {
  const existing = importServerReceipts(initialAdventureState, [receipt()]).state;
  const badBatches = [
    [receipt(2, 'forest-top'), receipt(1, 'cafe-hand')],
    [receipt(2, 'forest-top'), receipt(1, 'forest-head', NOW + 1)],
    [receipt(2, 'forest-top'), { ...receipt(3), itemId: 'invented' }],
    [receipt(2, 'forest-top'), { ...receipt(3), obtainedAt: 'today' }],
    [receipt(2, 'forest-top'), { ...receipt(3), eventId: 'bad-id' }],
    [receipt(2, 'forest-top'), { ...receipt(3), owned: true }],
    [receipt(2, 'forest-top'), receipt(2, 'cafe-hand')],
  ];
  for (const batch of badBatches) {
    const result = importServerReceipts(existing, batch);
    assert.equal(result.status, 'rejected');
    assert.equal(result.state, existing);
    assert.equal(existing.claims.length, 1);
    assert.equal(existing.owned.length, 1);
    assert.equal(hasOwnedItem(result.state, 'forest-top'), false);
  }
  assert.equal(importServerReceipts(existing, null).status, 'rejected');
});

test('server records for another event preserve the first recorded item source', () => {
  const first = importServerReceipts(initialAdventureState, [receipt(1, 'forest-head', NOW)]).state;
  const later = importServerReceipts(first, [receipt(2, 'forest-head', NOW - 100)]);
  assert.equal(later.status, 'imported');
  assert.deepEqual(later.state.owned, first.owned);
  assert.equal(later.state.claims.length, 2);
  assert.deepEqual(decodeAdventureState(encodeAdventureState(later.state)), later.state);
});

test('snapshot codec round-trips complete transaction and rejects unsupported or malformed envelopes', () => {
  assert.deepEqual(decodeAdventureState(encodeAdventureState(initialAdventureState)), initialAdventureState);
  for (const raw of [null, '', '{', 'null', '[]', '42',
    JSON.stringify({ ...envelope(initialAdventureState), version: 2 }),
    JSON.stringify({ ...envelope(initialAdventureState), version: '1' }),
    JSON.stringify({ ...envelope(initialAdventureState), inventory: [] }),
    JSON.stringify({ ...envelope(initialAdventureState), wardrobe: { equipped: {}, owned: [] } }),
  ]) assert.equal(decodeAdventureState(raw), null);
});

test('partial transactions, duplicate records, unowned clothes and wrong slots cannot restore', () => {
  const valid = localClaim().state;
  const r = receipt();
  const corrupt = [
    { ...valid, claims: [] },
    { ...valid, owned: [] },
    { ...valid, owned: [r, r] },
    { ...valid, claims: [r, r] },
    { ...valid, claims: [r, { ...r, eventId: r.eventId.toUpperCase() }] },
    { ...valid, owned: [{ ...r, eventId: id(2) }] },
    { ...valid, owned: [{ ...r, obtainedAt: NOW + 1 }] },
    { ...valid, owned: [{ ...r, itemId: 'unknown-item' }] },
    { ...valid, owned: [{ ...r, eventId: 'not-uuid' }] },
    { ...valid, claims: [{ ...r, obtainedAt: -1 }] },
    { ...valid, claims: [{ ...r, obtainedAt: Number.MAX_SAFE_INTEGER + 1 }] },
    { ...valid, wardrobe: { equipped: { ...initialWardrobeState.equipped, hand: 'cafe-hand' } } },
    { ...valid, wardrobe: { equipped: { ...initialWardrobeState.equipped, hand: 'forest-head' } } },
    { ...valid, wardrobe: { equipped: { ...initialWardrobeState.equipped, weapon: null } } },
  ];
  for (const state of corrupt) {
    assert.equal(decodeAdventureState(encoded(state)), null);
    assert.throws(() => encodeAdventureState(state), TypeError);
  }
});
