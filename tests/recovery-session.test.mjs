import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudAuthTransport } from '../src/services/cloud-auth-transport.js';
import { createRecoverySession } from '../src/services/recovery-session.js';

test('recovery session starts without an authenticated context', () => {
  assert.equal(createRecoverySession().getContext(), null);
});
test('invalidation is safe without acquired  credentials', () => {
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
  assert.deepEqual(Object.keys(session).sort(), ['exchangeRecoveryCode', 'getContext', 'invalidate', 'updatePassword']);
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

function passwordRecovery({ update = async () => ({ ok: true }), revoke = async () => ({ ok: true }), now = () => 1900000000000 } = {}) {
  return createRecoverySession({ now, transport: {
    async exchangeRecoveryCode() { return { ok: true, data: payload }; },
    async getUser() { return { ok: true, data: payload.user }; },
    updateRecoveryPassword: update,
    signOut: revoke
  } });
}

test('password update requires a verified unexpired recovery session', async () => {
  let clock = 1900000000000;
  let calls = 0;
  const session = passwordRecovery({ now: () => clock, update: async () => { calls++; } });
  assert.equal((await session.updatePassword('new password')).code, 'no-session');
  await session.exchangeRecoveryCode('code', verifier);
  clock = payload.expires_at * 1000;
  assert.equal((await session.updatePassword('new password')).code, 'session-expired');
  assert.equal(calls, 0);
  assert.equal(session.getContext(), null);
});

test('password update uses only the verified token and revokes after success', async () => {
  const calls = [];
  const session = passwordRecovery({
    update: async (token, password, signal) => {
      calls.push(['update', token, password]);
      assert.equal(signal.aborted, false);
      assert.equal(session.getContext(), null);
      return { ok: true, data: payload };
    },
    revoke: async token => { calls.push(['revoke', token]); return { ok: true }; }
  });
  await session.exchangeRecoveryCode('code', verifier);
  assert.deepEqual(await session.updatePassword(' new password '), { ok: true, revocation: { ok: true } });
  assert.deepEqual(calls, [['update', payload.access_token, ' new password '], ['revoke', payload.access_token]]);
  assert.equal(session.getContext(), null);
  assert.equal((await session.updatePassword('again')).code, 'no-session');
});

test('password update rejects invalid input and pre-aborted requests without consuming session', async () => {
  const session = passwordRecovery();
  await session.exchangeRecoveryCode('code', verifier);
  const controller = new AbortController();
  controller.abort();
  assert.equal((await session.updatePassword(' ')).code, 'invalid-input');
  assert.equal((await session.updatePassword('password', controller.signal)).code, 'aborted');
  assert.notEqual(session.getContext(), null);
});

test('password update and revocation failures are reported separately without secrets', async () => {
  const session = passwordRecovery({
    update: async () => ({ ok: false, code: 'rate-limited', retryable: true, data: payload }),
    revoke: async () => { throw new Error('secret'); }
  });
  await session.exchangeRecoveryCode('code', verifier);
  assert.deepEqual(await session.updatePassword('password'), {
    ok: false, code: 'rate-limited', retryable: false,
    revocation: { ok: false, code: 'network-error', retryable: false }
  });
  assert.equal(session.getContext(), null);
});

test('successful password change remains successful when revocation fails', async () => {
  const session = passwordRecovery({ revoke: async () => ({ ok: false, code: 'unauthorized' }) });
  await session.exchangeRecoveryCode('code', verifier);
  assert.deepEqual(await session.updatePassword('password'), {
    ok: true, revocation: { ok: false, code: 'unauthorized', retryable: false }
  });
  assert.equal(session.getContext(), null);
});

test('password mutation blocks exchanges and other mutations through revocation', async () => {
  const update = deferredRecovery();
  const revoke = deferredRecovery();
  const entered = deferredRecovery();
  const session = passwordRecovery({ update: () => update.promise,
    revoke: () => { entered.resolve(); return revoke.promise; } });
  await session.exchangeRecoveryCode('code', verifier);
  const pending = session.updatePassword('password');
  assert.equal((await session.updatePassword('second')).code, 'busy');
  assert.equal((await session.exchangeRecoveryCode('other', verifier)).code, 'busy');
  update.resolve({ ok: true });
  await entered.promise;
  assert.equal((await session.exchangeRecoveryCode('other', verifier)).code, 'busy');
  revoke.resolve({ ok: true });
  assert.equal((await pending).ok, true);
});

test('cancelled password update still attempts independent revocation', async () => {
  const gate = deferredRecovery();
  const controller = new AbortController();
  let mutationSignal;
  let revocations = 0;
  const session = passwordRecovery({
    update: (token, password, signal) => { mutationSignal = signal; return gate.promise; },
    revoke: async (token, signal) => { assert.equal(signal, undefined); revocations++; return { ok: true }; }
  });
  await session.exchangeRecoveryCode('code', verifier);
  const pending = session.updatePassword('password', controller.signal);
  controller.abort();
  assert.equal(mutationSignal.aborted, true);
  assert.deepEqual(await pending, { ok: false, code: 'aborted', retryable: false, revocation: { ok: true } });
  gate.resolve({ ok: true });
  assert.equal(revocations, 1);
  assert.equal(session.getContext(), null);
});

test('invalidation retains mutation lock until remote cleanup completes', async () => {
  const gate = deferredRecovery();
  const revoke = deferredRecovery();
  const entered = deferredRecovery();
  const session = passwordRecovery({ update: () => gate.promise,
    revoke: () => { entered.resolve(); return revoke.promise; } });
  await session.exchangeRecoveryCode('code', verifier);
  const pending = session.updatePassword('password');
  session.invalidate();
  await entered.promise;
  assert.equal((await session.exchangeRecoveryCode('new', verifier)).code, 'busy');
  session.invalidate();
  assert.equal((await session.exchangeRecoveryCode('new', verifier)).code, 'busy');
  revoke.resolve({ ok: true });
  assert.equal((await pending).code, 'aborted');
  assert.equal((await session.exchangeRecoveryCode('new', verifier)).ok, true);
  const context = session.getContext();
  gate.resolve({ ok: true });
  await Promise.resolve();
  assert.deepEqual(session.getContext(), context);
});

test('thrown password mutation error consumes session and still revokes', async () => {
  let calls = 0;
  const session = passwordRecovery({ update: async () => { throw new Error('secret'); },
    revoke: async () => { calls++; return { ok: true }; } });
  await session.exchangeRecoveryCode('code', verifier);
  assert.deepEqual(await session.updatePassword('password'), {
    ok: false, code: 'network-error', retryable: false, revocation: { ok: true }
  });
  assert.equal(calls, 1);
  assert.equal(session.getContext(), null);
});

test('invalidation during revocation preserves confirmed password update result', async () => {
  const revoke = deferredRecovery();
  const entered = deferredRecovery();
  const session = passwordRecovery({ revoke: () => { entered.resolve(); return revoke.promise; } });
  await session.exchangeRecoveryCode('code', verifier);
  const pending = session.updatePassword('password');
  await entered.promise;
  session.invalidate();
  assert.equal((await session.exchangeRecoveryCode('new', verifier)).code, 'busy');
  revoke.resolve({ ok: true });
  assert.deepEqual(await pending, { ok: true, revocation: { ok: true } });
  assert.equal(session.getContext(), null);
});

test('explicit invalidation revokes active session once and clears credentials immediately', async () => {
  const revoked = [];
  const session = passwordRecovery({
    revoke: async token => { revoked.push(token); return { ok: true }; }
  });
  await session.exchangeRecoveryCode('code', verifier);
  session.invalidate();
  assert.equal(session.getContext(), null);
  session.invalidate();
  await Promise.resolve();
  assert.deepEqual(revoked, [payload.access_token]);
});

test('expired session is revoked once on getContext and cannot be reused', async () => {
  let clock = 1900000000000;
  const revoked = [];
  const session = passwordRecovery({
    now: () => clock,
    revoke: async token => { revoked.push(token); return { ok: true }; }
  });
  await session.exchangeRecoveryCode('code', verifier);
  clock = payload.expires_at * 1000;
  assert.equal(session.getContext(), null);
  assert.equal(session.getContext(), null);
  session.invalidate();
  await Promise.resolve();
  assert.deepEqual(revoked, [payload.access_token]);
});

test('invalidation after password update does not duplicate revocation', async () => {
  const revoked = [];
  const session = passwordRecovery({
    revoke: async token => { revoked.push(token); return { ok: true }; }
  });
  await session.exchangeRecoveryCode('code', verifier);
  assert.deepEqual(await session.updatePassword('new password'), { ok: true, revocation: { ok: true } });
  session.invalidate();
  await Promise.resolve();
  assert.deepEqual(revoked, [payload.access_token]);
});

test('invalidation clears context without waiting for remote revocation', async () => {
  const gate = deferredRecovery();
  let calls = 0;
  const session = passwordRecovery({
    revoke: () => { calls++; return gate.promise; }
  });
  await session.exchangeRecoveryCode('code', verifier);
  session.invalidate();
  assert.equal(session.getContext(), null);
  assert.equal(calls, 1);
  session.invalidate();
  assert.equal(calls, 1);
  gate.resolve({ ok: true });
  await gate.promise;
});

test('failed authoritative identity verification revokes the temporary token', async () => {
  for (const [getUser, expected] of [
    [async () => ({ ok: true, data: { id: 'other' } }), { ok: false, code: 'identity-mismatch', retryable: false }],
    [async () => ({ ok: true, data: null }), { ok: false, code: 'identity-mismatch', retryable: false }],
    [async () => null, { ok: false, code: 'invalid-response', retryable: false }],
    [async () => ({ ok: false, code: 'unauthorized', data: payload }), { ok: false, code: 'unauthorized', retryable: false }],
    [async () => ({ ok: false, code: 'rate-limited', retryable: true }), { ok: false, code: 'rate-limited', retryable: true }],
    [async () => { throw new Error('secret'); }, { ok: false, code: 'network-error', retryable: true }]
  ]) {
    const revoked = [];
    const session = createRecoverySession({ now: () => 1900000000000, transport: {
      async exchangeRecoveryCode() { return { ok: true, data: payload }; },
      getUser,
      async signOut(...args) { revoked.push(args); return { ok: true }; }
    } });
    assert.deepEqual(await session.exchangeRecoveryCode('code', verifier), expected);
    assert.equal(session.getContext(), null);
    session.invalidate();
    assert.deepEqual(revoked, [[payload.access_token]]);
  }
});

test('expiry before or during identity verification revokes the temporary token', async () => {
  for (const during of [false, true]) {
    let clock = 1900000000000;
    let calls = 0;
    const revoked = [];
    const session = createRecoverySession({ now: () => clock, transport: {
      async exchangeRecoveryCode() {
        return { ok: true, data: { ...payload, expires_at: clock / 1000 + (during ? 1 : 0) } };
      },
      async getUser() { calls++; clock += 1000; return { ok: true, data: payload.user }; },
      async signOut(token) { revoked.push(token); return { ok: true }; }
    } });
    assert.deepEqual(await session.exchangeRecoveryCode('code', verifier), { ok: false, code: 'session-expired', retryable: false });
    assert.equal(calls, during ? 1 : 0);
    assert.equal(session.getContext(), null);
    session.invalidate();
    assert.deepEqual(revoked, [payload.access_token]);
  }
});

test('successful identity verification retains token until explicit invalidation', async () => {
  const revoked = [];
  const session = passwordRecovery({ revoke: async token => { revoked.push(token); return { ok: true }; } });
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier), { ok: true });
  assert.notEqual(session.getContext(), null);
  assert.deepEqual(revoked, []);
  session.invalidate();
  assert.deepEqual(revoked, [payload.access_token]);
});

