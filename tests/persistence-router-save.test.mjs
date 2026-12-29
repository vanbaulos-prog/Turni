import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSaveAdapter } from '../src/services/cloud-save-adapter.js';
import { createApplicationContext } from '../src/services/application-context.js';
import { createPersistenceRouter } from '../src/services/persistence-router.js';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';

const user = '00000000-0000-4000-8000-000000000001';
const otherUser = '00000000-0000-4000-8000-000000000002';
const calendar = '10000000-0000-4000-8000-000000000001';
const otherCalendar = '10000000-0000-4000-8000-000000000002';
const draft = () => ({ shiftTypes: [{ id: 'M', code: 'M', description: 'Mattina', color: '#123456' }],
  shifts: { '2027-01-02': [{ id: 'a', typeId: 'M', kind: 'all-day' }] }, calendarRevision: 0 });
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const receipt = () => response({ ok: true, revision: 1 });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

async function fixture(rpc = receipt, role = 'owner') {
  const calls = []; let ids = 0;
  const adapter = createCloudSaveAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '30000000-0000-4000-8000-' + String(++ids).padStart(12, '0'),
    fetch: async (url, options) => {
      if (url.endsWith('/auth/v1/user')) return response({ id: options.headers.Authorization === 'Bearer b' ? otherUser : user, role: 'authenticated' });
      calls.push(options.body); return rpc(url, options);
    } });
  await adapter.setSession({ accessToken: 'a', userId: user });
  const context = createApplicationContext({ cloudProvider: adapter });
  const localCalls = [];
  const local = { saveCalendarState: async (...args) => { localCalls.push(args); return { ok: true, revision: 7 }; } };
  const router = createPersistenceRouter({ applicationContext: context, local, cloud: {}, cloudSaveAdapter: adapter });
  router.transition('supabase'); context.selectCalendar(context.getContext(), calendar, role);
  const prepare = (state = draft()) => router.cloudSave.prepareSaveAttempt(calendar, state, 0);
  return { router, adapter, context, calls, localCalls, prepare, ids: () => ids };
}

test('explicit route prepares without sending; only current confirmed receipt allows revision publication', async () => {
  const f = await fixture(); const state = draft(); const before = structuredClone(state);
  const prepared = f.prepare(state);
  assert.equal(prepared.outcome, 'prepared'); assert.equal(f.calls.length, 0);
  assert.equal(f.router.cloudSave.isCurrent(prepared), false);
  const result = await f.router.cloudSave.saveCalendarState(prepared.attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.revision, 1);
  assert.equal(f.router.cloudSave.isCurrent(result), true);
  assert.deepEqual(state, before); // Router never advances caller-owned draft itself.
  if (f.router.cloudSave.isCurrent(result)) state.calendarRevision = result.revision;
  assert.equal(state.calendarRevision, 1);
  assert.equal(f.context.canWrite(f.context.getContext()), false);
  assert.deepEqual(f.localCalls, []);
});

test('uncertainty keeps draft and stable operation; only explicit identical replay resolves it', async () => {
  let count = 0;
  const f = await fixture(() => { if (++count === 1) throw new Error('offline'); return receipt(); });
  const state = draft(), before = structuredClone(state); const handle = f.prepare(state).attempt;
  const uncertain = await f.router.cloudSave.saveCalendarState(handle);
  assert.equal(uncertain.outcome, 'uncertain'); assert.equal(uncertain.replayRequired, true);
  assert.equal(uncertain.revision, undefined); assert.equal(f.router.cloudSave.isCurrent(uncertain), false);
  assert.equal(f.calls.length, 1); assert.equal(f.prepare(state).code, 'save-outcome-pending');
  assert.deepEqual(state, before);
  state.shiftTypes[0].description = 'Changed after first attempt';
  const result = await f.router.cloudSave.replaySaveAttempt(handle);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.operationId, handle.operationId);
  assert.equal(f.calls[0], f.calls[1]); assert.equal(f.ids(), 1);
  assert.equal(state.calendarRevision, 0); assert.equal(f.router.cloudSave.isCurrent(result), true);
});

