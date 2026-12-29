import { createCloudAuthTransport } from './cloud-auth-transport.js';

const failure = (code, retryable = false) => ({ ok: false, code, retryable });
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const validToken = value => typeof value === 'string' && value.trim().length > 0
  && !/^(sb_secret_|sbp_|sb_publishable_)/.test(value);

// Persistence is explicitly injected for ordinary Auth only; default stays memory-only.
export function createCloudAuthSession(options) {
  const transport = createCloudAuthTransport(options);
  const store = options.sessionStore ?? null;
  let storedVersion;
  let generation = 0;
  let session = null;
  let pending = null;
  let refreshCandidate = null;
  let queued = null;

  function invalidate({ preserveStored = false, replaceStored = false } = {}) {
    generation++;
    pending?.controller.abort();
    pending = null;
    session = null;
    refreshCandidate = null;
    queued = null;
    const cleared = preserveStored || !store ? { ok: true } : store.clear(replaceStored ? undefined : storedVersion);
    storedVersion = undefined;
    return cleared;
  }

  function storedContextCurrent() {
    if (!store || storedVersion === undefined) return true;
    const saved = store.read();
    if (!saved.ok) return false;
    if (saved.version === storedVersion) return true;
    // Another tab may rotate the SAME user's session. Never install its tokens
    // as a verified session; keep the still-valid in-memory access until refresh.
    if (saved.session?.userId === (session ?? refreshCandidate)?.userId
      && JSON.parse(saved.version)[1] === JSON.parse(storedVersion)[1]) {
      storedVersion = saved.version;
      return true;
    }
    return false;
  }

  function getContext() {
    return session && storedContextCurrent() && session.expiresAt > Date.now() ? Object.freeze({ userId: session.userId, generation, expiresAt: session.expiresAt }) : null;
  }

  function isCurrent(context) {
    return !!session && storedContextCurrent() && context?.generation === generation && context.userId === session.userId
      && session.expiresAt > Date.now();
  }

  function start(kind, operation, saved) {
    const task = { kind, controller: new AbortController(), generation };
    pending = task;
    const current = () => pending === task && generation === task.generation && (!saved?.ok || store.matches(saved.version));
    task.promise = (async () => {
      try {
        const result = await operation(task.controller.signal, current);
        return current() ? result : failure('stale-request');
      } catch {
        return current() ? failure('request-failed') : failure('stale-request');
      } finally {
        if (pending === task) pending = null;
      }
    })();
    return task.promise;
  }

  async function verify(result, signal, current, expectedUserId, saved) {
    if (!current()) { if (result?.ok && validToken(result.data?.access_token)) void transport.signOut(result.data.access_token); return failure('stale-request'); }
    if (!result.ok) return result;
    const data = result.data;
    if (!validToken(data?.access_token) || !validToken(data?.refresh_token)
      || !Number.isSafeInteger(data.expires_at) || data.expires_at <= Date.now() / 1000) {
      return failure('invalid-response');
    }
    const verified = await transport.getUser(data.access_token, signal);
    if (!current()) { void transport.signOut(data.access_token); return failure('stale-request'); }
    if (!verified.ok) return verified;
    const user = verified.data;
    if (typeof user?.id !== 'string' || !uuid.test(user.id) || user.role !== 'authenticated'
      || (expectedUserId !== undefined && expectedUserId !== user.id)
      || (data.user?.id !== undefined && data.user.id !== user.id)) return failure('session-invalid');
    if (typeof user.email_confirmed_at !== 'string' || !Number.isFinite(Date.parse(user.email_confirmed_at))) {
      return failure('email-unconfirmed');
    }
    const expiresAt = data.expires_at * 1000;
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return failure('session-invalid');
    const candidate = { userId: user.id, accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt };
    let persistent = false;
    if (store && saved?.ok) {
      const written = store.write(saved.version, candidate);
      if (!written.ok && written.code === 'stale-request') { void transport.signOut(candidate.accessToken); return failure('stale-request'); }
      if (written.ok) { saved.version = written.version; storedVersion = written.version; persistent = true; }
      else {
        const cleared = store.clear(saved.version);
        if (!cleared.ok) return failure('session-storage-clear-failed');
        saved.ok = false; storedVersion = cleared.version;
      }
    }
    session = candidate;
    return { ok: true, context: getContext(), ...(store ? { persistence: persistent ? 'persistent' : 'memory' } : {}) };
  }

  function locked(operation, kind) {
    const ticket = generation;
    const initial = store?.read();
    const work = () => {
      if (ticket !== generation) return failure('stale-request');
      const saved = store?.read();
      if (initial?.ok && saved?.ok && ((kind === 'login' && initial.version !== saved.version)
        || (kind === 'restore' && (initial.session?.userId !== saved.session?.userId
          || JSON.parse(initial.version)[1] !== JSON.parse(saved.version)[1])))) return failure('stale-request');
      return operation(saved);
    };
    const entry = { kind };
    entry.promise = (store ? Promise.resolve().then(() => store.run(work)) : Promise.resolve(work())).catch(() => failure('session-storage-unavailable'))
      .finally(() => { if (queued === entry) queued = null; });
    queued = entry;
    return entry.promise;
  }

  function signIn(email, password) {
    const cleared = invalidate({ replaceStored: true });
    if (!cleared.ok) return Promise.resolve(failure('session-storage-clear-failed'));
    return locked(saved => start('login', async (signal, current) =>
      verify(await transport.signIn(email, password, signal), signal, current, undefined, saved), saved), 'login');
  }

  function restore() {
    if (queued) return queued.kind === 'restore' ? queued.promise : Promise.resolve(failure('session-pending'));
    if (pending) return pending.kind === 'restore' ? pending.promise : Promise.resolve(failure('session-pending'));
    invalidate({ preserveStored: true });
    return locked(saved => {
      if (!saved?.ok || !saved.session) return failure(saved?.ok ? 'session-required' : 'session-storage-unavailable');
      const previous = saved.session;
      return start('restore', async (signal, current) => {
        // Always rotate/verify server-side, even if the cached JWT has not expired.
        const result = await transport.refresh(previous.refreshToken, signal);
        if (!current()) { if (result.ok && validToken(result.data?.access_token)) void transport.signOut(result.data.access_token); return failure('stale-request'); }
        const verified = await verify(result, signal, current, previous.userId, saved);
        if (!verified.ok && (result.ok || !verified.retryable) && verified.code !== 'stale-request') {
          const cleared = store.clear(saved.version); if (cleared.ok) saved.version = cleared.version;
        }
        return verified;
      }, saved);
    }, 'restore');
  }

  function refresh() {
    if (queued) return queued.kind === 'refresh' ? queued.promise : Promise.resolve(failure('session-pending'));
    if (pending?.kind === 'refresh') return pending.promise;
    if (pending) return Promise.resolve(failure('session-pending'));
    const previous = session ?? refreshCandidate;
    if (!previous) return Promise.resolve(failure('session-required'));
    generation++;
    session = null;
    refreshCandidate = previous;
    return locked(saved => start('refresh', async (signal, current) => {
      if (saved?.ok && (saved.session ? saved.session.userId !== previous.userId : saved.version !== storedVersion)) return failure('stale-request');
      const result = await transport.refresh(saved?.session?.refreshToken ?? previous.refreshToken, signal);
      if (!current()) { if (result.ok && validToken(result.data?.access_token)) void transport.signOut(result.data.access_token); return failure('stale-request'); }
      // Only a retryable transport failure retains the old credential for explicit retry.
      // A successful rotation followed by failed verification must not reuse it.
      if (!result.ok && result.retryable) return result;
      const verified = await verify(result, signal, current, previous.userId, saved);
      if (!verified.ok && (result.ok || !verified.retryable) && saved?.ok && verified.code !== 'stale-request') {
        const cleared = store.clear(saved.version); if (cleared.ok) saved.version = cleared.version;
      }
      if (current()) refreshCandidate = null;
      return verified;
    }, saved), 'refresh');
  }

  async function signOut() {
    const saved = store?.read();
    const previous = session ?? refreshCandidate ?? saved?.session;
    const token = previous?.accessToken;
    const cleared = invalidate();
    if (!token) return cleared.ok ? { ok: true, remoteRevoked: false } : failure('session-storage-clear-failed');
    let result = await transport.signOut(token);
    if (!result.ok && result.code === 'unauthorized' && previous?.refreshToken && cleared.ok) {
      // An expired access token must not silently prevent server-side logout.
      // This response is used only for revocation, never installed or persisted.
      const revoke = async () => {
        const renewed = await transport.refresh(previous.refreshToken);
        if (!renewed.ok || !validToken(renewed.data?.access_token)) return renewed.ok ? failure('invalid-response') : renewed;
        return transport.signOut(renewed.data.access_token);
      };
      result = await (store ? store.run(revoke) : revoke()).catch(() => failure('request-failed'));
    }
    if (!cleared.ok && cleared.code !== 'stale-request') return { ...failure('session-storage-clear-failed'), remoteRevoked: result.ok };
    return result.ok ? { ok: true, remoteRevoked: true }
      : { ...result, localCleared: true, remoteRevoked: false };
  }

  function getVerifiedAccess() {
    const context = getContext();
    if (!isCurrent(context)) return null;
    return { accessToken: session.accessToken, userId: session.userId, context };
  }

  return Object.freeze({ signIn, restore, refresh, signOut, invalidate, getContext, isCurrent, getVerifiedAccess,
    hasStoredSession: () => !!store?.read()?.session,
    storedSessionChanged: () => !storedContextCurrent(),
    observeStoredSession: callback => store?.subscribe(callback) ?? (() => {}) });
}
