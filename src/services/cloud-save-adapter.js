import { createCloudReadAdapter } from './cloud-read-adapter.js';
import { getShiftInterval } from './shift-utils.js';
import { isUsableTypeRecord, normalizeTypeCode } from './type-utils.js';

const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const plain = value => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const fail = (code, outcome = 'not-sent', extra = {}) => ({ ok: false, backend: 'supabase', code, outcome, ...extra });
const ownValue = (object, key) => {
  const d = Object.getOwnPropertyDescriptor(object, key);
  if (!d || !('value' in d) || !d.enumerable) throw new TypeError('Invalid data field');
  return d.value;
};
function copyFields(value, allowed) {
  if (!plain(value)) throw new TypeError('Invalid data record');
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !allowed.includes(key)) throw new TypeError('Unmapped field');
    result[key] = ownValue(value, key);
  }
  return result;
}
function arrayValues(value) {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1) throw new TypeError('Invalid array');
  const result = [];
  for (let i = 0; i < value.length; i++) result.push(ownValue(value, String(i)));
  return result;
}
function civilDate(value) {
  return typeof value === 'string' && value.length === 10 && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)
    && !value.startsWith('0000-') && getShiftInterval(value, { kind: 'all-day' }).valid;
}
// Select the persistence fields, not application/UI state. Preserve string values,
// omission/null and array order; never trim, infer endDate or silently drop extras.
function canonicalState(state) {
  if (!plain(state)) throw new TypeError('Invalid state');
  const ids = new Set(), codes = new Set(), shiftsIds = new Set();
  const shiftTypes = arrayValues(ownValue(state, 'shiftTypes')).map(value => {
    const type = copyFields(value, ['id', 'code', 'description', 'color', 'archived']);
    if (!isUsableTypeRecord(type) || type.color.length !== 7 || ids.has(type.id)) throw new TypeError('Invalid type');
    ids.add(type.id);
    const code = normalizeTypeCode(type.code);
    if (type.archived !== true && codes.has(code)) throw new TypeError('Duplicate code');
    if (type.archived !== true) codes.add(code);
    const result = { id: type.id, code: type.code, description: type.description, color: type.color };
    if (Object.hasOwn(type, 'archived')) result.archived = type.archived;
    return result;
  });
  const source = ownValue(state, 'shifts');
  if (!plain(source) || Reflect.ownKeys(source).some(key => typeof key !== 'string')) throw new TypeError('Invalid shifts');
  const shifts = Object.create(null);
  for (const day of Reflect.ownKeys(source).sort()) {
    if (!civilDate(day)) throw new TypeError('Invalid date');
    shifts[day] = arrayValues(ownValue(source, day)).map(value => {
      const entry = copyFields(value, ['id', 'typeId', 'kind', 'startTime', 'endTime', 'endDate']);
      if (typeof entry.id !== 'string' || !entry.id.trim() || shiftsIds.has(entry.id) || !ids.has(entry.typeId)) {
        throw new TypeError('Invalid shift identity');
      }
      shiftsIds.add(entry.id);
      if (entry.kind === 'all-day') {
        if (['startTime', 'endTime', 'endDate'].some(k => Object.hasOwn(entry, k) && entry[k] !== null)) throw new TypeError('Unexpected time');
      } else if (entry.kind === 'timed') {
        if (['startTime', 'endTime'].some(k => typeof entry[k] !== 'string' || entry[k].length !== 5)
          || (Object.hasOwn(entry, 'endDate') && !civilDate(entry.endDate))) throw new TypeError('Invalid time');
      } else throw new TypeError('Invalid kind');
      const interval = getShiftInterval(day, entry);
      if (!interval.valid || (entry.kind === 'timed' && !civilDate(interval.endDate))) throw new TypeError('Invalid interval');
      const result = { id: entry.id, typeId: entry.typeId, kind: entry.kind };
      for (const key of ['startTime', 'endTime', 'endDate']) if (Object.hasOwn(entry, key)) result[key] = entry[key];
      return result;
    });
  }
  return { shiftTypes, shifts };
}

