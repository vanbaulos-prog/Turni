import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudCreateAdapter } from '../src/services/cloud-create-adapter.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';
const origin = '55555555-5555-4555-8555-555555555555';
const json = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const receipt = () => json({ ok: true, calendarId: C, revision: 0 });
const seed = () => [{ id: 'initial', code: 'I', description: 'Synthetic type', color: '#123456' }];
const catalogRow = (id = C, ownerId = A) => ({ id, name: 'Current name', ownerId, ownerDisplayName: null,
  role: ownerId === A ? 'owner' : 'viewer', revision: 0 });
const snapshotData = () => ({ calendar: { id: C, name: 'Current name', originId: origin, revision: 0 },
  revision: 0, shiftTypes: seed(), shifts: {} });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture({ rpc = receipt, catalog = () => json([catalogRow()]), snapshot = () => json(snapshotData()),
  timeoutMs = 1000, createOperationId, verifyUser } = {}) {
  const writes = [], reads = [], auth = []; let issued = 0;
  const adapter = createCloudCreateAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test', timeoutMs,
    createOperationId: createOperationId ?? (() => '60000000-0000-4000-8000-' + String(++issued).padStart(12, '0')),
    fetch: async (url, init) => {
      if (url.endsWith('/user')) { auth.push(init); return verifyUser ? verifyUser(init) : json({ id: init.headers.Authorization === 'Bearer b' ? B : A, role: 'authenticated' }); }
      if (url.endsWith('/create_calendar')) { writes.push(init); return rpc(init); }
      reads.push(url);
      if (url.endsWith('/read_calendar_catalog')) return catalog(init);
      if (url.endsWith('/read_calendar_snapshot')) return snapshot(init);
      assert.fail('Unexpected synthetic endpoint');
    } });
  return { adapter, writes, reads, auth, issued: () => issued,
    login: async (other = false) => adapter.setSession({ accessToken: other ? 'b' : 'a', userId: other ? B : A }),
    prepare: (input = { name: '  Initial name  ', shiftTypes: seed() }) => adapter.prepareCreateAttempt(input) };
}

test('create: session required, then immutable payload and one minimal confirmed receipt followed by current reads', async () => {
  const f = fixture(); assert.equal(f.prepare().code, 'session-required'); await f.login();
  const input = { name: '  Initial name  ', shiftTypes: seed() }, prepared = f.prepare(input);
  assert.equal(prepared.ok, true); assert.equal(f.adapter.isCurrent(prepared), true); assert.equal(f.writes.length, 0);
  assert.equal(Object.isFrozen(prepared.attempt), true);
  input.name = 'Changed'; input.shiftTypes[0].description = 'Changed';
  const result = await f.adapter.createCalendar(prepared.attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.refresh.ok, true); assert.equal(f.adapter.isCurrent(result), true);
  assert.deepEqual(result.receipt, { ok: true, calendarId: C, revision: 0 });
  assert.equal(result.data.snapshot.calendar.name, 'Current name', 'Do not pretend the name is still the submitted one');
  const body = JSON.parse(f.writes[0].body); assert.equal(body.p_name, 'Initial name');
  assert.equal(body.p_shift_types[0].description, 'Synthetic type'); assert.equal(body.p_operation_id, prepared.attempt.operationId);
  assert.deepEqual(f.reads.map(url => url.split('/').at(-1)), ['read_calendar_catalog', 'read_calendar_snapshot']);
  assert.equal(f.writes[0].headers.Authorization, 'Bearer a'); assert.equal(f.writes[0].credentials, 'omit');
  assert.equal(f.writes[0].cache, 'no-store'); assert.equal(f.writes[0].redirect, 'error');
  assert.equal(f.adapter.isCurrent({ ...result }), false, 'A copied object cannot forge a confirmation capability');
});

for (const input of [{ name: '' }, { name: 'x'.repeat(61) }, { name: 'Name', shiftTypes: null },
  { name: 'Name', shiftTypes: [seed()[0], seed()[0]] }, { name: 'Name', ownerId: B },
  { name: 'Name', shiftTypes: [{ ...seed()[0], archived: null }] },
  { name: 'Name', shiftTypes: [{ ...seed()[0], position: 1 }] },
  { name: 'Name', shiftTypes: [seed()[0], { ...seed()[0], id: 'second', code: ' i ' }] }]) {
  test('create: invalid payload rejected before allocating ID or making RPC: ' + JSON.stringify(input), async () => {
    const f = fixture(); await f.login(); assert.equal(f.prepare(input).code, 'invalid-create-payload');
    assert.equal(f.issued(), 0); assert.equal(f.writes.length, 0);
  });
}

