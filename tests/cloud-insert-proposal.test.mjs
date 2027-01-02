import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudInsertProposal } from '../src/services/cloud-insert-proposal.js';
import { createCloudSaveAdapter } from '../src/services/cloud-save-adapter.js';
import { createApplicationContext } from '../src/services/application-context.js';
import { createPersistenceRouter } from '../src/services/persistence-router.js';
import { canManageCloudTypes, canInsertCloudShift } from '../src/services/calendar-permissions.js';

const user = '11111111-1111-4111-8111-111111111111';
const otherUser = '22222222-2222-4222-8222-222222222222';
const calendar = '33333333-3333-4333-8333-333333333333';
const otherCalendar = '44444444-4444-4444-8444-444444444444';
const day = '2027-01-02';
const json = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const receipt = () => json({ ok: true, revision: 1 });
const timed = (id, startTime, endTime, typeId = 'M') => ({ id, typeId, kind: 'timed', startTime, endTime });
const draft = () => ({
  [day]: [timed('new-day', '10:00', '12:00')],
  '2027-01-03': [timed('new-night', '22:00', '06:00')],
  '2027-01-04': [timed('after-night', '06:00', '08:00')],
  '2027-01-07': [{ id: 'whole-day', typeId: 'M', kind: 'all-day' }]
});
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
async function fixture(rpc = receipt, role = 'owner') {
  const bodies = []; let ids = 0;
  const adapter = createCloudSaveAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '50000000-0000-4000-8000-' + String(++ids).padStart(12, '0'),
    fetch: async (url, init) => {
      if (url.endsWith('/user')) return json({ id: init.headers.Authorization === 'Bearer b' ? otherUser : user, role: 'authenticated' });
      assert.equal(url, 'https://project.example/rest/v1/rpc/save_calendar_snapshot');
      bodies.push(init.body); return rpc(url, init);
    } });
  await adapter.setSession({ accessToken: 'a', userId: user });
  const applicationContext = createApplicationContext({ cloudProvider: adapter });
  const router = createPersistenceRouter({ applicationContext, local: {}, cloud: {}, cloudSaveAdapter: adapter });
  router.transition('supabase'); applicationContext.selectCalendar(applicationContext.getContext(), calendar, role);
  const state = { activeCalendarId: calendar, calendarRevision: 0,
    shifts: { [day]: [timed('existing', '08:00', '10:00')],
      '2027-01-09': [{ id: 'old-archived', typeId: 'H', kind: 'all-day' }] },
    shiftTypes: [{ id: 'M', code: 'M', description: 'Morning', color: '#123456' },
      { id: 'H', code: 'H', description: 'Historical', color: '#abcdef', archived: true }] };
  const boundary = { applicationContext, cloudSave: router.cloudSave };
  const support = createCloudInsertProposal({ state, boundary });
  return { state, boundary, support, adapter, applicationContext, router, bodies, ids: () => ids,
    prepare: (value = draft()) => support.prepare({ draft: value }) };
}

test('insert: revise only an unsent preparation; invalid replacements and uncertain outcomes preserve original', async () => {
  const f = await fixture(() => { throw new Error('simulated response loss'); });
  f.prepare(); const original = f.support.getProposal();
  const malformed = draft(); malformed[day][0].typeId = 'missing';
  assert.equal(f.support.revisePrepared(malformed).ok, false);
  assert.deepEqual(f.support.getProposal(), original); assert.equal(f.ids(), 1);
  const updated = draft(); updated['2027-01-08'] = [{ id: 'later', typeId: 'M', kind: 'all-day' }];
  assert.equal(f.support.revisePrepared(updated).ok, true); assert.equal(f.ids(), 2);
  assert.notEqual(f.support.getProposal().operationId, original.operationId); assert.equal(f.bodies.length, 0);
  assert.equal((await f.support.save()).outcome, 'uncertain');
  const uncertain = f.support.getProposal();
  assert.equal(f.support.revisePrepared(draft()).code, 'insert-unsent-proposal-required');
  assert.deepEqual(f.support.getProposal(), uncertain); assert.equal(f.ids(), 2);
});

