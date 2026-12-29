import { createCloudReadAdapter } from './cloud-read-adapter.js';
import { isUsableTypeRecord, normalizeTypeCode } from './type-utils.js';

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const plain = value => value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const fail = (code, outcome = 'not-sent', extra = {}) => ({ ok: false, backend: 'supabase', code, outcome, ...extra });
function fields(value, allowed) {
  if (!plain(value)) throw new TypeError('Invalid data record');
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !allowed.includes(key) || !descriptor?.enumerable || !('value' in descriptor)) throw new TypeError('Invalid data field');
    result[key] = descriptor.value;
  }
  return result;
}
function creationPayload(input) {
  const data = fields(input, ['name', 'shiftTypes']);
  if (typeof data.name !== 'string') throw new TypeError('Invalid name');
  const name = data.name.trim();
  if (!name || [...name].length > 60) throw new TypeError('Invalid name');
  const source = Object.hasOwn(data, 'shiftTypes') ? data.shiftTypes : [];
  if (!Array.isArray(source) || Reflect.ownKeys(source).length !== source.length + 1) throw new TypeError('Invalid types');
  const ids = new Set(), codes = new Set(), shiftTypes = [];
  for (let index = 0; index < source.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(source, String(index));
    if (!descriptor?.enumerable || !('value' in descriptor)) throw new TypeError('Invalid types');
    const type = fields(descriptor.value, ['id', 'code', 'description', 'color', 'archived']);
    if (!isUsableTypeRecord(type) || type.color.length !== 7 || ids.has(type.id)) throw new TypeError('Invalid type');
    ids.add(type.id);
    const code = normalizeTypeCode(type.code);
    if (type.archived !== true && codes.has(code)) throw new TypeError('Duplicate code');
    if (type.archived !== true) codes.add(code);
    const record = { id: type.id, code: type.code, description: type.description, color: type.color };
    if (Object.hasOwn(type, 'archived')) record.archived = type.archived;
    shiftTypes.push(record);
  }
  return { name, shiftTypes };
}

/** Isolated ordinary-JWT creation extension. No bootstrap, router, UI or storage.
 * One immutable in-memory attempt; uncertain delivery requires explicit replay.
 * Same-user reauthentication can replay; logout/other account destroys handles.
 */
