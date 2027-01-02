import { randomUUID } from 'node:crypto';
import { createCloudCreateAdapter } from '../../../src/services/cloud-create-adapter.js';
import { createSaveAdapterProbeTransport } from './cloud-save-adapter-api-cases.mjs';

export function createCreateAdapterProbeTransport(options) {
  return createSaveAdapterProbeTransport({ ...options, rpcPath: '/rest/v1/rpc/create_calendar' });
}
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

// Test-only composition. Real Auth/JWT/adapter/Data API; no admin client in adapter.
export async function testCloudCreateAdapterApi({ request, sql, users, verify, trackCalendar, adapterOptions, assertCatalog }) {
  verify(adapterOptions.publishableKey.startsWith('sb_publishable_'), 'Create adapter receives a publishable key only');
  verify(users.every(user => uuid(user.id)), 'Create-adapter synthetic actor IDs validated');
  const [owner, editor, viewer, stranger] = users;
  const run = randomUUID(), operations = new Set(), adapters = [], writes = [];
  const probe = createCreateAdapterProbeTransport({ origin: adapterOptions.url });
  const types = [
    { id: 'initial', code: 'M', description: 'Synthetic active', color: '#123456', archived: false },
    { id: 'historical', code: 'M', description: 'Synthetic archived', color: '#654321', archived: true }
  ];
  const typeFields = records => records.map(type => [type.id, type.code, type.description, type.color, type.archived]);
  const makeAdapter = ({ fixedOperationId, fetch = probe.fetch } = {}) => {
    const adapter = createCloudCreateAdapter({ ...adapterOptions, fetch, createOperationId: () => {
      const id = fixedOperationId ?? randomUUID(); operations.add(id); return id;
    } });
    adapters.push(adapter); return adapter;
  };
  const link = async (adapter, user) => {
    const result = await adapter.setSession({ accessToken: user.token, userId: user.id });
    verify(result.ok && adapter.getContext()?.userId === user.id, `${user.role} creator verifies ordinary Auth identity`);
  };
  const prepare = (adapter, name, shiftTypes = types) => {
    const prepared = adapter.prepareCreateAttempt({ name, shiftTypes });
    verify(prepared.ok && prepared.outcome === 'prepared' && uuid(prepared.attempt?.operationId), 'Client prepares an immutable creation attempt');
    return prepared.attempt;
  };
  const send = (adapter, attempt, replay = false) => {
    const task = (async () => {
      const result = await (replay ? adapter.replayCreateAttempt(attempt) : adapter.createCalendar(attempt));
      if (result.ok && result.outcome === 'confirmed') {
        trackCalendar(result.calendarId);
        if (result.refresh?.ok) await assertCatalog(result.data.catalog, adapter.getContext().userId,
          'Creator full catalog matches all tracked fixture access');
      }
      return result;
    })();
    writes.push(task); return task;
  };
  const confirmed = (adapter, result) => result.ok && result.outcome === 'confirmed' && adapter.isCurrent(result)
    && result.revision === 0 && result.receipt?.revision === 0 && result.receipt.calendarId === result.calendarId
    && Object.keys(result.receipt).sort().join(',') === 'calendarId,ok,revision';
  const receiptFor = async (user, operation) => {
    const response = await request(`/rest/v1/operation_receipts?select=calendar_id,result&actor_id=eq.${user.id}&operation_id=eq.${operation}`, { token: user.token });
    verify(response.status === 200 && Array.isArray(response.data) && response.data.length === 1
      && uuid(response.data[0].calendar_id), 'Ordinary actor reads exactly one committed operation receipt');
    trackCalendar(response.data[0].calendar_id);
    return response.data[0];
  };
  const snapshot = (user, id) => request('/rest/v1/rpc/read_calendar_snapshot', {
    method: 'POST', token: user.token, body: { calendar: id }
  });
  try {
    const byRole = new Map();
    for (const user of users) {
      const adapter = makeAdapter();
      verify(adapter.prepareCreateAttempt({ name: 'No session' }).code === 'session-required', `${user.role} cannot prepare without a verified session`);
      await link(adapter, user); byRole.set(user.role, adapter);
    }
    const ownerAdapter = byRole.get('owner'), name = 'Adapter create ' + run;
    const input = { name: '  ' + name + '  ', shiftTypes: structuredClone(types) };
    const prepared = ownerAdapter.prepareCreateAttempt(input);
    verify(prepared.ok, 'Owner prepares creation before mutable caller fields change');
    const main = prepared.attempt;
    input.name = 'Changed locally'; input.shiftTypes[0].description = 'Changed locally';
    const result = await send(ownerAdapter, main);
    verify(confirmed(ownerAdapter, result) && result.refresh.ok, 'Actual adapter confirms creation and both server rereads');
    const id = result.calendarId;
    verify(result.data.snapshot.calendar.id === id && result.data.snapshot.calendar.name === name
      && result.data.snapshot.revision === 0 && result.data.snapshot.calendar.revision === 0
      && uuid(result.data.snapshot.calendar.originId) && Object.keys(result.data.snapshot.shifts).length === 0,
      'Read snapshot has server identity, ICS origin, normalized name, revision zero and no shifts');
    verify(JSON.stringify(typeFields(result.data.snapshot.shiftTypes)) === JSON.stringify(typeFields(types)), 'Initial type fields, archive flags and array order round-trip through real SQL');
    verify(result.data.catalog.some(row => row.id === id && row.ownerId === owner.id && row.role === 'owner'
      && row.name === name && row.revision === 0), 'Actual catalog reread discovers the created private owner calendar');
    const body = JSON.parse(probe.sentBodies(main.operationId)[0]);
    verify(body.p_name === name && body.p_operation_id === main.operationId
      && JSON.stringify(body.p_shift_types) === JSON.stringify(types), 'Sent canonical body stayed detached from later caller changes');
    for (const user of [editor, viewer, stranger]) {
      const other = await snapshot(user, id);
      verify(other.status === 200 && other.data === null, `${user.role} cannot read the owners new private calendar`);
    }
    const duplicate = await send(ownerAdapter, prepare(ownerAdapter, name.toUpperCase()));
    verify(!duplicate.ok && duplicate.code === 'calendar-name-conflict' && duplicate.conflict === true
      && duplicate.outcome === 'rejected' && duplicate.receipt === undefined, 'Actual adapter reports duplicate owner name without false confirmation');
    const reused = makeAdapter({ fixedOperationId: main.operationId }); await link(reused, owner);
    const mismatch = await send(reused, prepare(reused, 'Different ' + run));
    verify(!mismatch.ok && mismatch.code === 'operation-id-reused' && mismatch.outcome === 'rejected'
      && mismatch.receipt === undefined, 'Another adapter instance cannot reuse a committed ID with a different payload');
    verify((await receiptFor(owner, main.operationId)).calendar_id === id, 'Payload collision did not alter the original receipt');
    const ownHomonyms = new Map();
    for (const user of [editor, viewer, stranger]) {
      const adapter = byRole.get(user.role), own = await send(adapter, prepare(adapter, name, []));
      ownHomonyms.set(user.id, own.calendarId);
      verify(confirmed(adapter, own) && own.refresh.ok && own.calendarId !== id
        && own.data.catalog.some(row => row.id === own.calendarId && row.ownerId === user.id && row.role === 'owner'),
        `${user.role} on another calendar creates a separately owned homonym through the actual adapter`);
      for (const table of ['calendars','shift_types','operation_receipts']) {
        const denied = await request('/rest/v1/' + table, { method: 'POST', token: user.token, body: {} });
        verify([401,403].includes(denied.status) && denied.data?.code === '42501', `${user.role} direct ${table} write remains denied`);
      }
    }
    const deniedOwner = await request('/rest/v1/calendars?id=eq.' + id, { method: 'PATCH', token: owner.token, body: { name: 'Forbidden direct patch' } });
    verify([401,403].includes(deniedOwner.status) && deniedOwner.data?.code === '42501', 'Creator cannot bypass RPC through direct update');
    // Sharing is synthetic setup, not an administrative authorization assertion.
    await sql(`insert into public.calendar_members(calendar_id,user_id,role) values('${id}','${editor.id}','viewer'); select true as synthetic_sharing_ready;`);
    const sharedReader = makeAdapter(); await link(sharedReader, editor);
    const visible = await send(sharedReader, prepare(sharedReader, 'Catalog ' + run, []));
    const homonymIds = new Set([id, ownHomonyms.get(editor.id)]);
    const twins = visible.data?.catalog.filter(row => homonymIds.has(row.id)) ?? [];
    verify(confirmed(sharedReader, visible) && visible.refresh.ok
      && twins.length === 2 && twins.every(row => row.name === name)
      && new Set(twins.map(row => row.ownerId)).size === 2,
      'Reread catalog preserves same-name calendars of different owners after sharing');

    const lost = prepare(ownerAdapter, 'Loss ' + run), issuedBeforeLoss = operations.size;
    probe.loseResponseFor(lost.operationId);
    const uncertain = await send(ownerAdapter, lost);
    verify(!uncertain.ok && uncertain.outcome === 'uncertain' && uncertain.replayRequired === true
      && uncertain.receipt === undefined && probe.dropped(lost.operationId), 'Real committed success was withheld by test transport; adapter reports uncertainty');
    verify(ownerAdapter.prepareCreateAttempt({ name: 'Do not replace' }).code === 'create-outcome-pending'
      && operations.size === issuedBeforeLoss, 'Uncertainty cannot allocate a replacement operation');
    verify((await send(ownerAdapter, lost)).code === 'create-replay-required'
      && probe.sentBodies(lost.operationId).length === 1, 'Initial send method cannot silently retry an uncertain create');
    const committed = await receiptFor(owner, lost.operationId);
    const persisted = await snapshot(owner, committed.calendar_id);
    verify(persisted.status === 200 && persisted.data?.calendar.id === committed.calendar_id && persisted.data.revision === 0, 'Ordinary JWT sees committed revision zero before client replay');
    const replay = await send(ownerAdapter, lost, true);
    verify(confirmed(ownerAdapter, replay) && replay.refresh.ok && replay.calendarId === committed.calendar_id,
      'Explicit adapter replay recovers the historical receipt and reads the actual created calendar');
    const bodies = probe.sentBodies(lost.operationId);
    verify(bodies.length === 2 && bodies[0] === bodies[1] && operations.size === issuedBeforeLoss, 'Replay preserved exact serialized body and operation ID');
    await send(ownerAdapter, lost, true);
    const readAgain = await ownerAdapter.readCreatedCalendar(lost);
    verify(readAgain.ok && readAgain.refresh.ok, 'Confirmed create can repeat only its rereads');
    await assertCatalog(readAgain.data.catalog, owner.id, 'Repeated create reread preserves exact catalog scope');
    verify(probe.sentBodies(lost.operationId).length === 2, 'Confirmed attempt never dispatches another creation RPC');
    verify((await receiptFor(owner, lost.operationId)).calendar_id === committed.calendar_id, 'One historical receipt remains after repeated recovery reads');

    let failCatalog = true;
    const readFailureAdapter = makeAdapter({ fetch: async (url, init) => {
      const response = await probe.fetch(url, init);
      if (failCatalog && new URL(url).pathname.endsWith('/read_calendar_catalog')) {
        failCatalog = false; try { await response.body?.cancel(); } catch { /* No raw diagnostics. */ }
        throw new TypeError('Simulated catalog response loss');
      }
      return response;
    } });
    await link(readFailureAdapter, owner); const readAttempt = prepare(readFailureAdapter, 'Read retry ' + run);
    const createdButUnread = await send(readFailureAdapter, readAttempt);
    verify(confirmed(readFailureAdapter, createdButUnread) && !createdButUnread.refresh.ok && createdButUnread.data === undefined,
      'Confirmed creation stays confirmed when real catalog response delivery is simulated as failed');
    const reread = await readFailureAdapter.readCreatedCalendar(readAttempt);
    verify(confirmed(readFailureAdapter, reread) && reread.refresh.ok && reread.calendarId === createdButUnread.calendarId
      && probe.sentBodies(readAttempt.operationId).length === 1, 'Read-only recovery succeeds without repeating the committed RPC');
    await assertCatalog(reread.data.catalog, owner.id, 'Recovered create reread retains unrelated authorized fixtures only');

    const switching = makeAdapter(); await link(switching, owner);
    const late = prepare(switching, 'Switch ' + run), gate = probe.holdResponseFor(late.operationId);
    const oldWrite = send(switching, late);
    try {
      const ready = await Promise.race([gate.ready, oldWrite.then(() => ({ ok: false }))]);
      verify(ready.ok && ready.revision === 0, 'Real commit completed before simulated late delivery');
      const oldReceipt = await receiptFor(owner, late.operationId);
      await link(switching, stranger);
      const stale = await oldWrite;
      verify(!stale.ok && stale.code === 'stale-request' && stale.receipt === undefined && stale.calendarId === undefined
        && stale.data === undefined && !switching.isCurrent(stale), 'Late old-account result publishes no receipt or data in new context');
      verify((await send(switching, late, true)).code === 'invalid-create-attempt'
        && probe.sentBodies(late.operationId).length === 1, 'Old handle cannot send the prior payload with another users JWT');
      const foreign = await snapshot(stranger, oldReceipt.calendar_id);
      verify(foreign.status === 200 && foreign.data === null, 'New account cannot read the old accounts committed calendar');
      await link(switching, owner);
      verify((await send(switching, late, true)).code === 'invalid-create-attempt', 'Switching back cannot revive a handle invalidated by account change');
      const actual = await snapshot(owner, oldReceipt.calendar_id);
      verify(actual.status === 200 && actual.data?.revision === 0, 'Context invalidation did not pretend to undo the remote creation');
    } finally { gate.release(); }
    await gate.finished;
    const anonymous = await request('/rest/v1/rpc/create_calendar', { method: 'POST',
      body: { p_operation_id: randomUUID(), p_name: 'Anon ' + run, p_shift_types: [] } });
    verify([401,403].includes(anonymous.status) && anonymous.data?.code === '42501', 'Anonymous RPC EXECUTE remains denied separately from verified adapter users');
  } finally {
    probe.releaseAll();
    await Promise.allSettled(adapters.map(adapter => adapter.setSession(null)));
    await Promise.allSettled(writes);
    await probe.close();
    const actorList = users.map(user => `'${user.id}'`).join(',');
    const opList = [...operations].map(id => `'${id}'`).join(',');
    if (operations.size) {
      // Do not authorize deletion by an HTTP-returned ID. Confirm run receipt AND synthetic owner.
      const rows = await sql(`select distinct r.calendar_id from public.operation_receipts r join public.calendars c on c.id=r.calendar_id
        where r.actor_id in (${actorList}) and r.operation_id in (${opList}) and c.owner_id in (${actorList})`, true);
      verify(rows.every(row => uuid(row.calendar_id)), 'Cleanup IDs come only from scoped run receipts and synthetic owners');
      const ids = [...new Set(rows.map(row => row.calendar_id))];
      ids.forEach(trackCalendar);
      if (ids.length) {
        const calendars = ids.map(id => `'${id}'`).join(',');
        await sql(`begin; delete from public.operation_receipts where actor_id in (${actorList}) and operation_id in (${opList});
          delete from public.shifts where calendar_id in (${calendars}); delete from public.shift_types where calendar_id in (${calendars});
          delete from public.calendar_invitations where calendar_id in (${calendars});
          delete from public.calendar_members where calendar_id in (${calendars}); delete from public.calendars where id in (${calendars});
          commit; select true as create_adapter_fixtures_removed;`);
        const remaining = await sql(`select (select count(*) from public.calendars where id in (${calendars}))
          +(select count(*) from public.shift_types where calendar_id in (${calendars}))
          +(select count(*) from public.shifts where calendar_id in (${calendars}))
          +(select count(*) from public.calendar_members where calendar_id in (${calendars}))
          +(select count(*) from public.calendar_invitations where calendar_id in (${calendars}))
          +(select count(*) from public.operation_receipts where actor_id in (${actorList}) and operation_id in (${opList})) as remaining`, true);
        verify(Number(remaining[0]?.remaining) === 0, 'Create-adapter calendars, types, shifts, members, invitations and receipts absent after cleanup');
      }
    }
  }
}