test('insert: a new explicit preparation after applied confirmation keeps saved shifts and cannot replace uncertainty', async () => {
  const f = await fixture((_url, init) => json({ ok: true, revision: JSON.parse(init.body).p_expected_revision + 1 }));
  f.prepare(); assert.equal(f.support.prepareNext({ draft: draft() }).code, 'insert-confirmation-required');
  await f.support.save(); f.support.applyConfirmed();
  const saved = structuredClone(f.state.shifts), oldId = f.support.getProposal().operationId;
  const additions = { '2027-01-08': [{ id: 'later-explicit', kind: 'all-day', typeId: 'M' }] };
  assert.equal(f.support.prepareNext({ draft: additions }).ok, true);
  assert.notEqual(f.support.getProposal().operationId, oldId); assert.equal(f.bodies.length, 1);
  assert.equal(f.support.getProposal().expectedRevision, 1); assert.deepEqual(f.state.shifts, saved);
  await f.support.save(); f.support.applyConfirmed();
  assert.equal(f.state.calendarRevision, 2); assert.equal(f.state.shifts['2027-01-08'][0].id, 'later-explicit');
  assert.deepEqual(f.state.shifts[day], saved[day]); assert.equal(f.support.leave().mayHaveCommitted, false);
});

test('insert: detached multi-day full snapshot appends to existing entries; receipt and explicit application are separate', async () => {
  const f = await fixture(), original = structuredClone(f.state), additions = draft(), beforeDraft = structuredClone(additions);
  const prepared = f.prepare(additions); assert.equal(prepared.outcome, 'prepared'); assert.equal(f.bodies.length, 0);
  assert.deepEqual(f.state, original); assert.equal(f.support.hasPendingChanges(), true);
  const proposal = f.support.getProposal();
  assert.deepEqual(proposal.snapshot.shifts[day], [...original.shifts[day], ...beforeDraft[day]]);
  assert.deepEqual(proposal.snapshot.shifts['2027-01-09'], original.shifts['2027-01-09']);
  assert.deepEqual(proposal.snapshot.shiftTypes, original.shiftTypes);
  assert.equal(f.support.applyConfirmed().code, 'insert-confirmation-required');
  additions[day][0].startTime = '11:00'; additions['2027-01-08'] = [{ id: 'later-edit', typeId: 'M', kind: 'all-day' }];
  proposal.draft[day][0].id = 'forged'; proposal.snapshot.shifts[day].length = 0;
  const confirmed = await f.support.save();
  assert.equal(confirmed.outcome, 'confirmed'); assert.deepEqual(f.state, original);
  assert.equal(f.support.getProposal().status, 'confirmed'); assert.equal(f.support.getProposal().canApply, true);
  assert.equal(f.support.hasPendingChanges(), true, 'Keep the submitted draft until explicit application/acknowledgment');
  const body = JSON.parse(f.bodies[0]);
  assert.equal(body.p_operation_id, prepared.operationId); assert.equal(body.p_expected_revision, 0);
  assert.deepEqual(body.p_shift_types, original.shiftTypes); assert.deepEqual(body.p_shifts[day], [...original.shifts[day], ...beforeDraft[day]]);
  assert.equal(Object.hasOwn(body.p_shifts, '2027-01-08'), false);
  assert.equal(Object.hasOwn(body.p_shifts['2027-01-03'][0], 'endDate'), false, 'Do not silently fill rollover fields');
  const types = f.state.shiftTypes;
  assert.deepEqual(f.support.applyConfirmed(), { ok: true, outcome: 'applied', revision: 1 });
  assert.equal(f.state.shiftTypes, types); assert.equal(f.state.calendarRevision, 1);
  assert.equal(f.support.hasPendingChanges(), false); assert.deepEqual(additions[day][0].startTime, '11:00');
  assert.equal(f.state.shifts[day][1].startTime, '10:00');
  const installed = f.state.shifts;
  assert.equal(f.support.applyConfirmed().outcome, 'already-applied'); assert.equal(f.state.shifts, installed);
  assert.equal(await f.support.save(), confirmed); assert.equal(await f.support.replay(), confirmed); assert.equal(f.bodies.length, 1);
});

