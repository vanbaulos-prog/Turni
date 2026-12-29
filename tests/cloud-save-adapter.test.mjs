import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudSaveAdapter } from '../src/services/cloud-save-adapter.js';
import { createCloudPersistence } from '../src/services/cloud-persistence.js';
import { createPersistenceRouter } from '../src/services/persistence-router.js';

const userA = '00000000-0000-4000-8000-000000000001';
const userB = '00000000-0000-4000-8000-000000000002';
const calendar = '10000000-0000-4000-8000-00000000000a';
const state = () => ({ shiftTypes: [{ id: 'M', code: 'M', description: 'Mattina', color: '#123456' }],
  shifts: { '2026-12-01': [{ id: 'a', typeId: 'M', kind: 'timed', startTime: '08:00', endTime: '12:00' }] } });
const response = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const receipt = () => response({ ok: true, revision: 1 });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture(rpc = receipt, extra = {}) {
  const calls = [];
  let issued = 0;
  const configuration = { url: 'https://project.example', publishableKey: 'sb_publishable_test', timeoutMs: 1000,
    createOperationId: () => '30000000-0000-4000-8000-' + String(++issued).padStart(12, '0'),
    fetch: async (url, options) => {
      if (url.endsWith('/auth/v1/user')) return response({ id: options.headers.Authorization.includes('b-token') ? userB : userA, role: 'authenticated' });
      calls.push({ url, options });
      return rpc(url, options);
    }, ...extra };
  const adapter = createCloudSaveAdapter(configuration);
  return { adapter, calls, configuration };
}
const login = (adapter, accessToken = 'a-token', userId = userA) => adapter.setSession({ accessToken, userId });
const attempt = adapter => adapter.prepareSaveAttempt(calendar, state(), 0).attempt;

test('save extension requires verified session and explicit preparation, with no automatic operation', async () => {
  const { adapter, calls } = fixture();
  assert.equal(adapter.prepareSaveAttempt(calendar, state(), 0).code, 'session-required');
  assert.equal((await adapter.saveCalendarState({})).code, 'session-required');
  await login(adapter);
  assert.equal((await adapter.saveCalendarState({})).code, 'invalid-save-attempt');
  const handle = attempt(adapter);
  assert.ok(Object.isFrozen(handle));
  assert.equal(calls.length, 0);
  assert.equal((await adapter.replaySaveAttempt(handle)).code, 'attempt-not-sent');
  assert.equal(calls.length, 0);
});

test('canonical RPC payload is isolated from later edits, preserves values/order/omission and uses only user JWT', async () => {
  const { adapter, calls } = fixture();
  await login(adapter);
  const proposal = state();
  proposal.shiftTypes[0].description = ' Mattina ';
  proposal.shifts['2026-11-30'] = [{ id: 'z', typeId: 'M', kind: 'all-day', endDate: null }];
  proposal.shifts['2026-12-01'].push({ id: 'b', typeId: 'M', kind: 'timed', startTime: '22:00', endTime: '06:00' });
  const before = structuredClone(proposal);
  const handle = adapter.prepareSaveAttempt(calendar.toUpperCase(), proposal, 0).attempt;
  assert.deepEqual(proposal, before);
  proposal.shiftTypes[0].description = 'Modified later'; proposal.shifts['2026-12-01'].reverse();
  const result = await adapter.saveCalendarState(handle);
  assert.equal(result.ok, true); assert.equal(result.revision, 1); assert.equal(result.outcome, 'confirmed');
  assert.equal(adapter.isCurrent(result), true);
  const { url, options } = calls[0];
  assert.equal(url, 'https://project.example/rest/v1/rpc/save_calendar_snapshot');
  assert.equal(options.headers.Authorization, 'Bearer a-token');
  assert.equal(options.cache, 'no-store'); assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
  const body = JSON.parse(options.body);
  assert.equal(body.p_operation_id, handle.operationId); assert.equal(body.p_calendar_id, calendar);
  assert.equal(body.p_expected_revision, 0);
  assert.equal(body.p_shift_types[0].description, ' Mattina ');
  assert.equal(Object.hasOwn(body.p_shift_types[0], 'archived'), false);
  assert.deepEqual(Object.keys(body.p_shifts), ['2026-11-30', '2026-12-01']);
  assert.deepEqual(body.p_shifts['2026-12-01'].map(e => e.id), ['a', 'b']);
  assert.equal(Object.hasOwn(body.p_shifts['2026-12-01'][1], 'endDate'), false);
  assert.equal(body.p_shifts['2026-11-30'][0].endDate, null);
  assert.equal((await adapter.saveCalendarState(handle)).revision, 1);
  assert.equal(calls.length, 1); // Known confirmed receipt can be reused in memory.
});

