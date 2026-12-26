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

test('only signup and password update recognize sanitized server weak_password errors', async () => {
  for (const status of [400, 422]) {
    for (const field of ['code', 'error_code']) {
      const auth = createCloudAuthTransport({ ...config, fetch: async () => json({
        [field]: 'weak_password', message: 'synthetic secret detail',
        weak_password: { reasons: ['private detail'] }
      }, status) });
      const expected = { ok: false, code: 'weak-password', retryable: false };
      assert.deepEqual(await auth.register('a@example.invalid', 'synthetic'), expected);
      assert.deepEqual(await auth.updateRecoveryPassword('synthetic-access', 'synthetic'), expected);
      assert.deepEqual(await auth.signIn('a@example.invalid', 'synthetic'), {
        ok: false, code: 'request-failed', retryable: false
      });
    }
  }
});

test('invalid error JSON or unknown server codes remain generic for password writes', async () => {
  for (const response of [() => new Response('not json', { status: 422 }),
    () => json({ code: 'unknown', message: 'private' }, 422)]) {
    const auth = createCloudAuthTransport({ ...config, fetch: async () => response() });
    assert.deepEqual(await auth.register('a@example.invalid', 'synthetic'), {
      ok: false, code: 'request-failed', retryable: false
    });
  }
});

test('recovery sends S256 challenge and encoded HTTPS redirect without returning response data', async () => {
  const challenge = 'A'.repeat(43);
  const redirect = 'https://example.invalid/recovery/';
  const auth = createCloudAuthTransport({ ...config, fetch: async (url, init) => {
    assert.equal(url, config.url + '/auth/v1/recover?redirect_to=' + encodeURIComponent(redirect));
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.cache, 'no-store');
    assert.deepEqual(JSON.parse(init.body), { email: 'a@example.invalid', code_challenge: challenge, code_challenge_method: 's256' });
    return json({ private: 'ignored' });
  } });
  assert.deepEqual(await auth.requestPasswordRecovery('a@example.invalid', challenge, redirect), { ok: true });
});
test('recovery rejects malformed challenge and unsafe redirects without network', async () => {
  const auth = createCloudAuthTransport({ ...config, fetch: async () => assert.fail('unexpected request') });
  for (const redirect of ['http://example.invalid/', 'https://a:b@example.invalid/', 'https://example.invalid/#token', 'https://example.invalid/?code=x', 'invalid']) {
    assert.equal((await auth.requestPasswordRecovery('a@example.invalid', 'A'.repeat(43), redirect)).code, 'invalid-input');
  }
  assert.equal((await auth.requestPasswordRecovery('a@example.invalid', 'short', 'https://example.invalid/')).code, 'invalid-input');
});
test('PKCE exchange uses POST and explicit verifier', async () => {
  const verifier = 'B'.repeat(64);
  const auth = createCloudAuthTransport({ ...config, fetch: async (url, init) => {
    assert.equal(url, config.url + '/auth/v1/token?grant_type=pkce');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { auth_code: 'synthetic-code', code_verifier: verifier });
    return json({ access_token: 'synthetic' });
  } });
  assert.equal((await auth.exchangeRecoveryCode('synthetic-code', verifier)).ok, true);
  assert.equal((await auth.exchangeRecoveryCode('synthetic-code', 'short')).code, 'invalid-input');
});
test('recovery password update uses PUT with bearer and discards response', async () => {
  const auth = createCloudAuthTransport({ ...config, fetch: async (url, init) => {
    assert.equal(url, config.url + '/auth/v1/user');
    assert.equal(init.method, 'PUT');
    assert.equal(init.headers.Authorization, 'Bearer synthetic-access');
    assert.deepEqual(JSON.parse(init.body), { password: 'synthetic-password' });
    return json({ private: 'ignored' });
  } });
  assert.deepEqual(await auth.updateRecoveryPassword('synthetic-access', 'synthetic-password'), { ok: true });
  assert.equal((await auth.updateRecoveryPassword('sb_secret_test', 'synthetic-password')).code, 'invalid-input');
});
test('recovery transport sanitizes errors and honors pre-aborted requests', async () => {
  const auth = createCloudAuthTransport({ ...config, fetch: async () => json({ private: 'ignored' }, 429) });
  assert.deepEqual(await auth.exchangeRecoveryCode('code', 'B'.repeat(43)), { ok: false, code: 'rate-limited', retryable: true });
  const controller = new AbortController();
  controller.abort();
  assert.equal((await auth.updateRecoveryPassword('synthetic-access', 'synthetic-password', controller.signal)).code, 'aborted');
});