test('insert: lost response preserves the complete draft and exact serialized replay, never allocates a replacement operation', async () => {
  let calls = 0; const f = await fixture(() => { if (++calls === 1) throw new Error('simulated response loss'); return receipt(); });
  const original = structuredClone(f.state), additions = draft(), before = structuredClone(additions);
  f.prepare(additions); const uncertain = await f.support.save();
  assert.equal(uncertain.outcome, 'uncertain'); assert.equal(f.support.getProposal().status, 'uncertain');
  assert.deepEqual(f.support.getProposal().draft, before); assert.deepEqual(f.state, original); assert.deepEqual(additions, before);
  assert.equal(f.prepare().code, 'insert-proposal-pending'); assert.equal((await f.support.save()).code, 'insert-replay-required');
  assert.equal(f.support.applyConfirmed().code, 'insert-confirmation-required');
  additions[day][0].endTime = '13:00';
  const confirmed = await f.support.replay(); assert.equal(confirmed.outcome, 'confirmed');
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.ids(), 1); assert.deepEqual(f.state, original);
  f.support.applyConfirmed(); assert.equal(f.state.shifts[day][1].endTime, '12:00');
  assert.equal(additions[day][0].endTime, '13:00', 'The future controller must reconcile newer visible edits, never erase them silently');
});

test('insert: certain stale revision preserves draft and remote data, blocks automatic second save', async () => {
  const remote = { revision: 1, shifts: { '2027-01-12': [{ id: 'other-user-new', typeId: 'M', kind: 'all-day' }] } };
  const remoteBefore = structuredClone(remote);
  const f = await fixture((_url, init) => {
    const body = JSON.parse(init.body);
    if (body.p_expected_revision !== remote.revision) return json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409);
    remote.shifts = body.p_shifts; remote.revision++;
    return json({ ok: true, revision: remote.revision });
  });
  const before = structuredClone(f.state); f.prepare();
  const result = await f.support.save(); assert.equal(result.conflict, true);
  assert.equal(f.support.getProposal().status, 'conflict'); assert.deepEqual(f.support.getProposal().draft, draft());
  assert.deepEqual(f.state, before); assert.deepEqual(remote, remoteBefore);
  assert.equal((await f.support.replay()).code, 'insert-review-required');
  assert.equal((await f.support.save()).code, 'insert-review-required'); assert.equal(f.prepare().code, 'insert-proposal-pending');
  assert.equal(f.bodies.length, 1); assert.equal(f.support.leave().mayHaveCommitted, false);
});

test('insert: double click and concurrent replay coalesce; application advances revision once', async () => {
  const gate = deferred(), f = await fixture(() => gate.promise); f.prepare();
  let revision = 0, changes = 0;
  Object.defineProperty(f.state, 'calendarRevision', { enumerable: true, get: () => revision, set: value => { revision = value; changes++; } });
  const task = f.support.save(); assert.equal(f.support.save(), task); assert.equal(f.support.replay(), task);
  assert.equal(f.support.getProposal().status, 'saving'); assert.equal(f.router.busy, true);
  assert.throws(() => f.router.transition('local'), { code: 'operation-pending' });
  gate.resolve(receipt()); await task; assert.equal(changes, 0); assert.equal(f.router.busy, false);
  f.support.applyConfirmed(); f.support.applyConfirmed(); assert.equal(changes, 1); assert.equal(f.bodies.length, 1);
});

