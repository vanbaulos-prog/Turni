import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeRecoveryCallback } from '../src/services/recovery-callback.js';

const redirectTo = 'https://example.invalid/Turni/recovery/';
function fixture(href = redirectTo + '?code=synthetic-code') {
  const calls = [];
  let verifier = 'A'.repeat(43);
  const options = { href, redirectTo,
    replaceUrl: url => calls.push(['replace', url]),
    verifierStore: {
      consume() { calls.push(['consume']); const value = verifier; verifier = null; return value; },
      clear() { calls.push(['clear']); verifier = null; }
    }
  };
  return { calls, options };
}
test('callback scrubs URL before consuming verifier', () => {
  const { calls, options } = fixture();
  assert.deepEqual(consumeRecoveryCallback(options), { ok: true, code: 'synthetic-code', verifier: 'A'.repeat(43) });
  assert.deepEqual(calls, [['replace', redirectTo], ['consume']]);
});
test('callback replay fails without verifier', () => {
  const { options } = fixture();
  assert.equal(consumeRecoveryCallback(options).ok, true);
  assert.deepEqual(consumeRecoveryCallback(options), { ok: false, code: 'recovery-verifier-missing' });
});
test('wrong origin or path does not consume recovery state', () => {
  for (const href of ['https://other.invalid/Turni/recovery/?code=x', 'https://example.invalid/Turni/?code=x', 'http://example.invalid/Turni/recovery/?code=x']) {
    const { calls, options } = fixture(href);
    assert.equal(consumeRecoveryCallback(options).ok, false);
    assert.deepEqual(calls, []);
  }
});
test('ambiguous and malformed callbacks scrub URL without touching an unrelated pending verifier', () => {
  for (const suffix of ['?code=a&code=b', '?code=', '?code=a&access_token=x', '#access_token=x', '?error=expired', '?code=%20', '?code=a#x']) {
    const { calls, options } = fixture(redirectTo + suffix);
    assert.deepEqual(consumeRecoveryCallback(options), { ok: false, code: 'invalid-callback' });
    assert.deepEqual(calls, [['replace', redirectTo]]);
    assert.equal(consumeRecoveryCallback({ ...options, href: redirectTo + '?code=synthetic-code' }).ok, true);
  }
});

test('bare callback is not a recovery attempt and does not consume or invalidate the pending verifier', () => {
  const { calls, options } = fixture(redirectTo);
  assert.deepEqual(consumeRecoveryCallback(options), { ok: false, code: 'callback-empty' });
  assert.deepEqual(calls, [['replace', redirectTo]]);
  assert.equal(consumeRecoveryCallback({ ...options, href: redirectTo + '?code=synthetic-code' }).ok, true);
});
test('URL cleanup failure prevents release of verifier', () => {
  const { calls, options } = fixture();
  options.replaceUrl = () => { throw new Error('history unavailable'); };
  assert.deepEqual(consumeRecoveryCallback(options), { ok: false, code: 'callback-cleanup-failed' });
  assert.deepEqual(calls, []);
});
test('storage failure does not expose callback credentials', () => {
  const { options } = fixture();
  options.verifierStore.consume = () => { throw new Error('private'); };
  assert.deepEqual(consumeRecoveryCallback(options), { ok: false, code: 'recovery-storage-failed' });
});
