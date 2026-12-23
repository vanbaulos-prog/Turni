import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContextData } from '../src/services/context-data.js';

const cloud = { backend: 'supabase' };
const local = { backend: 'local' };
function fixture(catalog) {
  const calls = [];
  return { calls, persistence: {
    listCalendars: async () => catalog,
    loadCalendarState: async id => {
      calls.push(id);
      return { calendar: { id, name: id, revision: 1 }, revision: 1, shifts: {}, shiftTypes: [] };
    }
  }};
}
const entry = id => ({ id, name: id, role: 'viewer' });

test('empty cloud catalog does not load or create a calendar', async () => {
  const f = fixture([]);
  assert.deepEqual(await loadContextData(cloud, f.persistence), { catalog: [], snapshot: null });
  assert.deepEqual(f.calls, []);
});
test('empty local catalog is rejected', async () => {
  const f = fixture([]);
  await assert.rejects(loadContextData(local, f.persistence));
});
test('cloud loads first available calendar', async () => {
  const f = fixture([entry('a'), entry('b')]);
  assert.equal((await loadContextData(cloud, f.persistence)).snapshot.calendar.id, 'a');
});
test('local prefers local-default', async () => {
  const f = fixture([entry('a'), entry('local-default')]);
  assert.equal((await loadContextData(local, f.persistence)).snapshot.calendar.id, 'local-default');
});
test('explicit preferred calendar is selected if available', async () => {
  const f = fixture([entry('a'), entry('b')]);
  assert.equal((await loadContextData(local, f.persistence, { preferredId: 'b' })).snapshot.calendar.id, 'b');
});
test('invalid cloud role prevents snapshot read', async () => {
  const f = fixture([{ ...entry('a'), role: 'admin' }]);
  await assert.rejects(loadContextData(cloud, f.persistence));
  assert.deepEqual(f.calls, []);
});
test('duplicate calendar identifiers prevent snapshot read', async () => {
  const f = fixture([entry('a'), entry('a')]);
  await assert.rejects(loadContextData(cloud, f.persistence));
  assert.deepEqual(f.calls, []);
});
test('missing snapshot rejects without fallback', async () => {
  const f = fixture([entry('a'), entry('b')]);
  f.persistence.loadCalendarState = async id => { f.calls.push(id); return null; };
  await assert.rejects(loadContextData(cloud, f.persistence));
  assert.deepEqual(f.calls, ['a']);
});