test('create: empty default types, Unicode length boundary, archived duplicates and exact values remain explicit', async () => {
  const f = fixture(); await f.login();
  const empty = f.prepare({ name: '😀'.repeat(60) }); assert.equal(empty.ok, true);
  await f.adapter.createCalendar(empty.attempt); assert.deepEqual(JSON.parse(f.writes[0].body).p_shift_types, []);
  const types = [seed()[0], { ...seed()[0], id: 'old', archived: true }];
  const prepared = f.prepare({ name: 'Next', shiftTypes: types }); assert.equal(prepared.ok, true);
  await f.adapter.createCalendar(prepared.attempt); assert.deepEqual(JSON.parse(f.writes[1].body).p_shift_types, types);
});

test('create: getters, sparse arrays and repeated operation IDs are rejected', async () => {
  const f = fixture({ createOperationId: () => '60000000-0000-4000-8000-000000000001' }); await f.login();
  let getterRead = false;
  assert.equal(f.prepare({ get name() { getterRead = true; return 'Name'; } }).ok, false); assert.equal(getterRead, false);
  assert.equal(f.prepare({ name: 'Name', shiftTypes: new Array(1) }).ok, false);
  assert.equal(f.prepare().ok, true); assert.equal(f.prepare().code, 'operation-id-unavailable');
});

test('create: double send/replay share the running attempt and block new operation IDs while unresolved', async () => {
  const gate = deferred(), entered = deferred();
  const f = fixture({ rpc: () => { entered.resolve(); return gate.promise; } }); await f.login(); const { attempt } = f.prepare();
  assert.equal((await f.adapter.replayCreateAttempt(attempt)).code, 'attempt-not-sent');
  const first = f.adapter.createCalendar(attempt), second = f.adapter.createCalendar(attempt); await entered.promise;
  assert.equal(first, second); assert.equal(f.adapter.replayCreateAttempt(attempt), first);
  assert.equal(f.prepare().code, 'create-outcome-pending'); assert.equal(f.issued(), 1);
  gate.resolve(receipt()); await first; assert.equal(f.writes.length, 1);
});

test('create: lost response requires explicit identical replay; success never sends the creation RPC again', async () => {
  let calls = 0; const f = fixture({ rpc: () => { if (++calls === 1) throw new Error('lost'); return receipt(); } });
  await f.login(); const { attempt } = f.prepare();
  assert.equal((await f.adapter.createCalendar(attempt)).outcome, 'uncertain');
  assert.equal(f.prepare().code, 'create-outcome-pending'); assert.equal(f.issued(), 1);
  assert.equal((await f.adapter.createCalendar(attempt)).code, 'create-replay-required');
  const replay = await f.adapter.replayCreateAttempt(attempt); assert.equal(replay.ok, true);
  assert.equal(f.writes[0].body, f.writes[1].body); assert.equal(f.issued(), 1);
  await f.adapter.replayCreateAttempt(attempt); await f.adapter.createCalendar(attempt); await f.adapter.readCreatedCalendar(attempt);
  assert.equal(f.writes.length, 2);
});

for (const phase of ['catalog', 'snapshot']) test('create: failed ' + phase + ' read preserves confirmation and retries reads only', async () => {
  let unavailable = true;
  const f = fixture({ catalog: () => phase === 'catalog' && unavailable ? json({}, 503) : json([catalogRow()]),
    snapshot: () => phase === 'snapshot' && unavailable ? json({}, 503) : json(snapshotData()) });
  await f.login(); const { attempt } = f.prepare(); const result = await f.adapter.createCalendar(attempt);
  assert.equal(result.ok, true); assert.equal(result.outcome, 'confirmed'); assert.equal(result.refresh.ok, false);
  assert.equal(result.data, undefined); assert.equal(f.adapter.isCurrent(result), true);
  unavailable = false; const refreshed = await f.adapter.readCreatedCalendar(attempt);
  assert.equal(refreshed.refresh.ok, true); assert.equal(f.writes.length, 1); assert.equal(f.issued(), 1);
  assert.deepEqual(refreshed.receipt, result.receipt);
});

test('create: tombstone/no access and changed catalog revision do not reinterpret a historic receipt as a failed creation', async () => {
  const missing = fixture({ catalog: () => json([]) }); await missing.login();
  const first = await missing.adapter.createCalendar(missing.prepare().attempt);
  assert.equal(first.ok, true); assert.equal(first.refresh.code, 'calendar-unavailable'); assert.equal(missing.reads.length, 1);
  const racing = fixture({ snapshot: () => json({ ...snapshotData(), revision: 1, calendar: { ...snapshotData().calendar, revision: 1 } }) });
  await racing.login(); const second = await racing.adapter.createCalendar(racing.prepare().attempt);
  assert.equal(second.ok, true); assert.equal(second.refresh.code, 'catalog-snapshot-changed'); assert.equal(second.data, undefined);
});

