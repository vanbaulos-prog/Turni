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
  assert.deepEqual(Object.keys(session).sort(), ['getContext', 'invalidate']);
  assert.equal(Object.isFrozen(session), true);
  assert.equal(JSON.stringify(session), '{}');
});