for (const [label, additions, code] of [
  ['overlapping same day', { [day]: [timed('new', '09:00', '11:00')] }, 'shift-conflict'],
  ['within draft', { '2027-01-03': [timed('a', '08:00', '11:00'), timed('b', '10:00', '12:00')] }, 'shift-conflict'],
  ['night across days', { '2027-01-03': [timed('a', '22:00', '06:00')], '2027-01-04': [timed('b', '05:59', '08:00')] }, 'shift-conflict'],
  ['all-day versus timed', { [day]: [{ id: 'new', kind: 'all-day', typeId: 'M' }] }, 'shift-conflict'],
  ['all-day after previous night', { '2027-01-03': [timed('a', '22:00', '06:00')], '2027-01-04': [{ id: 'b', kind: 'all-day', typeId: 'M' }] }, 'shift-conflict'],
  ['existing ID', { '2027-01-03': [timed('existing', '10:00', '12:00')] }, 'shift-id-conflict'],
  ['duplicate ID across days', { '2027-01-03': [timed('same', '10:00', '12:00')], '2027-01-04': [timed('same', '10:00', '12:00')] }, 'shift-id-conflict'],
  ['missing ID', { '2027-01-03': [{ kind: 'all-day', typeId: 'M' }] }, 'invalid-shift-id'],
  ['missing type', { '2027-01-03': [timed('a', '10:00', '12:00', 'missing')] }, 'type-unavailable'],
  ['archived type', { '2027-01-03': [timed('a', '10:00', '12:00', 'H')] }, 'type-unavailable'],
  ['zero duration', { '2027-01-03': [timed('a', '10:00', '10:00')] }, 'invalid-interval'],
  ['24 hours', { '2027-01-03': [{ ...timed('a', '10:00', '10:00'), endDate: '2027-01-04' }] }, 'invalid-interval'],
  ['over 24 hours', { '2027-01-03': [{ ...timed('a', '10:00', '11:00'), endDate: '2027-01-04' }] }, 'invalid-interval'],
  ['wrong rollover', { '2027-01-03': [{ ...timed('a', '22:00', '06:00'), endDate: '2027-01-03' }] }, 'invalid-interval'],
  ['malformed time', { '2027-01-03': [timed('a', '8:00', '10:00')] }, 'invalid-interval'],
  ['invalid civil date', { '2027-02-29': [timed('a', '08:00', '10:00')] }, 'invalid-interval'],
  ['cloud year zero', { '0000-01-03': [{ id: 'a', typeId: 'M', kind: 'all-day' }] }, 'invalid-snapshot'],
  ['unmapped field', { '2027-01-03': [{ ...timed('a', '08:00', '10:00'), note: 'must not be discarded' }] }, 'invalid-snapshot'],
  ['all-day with times', { '2027-01-03': [{ id: 'a', kind: 'all-day', typeId: 'M', startTime: '08:00' }] }, 'invalid-snapshot'],
  ['empty draft', {}, 'empty-insert-draft'],
  ['empty day', { '2027-01-03': [] }, 'empty-insert-draft'],
  ['legacy day string', { '2027-01-03': 'M' }, 'invalid-insert-draft']
]) {
  test('insert validation: ' + label + ' rejects without allocating operation or changing inputs', async () => {
    const f = await fixture(), before = structuredClone(f.state), source = structuredClone(additions);
    assert.equal(f.prepare(additions).code, code); assert.equal(f.ids(), 0); assert.equal(f.bodies.length, 0);
    assert.deepEqual(f.state, before); assert.deepEqual(additions, source); assert.equal(f.support.getProposal(), null);
  });
}

test('insert: explicit night rollover, leap date and touching intervals remain valid without rewriting values', async () => {
  const f = await fixture(); const additions = {
    '2028-02-29': [{ ...timed('night', '23:59', '00:01'), endDate: '2028-03-01' }],
    '2028-03-01': [timed('next', '00:01', '00:02')]
  };
  assert.equal(f.prepare(additions).ok, true); await f.support.save();
  const body = JSON.parse(f.bodies[0]); assert.deepEqual(body.p_shifts['2028-02-29'], additions['2028-02-29']);
  assert.equal(body.p_shifts['2028-03-01'][0].startTime, '00:01');
});

test('insert: unchanged historical overlaps remain, but additions overlapping them are refused', async () => {
  for (const conflict of [false, true]) {
    const f = await fixture();
    f.state.shifts['2027-01-10'] = [timed('h1', '08:00', '12:00'), timed('h2', '10:00', '13:00')];
    const before = structuredClone(f.state);
    const result = f.prepare({ '2027-01-10': [timed('new', conflict ? '12:59' : '13:00', '14:00')] });
    if (conflict) { assert.equal(result.code, 'shift-conflict'); assert.equal(f.ids(), 0); }
    else {
      assert.equal(result.ok, true); await f.support.save();
      assert.deepEqual(JSON.parse(f.bodies[0]).p_shifts['2027-01-10'].slice(0, 2), before.shifts['2027-01-10']);
    }
    assert.deepEqual(f.state, before);
  }
});

test('insert: sparse arrays, accessors and ambiguous baseline fail without executing field getters', async () => {
  const f = await fixture(); let read = false;
  const accessor = {}; Object.defineProperty(accessor, '2027-01-03', { enumerable: true, get() { read = true; return []; } });
  assert.equal(f.prepare(accessor).code, 'invalid-snapshot'); assert.equal(read, false);
  assert.equal(f.prepare({ '2027-01-03': new Array(1) }).code, 'invalid-snapshot');
  f.state.shifts['2027-01-03'] = [timed('existing', '08:00', '09:00')];
  assert.equal(f.prepare().code, 'invalid-snapshot'); assert.equal(f.ids(), 0);
});

