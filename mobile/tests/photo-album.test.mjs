import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isPhotoId, isPhotoRecord, photoAtTraveler, photoPins, photoPlace, placeKey } from '../src/photo-model.ts';

const place = photoPlace('  金门公园 ', [-122.476801, 37.769401]);
const record = { id: 'ad9346db-ab97-43ae-8b60-505060abec61', place, visitedAt: 1788200000000 };

test('a visit freezes the selected longitude and latitude even if GPS subsequently moves', () => {
  const coordinates = [-122.476801, 37.769401];
  const picked = photoPlace('金门公园', coordinates);
  coordinates[0] = 0;
  assert.deepEqual(picked, { name: '金门公园', longitude: -122.476801, latitude: 37.769401 });
  assert.deepEqual(picked, place);
  assert.equal(photoPlace('  ', [0, 0]).name, '地图标记');
  assert.equal(photoPlace('a'.repeat(100), [0, 0]).name.length, 80);
});

test('invalid and missing points cannot pin a photo at a fallback coordinate', () => {
  for (const point of [[], [33], [12, NaN], [Infinity, 3], [181, 0], [4, -91], [null, 2], ['10', 1]]) {
    assert.equal(photoPlace('A', point), null);
  }
});

test('photo metadata requires a usable visit time, a name and valid coordinates', () => {
  assert.ok(isPhotoRecord(JSON.parse(JSON.stringify(record))));
  for (const invalid of [null, {}, { ...record, place: null }, { ...record, visitedAt: NaN },
    { ...record, visitedAt: -1 }, { ...record, place: { ...place, name: '  ' } },
    { ...record, place: { ...place, latitude: -100 } }, { ...record, id: 'malformed' }]) {
    assert.equal(isPhotoRecord(invalid), false);
  }
});

test('only canonical generated IDs can address app-owned folders', () => {
  assert.equal(isPhotoId(record.id), true);
  for (const unsafe of ['.', '..', 'etc/photos', '../' + record.id, record.id + '/..', 'file:///DCIM', '', 4, null]) {
    assert.equal(isPhotoId(unsafe), false);
  }
});

test('repeat visits share a pin with the newest photo and still have individual records', () => {
  const first = { ...record, uri: 'file:///one.jpg' };
  const second = { ...first, id: 'two', place: photoPlace('野餐', [-122.476803, 37.7694]), visitedAt: first.visitedAt + 60_000 };
  const other = { ...first, id: 'three', place: photoPlace(place.name, [-120, 39]) };
  const visits = [first, other, second];
  assert.equal(placeKey(second.place), placeKey(first.place));
  assert.deepEqual(photoPins(visits), [{ photo: second, count: 2 }, { photo: other, count: 1 }]);
  assert.equal(photoPins([second, first])[0].photo, second);
  assert.equal(visits.length, 3);
  assert.deepEqual(photoPins([first]), [{ photo: first, count: 1 }]);
  assert.deepEqual(photoPins([]), []);
});

test('the traveler gets just the matching grouped pin without moving the saved visit', () => {
  const other = { ...record, id: 'other', place: photoPlace('远处', [-120, 39]) };
  const recent = { ...record, id: 'recent', visitedAt: record.visitedAt + 1 };
  const pins = photoPins([other, record, recent]);
  const here = photoAtTraveler(pins, [place.longitude, place.latitude]);
  assert.equal(here, pins[1]);
  assert.equal(here.count, 2);
  assert.equal(here.photo, recent);
  assert.equal(photoAtTraveler(pins, [-122.476803, 37.7694]), here);
  assert.equal(photoAtTraveler(pins, [-122.477, 37.7694]), undefined);
  assert.equal(photoAtTraveler(pins), undefined);
  assert.equal(photoAtTraveler([], [place.longitude, place.latitude]), undefined);
  assert.deepEqual(here.photo.place, { name: '金门公园', longitude: -122.476801, latitude: 37.769401 });
});

test('viewing a past visit shows that exact picture without splitting its location or reordering cards', () => {
  const recent = { ...record, id: 'recent', visitedAt: 20, thumbnail: 'recent.jpg' };
  const older = { ...recent, id: 'old', place: photoPlace('野餐', [-122.476803, 37.7694]), visitedAt: 1, thumbnail: 'old.jpg' };
  const other = { ...recent, id: 'lake', place: photoPlace('湖边', [-120, 39]), visitedAt: 10 };
  const all = Object.freeze([recent, other, older]);
  assert.deepEqual(photoPins(all, older.id), [{ photo: older, count: 2 }, { photo: other, count: 1 }]);
  assert.equal(photoPins([older, recent], older.id)[0].photo, older);
  assert.equal(photoPins(all)[0].photo, recent);
  assert.equal(photoPins(all, other.id)[0].photo, recent);
});

test('removing a focused visit restores the remaining cover or removes the final pin', () => {
  const other = { ...record, id: 'other', visitedAt: record.visitedAt + 500 };
  assert.deepEqual(photoPins([record], other.id), [{ photo: record, count: 1 }]);
  assert.deepEqual(photoPins([], record.id), []);
});

test('gallery-only configuration blocks camera, microphone and broad media permissions', () => {
  const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url)));
  const [, options] = expo.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-image-picker');
  assert.equal(options.cameraPermission, false);
  assert.equal(options.microphonePermission, false);
  assert.ok(expo.plugins.includes('./plugins/withLocalAlbum.cjs'));
  for (const permission of ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'READ_MEDIA_IMAGES']) {
    assert.ok(expo.android.blockedPermissions.includes('android.permission.' + permission));
  }
});