test('uncertain response never confirms; replay keeps exactly same ID, payload and expected revision', async () => {
  let count = 0;
  const { adapter, calls } = fixture(() => { if (++count === 1) throw new Error('sensitive transport details'); return receipt(); });
  await login(adapter);
  const proposal = state();
  const handle = adapter.prepareSaveAttempt(calendar, proposal, 0).attempt;
  const first = await adapter.saveCalendarState(handle);
  assert.equal(first.ok, false); assert.equal(first.outcome, 'uncertain'); assert.equal(first.replayRequired, true);
  assert.equal(first.revision, undefined); assert.equal(count, 1);
  assert.doesNotMatch(JSON.stringify(first), /sensitive transport/);
  proposal.shifts = {}; proposal.shiftTypes = [];
  assert.equal(adapter.prepareSaveAttempt(calendar.toUpperCase(), state(), 0).code, 'save-outcome-pending');
  const result = await adapter.replaySaveAttempt(handle);
  assert.equal(result.ok, true); assert.equal(count, 2);
  assert.equal(calls[0].options.body, calls[1].options.body);
  assert.equal(result.operationId, first.operationId);
});

test('later configuration mutation cannot redirect a verified save or replace its publishable key', async () => {
  const { adapter, calls, configuration } = fixture();
  await login(adapter);
  configuration.url = 'https://other.example'; configuration.publishableKey = 'sb_publishable_other';
  assert.equal((await adapter.saveCalendarState(attempt(adapter))).ok, true);
  assert.equal(calls[0].url, 'https://project.example/rest/v1/rpc/save_calendar_snapshot');
  assert.equal(calls[0].options.headers.apikey, 'sb_publishable_test');
});

test('conflict and operation reuse are explicit failures without automatic retry or revision replacement', async () => {
  for (const [message, code] of [['calendar-revision-conflict', 'revision-conflict'], ['operation-id-reused', 'operation-id-reused']]) {
    const { adapter, calls } = fixture(() => response({ code: 'PT409', message }, 409));
    await login(adapter); const handle = attempt(adapter);
    const result = await adapter.saveCalendarState(handle);
    assert.equal(result.code, code); assert.equal(result.outcome, 'rejected'); assert.equal(result.ok, false);
    assert.equal(result.revision, undefined); assert.equal(calls.length, 1);
    const next = adapter.prepareSaveAttempt(calendar, state(), 1);
    assert.equal(next.ok, true); assert.notEqual(next.attempt.operationId, handle.operationId);
  }
});

test('a confirmed older receipt cannot publish over a later save of the same calendar', async () => {
  const { adapter } = fixture((url, options) => response({ ok: true, revision: JSON.parse(options.body).p_expected_revision + 1 }));
  await login(adapter);
  const first = await adapter.saveCalendarState(attempt(adapter));
  const nextHandle = adapter.prepareSaveAttempt(calendar, state(), 1).attempt;
  const next = await adapter.saveCalendarState(nextHandle);
  assert.equal(first.ok, true); assert.equal(next.revision, 2);
  assert.equal(adapter.isCurrent(first), false); assert.equal(adapter.isCurrent(next), true);
});

test('unreadable, malformed and server-error responses are uncertain, not successful or automatically retried', async () => {
  const responses = [() => response({ ok: true, revision: 2 }), () => response({ ok: true, revision: 1, extra: true }),
    () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('sensitive JSON'); } }),
    () => response({}, 503), () => response({}, 429)];
  for (const rpc of responses) {
    const { adapter, calls } = fixture(rpc); await login(adapter);
    const result = await adapter.saveCalendarState(attempt(adapter));
    assert.equal(result.ok, false); assert.equal(result.outcome, 'uncertain');
    assert.equal(result.revision, undefined); assert.equal(calls.length, 1);
  }
});

