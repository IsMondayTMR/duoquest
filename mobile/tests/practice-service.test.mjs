import test from 'node:test';
import assert from 'node:assert/strict';
import { AdventureApiError } from '../src/adventure-api.ts';
import { createAdventureController } from '../src/adventure-controller.ts';
import { initialAdventureState } from '../src/adventure-state.ts';
import { createPracticeService } from '../src/practice-service.ts';
import { getActiveSetEffect } from '../src/wardrobe-state.ts';

const now = () => 1_800_000_000_000;
const fix = { coordinate: [-122.47683, 37.76942], accuracy: 6, timestamp: now(), mocked: true };
const wearSet = { type: 'wear-set', setId: 'forest' };

function harness() {
  const saved = new Map([['duoquest-auth-example', 'unchanged']]);
  const storage = {
    async getItem(key) { return saved.get(key) ?? null; },
    async removeItem(key) {
      if (h.failWrites) throw Error('private detail');
      saved.delete(key);
    },
    async setItem(key, value) {
      if (h.failWrites) throw Error('private detail');
      saved.set(key, value);
    },
  };
  const h = { saved, fix, failWrites: false, open: () =>
    createAdventureController(createPracticeService(storage, now), () => h.fix, now) };
  return h;
}

async function findChest(controller) {
  await controller.search();
  const { chests } = controller.getSnapshot();
  assert.equal(chests.length, 1);
  return chests[0];
}

test('practice requires opt-in and restores receipts and equipment without storing GPS', async () => {
  const h = harness();
  const c = h.open();
  await c.restore();
  assert.equal(c.getSnapshot().inventory, null);
  assert.equal(h.saved.size, 1);
  await c.start();
  assert.deepEqual(c.getSnapshot().inventory, initialAdventureState);
  const chest = await findChest(c);
  assert.deepEqual(chest.coordinate, fix.coordinate);
  assert.equal('rewardItemId' in chest, false);
  assert.equal((await findChest(c)).id, chest.id);
  await Promise.all([c.claim(chest.id), c.claim(chest.id)]);
  await c.claim(chest.id);
  assert.equal(c.getSnapshot().inventory.claims.length, 1);
  assert.equal(c.getSnapshot().reward.receipt.itemId, 'forest-head');
  await c.equip({ type: 'equip', itemId: 'forest-head' });
  const reopened = h.open();
  await reopened.restore();
  assert.equal(reopened.getSnapshot().inventory.wardrobe.equipped.head, 'forest-head');
  assert.deepEqual(reopened.getSnapshot().inventory, c.getSnapshot().inventory);
  assert.notEqual((await findChest(reopened)).id, chest.id);
  assert.doesNotMatch(JSON.stringify([...h.saved]), /122\.47683|37\.76942|coordinate/);
});

test('practice accepts simulated GPS but still needs a fresh, accurate fix near the chest', async () => {
  const h = harness();
  const c = h.open();
  await c.start();
  const chest = await findChest(c);
  for (const invalid of [null, { ...fix, timestamp: now() - 31_000 }, { ...fix, accuracy: 95 },
    { ...fix, coordinate: [-122.47, 37.77] }]) {
    h.fix = invalid;
    await c.claim(chest.id);
    assert.ok(c.getSnapshot().error);
    assert.equal(c.getSnapshot().reward, null);
    assert.deepEqual(c.getSnapshot().inventory, initialAdventureState);
  }
  h.fix = fix;
  await c.claim(chest.id);
  assert.equal(c.getSnapshot().inventory.owned.length, 1);
});

test('six distinct chests unlock the forest set, clearing the outfit keeps the collection', async () => {
  const c = harness().open();
  await c.start();
  for (let count = 0; count < 6; count++) {
    await c.equip(wearSet);
    await c.equip({ type: 'equip', itemId: 'traveler-head' });
    assert.deepEqual(c.getSnapshot().inventory.wardrobe, initialAdventureState.wardrobe);
    await c.claim((await findChest(c)).id);
    assert.equal(c.getSnapshot().inventory.owned.length, count + 1);
  }
  await c.search();
  assert.deepEqual(c.getSnapshot().chests, []);
  await c.equip(wearSet);
  assert.ok(getActiveSetEffect(c.getSnapshot().inventory.wardrobe));
  await c.equip({ type: 'clear' });
  assert.deepEqual(c.getSnapshot().inventory.wardrobe, initialAdventureState.wardrobe);
  assert.equal(c.getSnapshot().inventory.owned.length, 6);
});

test('failed practice writes never grant a reward and a retry persists once', async () => {
  const h = harness();
  const c = h.open();
  await c.start();
  const { id } = await findChest(c);
  h.failWrites = true;
  await c.claim(id);
  assert.equal(c.getSnapshot().error, new AdventureApiError('PRACTICE_WRITE_FAILED').message);
  assert.equal(c.getSnapshot().reward, null);
  assert.deepEqual(c.getSnapshot().inventory, initialAdventureState);
  h.failWrites = false;
  await c.claim(id);
  assert.equal(c.getSnapshot().error, null);
  assert.equal(c.getSnapshot().inventory.claims.length, 1);
});

test('a valid inventory from outside the practice sequence is neither imported nor overwritten', async () => {
  const h = harness();
  const c = h.open();
  await c.start();
  await c.claim((await findChest(c)).id);
  const key = [...h.saved.keys()].find(name => name.startsWith('duoquest-practice-'));
  const unrelated = h.saved.get(key).replaceAll('forest-head', 'traveler-head');
  h.saved.set(key, unrelated);
  const reopened = h.open();
  await reopened.restore();
  assert.equal(reopened.getSnapshot().error, new AdventureApiError('PRACTICE_READ_FAILED').message);
  await reopened.start();
  assert.equal(reopened.getSnapshot().inventory, null);
  assert.equal(h.saved.get(key), unrelated);
});

test('ending clears only practice, including the active chest and reward, and requires opt-in again', async () => {
  const h = harness();
  const c = h.open();
  await c.start();
  const { id } = await findChest(c);
  await c.claim(id);
  h.failWrites = true;
  await c.endPractice();
  assert.equal(c.getSnapshot().inventory.owned.length, 1);
  h.failWrites = false;
  await c.endPractice();
  assert.equal(c.getSnapshot().inventory, null);
  assert.equal(c.getSnapshot().chests, null);
  assert.equal(c.getSnapshot().reward, null);
  const reopened = h.open();
  await reopened.restore();
  assert.equal(reopened.getSnapshot().inventory, null);
  await reopened.start();
  assert.deepEqual(reopened.getSnapshot().inventory, initialAdventureState);
  assert.equal((await findChest(reopened)).id, id);
  assert.equal(h.saved.get('duoquest-auth-example'), 'unchanged');
});