test('late exchange revokes only its abandoned token without altering newer context', async () => {
  const gate = deferredRecovery();
  const revoked = [];
  const newer = { ...payload, access_token: 'newer-access' };
  const session = createRecoverySession({ transport: {
    exchangeRecoveryCode(code) { return code === 'old' ? gate.promise : Promise.resolve({ ok: true, data: newer }); },
    async getUser(token) { assert.equal(token, newer.access_token); return { ok: true, data: payload.user }; },
    async signOut(token) { revoked.push(token); return { ok: true }; }
  } });
  const first = session.exchangeRecoveryCode('old', verifier);
  session.invalidate();
  assert.equal((await first).code, 'aborted');
  assert.deepEqual(await session.exchangeRecoveryCode('new', verifier), { ok: true });
  const context = session.getContext();
  gate.resolve({ ok: true, data: payload });
  await Promise.resolve();
  assert.deepEqual(revoked, [payload.access_token]);
  assert.deepEqual(session.getContext(), context);
});

test('cancellation during identity verification revokes immediately and only once', async () => {
  for (const cancel of ['invalidate', 'abort']) {
    const gate = deferredRecovery();
    const entered = deferredRecovery();
    const controller = new AbortController();
    const revoked = [];
    const session = createRecoverySession({ transport: {
      async exchangeRecoveryCode() { return { ok: true, data: payload }; },
      getUser() { entered.resolve(); return gate.promise; },
      async signOut(...args) { revoked.push(args); return { ok: true }; }
    } });
    const pending = session.exchangeRecoveryCode('code', verifier, controller.signal);
    await entered.promise;
    if (cancel === 'invalidate') session.invalidate();
    else controller.abort();
    assert.equal((await pending).code, 'aborted');
    assert.deepEqual(revoked, [[payload.access_token]]);
    gate.resolve({ ok: true, data: payload.user });
    await Promise.resolve();
    session.invalidate();
    assert.deepEqual(revoked, [[payload.access_token]]);
    assert.equal(session.getContext(), null);
  }
});

