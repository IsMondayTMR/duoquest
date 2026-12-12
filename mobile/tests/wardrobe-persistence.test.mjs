import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initialWardrobeState, wardrobeReducer, encodeWardrobeState, decodeWardrobeState,
} from '../src/wardrobe-state.ts';
import {
  WARDROBE_PRIMARY_KEY as PRIMARY, WARDROBE_BACKUP_KEY as BACKUP,
  loadWardrobe, saveWardrobe,
} from '../src/wardrobe-persistence.ts';

const forest = wardrobeReducer(initialWardrobeState, { type: 'wear-set', setId: 'forest' });
const mixed = wardrobeReducer(forest, { type: 'equip', itemId: 'cafe-hand' });
const single = wardrobeReducer(initialWardrobeState, { type: 'equip', itemId: 'traveler-head' });

class FakeStorage {
  constructor(entries = []) { this.files = new Map(entries); }
  readErrors = new Set();
  writes = [];
  failWrite = null;
  read(key) {
    if (this.readErrors.has(key)) throw new Error('read unavailable');
    return this.files.get(key) ?? null;
  }
  write(key, raw) {
    this.writes.push({ key, raw });
    if (key === this.failWrite) {
      this.files.set(key, raw.slice(0, 20));
      throw new Error('disk full after partial write');
    }
    this.files.set(key, raw);
  }
}

test('first launch is empty and loading never creates a record', () => {
  const storage = new FakeStorage();
  assert.deepEqual(loadWardrobe(storage), { state: initialWardrobeState, status: 'empty' });
  assert.equal(storage.files.size, 0);
  assert.equal(storage.writes.length, 0);
});

test('valid primary wins even if backup is invalid or unreadable', () => {
  const storage = new FakeStorage([[PRIMARY, encodeWardrobeState(forest)], [BACKUP, '{broken']]);
  storage.readErrors.add(BACKUP);
  assert.deepEqual(loadWardrobe(storage), { state: forest, status: 'saved' });
  assert.equal(storage.writes.length, 0);
});

test('first save seeds a safe base backup before saving the selected outfit', () => {
  const storage = new FakeStorage();
  saveWardrobe(storage, forest);
  assert.deepEqual(storage.writes.map(write => write.key), [BACKUP, PRIMARY]);
  assert.deepEqual(decodeWardrobeState(storage.read(BACKUP)), initialWardrobeState);
  assert.deepEqual(loadWardrobe(storage), { state: forest, status: 'saved' });
});

test('each successful replacement preserves the previous validated primary', () => {
  const storage = new FakeStorage([[PRIMARY, encodeWardrobeState(forest)]]);
  saveWardrobe(storage, mixed);
  assert.deepEqual(decodeWardrobeState(storage.read(BACKUP)), forest);
  assert.deepEqual(loadWardrobe(storage), { state: mixed, status: 'saved' });
  saveWardrobe(storage, single);
  assert.deepEqual(decodeWardrobeState(storage.read(BACKUP)), mixed);
  assert.deepEqual(loadWardrobe(storage), { state: single, status: 'saved' });
});

test('a partially failed primary write throws and a fresh launch recovers the previous outfit', () => {
  const storage = new FakeStorage([[PRIMARY, encodeWardrobeState(forest)]]);
  storage.failWrite = PRIMARY;
  assert.throws(() => saveWardrobe(storage, mixed), /partial write/);
  assert.equal(decodeWardrobeState(storage.files.get(PRIMARY)), null);
  assert.deepEqual(decodeWardrobeState(storage.files.get(BACKUP)), forest);
  const restarted = new FakeStorage([...storage.files]);
  assert.deepEqual(loadWardrobe(restarted), { state: forest, status: 'recovered' });
  assert.equal(restarted.writes.length, 0);
});

test('a partially failed backup write does not touch the valid primary', () => {
  const primary = encodeWardrobeState(forest);
  const storage = new FakeStorage([[PRIMARY, primary], [BACKUP, encodeWardrobeState(single)]]);
  storage.failWrite = BACKUP;
  assert.throws(() => saveWardrobe(storage, mixed), /partial write/);
  assert.deepEqual(storage.writes.map(write => write.key), [BACKUP]);
  assert.equal(storage.files.get(PRIMARY), primary);
  assert.deepEqual(loadWardrobe(new FakeStorage([...storage.files])), { state: forest, status: 'saved' });
});