export function createCloudCreateAdapter(options) {
  const { url, publishableKey, fetch: fetchRequest = globalThis.fetch, timeoutMs = 25000,
    createOperationId = () => globalThis.crypto.randomUUID() } = options;
  const reader = createCloudReadAdapter({ url, publishableKey, fetch: fetchRequest, timeoutMs });
  const endpoint = new URL(url).origin;
  let epoch = 0, actor = null, knownUser = null, linking = false;
  let viewGeneration = 0;
  let attempts = new WeakMap(), pendingAttempt = null;
  const results = new WeakMap(), tasks = new Set(), issued = new Set();
  function getContext() {
    const context = reader.getContext();
    return actor && context?.userId === actor.userId && context.generation === actor.generation ? context : null;
  }
  const stale = (sent = true) => fail('stale-request', sent ? 'uncertain' : 'not-sent', sent ? { replayRequired: true } : {});
  function suspend() {
    epoch++; actor = null;
    for (const task of [...tasks]) task.cancel();
  }
  function reset() { attempts = new WeakMap(); pendingAttempt = null; }
  function bounded(work, fallback, ticket = epoch) {
    const controller = new AbortController(); let resolveCancel;
    const cancelled = new Promise(resolve => { resolveCancel = resolve; });
    const task = { cancel: () => { controller.abort(); resolveCancel(stale()); } };
    tasks.add(task);
    let timer;
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(fallback); }, timeoutMs);
    });
    const operation = Promise.resolve().then(() => ticket === epoch ? work(controller.signal) : stale())
      .catch(() => fallback);
    return Promise.race([operation, cancelled, deadline]).finally(() => { clearTimeout(timer); tasks.delete(task); });
  }
  async function setSession(next) {
    const supplied = next === null ? null : { accessToken: next?.accessToken, userId: next?.userId };
    suspend(); const ticket = epoch; linking = supplied !== null;
    if (supplied === null || (supplied.userId && knownUser && supplied.userId !== knownUser)) { reset(); knownUser = null; }
    const result = await bounded(() => reader.setSession(supplied), fail('network-error'), ticket);
    if (ticket !== epoch) return stale(false);
    linking = false;
    if (supplied === null) return { ok: true, backend: 'supabase', context: null, data: null };
    if (!result.ok || !reader.isCurrent(result)) {
      // No verified context is exposed. Keep the private attempt for an explicit
      // later verification of the same user; logout/account change still erase it.
      reader.setSession(null); return fail(result.code ?? 'session-invalid');
    }
    if (knownUser && knownUser !== result.context.userId) reset();
    knownUser = result.context.userId;
    actor = { userId: knownUser, accessToken: supplied.accessToken, generation: result.context.generation };
    const verified = Object.freeze({ ok: true, backend: 'supabase', context: getContext() });
    results.set(verified, { epoch });
    return verified;
  }
  function invalidate() { suspend(); linking = false; reset(); knownUser = null; reader.setSession(null); }
  function missing() { return fail(linking ? 'session-pending' : 'session-required'); }
  function prepareCreateAttempt(input) {
    const context = getContext();
    if (!context) return missing();
    if (pendingAttempt) return fail('create-outcome-pending');
    let payload, operationId;
    try { payload = creationPayload(input); } catch { return fail('invalid-create-payload'); }
    try { operationId = createOperationId(); } catch { return fail('operation-id-unavailable'); }
    if (!uuid(operationId)) return fail('operation-id-unavailable');
    operationId = operationId.toLowerCase();
    if (issued.has(operationId)) return fail('operation-id-unavailable');
    issued.add(operationId);
    const attempt = Object.freeze({ operationId });
    const body = JSON.stringify({ p_operation_id: operationId, p_name: payload.name, p_shift_types: payload.shiftTypes });
    attempts.set(attempt, { operationId, userId: context.userId, body, sent: false, uncertain: false,
      receipt: null, inFlight: null, readTask: null });
    const prepared = Object.freeze({ ok: true, backend: 'supabase', outcome: 'prepared', context, attempt });
    results.set(prepared, { epoch });
    return prepared;
  }
  function entryFor(attempt) {
    const context = getContext(), entry = attempt && attempts.get(attempt);
    return context && entry?.userId === context.userId ? entry : null;
  }
  function publish(entry, context, ticket, view, refresh, data) {
    if (view !== viewGeneration) { refresh = { ok: false, code: 'stale-request' }; data = undefined; }
    const receipt = Object.freeze({ ...entry.receipt });
    const result = Object.freeze({ ok: true, backend: 'supabase', outcome: 'confirmed', context,
      operationId: entry.operationId, calendarId: receipt.calendarId, revision: 0, receipt,
      refresh: Object.freeze(refresh), ...(data ? { data: structuredClone(data) } : {}) });
    results.set(result, { epoch: ticket, view });
    return result;
  }
  function readCreatedCalendar(attempt) {
    if (!getContext()) return Promise.resolve(missing());
    const entry = entryFor(attempt);
    if (!entry) return Promise.resolve(fail('invalid-create-attempt'));
    if (!entry.receipt) return Promise.resolve(fail('create-confirmation-required'));
    if (entry.readTask) return entry.readTask;
    const ticket = epoch, view = ++viewGeneration, context = getContext();
    const current = () => ticket === epoch && reader.isCurrent({ ok: true, context }) && !!getContext() && attempts.get(attempt) === entry;
    const task = (async () => {
      const catalog = await bounded(() => reader.listCalendars(), fail('network-error'), ticket);
      if (!current()) return stale();
      if (view !== viewGeneration) return publish(entry, context, ticket, view, { ok: false, code: 'stale-request' });
      if (!catalog.ok) return publish(entry, context, ticket, view, { ok: false, code: catalog.code });
      const selected = catalog.data.find(row => row.id === entry.receipt.calendarId);
      if (!selected) return publish(entry, context, ticket, view, { ok: false, code: 'calendar-unavailable' });
      const snapshot = await bounded(() => reader.loadCalendarState(entry.receipt.calendarId), fail('network-error'), ticket);
      if (!current()) return stale();
      if (!snapshot.ok) return publish(entry, context, ticket, view, { ok: false, code: snapshot.code });
      if (!snapshot.data) return publish(entry, context, ticket, view, { ok: false, code: 'calendar-unavailable' });
      if (snapshot.data.revision !== selected.revision || snapshot.data.calendar.name !== selected.name) {
        return publish(entry, context, ticket, view, { ok: false, code: 'catalog-snapshot-changed' });
      }
      return publish(entry, context, ticket, view, { ok: true }, { catalog: catalog.data, snapshot: snapshot.data });
    })().finally(() => { if (entry.readTask === task) entry.readTask = null; });
    entry.readTask = task;
    return task;
  }
  function send(attempt, replay) {
    if (!getContext()) return Promise.resolve(missing());
    const entry = entryFor(attempt);
    if (!entry) return Promise.resolve(fail('invalid-create-attempt'));
    if (entry.inFlight) return entry.inFlight;
    if (entry.receipt) return readCreatedCalendar(attempt); // Never send RPC after confirmation.
    if (replay && !entry.sent) return Promise.resolve(fail('attempt-not-sent'));
    if (!replay && entry.sent) return Promise.resolve(fail('create-replay-required'));
    if (pendingAttempt && pendingAttempt !== entry) return Promise.resolve(fail('create-outcome-pending'));
    const ticket = epoch, context = getContext(), accessToken = actor.accessToken;
    const current = () => ticket === epoch && !!getContext() && reader.isCurrent({ ok: true, context }) && attempts.get(attempt) === entry;
    const uncertain = code => fail(code, 'uncertain', { replayRequired: true, retryable: true });
    const wasUncertain = entry.uncertain;
    entry.sent = true; pendingAttempt = entry;
    const task = bounded(async signal => {
      const response = await fetchRequest(endpoint + '/rest/v1/rpc/create_calendar', {
        method: 'POST', headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: entry.body, signal, credentials: 'omit', cache: 'no-store', redirect: 'error'
      });
      if (!current() || signal.aborted) return stale();
      if (response.status === 401) return fail('session-invalid', 'rejected');
      if (response.status >= 500 || response.status === 429) return uncertain('response-uncertain');
      let data;
      try { data = await response.json(); } catch { return uncertain('invalid-response'); }
      if (!current() || signal.aborted) return stale();
      if (response.ok) {
        if (!plain(data) || data.ok !== true || data.revision !== 0 || !uuid(data.calendarId)
          || Object.keys(data).sort().join(',') !== 'calendarId,ok,revision') return uncertain('invalid-response');
        return { ok: true, receipt: Object.freeze({ ok: true, calendarId: data.calendarId, revision: 0 }) };
      }
      if (response.status === 409 && data?.code === 'PT409' && ['calendar-name-conflict', 'operation-id-reused'].includes(data.message)) {
        return fail(data.message, 'rejected', { conflict: true });
      }
      if (response.status === 403 && data?.code === '42501') return fail('create-not-allowed', 'rejected');
      if (response.status === 400 && ['22023', 'P0001', '40001'].includes(data?.code)) return fail('request-rejected', 'rejected');
      return uncertain('invalid-response');
    }, uncertain('response-uncertain'), ticket).then(async result => {
      if (!current()) { entry.uncertain = true; return stale(); }
      if (result.ok) {
        // Receipt is stored before awaiting any subsequent read.
        entry.receipt = result.receipt; entry.uncertain = false;
        return readCreatedCalendar(attempt);
      }
      const delivered = wasUncertain || result.outcome === 'uncertain' ? uncertain(result.code) : result;
      entry.uncertain = delivered.outcome === 'uncertain';
      if (result.code === 'session-invalid') { suspend(); linking = false; reader.setSession(null); }
      return delivered;
    }).finally(() => {
      if (entry.inFlight === task) entry.inFlight = null;
      if (pendingAttempt === entry && !entry.uncertain) pendingAttempt = null;
    });
    entry.inFlight = task;
    return task;
  }
  return Object.freeze({ setSession, invalidate, getContext,
    isCurrent(result) {
      const known = result && results.get(result);
      return result?.ok === true && known?.epoch === epoch && (known.view === undefined || known.view === viewGeneration)
        && !!getContext() && reader.isCurrent(result);
    },
    prepareCreateAttempt, createCalendar: attempt => send(attempt, false),
    replayCreateAttempt: attempt => send(attempt, true), readCreatedCalendar });
}