test('late exchange does not revoke a token owned by a newer verified session', async () => {
  const gate = deferredRecovery();
  const revoked = [];
  const session = createRecoverySession({ transport: {
    exchangeRecoveryCode(code) { return code === 'old' ? gate.promise : Promise.resolve({ ok: true, data: payload }); },
    async getUser() { return { ok: true, data: payload.user }; },
    async signOut(token) { revoked.push(token); return { ok: true }; }
  } });
  const first = session.exchangeRecoveryCode('old', verifier);
  session.invalidate();
  assert.equal((await first).code, 'aborted');
  await session.exchangeRecoveryCode('new', verifier);
  const context = session.getContext();
  gate.resolve({ ok: true, data: payload });
  await Promise.resolve();
  assert.deepEqual(revoked, []);
  assert.deepEqual(session.getContext(), context);
  session.invalidate();
  assert.deepEqual(revoked, [payload.access_token]);
});

test('malformed successful exchange revokes only a syntactically valid access token', async () => {
  for (const [accessToken, expected] of [[payload.access_token, [payload.access_token]], ['sb_secret_key', []], ['bad token', []]]) {
    const revoked = [];
    const session = createRecoverySession({ transport: {
      async exchangeRecoveryCode() { return { ok: true, data: { access_token: accessToken } }; },
      async getUser() { assert.fail('invalid response must not verify identity'); },
      async signOut(token) { revoked.push(token); return { ok: true }; }
    } });
    assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'invalid-response');
    assert.deepEqual(revoked, expected);
    assert.equal(session.getContext(), null);
  }
});

