import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudEditProposal } from '../src/services/cloud-edit-proposal.js';
import { createCloudSaveAdapter } from '../src/services/cloud-save-adapter.js';
import { createApplicationContext } from '../src/services/application-context.js';
import { createPersistenceRouter } from '../src/services/persistence-router.js';

const user = '11111111-1111-4111-8111-111111111111';
const otherUser = '22222222-2222-4222-8222-222222222222';
const calendar = '33333333-3333-4333-8333-333333333333';
const otherCalendar = '44444444-4444-4444-8444-444444444444';
const day = '2027-01-02';
const json = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const receipt = () => json({ ok: true, revision: 1 });
const entry = () => ({ id: 'one', typeId: 'M', kind: 'timed', startTime: '09:00', endTime: '12:00' });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

async function fixture(rpc = receipt, role = 'owner') {
  const bodies = []; let ids = 0;
  const adapter = createCloudSaveAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '50000000-0000-4000-8000-' + String(++ids).padStart(12, '0'),
    fetch: async (url, init) => {
      if (url.endsWith('/user')) return json({ id: init.headers.Authorization === 'Bearer b' ? otherUser : user, role: 'authenticated' });
      bodies.push(init.body); return rpc(url, init);
    } });
  await adapter.setSession({ accessToken: 'a', userId: user });
  const applicationContext = createApplicationContext({ cloudProvider: adapter });
  const router = createPersistenceRouter({ applicationContext, local: {}, cloud: {}, cloudSaveAdapter: adapter });
  router.transition('supabase'); applicationContext.selectCalendar(applicationContext.getContext(), calendar, role);
  const state = { activeCalendarId: calendar, calendarRevision: 0,
    shifts: { [day]: [{ ...entry(), startTime: '08:00' }] },
    shiftTypes: [{ id: 'M', code: 'M', description: 'Mattina', color: '#123456' }] };
  const boundary = { applicationContext, cloudSave: router.cloudSave };
  const support = createCloudEditProposal({ state, boundary });
  const prepare = (proposed = entry()) => support.prepare({ date: day, shiftId: 'one', entry: proposed });
  return { state, support, prepare, bodies, adapter, applicationContext, router, boundary, ids: () => ids };
}

test('preparation detaches proposal without publishing or sending and only confirmation installs once', async () => {
  const f = await fixture(); const original = structuredClone(f.state); const candidate = entry();
  const originalTypes = f.state.shiftTypes;
  assert.equal(f.prepare(candidate).outcome, 'prepared'); candidate.startTime = '10:00';
  assert.equal(f.support.hasPendingChanges(), true); assert.deepEqual(f.state, original); assert.equal(f.bodies.length, 0);
  const view = f.support.getProposal(); view.proposed.startTime = '11:00';
  assert.equal(f.support.getProposal().proposed.startTime, '09:00');
  const result = await f.support.save();
  assert.equal(result.outcome, 'confirmed'); assert.equal(f.state.calendarRevision, 1);
  assert.equal(f.state.shiftTypes, originalTypes);
  assert.equal(f.state.shifts[day][0].startTime, '09:00'); assert.equal(f.support.hasPendingChanges(), false);
  const installed = f.state.shifts;
  assert.equal(await f.support.save(), result); assert.equal(await f.support.replay(), result);
  assert.equal(f.state.shifts, installed); assert.equal(f.bodies.length, 1);
});

test('uncertainty keeps proposal, old published state and original handle until explicit replay', async () => {
  let count = 0; const f = await fixture(() => { if (++count === 1) throw new Error('lost'); return receipt(); });
  const before = structuredClone(f.state); f.prepare();
  const first = await f.support.save();
  assert.equal(first.outcome, 'uncertain'); assert.equal(f.support.getProposal().status, 'uncertain');
  assert.deepEqual(f.state, before); assert.equal(f.support.getProposal().proposed.startTime, '09:00');
  assert.equal(f.prepare().code, 'edit-proposal-pending');
  assert.equal((await f.support.save()).code, 'edit-replay-required'); assert.equal(f.bodies.length, 1);
  const result = await f.support.replay();
  assert.equal(result.outcome, 'confirmed'); assert.equal(f.bodies[0], f.bodies[1]);
  assert.equal(f.ids(), 1); assert.equal(f.state.calendarRevision, 1);
});

