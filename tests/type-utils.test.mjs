import test from 'node:test';
import assert from 'node:assert/strict';
import { copyTypeRecords, findActiveTypeCodeDuplicate, getUsableActiveTypes, normalizeTypeCode } from '../src/services/type-utils.js';

const type = (id, code, archived = false) => ({
  id, code, description: `Descrizione ${code}`, color: '#123456', archived
});

test('active code comparison trims outer whitespace and ignores case', () => {
  const types = [type('first', '  m2  ')];
  assert.equal(normalizeTypeCode(' M2 '), 'm2');
  assert.equal(findActiveTypeCodeDuplicate(types, 'M2', 'new')?.id, 'first');
  assert.equal(findActiveTypeCodeDuplicate(types, ' m2 ', 'new')?.id, 'first');
});

test('duplicate lookup excludes the edited id and archived records', () => {
  const types = [
    type('edited', 'M2'),
    type('archived', 'm2', true)
  ];
  assert.equal(findActiveTypeCodeDuplicate(types, ' m2 ', 'edited'), null);
});

test('reactivation is rejected when an active type already uses the normalized code', () => {
  const types = [
    type('current-active', ' M2 '),
    type('old-archived', 'm2', true)
  ];
  assert.equal(findActiveTypeCodeDuplicate(types, types[1].code, types[1].id)?.id, 'current-active');
});

test('usable active type selection ignores null, non-object, malformed and ambiguous records', () => {
  const valid = type('valid', 'M2');
  const result = getUsableActiveTypes([
    null,
    'legacy-string',
    42,
    [],
    { id: 'missing-fields' },
    valid,
    type('archived', 'N', true)
  ]);
  assert.deepEqual(result, [valid]);
});

test('one valid M2 record with no other M2 id remains usable', () => {
  const valid = type('M2', 'M2');
  assert.deepEqual(getUsableActiveTypes([valid]), [valid]);
});

test('valid and malformed records sharing M2 make the id unusable for both', () => {
  const valid = type('M2', 'M2');
  const malformed = { id: 'M2', code: 4, description: 'Incompleta', color: '#123456' };
  assert.deepEqual(getUsableActiveTypes([valid, malformed]), []);
});

test('two valid records sharing M2 are both unusable', () => {
  assert.deepEqual(getUsableActiveTypes([
    type('M2', 'M2'),
    type('M2', 'M2 bis')
  ]), []);
});

test('malformed M3 does not make a unique valid M2 unusable', () => {
  const valid = type('M2', 'M2');
  assert.deepEqual(getUsableActiveTypes([
    valid,
    { id: 'M3', code: 4, description: 'Incompleta', color: '#123456' }
  ]), [valid]);
});

test('records without a non-empty string id are never usable', () => {
  assert.deepEqual(getUsableActiveTypes([
    { code: 'M2', description: 'Mattina', color: '#123456' },
    { id: '', code: 'M4', description: 'Pomeriggio', color: '#123456' },
    { id: 2, code: 'N', description: 'Notte', color: '#123456' }
  ]), []);
});

test('normal valid active types remain available for manual insertion', () => {
  const morning = type('M2', 'M2');
  const night = type('N', 'N');
  const available = getUsableActiveTypes([morning, night, type('RP', 'RP', true)]);
  assert.deepEqual(available, [morning, night]);
  assert.equal(available[0], morning);
  assert.equal(available[1], night);
});

test('persistence copies preserve malformed entries without rewriting their values', () => {
  const malformedObject = { id: null, code: 4 };
  const malformedArray = ['legacy', null];
  const valid = type('valid', 'M2');
  const input = [null, 'legacy', 42, malformedArray, malformedObject, valid];
  const copied = copyTypeRecords(input);
  assert.deepEqual(copied, input);
  assert.notEqual(copied, input);
  assert.equal(copied[3], malformedArray);
  assert.equal(copied[4], malformedObject);
  assert.equal(copied[0], null);
  assert.equal(copied[1], 'legacy');
  assert.equal(copied[2], 42);
  assert.notEqual(copied[5], valid);
  assert.deepEqual(copied[5], valid);
});
