import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, createHash } from 'node:crypto';
import { createRecoveryPkce, createRecoveryVerifierStore } from '../src/services/recovery-pkce.js';

function fixture() {
  const values = new Map();
  let time = 1000;
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  return { values, storage, advance: ms => { time += ms; },
    store: createRecoveryVerifierStore({ storage, now: () => time, ttlMs: 100 }) };
}

test('PKCE uses random 32-byte verifier and SHA-256 base64url challenge', async () => {
  const first = await createRecoveryPkce(webcrypto);
  const second = await createRecoveryPkce(webcrypto);
  assert.match(first.verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first.verifier, second.verifier);
  assert.equal(first.challenge, createHash('sha256').update(first.verifier).digest('base64url'));
});
test('PKCE fails closed without secure crypto', async () => {
  await assert.rejects(createRecoveryPkce({}), /secure-crypto-required/);
});
test('verifier is consumed only once', () => {
  const { store, values } = fixture();
  store.save('A'.repeat(43));
  assert.equal(store.consume(), 'A'.repeat(43));
  assert.equal(store.consume(), null);
  assert.equal(values.size, 0);
});
test('expired or future verifier is discarded', () => {
  const { store, advance } = fixture();
  store.save('A'.repeat(43));
  advance(100);
  assert.equal(store.consume(), null);
  store.save('A'.repeat(43));
  advance(-1);
  assert.equal(store.consume(), null);
});
test('malformed stored state is discarded and invalid input rejected', () => {
  const { store, values } = fixture();
  assert.throws(() => store.save('short'), /invalid-verifier/);
  store.save('A'.repeat(43));
  const key = [...values.keys()][0];
  values.set(key, '{');
  assert.equal(store.consume(), null);
  assert.equal(values.size, 0);
});
test('new request replaces previous verifier and clear cancels recovery', () => {
  const { store } = fixture();
  store.save('A'.repeat(43));
  store.save('B'.repeat(43));
  assert.equal(store.consume(), 'B'.repeat(43));
  store.save('A'.repeat(43));
  store.clear();
  assert.equal(store.consume(), null);
});
test('storage failure does not release a reusable verifier', () => {
  const store = createRecoveryVerifierStore({ storage: {
    getItem: () => JSON.stringify({ verifier: 'A'.repeat(43), issuedAt: 1000 }),
    removeItem: () => { throw new Error('storage unavailable'); }
  }, now: () => 1000 });
  assert.throws(() => store.consume(), /storage unavailable/);
});