test('background revocation failures never restore abandoned recovery credentials', async () => {
  for (const revoke of [
    () => { throw new Error('private'); },
    async () => { throw new Error('private'); },
    async () => ({ ok: false, code: 'unauthorized' }),
    async () => ({ ok: false, code: 'network-error', retryable: true })
  ]) {
    const session = passwordRecovery({ revoke });
    assert.deepEqual(await session.exchangeRecoveryCode('code', verifier), { ok: true });
    session.invalidate();
    await Promise.resolve();
    assert.equal(session.getContext(), null);
    assert.equal((await session.updatePassword('new password')).code, 'no-session');
  }
});

test('pending background revocation cannot clear a newer recovery session', async () => {
  const gate = deferredRecovery();
  const revoked = [];
  const session = createRecoverySession({ transport: {
    async exchangeRecoveryCode(code) { return { ok: true, data: { ...payload, access_token: code } }; },
    async getUser() { return { ok: true, data: payload.user }; },
    signOut(token) { revoked.push(token); return gate.promise; }
  } });
  await session.exchangeRecoveryCode('old-token', verifier);
  session.invalidate();
  assert.deepEqual(await session.exchangeRecoveryCode('new-token', verifier), { ok: true });
  const context = session.getContext();
  gate.resolve({ ok: false, code: 'network-error' });
  await gate.promise;
  assert.deepEqual(session.getContext(), context);
  assert.deepEqual(revoked, ['old-token']);
});

