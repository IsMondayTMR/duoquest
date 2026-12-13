import test from 'node:test';
import assert from 'node:assert/strict';
import { AdventureApiError, createAdventureApi, normalizeAdventureState, parseSupabaseConfiguration } from '../src/adventure-api.ts';

const eventA = '11111111-1111-4111-8111-111111111111';
const eventB = '22222222-2222-4222-8222-222222222222';
const at = '2026-12-11T12:00:00.123456+00:00';
const allEmpty = { head: null, top: null, bottom: null, shoes: null, back: null, hand: null };
const receipt = (id = eventA, item = 'forest-head', already = false) => ({ event_id: id, item_id: item, acquired_at: at, already_owned: already });
const snapshot = () => ({ owned: [receipt()], equipped: { ...allEmpty, head: 'forest-head' }, receipts: [receipt()], server_time: at });
const fix = { coordinate: [-122.4824, 37.7691], accuracy: 5, timestamp: Date.parse(at), mocked: false };
const apiFor = data => createAdventureApi({ rpc: async () => ({ data, error: null }) });
const invalid = error => error instanceof AdventureApiError && error.code === 'INVALID_RESPONSE';

test('authoritative snapshot normalizes timestamps, ownership and equipped slots together', async () => {
  const state = await apiFor(snapshot()).getState();
  assert.deepEqual(state.owned, [{ eventId: eventA, itemId: 'forest-head', obtainedAt: Date.parse(at) }]);
  assert.deepEqual(state.claims, state.owned);
  assert.equal(state.wardrobe.equipped.head, 'forest-head');
  assert.deepEqual(await apiFor({ owned: [], equipped: allEmpty, receipts: [] }).getState(), {
    owned: [], claims: [], wardrobe: { equipped: allEmpty },
  });
});

test('duplicate-item receipts retain one ownership even if sub-millisecond SQL times tie', () => {
  const payload = snapshot();
  payload.receipts = [receipt(eventB, 'forest-head', true), receipt()];
  const state = normalizeAdventureState(payload);
  assert.equal(state.owned.length, 1);
  assert.equal(state.claims.length, 2);
  assert.equal(state.claims[0].eventId, eventA);
});

test('malformed ownership, receipt conflicts, unknown items and unowned equipment reject the whole response', () => {
  const changes = [
    value => { value.equipped.top = 'forest-top'; },
    value => { value.owned[0].item_id = 'unknown'; },
    value => { value.receipts[0].event_id = eventB; },
    value => { value.receipts.push(receipt()); },
    value => { value.receipts[0].already_owned = true; },
    value => { value.receipts[0].acquired_at = '2026-02-31T12:00:00Z'; },
    value => { delete value.equipped.back; },
    value => { value.equipped.unknown = null; },
  ];
  for (const change of changes) { const value = snapshot(); change(value); assert.throws(() => normalizeAdventureState(value), invalid); }
});

test('nearby lookup uses its browsing origin and strips hidden reward fields', async () => {
  const calls = [];
  const raw = { id: eventA, title: '林间宝箱', safe_label: '开发测试区域', longitude: -122.48, latitude: 37.76, biome: 'forest',
    starts_at: at, ends_at: '2027-01-01T00:00:00Z', distance_m: 25, claimed: false, is_development: true, reward_item_id: 'secret-reward' };
  const api = createAdventureApi({ rpc: async (name, args) => { calls.push({ name, args }); return { data: [raw], error: null }; } });
  const [chest] = await api.listNearby([-122.48, 37.76], 500);
  assert.deepEqual(calls, [{ name: 'get_nearby_events', args: { p_latitude: 37.76, p_longitude: -122.48, p_radius_m: 500 } }]);
  assert.equal(chest.safeLabel, raw.safe_label);
  assert.equal(chest.isDevelopment, true);
  assert.equal(chest.distanceMeters, 25);
  assert.equal(chest.rewardItemId, undefined);
  assert.equal(chest.reward_item_id, undefined);
  await assert.rejects(apiFor([{ ...raw, latitude: 100 }]).listNearby(fix), invalid);
  await assert.rejects(apiFor([raw, raw]).listNearby(fix), invalid);
});

