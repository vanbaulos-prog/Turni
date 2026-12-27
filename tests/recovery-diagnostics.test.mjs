import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryVerifierStore, recoveryDiagnosticText } from '../src/services/recovery-pkce.js';
import { createRecoveryRequest } from '../src/services/recovery-request.js';
import { consumeRecoveryCallback } from '../src/services/recovery-callback.js';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';

const key = 'turni.recovery.pkce.v1';
const diagnosticKey = 'turni.recovery.status.v1';
const redirectTo = 'https://example.invalid/recovery/';
const verifier = 'A'.repeat(43);
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture({ send = async () => ({ ok: true }), failDiagnostics = false } = {}) {
  const values = new Map();
  let time = 1000;
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (failDiagnostics && key === diagnosticKey) throw new Error('synthetic diagnostic denial');
      values.set(key, value);
    },
    removeItem: key => values.delete(key)
  };
  const store = createRecoveryVerifierStore({ storage, diagnostics: true, now: () => time, ttlMs: 100 });
  const request = createRecoveryRequest({ verifierStore: store,
    createPkce: async () => ({ verifier, challenge: 'a'.repeat(43) }),
    transport: { requestPasswordRecovery: send } });
  const lifecycle = createAuthenticationLifecycle({ recoveryRequest: request,
    cloud: {}, boundary: { busy: false }, coordinator: { busy: false }, transition: { busy: false } });
  const callback = () => consumeRecoveryCallback({ href: redirectTo + '?code=synthetic-code', redirectTo,
    replaceUrl() {}, verifierStore: store });
  return { values, storage, store, request, lifecycle, callback, advance(ms) { time += ms; } };
}

test('inspection during send is non-consuming; later failure or rate limit explains verifier removal', async () => {
  for (const [result, expected] of [[{ ok: false, code: 'network-error' }, 'send-failed'],
    [{ ok: false, code: 'rate-limited' }, 'send-rate-limited']]) {
    const entered = deferred(), network = deferred();
    const s = fixture({ send() { entered.resolve(); return network.promise; } });
    const pending = s.request.request('synthetic@example.invalid', redirectTo);
    await entered.promise;
    assert.equal(s.store.inspect().request, 'send-pending');
    assert.equal(s.store.inspect().verifier, 'verifier-valid');
    assert.equal(s.values.has(key), true);
    network.resolve(result);
    assert.equal((await pending).ok, false);
    assert.equal(s.store.inspect().request, expected);
    assert.equal(s.values.has(key), false);
    assert.equal(s.callback().ok, false);
    assert.equal(s.store.inspect().request, expected);
  }
});

test('successful send preserves verifier until exactly one callback consumption', async () => {
  const s = fixture();
  assert.deepEqual(await s.request.request('synthetic@example.invalid', redirectTo), { ok: true });
  assert.equal(s.store.inspect().request, 'send-succeeded');
  assert.equal(s.store.inspect().verifier, 'verifier-valid');
  assert.equal(s.callback().ok, true);
  assert.equal(s.values.has(key), false);
  assert.equal(s.store.inspect().verifier, 'verifier-consumed');
  const replay = s.callback();
  assert.equal(replay.ok, false);
  assert.equal(replay.diagnostic, 'verifier-consumed');
});

test('explicit lifecycle cancellation is recorded after a successful send', async () => {
  const s = fixture();
  await s.lifecycle.requestPasswordRecovery('synthetic@example.invalid', redirectTo);
  assert.equal(s.lifecycle.cancelPasswordRecovery().ok, true);
  assert.equal(s.values.has(key), false);
  assert.equal(s.store.inspect().request, 'request-invalidated');
  assert.equal(s.callback().diagnostic, 'verifier-invalidated');
});

test('expiry and malformed records are distinguished and still discarded before release', () => {
  const s = fixture();
  s.store.save(verifier); s.advance(100);
  assert.equal(s.store.inspect().verifier, 'verifier-expired');
  assert.equal(s.values.has(key), true);
  assert.equal(s.callback().diagnostic, 'verifier-expired');
  assert.equal(s.values.has(key), false);
  for (const raw of ['{', 'null', JSON.stringify({ verifier: 'short', issuedAt: 1100 }),
    JSON.stringify({ verifier, issuedAt: '1100' })]) {
    s.values.set(key, raw);
    assert.equal(s.store.inspect().verifier, 'verifier-malformed');
    assert.equal(s.callback().diagnostic, 'verifier-malformed');
    assert.equal(s.values.has(key), false);
  }
});

