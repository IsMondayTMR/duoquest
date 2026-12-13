import test from 'node:test';
import assert from 'node:assert/strict';
import { initialMapState, locationControl, mapReducer, publicMapboxToken } from '../src/map-state.ts';

test('the location arrow reflects the available action and only highlights while following a fix', () => {
  const control = (phase, following = true, canAskAgain = true) =>
    locationControl({ phase, canAskAgain, fix: phase === 'ready' ? { coordinate: [0, 0] } : null }, following);
  assert.deepEqual(control('idle'), { label: '使用我的位置', busy: false, tracking: false });
  for (const phase of ['requesting', 'locating']) {
    assert.deepEqual(control(phase), { label: '正在定位', busy: true, tracking: false });
  }
  assert.deepEqual(control('ready'), { label: '重新定位', busy: false, tracking: true });
  assert.deepEqual(control('ready', false), { label: '回到当前位置', busy: false, tracking: false });
  assert.equal(control('denied', false, false).label, '打开应用设置');
  for (const phase of ['denied', 'disabled', 'timeout', 'error']) {
    assert.deepEqual(control(phase), { label: '重试定位', busy: false, tracking: false });
  }
});

test('missing, secret and template tokens cannot initialize the map', () => {
  for (const value of [undefined, '', ' ', 'sk.secret', 'pk.', 'pk.REPLACE_WITH_YOUR_PUBLIC_TOKEN']) {
    assert.equal(publicMapboxToken(value), null);
  }
  assert.equal(publicMapboxToken(' pk.public-test-token '), 'pk.public-test-token');
});

test('a native map-loaded event completes the current loading attempt', () => {
  assert.equal(mapReducer(initialMapState, { type: 'ready', attempt: 0 }).status, 'ready');
});

test('retry clears failure and ignores delayed callbacks from the previous map', () => {
  const failed = mapReducer(initialMapState, { type: 'error', attempt: 0, message: 'timeout' });
  const retry = mapReducer(failed, { type: 'retry' });
  assert.deepEqual(retry, { attempt: 1, status: 'loading', message: '' });
  assert.equal(mapReducer(retry, { type: 'error', attempt: 0, message: 'old error' }), retry);
  assert.equal(mapReducer(retry, { type: 'ready', attempt: 0 }), retry);
  assert.equal(mapReducer(retry, { type: 'ready', attempt: 1 }).status, 'ready');
});

test('a late map-loaded event cannot dismiss an error; a later network error stays visible', () => {
  const ready = mapReducer(initialMapState, { type: 'ready', attempt: 0 });
  const error = mapReducer(ready, { type: 'error', attempt: 0, message: 'network' });
  assert.equal(error.status, 'error');
  assert.equal(mapReducer(error, { type: 'ready', attempt: 0 }), error);
});
