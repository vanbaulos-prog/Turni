import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoverySession } from '../src/services/recovery-session.js';

test('recovery session starts without an authenticated context', () => {
  assert.equal(createRecoverySession().getContext(), null);
});
test('invalidation is safe without acquired credentials', () => {
  const session = createRecoverySession();
  session.invalidate();
  session.invalidate();
  assert.equal(session.getContext(), null);
});
test('recovery sessions have independent public instances', () => {
  const first = createRecoverySession();
  const second = createRecoverySession();
  assert.notEqual(first, second);
  assert.notEqual(first.invalidate, second.invalidate);
  first.invalidate();
  assert.equal(second.getContext(), null);
});
test('recovery session exposes no credential setter or token accessor', () => {
  const session = createRecoverySession();
  assert.deepEqual(Object.keys(session).sort(), ['exchangeRecoveryCode', 'getContext', 'invalidate']);
  assert.equal(Object.isFrozen(session), true);
  assert.equal(JSON.stringify(session), '{}');
});

const verifier = 'v'.repeat(43);
const payload = {
  access_token: 'temporary-access', refresh_token: 'temporary-refresh',
  expires_at: 4102444800, user: { id: 'temporary-user' }
};

test('PKCE exchange forwards inputs and exposes only opaque context', async () => {
  const signal = new AbortController().signal;
  const session = createRecoverySession({ transport: {
    async getUser() { return { ok: true, data: { id: 'temporary-user' } }; },
    async exchangeRecoveryCode(...args) {
      assert.deepEqual(args.slice(0, 2), ['code', verifier]);
      assert.notEqual(args[2], signal);
      assert.equal(args[2].aborted, false);
      return { ok: true, data: payload };
    }
  } });
  assert.equal(session.getContext(), null);
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier, signal), { ok: true });
  assert.deepEqual(Object.keys(session.getContext()), ['generation']);
  assert.equal(Object.isFrozen(session.getContext()), true);
  assert.equal(JSON.stringify(session), '{}');
  assert.equal(JSON.stringify(session.getContext()).includes('temporary'), false);
  session.invalidate();
  assert.equal(session.getContext(), null);
});

test('PKCE rejects invalid input without calling transport', async () => {
  let calls = 0;
  const session = createRecoverySession({ transport: {
    async getUser() { return { ok: true, data: { id: 'temporary-user' } }; },
    exchangeRecoveryCode() { calls++; }
  } });
  for (const [code, value] of [['', verifier], ['code', 'short'], ['code', '!'.repeat(43)]]) {
    assert.equal((await session.exchangeRecoveryCode(code, value)).code, 'invalid-input');
  }
  assert.equal(calls, 0);
  assert.equal(session.getContext(), null);
});

test('PKCE rejects incomplete or malformed responses', async () => {
  for (const data of [null, {}, { access_token: 'access' }, { ...payload, refresh_token: ' ' }]) {
    const session = createRecoverySession({ transport: {
    async getUser() { return { ok: true, data: { id: 'temporary-user' } }; },
      async exchangeRecoveryCode() { return { ok: true, data }; }
    } });
    assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'invalid-response');
    assert.equal(session.getContext(), null);
  }
});

test('PKCE sanitizes transport failures and thrown errors', async () => {
  const session = createRecoverySession({ transport: {
    async getUser() { return { ok: true, data: { id: 'temporary-user' } }; },
    async exchangeRecoveryCode(code) {
      if (code === 'throw') throw new Error('secret');
      return { ok: false, code: 'unauthorized', retryable: false, data: payload };
    }
  } });
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier),
    { ok: false, code: 'unauthorized', retryable: false });
  assert.deepEqual(await session.exchangeRecoveryCode('throw', verifier),
    { ok: false, code: 'network-error', retryable: true });
  assert.equal(session.getContext(), null);
});

test('PKCE acquisition stays isolated between instances', async () => {
  const transport = { async getUser() { return { ok: true, data: { id: 'temporary-user' } }; }, async exchangeRecoveryCode() { return { ok: true, data: payload }; } };
  const first = createRecoverySession({ transport });
  const second = createRecoverySession({ transport });
  await first.exchangeRecoveryCode('code', verifier);
  assert.notEqual(first.getContext(), null);
  assert.equal(second.getContext(), null);
});

