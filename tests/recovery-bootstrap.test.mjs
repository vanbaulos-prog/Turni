import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRecoveryBootstrap } from '../src/services/recovery-bootstrap.js';
import { createApplicationCloud } from '../src/services/application-cloud.js';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';

const origin = 'https://turni-cloud-dev.pages.dev';
const redirectTo = origin + '/recovery/';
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
  assert.ok(html.includes('name="turni-recovery-redirect" content="' + redirectTo + '"'));
});

test('bootstrap rejects non-HTTPS, cross-origin and ambiguous redirects', () => {
  for (const redirect of [undefined, '/recovery/', 'http://example.invalid/recovery/',
    'https://other.invalid/recovery/', redirectTo + '?code=x', redirectTo + '#token',
    'https://user:password@example.invalid/recovery/']) {
    assert.equal(createRecoveryBootstrap({ origin, redirectTo: redirect }).available, false);
  }
});

test('only the exact development HTTPS origin is enabled, even with a same-origin callback elsewhere', () => {
  for (const excluded of ['https://vanbaulos-prog.github.io', 'http://localhost:3000',
    'https://localhost', 'http://127.0.0.1:8080', 'http://turni-cloud-dev.pages.dev',
    'https://preview.turni-cloud-dev.pages.dev', 'https://turni-cloud-dev.pages.dev:8443',
    'https://other.pages.dev', 'null', undefined]) {
    for (const target of [redirectTo, excluded + '/recovery/']) {
      assert.equal(createRecoveryBootstrap({ origin: excluded, redirectTo: target,
        getStorage: () => assert.fail('excluded origins cannot touch storage') }).available, false);
    }
  }
});

test('development origin rejects callback aliases, query, credentials and missing trailing slash', () => {
  for (const target of ['', origin + '/recovery', origin + '/recovery/index.html',
    origin + '/other/', redirectTo + '?next=x', redirectTo + '#x',
    'https://user:password@turni-cloud-dev.pages.dev/recovery/']) {
    assert.equal(createRecoveryBootstrap({ origin, redirectTo: target }).available, false);
  }
});

test('configured coordinator cannot override the exact callback or erase an existing verifier', async () => {
  const { storage, values } = fixture();
  const calls = [];
  const bootstrap = createRecoveryBootstrap({ origin, redirectTo, getStorage: () => storage,
    createPkce: async () => pair, transport: { async requestPasswordRecovery(...args) {
      calls.push(args); return { ok: true };
    } } });
  await bootstrap.recoveryRequest.request('a@example.invalid', redirectTo);
  assert.equal((await bootstrap.recoveryRequest.request('a@example.invalid', origin + '/other/')).code, 'invalid-input');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2], redirectTo);
  assert.equal(values.has('turni.recovery.pkce.v1'), true);
});

test('allowed deployment uses lifecycle cancellation; late replies cannot replace a newer verifier', async () => {
  for (const outcome of ['success', 'failure', 'exception']) {
    const { storage, values } = fixture();
    let release, reject, entered;
    const pending = new Promise((resolve, fail) => { release = resolve; reject = fail; });
    const sending = new Promise(resolve => { entered = resolve; });
    let attempts = 0;
    const signals = [];
    const bootstrap = createRecoveryBootstrap({ origin, redirectTo, getStorage: () => storage,
      createPkce: async () => ({ verifier: (++attempts === 1 ? 'A' : 'B').repeat(43), challenge: pair.challenge }),
      transport: { requestPasswordRecovery(email, _challenge, target, signal) {
        assert.equal(target, redirectTo);
        signals.push(signal);
        if (email === 'old@example.invalid') { entered(); return pending; }
        return Promise.resolve({ ok: true });
      } } });
    const lifecycle = createAuthenticationLifecycle({ recoveryRequest: bootstrap.recoveryRequest,
      cloud: {}, boundary: { busy: false }, coordinator: { busy: false }, transition: { busy: false } });
    const old = lifecycle.requestPasswordRecovery('old@example.invalid', redirectTo);
    await sending;
    lifecycle.cancelPasswordRecovery();
    assert.equal(signals[0].aborted, true);
    assert.equal(values.has('turni.recovery.pkce.v1'), false);
    assert.equal((await old).code, 'aborted');
    assert.equal((await lifecycle.requestPasswordRecovery('new@example.invalid', redirectTo)).ok, true);
    if (outcome === 'exception') reject(new Error('synthetic late error'));
    else release(outcome === 'success' ? { ok: true } : { ok: false, code: 'network-error' });
    await pending.catch(() => {});
    await Promise.resolve();
    assert.equal(JSON.parse(values.get('turni.recovery.pkce.v1')).verifier, 'B'.repeat(43));
  }
});

test('configured bootstrap reuses PKCE store and saves verifier before invoking Auth', async () => {
  const { values, storage } = fixture();
  const calls = [];
  const bootstrap = createRecoveryBootstrap({ origin, redirectTo, getStorage: () => storage,
    createPkce: async () => pair, transport: { async requestPasswordRecovery(...args) {
      assert.equal(values.has('turni.recovery.pkce.v1'), true);
      assert.equal(JSON.parse(values.get('turni.recovery.pkce.v1')).verifier, pair.verifier);
      calls.push(args);
      return { ok: true };
    } } });
  assert.equal(bootstrap.available, true);
  assert.equal(values.size, 0);
  assert.deepEqual(await bootstrap.recoveryRequest.request('a@example.invalid', bootstrap.redirectTo), { ok: true });
  assert.deepEqual(calls[0].slice(0, 3), ['a@example.invalid', pair.challenge, redirectTo]);
  bootstrap.recoveryRequest.invalidate();
  assert.equal(values.has('turni.recovery.pkce.v1'), false);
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
