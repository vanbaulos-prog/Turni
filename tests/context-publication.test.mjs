import test from 'node:test';
import assert from 'node:assert/strict';
import { clearContextData, publishContextData } from '../src/services/context-publication.js';

function fixture(backend = 'supabase') {
  const state = { activeCalendarId: 'old', activeCalendarName: 'Old', calendarRevision: 7,
    shifts: { old: [] }, shiftTypes: ['old'], calendarConflict: {}, calendarView: 'week' };
  const catalog = [{ id: 'old' }];
  const context = { backend };
  const calendar = { id: 'new', name: 'New', revision: 1 };
  const data = { catalog: [calendar], snapshot: { calendar, revision: 1, shifts: {}, shiftTypes: [] } };
  return { state, catalog, context, data, isCurrent: () => true };
}
test('clear removes previous calendar data but preserves view', () => {
  const f = fixture();
  clearContextData(f.state, f.catalog);
  assert.deepEqual(f.state, { activeCalendarId: null, activeCalendarName: '', calendarRevision: null,
    shifts: {}, shiftTypes: [], calendarConflict: null, calendarView: 'week' });
  assert.deepEqual(f.catalog, []);
});
test('cloud publication replaces state and denies writes', () => {
  const f = fixture();
  assert.deepEqual(publishContextData(f), { hasCalendar: true, canWrite: false });
  assert.equal(f.state.activeCalendarId, 'new');
  assert.equal(f.state.calendarRevision, 1);
  assert.equal(f.state.calendarConflict, null);
  assert.deepEqual(f.catalog, f.data.catalog);
});
test('local publication allows writes', () => {
  assert.deepEqual(publishContextData(fixture('local')), { hasCalendar: true, canWrite: true });
});
test('empty cloud publication clears previous state', () => {
  const f = fixture();
  f.data = { catalog: [], snapshot: null };
  assert.deepEqual(publishContextData(f), { hasCalendar: false, canWrite: false });
  assert.equal(f.state.activeCalendarId, null);
  assert.deepEqual(f.state.shiftTypes, []);
  assert.deepEqual(f.catalog, []);
});
test('stale publication does not modify current state', () => {
  const f = fixture();
  f.isCurrent = () => false;
  assert.throws(() => publishContextData(f), { code: 'stale-request' });
  assert.equal(f.state.activeCalendarId, 'old');
  assert.deepEqual(f.catalog, [{ id: 'old' }]);
});
test('snapshot absent from catalog is rejected before mutation', () => {
  const f = fixture();
  f.data.catalog = [];
  assert.throws(() => publishContextData(f));
  assert.equal(f.state.activeCalendarId, 'old');
});
test('empty local publication is rejected', () => {
  const f = fixture('local');
  f.data = { catalog: [], snapshot: null };
  assert.throws(() => publishContextData(f));
  assert.equal(f.state.activeCalendarId, 'old');
});
