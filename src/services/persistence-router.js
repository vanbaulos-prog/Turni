import { createCalendarActionsRoute } from './cloud-calendar-actions-route.js';
const reads = ['listCalendars', 'readExistingCalendarCatalog', 'loadCalendarState', 'readAllCalendarSnapshots'];
const mutations = ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState', 'ensureCalendarOriginId', 'importCalendarSnapshots', 'initializeCalendar'];

/**
 * Routes one operation to one backend, never falling back.
 * Backend transitions must use this router's transition method so that
 * pending local transactions cannot overlap a context change.
 * Direct context changes are detected but cannot undo committed writes.
 */
export function createPersistenceRouter({ applicationContext, local, cloud, cloudSaveAdapter = null, cloudCreateAdapter = null, cloudActionsAdapter = null }) {
  if (cloudSaveAdapter !== null && ['getContext', 'isCurrent', 'prepareSaveAttempt', 'saveCalendarState', 'replaySaveAttempt']
    .some(method => typeof cloudSaveAdapter?.[method] !== 'function')) throw new TypeError('invalid-cloud-save-adapter');
  if (cloudCreateAdapter !== null && ['getContext', 'isCurrent', 'prepareCreateAttempt', 'createCalendar',
    'replayCreateAttempt', 'readCreatedCalendar', 'invalidateCreateAttempts']
    .some(method => typeof cloudCreateAdapter?.[method] !== 'function')) throw new TypeError('invalid-cloud-create-adapter');
  let pending = 0;
  const cloudActions = createCalendarActionsRoute({ applicationContext, adapter: cloudActionsAdapter,
    begin: () => { pending++; }, end: () => { pending--; } });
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
    if (cloudActions.hasPending()) return failure('calendar-action-pending');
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
    if (!replay && cloudActions.hasPending()) return Promise.resolve(failure('calendar-action-pending'));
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

  // Account-owned creation does not require an existing/selected owner calendar.
  // This route is not used by legacy mutations or UI controls.
  const createAttempts = new WeakMap(), createResults = new WeakMap();
  let createScope = null;
  const createMatching = scope => applicationContext.isCurrent(scope.context)
    && cloudCreateAdapter?.getContext()?.userId === scope.context.userId
    && cloudCreateAdapter.isCurrent({ ok: true, context: scope.adapterContext });
  function abandonCreateScope(scope) {
    if (scope && createScope === scope) {
      createScope = null;
      cloudCreateAdapter.invalidateCreateAttempts();
    }
  }
  async function prepareCreateAttempt(input) {
    if (cloudActions.hasPending()) return failure('calendar-action-pending');
    const context = applicationContext.getContext();
    if (!cloudCreateAdapter) return failure('cloud-create-unavailable');
    if (!context || context.backend !== 'supabase') return failure('cloud-create-not-allowed');
    if (cloudCreateAdapter.getContext()?.userId !== context.userId) return failure('session-context-mismatch');
    if (createScope && !createMatching(createScope)) abandonCreateScope(createScope);
    if (!createScope) createScope = { context, adapterContext: cloudCreateAdapter.getContext() };
    const scope = createScope;
    pending++;
    try {
      const result = await cloudCreateAdapter.prepareCreateAttempt(input);
      if (!createMatching(scope) || createScope !== scope) {
        abandonCreateScope(scope); return failure('stale-request');
      }
      if (!result?.ok) return result ?? failure('create-prepare-failed');
      const attempt = Object.freeze({ operationId: result.attempt.operationId });
      createAttempts.set(attempt, { scope, handle: result.attempt, inFlight: null, sent: false });
      return { ok: true, backend: 'supabase', outcome: 'prepared', context, attempt };
    } catch {
      if (!createMatching(scope) || createScope !== scope) {
        abandonCreateScope(scope); return failure('stale-request');
      }
      return failure('create-prepare-failed');
    }
    finally { pending--; }
  }
  function createOperation(attempt, method) {
    const entry = attempt && createAttempts.get(attempt);
    if (!entry) return Promise.resolve(failure('invalid-create-attempt'));
    if (entry.scope !== createScope || !createMatching(entry.scope)) {
      abandonCreateScope(entry.scope);
      return Promise.resolve({ ...failure('stale-request', entry.sent ? 'uncertain' : 'not-sent'),
        ...(entry.sent ? { replayRequired: true } : {}) });
    }
    if (entry.inFlight) return entry.inFlight;
    if (method === 'createCalendar' && cloudActions.hasPending()) return Promise.resolve(failure('calendar-action-pending'));
    pending++;
    const task = (async () => {
      let result;
      try {
        if (method !== 'readCreatedCalendar') entry.sent = true;
        result = await cloudCreateAdapter[method](entry.handle);
      } catch {
        if (entry.scope !== createScope || !createMatching(entry.scope)) {
          abandonCreateScope(entry.scope);
          return { ...failure('stale-request', 'uncertain'), replayRequired: true };
        }
        return { ...failure('create-response-unknown', 'uncertain'), replayRequired: true };
      }
      if (entry.scope !== createScope || !createMatching(entry.scope)) {
        abandonCreateScope(entry.scope);
        return { ...failure('stale-request', 'uncertain'), replayRequired: true };
      }
      if (result?.ok === false) return result;
      if (result?.ok !== true || result.outcome !== 'confirmed' || !cloudCreateAdapter.isCurrent(result)
        || result.operationId !== attempt.operationId || result.revision !== 0
        || result.receipt?.ok !== true || result.receipt.revision !== 0 || result.receipt.calendarId !== result.calendarId) {
        return { ...failure('create-response-unknown', 'uncertain'), replayRequired: true };
      }
      const confirmed = Object.freeze({ ...result, context: entry.scope.context });
      createResults.set(confirmed, { entry, result });
      return confirmed;
    })().finally(() => { pending--; entry.inFlight = null; });
    entry.inFlight = task;
    return task;
  }
  const cloudCreate = Object.freeze({
    prepareCreateAttempt,
    createCalendar: attempt => createOperation(attempt, 'createCalendar'),
    replayCreateAttempt: attempt => createOperation(attempt, 'replayCreateAttempt'),
    readCreatedCalendar: attempt => createOperation(attempt, 'readCreatedCalendar'),
    isCurrent(result) {
      const known = result && createResults.get(result);
      return !!known && known.entry.scope === createScope && createMatching(known.entry.scope)
        && cloudCreateAdapter.isCurrent(known.result);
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
  return Object.freeze({ persistence, cloudSave, cloudCreate, cloudActions, transition, get busy() { return pending !== 0; } });
}
