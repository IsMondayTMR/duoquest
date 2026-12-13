import assert from 'node:assert/strict';
import test from 'node:test';
import { createTravelerPreference } from '../src/traveler-preference.ts';

test('the initial traveler is local, persists across restart and leaves other data intact', async () => {
  const records = new Map([['duoquest-practice-forest-v1', 'practice'], ['duoquest-auth-example', 'auth']]);
  const storage = {
    async getItem(key) { return records.get(key) ?? null; },
    async setItem(key, value) { records.set(key, value); },
  };
  const first = createTravelerPreference(storage);
  await first.restore();
  assert.deepEqual(first.getSnapshot(), { traveler: 'girl', status: 'ready' });
  assert.equal(records.size, 2);
  await first.selectTraveler('boy');
  const next = createTravelerPreference(storage);
  await next.restore();
  assert.deepEqual(next.getSnapshot(), { traveler: 'boy', status: 'ready' });
  assert.deepEqual([...records], [
    ['duoquest-practice-forest-v1', 'practice'], ['duoquest-auth-example', 'auth'], ['duoquest-traveler-v1', 'boy'],
  ]);
});

test('the picker cannot overwrite an unread selection or restore over a newer tap', async () => {
  const reads = [];
  const writes = [];
  const pref = createTravelerPreference({
    getItem: () => new Promise(resolve => reads.push(resolve)),
    async setItem(_, value) { writes.push(value); },
  });
  const first = pref.restore();
  const second = pref.restore();
  await pref.selectTraveler('boy');
  assert.deepEqual(writes, []);
  reads[1]('boy');
  await second;
  await pref.selectTraveler('girl');
  reads[0]('boy');
  await first;
  assert.equal(pref.getSnapshot().traveler, 'girl');
  assert.deepEqual(writes, ['girl']);
});

test('rapid changes save in order and a superseded failure cannot affect the last choice', async () => {
  const writes = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const pref = createTravelerPreference({
    async getItem() { return null; },
    async setItem(_, value) {
      writes.push(value);
      if (writes.length === 1) { await gate; throw Error('write failed'); }
    },
  });
  await pref.restore();
  const first = pref.selectTraveler('boy');
  pref.selectTraveler('girl');
  const last = pref.selectTraveler('boy');
  await Promise.resolve();
  assert.deepEqual(writes, ['boy']);
  release();
  await first;
  assert.equal(pref.getSnapshot().status, 'ready');
  await last;
  assert.deepEqual(writes, ['boy', 'girl', 'boy']);
  assert.deepEqual(pref.getSnapshot(), { traveler: 'boy', status: 'ready' });
});

test('read failures and invalid IDs never overwrite data and an explicit failed save can be retried', async () => {
  let reads = 0;
  let writes = 0;
  const pref = createTravelerPreference({
    async getItem() {
      if (++reads === 1) throw Error('read failed');
      return reads === 2 ? 'unrecognized' : 'boy';
    },
    async setItem() { if (++writes === 1) throw Error('write failed'); },
  });
  await pref.restore();
  assert.equal(pref.getSnapshot().status, 'read-error');
  await pref.restore();
  assert.equal(pref.getSnapshot().status, 'read-error');
  await pref.restore();
  assert.equal(pref.getSnapshot().traveler, 'boy');
  assert.equal(writes, 0);
  await pref.selectTraveler('girl');
  assert.deepEqual(pref.getSnapshot(), { traveler: 'girl', status: 'save-error' });
  await pref.selectTraveler('girl');
  assert.equal(writes, 2);
  assert.deepEqual(pref.getSnapshot(), { traveler: 'girl', status: 'ready' });
});