test('conflict preserves original and proposed values for later explicit realignment, never auto retries', async () => {
  const f = await fixture(() => json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409));
  const before = structuredClone(f.state); f.prepare();
  const result = await f.support.save();
  assert.equal(result.conflict, true); assert.deepEqual(f.state, before);
  const proposal = f.support.getProposal();
  assert.equal(proposal.status, 'conflict'); assert.equal(proposal.original.startTime, '08:00');
  assert.equal(proposal.proposed.startTime, '09:00');
  assert.equal((await f.support.replay()).code, 'edit-review-required');
  assert.equal(f.bodies.length, 1); assert.equal(f.support.hasPendingChanges(), true);
});

test('double click and concurrent replay share one request and one application revision change', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise); f.prepare();
  let changes = 0, revision = 0;
  Object.defineProperty(f.state, 'calendarRevision', { configurable: true, enumerable: true,
    get: () => revision, set: value => { revision = value; changes++; } });
  const first = f.support.save(); assert.equal(f.support.save(), first); assert.equal(f.support.replay(), first);
  gate.resolve(receipt()); await first;
  await f.support.save(); assert.equal(changes, 1); assert.equal(f.bodies.length, 1);
});

test('roles and backend guards reject viewer, foreign calendar and local context without a request', async () => {
  for (const role of ['owner', 'editor', 'viewer']) {
    const f = await fixture(receipt, role);
    assert.equal(f.applicationContext.getContext().canWrite, false);
    const prepared = f.prepare();
    assert.equal(prepared.ok, role !== 'viewer'); assert.equal(f.bodies.length, 0);
  }
  const f = await fixture(); f.state.activeCalendarId = otherCalendar;
  assert.equal(f.prepare().code, 'cloud-edit-not-allowed');
  f.state.activeCalendarId = calendar; f.router.transition('local');
  assert.equal(f.prepare().code, 'cloud-edit-not-allowed'); assert.equal(f.bodies.length, 0);
});

test('existing identity, kind, archived type and interval contracts are not widened', async () => {
  const invalid = [{ ...entry(), id: 'new-id' }, { ...entry(), kind: 'all-day' },
    { ...entry(), typeId: 'missing' }, { ...entry(), startTime: '12:00' }];
  for (const value of invalid) { const f = await fixture(); assert.equal(f.prepare(value).ok, false); assert.equal(f.bodies.length, 0); }
  const f = await fixture(); f.state.shiftTypes[0].archived = true;
  assert.equal(f.prepare().ok, true); assert.equal(f.bodies.length, 0);
  const duplicate = await fixture(); duplicate.state.shifts['2027-01-03'] = [{ ...entry() }];
  assert.equal(duplicate.prepare().code, 'invalid-edit-target');
  const overlap = await fixture(); overlap.state.shifts[day].push({ ...entry(), id: 'two', startTime: '11:00', endTime: '13:00' });
  assert.equal(overlap.prepare().code, 'shift-conflict');
});

test('calendar change and explicit exit during pending reply cannot publish and never claim rollback', async () => {
  for (const exit of ['calendar', 'leave']) {
    const gate = deferred(); const f = await fixture(() => gate.promise); const before = structuredClone(f.state);
    f.prepare(); const task = f.support.save();
    if (exit === 'calendar') {
      f.applicationContext.selectCalendar(f.applicationContext.getContext(), otherCalendar, 'owner');
      assert.equal(f.support.getProposal(), null);
    } else assert.equal(f.support.leave().mayHaveCommitted, true);
    gate.resolve(receipt()); assert.equal((await task).code, 'stale-request');
    assert.deepEqual(f.state, before); assert.equal(f.bodies.length, 1);
  }
});