test('conflict preserves draft/revision and does not retry or publish', async () => {
  const f = await fixture(() => response({ code: 'PT409', message: 'calendar-revision-conflict' }, 409));
  const state = draft(), before = structuredClone(state);
  const result = await f.router.cloudSave.saveCalendarState(f.prepare(state).attempt);
  assert.equal(result.code, 'revision-conflict'); assert.equal(result.conflict, true);
  assert.equal(result.outcome, 'rejected'); assert.equal(result.revision, undefined);
  assert.equal(f.router.cloudSave.isCurrent(result), false); assert.deepEqual(state, before);
  assert.equal(f.calls.length, 1); assert.equal(f.ids(), 1);
});

test('pending explicit write is deduplicated and blocks lifecycle backend transition', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise); const handle = f.prepare().attempt;
  const pending = f.router.cloudSave.saveCalendarState(handle);
  assert.equal(f.router.cloudSave.replaySaveAttempt(handle), pending);
  assert.equal(f.router.busy, true);
  assert.throws(() => f.router.transition('local'), { code: 'operation-pending' });
  gate.resolve(receipt()); await pending;
  assert.equal(f.router.busy, false); assert.equal(f.calls.length, 1);
});

test('calendar change during response suppresses confirmation and prevents old handle replay', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise); const handle = f.prepare().attempt;
  const pending = f.router.cloudSave.saveCalendarState(handle);
  f.context.selectCalendar(f.context.getContext(), otherCalendar, 'owner');
  gate.resolve(receipt()); const result = await pending;
  assert.equal(result.code, 'stale-request'); assert.equal(result.outcome, 'uncertain');
  assert.equal(result.revision, undefined); assert.equal(f.router.cloudSave.isCurrent(result), false);
  f.context.selectCalendar(f.context.getContext(), calendar, 'owner');
  assert.equal((await f.router.cloudSave.replaySaveAttempt(handle)).code, 'stale-request');
  assert.equal(f.calls.length, 1);
});

test('account change rejects late response and old capability, including after returning to original account', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise); const handle = f.prepare().attempt;
  const pending = f.router.cloudSave.saveCalendarState(handle);
  await f.adapter.setSession({ accessToken: 'b', userId: otherUser });
  f.context.useCloud(); f.context.selectCalendar(f.context.getContext(), calendar, 'owner');
  gate.resolve(receipt());
  const result = await pending;
  assert.equal(result.code, 'stale-request'); assert.equal(result.revision, undefined);
  assert.equal(f.router.cloudSave.isCurrent(result), false);
  await f.adapter.setSession({ accessToken: 'a', userId: user });
  f.context.useCloud(); f.context.selectCalendar(f.context.getContext(), calendar, 'owner');
  assert.equal((await f.router.cloudSave.saveCalendarState(handle)).code, 'stale-request');
  assert.equal(f.calls.length, 1);
});

test('existing lifecycle blocks logout while saving and expiry invalidates publication immediately', async () => {
  const gate = deferred(); const f = await fixture(() => gate.promise);
  const lifecycle = createAuthenticationLifecycle({ cloud: f.adapter,
    boundary: { applicationContext: f.context, transition: f.router.transition, get busy() { return f.router.busy; } },
    coordinator: { busy: false }, transition: { busy: false }, suspend() {}, clear() {} });
  const pending = f.router.cloudSave.saveCalendarState(f.prepare().attempt);
  assert.equal((await lifecycle.signOut()).code, 'operation-pending');
  assert.equal((await lifecycle.expire()).code, 'session-expired');
  const result = await pending;
  assert.equal(result.code, 'stale-request'); assert.equal(result.revision, undefined);
  assert.equal(f.router.cloudSave.isCurrent(result), false); assert.equal(f.context.getContext(), null);
  gate.resolve(receipt()); assert.equal(f.router.busy, false);
});

test('confirmed receipt ceases to be publishable after newer operation or context invalidation', async () => {
  const f = await fixture(); const first = await f.router.cloudSave.saveCalendarState(f.prepare().attempt);
  assert.equal(f.router.cloudSave.isCurrent({ ...first }), false); // Forged/copied receipt is not a capability.
  const second = f.router.cloudSave.prepareSaveAttempt(calendar, draft(), 1).attempt;
  await f.router.cloudSave.saveCalendarState(second);
  assert.equal(f.router.cloudSave.isCurrent(first), false);
  f.context.invalidate(); assert.equal(f.router.cloudSave.isCurrent(first), false);
});

