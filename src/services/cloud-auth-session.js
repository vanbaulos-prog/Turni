import { createCloudAuthTransport } from './cloud-auth-transport.js';

const failure = (code, retryable = false) => ({ ok: false, code, retryable });
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const validToken = value => typeof value === 'string' && value.trim().length > 0
  && !/^(sb_secret_|sbp_|sb_publishable_)/.test(value);

// Isolated session lifecycle; no persistence, timers, UI or provider registration.
export function createCloudAuthSession(options) {
  const transport = createCloudAuthTransport(options);
  let generation = 0;
  let session = null;
  let pending = null;
  let refreshCandidate = null;

  function invalidate() {
    generation++;
    pending?.controller.abort();
    pending = null;
    session = null;
    refreshCandidate = null;
  }

  function getContext() {
    return session && session.expiresAt > Date.now() ? Object.freeze({ userId: session.userId, generation, expiresAt: session.expiresAt }) : null;
  }

  function isCurrent(context) {
    return !!session && context?.generation === generation && context.userId === session.userId
      && session.expiresAt > Date.now();
  }

  function start(kind, operation) {
    const task = { kind, controller: new AbortController(), generation };
    pending = task;
    const current = () => pending === task && generation === task.generation;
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

  async function verify(result, signal, current, expectedUserId) {
    if (!current()) return failure('stale-request');
    if (!result.ok) return result;
    const data = result.data;
    if (!validToken(data?.access_token) || !validToken(data?.refresh_token)
      || !Number.isSafeInteger(data.expires_at) || data.expires_at <= Date.now() / 1000) {
      return failure('invalid-response');
    }
    const verified = await transport.getUser(data.access_token, signal);
    if (!current()) return failure('stale-request');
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
    session = { userId: user.id, accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt };
    return { ok: true, context: getContext() };
  }

  function signIn(email, password) {
    invalidate();
    return start('login', async (signal, current) =>
      verify(await transport.signIn(email, password, signal), signal, current));
  }

  function refresh() {
    if (pending?.kind === 'refresh') return pending.promise;
    if (pending) return Promise.resolve(failure('session-pending'));
    const previous = session ?? refreshCandidate;
    if (!previous) return Promise.resolve(failure('session-required'));
    generation++;
    session = null;
    refreshCandidate = previous;
    return start('refresh', async (signal, current) => {
      const result = await transport.refresh(previous.refreshToken, signal);
      if (!current()) return failure('stale-request');
      // Only a retryable transport failure retains the old credential for explicit retry.
      // A successful rotation followed by failed verification must not reuse it.
      if (!result.ok && result.retryable) return result;
      const verified = await verify(result, signal, current, previous.userId);
      if (current()) refreshCandidate = null;
      return verified;
    });
  }

  async function signOut() {
    const token = session?.accessToken ?? refreshCandidate?.accessToken;
    invalidate();
    if (!token) return { ok: true, remoteRevoked: false };
    const result = await transport.signOut(token);
    return result.ok ? { ok: true, remoteRevoked: true }
      : { ...result, localCleared: true, remoteRevoked: false };
  }

  function getVerifiedAccess() {
    const context = getContext();
    if (!isCurrent(context)) return null;
    return { accessToken: session.accessToken, userId: session.userId, context };
  }

  return Object.freeze({ signIn, refresh, signOut, invalidate, getContext, isCurrent, getVerifiedAccess });
}