test('account change prevents proposal disclosure and late application update', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise); const before = structuredClone(f.state);
  f.prepare(); const task = f.support.save();
  await f.adapter.setSession({ accessToken: 'b', userId: otherUser });
  f.applicationContext.useCloud(); f.applicationContext.selectCalendar(f.applicationContext.getContext(), calendar, 'owner');
  gate.resolve(receipt()); assert.equal((await task).code, 'stale-request');
  assert.equal(f.support.getProposal(), null); assert.deepEqual(f.state, before);
  assert.equal((await f.support.replay()).code, 'stale-request'); assert.equal(f.bodies.length, 1);
});

test('changed published base is not overwritten even with a valid server receipt', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise); f.prepare(); const task = f.support.save();
  f.state.shifts[day][0].startTime = '07:00'; gate.resolve(receipt());
  assert.equal((await task).code, 'stale-request'); assert.equal(f.state.calendarRevision, 0);
  assert.equal(f.state.shifts[day][0].startTime, '07:00'); assert.equal(f.support.getProposal().proposed.startTime, '09:00');
  assert.equal(f.support.getProposal().status, 'uncertain'); assert.equal(f.bodies.length, 1);
});

test('base change before first send and malformed proposal never start a request', async () => {
  const f = await fixture(); f.prepare(); f.state.calendarRevision = 2;
  assert.equal((await f.support.save()).code, 'edit-base-changed'); assert.equal(f.bodies.length, 0);
  const empty = await fixture();
  assert.equal(empty.prepare(null).code, 'invalid-snapshot');
  assert.equal((await empty.support.save()).code, 'edit-proposal-required');
  assert.equal(empty.bodies.length, 0);
});

test('leaving an uncertain attempt discards memory only; adapter does not permit a replacement operation', async () => {
  const f = await fixture(() => { throw new Error('lost'); }); f.prepare(); await f.support.save();
  assert.deepEqual(f.support.leave(), { ok: true, outcome: 'left', mayHaveCommitted: true });
  assert.equal(f.support.getProposal(), null); assert.equal(f.support.hasPendingChanges(), false);
  assert.equal(f.prepare().code, 'save-outcome-pending'); assert.equal(f.ids(), 1); assert.equal(f.bodies.length, 1);
});

test('custodian stays DOM-free while controller composition preserves guarded legacy mutations', async () => {
  const source = readFileSync(new URL('../src/services/cloud-edit-proposal.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bdocument\b|\bwindow\b|\.focus\(/);
  assert.match(readFileSync(new URL('../src/components/edit-config.js', import.meta.url), 'utf8'), /createCloudEditProposal/);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /cloud-edit-proposal/);
  const f = await fixture(); f.prepare();
  assert.equal((await f.router.persistence.saveCalendarState()).error.code, 'read-only');
  assert.equal(f.bodies.length, 0);
});

const conflictReply = () => json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409);
const remoteSnapshot = (f, revision = 2) => ({ calendar: { id: calendar, name: 'Cloud', revision }, revision,
  shifts: structuredClone(f.state.shifts), shiftTypes: structuredClone(f.state.shiftTypes) });