test('SQL validation and access denials are sanitized rejected outcomes', async () => {
  for (const [body, status, code] of [[{ code: '22023', message: 'private value' }, 400, 'request-rejected'],
    [{ code: '42501', message: 'calendar-unavailable' }, 403, 'calendar-unavailable']]) {
    const { adapter } = fixture(() => response(body, status)); await login(adapter);
    const result = await adapter.saveCalendarState(attempt(adapter));
    assert.equal(result.code, code); assert.equal(result.outcome, 'rejected');
    assert.doesNotMatch(JSON.stringify(result), /private value/);
  }
});

test('same in-flight attempt is deduplicated; a second attempt cannot bypass an unresolved save', async () => {
  const pending = deferred(); const { adapter, calls } = fixture(() => pending.promise); await login(adapter);
  const one = attempt(adapter), two = attempt(adapter);
  const first = adapter.saveCalendarState(one);
  assert.equal(adapter.saveCalendarState(one), first);
  assert.equal((await adapter.saveCalendarState(two)).code, 'save-outcome-pending');
  assert.equal(calls.length, 1); pending.resolve(receipt()); assert.equal((await first).ok, true);
});

test('deadline settles even when transport ignores abort; a late response cannot confirm', { timeout: 5000 }, async () => {
  const pending = deferred(); let count = 0;
  const { adapter } = fixture(() => ++count === 1 ? pending.promise : receipt(), { timeoutMs: 10 });
  await login(adapter); const handle = attempt(adapter);
  const result = await adapter.saveCalendarState(handle);
  assert.equal(result.outcome, 'uncertain'); assert.equal(result.revision, undefined);
  assert.equal((await adapter.replaySaveAttempt(handle)).ok, true);
  pending.resolve(receipt()); await Promise.resolve();
  assert.equal(result.ok, false);
});

test('account switch cancels publication and invalidates handles even after returning to same account', async () => {
  const pending = deferred(); const { adapter, calls } = fixture(() => pending.promise); await login(adapter);
  const handle = attempt(adapter); const saving = adapter.saveCalendarState(handle);
  await login(adapter, 'b-token', userB);
  const result = await saving;
  assert.equal(result.code, 'stale-request'); assert.equal(result.outcome, 'uncertain'); assert.equal(result.data, undefined);
  pending.resolve(receipt()); await Promise.resolve();
  assert.equal(adapter.isCurrent(result), false);
  assert.equal((await adapter.saveCalendarState(handle)).code, 'invalid-save-attempt');
  await login(adapter);
  assert.equal((await adapter.saveCalendarState(handle)).code, 'invalid-save-attempt'); assert.equal(calls.length, 1);
});

test('a late JSON body after account change cannot publish confirmation', async () => {
  const body = deferred(), started = deferred();
  const { adapter } = fixture(() => ({ ok: true, status: 200, json: () => { started.resolve(); return body.promise; } }));
  await login(adapter); const saving = adapter.saveCalendarState(attempt(adapter));
  await started.promise; await login(adapter, 'b-token', userB);
  const result = await saving;
  assert.equal(result.code, 'stale-request'); assert.equal(result.data, undefined);
  body.resolve({ ok: true, revision: 1 }); await Promise.resolve();
  assert.equal(result.ok, false);
});

test('deadline also bounds response body reading when it ignores abort', { timeout: 5000 }, async () => {
  const body = deferred();
  const { adapter } = fixture(() => ({ ok: true, status: 200, json: () => body.promise }), { timeoutMs: 10 });
  await login(adapter);
  const result = await adapter.saveCalendarState(attempt(adapter));
  assert.equal(result.outcome, 'uncertain'); assert.equal(result.revision, undefined);
  body.resolve({ ok: true, revision: 1 }); await Promise.resolve();
  assert.equal(result.ok, false);
});

