import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { avatarLayers } from '../src/avatar-layers.ts';
import { initialWardrobeState, WARDROBE_ITEMS, WARDROBE_SLOTS } from '../src/wardrobe-state.ts';

const root = new URL('../assets/avatar/traveler-v2/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root), 'utf8'));

test('all registered avatar layers share the same transparent canvas and foot anchor', () => {
  const source = readFileSync(new URL('../src/avatar-assets.ts', import.meta.url), 'utf8');
  const registered = new Map(Array.from(source.matchAll(/'dq-([\w-]+)': require\('..\/assets\/avatar\/traveler-v2\/([\w-]+\.png)'\)/g),
    ([,id,file]) => [id,file]));
  assert.deepEqual(manifest.anchor, {x: 256, y: 590});
  assert.deepEqual(manifest.order, ['effect', 'back', 'shoes', 'top', 'bottom', 'base', 'head', 'hand']);
  assert.equal(registered.size, 16);
  assert.equal(manifest.files.length, registered.size);
  assert.equal(new Set(manifest.files.map(file => file.sha256)).size, registered.size, 'Each layer needs distinct artwork');
  for (const { id, file, sha256 } of manifest.files) {
    assert.equal(registered.get(id), file);
    const data = readFileSync(new URL(file, root));
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    assert.equal(data.readUInt32BE(16), manifest.width);
    assert.equal(data.readUInt32BE(20), manifest.height);
    assert.equal(data[25], 6, 'RGBA ' + id);
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256, id);
  }
});

test('each traveler has a unique pose only for the complete forest set across 144 outfits', () => {
  const images = new Set(manifest.files.map(asset => 'dq-' + asset.id));
  let outfits = [initialWardrobeState.equipped];
  for (const slot of WARDROBE_SLOTS) {
    const choices = [null, ...WARDROBE_ITEMS.filter(item => item.slot === slot).map(item => item.id)];
    outfits = outfits.flatMap(equipped => choices.map(item => ({ ...equipped, [slot]: item })));
  }
  assert.equal(outfits.length, 144);
  assert.deepEqual(avatarLayers(initialWardrobeState), avatarLayers(initialWardrobeState, 'girl'));
  for (const traveler of ['girl', 'boy']) for (const equipped of outfits) {
    const layers = avatarLayers({ equipped }, traveler);
    assert.deepEqual(layers.map(layer => layer.slot), manifest.order);
    for (const { image } of layers) assert.ok(images.has(image), image);
    const visible = Object.fromEntries(layers.filter(layer => layer.visible).map(layer => [layer.slot, layer.image]));
    const complete = WARDROBE_SLOTS.every(slot => equipped[slot] === 'forest-' + slot);
    if (complete) {
      assert.deepEqual(visible, { base: `dq-${traveler}-forest-pose`, effect: 'dq-forest-effect' });
      continue;
    }
    const expected = {
      base: `dq-${traveler}-face`, shoes: 'dq-starter-shoes', top: 'dq-starter-top', bottom: 'dq-starter-bottom',
    };
    for (const [slot, id] of Object.entries(equipped)) {
      if (id) expected[slot] = 'dq-' + id;
    }
    assert.deepEqual(visible, expected);
  }
});
