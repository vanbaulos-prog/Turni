import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudAuthTransport } from '../src/services/cloud-auth-transport.js';

const config = { url: 'https://example.invalid', publishableKey: 'sb_publishable_test' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
test('password and refresh requests use isolated POST transport', async () => {
  const calls = [];
  const auth = createCloudAuthTransport({ ...config, fetch: async (url, init) => {
    calls.push({ url, init }); return json({ access_token: 'fake' });
  } });
  assert.equal((await auth.signIn('a@example.invalid', 'password')).ok, true);
  assert.equal((await auth.refresh('refresh')).ok, true);
  assert.equal(calls[0].url, config.url + '/auth/v1/token?grant_type=password');
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: 'a@example.invalid', password: 'password' });
  assert.equal(calls[1].url, config.url + '/auth/v1/token?grant_type=refresh_token');
  assert.deepEqual(JSON.parse(calls[1].init.body), { refresh_token: 'refresh' });
  for (const { init } of calls) {
    assert.equal(init.method, 'POST');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.apikey, config.publishableKey);
  }
});
test('user and local logout use bearer token', async () => {
  const calls = [];
  const auth = createCloudAuthTransport({ ...config, fetch: async (url, init) => {
    calls.push({ url, init }); return url.includes('logout') ? new Response(null, { status: 204 }) : json({});
  } });
  assert.equal((await auth.getUser('access')).ok, true);
  assert.deepEqual(await auth.signOut('access'), { ok: true, data: null });
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(calls[1].url, config.url + '/auth/v1/logout?scope=local');
  for (const { init } of calls) assert.equal(init.headers.Authorization, 'Bearer access');
});
test('rejects unsafe configuration and tokens before network access', async () => {
  const fetch = async () => assert.fail('unexpected request');
  assert.throws(() => createCloudAuthTransport({ ...config, url: 'http://example.invalid', fetch }));
  assert.throws(() => createCloudAuthTransport({ ...config, publishableKey: 'sb_secret_test', fetch }));
  const auth = createCloudAuthTransport({ ...config, fetch });
  assert.equal((await auth.getUser('sb_secret_test')).code, 'invalid-input');
  assert.equal((await auth.signIn('', 'password')).code, 'invalid-input');
  const controller = new AbortController();
  controller.abort();
  assert.equal((await auth.getUser('access', controller.signal)).code, 'aborted');
});
test('HTTP errors are sanitized and classified', async () => {
  for (const [status, code, retryable] of [[401,'unauthorized',false],[403,'unauthorized',false],[429,'rate-limited',true],[500,'request-failed',true],[400,'request-failed',false]]) {
    const auth = createCloudAuthTransport({ ...config, fetch: async () => json({ secret: 'private' }, status) });
    assert.deepEqual(await auth.getUser('access'), { ok: false, code, retryable });
  }
});
test('malformed JSON and network errors', async () => {
  const malformed = createCloudAuthTransport({ ...config, fetch: async () => new Response('not json') });
  assert.equal((await malformed.getUser('access')).code, 'invalid-response');
  const offline = createCloudAuthTransport({ ...config, fetch: async () => { throw new TypeError('offline'); } });
  assert.deepEqual(await offline.getUser('access'), { ok: false, code: 'network-error', retryable: true });
});
test('timeout aborts cooperative transport', async () => {
  const auth = createCloudAuthTransport({ ...config, timeoutMs: 10, fetch: async (_, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }) });
  assert.deepEqual(await auth.getUser('access'), { ok: false, code: 'network-error', retryable: true });
});

test('registration posts only email and password and discards returned credentials', async () => {
  const auth = createCloudAuthTransport({ ...config, fetch: async (url, init) => {
    assert.equal(url, config.url + '/auth/v1/signup');
    assert.equal(init.method, 'POST');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(init.body), { email: 'a@example.invalid', password: 'synthetic' });
    return json({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh' });
  } });
  assert.deepEqual(await auth.register('a@example.invalid', 'synthetic'), { ok: true });
});
test('registration rejects empty input without network', async () => {
  const auth = createCloudAuthTransport({ ...config, fetch: async () => assert.fail('unexpected request') });
  assert.equal((await auth.register('', 'synthetic')).code, 'invalid-input');
  assert.equal((await auth.register('a@example.invalid', '')).code, 'invalid-input');
});
test('registration errors do not expose response details', async () => {
  const auth = createCloudAuthTransport({ ...config, fetch: async () => json({ message: 'private' }, 429) });
  assert.deepEqual(await auth.register('a@example.invalid', 'synthetic'), { ok: false, code: 'rate-limited', retryable: true });
});