test('create: homonymous calendars of different owners remain distinct by ID/owner', async () => {
  const f = fixture({ catalog: () => json([catalogRow(C, A), catalogRow(D, B)]) }); await f.login();
  const result = await f.adapter.createCalendar(f.prepare().attempt);
  assert.equal(result.refresh.ok, true); assert.deepEqual(result.data.catalog.map(row => [row.id, row.ownerId]), [[C, A], [D, B]]);
});

for (const code of ['calendar-name-conflict', 'operation-id-reused']) test('create: certain ' + code + ' is a rejected conflict, not a confirmed calendar', async () => {
  const f = fixture({ rpc: () => json({ code: 'PT409', message: code }, 409) }); await f.login();
  const result = await f.adapter.createCalendar(f.prepare().attempt);
  assert.equal(result.ok, false); assert.equal(result.code, code); assert.equal(result.conflict, true);
  assert.equal(result.outcome, 'rejected'); assert.equal(result.receipt, undefined); assert.equal(f.reads.length, 0);
  assert.equal(f.prepare({ name: 'Explicit new name' }).ok, true);
});

test('create: a rejected replay cannot settle a previously uncertain commit', async () => {
  let calls = 0; const f = fixture({ rpc: () => { if (++calls === 1) throw new Error('lost'); return json({ code: '42501' }, 403); } });
  await f.login(); const { attempt } = f.prepare(); await f.adapter.createCalendar(attempt);
  const replay = await f.adapter.replayCreateAttempt(attempt);
  assert.equal(replay.outcome, 'uncertain'); assert.equal(replay.replayRequired, true); assert.equal(replay.conflict, undefined);
  assert.equal(f.prepare().code, 'create-outcome-pending'); assert.equal(f.writes[0].body, f.writes[1].body);
});

for (const data of [{ ok: true, calendarId: C, revision: 1 }, { ok: true, calendarId: 'bad', revision: 0 },
  { ok: true, calendarId: C, revision: 0, name: 'extra' }, null]) test('create: malformed success is uncertain: ' + JSON.stringify(data), async () => {
  const f = fixture({ rpc: () => json(data) }); await f.login();
  const result = await f.adapter.createCalendar(f.prepare().attempt);
  assert.equal(result.outcome, 'uncertain'); assert.equal(result.receipt, undefined); assert.equal(f.reads.length, 0);
});

for (const action of ['logout', 'account', 'invalidate']) test('create: ' + action + ' rejects late RPC data and invalidates the old handle', async () => {
  const gate = deferred(), entered = deferred(); const f = fixture({ rpc: () => { entered.resolve(); return gate.promise; } });
  await f.login(); const { attempt } = f.prepare(); const writing = f.adapter.createCalendar(attempt); await entered.promise;
  if (action === 'account') await f.login(true); else if (action === 'logout') await f.adapter.setSession(null); else f.adapter.invalidate();
  const result = await writing; assert.equal(result.ok, false); assert.equal(result.code, 'stale-request');
  assert.equal(result.receipt, undefined); assert.equal(result.calendarId, undefined); gate.resolve(receipt());
  await f.login(); assert.equal((await f.adapter.replayCreateAttempt(attempt)).code, 'invalid-create-attempt'); assert.equal(f.writes.length, 1);
});

test('create: account change during post-commit read does not publish old catalog or receipt', async () => {
  const gate = deferred(), entered = deferred(); const f = fixture({ catalog: () => { entered.resolve(); return gate.promise; } });
  await f.login(); const { attempt } = f.prepare(); const writing = f.adapter.createCalendar(attempt); await entered.promise;
  await f.login(true); const result = await writing;
  assert.equal(result.ok, false); assert.equal(result.data, undefined); assert.equal(result.receipt, undefined);
  gate.resolve(json([catalogRow()])); assert.equal(f.writes.length, 1);
});

test('create: a newer read invalidates an older catalog result without invalidating the historical creation', async () => {
  const f = fixture(); await f.login(); const { attempt } = f.prepare();
  const first = await f.adapter.createCalendar(attempt); assert.equal(f.adapter.isCurrent(first), true);
  first.data.catalog[0].name = 'Caller mutation';
  const next = await f.adapter.readCreatedCalendar(attempt);
  assert.equal(f.adapter.isCurrent(first), false); assert.equal(f.adapter.isCurrent(next), true);
  assert.equal(next.data.catalog[0].name, 'Current name'); assert.deepEqual(next.receipt, first.receipt);
  assert.equal(f.writes.length, 1);
});