test('v74: conflict read is detached; confirmation prepares a different ID on latest baseline without saving', async () => {
  const f = await fixture((_url, init) => {
    const request = JSON.parse(init.body);
    return request.p_expected_revision === 0 ? conflictReply() : json({ ok: true, revision: request.p_expected_revision + 1 });
  });
  f.prepare(); await f.support.save(); const old = f.support.getProposal();
  const remote = remoteSnapshot(f); remote.shifts[day][0].startTime = '07:00';
  remote.shifts['2027-01-03'] = [{ id: 'remote-only', typeId: 'M', kind: 'all-day' }];
  let reads = 0;
  f.boundary.persistence = { loadCalendarState: async () => { reads++; return remote; } };
  const before = structuredClone(f.state); const review = await f.support.readConflict();
  assert.equal(review.change, 'modified'); assert.equal(review.canConfirm, true); assert.deepEqual(f.state, before);
  review.current.startTime = '05:00'; review.currentType.description = 'Do not mutate private read';
  const confirmed = f.support.confirmConflict(review.review);
  assert.equal(confirmed.outcome, 'rebased'); assert.notEqual(confirmed.operationId, old.operationId);
  assert.equal(f.state.calendarRevision, 2); assert.equal(f.state.shifts[day][0].startTime, '07:00');
  assert.equal(f.state.shiftTypes[0].description, 'Mattina');
  assert.equal(f.support.getProposal().proposed.startTime, '09:00'); assert.equal(f.bodies.length, 1);
  assert.equal(f.support.confirmConflict(review.review).code, 'invalid-conflict-review');
  assert.equal((await f.support.replay()).code, 'attempt-not-sent');
  const result = await f.support.save(); assert.equal(result.revision, 3);
  assert.equal(f.state.shifts[day][0].startTime, '09:00'); assert.equal(f.state.shifts['2027-01-03'][0].id, 'remote-only');
  assert.equal(reads, 1); assert.equal(f.ids(), 2);
});

test('v74: deleted, moved, ambiguous and changed-kind targets cannot be recreated by realignment', async () => {
  for (const change of ['deleted', 'moved', 'ambiguous', 'kind-changed']) {
    const f = await fixture(conflictReply); f.prepare(); await f.support.save();
    const remote = remoteSnapshot(f);
    if (change === 'deleted') delete remote.shifts[day];
    if (change === 'moved') { remote.shifts['2027-01-03'] = remote.shifts[day]; delete remote.shifts[day]; }
    if (change === 'ambiguous') remote.shifts['2027-01-03'] = structuredClone(remote.shifts[day]);
    if (change === 'kind-changed') remote.shifts[day] = [{ id: 'one', typeId: 'M', kind: 'all-day' }];
    f.boundary.persistence = { loadCalendarState: async () => remote };
    const review = await f.support.readConflict(); assert.equal(review.change, change); assert.equal(review.canConfirm, false);
    assert.equal(f.support.confirmConflict(review.review).code, 'edit-review-not-applicable');
    assert.equal(f.support.getProposal().proposed.startTime, '09:00'); assert.equal(f.state.calendarRevision, 0);
    assert.equal(f.ids(), 1); assert.equal(f.bodies.length, 1);
  }
});

test('v74: unchanged target with another remote shift preserves that shift; cancellation keeps rejected attempt', async () => {
  const f = await fixture(conflictReply); f.prepare(); await f.support.save(); const before = structuredClone(f.state);
  const original = f.support.getProposal(); const remote = remoteSnapshot(f, 4);
  remote.shifts['2027-01-04'] = [{ id: 'other', typeId: 'M', kind: 'all-day' }];
  f.boundary.persistence = { loadCalendarState: async () => remote };
  const first = await f.support.readConflict(); assert.equal(first.change, 'unchanged');
  f.support.cancelConflict(first.review);
  assert.equal(f.support.confirmConflict(first.review).code, 'invalid-conflict-review'); assert.deepEqual(f.state, before);
  assert.deepEqual(f.support.getProposal(), original); assert.equal(f.ids(), 1);
  const next = await f.support.readConflict(); assert.equal(f.support.confirmConflict(next.review).outcome, 'rebased');
  assert.equal(f.state.shifts['2027-01-04'][0].id, 'other'); assert.equal(f.state.calendarRevision, 4);
  assert.equal(f.bodies.length, 1);
});

test('v74: uncertain result cannot read/rebase and never creates a replacement operation', async () => {
  const f = await fixture(() => { throw new Error('lost'); }); let reads = 0;
  f.boundary.persistence = { loadCalendarState: async () => { reads++; return null; } };
  f.prepare(); await f.support.save();
  assert.equal((await f.support.readConflict()).code, 'edit-conflict-required');
  assert.equal(f.support.confirmConflict({}).code, 'invalid-conflict-review');
  assert.equal(reads, 0); assert.equal(f.ids(), 1); assert.equal(f.bodies.length, 1);
});

