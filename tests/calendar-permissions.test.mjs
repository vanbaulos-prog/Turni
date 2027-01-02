import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { applyCalendarPermissions, canEditCloudShift, canInsertCloudShift, canManageCloudTypes, canDeleteCloudShift } from '../src/services/calendar-permissions.js';
import { loadContextData } from '../src/services/context-data.js';
import { publishContextData } from '../src/services/context-publication.js';

function fixture(entries = []) {
  const session = { userId: 'A', generation: 1 };
  let writes = 0;
  const provider = {
    getContext: () => session,
    isCurrent: result => result?.context === session,
    listCalendars: async () => ({ ok: true, context: session, data: entries }),
    loadCalendarState: async id => ({ ok: true, context: session, data: {
      calendar: { id, name: 'Cloud', revision: 0 }, revision: 0, shifts: {}, shiftTypes: []
    } })
  };
  const app = createApplicationPersistence({ cloudProvider: provider, local: {
    saveCalendarState: async () => { writes++; return { ok: true }; }
  } });
  const controls = Object.fromEntries(['openConfig', 'calendarActionsSlot', 'createCalendarFromSettings',
    'backupCard', 'openCalendar', 'openSettings', 'saveEdit'].map(id => [id, { hidden: false }]));
  const state = {};
  const sync = () => applyCalendarPermissions(state, app.applicationContext.getContext(),
    { getElementById: id => controls[id] });
  return { app, controls, state, sync, writes: () => writes };
}

test('v77: existing cloud shift capability is narrow and never grants general writes', () => {
  const state = { activeCalendarId: 'calendar', calendarRevision: 0 };
  for (const role of ['owner', 'editor', 'viewer']) {
    const context = { backend: 'supabase', calendarId: 'calendar', role, canWrite: false };
    assert.equal(canEditCloudShift(state, context), role !== 'viewer');
    applyCalendarPermissions(state, context, { getElementById: () => null });
    assert.equal(state.canWrite, false); assert.equal(state.canEditExistingShifts, role !== 'viewer');
  }
  for (const context of [null, { backend: 'local', calendarId: 'calendar', role: 'owner' },
    { backend: 'supabase', calendarId: 'other', role: 'owner' }]) assert.equal(canEditCloudShift(state, context), false);
  assert.equal(canEditCloudShift({ ...state, calendarRevision: null }, { backend: 'supabase', calendarId: 'calendar', role: 'editor' }), false);
});

test('v88: insertion is a distinct owner/editor capability, with valid active identity and revision', () => {
  const state = { activeCalendarId: 'calendar', calendarRevision: 0 };
  for (const role of ['owner', 'editor', 'viewer']) {
    const context = { backend: 'supabase', calendarId: 'calendar', role, userId: 'user', canWrite: false };
    applyCalendarPermissions(state, context, { getElementById: () => null });
    assert.equal(state.canInsertShifts, role !== 'viewer'); assert.equal(state.canWrite, false);
    assert.equal(canInsertCloudShift(state, context), role !== 'viewer');
    for (const revision of [-1, null, Number.MAX_SAFE_INTEGER])
      assert.equal(canInsertCloudShift({ ...state, calendarRevision: revision }, context), false);
    assert.equal(canInsertCloudShift({ ...state, activeCalendarId: 'other' }, context), false);
  }
  assert.equal(canInsertCloudShift(state, null), false);
  assert.equal(canInsertCloudShift(state, { backend: 'supabase', calendarId: 'calendar', role: 'owner' }), false);
});

test('permission presentation follows local, cloud and explicit local recovery', () => {
  const { app, controls, state, sync } = fixture();
  for (const mode of ['local', 'supabase', 'local']) {
    app.transition(mode);
    sync();
    assert.equal(state.canWrite, mode === 'local');
    assert.equal(controls.saveEdit.disabled, mode !== 'local');
    for (const id of ['openConfig', 'calendarActionsSlot', 'backupCard'])
      assert.equal(controls[id].hidden, mode === 'supabase');
    assert.equal(controls.createCalendarFromSettings.hidden, false);
    assert.equal(controls.openCalendar.hidden, false);
    assert.equal(controls.openSettings.hidden, false);
  }
});

test('missing context hides write controls', () => {
  const { controls, state } = fixture();
  applyCalendarPermissions(state, null, { getElementById: id => controls[id] });
  assert.equal(state.canWrite, false);
  assert.equal(controls.saveEdit.disabled, true);
  assert.equal(controls.backupCard.hidden, true);
  assert.equal(controls.createCalendarFromSettings.hidden, true);
});

test('v94 types and deletion capabilities are scoped to active owner/editor and never enable general mutations',()=>{
  for(const role of ['owner','editor','viewer']){
    const state={activeCalendarId:'calendar',calendarRevision:0},context={backend:'supabase',userId:'actor',calendarId:'calendar',role,canWrite:false};
    const controls={openConfig:{},calendarActionsSlot:{},backupCard:{}};
    applyCalendarPermissions(state,context,{getElementById:id=>controls[id]});
    assert.equal(canManageCloudTypes(state,context),role!=='viewer');assert.equal(canDeleteCloudShift(state,context),role!=='viewer');
    assert.equal(controls.openConfig.hidden,role==='viewer');assert.equal(state.canWrite,false);
    assert.equal(controls.backupCard.hidden,true);assert.equal(controls.calendarActionsSlot.hidden,true);
    assert.equal(canManageCloudTypes({...state,activeCalendarId:null},context),false);
    assert.equal(canDeleteCloudShift(state,{...context,userId:null}),false);
    assert.equal(canInsertCloudShift({...state,cloudSnapshotChangePending:true},context),false);
  }
});

test('empty cloud catalog publishes no previous local calendar', async () => {
  const { app, state, sync } = fixture();
  Object.assign(state, { activeCalendarId: 'local', shifts: { old: [] } });
  const catalog = [{ id: 'local' }];
  const context = app.transition('supabase');
  const data = await loadContextData(context, app.persistence);
  publishContextData({ state, catalog, data, context, isCurrent: app.applicationContext.isCurrent });
  sync();
  assert.deepEqual(catalog, []);
  assert.equal(state.activeCalendarId, null);
  assert.deepEqual(state.shifts, {});
  assert.equal(state.canWrite, false);
});

for (const role of ['owner', 'editor', 'viewer']) {
  test('cloud ' + role + ' can select and read but cannot invoke writes directly', async () => {
    const { app, state, sync, writes } = fixture([{ id: 'cloud', name: 'Cloud', role }]);
    const initial = app.transition('supabase');
    const data = await loadContextData(initial, app.persistence);
    const context = app.applicationContext.selectCalendar(initial, 'cloud', role);
    const catalog = [];
    publishContextData({ state, catalog, data, context, isCurrent: app.applicationContext.isCurrent });
    sync();
    assert.equal(state.activeCalendarId, 'cloud');
    assert.equal(state.canWrite, false);
    for (const method of ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState'])
      assert.equal((await app.persistence[method]()).error.code, 'read-only');
    assert.equal(writes(), 0);
  });
}
