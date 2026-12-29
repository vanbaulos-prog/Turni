import { randomUUID } from 'node:crypto';
import { createCloudSaveAdapter } from '../../../src/services/cloud-save-adapter.js';

const receipt = data => data?.ok === true && Number.isSafeInteger(data.revision) && data.revision > 0
  && Object.keys(data).sort().join(',') === 'ok,revision';
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

// Test-only faults AFTER receiving the real RPC reply. Store bodies in memory for
// equality checks, never request headers/JWTs and never emit payloads to logs.
export function createSaveAdapterProbeTransport({ origin, fetch: fetchRequest = globalThis.fetch,
  rpcPath = '/rest/v1/rpc/save_calendar_snapshot' }) {
  if (!['/rest/v1/rpc/save_calendar_snapshot','/rest/v1/rpc/create_calendar'].includes(rpcPath)) {
    throw new TypeError('Unexpected probe operation');
  }
  const acceptsReceipt = rpcPath.endsWith('/create_calendar') ? data => data?.ok === true && data.revision === 0
    && typeof data.calendarId === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(data.calendarId)
    && Object.keys(data).sort().join(',') === 'calendarId,ok,revision' : receipt;
  const allowed = new Set(['/auth/v1/user', '/rest/v1/rpc/read_calendar_catalog',
    '/rest/v1/rpc/read_calendar_snapshot', rpcPath]);
  const bodies = new Map(), losses = new Map(), gates = new Map();
  let closed = false;
  async function send(url, options) {
    let parsed;
    try { parsed = new URL(url); } catch { throw new TypeError('Invalid probe endpoint'); }
    if (closed || parsed.origin !== origin || parsed.username || parsed.password
      || !allowed.has(parsed.pathname) || parsed.search || parsed.hash) {
      throw new TypeError('Unexpected probe endpoint');
    }
    const saving = parsed.pathname === rpcPath;
    let op;
    if (saving) {
      try { op = JSON.parse(options.body).p_operation_id; } catch { throw new TypeError('Invalid probe body'); }
      if (typeof op !== 'string') throw new TypeError('Invalid probe operation');
      if (!bodies.has(op)) bodies.set(op, []);
      bodies.get(op).push(options.body);
    }
    const gate = gates.get(op);
    if (gate) gate.started = true;
    try {
      const response = await fetchRequest(url, options);
      if (!losses.has(op) && !gate) return response;
      const data = await response.clone().json().catch(() => null);
      const success = response.ok && acceptsReceipt(data);
      if (gate) {
        gate.ready.resolve(success ? { ok: true, revision: data.revision } : { ok: false });
        if (success) await gate.release.promise;
      }
      if (success && losses.get(op) === 'armed') {
        losses.set(op, 'dropped');
        try { await response.body?.cancel(); } catch { /* No sensitive diagnostics. */ }
        throw new TypeError('Simulated successful response loss');
      }
      return response;
    } catch {
      gate?.ready.resolve({ ok: false });
      throw new TypeError('Probe transport failed; raw details withheld');
    } finally { gate?.finished.resolve(); }
  }
  return {
    fetch: send,
    loseResponseFor(op) { losses.set(op, 'armed'); },
    dropped(op) { return losses.get(op) === 'dropped'; },
    sentBodies(op) { return [...(bodies.get(op) ?? [])]; },
    holdResponseFor(op) {
      const gate = { started: false, ready: deferred(), release: deferred(), finished: deferred() };
      gates.set(op, gate);
      return { ready: gate.ready.promise, finished: gate.finished.promise, release: gate.release.resolve };
    },
    releaseAll() { for (const gate of gates.values()) gate.release.resolve(); },
    async close() {
      closed = true;
      for (const gate of gates.values()) gate.release.resolve();
      await Promise.allSettled([...gates.values()].filter(g => g.started).map(g => g.finished.promise));
      bodies.clear(); losses.clear(); gates.clear();
    }
  };
}