test('PKCE does not retain a response after invalidation or cancellation', async () => {
  for (const cancel of ['invalidate', 'abort']) {
    let resolve;
    const controller = new AbortController();
    const session = createRecoverySession({ transport: {
    async getUser() { return { ok: true, data: { id: 'temporary-user' } }; },
      exchangeRecoveryCode() { return new Promise(r => { resolve = r; }); }
    } });
    const pending = session.exchangeRecoveryCode('code', verifier, controller.signal);
    if (cancel === 'invalidate') session.invalidate();
    else controller.abort();
    resolve({ ok: true, data: payload });
    assert.equal((await pending).code, 'aborted');
    assert.equal(session.getContext(), null);
  }
});

function verificationSession({ data = payload, getUser = async () => ({ ok: true, data: { id: 'temporary-user' } }), now = () => 1900000000000 } = {}) {
  return createRecoverySession({ now, transport: {
    async exchangeRecoveryCode() { return { ok: true, data }; },
    getUser
  } });
}

test('recovery context remains unavailable until authoritative identity is verified', async () => {
  let resolveUser;
  const session = verificationSession({ getUser(token) {
    assert.equal(token, payload.access_token);
    return new Promise(resolve => { resolveUser = resolve; });
  } });
  const pending = session.exchangeRecoveryCode('code', verifier);
  await Promise.resolve();
  assert.equal(session.getContext(), null);
  resolveUser({ ok: true, data: { id: payload.user.id } });
  assert.deepEqual(await pending, { ok: true });
  assert.notEqual(session.getContext(), null);
});

test('recovery rejects mismatched or absent authoritative identity', async () => {
  for (const data of [{ id: 'other' }, {}, null]) {
    const session = verificationSession({ getUser: async () => ({ ok: true, data }) });
    assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'identity-mismatch');
    assert.equal(session.getContext(), null);
  }
});

test('recovery rejects malformed credentials and expiry metadata', async () => {
  for (const patch of [{ access_token: 'sb_secret_key' }, { refresh_token: 'bad token' },
    { user: {} }, { expires_at: NaN }, { expires_at: undefined }, { expires_in: -1 }, { token_type: 'basic' }]) {
    const session = verificationSession({ data: { ...payload, ...patch } });
    assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'invalid-response');
    assert.equal(session.getContext(), null);
  }
});

test('recovery rejects expired credentials before identity request', async () => {
  let calls = 0;
  const session = verificationSession({ data: { ...payload, expires_at: 1900000000 },
    getUser: async () => { calls++; } });
  assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'session-expired');
  assert.equal(calls, 0);
});

test('recovery rejects expiry during identity verification', async () => {
  let clock = 1900000000000;
  const session = verificationSession({ now: () => clock, data: { ...payload, expires_in: 1 },
    getUser: async () => { clock += 1000; return { ok: true, data: payload.user }; } });
  assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'session-expired');
  assert.equal(session.getContext(), null);
});

test('verified recovery context expires at the earliest reported deadline', async () => {
  let clock = 1900000000000;
  const session = verificationSession({ now: () => clock, data: { ...payload, expires_in: 2 } });
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier), { ok: true });
  clock += 1999;
  assert.notEqual(session.getContext(), null);
  clock += 1;
  assert.equal(session.getContext(), null);
  clock -= 1000;
  assert.equal(session.getContext(), null);
});

test('recovery verification failure clears previous context and sanitizes response', async () => {
  let authorized = true;
  const session = verificationSession({ getUser: async () => authorized
    ? { ok: true, data: payload.user }
    : { ok: false, code: 'unauthorized', data: payload } });
  await session.exchangeRecoveryCode('code', verifier);
  authorized = false;
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier),
    { ok: false, code: 'unauthorized', retryable: false });
  assert.equal(session.getContext(), null);
});

