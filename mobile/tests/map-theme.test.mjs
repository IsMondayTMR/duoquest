import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { expression, latest, validate } from '@mapbox/mapbox-gl-style-spec';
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
  // React Native inserts the painted textures between these style layers.
  const order = ['land', 'cover', 'landuse', 'hill-shadow', 'ridge-contours', 'waterways', 'shore-bank',
    'water', 'shore-lagoon', 'shore-foam', 'buildings', 'roof-trim', 'road-major-labels'];
  assert.deepEqual(ids.filter(id => order.includes(id)), order);
});

test('overview keeps place names and de-emphasizes roofs and street labels until zoomed in', () => {
  const layer = id => style.layers.find(item => item.id === id);
  const overview = INITIAL_CAMERA.zoomLevel;
  const detail = 17;
  const opacity = expression.createPropertyExpression(layer('buildings').paint['fill-opacity'], latest.paint_fill['fill-opacity']);
  assert.equal(opacity.result, 'success');
  assert.ok(opacity.value.evaluate({ zoom: overview }) < opacity.value.evaluate({ zoom: detail }));
  for (const id of ['road-major-labels', 'road-labels']) {
    assert.ok(layer(id).minzoom > overview && layer(id).minzoom <= detail);
  }
  for (const id of ['city-labels', 'natural-labels']) {
    const field = expression.createExpression(layer(id).layout['text-field']);
    assert.equal(field.result, 'success');
    assert.equal(field.value.evaluate({ zoom: overview }, { properties: { name: '太浩湖' } }), '太浩湖');
    assert.ok(layer(id).minzoom <= overview);
  }
});

test('warm roofs appear at street zoom while outlines stay subdued behind pins', () => {
  const opacity = (id, zoom) => {
    const layer = style.layers.find(item => item.id === id);
    const key = layer.type + '-opacity';
    const result = expression.createPropertyExpression(layer.paint[key], latest['paint_' + layer.type][key]);
    assert.equal(result.result, 'success');
    return result.value.evaluate({ zoom });
  };
  assert.equal(opacity('buildings', INITIAL_CAMERA.zoomLevel), 0);
  assert.ok(opacity('buildings', 15) >= 0.18);
  assert.ok(opacity('buildings', 16) >= 0.3);
  assert.equal(style.layers.find(layer => layer.id === 'road-path-line').paint['line-dasharray'], undefined);
  for (const zoom of [15, 16, 17, 18]) {
    assert.ok(opacity('buildings', zoom) <= 0.4);
    assert.ok(opacity('roof-shadow', zoom) <= 0.15);
    assert.ok(opacity('roof-trim', zoom) <= 0.5);
    assert.ok(opacity('road-major-casing', zoom) < opacity('road-major-line', zoom));
  }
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
  // Check the files that Metro actually bundles, even if an older asset set remains on disk.
  const source = new URL('../src/FantasyLayers.tsx', import.meta.url);
  const imports = fs.readFileSync(source, 'utf8').matchAll(/['"]dq-([\w-]+)['"]:\s*require\(['"]([^'"]+)['"]\)/g);
  const paths = new Map(Array.from(imports, ([, id, path]) => [id, path]));
  for (const texture of ['grass', 'canopy', 'forest', 'water', 'sand', 'snow', 'farmland']) {
    assert.ok(paths.has(texture), texture);
    const data = fs.readFileSync(new URL(paths.get(texture), source));
    assert.equal(data.subarray(1, 4).toString(), 'PNG');
    const size = data.readUInt32BE(16);
    assert.equal(size, data.readUInt32BE(20));
    assert.ok(size >= 128 && size <= 1024 && Number.isInteger(Math.log2(size)), texture);
  }
});