test('read-only legacy path, local forwarding, role, selection and adapter identity guards remain separate', async () => {
  const f = await fixture();
  assert.equal((await f.router.persistence.saveCalendarState(calendar, draft(), 0)).error.code, 'read-only');
  assert.equal(f.router.cloudSave.prepareSaveAttempt(otherCalendar, draft(), 0).code, 'calendar-context-mismatch');
  assert.equal((await f.router.cloudSave.saveCalendarState({})).code, 'invalid-save-attempt');
  f.context.selectCalendar(f.context.getContext(), calendar, 'viewer');
  assert.equal(f.prepare().code, 'cloud-save-not-allowed');
  f.router.transition('supabase'); assert.equal(f.prepare().code, 'cloud-save-not-allowed');
  f.router.transition('local'); assert.equal(f.prepare().code, 'cloud-save-not-allowed');
  const state = draft(); assert.deepEqual(await f.router.persistence.saveCalendarState(calendar, state, 6), { ok: true, revision: 7 });
  assert.deepEqual(f.localCalls, [[calendar, state, 6]]); assert.equal(f.calls.length, 0);
  const foreignContext = { getContext: () => ({ backend: 'supabase', userId: otherUser, calendarId: calendar, role: 'owner' }) };
  const foreign = createPersistenceRouter({ applicationContext: foreignContext, cloudSaveAdapter: f.adapter });
  assert.equal(foreign.cloudSave.prepareSaveAttempt(calendar, draft(), 0).code, 'session-context-mismatch');
});

test('application boundary exposes opt-in capability but default construction cannot send cloud writes', async () => {
  const f = await fixture();
  const disabled = createApplicationPersistence({ cloudProvider: f.adapter, local: {} });
  assert.equal(disabled.cloudSave.prepareSaveAttempt(calendar, draft(), 0).code, 'cloud-save-unavailable');
  const enabled = createApplicationPersistence({ cloudProvider: f.adapter, cloudSaveAdapter: f.adapter, local: {} });
  enabled.transition('supabase');
  enabled.applicationContext.selectCalendar(enabled.applicationContext.getContext(), calendar, 'owner');
  const prepared = enabled.cloudSave.prepareSaveAttempt(calendar, draft(), 0);
  assert.equal(prepared.outcome, 'prepared');
  assert.equal((await enabled.persistence.saveCalendarState()).error.code, 'read-only');
  assert.equal((await enabled.cloudSave.saveCalendarState(prepared.attempt)).outcome, 'confirmed');
});

test('invalid input, foreign router capability and replay before send cannot issue an RPC', async () => {
  const f = await fixture();
  assert.equal(f.router.cloudSave.prepareSaveAttempt(calendar, draft(), -1).code, 'invalid-revision');
  assert.equal(f.router.cloudSave.prepareSaveAttempt(calendar, { shifts: {} }, 0).code, 'invalid-snapshot');
  const prepared = f.prepare();
  assert.equal((await f.router.cloudSave.replaySaveAttempt(prepared.attempt)).code, 'attempt-not-sent');
  const other = createPersistenceRouter({ applicationContext: f.context, cloudSaveAdapter: f.adapter });
  assert.equal((await other.cloudSave.saveCalendarState(prepared.attempt)).code, 'invalid-save-attempt');
  assert.equal((await f.router.cloudSave.saveCalendarState({ ...prepared.attempt })).code, 'invalid-save-attempt');
  assert.equal(f.calls.length, 0); assert.equal(f.router.busy, false);
});

test('explicit path never replaces local rollback/failure results or accepts a missing adapter contract', async () => {
  const f = await fixture(); f.router.transition('local');
  const rejected = { ok: false, conflict: true, error: Object.assign(new Error('conflict'), { code: 'revision-conflict' }) };
  const local = { saveCalendarState: async () => rejected };
  const router = createPersistenceRouter({ applicationContext: f.context, local });
  assert.equal(await router.persistence.saveCalendarState(calendar, draft(), 0), rejected);
  assert.equal(router.cloudSave.prepareSaveAttempt(calendar, draft(), 0).code, 'cloud-save-unavailable');
  assert.throws(() => createPersistenceRouter({ applicationContext: f.context, cloudSaveAdapter: {} }), /invalid-cloud-save-adapter/);
  assert.equal(f.calls.length, 0);
});