test('insert: roles, backend, active identity and invalid revision fail closed', async () => {
  const viewer = await fixture(receipt, 'viewer'); assert.equal(viewer.prepare().code, 'cloud-insert-not-allowed');
  const editor = await fixture(receipt, 'editor'); assert.equal(editor.prepare().ok, true);
  for (const mode of ['local', 'foreign', 'missing', 'revision']) {
    const f = await fixture();
    if (mode === 'local') f.router.transition('local');
    if (mode === 'foreign') f.state.activeCalendarId = otherCalendar;
    if (mode === 'missing') { f.applicationContext.useCloud(); }
    if (mode === 'revision') f.state.calendarRevision = Number.MAX_SAFE_INTEGER;
    assert.equal(f.prepare().ok, false); assert.equal(f.ids(), 0);
  }
});

for (const change of ['calendar', 'account', 'logout', 'backend', 'leave']) {
  test('insert: ' + change + ' prevents disclosure and late application, without claiming rollback', async () => {
    const gate = deferred(), f = await fixture(() => gate.promise), before = structuredClone(f.state);
    f.prepare(); const task = f.support.save();
    if (change === 'calendar') f.applicationContext.selectCalendar(f.applicationContext.getContext(), otherCalendar, 'owner');
    if (change === 'account') { await f.adapter.setSession({ accessToken: 'b', userId: otherUser }); f.applicationContext.useCloud(); }
    if (change === 'logout') await f.adapter.setSession(null);
    if (change === 'backend') f.applicationContext.useLocal();
    if (change === 'leave') assert.equal(f.support.leave().mayHaveCommitted, true);
    assert.equal(f.support.getProposal(), null); gate.resolve(receipt());
    assert.equal((await task).code, 'stale-request'); assert.deepEqual(f.state, before);
    assert.equal(f.support.applyConfirmed().ok, false); assert.equal(f.bodies.length, 1);
  });
}

test('insert: base changed before send refuses it; base changed after uncertain send still permits historical replay but no overwrite', async () => {
  const unsent = await fixture(); unsent.prepare(); unsent.state.calendarRevision = 1;
  assert.equal((await unsent.support.save()).code, 'insert-base-changed'); assert.equal(unsent.bodies.length, 0);
  let count = 0; const f = await fixture(() => { if (++count === 1) throw new Error('controlled loss'); return receipt(); });
  f.prepare(); await f.support.save();
  f.state.shifts['2027-01-12'] = [{ id: 'newer-read', typeId: 'M', kind: 'all-day' }];
  f.state.calendarRevision = 2;
  const changed = structuredClone(f.state), receiptResult = await f.support.replay();
  assert.equal(receiptResult.outcome, 'confirmed'); assert.equal(receiptResult.revision, 1, 'Historical receipt, not a current snapshot');
  assert.equal(f.support.getProposal().canApply, false); assert.equal(f.support.applyConfirmed().code, 'insert-base-changed');
  assert.deepEqual(f.state, changed); assert.deepEqual(f.support.getProposal().draft, draft()); assert.equal(f.bodies[0], f.bodies[1]);
});

test('insert: in-flight confirmation cannot replace a newer read and its existing remote turns', async () => {
  const gate = deferred(), f = await fixture(() => gate.promise); f.prepare();
  const task = f.support.save();
  f.state.shifts['2027-01-13'] = [{ id: 'concurrent-remote-turn', typeId: 'M', kind: 'all-day' }];
  f.state.calendarRevision = 2;
  const newer = structuredClone(f.state); gate.resolve(receipt());
  assert.equal((await task).outcome, 'confirmed');
  assert.equal(f.support.getProposal().status, 'confirmed'); assert.equal(f.support.getProposal().canApply, false);
  assert.equal(f.support.applyConfirmed().code, 'insert-base-changed'); assert.deepEqual(f.state, newer);
  assert.equal(f.support.hasPendingChanges(), true); assert.equal(f.bodies.length, 1);
});

test('insert: confirmed proposal cannot be applied after logout or a newer writer operation', async () => {
  for (const change of ['logout', 'writer']) {
    const f = await fixture(); const original = structuredClone(f.state); f.prepare(); await f.support.save();
    if (change === 'logout') await f.adapter.setSession(null);
    else {
      const handle = f.router.cloudSave.prepareSaveAttempt(calendar, { shiftTypes: f.state.shiftTypes, shifts: f.state.shifts }, 0).attempt;
      await f.router.cloudSave.saveCalendarState(handle);
    }
    assert.equal(f.support.applyConfirmed().code, 'stale-request'); assert.deepEqual(f.state, original);
  }
});

