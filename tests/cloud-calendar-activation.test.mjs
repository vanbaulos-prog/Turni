import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { createContextTransition } from '../src/services/context-transition.js';
import { createOperationCoordinator } from '../src/services/operation-coordinator.js';
import { loadContextData } from '../src/services/context-data.js';
import { clearContextData, publishContextData, selectCalendarForPublication, activateCloudCalendar } from '../src/services/context-publication.js';
import { canEditCloudShift, applyCalendarPermissions } from '../src/services/calendar-permissions.js';
import { createCloudEditProposal } from '../src/services/cloud-edit-proposal.js';

const first = '33333333-3333-4333-8333-333333333333';
const second = '44444444-4444-4444-8444-444444444444';
const date = '2026-12-01';
function fixture(role = 'owner') {
  let session = { userId: '11111111-1111-4111-8111-111111111111', generation: 1 };
  let entries = [first, second].map(id => ({ id, name: 'Synthetic ' + id, role, revision: 0 }));
  const reads = [], writes = [], handles = [];
  let delay;
  const provider = {
    getContext: () => session,
    isCurrent: result => result?.context === session,
    listCalendars: async () => ({ ok: true, context: session, data: structuredClone(entries) }),
    async loadCalendarState(id) {
      reads.push(id); const captured = session;
      if (delay) await delay();
      return { ok: true, context: captured, data: { calendar: { id, name: 'Synthetic ' + id, revision: 0 }, revision: 0,
        shiftTypes: [{ id: 'M', code: 'M', description: 'Synthetic shift', color: '#123456' }],
        shifts: { [date]: [{ id: 'shift', typeId: 'M', kind: 'timed', startTime: '08:00', endTime: '12:00' }] } } };
    },
    prepareSaveAttempt(id, payload, revision) {
      const attempt = Object.freeze({ calendarId: id, operationId: 'synthetic-' + handles.length, expectedRevision: revision });
      handles.push(attempt);
      return { ok: true, context: session, attempt };
    },
    async saveCalendarState(attempt) {
      writes.push(attempt);
      return { ok: true, context: session, outcome: 'confirmed', calendarId: attempt.calendarId,
        operationId: attempt.operationId, revision: attempt.expectedRevision + 1 };
    },
    replaySaveAttempt(attempt) { return this.saveCalendarState(attempt); }
  };
  const boundary = createApplicationPersistence({ cloudProvider: provider, cloudSaveAdapter: provider, local: {} });
  const state = {}, catalog = [];
  let suspended = false;
  const transition = createContextTransition({ boundary, coordinator: createOperationCoordinator(),
    suspend: () => { suspended = true; }, clear: () => clearContextData(state, catalog), load: loadContextData,
    select: (context, data) => selectCalendarForPublication(boundary.applicationContext, context, data),
    publish: (data, context) => publishContextData({ state, catalog, data, context, isCurrent: boundary.applicationContext.isCurrent }),
    resume: () => { suspended = false; }
  });
  return { boundary, transition, state, catalog, reads, writes,
    switchTo: calendarId => activateCloudCalendar({ state, catalog, boundary, calendarId }),
    setCatalog: value => { entries = value; }, delay: value => { delay = value; },
    invalidate: () => { session = { ...session, generation: session.generation + 1 }; },
    suspended: () => suspended };
}

