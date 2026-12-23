import { getShiftInterval } from './shift-utils.js';
import { isUsableTypeRecord } from './type-utils.js';

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && uuidPattern.test(value);
const validRevision = value => Number.isSafeInteger(value) && value >= 0;
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

function validCatalog(data, userId) {
  if (!Array.isArray(data)) return false;
  const ids = new Set();
  return data.every(calendar => {
    if (!record(calendar) || !validId(calendar.id) || ids.has(calendar.id)
      || !nonempty(calendar.name) || [...calendar.name].length > 60 || !validId(calendar.ownerId)
      || (calendar.ownerDisplayName !== null && !nonempty(calendar.ownerDisplayName))
      || !['owner', 'editor', 'viewer'].includes(calendar.role) || !validRevision(calendar.revision)
      || ((calendar.ownerId === userId) !== (calendar.role === 'owner'))) return false;
    ids.add(calendar.id);
    return true;
  });
}

function validSnapshot(data, calendarId) {
  if (!record(data) || !record(data.calendar) || data.calendar.id !== calendarId
    || !nonempty(data.calendar.name) || !validId(data.calendar.originId)
    || !validRevision(data.revision) || data.calendar.revision !== data.revision
    || !record(data.shifts) || !Array.isArray(data.shiftTypes)) return false;
  const typeIds = new Set();
  for (const type of data.shiftTypes) {
    if (!isUsableTypeRecord(type) || typeIds.has(type.id)) return false;
    typeIds.add(type.id);
  }
  const shiftIds = new Set();
  for (const [day, entries] of Object.entries(data.shifts)) {
    if (!getShiftInterval(day, { kind: 'all-day' }).valid || !Array.isArray(entries)) return false;
    for (const entry of entries) {
      if (!record(entry) || !nonempty(entry.id) || shiftIds.has(entry.id) || !typeIds.has(entry.typeId)
        || !getShiftInterval(day, entry).valid
        || (entry.kind === 'all-day' && ['startTime', 'endTime', 'endDate'].some(key => key in entry))) return false;
      shiftIds.add(entry.id);
    }
  }
  return true;
}

const failure = (code, retryable = false) => ({ ok: false, backend: 'supabase', code, retryable });

/**
 * Isolated read-only adapter. No default provider or UI registration occurs here.
 * setSession verifies the supplied access token with Auth before enabling reads.
 * Results contain { ok, backend, context, data }; failures contain no response data.
 * Consumers must use isCurrent(result) immediately before publishing a result.
 */
export function createCloudReadAdapter({ url, publishableKey, fetch: fetchRequest = globalThis.fetch, timeoutMs = 25000 }) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password
    || endpoint.pathname !== '/' || endpoint.search || endpoint.hash
    || typeof publishableKey !== 'string' || !publishableKey.startsWith('sb_publishable_')
    || typeof fetchRequest !== 'function' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('Invalid cloud read adapter configuration. A public HTTPS origin and publishable key are required.');
  }
  let generation = 0;
  let session = null;
  const requests = new Map();

  function getContext() {
    return session ? Object.freeze({ userId: session.userId, generation }) : null;
  }

  function invalidate() {
    generation++;
    for (const request of requests.values()) request.controller.abort();
    requests.clear();
    return getContext();
  }

  function isCurrent(result) {
    return result?.ok === true && session !== null && result.context?.generation === generation
      && result.context?.userId === session.userId;
  }

  async function run(slot, operation) {
    requests.get(slot)?.controller.abort();
    const request = { generation, controller: new AbortController() };
    requests.set(slot, request);
    const current = () => generation === request.generation && requests.get(slot) === request;
    const timer = setTimeout(() => request.controller.abort(), timeoutMs);
    async function read(path, accessToken, body) {
      let response;
      try {
        response = await fetchRequest(endpoint.origin + path, {
          method: body === undefined ? 'GET' : 'POST',
          headers: { apikey: publishableKey, Authorization: `Bearer ${accessToken}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: request.controller.signal, redirect: 'error', cache: 'no-store', credentials: 'omit'
        });
      } catch {
        throw failure('network-error', true);
      }
      if (!current()) throw failure('stale-request');
      if (request.controller.signal.aborted) throw failure('network-error', true);
      if (response.status === 401) throw failure('session-invalid');
      if (response.status === 403) throw failure('forbidden');
      if (!response.ok) throw failure('request-failed', response.status >= 500 || response.status === 429);
      let data;
      try { data = await response.json(); } catch (error) {
        if (request.controller.signal.aborted || error instanceof TypeError || error?.name === 'AbortError') {
          throw failure('network-error', true);
        }
        throw failure('invalid-response');
      }
      if (!current()) throw failure('stale-request');
      if (request.controller.signal.aborted) throw failure('network-error', true);
      return data;
    }
    try {
      const ensureCurrent = () => { if (!current()) throw failure('stale-request'); };
      const data = await operation(read, ensureCurrent);
      if (!current()) return failure('stale-request');
      return { ok: true, backend: 'supabase', context: getContext(), data };
    } catch (error) {
      if (!current()) return failure('stale-request');
      if (error?.code === 'session-invalid') {
        session = null;
        invalidate();
      }
      return error?.backend === 'supabase' && error.ok === false ? error : failure('invalid-response');
    } finally {
      clearTimeout(timer);
      if (requests.get(slot) === request) requests.delete(slot);
    }
  }

  async function setSession(next) {
    session = null;
    invalidate();
    if (next === null) return { ok: true, backend: 'supabase', context: null, data: null };
    if (!record(next) || !nonempty(next.accessToken) || /^(sb_secret_|sbp_)/.test(next.accessToken)) {
      return failure('session-invalid');
    }
    const { accessToken, userId } = next;
    return run('session', async (read, ensureCurrent) => {
      const user = await read('/auth/v1/user', accessToken);
      ensureCurrent();
      if (!record(user) || !validId(user.id) || user.role !== 'authenticated'
        || (userId !== undefined && userId !== user.id)) throw failure('session-invalid');
      session = { userId: user.id, accessToken };
      return { userId: user.id };
    });
  }

  function readSession() {
    return session ? null : failure(requests.has('session') ? 'session-pending' : 'session-required');
  }

  async function listCalendars() {
    const missing = readSession();
    if (missing) return missing;
    const actor = session;
    return run('catalog', async read => {
      const data = await read('/rest/v1/rpc/read_calendar_catalog', actor.accessToken, {});
      if (!validCatalog(data, actor.userId)) throw failure('invalid-response');
      return data;
    });
  }

  async function loadCalendarState(calendarId) {
    const missing = readSession();
    if (missing) return missing;
    if (!validId(calendarId)) return failure('invalid-calendar-id');
    const actor = session;
    return run('snapshot', async read => {
      const data = await read('/rest/v1/rpc/read_calendar_snapshot', actor.accessToken, { calendar: calendarId });
      if (data !== null && !validSnapshot(data, calendarId)) throw failure('invalid-response');
      return data;
    });
  }

  return Object.freeze({ setSession, getContext, invalidate, isCurrent, listCalendars, loadCalendarState });
}