export async function testCloudSaveAdapterApi({ request, sql, users, verify, trackCalendar, adapterOptions }) {
  const [owner, editor, viewer, stranger] = users;
  const target = randomUUID();
  trackCalendar(target);
  verify(adapterOptions.publishableKey.startsWith('sb_publishable_'), 'Save adapter receives publishable key only');
  const probe = createSaveAdapterProbeTransport({ origin: adapterOptions.url });
  const adapters = [], writes = [];
  const makeAdapter = () => {
    const adapter = createCloudSaveAdapter({ ...adapterOptions, fetch: probe.fetch, createOperationId: randomUUID });
    adapters.push(adapter); return adapter;
  };
  const send = (adapter, handle, replay = false) => {
    const task = replay ? adapter.replaySaveAttempt(handle) : adapter.saveCalendarState(handle);
    writes.push(task); return task;
  };
  const prepare = (adapter, state, rev) => {
    const prepared = adapter.prepareSaveAttempt(target, state, rev);
    verify(prepared.ok && prepared.outcome === 'prepared', 'Adapter prepares explicit synthetic save attempt');
    return prepared.attempt;
  };
  const confirmed = (adapter, result, revision) => result.ok && result.outcome === 'confirmed'
    && result.revision === revision && adapter.isCurrent(result);
  try {
    await sql(`begin;
      insert into public.calendars(id,owner_id,name) values('${target}','${owner.id}','Adapter ${target}');
      insert into public.calendar_members(calendar_id,user_id,role) values
        ('${target}','${editor.id}','editor'),('${target}','${viewer.id}','viewer');
      commit; select true as save_adapter_fixture_ready;`);
    const byRole = new Map();
    for (const user of users) {
      const adapter = makeAdapter();
      verify((await adapter.saveCalendarState({})).code === 'session-required', `${user.role} save adapter requires session`);
      const linked = await adapter.setSession({ accessToken: user.token, userId: user.id });
      verify(linked.ok && adapter.getContext()?.userId === user.id, `${user.role} adapter verifies real ordinary Auth identity`);
      byRole.set(user.role, adapter);
    }
    const ownerAdapter = byRole.get('owner'), editorAdapter = byRole.get('editor');
    const initial = await ownerAdapter.loadCalendarState(target);
    verify(initial.ok && ownerAdapter.isCurrent(initial) && initial.data?.revision === 0
      && initial.data.calendar.revision === 0, 'Adapter reads coherent initial calendar/revision');
    const proposal = { shiftTypes: [
      { id: 'M', code: 'M', description: 'Mattina', color: '#123456' },
      { id: 'N', code: 'N', description: 'Notte', color: '#abcdef', archived: false }
    ], shifts: { '2027-01-02': [
      { id: 'night', typeId: 'N', kind: 'timed', startTime: '22:00', endTime: '06:00' },
      { id: 'morning', typeId: 'M', kind: 'timed', startTime: '08:00', endTime: '12:00' }
    ] } };
    const first = prepare(ownerAdapter, proposal, 0);
    verify(confirmed(ownerAdapter, await send(ownerAdapter, first), 1), 'Owner adapter saves via real RPC with one revision');
    const saved = await ownerAdapter.loadCalendarState(target);
    verify(saved.ok && ownerAdapter.isCurrent(saved) && saved.data?.revision === 1 && saved.data.calendar.revision === 1
      && saved.data.calendar.id === target && saved.data.calendar.originId === initial.data.calendar.originId
      && saved.data.shifts['2027-01-02'][0].id === 'night'
      && saved.data.shifts['2027-01-02'][1].id === 'morning'
      && saved.data.shifts['2027-01-02'][0].endDate === '2027-01-03'
      && saved.data.shiftTypes.find(t => t.id === 'M')?.archived === false,
    'Adapter reload preserves order, identity, default archive flag and night rollover');

    const secondProposal = structuredClone(saved.data);
    secondProposal.shifts['2027-01-04'] = [{ id: 'lost-reply', typeId: 'M', kind: 'all-day' }];
    const lost = prepare(ownerAdapter, secondProposal, 1);
    probe.loseResponseFor(lost.operationId);
    const uncertain = await send(ownerAdapter, lost);
    verify(probe.dropped(lost.operationId) && !uncertain.ok && uncertain.outcome === 'uncertain'
      && uncertain.replayRequired === true && uncertain.revision === undefined, 'Successful real response dropped: adapter reports uncertainty only');
    verify(probe.sentBodies(lost.operationId).length === 1, 'No automatic adapter retry after loss');
    verify(ownerAdapter.prepareSaveAttempt(target, proposal, 1).code === 'save-outcome-pending',
      'Uncertain outcome blocks replacement operation');
    const committed = await ownerAdapter.loadCalendarState(target);
    verify(committed.ok && committed.data?.revision === 2 && committed.data.calendar.revision === 2
      && committed.data.shifts['2027-01-04'][0].id === 'lost-reply', 'Independent ordinary JWT read confirms server commit before replay');
    verify(ownerAdapter.prepareSaveAttempt(target, proposal, 2).code === 'save-outcome-pending',
      'Snapshot revision alone does not clear operation uncertainty');
    verify(confirmed(ownerAdapter, await send(ownerAdapter, lost, true), 2), 'Adapter replay recovers original commit');
    const bodies = probe.sentBodies(lost.operationId);
    verify(bodies.length === 2 && bodies[0] === bodies[1], 'Replay uses byte-identical body, operation ID and expected revision');
    const ownReceipt = await request('/rest/v1/operation_receipts?select=result&actor_id=eq.' + owner.id
      + '&operation_id=eq.' + lost.operationId, { token: owner.token });
    verify(ownReceipt.status === 200 && ownReceipt.data?.length === 1
      && receipt(ownReceipt.data[0].result) && ownReceipt.data[0].result.revision === 2,
    'Ordinary owner JWT sees one minimal receipt for replayed adapter attempt');

    const stale = prepare(editorAdapter, committed.data, 1);
    const conflict = await send(editorAdapter, stale);
    verify(!conflict.ok && conflict.code === 'revision-conflict' && conflict.conflict === true
      && conflict.outcome === 'rejected' && conflict.revision === undefined, 'Adapter maps real stale revision to conflict without confirmation');
    verify(probe.sentBodies(stale.operationId).length === 1, 'Conflict does not trigger a new operation or retry');
    const edit = structuredClone(committed.data);
    edit.shifts['2027-01-06'] = [{ id: 'editor-entry', typeId: 'M', kind: 'all-day' }];
    verify(confirmed(editorAdapter, await send(editorAdapter, prepare(editorAdapter, edit, 2)), 3), 'Editor adapter is authorized by server');
    const afterEditor = await editorAdapter.loadCalendarState(target);
    verify(afterEditor.ok && afterEditor.data?.revision === 3 && afterEditor.data.calendar.revision === 3
      && afterEditor.data.shifts['2027-01-06'][0].id === 'editor-entry', 'Editor save and reload agree on data and revision');
    const viewerAdapter = byRole.get('viewer'), strangerAdapter = byRole.get('stranger');
    const viewerRead = await viewerAdapter.loadCalendarState(target);
    const strangerRead = await strangerAdapter.loadCalendarState(target);
    verify(viewerRead.ok && viewerRead.data?.revision === 3, 'Reader adapter may read shared snapshot');
    verify(strangerRead.ok && strangerRead.data === null, 'Stranger adapter cannot read shared snapshot');
    for (const user of [viewer, stranger]) {
      const adapter = byRole.get(user.role);
      const rejected = await send(adapter, prepare(adapter, afterEditor.data, 3));
      verify(!rejected.ok && rejected.code === 'calendar-unavailable' && rejected.outcome === 'rejected'
        && rejected.revision === undefined, `${user.role} adapter save denied by real RPC`);
    }
    const unchanged = await ownerAdapter.loadCalendarState(target);
    verify(unchanged.ok && JSON.stringify(unchanged.data) === JSON.stringify(afterEditor.data), 'Conflict and unauthorized adapter writes leave server snapshot unchanged');

    const switching = makeAdapter();
    verify((await switching.setSession({ accessToken: owner.token, userId: owner.id })).ok, 'Switching adapter verifies initial owner');
    const switchingProposal = structuredClone(unchanged.data);
    switchingProposal.shifts['2027-01-08'] = [{ id: 'before-switch', typeId: 'M', kind: 'all-day' }];
    const oldHandle = prepare(switching, switchingProposal, 3);
    const gate = probe.holdResponseFor(oldHandle.operationId);
    const oldWrite = send(switching, oldHandle);
    try {
      const ready = await Promise.race([gate.ready, oldWrite.then(() => ({ ok: false }))]);
      verify(ready.ok && ready.revision === 4, 'Real commit completed before delayed delivery and account switch');
      verify((await switching.setSession({ accessToken: stranger.token, userId: stranger.id })).ok, 'Account switch verifies other real Auth identity');
      const staleResult = await oldWrite;
      verify(!staleResult.ok && staleResult.code === 'stale-request' && staleResult.data === undefined
        && staleResult.revision === undefined && !switching.isCurrent(staleResult), 'Committed late owner result cannot publish in stranger context');
      const rejected = await switching.saveCalendarState(oldHandle);
      verify(!rejected.ok && rejected.code === 'invalid-save-attempt'
        && probe.sentBodies(oldHandle.operationId).length === 1, 'Old handle cannot send owner payload with another JWT');
    } finally { gate.release(); }
    await gate.finished;
    const newContextRead = await switching.loadCalendarState(target);
    verify(newContextRead.ok && newContextRead.data === null && switching.getContext()?.userId === stranger.id,
      'Late response does not replace stranger context or expose owner snapshot');
    verify((await switching.setSession({ accessToken: owner.token, userId: owner.id })).ok, 'Switching back verifies owner anew');
    verify((await switching.saveCalendarState(oldHandle)).code === 'invalid-save-attempt', 'Returning to owner does not revive invalidated handle');
    const final = await ownerAdapter.loadCalendarState(target);
    verify(final.ok && final.data?.revision === 4 && final.data.calendar.revision === 4
      && final.data.shifts['2027-01-08'][0].id === 'before-switch', 'Context invalidation did not pretend to undo committed server write');
  } finally {
    probe.releaseAll();
    await Promise.allSettled(adapters.map(adapter => adapter.setSession(null)));
    await Promise.allSettled(writes);
    await probe.close();
    await sql(`begin; select id from public.calendars where id='${target}' for update;
      delete from public.operation_receipts where calendar_id='${target}';
      delete from public.shifts where calendar_id='${target}';
      delete from public.shift_types where calendar_id='${target}';
      delete from public.calendar_members where calendar_id='${target}';
      delete from public.calendars where id='${target}'; commit; select true as save_adapter_fixture_removed;`);
    const absent = await sql(`select (
      (select count(*) from public.calendars where id='${target}') +
      (select count(*) from public.operation_receipts where calendar_id='${target}') +
      (select count(*) from public.shifts where calendar_id='${target}') +
      (select count(*) from public.shift_types where calendar_id='${target}') +
      (select count(*) from public.calendar_members where calendar_id='${target}'))::int as remaining`, true);
    verify(absent[0]?.remaining === 0, 'Save-adapter calendar, shifts, types, members and receipts absent after cleanup');
  }
}
