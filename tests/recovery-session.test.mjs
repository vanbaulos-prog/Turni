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
  expires_at: 2000000000, user: { id: 'temporary-user' }
};

test('PKCE exchange forwards inputs and exposes only opaque context', async () => {
  const signal = new AbortController().signal;
  const session = createRecoverySession({ transport: {
    async exchangeRecoveryCode(...args) {
      assert.deepEqual(args, ['code', verifier, signal]);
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
      async exchangeRecoveryCode() { return { ok: true, data }; }
    } });
    assert.equal((await session.exchangeRecoveryCode('code', verifier)).code, 'invalid-response');
    assert.equal(session.getContext(), null);
  }
});

test('PKCE sanitizes transport failures and thrown errors', async () => {
  const session = createRecoverySession({ transport: {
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
  const transport = { async exchangeRecoveryCode() { return { ok: true, data: payload }; } };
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
