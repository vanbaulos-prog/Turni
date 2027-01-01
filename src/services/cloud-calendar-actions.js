const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const fail = (code, outcome = 'not-sent') => ({ ok: false, backend: 'supabase', code, outcome });

/** Ordinary-session capabilities. Immutable in-memory handles, never persisted. */
export function createCloudCalendarActions({ url, publishableKey, fetch: fetchRequest = globalThis.fetch,
  getAccess, getContext, isContextCurrent, listCalendars, loadCalendarState,
  createOperationId = () => globalThis.crypto.randomUUID(), timeoutMs = 25000 }) {
  let epoch = 0, entries = new WeakMap(), pending = null;
  const issued = new Set(), results = new WeakMap(), requests = new Set();
  const active = entry => entry.epoch === epoch && isContextCurrent(entry.context);
  const stale = () => fail('stale-request', 'uncertain');
  function invalidate() {
    epoch++; entries = new WeakMap(); pending = null;
    for (const request of requests) request.cancel();
  }
  async function request(path, body, context) {
    const access = getAccess();
    if (!access || access.userId !== context.userId || !isContextCurrent(context)) return fail('session-required');
    const controller = new AbortController(); let timer, cancel;
    const cancelled = new Promise(resolve => { cancel = () => { controller.abort(); resolve(stale()); }; });
    const task = { cancel }; requests.add(task);
    try {
      return await Promise.race([
        Promise.resolve().then(() => fetchRequest(new URL('/rest/v1/rpc/' + path, url).href, {
          method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
          headers: { apikey: publishableKey, Authorization: 'Bearer ' + access.accessToken, 'Content-Type': 'application/json' }, body
        })).then(async response => ({ response, data: await response.json() })).catch(() => fail('response-uncertain','uncertain')),
        cancelled,
        new Promise(resolve => { timer = setTimeout(() => { controller.abort(); resolve(fail('response-uncertain','uncertain')); }, timeoutMs); })
      ]);
    } finally { clearTimeout(timer); requests.delete(task); }
  }
  async function capabilities() {
    const context = getContext(), ticket = epoch;
    if (!context) return fail('session-required');
    const result = await request('calendar_action_capabilities','{}',context);
    if (ticket !== epoch || !isContextCurrent(context)) return stale();
    // Rename 006 is already deployed. Delete is opt-in only after 017 is reachable.
    if (result.response?.status === 404 && result.data?.code === 'PGRST202')
      return { ok: true, context, rename: true, delete: false };
    if (!result.response?.ok || result.data?.rename !== true) return fail('calendar-action-unavailable');
    return { ok: true, context, rename: true, delete: result.data?.delete === true };
  }
  function prepare(input) {
    const context = getContext();
    if (!context) return fail('session-required');
    if (pending) return fail('calendar-action-pending');
    const { kind, calendarId, expectedRevision, name, activeCalendarId = null } = input ?? {};
    if (!['rename','delete'].includes(kind) || !uuid(calendarId) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0
      || (kind === 'rename' && (typeof name !== 'string' || !name.trim() || [...name.trim()].length > 60))) return fail('invalid-calendar-action');
    let operationId; try { operationId = createOperationId(); } catch { return fail('operation-id-unavailable'); }
    if (!uuid(operationId)) return fail('operation-id-unavailable');
    operationId = operationId.toLowerCase();
    if (issued.has(operationId)) return fail('operation-id-unavailable');
    issued.add(operationId);
    const attempt = Object.freeze({ operationId, calendarId, kind, expectedRevision });
    const payload = { p_operation_id: operationId, p_calendar_id: calendarId, p_expected_revision: expectedRevision };
    if (kind === 'rename') payload.p_name = name.trim();
    entries.set(attempt,{ context, epoch, body: JSON.stringify(payload), activeCalendarId, sent: false, uncertain: false, receipt: null, task: null });
    return { ok: true, context, attempt };
  }
  function publish(attempt, entry, refresh, data) {
    const result = Object.freeze({ ok: true, backend: 'supabase', outcome: 'confirmed', context: entry.context,
      ...attempt, receipt: entry.receipt, revision: entry.receipt.revision, refresh, ...(data ? { data } : {}) });
    results.set(result, entry); return result;
  }
  async function read(attempt) {
    const entry = entries.get(attempt);
    if (!entry || !active(entry)) return stale();
    if (!entry.receipt) return fail('confirmation-required');
    try {
      const catalog = await listCalendars();
      if (!active(entry)) return stale();
      if (!catalog.ok) return publish(attempt,entry,{ok:false,code:catalog.code});
      if (attempt.kind === 'delete' && catalog.data.some(row => row.id === attempt.calendarId))
        return publish(attempt,entry,{ok:false,code:'catalog-snapshot-changed'});
      const preferred = attempt.kind === 'rename' ? attempt.calendarId : entry.activeCalendarId;
      const selected = catalog.data.find(row => row.id === preferred)
        ?? (attempt.kind === 'delete' && entry.activeCalendarId !== null ? catalog.data[0] : null);
      if (!selected && attempt.kind === 'rename') return publish(attempt,entry,{ok:false,code:'calendar-unavailable'});
      let snapshot = null;
      if (selected) {
        const loaded = await loadCalendarState(selected.id);
        if (!active(entry)) return stale();
        if (!loaded.ok || !loaded.data || loaded.data.revision !== selected.revision || loaded.data.calendar.name !== selected.name)
          return publish(attempt,entry,{ok:false,code:'catalog-snapshot-changed'});
        snapshot = loaded.data;
      }
      // Recheck catalog/role/revision after the separate snapshot RPC. A moving
      // catalog is read recovery, never a reason to resend the committed action.
      const fence = await listCalendars();
      if (!active(entry)) return stale();
      if (!fence.ok || JSON.stringify(fence.data) !== JSON.stringify(catalog.data))
        return publish(attempt,entry,{ok:false,code:'catalog-snapshot-changed'});
      return publish(attempt,entry,{ok:true},{ catalog: fence.data, snapshot });
    } catch { return active(entry) ? publish(attempt,entry,{ok:false,code:'read-failed'}) : stale(); }
  }
  function run(attempt, method) {
    const entry = entries.get(attempt);
    if (!entry || !active(entry)) return Promise.resolve(stale());
    if (entry.task) return entry.task;
    if (method === 'read' && !entry.receipt) return Promise.resolve(fail('confirmation-required'));
    if (!entry.receipt && method === 'send' && entry.sent) return Promise.resolve(fail('replay-required'));
    if (!entry.receipt && method === 'replay' && !entry.sent) return Promise.resolve(fail('attempt-not-sent'));
    if (pending && pending !== entry) return Promise.resolve(fail('calendar-action-pending'));
    pending = entry;
    const task = (async () => {
      if (entry.receipt) return read(attempt); // Read recovery must never resend a confirmed mutation.
      const wasUncertain = entry.uncertain; entry.sent = true;
      const result = await request(attempt.kind + '_calendar',entry.body,entry.context);
      if (!active(entry)) return stale();
      const { response, data } = result;
      const expectedKeys = attempt.kind === 'rename' ? 'changed,ok,revision' : 'ok,revision';
      if (response?.ok && data?.ok === true && Object.keys(data).sort().join(',') === expectedKeys
        && Number.isSafeInteger(data.revision) && (attempt.kind === 'rename' ? typeof data.changed === 'boolean'
          && data.revision === attempt.expectedRevision + (data.changed ? 1 : 0) : data.revision === attempt.expectedRevision + 1)) {
        entry.receipt = Object.freeze({ ...data }); entry.uncertain = false; return read(attempt);
      }
      const rejected = response && !response.ok && response.status < 500 && response.status !== 429
        && ((response.status === 409 && data?.code === 'PT409') || (response.status === 403 && data?.code === '42501')
          || (response.status === 400 && ['22023','22003'].includes(data?.code)));
      if (rejected && !wasUncertain) return fail(['calendar-revision-conflict','calendar-name-conflict','operation-id-reused',
        'calendar-unavailable','session-required','invalid-rename-input','invalid-delete-input','invalid-calendar-name','calendar-revision-exhausted']
        .includes(data.message) ? data.message : 'calendar-action-rejected','rejected');
      entry.uncertain = true; return fail('response-uncertain','uncertain');
    })().finally(() => { entry.task = null; if (pending === entry && !entry.uncertain && !entry.receipt) pending = null; });
    entry.task = task; return task;
  }
  function release(attempt) {
    const entry = entries.get(attempt);
    if (entry?.receipt && !entry.task) { if (pending === entry) pending = null; entries.delete(attempt); }
  }
  return Object.freeze({ prepareCalendarAction: prepare, calendarActionCapabilities: capabilities, invalidateCalendarActions: invalidate,
    sendCalendarAction: attempt => run(attempt,'send'), replayCalendarAction: attempt => run(attempt,'replay'),
    readCalendarAction: attempt => run(attempt,'read'), releaseCalendarAction: release,
    isCurrent: result => !!results.get(result) && active(results.get(result)) });
}
