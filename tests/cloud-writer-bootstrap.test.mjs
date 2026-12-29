import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApplicationCloud } from '../src/services/application-cloud.js';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const calendar = '33333333-3333-4333-8333-333333333333';
const otherCalendar = '44444444-4444-4444-8444-444444444444';
const json = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const receipt = () => json({ ok: true, revision: 1 });
const draft = () => ({ shiftTypes: [{ id: 'M', code: 'M', description: 'Mattina', color: '#123456' }],
  shifts: { '2027-01-02': [{ id: 'a', typeId: 'M', kind: 'all-day' }] }, calendarRevision: 0 });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

function fixture(rpc = receipt) {
  const calls = [], writes = [], localCalls = []; let ids = 0;
  const controls = { user: null, catalog: null };
  const cloud = createApplicationCloud();
  cloud.configure({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '50000000-0000-4000-8000-' + String(++ids).padStart(12, '0'),
    fetch: async (url, init) => {
      calls.push(url);
      if (url.includes('/token?')) {
        const body = JSON.parse(init.body);
        const id = body.email?.startsWith('b@') || body.refresh_token?.endsWith(B) ? B : A;
        return json({ access_token: 'access-' + id, refresh_token: 'refresh-' + id,
          expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id } });
      }
      if (url.endsWith('/user')) {
        const id = init.headers.Authorization.endsWith(B) ? B : A;
        if (controls.user) await controls.user(id);
        return json({ id, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      if (url.includes('/logout')) return json(null, 204);
      if (url.endsWith('/read_calendar_catalog')) return controls.catalog ? controls.catalog() : json([]);
      if (url.endsWith('/read_calendar_snapshot')) return json(null);
      if (url.endsWith('/save_calendar_snapshot')) {
        writes.push({ body: init.body, authorization: init.headers.Authorization });
        return rpc(url, init);
      }
      assert.fail('Unexpected controlled endpoint');
    } });
  const local = { saveCalendarState: async (...args) => { localCalls.push(args); return { ok: true, revision: 8 }; } };
  const boundary = createApplicationPersistence({ cloudProvider: cloud, cloudSaveAdapter: cloud, local });
  const select = (id = calendar, role = 'owner') => boundary.applicationContext.selectCalendar(boundary.applicationContext.getContext(), id, role);
  const login = async (account = 'a') => {
    const result = await cloud.signIn(account + '@example.invalid', 'synthetic-password');
    boundary.transition('supabase'); select(); return result;
  };
  const prepare = (state = draft()) => boundary.cloudSave.prepareSaveAttempt(calendar, state, 0);
  return { cloud, boundary, calls, writes, localCalls, controls, login, select, prepare, ids: () => ids };
}

test('bootstrap stays local without network; verified ordinary session supplies explicit writer only', async () => {
  const f = fixture();
  assert.equal(f.calls.length, 0); assert.equal(f.boundary.applicationContext.getContext().backend, 'local');
  assert.equal(f.prepare().code, 'cloud-save-not-allowed');
  assert.equal((await f.login()).ok, true);
  assert.equal(f.calls.filter(url => url.endsWith('/user')).length, 2, 'existing Auth plus adapter verification, no parallel writer verification');
  assert.deepEqual(await f.boundary.persistence.listCalendars(), []);
  const state = draft(), before = structuredClone(state), prepared = f.prepare(state);
  assert.equal(prepared.outcome, 'prepared'); assert.equal(f.writes.length, 0);
  assert.equal(f.boundary.applicationContext.getContext().canWrite, false);
  assert.equal((await f.boundary.persistence.saveCalendarState(calendar, state, 0)).error.code, 'read-only');
  const result = await f.boundary.cloudSave.saveCalendarState(prepared.attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(f.boundary.cloudSave.isCurrent(result), true);
  assert.equal(result.revision, 1); assert.deepEqual(state, before);
  if (f.boundary.cloudSave.isCurrent(result)) state.calendarRevision = result.revision;
  assert.equal(state.calendarRevision, 1);
  assert.equal(f.writes[0].authorization, 'Bearer access-' + A); assert.equal(f.localCalls.length, 0);
});

test('bootstrap uncertain result retains same operation/payload and draft until explicit replay', async () => {
  let count = 0; const f = fixture(() => { if (++count === 1) throw new Error('simulated loss'); return receipt(); });
  await f.login(); const state = draft(), before = structuredClone(state); const handle = f.prepare(state).attempt;
  const uncertain = await f.boundary.cloudSave.saveCalendarState(handle);
  assert.equal(uncertain.outcome, 'uncertain'); assert.equal(uncertain.revision, undefined);
  assert.equal(f.boundary.cloudSave.isCurrent(uncertain), false); assert.deepEqual(state, before);
  assert.equal(f.prepare().code, 'save-outcome-pending'); assert.equal(f.writes.length, 1);
  assert.deepEqual(await f.boundary.persistence.listCalendars(), []);
  assert.equal(await f.boundary.persistence.loadCalendarState(calendar), null);
  assert.equal(f.prepare().code, 'save-outcome-pending');
  state.shiftTypes[0].description = 'New unsaved edit';
  const confirmed = await f.boundary.cloudSave.replaySaveAttempt(handle);
  assert.equal(confirmed.outcome, 'confirmed'); assert.equal(confirmed.operationId, handle.operationId);
  assert.equal(f.boundary.cloudSave.isCurrent(confirmed), true); assert.equal(f.writes[0].body, f.writes[1].body);
  assert.equal(f.ids(), 1); assert.equal(state.calendarRevision, 0);
  assert.equal(state.shiftTypes[0].description, 'New unsaved edit');
});

test('conflict through bootstrap preserves draft and revision without retry', async () => {
  const f = fixture(() => json({ code: 'PT409', message: 'calendar-revision-conflict' }, 409));
  await f.login(); const state = draft(), before = structuredClone(state);
  const result = await f.boundary.cloudSave.saveCalendarState(f.prepare(state).attempt);
  assert.equal(result.conflict, true); assert.equal(result.code, 'revision-conflict');
  assert.equal(result.revision, undefined); assert.equal(f.boundary.cloudSave.isCurrent(result), false);
  assert.deepEqual(state, before); assert.equal(f.writes.length, 1); assert.equal(f.ids(), 1);
});

test('logout invalidates pending response and capability even after returning to same account', async () => {
  const gate = deferred(), entered = deferred(); const f = fixture(() => { entered.resolve(); return gate.promise; });
  await f.login(); const handle = f.prepare().attempt;
  const pending = f.boundary.cloudSave.saveCalendarState(handle); await entered.promise;
  await f.cloud.signOut(); const result = await pending;
  assert.equal(result.code, 'stale-request'); assert.equal(result.revision, undefined);
  assert.equal(f.cloud.getContext(), null); assert.equal(f.boundary.cloudSave.isCurrent(result), false);
  gate.resolve(receipt()); await f.login();
  assert.equal((await f.boundary.cloudSave.replaySaveAttempt(handle)).code, 'stale-request');
  assert.equal(f.writes.length, 1);
});

test('account switch cancels old write before late transport returns and cannot replay with new JWT', async () => {
  const gate = deferred(), entered = deferred(); const f = fixture(() => { entered.resolve(); return gate.promise; });
  await f.login(); const handle = f.prepare().attempt;
  const pending = f.boundary.cloudSave.saveCalendarState(handle); await entered.promise;
  const login = await f.cloud.signIn('b@example.invalid', 'synthetic-password');
  assert.equal(login.context.userId, B);
  const result = await pending; gate.resolve(receipt());
  assert.equal(result.code, 'stale-request'); assert.equal(result.revision, undefined);
  f.boundary.transition('supabase'); f.select();
  assert.equal((await f.boundary.cloudSave.saveCalendarState(handle)).code, 'stale-request');
  assert.equal(f.writes.length, 1); assert.equal(f.cloud.getContext().userId, B);
});

test('calendar change during delayed body suppresses confirmation and returning cannot revive it', async () => {
  const gate = deferred(), entered = deferred(); const f = fixture(() => ({ ok: true, status: 200,
    json: async () => { entered.resolve(); return gate.promise; } }));
  await f.login(); const state = draft(), handle = f.prepare(state).attempt;
  const pending = f.boundary.cloudSave.saveCalendarState(handle); await entered.promise;
  f.select(otherCalendar); gate.resolve({ ok: true, revision: 1 });
  const result = await pending;
  assert.equal(result.code, 'stale-request'); assert.equal(result.revision, undefined);
  assert.equal(state.calendarRevision, 0); f.select();
  assert.equal((await f.boundary.cloudSave.replaySaveAttempt(handle)).code, 'stale-request');
  assert.equal(f.writes.length, 1);
});

test('refresh, invalidate and backend switch invalidate prepared capabilities without sending', async () => {
  for (const change of ['refresh', 'invalidate', 'local']) {
    const f = fixture(); await f.login(); const handle = f.prepare().attempt;
    if (change === 'refresh') { assert.equal((await f.cloud.refresh()).ok, true); f.boundary.transition('supabase'); f.select(); }
    if (change === 'invalidate') f.cloud.invalidate();
    if (change === 'local') f.boundary.transition('local');
    assert.equal((await f.boundary.cloudSave.saveCalendarState(handle)).code, 'stale-request');
    assert.equal(f.writes.length, 0);
  }
});

test('other provider instance cannot adopt a prepared writer handle', async () => {
  const first = fixture(), second = fixture(); await first.login(); await second.login();
  const handle = first.prepare().attempt;
  assert.equal((await second.cloud.saveCalendarState(handle)).code, 'invalid-save-attempt');
  assert.equal((await second.boundary.cloudSave.saveCalendarState(handle)).code, 'invalid-save-attempt');
  assert.equal(first.writes.length + second.writes.length, 0);
});

test('late Auth verification cannot attach old account writer to newer bootstrap generation', async () => {
  const f = fixture(), gate = deferred(), entered = deferred();
  f.controls.user = async id => { if (id === A) { entered.resolve(); await gate.promise; } };
  const oldLogin = f.cloud.signIn('a@example.invalid', 'synthetic-password'); await entered.promise;
  assert.equal((await f.cloud.signIn('b@example.invalid', 'synthetic-password')).ok, true);
  gate.resolve(); assert.equal((await oldLogin).code, 'stale-request');
  f.boundary.transition('supabase'); f.select();
  const result = await f.boundary.cloudSave.saveCalendarState(f.prepare().attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.context.userId, B);
  assert.equal(f.writes[0].authorization, 'Bearer access-' + B);
});

test('existing lifecycle expiry invalidates writer while legacy permissions and local persistence stay unchanged', async () => {
  const gate = deferred(), entered = deferred(); const f = fixture(() => { entered.resolve(); return gate.promise; });
  await f.login();
  const lifecycle = createAuthenticationLifecycle({ cloud: f.cloud, boundary: f.boundary,
    coordinator: { busy: false }, transition: { busy: false }, suspend() {}, clear() {} });
  const pending = f.boundary.cloudSave.saveCalendarState(f.prepare().attempt); await entered.promise;
  assert.equal((await lifecycle.signOut()).code, 'operation-pending');
  assert.equal((await lifecycle.expire()).code, 'session-expired');
  const result = await pending; gate.resolve(receipt());
  assert.equal(result.code, 'stale-request'); assert.equal(f.cloud.getContext(), null);
  assert.equal(f.boundary.cloudSave.isCurrent(result), false); assert.equal(f.boundary.busy, false);
  f.boundary.transition('local'); const state = draft();
  assert.deepEqual(await f.boundary.persistence.saveCalendarState(calendar, state, 7), { ok: true, revision: 8 });
  assert.deepEqual(f.localCalls, [[calendar, state, 7]]);
});

test('read-only UI and legacy mutations remain guarded with writer actually connected', async () => {
  const f = fixture(); await f.login();
  for (const role of ['owner', 'editor', 'viewer']) {
    f.select(calendar, role);
    assert.equal(f.boundary.applicationContext.canWrite(f.boundary.applicationContext.getContext()), false);
    for (const method of ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState']) {
      assert.equal((await f.boundary.persistence[method]()).error.code, 'read-only');
    }
    assert.equal((await f.boundary.persistence.initializeCalendar()).error.code, 'calendar-selection-required');
    if (role === 'viewer') assert.equal(f.prepare().code, 'cloud-save-not-allowed');
    assert.deepEqual(await f.boundary.persistence.listCalendars(), []);
    assert.equal(await f.boundary.persistence.loadCalendarState(calendar), null);
  }
  assert.equal(f.writes.length, 0); assert.equal(f.localCalls.length, 0);
  const source = readFileSync(new URL('../src/services/persistence.js', import.meta.url), 'utf8');
  assert.match(source, /cloudProvider: applicationCloud, cloudSaveAdapter: applicationCloud/);
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /capturePersistenceContext\(\)\?\.canWrite === true/);
  assert.doesNotMatch(app, /\.cloudSave\./);
});

test('writer 401 clears ordinary verified context; malformed receipt never confirms application revision', async () => {
  for (const serverResponse of [() => json({}, 401), () => json({ ok: true, revision: 9 })]) {
    const f = fixture(serverResponse); await f.login(); const state = draft();
    const result = await f.boundary.cloudSave.saveCalendarState(f.prepare(state).attempt);
    assert.equal(result.ok, false); assert.equal(result.revision, undefined);
    assert.equal(f.boundary.cloudSave.isCurrent(result), false); assert.equal(state.calendarRevision, 0);
    if (f.cloud.getContext()) assert.equal(result.outcome, 'uncertain');
  }
});

test('ordinary provider confirmation is identity-bound and expires after logout or newer attempt', async () => {
  const f = fixture(); await f.login();
  const handle = f.cloud.prepareSaveAttempt(calendar, draft(), 0).attempt;
  const confirmed = await f.cloud.saveCalendarState(handle);
  assert.equal(f.cloud.isCurrent(confirmed), true);
  assert.equal(f.cloud.isCurrent({ ...confirmed }), false);
  const next = f.cloud.prepareSaveAttempt(calendar, draft(), 1).attempt;
  await f.cloud.saveCalendarState(next); // Controlled revision 1 is invalid for this new operation.
  assert.equal(f.cloud.isCurrent(confirmed), false);
  await f.cloud.signOut(); assert.equal(f.cloud.isCurrent(confirmed), false);
});

test('unconfigured facade cannot prepare/send/replay and cannot replace a configured provider', async () => {
  const cloud = createApplicationCloud();
  assert.equal(cloud.prepareSaveAttempt(calendar, draft(), 0).code, 'cloud-not-configured');
  assert.equal((await cloud.saveCalendarState({})).code, 'cloud-not-configured');
  assert.equal((await cloud.replaySaveAttempt({})).code, 'cloud-not-configured');
  const f = fixture(); assert.throws(() => f.cloud.configure({}), /Cloud già configurato/);
  assert.equal(f.calls.length, 0);
});
