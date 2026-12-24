// The presentation hooks must be synchronous and keep interaction suspended
// until the context transition has successfully published the new snapshot.
export function createAuthenticationLifecycle({ cloud, boundary, coordinator, transition, suspend, clear }) {
  let pending = false;
  let refreshing = false;
  let cancellation = false;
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
    refresh: () => run(async () => {
      refreshing = true;
      try { return await authenticate(() => cloud.refresh()); }
      finally { refreshing = false; }
    }),
    cancelRefresh() {
      if (!refreshing) return false;
      cancellation = true;
      cloud.invalidate();
      boundary.applicationContext.invalidate();
      return true;
    },
    signOut: () => run(async () => {
      const result = await cloud.signOut();
      const local = await transition.change('local');
      return local.ok ? { ...local, remoteLogoutOk: result?.ok === true } : local;
    }),
    expire: () => run(async () => {
      cloud.invalidate();
      return failure('session-expired');
    }),
    get busy() { return pending; }
  });
}
