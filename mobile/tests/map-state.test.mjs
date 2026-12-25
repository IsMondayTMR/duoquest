import test from 'node:test';
import assert from 'node:assert/strict';
import { initialMapState, locationControl, mapLoadIssue, mapReducer, publicMapboxToken } from '../src/map-state.ts';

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
  const failed = mapReducer(initialMapState, { type: 'error', attempt: 0, issue: 'timeout' });
  const retry = mapReducer(failed, { type: 'retry' });
  assert.deepEqual(retry, { attempt: 1, status: 'loading', message: '' });
  assert.equal(mapReducer(retry, { type: 'error', attempt: 0, issue: 'certificate' }), retry);
  assert.equal(mapReducer(retry, { type: 'ready', attempt: 0 }), retry);
  assert.equal(mapReducer(retry, { type: 'ready', attempt: 1 }).status, 'ready');
});

test('a late map-loaded event cannot dismiss an error; a later network error stays visible', () => {
  const ready = mapReducer(initialMapState, { type: 'ready', attempt: 0 });
  const error = mapReducer(ready, { type: 'error', attempt: 0, issue: 'network' });
  assert.equal(error.status, 'error');
  assert.equal(mapReducer(error, { type: 'ready', attempt: 0 }), error);
});

test('map failures distinguish certificate, access, network and timeout without echoing native requests', () => {
  for (const [detail, issue] of [
    ['CertPathValidatorException: Trust anchor for certification path not found', 'certificate'],
    ['net::ERR_CERT_AUTHORITY_INVALID', 'certificate'], ['NSURLErrorDomain Code=-1202', 'certificate'],
    ['HTTP 401', 'access'], ['HTTP/2 403', 'access'], ['status code: 403', 'access'],
    ['UnknownHostException', 'network'], ['connection timed out', 'timeout'],
    ['Failed to load tile 403', 'unknown'], [undefined, 'unknown'], [42, 'unknown'],
  ]) {
    const error = typeof detail === 'string' ? detail + ' https://example.invalid/403?access_token=private' : detail;
    const state = mapReducer(initialMapState, { type: 'error', attempt: 0, issue: mapLoadIssue(error) });
    assert.equal(state.issue, issue);
    assert.doesNotMatch(JSON.stringify(state), /example\.invalid|private|token/i);
  }
});

test('a certificate failure survives secondary tile errors only until retry', () => {
  const fail = (state, issue) => mapReducer(state, { type: 'error', attempt: state.attempt, issue });
  const error = fail(fail(initialMapState, 'unknown'), 'certificate');
  assert.match(error.message, /证书/);
  for (const issue of ['timeout', 'network', 'unknown', 'access']) assert.equal(fail(error, issue), error);
  const retried = fail(mapReducer(error, { type: 'retry' }), 'network');
  assert.equal(retried.issue, 'network');
  assert.doesNotMatch(retried.message, /证书/);
});