test('v74: duplicate reads share one request; late account/calendar read cannot publish or issue a new ID', async () => {
  for (const change of ['calendar', 'account']) {
    const f = await fixture(conflictReply); f.prepare(); await f.support.save();
    const gate = deferred(), remote = remoteSnapshot(f); let reads = 0;
    f.boundary.persistence = { loadCalendarState: () => { reads++; return gate.promise; } };
    const pending = f.support.readConflict(); assert.equal(f.support.readConflict(), pending);
    if (change === 'calendar') f.applicationContext.selectCalendar(f.applicationContext.getContext(), otherCalendar, 'owner');
    else await f.adapter.setSession({ accessToken: 'b', userId: otherUser });
    gate.resolve(remote); assert.equal((await pending).code, 'stale-request');
    assert.equal(f.state.calendarRevision, 0); assert.equal(f.ids(), 1); assert.equal(reads, 1);
  }
});

test('v74: revoked access, non-advanced read and changed base cannot silently realign', async () => {
  for (const kind of ['revoked', 'old-revision', 'base-changed']) {
    const f = await fixture(conflictReply); f.prepare(); await f.support.save();
    const remote = remoteSnapshot(f, kind === 'old-revision' ? 0 : 2);
    f.boundary.persistence = { loadCalendarState: async () => kind === 'revoked' ? null : remote };
    const review = await f.support.readConflict();
    if (kind === 'base-changed') {
      f.state.shifts[day][0].startTime = '06:00';
      assert.equal(f.support.confirmConflict(review.review).code, 'stale-request');
    } else assert.equal(review.ok, false);
    assert.equal(f.state.calendarRevision, 0); assert.equal(f.ids(), 1); assert.equal(f.bodies.length, 1);
  }
});

test('v76: revising an unsent proposal is atomic, keeps baseline and never sends automatically', async () => {
  const f = await fixture(); f.prepare(); const old = f.support.getProposal(), before = structuredClone(f.state);
  assert.equal(f.support.revisePrepared({ ...entry(), startTime: '12:00' }).ok, false);
  assert.deepEqual(f.support.getProposal(), old); assert.equal(f.ids(), 1);
  const result = f.support.revisePrepared({ ...entry(), startTime: '10:00' });
  assert.equal(result.outcome, 'prepared-revised'); assert.notEqual(result.operationId, old.operationId);
  assert.equal(f.support.getProposal().expectedRevision, 0); assert.equal(f.support.getProposal().proposed.startTime, '10:00');
  assert.deepEqual(f.state, before); assert.equal(f.bodies.length, 0); assert.equal(f.ids(), 2);
  assert.equal((await f.support.replay()).code, 'attempt-not-sent');
  await f.support.save();
  assert.equal(JSON.parse(f.bodies[0]).p_operation_id, result.operationId);
  assert.equal(JSON.parse(f.bodies[0]).p_shifts[day][0].startTime, '10:00');
});

test('v76: an uncertain or rejected attempt cannot be replaced as an unsent draft', async () => {
  for (const phase of ['uncertain', 'conflict']) {
    let count = 0;
    const f = await fixture(() => phase === 'conflict' ? conflictReply() : ++count === 1
      ? Promise.reject(new Error('lost')) : receipt());
    f.prepare(); await f.support.save(); const old = f.support.getProposal();
    assert.equal(f.support.revisePrepared({ ...entry(), startTime: '10:00' }).code, 'edit-unsent-proposal-required');
    assert.deepEqual(f.support.getProposal(), old); assert.equal(f.ids(), 1); assert.equal(f.bodies.length, 1);
    if (phase === 'uncertain') {
      await f.support.replay(); assert.equal(f.bodies[0], f.bodies[1]);
      assert.equal(f.state.shifts[day][0].startTime, '09:00'); assert.equal(f.ids(), 1);
    }
  }
});
