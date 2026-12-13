import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WARDROBE_ITEMS, WARDROBE_SLOTS, FOREST_SET_ID, initialWardrobeState,
  wardrobeReducer, getEquippedItems, getSetEquippedCount, getActiveSetEffect,
  encodeWardrobeState, decodeWardrobeState, formatChestAcquisition, RARITY_LABELS, SET_LABELS,
} from '../src/wardrobe-state.ts';

const wearForest = state => wardrobeReducer(state, { type: 'wear-set', setId: FOREST_SET_ID });
const equip = (state, itemId) => wardrobeReducer(state, { type: 'equip', itemId });
const payload = equipped => ({ version: 1, equipped });

test('every item has a localized theme and rarity, including both mixing samples', () => {
  assert.deepEqual(RARITY_LABELS, {
    common: '普通', uncommon: '优秀', rare: '稀有', epic: '史诗', legendary: '传说',
  });
  for (const { setId, rarity } of WARDROBE_ITEMS) {
    assert.ok(SET_LABELS[setId]);
    assert.ok(RARITY_LABELS[rarity]);
  }
  assert.equal(SET_LABELS.traveler, '初心旅人');
  assert.equal(SET_LABELS.cafe, '咖啡旅人');
});

test('chest provenance distinguishes practice and shows the local acquisition day', () => {
  const midnight = new Date(2026, 0, 1).getTime();
  assert.equal(formatChestAcquisition(midnight, false), '探索宝箱 · 2026/1/1');
  assert.equal(formatChestAcquisition(midnight - 1, true), '练习宝箱 · 2025/12/31');
  assert.equal(formatChestAcquisition(Number.MAX_SAFE_INTEGER, true), '练习宝箱');
});

test('empty base is safe, and samples do not claim collected inventory or an active effect', () => {
  assert.equal(WARDROBE_SLOTS.length, 6);
  assert.ok(Object.values(initialWardrobeState.equipped).every(itemId => itemId === null));
  assert.ok(Object.values(getEquippedItems(initialWardrobeState)).every(item => item === null));
  assert.equal(getSetEquippedCount(initialWardrobeState), 0);
  assert.equal(getActiveSetEffect(initialWardrobeState), null);
  assert.equal(WARDROBE_ITEMS.length, 8);
  assert.ok(WARDROBE_ITEMS.every(item => item.previewOnly));
  assert.equal(new Set(WARDROBE_ITEMS.map(item => item.id)).size, WARDROBE_ITEMS.length);
  assert.equal(Object.hasOwn(initialWardrobeState, 'owned'), false);
});

test('equipping a sample changes only its slot and leaves earlier state untouched', () => {
  const top = equip(initialWardrobeState, 'forest-top');
  const mixed = equip(top, 'traveler-head');
  assert.equal(mixed.equipped.top, 'forest-top');
  assert.equal(mixed.equipped.head, 'traveler-head');
  for (const slot of ['bottom', 'shoes', 'back', 'hand']) assert.equal(mixed.equipped[slot], null);
  assert.equal(top.equipped.head, null);
  assert.equal(initialWardrobeState.equipped.top, null);
  assert.equal(getEquippedItems(mixed).head.name, '旅行帽');
  assert.equal(getActiveSetEffect(mixed), null);
});

test('the effect starts only upon wearing the sixth forest piece, and every missing slot disables it', () => {
  let state = initialWardrobeState;
  const forest = WARDROBE_ITEMS.filter(item => item.setId === FOREST_SET_ID);
  for (const [index, item] of forest.entries()) {
    state = equip(state, item.id);
    assert.equal(getSetEquippedCount(state), index + 1);
    assert.equal(Boolean(getActiveSetEffect(state)), index === 5);
  }
  assert.deepEqual(getActiveSetEffect(state), { setId: FOREST_SET_ID, name: '森之精灵', effect: 'leaves' });
  for (const slot of WARDROBE_SLOTS) {
    const incomplete = wardrobeReducer(state, { type: 'unequip', slot });
    assert.equal(incomplete.equipped[slot], null);
    assert.equal(getSetEquippedCount(incomplete), 5);
    assert.equal(getActiveSetEffect(incomplete), null);
  }
  assert.equal(getSetEquippedCount(state), 6);
});

