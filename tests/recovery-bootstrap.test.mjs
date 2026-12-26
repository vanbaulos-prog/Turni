import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRecoveryBootstrap } from '../src/services/recovery-bootstrap.js';
import { createApplicationCloud } from '../src/services/application-cloud.js';

const origin = 'https://example.invalid';
const redirectTo = origin + '/Turni/recovery/';
const pair = { verifier: 'A'.repeat(43), challenge: 'a'.repeat(43) };
function fixture() {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  return { values, storage };
}

test('empty configuration leaves recovery unavailable without touching storage or transport', () => {
  const bootstrap = createRecoveryBootstrap({ origin, redirectTo: '',
    getStorage: () => assert.fail('storage must remain untouched') });
  assert.deepEqual(bootstrap, { available: false, redirectTo: null, recoveryRequest: null });
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /name="turni-recovery-redirect" content=""/);
});

test('bootstrap rejects non-HTTPS, cross-origin and ambiguous redirects', () => {
  for (const redirect of [undefined, '/recovery/', 'http://example.invalid/recovery/',
    'https://other.invalid/recovery/', redirectTo + '?code=x', redirectTo + '#token',
    'https://user:password@example.invalid/recovery/']) {
    assert.equal(createRecoveryBootstrap({ origin, redirectTo: redirect }).available, false);
  }
});

test('configured bootstrap reuses PKCE store and saves verifier before invoking Auth', async () => {
  const { values, storage } = fixture();
  const calls = [];
  const bootstrap = createRecoveryBootstrap({ origin, redirectTo, getStorage: () => storage,
    createPkce: async () => pair, transport: { async requestPasswordRecovery(...args) {
      assert.equal(values.size, 1);
      assert.equal(JSON.parse([...values.values()][0]).verifier, pair.verifier);
      calls.push(args);
      return { ok: true };
    } } });
  assert.equal(bootstrap.available, true);
  assert.equal(values.size, 0);
  assert.deepEqual(await bootstrap.recoveryRequest.request('a@example.invalid', bootstrap.redirectTo), { ok: true });
  assert.deepEqual(calls[0].slice(0, 3), ['a@example.invalid', pair.challenge, redirectTo]);
  bootstrap.recoveryRequest.invalidate();
  assert.equal(values.size, 0);
});

test('storage denial does not break construction and prevents a send', async () => {
  let sends = 0;
  const bootstrap = createRecoveryBootstrap({ origin, redirectTo,
    getStorage: () => { throw new Error('private storage details'); },
    transport: { async requestPasswordRecovery() { sends++; return { ok: true }; } } });
  assert.deepEqual(await bootstrap.recoveryRequest.request('a@example.invalid', redirectTo), {
    ok: false, code: 'recovery-storage-failed', retryable: false
  });
  assert.equal(sends, 0);
});

test('application cloud delegates recovery through ordinary public Auth transport without installing a session', async () => {
  const requests = [];
  const cloud = createApplicationCloud(() => ({ getContext: () => null,
    signIn: () => assert.fail('must not sign in') }));
  cloud.configure({ url: origin, publishableKey: 'sb_publishable_test', fetch: async (url, options) => {
    requests.push({ url, options });
    return { ok: true };
  } });
  assert.deepEqual(await cloud.requestPasswordRecovery('a@example.invalid', pair.challenge, redirectTo), { ok: true });
  assert.equal(cloud.getContext(), null);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/auth\/v1\/recover\?redirect_to=/);
  assert.equal('Authorization' in requests[0].options.headers, false);
});