test('recovery cleanup through REST uses only the recovery bearer and local logout scope', async () => {
  const requests = [];
  const transport = createCloudAuthTransport({
    url: 'https://example.test', publishableKey: 'sb_publishable_test',
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (url.includes('/token?')) return { ok: true, json: async () => payload };
      if (url.endsWith('/user')) return { ok: true, json: async () => payload.user };
      return { ok: false, status: 503 };
    }
  });
  const session = createRecoverySession({ transport });
  await session.exchangeRecoveryCode('code', verifier);
  session.invalidate();
  assert.equal(session.getContext(), null);
  const logout = requests.filter(r => r.url.includes('/logout'));
  assert.equal(logout.length, 1);
  assert.equal(logout[0].url, 'https://example.test/auth/v1/logout?scope=local');
  assert.equal(logout[0].options.method, 'POST');
  assert.equal(logout[0].options.headers.Authorization, 'Bearer ' + payload.access_token);
  assert.equal(logout[0].options.credentials, 'omit');
  assert.equal(logout[0].options.signal.aborted, false);
});

test('REST logout timeout leaves recovery context cleared and permits another exchange', async () => {
  const transport = createCloudAuthTransport({
    url: 'https://example.test', publishableKey: 'sb_publishable_test', timeoutMs: 20,
    fetch: async url => {
      if (url.includes('/logout')) return new Promise(() => {});
      return { ok: true, json: async () => url.includes('/token?') ? payload : payload.user };
    }
  });
  const session = createRecoverySession({ transport });
  await session.exchangeRecoveryCode('code', verifier);
  session.invalidate();
  assert.equal(session.getContext(), null);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(await session.exchangeRecoveryCode('code', verifier), { ok: true });
});

test('REST PKCE late credentials are revoked after cancellation or timeout', async () => {
  for (const stage of ['headers', 'body']) {
    for (const reason of ['abort', 'timeout']) {
      const gate = deferredRecovery();
      const entered = deferredRecovery();
      const cleaned = deferredRecovery();
      const controller = new AbortController();
      const requests = [];
      const transport = createCloudAuthTransport({
        url: 'https://example.test', publishableKey: 'sb_publishable_test', timeoutMs: 20,
        fetch: async (url, options) => {
          requests.push({ url, options });
          if (url.includes('/logout')) {
            cleaned.resolve();
            return { ok: true };
          }
          if (stage === 'headers') {
            entered.resolve();
            await gate.promise;
          }
          return { ok: true, json: async () => {
            if (stage === 'body') {
              entered.resolve();
              await gate.promise;
            }
            return payload;
          } };
        }
      });
      const session = createRecoverySession({ transport });
      const pending = session.exchangeRecoveryCode('code', verifier, controller.signal);
      await entered.promise;
      if (reason === 'abort') controller.abort();
      assert.equal((await pending).code, reason === 'abort' ? 'aborted' : 'network-error');
      assert.equal(session.getContext(), null);
      gate.resolve();
      await cleaned.promise;
      assert.equal(requests.length, 2);
      assert.match(requests[1].url, /logout\?scope=local$/);
      assert.equal(requests[1].options.headers.Authorization, 'Bearer ' + payload.access_token);
      assert.equal(requests[1].options.signal.aborted, false);
      assert.equal(session.getContext(), null);
    }
  }
});