test('insert: server rejection, malformed receipt and fresh instance cannot erase the original uncertain attempt', async () => {
  const rejected = await fixture(() => json({ code: '22023', message: 'snapshot-write-failed' }, 400));
  const before = structuredClone(rejected.state); rejected.prepare();
  assert.equal((await rejected.support.save()).outcome, 'rejected'); assert.equal(rejected.support.getProposal().status, 'rejected');
  assert.deepEqual(rejected.state, before); assert.equal((await rejected.support.replay()).code, 'insert-review-required');
  const f = await fixture(() => json({ ok: true, revision: 3 })); f.prepare();
  assert.equal((await f.support.replay()).code, 'attempt-not-sent');
  assert.equal((await f.support.save()).outcome, 'uncertain'); assert.equal(f.support.applyConfirmed().ok, false);
  assert.equal(f.support.leave().mayHaveCommitted, true);
  const other = createCloudInsertProposal({ state: f.state, boundary: f.boundary });
  assert.equal(other.prepare({ draft: draft() }).code, 'save-outcome-pending'); assert.equal(f.ids(), 1);
});

test('insert custodian remains isolated from legacy writes; UI activation is narrow and explicit', async () => {
  const f = await fixture();
  assert.equal((await f.router.persistence.saveCalendarState(calendar, f.state, 0)).error.code, 'read-only');
  for (const path of ['src/app.js', 'src/services/application-cloud.js', 'src/services/cloud-session-provider.js']) {
    const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /cloud-insert-proposal|createCloudInsertProposal/, path);
  }
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /to === 'manualPanel' && !canMutateCalendar\(\) && !canInsertActiveCloudShift\(\)/);
  // v94 separates type-management access from the generic edit-panel entry.
  // Exercise the real entry guards instead of requiring their former spelling.
  const entryStart = app.indexOf('async function move(control, to, requiredFrom, origin) {');
  const entryEnd = app.indexOf('const from = activePanelId();', entryStart);
  assert.ok(entryStart >= 0 && entryEnd > entryStart, 'Panel-entry guards must exist');
  const guards = app.slice(app.indexOf('{', entryStart) + 1, entryEnd);
  const canEnter = new Function('to', 'state', 'canMutateCalendar', 'canInsertActiveCloudShift', `${guards}\nreturn true;`);
  for (const local of [false, true]) for (const role of ['owner', 'editor', 'viewer', null]) for (const active of [false, true]) {
    const state = { activeCalendarId: active ? calendar : null, calendarRevision: active ? 0 : null };
    const context = { backend: 'supabase', userId: user, calendarId: active ? calendar : null, role };
    state.canManageTypes = canManageCloudTypes(state, context);
    const insertAllowed = canInsertCloudShift(state, context);
    assert.equal(canEnter('manualPanel', state, () => local, () => insertAllowed) === true, local || insertAllowed);
    assert.equal(canEnter('editPanel', state, () => local, () => insertAllowed) === true, local,
      'Generic Modifica entry stays guarded; opening an existing cloud shift uses its distinct path');
    assert.equal(canEnter('configPanel', state, () => local, () => insertAllowed) === true,
      local || (active && ['owner', 'editor'].includes(role)), 'Cloud Tipologie requires an active owner/editor capability');
  }
  assert.match(app, /cloudBoundary: applicationPersistence, enableCloudInsert: true/);
  const manual = readFileSync(new URL('../src/components/manual.js', import.meta.url), 'utf8');
  assert.match(manual, /createCloudInsertProposal/);
  assert.match(manual, /if \(cloudMode\(\) \|\| cloudContext/);
  assert.match(manual, /cloud-insert-ui-disabled/);
});