for (const role of ['owner', 'editor', 'viewer']) test(`v78: initial catalog publication binds ${role} before edit permissions and writer`, async () => {
  const f = fixture(role);
  const result = await f.transition.change('supabase'); assert.equal(result.ok, true);
  const context = f.boundary.applicationContext.getContext();
  assert.equal(context.calendarId, first); assert.equal(context.role, role); assert.equal(context.canWrite, false);
  assert.equal(f.boundary.applicationContext.isCurrent(result.context), true); assert.equal(f.suspended(), false);
  applyCalendarPermissions(f.state, context, { getElementById: () => null });
  assert.equal(f.state.canWrite, false); assert.equal(f.state.canEditExistingShifts, role !== 'viewer');
  assert.equal(canEditCloudShift(f.state, context), role !== 'viewer');
  const custodian = createCloudEditProposal({ state: f.state, boundary: f.boundary });
  const prepared = custodian.prepare({ date, shiftId: 'shift', entry: { ...f.state.shifts[date][0], startTime: '09:00' } });
  assert.equal(prepared.ok, role !== 'viewer');
  if (role !== 'viewer') {
    assert.equal((await custodian.save()).ok, true); assert.equal(f.state.calendarRevision, 1);
    assert.equal(f.state.shifts[date][0].startTime, '09:00');
  } else assert.equal(f.writes.length, 0);
  assert.equal((await f.boundary.persistence.saveCalendarState(first, {}, 0)).error.code, 'read-only');
});

test('v78: calendar switch refreshes role and invalidates old writer context', async () => {
  const f = fixture(); await f.transition.change('supabase');
  const old = f.boundary.applicationContext.getContext();
  const prepared = f.boundary.cloudSave.prepareSaveAttempt(first, f.state, 0); assert.equal(prepared.ok, true);
  f.setCatalog([{ id: first, name: 'First', role: 'owner' }, { id: second, name: 'Second', role: 'viewer' }]);
  await f.switchTo(second);
  assert.equal(f.state.activeCalendarId, second); assert.equal(f.boundary.applicationContext.getContext().calendarId, second);
  assert.equal(f.boundary.applicationContext.getContext().role, 'viewer');
  assert.equal(canEditCloudShift(f.state, f.boundary.applicationContext.getContext()), false);
  assert.equal(f.boundary.applicationContext.isCurrent(old), false);
  assert.equal((await f.boundary.cloudSave.saveCalendarState(prepared.attempt)).code, 'stale-request');
  assert.equal(f.writes.length, 0);
});

test('v78: missing/revoked calendar cannot silently activate a fallback', async () => {
  const f = fixture(); await f.transition.change('supabase');
  const before = structuredClone(f.state), old = f.boundary.applicationContext.getContext();
  f.setCatalog([{ id: first, name: 'First', role: 'owner' }]);
  await assert.rejects(f.switchTo(second), { code: 'calendar-not-found' });
  assert.deepEqual(f.state, before); assert.equal(f.boundary.applicationContext.isCurrent(old), true);
});

test('v78: late snapshot after account invalidation cannot bind or publish calendar', async () => {
  const f = fixture(); await f.transition.change('supabase');
  const before = structuredClone(f.state);
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  f.delay(() => new Promise(resolve => { release = resolve; entered(); }));
  const switching = f.switchTo(second); await started;
  f.invalidate(); release(); await assert.rejects(switching, { code: 'stale-request' });
  assert.deepEqual(f.state, before); assert.equal(f.boundary.applicationContext.getContext(), null);
});

test('v78: empty catalog retains no selection; local publication leaves local context untouched', async () => {
  const f = fixture(); f.setCatalog([]); assert.equal((await f.transition.change('supabase')).ok, true);
  assert.equal(f.state.activeCalendarId, null); assert.equal(f.boundary.applicationContext.getContext().calendarId, null);
  const local = f.boundary.transition('local');
  assert.equal(selectCalendarForPublication(f.boundary.applicationContext, local, {}), local);
  assert.equal(f.boundary.applicationContext.isCurrent(local), true);
});

test('v78: production hooks bind initial selection and use explicit cloud calendar activation', () => {
  const source = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(source, /select\(context, data\)\s*\{\s*return selectCalendarForPublication\(applicationPersistence.applicationContext, context, data\)/);
  assert.match(source, /await activateCloudCalendar\(\{ state, catalog: calendars, boundary: applicationPersistence, calendarId \}\)/);
});