function deferredRecovery() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('recovery rejects concurrent exchanges without interrupting the first', async () => {
  const gate = deferredRecovery();
  let calls = 0;
  const session = createRecoverySession({ transport: {
    exchangeRecoveryCode() { calls++; return gate.promise; },
    async getUser() { return { ok: true, data: payload.user }; }
  } });
  const first = session.exchangeRecoveryCode('first', verifier);
  assert.deepEqual(await session.exchangeRecoveryCode('second', verifier),
    { ok: false, code: 'busy', retryable: false });
  assert.equal(calls, 1);
  gate.resolve({ ok: true, data: payload });
  assert.deepEqual(await first, { ok: true });
});

test('invalidation aborts pending transport and settles without its cooperation', async () => {
  const gate = deferredRecovery();
  let internalSignal;
  const session = createRecoverySession({ transport: {
    exchangeRecoveryCode(code, value, signal) { internalSignal = signal; return gate.promise; },
    async getUser() { assert.fail('obsolete exchange must not verify identity'); }
  } });
  const pending = session.exchangeRecoveryCode('code', verifier);
  session.invalidate();
  assert.equal(internalSignal.aborted, true);
  assert.equal((await pending).code, 'aborted');
  gate.resolve({ ok: true, data: payload });
  await Promise.resolve();
  assert.equal(session.getContext(), null);
});

test('external cancellation aborts identity verification immediately', async () => {
  const gate = deferredRecovery();
  const controller = new AbortController();
  let internalSignal;
  const session = verificationSession({ getUser(token, signal) {
    internalSignal = signal;
    return gate.promise;
  } });
  const pending = session.exchangeRecoveryCode('code', verifier, controller.signal);
  await Promise.resolve();
  controller.abort();
  assert.equal(internalSignal.aborted, true);
  assert.equal((await pending).code, 'aborted');
  gate.resolve({ ok: true, data: payload.user });
  await Promise.resolve();
  assert.equal(session.getContext(), null);
});

test('late identity response cannot overwrite a newer verified session', async () => {
  const gate = deferredRecovery();
  let calls = 0;
  const session = verificationSession({ getUser() {
    return ++calls === 1 ? gate.promise : Promise.resolve({ ok: true, data: payload.user });
  } });
  const first = session.exchangeRecoveryCode('first', verifier);
  await Promise.resolve();
  session.invalidate();
  const second = session.exchangeRecoveryCode('second', verifier);
  assert.equal((await first).code, 'aborted');
  assert.deepEqual(await second, { ok: true });
  const context = session.getContext();
  gate.resolve({ ok: true, data: payload.user });
  await Promise.resolve();
  assert.deepEqual(session.getContext(), context);
});

test('late failure cannot unlock a newer pending operation', async () => {
  const old = deferredRecovery();
  const next = deferredRecovery();
  const session = createRecoverySession({ transport: {
    exchangeRecoveryCode(code) { return code === 'old' ? old.promise : next.promise; },
    async getUser() { return { ok: true, data: payload.user }; }
  } });
  const first = session.exchangeRecoveryCode('old', verifier);
  session.invalidate();
  const second = session.exchangeRecoveryCode('new', verifier);
  assert.equal((await first).code, 'aborted');
  old.reject(new Error('late failure'));
  await Promise.resolve();
  assert.equal((await session.exchangeRecoveryCode('third', verifier)).code, 'busy');
  next.resolve({ ok: true, data: payload });
  assert.deepEqual(await second, { ok: true });
});

test('completed operation detaches external cancellation', async () => {
  const controller = new AbortController();
  const session = verificationSession();
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier, controller.signal), { ok: true });
  const context = session.getContext();
  controller.abort();
  assert.deepEqual(session.getContext(), context);
});

test('pre-aborted request never invokes transport', async () => {
  const controller = new AbortController();
  controller.abort();
  const session = createRecoverySession({ transport: {
    exchangeRecoveryCode() { assert.fail('unexpected exchange'); },
    getUser() { assert.fail('unexpected verification'); }
  } });
  assert.equal((await session.exchangeRecoveryCode('code', verifier, controller.signal)).code, 'aborted');
  assert.equal(session.getContext(), null);
});
