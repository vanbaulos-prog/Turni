import { createCloudAuthSession } from './cloud-auth-session.js';
import { createCloudReadAdapter } from './cloud-read-adapter.js';

const failure = (code, retryable = false) => ({ ok: false, backend: 'supabase', code, retryable });

// Isolated composition root. Consumers must check isCurrent before publishing.
export function createCloudSessionProvider(options) {
  const auth = createCloudAuthSession(options);
  const reader = createCloudReadAdapter(options);
  let generation = 0;
  let ready = null;
  let refreshing = null;
  let loginEpoch = null;

  function clearReader() {
    generation++;
    ready = null;
    refreshing = null;
    loginEpoch = null;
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
    return { ok: true, context: getContext() };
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
      && result.context?.generation === context.generation && result.context?.userId === context.userId;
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

  async function signOut() {
    clearReader();
    const result = await auth.signOut();
    return { ...result, backend: 'supabase' };
  }

  function invalidate() {
    clearReader();
    auth.invalidate();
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

  return Object.freeze({
    signIn, refresh, signOut, invalidate, getContext, isCurrent,
    listCalendars: () => read(() => reader.listCalendars()),
    loadCalendarState: id => read(() => reader.loadCalendarState(id))
  });
}
