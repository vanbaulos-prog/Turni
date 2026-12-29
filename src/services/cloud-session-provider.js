import { createCloudAuthSession } from './cloud-auth-session.js';
import { createCloudSaveAdapter } from './cloud-save-adapter.js';

const failure = (code, retryable = false) => ({ ok: false, backend: 'supabase', code, retryable });

// Isolated composition root. Consumers must check isCurrent before publishing.
export function createCloudSessionProvider(options) {
  const auth = createCloudAuthSession(options);
  // One verified adapter for reads and the explicit writer; no second Auth session.
  const reader = createCloudSaveAdapter(options);
  let generation = 0;
  let ready = null;
  let refreshing = null;
  let loginEpoch = null;
  let attempts = new WeakMap();
  let confirmations = new WeakMap();

  function clearReader() {
    generation++;
    ready = null;
    refreshing = null;
    loginEpoch = null;
    attempts = new WeakMap();
    confirmations = new WeakMap();
    reader.setSession(null);
    return generation;
  }

  async function connect(result, epoch) {
    if (epoch !== generation) return failure('stale-request');
    if (!result.ok) return failure(result.code, result.retryable);
    const access = auth.getVerifiedAccess();
    if (!access || !auth.isCurrent(access.context)) return failure('session-invalid');
    const linked = await reader.setSession({ accessToken: access.accessToken, userId: access.userId });
    if (epoch !== generation) return failure('stale-request');
    if (!linked.ok || !auth.isCurrent(access.context) || !reader.isCurrent(linked)) {
      reader.setSession(null);
      if (linked.code === 'session-invalid') auth.invalidate();
      return linked.ok ? failure('session-invalid') : linked;
    }
    ready = { auth: access.context, reader: linked.context };
    return { ok: true, context: getContext(), ...(result.persistence ? { persistence: result.persistence } : {}) };
  }

  function getContext() {
    if (!ready || !auth.isCurrent(ready.auth)) return null;
    const current = reader.getContext();
    if (!current || current.generation !== ready.reader.generation || current.userId !== ready.auth.userId) return null;
    return Object.freeze({ userId: current.userId, generation, expiresAt: ready.auth.expiresAt });
  }

  function isCurrent(result) {
    const context = getContext();
    return result?.ok === true && context !== null
      && result.context?.generation === context.generation && result.context?.userId === context.userId
      && (!result.operationId || (confirmations.has(result) && reader.isCurrent(confirmations.get(result))));
  }

  async function signIn(email, password) {
    const epoch = clearReader();
    loginEpoch = epoch;
    try {
      return await connect(await auth.signIn(email, password), epoch);
    } finally {
      if (loginEpoch === epoch) loginEpoch = null;
    }
  }

  function refresh() {
    if (refreshing) return refreshing;
    if (loginEpoch !== null) return Promise.resolve(failure('session-pending'));
    const epoch = clearReader();
    const task = (async () => connect(await auth.refresh(), epoch))();
    refreshing = task;
    const cleanup = () => { if (refreshing === task) refreshing = null; };
    task.then(cleanup, cleanup);
    return task;
  }

  async function restore() {
    const epoch = clearReader();
    loginEpoch = epoch;
    try { return await connect(await auth.restore(), epoch); }
    finally { if (loginEpoch === epoch) loginEpoch = null; }
  }

  async function signOut() {
    clearReader();
    const result = await auth.signOut();
    return { ...result, backend: 'supabase' };
  }

  function invalidate(options) {
    clearReader();
    auth.invalidate(options);
  }

  async function read(operation) {
    const context = getContext();
    if (!context) return failure('session-required');
    const result = await operation();
    if (context.generation !== generation) return failure('stale-request');
    if (!result.ok) {
      if (result.code === 'session-invalid') invalidate();
      return result;
    }
    if (!reader.isCurrent(result) || !isCurrent({ ok: true, context })) return failure('stale-request');
    return { ...result, context };
  }

  function prepareSaveAttempt(calendarId, state, expectedRevision) {
    const context = getContext();
    if (!context) return { ...failure('session-required'), outcome: 'not-sent' };
    const result = reader.prepareSaveAttempt(calendarId, state, expectedRevision);
    if (!result.ok) return result;
    if (!isCurrent({ ok: true, context }) || !reader.isCurrent(result)) return failure('stale-request');
    attempts.set(result.attempt, context);
    return { ...result, context };
  }

  async function saveAttempt(attempt, replay) {
    const context = attempt && attempts.get(attempt);
    if (!context || !isCurrent({ ok: true, context })) {
      return { ...failure('invalid-save-attempt'), outcome: 'not-sent' };
    }
    const result = await reader[replay ? 'replaySaveAttempt' : 'saveCalendarState'](attempt);
    if (context.generation === generation && result.code === 'session-invalid') {
      invalidate();
      return result;
    }
    if (!isCurrent({ ok: true, context })) {
      return { ...failure('stale-request'), outcome: 'uncertain', replayRequired: true };
    }
    if (!result.ok) {
      return result;
    }
    if (!reader.isCurrent(result)) return { ...failure('stale-request'), outcome: 'uncertain', replayRequired: true };
    const confirmed = Object.freeze({ ...result, context });
    confirmations.set(confirmed, result);
    return confirmed;
  }

  return Object.freeze({
    signIn, restore, refresh, signOut, invalidate, getContext, isCurrent,
    hasStoredSession: auth.hasStoredSession,
    storedSessionChanged: auth.storedSessionChanged,
    observeStoredSession: auth.observeStoredSession,
    prepareSaveAttempt,
    saveCalendarState: attempt => saveAttempt(attempt, false),
    replaySaveAttempt: attempt => saveAttempt(attempt, true),
    listCalendars: () => read(() => reader.listCalendars()),
    loadCalendarState: id => read(() => reader.loadCalendarState(id))
  });
}
