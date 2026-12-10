import test from 'node:test';
import assert from 'node:assert/strict';
const { diagnoseTypeData } = await import('../src/services/type-diagnostics.js');

const active = {
  id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e', archived: false
};
const archived = {
  id: 'old-night', code: 'N', description: 'Notte', color: '#7776b5', archived: true
};

test('valid active and archived types and archived historical references are accepted', () => {
  assert.deepEqual(diagnoseTypeData([active, archived], {
    '2026-12-01': [
      { id: 'one', kind: 'all-day', typeId: 'M2' },
      { id: 'two', kind: 'timed', typeId: 'old-night', startTime: '22:00', endTime: '06:00' }
    ]
  }), []);
});

test('legacy type without archived is valid and treated as active without adding a field', () => {
  const legacy = { id: 'RP', code: 'RP', description: 'Riposo', color: '#8bd5a5' };
  assert.deepEqual(diagnoseTypeData([legacy], {}), []);
  assert.equal(Object.hasOwn(legacy, 'archived'), false);
});

test('missing and empty type ids are reported', () => {
  const anomalies = diagnoseTypeData([
    { code: 'A', description: 'Uno', color: '#112233' },
    { id: ' ', code: 'B', description: 'Due', color: '#112233' }
  ], {});
  assert.equal(anomalies.filter(item => item.code === 'invalid-type-id').length, 2);
});

test('duplicate type ids are reported', () => {
  const anomalies = diagnoseTypeData([active, { ...archived, id: active.id }], {});
  assert.ok(anomalies.some(item => item.code === 'duplicate-type-id' && item.typeId === 'M2'));
});

test('active duplicate codes ignore case and surrounding whitespace', () => {
  const anomalies = diagnoseTypeData([
    { ...active, code: ' M2 ' },
    { ...archived, id: 'second', code: 'm2', archived: false }
  ], {});
  assert.ok(anomalies.some(item => item.code === 'duplicate-active-type-code'));
});

test('archived types do not participate in active code uniqueness', () => {
  const anomalies = diagnoseTypeData([
    { ...active, code: 'M2' },
    { ...archived, code: ' m2 ', archived: true }
  ], {});
  assert.equal(anomalies.some(item => item.code === 'duplicate-active-type-code'), false);
});

test('malformed records and fields are reported without throwing', () => {
  const anomalies = diagnoseTypeData([
    null,
    { id: 2, code: '', description: null, color: 'red', archived: 'false' }
  ], {});
  const codes = anomalies.map(item => item.code);
  for (const expected of [
    'invalid-type-record', 'invalid-type-id', 'invalid-type-code',
    'invalid-type-description', 'invalid-type-color', 'invalid-type-archived'
  ]) assert.ok(codes.includes(expected), `Expected ${expected}`);
});

test('type references are valid, orphaned, ambiguous, or invalid as appropriate', () => {
  const anomalies = diagnoseTypeData([
    active,
    { ...archived, id: 'duplicate' },
    { ...archived, id: 'duplicate' }
  ], {
    '2026-12-01': [
      { id: 'one', kind: 'all-day', typeId: 'M2' },
      { id: 'two', kind: 'all-day', typeId: 'missing' },
      { id: 'three', kind: 'all-day', typeId: 'duplicate' },
      { id: 'four', kind: 'all-day', typeId: '' }
    ]
  });
  assert.equal(anomalies.filter(item => item.code === 'orphan-type-reference').length, 1);
  assert.equal(anomalies.filter(item => item.code === 'ambiguous-type-reference').length, 1);
  assert.equal(anomalies.filter(item => item.code === 'invalid-type-reference').length, 1);
});

test('empty inputs produce no anomalies', () => {
  assert.deepEqual(diagnoseTypeData([], {}), []);
});

test('diagnosis does not mutate or require writable input objects', () => {
  const types = Object.freeze([Object.freeze({ ...active })]);
  const shifts = Object.freeze({
    '2026-12-01': Object.freeze([Object.freeze({ id: 'one', kind: 'all-day', typeId: 'M2' })])
  });
  assert.deepEqual(diagnoseTypeData(types, shifts), []);
  assert.equal(Object.hasOwn(types[0], 'archived'), true);
});