test('create: expired session during reread hides old receipt until same-user reauthentication, then rereads without RPC', async () => {
  let expired = true;
  const f = fixture({ snapshot: () => expired ? json({}, 401) : json(snapshotData()) }); await f.login();
  const { attempt } = f.prepare(); const result = await f.adapter.createCalendar(attempt);
  assert.equal(result.ok, false); assert.equal(result.receipt, undefined); assert.equal(f.adapter.getContext(), null);
  expired = false; await f.login(); const current = await f.adapter.readCreatedCalendar(attempt);
  assert.equal(current.ok, true); assert.equal(current.refresh.ok, true); assert.equal(f.writes.length, 1);
});

test('create: confirmed rollback can be retried explicitly with original ID and body', async () => {
  let failure = true;
  const f = fixture({ rpc: () => failure ? json({ code: 'P0001' }, 400) : receipt() }); await f.login();
  const { attempt } = f.prepare(); assert.equal((await f.adapter.createCalendar(attempt)).outcome, 'rejected');
  failure = false; assert.equal((await f.adapter.replayCreateAttempt(attempt)).ok, true);
  assert.equal(f.writes[0].body, f.writes[1].body); assert.equal(f.issued(), 1);
});

test('create: same-user verified token renewal allows explicit replay, without reviving an old result generation', async () => {
  let count = 0; const f = fixture({ rpc: () => { if (++count === 1) throw new Error('lost'); return receipt(); } });
  await f.login(); const { attempt } = f.prepare(); await f.adapter.createCalendar(attempt); await f.login();
  const result = await f.adapter.replayCreateAttempt(attempt); assert.equal(result.ok, true);
  assert.equal(f.writes[0].body, f.writes[1].body); await f.login(); assert.equal(f.adapter.isCurrent(result), false);
  assert.equal((await f.adapter.readCreatedCalendar(attempt)).ok, true); assert.equal(f.writes.length, 2);
});

test('create: failed reauthentication exposes no data but preserves a private uncertain attempt for later verified same user', async () => {
  let unavailable = false, calls = 0;
  const f = fixture({ verifyUser: () => unavailable ? json({}, 401) : json({ id: A, role: 'authenticated' }),
    rpc: () => { if (++calls === 1) throw new Error('lost'); return receipt(); } });
  await f.login(); const { attempt } = f.prepare(); await f.adapter.createCalendar(attempt);
  unavailable = true; assert.equal((await f.login()).ok, false); assert.equal(f.adapter.getContext(), null);
  assert.equal((await f.adapter.replayCreateAttempt(attempt)).code, 'session-required');
  unavailable = false; await f.login(); assert.equal((await f.adapter.replayCreateAttempt(attempt)).ok, true);
  assert.equal(f.writes[0].body, f.writes[1].body); assert.equal(f.issued(), 1);
});

test('create: reload cannot recover an in-memory handle or automatically create a replacement', async () => {
  const f = fixture(); await f.login(); const { attempt } = f.prepare(); const fresh = fixture(); await fresh.login();
  assert.equal((await fresh.adapter.replayCreateAttempt(attempt)).code, 'invalid-create-attempt'); assert.equal(fresh.writes.length, 0);
});

test('create: timeout bounds a fetch that ignores abort, and body parsing; no subsequent late confirmation', async () => {
  for (const rpc of [() => new Promise(() => {}), () => ({ ok: true, status: 200, json: () => new Promise(() => {}) })]) {
    const f = fixture({ rpc, timeoutMs: 15 }); await f.login(); const { attempt } = f.prepare();
    const result = await f.adapter.createCalendar(attempt);
    assert.equal(result.outcome, 'uncertain'); assert.equal(result.receipt, undefined); assert.equal(f.prepare().code, 'create-outcome-pending');
    f.adapter.invalidate();
  }
});

test('create: timeout of post-commit read keeps confirmed creation and never repeats RPC', async () => {
  const f = fixture({ timeoutMs: 15, catalog: () => new Promise(() => {}) }); await f.login(); const { attempt } = f.prepare();
  const result = await f.adapter.createCalendar(attempt); assert.equal(result.ok, true); assert.equal(result.refresh.ok, false);
  await f.adapter.readCreatedCalendar(attempt); assert.equal(f.writes.length, 1); f.adapter.invalidate();
});
