import assert from 'node:assert/strict';
import test from 'node:test';
import { photoOverview } from '../src/photo-overview.ts';

const visit = (longitude, latitude) => ({ place: { longitude, latitude } });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('overview fits the short longitude span and uses a 512 pixel world at zoom zero', () => {
  const wrapped = photoOverview([visit(178, 0), visit(-178, 0), visit(179, 0)], 256, 400);
  near(Math.abs(wrapped.centerCoordinate[0]), 180);
  near(wrapped.zoomLevel, Math.log2(256 * 360 / (4 * 512)));
  const londonParis = photoOverview([visit(0, 51.5), visit(2.35, 48.85)], 500, 100);
  const y = lat => Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI);
  near(y(londonParis.centerCoordinate[1]), (y(51.5) + y(48.85)) / 2);
  near(512 * 2 ** londonParis.zoomLevel * (y(51.5) - y(48.85)), 100);
});

test('both edges of the dateline coincide and invalid locations are ignored', () => {
  const frame = photoOverview([visit(-180, 2), visit(180, 2), visit(10, 91), visit(-181, 3)], 320, 400);
  near(Math.abs(frame.centerCoordinate[0]), 180);
  near(frame.centerCoordinate[1], 2);
  assert.equal(frame.zoomLevel, 16);
});

test('overview handles missing layout, a single location, polar bounds and small viewports', () => {
  assert.equal(photoOverview([], 320, 500), null);
  assert.equal(photoOverview([visit(NaN, 3)], 320, 500), null);
  assert.equal(photoOverview([visit(2, 3)], 0, 500), null);
  assert.equal(photoOverview([visit(2, 3)], 320, Infinity), null);
  const single = photoOverview([visit(2, 3)], 320, 500);
  near(single.centerCoordinate[0], 2);
  near(single.centerCoordinate[1], 3);
  assert.equal(single.zoomLevel, 16);
  assert.ok(photoOverview([visit(2, 90)], 300, 400).centerCoordinate[1] < 86);
  assert.equal(photoOverview([visit(2, -90), visit(2, 90)], 200, 200).zoomLevel, 0);
});
