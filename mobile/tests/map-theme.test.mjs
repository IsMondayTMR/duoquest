import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validate } from '@mapbox/mapbox-gl-style-spec';
import { cameraSnapshot, INITIAL_CAMERA, PREVIEW_REGIONS } from '../src/map-theme.ts';

const style = JSON.parse(fs.readFileSync(new URL('../src/fantasy-style.json', import.meta.url), 'utf8'));

test('custom map is valid Mapbox Style v8 backed by live geographic vector data', () => {
  assert.deepEqual(validate(style).map(error => error.message), []);
  assert.equal(style.sources.streets.url, 'mapbox://mapbox.mapbox-streets-v8');
  assert.equal(style.sources.terrain.url, 'mapbox://mapbox.mapbox-terrain-v2');
  assert.ok(style.layers.every(layer => layer.type !== 'fill-extrusion' && layer.type !== 'raster'));
  assert.equal(style.terrain, undefined);
  const ids = style.layers.map(layer => layer.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const anchor of ['landuse', 'hill-shadow', 'waterways']) assert.ok(ids.includes(anchor));
  assert.ok(ids.indexOf('water') < ids.indexOf('buildings'));
  assert.ok(ids.indexOf('buildings') < ids.indexOf('road-labels'));
  assert.ok(style.layers.some(layer => layer['source-layer'] === 'building'));
});

test('camera snapshot preserves free-browsing view and handles world-wrap safely', () => {
  const view = cameraSnapshot({ center: [-122.4768, 37.7694], zoom: 14.25, heading: 70 });
  assert.deepEqual(view, { centerCoordinate: [-122.4768, 37.7694], zoomLevel: 14.25, heading: 70, pitch: 0 });
  const wrapped = cameraSnapshot({ center: [190, 95], zoom: 25, heading: -10 });
  assert.deepEqual(wrapped, { centerCoordinate: [-170, 85.0511], zoomLevel: 22, heading: 350, pitch: 0 });
  assert.equal(cameraSnapshot({ center: [NaN, 0], zoom: 10, heading: 0 }), null);
  assert.equal(cameraSnapshot({ center: [0], zoom: 10, heading: 0 }), null);
  assert.equal(cameraSnapshot({ center: [0, 0], zoom: Infinity, heading: 0 }), null);
  assert.equal(INITIAL_CAMERA.pitch, 0);
  assert.ok(PREVIEW_REGIONS.every(region => region.camera.pitch === 0));
});

test('runtime terrain textures have power-of-two PNG dimensions for repeating fills', () => {
  for (const texture of ['grass', 'forest', 'water', 'sand', 'snow', 'farmland']) {
    const data = fs.readFileSync(new URL(`../assets/map/v1/terrain/${texture}.png`, import.meta.url));
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    assert.equal(data.readUInt32BE(16), 256);
    assert.equal(data.readUInt32BE(20), 256);
  }
});