test('insert rebase: cancel preserves everything; explicit confirmation adopts only remote base and allocates one fresh operation', async () => {
  let count = 0;
  const f = await fixture((_url, init) => ++count === 1 ? json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409)
    : json({ ok: true, revision: JSON.parse(init.body).p_expected_revision + 1 }));
  f.prepare(); await f.support.save(); const before = structuredClone(f.state), first = f.support.getProposal().operationId;
  const latest = { calendar: { id: calendar, revision: 2 }, revision: 2, shiftTypes: structuredClone(f.state.shiftTypes),
    shifts: { ...structuredClone(f.state.shifts), '2027-01-11': [{ id: 'remote-new', typeId: 'M', kind: 'all-day' }] } };
  const canceled = f.support.reviewConflict(latest, draft()); assert.equal(canceled.canConfirm, true); assert.equal(f.ids(), 1);
  f.support.cancelConflict(canceled.review); assert.equal(f.support.confirmConflict(canceled.review).code, 'invalid-conflict-review');
  assert.deepEqual(f.state, before); assert.equal(f.support.getProposal().operationId, first);
  const review = f.support.reviewConflict(latest, draft()); review.latest.shifts = {}; review.draft[day][0].startTime = '11:00';
  const rebased = f.support.confirmConflict(review.review);
  assert.equal(rebased.outcome, 'rebased'); assert.notEqual(rebased.operationId, first); assert.equal(f.ids(), 2);
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 2); assert.deepEqual(f.state.shifts, latest.shifts);
  assert.equal(f.support.getProposal().status, 'prepared'); assert.equal(f.support.getProposal().expectedRevision, 2);
  assert.equal(f.support.getProposal().draft[day][0].startTime, '10:00');
  const sent = await f.support.save(); assert.equal(sent.revision, 3); assert.equal(f.bodies.length, 2);
  const body = JSON.parse(f.bodies[1]); assert.equal(body.p_operation_id, rebased.operationId); assert.equal(body.p_expected_revision, 2);
  assert.deepEqual(body.p_shifts['2027-01-11'], latest.shifts['2027-01-11']);
  assert.equal(f.support.applyConfirmed().ok, true); assert.equal(f.state.shifts[day][1].id, 'new-day');
});

for (const issue of ['shift-conflict', 'shift-id-conflict', 'type-unavailable']) {
  test('insert rebase: ' + issue + ' blocks preparation without modifying remote turns or draft', async () => {
    const f = await fixture(() => json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409));
    f.prepare(); await f.support.save(); const before = structuredClone(f.state), additions = draft();
    const latest = { calendar: { id: calendar, revision: 2 }, revision: 2, shifts: structuredClone(f.state.shifts), shiftTypes: structuredClone(f.state.shiftTypes) };
    if (issue === 'shift-conflict') latest.shifts['2027-01-04'] = [timed('remote-collision', '05:00', '07:00')];
    if (issue === 'shift-id-conflict') latest.shifts['2027-01-06'] = [timed('new-day', '08:00', '10:00')];
    if (issue === 'type-unavailable') latest.shiftTypes[0].archived = true;
    const remoteBefore = structuredClone(latest), review = f.support.reviewConflict(latest, additions);
    assert.equal(review.canConfirm, false); assert.equal(review.issue, issue);
    assert.equal(f.support.confirmConflict(review.review).code, issue);
    assert.deepEqual(f.state, before); assert.deepEqual(latest, remoteBefore); assert.deepEqual(additions, draft());
    assert.equal(f.ids(), 1); assert.equal(f.bodies.length, 1); assert.equal(f.support.getProposal().status, 'conflict');
  });
}

test('insert rebase: uncertainty, changed baseline and invalidated context cannot be promoted into a fresh operation', async () => {
  const uncertain = await fixture(() => { throw new Error('simulated loss'); }); uncertain.prepare(); await uncertain.support.save();
  assert.equal(uncertain.support.reviewConflict({}, draft()).code, 'insert-conflict-required'); assert.equal(uncertain.ids(), 1);
  const f = await fixture(() => json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409)); f.prepare(); await f.support.save();
  const latest = { calendar: { id: calendar, revision: 2 }, revision: 2, shifts: structuredClone(f.state.shifts), shiftTypes: f.state.shiftTypes };
  const review = f.support.reviewConflict(latest, draft()); f.state.calendarRevision = 1;
  assert.equal(f.support.confirmConflict(review.review).code, 'stale-request'); assert.equal(f.ids(), 1);
  f.state.calendarRevision = 0; const next = f.support.reviewConflict(latest, draft());
  await f.adapter.setSession(null); assert.equal(f.support.confirmConflict(next.review).code, 'stale-request'); assert.equal(f.ids(), 1);
});