test('verified reauthentication of same user can explicitly replay uncertainty with fresh JWT and identical body', async () => {
  let count = 0;
  const { adapter, calls } = fixture(() => { if (++count === 1) throw new Error('lost'); return receipt(); });
  await login(adapter); const handle = attempt(adapter);
  assert.equal((await adapter.saveCalendarState(handle)).outcome, 'uncertain');
  await login(adapter, 'a-token-v2');
  const result = await adapter.replaySaveAttempt(handle);
  assert.equal(result.ok, true); assert.equal(adapter.isCurrent(result), true);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer a-token-v2');
  assert.equal(calls[0].options.body, calls[1].options.body);
});

test('401 on replay does not erase the uncertainty of an earlier request', async () => {
  let count = 0;
  const { adapter, calls } = fixture(() => { count++; if (count === 1) throw new Error('lost');
    return count === 2 ? response({}, 401) : receipt(); });
  await login(adapter); const handle = attempt(adapter);
  await adapter.saveCalendarState(handle);
  const unauthenticated = await adapter.replaySaveAttempt(handle);
  assert.equal(unauthenticated.code, 'session-invalid'); assert.equal(unauthenticated.outcome, 'uncertain');
  assert.equal(adapter.getContext(), null);
  await login(adapter, 'a-token-v2');
  assert.equal((await adapter.replaySaveAttempt(handle)).ok, true);
  assert.ok(calls.every(call => call.options.body === calls[0].options.body));
});

test('explicit invalidation or logout discards attempt capability without pretending to undo server commit', async () => {
  for (const clear of [a => a.invalidate(), a => a.setSession(null)]) {
    const { adapter } = fixture(() => { throw new Error('lost'); }); await login(adapter);
    const handle = attempt(adapter); const first = await adapter.saveCalendarState(handle);
    assert.equal(first.outcome, 'uncertain'); await clear(adapter); await login(adapter);
    assert.equal((await adapter.saveCalendarState(handle)).code, 'invalid-save-attempt');
    assert.equal(first.ok, false);
  }
});

test('invalid or unmapped snapshots are rejected without request, silent correction or getter execution', async () => {
  const mutations = [s => { s.shiftTypes[0].extra = true; }, s => { s.shifts['2026-12-01'][0].extra = true; },
    s => { s.shifts['0000-01-01'] = []; }, s => { s.shifts['2026-12-01'][0].startTime = '08:00\n'; },
    s => { s.shifts['2026-12-01'][0].endDate = null; }, s => { delete s.shifts['2026-12-01'][0]; },
    s => { Object.defineProperty(s.shiftTypes[0], 'description', { get() { throw new Error('getter executed'); }, enumerable: true }); },
    s => { Object.defineProperty(s.shifts, '2026-11-30', { value: [], enumerable: false }); }];
  for (const mutate of mutations) {
    const { adapter, calls } = fixture(); await login(adapter); const proposal = state(); mutate(proposal);
    assert.equal(adapter.prepareSaveAttempt(calendar, proposal, 0).code, 'invalid-snapshot'); assert.equal(calls.length, 0);
  }
});

test('no client-side global overlap cleanup; server remains authority for historic transitions', async () => {
  const { adapter } = fixture(); await login(adapter); const proposal = state();
  proposal.shifts['2026-12-01'].push({ id: 'b', typeId: 'M', kind: 'timed', startTime: '10:00', endTime: '13:00' });
  assert.equal(adapter.prepareSaveAttempt(calendar, proposal, 0).ok, true);
});

test('existing cloud persistence and router remain read-only even with save-capable provider', async () => {
  const { adapter, calls } = fixture(); await login(adapter);
  const applicationContext = { getContext: () => ({ backend: 'supabase' }), isCurrent: () => true };
  const cloud = createCloudPersistence({ provider: adapter, applicationContext });
  assert.equal((await cloud.saveCalendarState()).error.code, 'read-only');
  const router = createPersistenceRouter({ applicationContext, local: {}, cloud });
  assert.equal((await router.persistence.saveCalendarState()).error.code, 'read-only');
  assert.equal(calls.length, 0);
  assert.match(readFileSync(new URL('../src/services/cloud-session-provider.js', import.meta.url), 'utf8'), /createCloudSaveAdapter/);
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /cloud-save-adapter/);
});
