// The presentation hooks must be synchronous and keep interaction suspended
// until the context transition has successfully published the new snapshot.
export function createAuthenticationLifecycle({ cloud, boundary, coordinator, transition, suspend, clear, recoveryRequest = null }) {
  if (recoveryRequest !== null && (typeof recoveryRequest?.request !== 'function'
    || typeof recoveryRequest?.invalidate !== 'function')) throw new TypeError('invalid-recovery-request');
  let pending = false;
  let refreshing = false;
  let cancellation = false;
  let refreshTask = null;
  let recoveryGeneration = 0;
  let recoveryAttempt = null;
  const failure = code => ({ ok: false, code });
  function invalidateRecovery() {
    recoveryGeneration += 1;
    recoveryAttempt = null;
    try {
      const result = recoveryRequest?.invalidate();
      return result?.ok === false ? failure('recovery-storage-failed') : { ok: true };
    } catch { return failure('recovery-storage-failed'); }
  }
  const withRecoveryCleanup = (result, cleanup) => cleanup.ok ? result : { ...result, recoveryCleanup: cleanup };

  async function run(operation, { keepRecovery = false } = {}) {
    if (pending || boundary.busy || coordinator.busy || transition.busy) return failure('operation-pending');
    pending = true;
    cancellation = false;
    const cleanup = keepRecovery ? { ok: true } : invalidateRecovery();
    try {
      suspend();
      clear();
      // Invalidate the application context before any asynchronous authentication.
      boundary.transition('supabase');
      boundary.applicationContext.invalidate();
      return withRecoveryCleanup(await operation(), cleanup);
    } catch (error) {
      return withRecoveryCleanup(failure(error?.code ?? 'authentication-failed'), cleanup);
    } finally {
      pending = false;
    }
  }
  async function authenticate(action) {
    const result = await action();
    if (cancellation) return failure('stale-request');
    if (!result?.ok) return { ...failure(result?.code ?? 'authentication-failed'), retryable: result?.retryable === true };
    if (!cloud.getContext()) return failure('session-required');
    const changed = await transition.change('supabase');
    return { ...changed, ...(result.persistence ? { persistence: result.persistence } : {}) };
  }
  return Object.freeze({
    async requestPasswordRecovery(email, redirectTo, signal) {
      if (!recoveryRequest) return failure('recovery-not-configured');
      if (pending || boundary.busy || coordinator.busy || transition.busy) return failure('operation-pending');
      if (recoveryAttempt) return failure('busy');
      const attempt = { generation: recoveryGeneration };
      recoveryAttempt = attempt;
      try {
        const result = await recoveryRequest.request(email, redirectTo, signal);
        // A completed send may resume here after logout/cancellation and a new send.
        if (recoveryAttempt !== attempt || attempt.generation !== recoveryGeneration) return failure('aborted');
        return result;
      } catch {
        if (recoveryAttempt !== attempt || attempt.generation !== recoveryGeneration) return failure('aborted');
        return withRecoveryCleanup(failure('recovery-request-failed'), invalidateRecovery());
      } finally {
        if (recoveryAttempt === attempt) recoveryAttempt = null;
      }
    },
    cancelPasswordRecovery() {
      return recoveryRequest ? invalidateRecovery() : failure('recovery-not-configured');
    },
    signIn: (email, password) => run(() => authenticate(() => cloud.signIn(email, password))),
    restore: () => run(() => authenticate(() => cloud.restore()), { keepRecovery: true }),
    refresh() {
      if (refreshTask) return refreshTask;
      const task = run(async () => {
        refreshing = true;
        try { return await authenticate(() => cloud.refresh()); }
        finally { refreshing = false; }
      });
      refreshTask = task;
      task.finally(() => { if (refreshTask === task) refreshTask = null; });
      return task;
    },
    cancelRefresh() {
      if (!refreshing) return false;
      cancellation = true;
      invalidateRecovery();
      cloud.invalidate();
      boundary.applicationContext.invalidate();
      return true;
    },
    async signOut() {
      if (refreshing) {
        const cleanup = invalidateRecovery();
        cancellation = true;
        boundary.applicationContext.invalidate();
        const revoked = await cloud.signOut();
        await refreshTask;
        const result = await run(async () => {
          const local = await transition.change('local');
          return local.ok ? { ...local, remoteLogoutOk: revoked?.remoteRevoked === true || revoked?.ok === true,
            ...(!revoked?.ok ? { sessionWarning: revoked?.code === 'session-storage-clear-failed' ? 'session-storage-clear-failed' : 'remote-logout-unconfirmed' } : {}) } : local;
        });
        return withRecoveryCleanup(result, cleanup);
      }
      return run(async () => {
        const result = await cloud.signOut();
        const local = await transition.change('local');
        return local.ok ? { ...local, remoteLogoutOk: result?.remoteRevoked === true || result?.ok === true,
          ...(!result?.ok ? { sessionWarning: result?.code === 'session-storage-clear-failed' ? 'session-storage-clear-failed' : 'remote-logout-unconfirmed' } : {}) } : local;
      });
    },
    expire() {
      // A cloud read may be pending, but never interrupt a local write.
      if (!pending && boundary.applicationContext.getContext?.()?.backend !== 'local' && (boundary.busy || coordinator.busy)) {
        const cleanup = invalidateRecovery();
        cloud.invalidate();
        boundary.applicationContext.invalidate();
        suspend();
        clear();
        return Promise.resolve(withRecoveryCleanup(failure('session-expired'), cleanup));
      }
      return run(async () => {
        cloud.invalidate();
        return failure('session-expired');
      });
    },
    get refreshing() { return refreshing; },
    get busy() { return pending; }
  });
}
