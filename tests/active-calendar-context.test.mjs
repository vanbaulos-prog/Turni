import test from 'node:test';
import assert from 'node:assert/strict';
import { switchActiveCalendar, reloadActiveCalendarState, createActiveCalendarSaver } from '../src/services/active-calendar.js';

function fixture() {
  let generation = 1;
  let resolve;
  const state = { activeCalendarId: 'a', activeCalendarName: 'A', calendarRevision: 1, shifts: {}, shiftTypes: [], calendarConflict: null };
  const guard = { capture: () => ({ generation }), isCurrent: captured => captured.generation === generation };
  const load = () => new Promise(done => { resolve = done; });
  const snapshot = id => ({ calendar: { id, name: id, revision: 2 }, revision: 2, shifts: {}, shiftTypes: [] });
  return { state, guard, load, snapshot, resolve: value => resolve(value), invalidate: () => generation++ };
}

test('switch rejects late snapshot after context invalidation', async () => {
  const f = fixture();
  const pending = switchActiveCalendar(f.state, 'b', f);
  f.invalidate();
  f.resolve(f.snapshot('b'));
  await assert.rejects(pending, { code: 'stale-request' });
  assert.equal(f.state.activeCalendarId, 'a');
});

test('reload rejects late snapshot after active calendar changes', async () => {
  const f = fixture();
  const pending = reloadActiveCalendarState(f.state, f);
  f.state.activeCalendarId = 'b';
  f.resolve(f.snapshot('a'));
  await assert.rejects(pending, { code: 'stale-request' });
  assert.equal(f.state.calendarRevision, 1);
});

test('valid current snapshot is still installed', async () => {
  const f = fixture();
  const pending = switchActiveCalendar(f.state, 'b', f);
  f.resolve(f.snapshot('b'));
  await pending;
  assert.equal(f.state.activeCalendarId, 'b');
  assert.equal(f.state.calendarRevision, 2);
});

test('stale successful save does not publish revision and reports commit', async () => {
  const f = fixture();
  const save = createActiveCalendarSaver(f.state, f.load, f.guard);
  const pending = save(f.state);
  f.invalidate();
  f.resolve({ ok: true, revision: 2 });
  const result = await pending;
  assert.equal(result.error.code, 'stale-request');
  assert.equal(result.committed, true);
  assert.equal(f.state.calendarRevision, 1);
});

test('stale conflict does not mark the new context as conflicted', async () => {
  const f = fixture();
  const pending = createActiveCalendarSaver(f.state, f.load, f.guard)(f.state);
  f.invalidate();
  f.resolve({ ok: false, conflict: true });
  assert.equal((await pending).error.code, 'stale-request');
  assert.equal(f.state.calendarConflict, null);
});

test('current successful save still advances revision', async () => {
  const f = fixture();
  const pending = createActiveCalendarSaver(f.state, f.load, f.guard)(f.state);
  f.resolve({ ok: true, revision: 2 });
  assert.equal((await pending).ok, true);
  assert.equal(f.state.calendarRevision, 2);
});
