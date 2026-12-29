const reads = ['listCalendars', 'readExistingCalendarCatalog', 'loadCalendarState', 'readAllCalendarSnapshots'];
const mutations = ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState', 'ensureCalendarOriginId', 'importCalendarSnapshots', 'initializeCalendar'];

/**
 * Routes one operation to one backend, never falling back.
 * Backend transitions must use this router's transition method so that
 * pending local transactions cannot overlap a context change.
 * Direct context changes are detected but cannot undo committed writes.
 */
export function createPersistenceRouter({ applicationContext, local, cloud, cloudSaveAdapter = null }) {
  if (cloudSaveAdapter !== null && ['getContext', 'isCurrent', 'prepareSaveAttempt', 'saveCalendarState', 'replaySaveAttempt']
    .some(method => typeof cloudSaveAdapter?.[method] !== 'function')) throw new TypeError('invalid-cloud-save-adapter');
  let pending = 0;
  const error = code => Object.assign(new Error('Persistenza: ' + code), { code });
  // Explicit capability, deliberately separate from the legacy/UI mutation path.
  const attempts = new WeakMap(), confirmations = new WeakMap();
  const failure = (code, outcome = 'not-sent') => ({ ok: false, backend: 'supabase', code, outcome });
  const eligible = captured => captured?.backend === 'supabase'
    && ['owner', 'editor'].includes(captured.role) && !!captured.calendarId;
  const matching = entry => applicationContext.isCurrent(entry.context)
    && cloudSaveAdapter?.getContext()?.userId === entry.context.userId
    && cloudSaveAdapter.isCurrent({ ok: true, context: entry.adapterContext });

  function prepareSaveAttempt(calendarId, state, expectedRevision) {
    const captured = applicationContext.getContext();
    if (!cloudSaveAdapter) return failure('cloud-save-unavailable');
    if (!eligible(captured)) return failure('cloud-save-not-allowed');
    if (calendarId !== captured.calendarId) return failure('calendar-context-mismatch');
    if (cloudSaveAdapter.getContext()?.userId !== captured.userId) return failure('session-context-mismatch');
    const result = cloudSaveAdapter.prepareSaveAttempt(calendarId, state, expectedRevision);
    if (!result.ok) return result;
    const entry = { context: captured, adapterContext: result.context, handle: result.attempt, inFlight: null, sent: false };
    if (!matching(entry)) return failure('stale-request');
    // Expose an opaque router capability; no JWT, payload or mutable context.
    const attempt = Object.freeze({ calendarId: result.attempt.calendarId,
      operationId: result.attempt.operationId, expectedRevision: result.attempt.expectedRevision });
    attempts.set(attempt, entry);
    return { ok: true, backend: 'supabase', outcome: 'prepared', context: captured, attempt };
  }

  function saveAttempt(attempt, replay) {
    const entry = attempt && attempts.get(attempt);
    if (!entry) return Promise.resolve(failure('invalid-save-attempt'));
    if (!matching(entry)) return Promise.resolve({ ...failure('stale-request', entry.sent ? 'uncertain' : 'not-sent'),
      ...(entry.sent ? { replayRequired: true } : {}) });
    if (entry.inFlight) return entry.inFlight;
    pending++;
    const task = (async () => {
      let result;
      try {
        entry.sent = true;
        result = await cloudSaveAdapter[replay ? 'replaySaveAttempt' : 'saveCalendarState'](entry.handle);
      } catch {
        // Unknown transport outcome is never a negative acknowledgement of commit.
        return { ...failure(matching(entry) ? 'save-response-unknown' : 'stale-request', 'uncertain'), replayRequired: true };
      }
      if (!matching(entry)) return { ...failure('stale-request', 'uncertain'), replayRequired: true };
      if (result?.ok === false) return result;
      if (result?.ok !== true) return { ...failure('save-response-unknown', 'uncertain'), replayRequired: true };
      if (result.outcome !== 'confirmed' || !cloudSaveAdapter.isCurrent(result)
        || result.calendarId !== attempt.calendarId || result.operationId !== attempt.operationId
        || result.revision !== attempt.expectedRevision + 1) {
        return { ...failure('save-response-unknown', 'uncertain'), replayRequired: true };
      }
      const confirmed = Object.freeze({ ...result, context: entry.context });
      confirmations.set(confirmed, { entry, result });
      return confirmed;
    })().finally(() => { pending--; entry.inFlight = null; });
    entry.inFlight = task;
    return task;
  }

  const cloudSave = Object.freeze({
    prepareSaveAttempt,
    saveCalendarState: attempt => saveAttempt(attempt, false),
    replaySaveAttempt: attempt => saveAttempt(attempt, true),
    // Controller must check immediately before advancing its own state/revision.
    isCurrent(result) {
      const known = result && confirmations.get(result);
      return !!known && matching(known.entry) && cloudSaveAdapter.isCurrent(known.result);
    }
  });

  async function invoke(method, args) {
    const captured = applicationContext.getContext();
    if (!captured) throw error('session-required');
    const target = captured.backend === 'local' ? local :
      captured.backend === 'supabase' ? cloud : null;
    if (captured.backend === 'supabase' && mutations.includes(method)) {
      if (['ensureCalendarOriginId', 'importCalendarSnapshots'].includes(method)) throw error('read-only');
      return { ok: false, backend: 'supabase', conflict: false,
        error: error(method === 'initializeCalendar' ? 'calendar-selection-required' : 'read-only') };
    }
    if (!target || typeof target[method] !== 'function') throw error('unsupported-operation');
    pending++;
    try {
      const result = await target[method](...args);
      if (!applicationContext.isCurrent(captured)) throw error('stale-request');
      return result;
    } catch (cause) {
      if (!applicationContext.isCurrent(captured)) throw error('stale-request');
      throw cause;
    } finally {
      pending--;
    }
  }

  function transition(mode) {
    if (mode !== 'local' && mode !== 'supabase') throw error('invalid-backend');
    if (pending !== 0) throw error('operation-pending');
    return mode === 'local' ? applicationContext.useLocal() : applicationContext.useCloud();
  }

  const persistence = Object.freeze(Object.fromEntries(
    [...reads, ...mutations].map(method => [method, (...args) => invoke(method, args)])
  ));
  return Object.freeze({ persistence, cloudSave, transition, get busy() { return pending !== 0; } });
}