test('another empty storage context is unconfirmed, not falsely identified as a different tab', async () => {
  const source = fixture(), other = fixture();
  await source.request.request('synthetic@example.invalid', redirectTo);
  assert.equal(source.store.inspect().storage, 'storage-context-known');
  const result = other.callback();
  assert.equal(result.diagnostic, 'verifier-absent');
  assert.equal(result.storage, 'storage-context-unconfirmed');
  assert.equal(source.store.inspect().verifier, 'verifier-valid');
  assert.equal(source.callback().ok, true);
});

test('late failure cannot overwrite the diagnostic state of a newer accepted attempt', async () => {
  const entered = deferred(), network = deferred();
  const s = fixture({ send(email) {
    if (email === 'old@example.invalid') { entered.resolve(); return network.promise; }
    return Promise.resolve({ ok: true });
  } });
  const old = s.lifecycle.requestPasswordRecovery('old@example.invalid', redirectTo);
  await entered.promise;
  s.lifecycle.cancelPasswordRecovery();
  assert.equal((await old).code, 'aborted');
  await s.lifecycle.requestPasswordRecovery('new@example.invalid', redirectTo);
  network.resolve({ ok: false, code: 'rate-limited' });
  await network.promise; await Promise.resolve();
  assert.equal(s.store.inspect().request, 'send-succeeded');
  assert.equal(s.store.inspect().verifier, 'verifier-valid');
});

test('callback remains allowed while send is pending and success does not restore consumed verifier', async () => {
  const entered = deferred(), network = deferred();
  const s = fixture({ send() { entered.resolve(); return network.promise; } });
  const pending = s.request.request('synthetic@example.invalid', redirectTo);
  await entered.promise;
  assert.equal(s.callback().ok, true);
  network.resolve({ ok: true }); await pending;
  assert.equal(s.store.inspect().request, 'send-succeeded');
  assert.equal(s.store.inspect().verifier, 'verifier-consumed');
});

test('diagnostic denial never prevents a send or weakens one-time consumption', async () => {
  const s = fixture({ failDiagnostics: true });
  assert.equal((await s.request.request('synthetic@example.invalid', redirectTo)).ok, true);
  assert.equal(s.callback().ok, true);
  assert.equal(s.callback().ok, false);
  assert.equal(s.values.has(diagnosticKey), false);
});

test('failed verifier deletion still prevents releasing it, irrespective of diagnostic writes', () => {
  const store = createRecoveryVerifierStore({ diagnostics: true, now: () => 1000, storage: {
    getItem: name => name === key ? JSON.stringify({ verifier, issuedAt: 1000 }) : null,
    removeItem() { throw new Error('synthetic storage denial'); }, setItem() {}
  } });
  assert.throws(() => store.consumeDetailed(), /synthetic storage denial/);
});

test('status record and technical output contain allowlisted codes only, including after tampering', async () => {
  const s = fixture();
  await s.request.request('synthetic@example.invalid', redirectTo);
  const raw = s.values.get(diagnosticKey);
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['callback', 'request', 'verifier']);
  assert.doesNotMatch(raw, new RegExp(verifier));
  assert.doesNotMatch(raw, /synthetic|@|https:|issuedAt|token|challenge/);
  s.store.noteRequest('private-secret'); s.store.noteCallback('https://private.invalid/?code=private');
  assert.doesNotMatch(s.values.get(diagnosticKey), /private/);
  assert.doesNotMatch(recoveryDiagnosticText({ request: 'private-email', verifier: verifier,
    storage: 'private-storage', callback: 'private-token' }), /private|AAAA/);
  s.values.set(diagnosticKey, JSON.stringify({ request: 'private-email', verifier, callback: 'private' }));
  assert.doesNotMatch(recoveryDiagnosticText(s.store.inspect()), /private|AAAA/);
});
