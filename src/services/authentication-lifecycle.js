// The presentation hooks must be synchronous and keep interaction suspended
// until the context transition has successfully published the new snapshot.
export function createAuthenticationLifecycle({ cloud, boundary, coordinator, transition, suspend, clear }) {
  let pending = false;
  let refreshing = false;
  let cancellation = false;
  let refreshTask = null;
  const failure = code => ({ ok: false, code });
  async function run(operation) {
    if (pending || boundary.busy || coordinator.busy || transition.busy) return failure('operation-pending');
    pending = true;
    cancellation = false;
    try {
      suspend();
      clear();
      // Invalidate the application context before any asynchronous authentication.
      boundary.transition('supabase');
      boundary.applicationContext.invalidate();
      return await operation();
    } catch (error) {
      return failure(error?.code ?? 'authentication-failed');
    } finally {
      pending = false;
    }
  }
  async function authenticate(action) {
    const result = await action();
    if (cancellation) return failure('stale-request');
    if (!result?.ok) return { ...failure(result?.code ?? 'authentication-failed'), retryable: result?.retryable === true };
    if (!cloud.getContext()) return failure('session-required');
    return transition.change('supabase');
  }
  return Object.freeze({
    signIn: (email, password) => run(() => authenticate(() => cloud.signIn(email, password))),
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
      cloud.invalidate();
      boundary.applicationContext.invalidate();
      return true;
    },
    async signOut() {
      if (refreshing) {
        cancellation = true;
        boundary.applicationContext.invalidate();
        const revoked = await cloud.signOut();
        await refreshTask;
        return run(async () => {
          const local = await transition.change('local');
          return local.ok ? { ...local, remoteLogoutOk: revoked?.ok === true } : local;
        });
      }
      return run(async () => {
        const result = await cloud.signOut();
        const local = await transition.change('local');
        return local.ok ? { ...local, remoteLogoutOk: result?.ok === true } : local;
      });
    },
    expire() {
      // A cloud read may be pending, but never interrupt a local write.
      if (!pending && boundary.applicationContext.getContext?.()?.backend !== 'local' && (boundary.busy || coordinator.busy)) {
        cloud.invalidate();
        boundary.applicationContext.invalidate();
        suspend();
        clear();
        return Promise.resolve(failure('session-expired'));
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