test('cross-theme head and hand independently disable the effect; one-click forest restores all slots', () => {
  const forest = wearForest(initialWardrobeState);
  for (const [itemId, slot] of [['traveler-head', 'head'], ['cafe-hand', 'hand']]) {
    const mixed = equip(forest, itemId);
    assert.equal(mixed.equipped[slot], itemId);
    assert.equal(getSetEquippedCount(mixed), 5);
    assert.equal(getActiveSetEffect(mixed), null);
    assert.deepEqual(wearForest(mixed), forest);
  }
  const mixed = equip(equip(forest, 'traveler-head'), 'cafe-hand');
  assert.equal(getSetEquippedCount(mixed), 4);
  assert.equal(getSetEquippedCount(mixed, 'traveler'), 1);
  assert.equal(getSetEquippedCount(mixed, 'cafe'), 1);
  assert.equal(getActiveSetEffect(mixed), null);
  assert.deepEqual(wardrobeReducer(mixed, { type: 'clear' }), initialWardrobeState);
  assert.deepEqual(wearForest(mixed), forest);
});

test('unknown samples, unavailable complete sets and invalid slots cannot change an outfit', () => {
  const state = equip(initialWardrobeState, 'forest-top');
  assert.equal(equip(state, 'not-a-real-item'), state);
  assert.equal(wardrobeReducer(state, { type: 'wear-set', setId: 'traveler' }), state);
  assert.equal(wardrobeReducer(state, { type: 'unequip', slot: 'weapon' }), state);
  assert.equal(equip(state, 'forest-top'), state);
  assert.equal(getActiveSetEffect({ equipped: {
    head: 'forest-top', top: 'forest-top', bottom: 'forest-bottom',
    shoes: 'forest-shoes', back: 'forest-back', hand: 'forest-hand',
  } }), null, 'duplicate or misplaced items cannot fake a complete set');
});

test('versioned persistence round-trips empty, full, missing and mixed outfits without inventing ownership', () => {
  const forest = wearForest(initialWardrobeState);
  const missing = wardrobeReducer(forest, { type: 'unequip', slot: 'back' });
  const mixed = equip(forest, 'cafe-hand');
  for (const state of [initialWardrobeState, forest, missing, mixed]) {
    const encoded = encodeWardrobeState(state);
    const saved = JSON.parse(encoded);
    assert.deepEqual(Object.keys(saved).sort(), ['equipped', 'version']);
    assert.equal(saved.version, 1);
    assert.deepEqual(decodeWardrobeState(encoded), state);
    assert.deepEqual(getActiveSetEffect(decodeWardrobeState(encoded)), getActiveSetEffect(state));
  }
});

test('corrupt or unsupported save envelopes are rejected instead of partly equipping items', () => {
  const base = { ...initialWardrobeState.equipped };
  const invalid = [
    null, '', '{', 'null', '[]', '42',
    JSON.stringify({ equipped: base }),
    JSON.stringify({ version: '1', equipped: base }),
    JSON.stringify({ version: 2, equipped: base }),
    JSON.stringify({ version: 1, equipped: null }),
    JSON.stringify({ version: 1, equipped: [] }),
    JSON.stringify({ version: 1, equipped: base, owned: ['forest-head'] }),
  ];
  for (const raw of invalid) assert.equal(decodeWardrobeState(raw), null, String(raw));
});

test('unknown, omitted, wrong-type or mismatched slots/items make an entire save invalid', () => {
  const base = { ...initialWardrobeState.equipped };
  const { head, ...missingHead } = base;
  const invalidEquipment = [
    missingHead,
    { ...base, weapon: null },
    { ...base, head: 1 },
    { ...base, head: false },
    { ...base, head: {} },
    { ...base, head: '' },
    { ...base, head: 'unknown-head' },
    { ...base, head: 'forest-hand' },
    { ...base, hand: 'traveler-head' },
  ];
  for (const equipped of invalidEquipment) {
    assert.equal(decodeWardrobeState(JSON.stringify(payload(equipped))), null);
    assert.throws(() => encodeWardrobeState({ equipped }), TypeError);
  }
});