/** Explicit save extension, also composed by the verified application provider.
 * Explicit prepare -> save(handle) -> replay(handle). Attempts live in memory only.
 * Same verified user can reauthenticate and explicitly replay with a fresh JWT;
 * logout, invalidate or switching user destroys handles. No automatic retry.
 */
export function createCloudSaveAdapter(options) {
  const { url, publishableKey, fetch: fetchRequest = globalThis.fetch, timeoutMs = 25000,
    createOperationId: createId = () => globalThis.crypto.randomUUID() } = options;
  const reader = createCloudReadAdapter({ url, publishableKey, fetch: fetchRequest, timeoutMs });
  const endpoint = new URL(url).origin;
  let actor = null, boundUser = null, epoch = 0, linking = false;
  let attempts = new WeakMap();
  const slots = new Map(), latest = new Map(), pending = new Set(), issuedIds = new Set();
  const context = () => {
    const c = reader.getContext();
    return actor && c?.userId === actor.userId && c.generation === actor.generation ? c : null;
  };
  const clearAttempts = () => { attempts = new WeakMap(); slots.clear(); latest.clear(); };
  function suspend() {
    epoch++;
    actor = null;
    for (const task of pending) task.cancel();
  }
  async function setSession(next) {
    suspend();
    const ticket = epoch;
    linking = next !== null;
    if (next === null || (next?.userId && boundUser && next.userId !== boundUser)) {
      clearAttempts(); boundUser = null;
    }
    const result = await reader.setSession(next);
    if (ticket !== epoch) return fail('stale-request');
    linking = false;
    if (!result.ok || !reader.isCurrent(result)) return result;
    if (boundUser && boundUser !== result.context.userId) clearAttempts();
    boundUser = result.context.userId;
    actor = { userId: boundUser, accessToken: next.accessToken, generation: result.context.generation };
    return result;
  }
  function invalidate() {
    const previous = actor;
    suspend(); linking = false; clearAttempts();
    const c = reader.invalidate();
    actor = previous && c ? { ...previous, generation: c.generation } : null;
    boundUser = actor?.userId ?? null;
    return context();
  }
  const missing = () => fail(linking ? 'session-pending' : 'session-required');
  function prepareSaveAttempt(calendarId, state, expectedRevision) {
    const c = context();
    if (!c) return missing();
    if (!uuid(calendarId)) return fail('invalid-calendar-id');
    calendarId = calendarId.toLowerCase(); // UUID transport identity, not a shift/type ID.
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) return fail('invalid-revision');
    if (slots.has(calendarId)) return fail('save-outcome-pending', 'not-sent');
    let data, operationId;
    try { data = canonicalState(state); } catch { return fail('invalid-snapshot'); }
    try { operationId = createId(); } catch { return fail('operation-id-unavailable'); }
    if (!uuid(operationId)) return fail('operation-id-unavailable');
    operationId = operationId.toLowerCase();
    if (issuedIds.has(operationId)) return fail('operation-id-unavailable');
    issuedIds.add(operationId);
    const handle = Object.freeze({ operationId, calendarId, expectedRevision });
    const body = JSON.stringify({ p_operation_id: operationId, p_calendar_id: calendarId,
      p_expected_revision: expectedRevision, p_shift_types: data.shiftTypes, p_shifts: data.shifts });
    attempts.set(handle, { handle, userId: c.userId, body, sent: false, uncertain: false, confirmation: null, inFlight: null });
    return { ok: true, backend: 'supabase', context: c, outcome: 'prepared', attempt: handle };
  }
  function saveCalendarState(handle) {
    const c = context();
    if (!c) return Promise.resolve(missing());
    const entry = handle && attempts.get(handle);
    if (!entry || entry.userId !== c.userId) return Promise.resolve(fail('invalid-save-attempt'));
    if (entry.inFlight) return entry.inFlight;
    const confirmed = revision => ({ ok: true, backend: 'supabase', context: c,
      operationId: handle.operationId, calendarId: handle.calendarId, outcome: 'confirmed', revision, data: { ok: true, revision } });
    if (entry.confirmation !== null) return Promise.resolve(confirmed(entry.confirmation));
    if (slots.has(handle.calendarId) && slots.get(handle.calendarId) !== entry) return Promise.resolve(fail('save-outcome-pending'));
    const requestEpoch = epoch, accessToken = actor.accessToken;
    const controller = new AbortController();
    const current = () => requestEpoch === epoch && context()?.generation === c.generation && context()?.userId === c.userId;
    const uncertain = code => fail(code, 'uncertain', { retryable: true, replayRequired: true });
    const stale = () => fail('stale-request', 'uncertain', { retryable: false, replayRequired: true });
    let cancel;
    const cancelled = new Promise(resolve => { cancel = () => { controller.abort(); resolve(stale()); }; });
    const task = { cancel };
    let timer;
    const deadline = new Promise(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(uncertain('response-uncertain')); }, timeoutMs);
    });
    entry.sent = true;
    slots.set(handle.calendarId, entry);
    latest.set(handle.calendarId, handle.operationId);
    pending.add(task);
    const operation = (async () => {
      try {
        const response = await fetchRequest(endpoint + '/rest/v1/rpc/save_calendar_snapshot', {
          method: 'POST', headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json' }, body: entry.body, signal: controller.signal,
          credentials: 'omit', cache: 'no-store', redirect: 'error'
        });
        if (!current() || controller.signal.aborted) return stale();
        if (response.status === 401) return fail('session-invalid', entry.uncertain ? 'uncertain' : 'rejected',
          { retryable: true, replayRequired: entry.uncertain });
        if (response.status >= 500 || response.status === 429) return uncertain('response-uncertain');
        let data;
        try { data = await response.json(); } catch { return uncertain('invalid-response'); }
        if (!current() || controller.signal.aborted) return stale();
        if (response.ok) {
          if (!plain(data) || data.ok !== true || data.revision !== handle.expectedRevision + 1
            || !Number.isSafeInteger(data.revision) || Object.keys(data).sort().join(',') !== 'ok,revision') return uncertain('invalid-response');
          return confirmed(data.revision);
        }
        if (data?.code === 'PT409' && response.status === 409) {
          if (data.message === 'calendar-revision-conflict') return fail('revision-conflict', 'rejected', { conflict: true });
          if (data.message === 'operation-id-reused') return fail('operation-id-reused', 'rejected');
        }
        if (data?.code === '42501' && response.status === 403) return fail('calendar-unavailable', 'rejected');
        if (response.status === 400 && ['22023', '22003', 'P0001'].includes(data?.code)) {
          return fail(data.code === '22003' ? 'revision-exhausted' : 'request-rejected', 'rejected');
        }
        if (data?.code === '40001') return fail('transaction-rejected', 'rejected', { retryable: true });
        return uncertain('invalid-response');
      } catch { return uncertain('response-uncertain'); }
    })();
    const delivered = Promise.race([operation, deadline, cancelled]).then(result => {
      if (!current()) result = stale();
      if (attempts.get(handle) === entry) {
        entry.uncertain = result.outcome === 'uncertain';
        if (result.ok) entry.confirmation = result.revision;
        if (result.outcome !== 'uncertain' && slots.get(handle.calendarId) === entry) slots.delete(handle.calendarId);
      }
      if (result.code === 'session-invalid' && current()) {
        suspend(); reader.setSession(null);
      }
      return { ...result, operationId: handle.operationId, calendarId: handle.calendarId };
    }).finally(() => {
      clearTimeout(timer); pending.delete(task);
      if (entry.inFlight === delivered) entry.inFlight = null;
    });
    entry.inFlight = delivered;
    return delivered;
  }
  function replaySaveAttempt(handle) {
    const entry = handle && attempts.get(handle);
    if (!entry?.sent) return Promise.resolve(fail('attempt-not-sent'));
    return saveCalendarState(handle);
  }
  async function read(method, ...args) {
    if (!context()) return missing();
    const result = await reader[method](...args);
    if (!reader.getContext()) suspend();
    return result;
  }
  return Object.freeze({ setSession, invalidate, getContext: context,
    isCurrent: result => !!context() && reader.isCurrent(result)
      && (!result.operationId || latest.get(result.calendarId) === result.operationId),
    prepareSaveAttempt, saveCalendarState, replaySaveAttempt,
    listCalendars: () => read('listCalendars'), loadCalendarState: id => read('loadCalendarState', id) });
}