test('invalid or absent primary cannot overwrite an existing valid backup', () => {
  for (const primary of [null, '{truncated']) {
    const backup = encodeWardrobeState(forest);
    const entries = [[BACKUP, backup]];
    if (primary !== null) entries.push([PRIMARY, primary]);
    const storage = new FakeStorage(entries);
    assert.deepEqual(loadWardrobe(storage), { state: forest, status: 'recovered' });
    storage.failWrite = PRIMARY;
    assert.throws(() => saveWardrobe(storage, mixed), /partial write/);
    assert.deepEqual(storage.writes.map(write => write.key), [PRIMARY]);
    assert.equal(storage.files.get(BACKUP), backup);
    assert.deepEqual(loadWardrobe(new FakeStorage([...storage.files])), { state: forest, status: 'recovered' });
    storage.failWrite = null;
    saveWardrobe(storage, mixed);
    assert.equal(storage.files.get(BACKUP), backup);
    assert.deepEqual(loadWardrobe(storage), { state: mixed, status: 'saved' });
  }
});

test('unreadable primary recovers backup, which also protects a later attempted save', () => {
  const backup = encodeWardrobeState(mixed);
  const storage = new FakeStorage([[PRIMARY, 'unreadable bytes'], [BACKUP, backup]]);
  storage.readErrors.add(PRIMARY);
  assert.deepEqual(loadWardrobe(storage), { state: mixed, status: 'recovered' });
  saveWardrobe(storage, single);
  assert.equal(storage.files.get(BACKUP), backup);
  assert.deepEqual(storage.writes.map(write => write.key), [PRIMARY]);
  storage.readErrors.delete(PRIMARY);
  assert.deepEqual(loadWardrobe(storage), { state: single, status: 'saved' });
});

test('without a valid primary, unreadable backup aborts saving rather than erasing unknown data', () => {
  const backup = encodeWardrobeState(forest);
  const storage = new FakeStorage([[BACKUP, backup]]);
  storage.readErrors.add(BACKUP);
  assert.deepEqual(loadWardrobe(storage), { state: initialWardrobeState, status: 'invalid' });
  assert.throws(() => saveWardrobe(storage, single), /Cannot verify wardrobe backup/);
  assert.equal(storage.writes.length, 0);
  assert.equal(storage.files.get(BACKUP), backup);
  assert.equal(storage.files.has(PRIMARY), false);
});

test('first-save failure still leaves a valid base backup for restart', () => {
  const storage = new FakeStorage();
  storage.failWrite = PRIMARY;
  assert.throws(() => saveWardrobe(storage, forest), /partial write/);
  assert.deepEqual(loadWardrobe(new FakeStorage([...storage.files])), {
    state: initialWardrobeState, status: 'recovered',
  });
});

test('bad primary and backup use strict decode and do not silently invent a partial outfit', () => {
  const emptySlots = { ...initialWardrobeState.equipped };
  const invalid = [
    '{broken', 'null',
    JSON.stringify({ version: 2, equipped: emptySlots }),
    JSON.stringify({ version: 1, equipped: { ...emptySlots, head: 'forest-hand' } }),
    JSON.stringify({ version: 1, equipped: { ...emptySlots, hand: 'unknown-item' } }),
    JSON.stringify({ version: 1, equipped: { ...emptySlots, weapon: null } }),
  ];
  for (const raw of invalid) {
    const storage = new FakeStorage([[PRIMARY, raw], [BACKUP, raw]]);
    assert.deepEqual(loadWardrobe(storage), { state: initialWardrobeState, status: 'invalid' });
    assert.equal(storage.writes.length, 0);
    saveWardrobe(storage, single);
    assert.deepEqual(decodeWardrobeState(storage.read(BACKUP)), initialWardrobeState);
    assert.deepEqual(loadWardrobe(storage), { state: single, status: 'saved' });
  }
});

test('invalid new state fails validation before any reads or writes', () => {
  const storage = {
    read() { assert.fail('invalid state must not access storage'); },
    write() { assert.fail('invalid state must not access storage'); },
  };
  assert.throws(() => saveWardrobe(storage, {
    equipped: { ...initialWardrobeState.equipped, head: 'forest-hand' },
  }), TypeError);
});