test('claims send the device fix, never a view coordinate or client-selected reward', async () => {
  const calls = [];
  const api = createAdventureApi({ rpc: async (name, args) => { calls.push({ name, args }); return { data: { ...receipt(), idempotent: false }, error: null }; } });
  const result = await api.claimChest(eventA, fix);
  assert.equal(result.receipt.itemId, 'forest-head');
  assert.equal(result.idempotent, false);
  assert.equal(result.alreadyOwned, false);
  assert.deepEqual(calls, [{ name: 'claim_chest', args: { p_event_id: eventA, p_latitude: fix.coordinate[1], p_longitude: fix.coordinate[0], p_accuracy_m: 5, p_fix_captured_at: new Date(fix.timestamp).toISOString() } }]);
  assert.equal((await apiFor({ ...receipt(), idempotent: true }).claimChest(eventA, fix)).idempotent, true);
  await assert.rejects(apiFor({ ...receipt(eventB), idempotent: false }).claimChest(eventA, fix), invalid);
});

test('invalid request fields fail before calling the remote service', async () => {
  let calls = 0;
  const api = createAdventureApi({ rpc: async () => { calls += 1; return { data: null, error: null }; } });
  const rejected = error => error instanceof AdventureApiError && error.code === 'INVALID_REQUEST';
  await assert.rejects(api.listNearby([190, 40]), rejected);
  await assert.rejects(api.listNearby(fix, 10001), rejected);
  await assert.rejects(api.claimChest('not-an-event', fix), rejected);
  await assert.rejects(api.claimChest(eventA, { ...fix, accuracy: null }), rejected);
  await assert.rejects(api.claimChest(eventA, { ...fix, accuracy: 0 }), rejected);
  await assert.rejects(api.claimChest(eventA, { ...fix, mocked: true }), rejected);
  await assert.rejects(api.equipCosmetic('top', 'forest-head'), rejected);
  await assert.rejects(api.equipOutfit({ ...allEmpty, head: 'forest-top' }), rejected);
  assert.equal(calls, 0);
});

test('single-slot and complete outfit changes return validated authoritative state', async () => {
  const calls = [];
  const api = createAdventureApi({ rpc: async (name, args) => { calls.push({ name, args }); return { data: snapshot(), error: null }; } });
  assert.equal((await api.equipCosmetic('head', 'forest-head')).wardrobe.equipped.head, 'forest-head');
  assert.equal((await api.equipOutfit({ ...allEmpty, head: 'forest-head' })).owned.length, 1);
  assert.deepEqual(calls, [
    { name: 'equip_cosmetic', args: { p_slot: 'head', p_item_id: 'forest-head' } },
    { name: 'equip_outfit', args: { p_equipped: { ...allEmpty, head: 'forest-head' } } },
  ]);
});

test('RPC and transport failures reveal safe errors instead of raw server messages', async () => {
  const denied = createAdventureApi({ rpc: async () => ({ data: null, error: { code: 'P0001', message: 'ITEM_NOT_OWNED' } }) });
  await assert.rejects(denied.getState(), error => error.code === 'ITEM_NOT_OWNED');
  const unexpected = createAdventureApi({ rpc: async () => ({ data: null, error: { message: 'raw token=private-value' } }) });
  await assert.rejects(unexpected.getState(), error => error.code === 'RPC_ERROR' && !error.message.includes('private-value'));
  const offline = createAdventureApi({ rpc: async () => { throw new Error('URL contains credentials'); } });
  await assert.rejects(offline.getState(), error => error.code === 'NETWORK_ERROR' && !error.message.includes('credentials'));
});

test('client configuration accepts publishable or legacy anon keys and isolates projects', () => {
  const key = 'sb_publishable_1234567890ABCDEF';
  const config = parseSupabaseConfiguration('https://one.supabase.co/', key);
  assert.equal(config.url, 'https://one.supabase.co');
  assert.equal(config.host, 'one.supabase.co');
  assert.match(config.namespace, /^[a-z0-9-]+$/);
  assert.notEqual(config.namespace, parseSupabaseConfiguration('https://two.supabase.co', key).namespace);
  const jwt = role => `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`;
  assert.ok(parseSupabaseConfiguration('https://one.supabase.co', jwt('anon')));
  assert.equal(parseSupabaseConfiguration('https://one.supabase.co', jwt('service_role')), null);
  assert.equal(parseSupabaseConfiguration('https://one.supabase.co', 'sb_secret_do_not_ship'), null);
  assert.equal(parseSupabaseConfiguration('http://example.com', key), null);
  assert.equal(parseSupabaseConfiguration('https://username:password@example.com', key), null);
  assert.equal(parseSupabaseConfiguration('https://example.com?token=bad', key), null);
  assert.ok(parseSupabaseConfiguration('http://10.0.2.2:54321', key));
  assert.equal(parseSupabaseConfiguration(undefined, key), null);
});
