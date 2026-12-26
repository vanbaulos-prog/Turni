// Isolated recovery session. Credentials live only in this closure.
export function createRecoverySession({ transport, now = Date.now } = {}) {
  let credentials = null;
  let generation = 0;
  let activeOperation = null;

  function revokeToken(accessToken) {
    if (typeof accessToken !== 'string' || !accessToken.trim()) return;
    if (typeof transport?.signOut !== 'function') return;
    try {
      Promise.resolve(transport.signOut(accessToken)).catch(() => {});
    } catch {
      // Background revocation must not block local cleanup.
    }
  }

  function invalidate() {
    const previous = credentials;
    credentials = null;
    generation += 1;
    const operation = activeOperation;
    // A mutation retains its lock until independent remote cleanup finishes.
    if (!operation?.mutation) activeOperation = null;
    const pendingToken = operation?.pendingToken;
    if (operation && !operation.mutation) operation.pendingToken = null;
    operation?.controller.abort();
    if (pendingToken) revokeToken(pendingToken);
    if (previous?.accessToken) revokeToken(previous.accessToken);
  }

  function getContext() {
    if (!credentials) return null;
    const current = now();
    if (!Number.isFinite(current) || current >= credentials.expiresAt * 1000) {
      invalidate();
      return null;
    }
    return Object.freeze({ generation });
  }

  async function exchangeRecoveryCode(code, verifier, signal) {
    const failure = (code, retryable = false) => ({ ok: false, code, retryable });
    if (typeof code !== 'string' || !code.trim()
      || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
      return failure('invalid-input');
    }
    if (signal?.aborted) return failure('aborted');
    if (activeOperation) return failure('busy');
    if (typeof transport?.exchangeRecoveryCode !== 'function' || typeof transport?.getUser !== 'function') return failure('invalid-configuration');

    invalidate();
    const attempt = generation;
    const controller = new AbortController();
    const operation = { controller, pendingToken: null };
    activeOperation = operation;
    const cancel = () => {
      if (activeOperation === operation) invalidate();
    };
    let settleAbort;
    const aborted = new Promise(resolve => { settleAbort = resolve; });
    const onAbort = () => settleAbort(failure('aborted'));
    controller.signal.addEventListener('abort', onAbort, { once: true });
    signal?.addEventListener('abort', cancel, { once: true });
    const cleanupLateToken = token => {
      if (credentials?.accessToken !== token
        && activeOperation?.pendingToken !== token
        && activeOperation?.mutationToken !== token) revokeToken(token);
    };
    const perform = async () => {
    try {
      const startedAt = now();
      const result = await transport.exchangeRecoveryCode(code, verifier, controller.signal, cleanupLateToken);
      const validToken = value => typeof value === 'string' && /^[^\s]+$/.test(value)
        && !/^(sb_secret_|sbp_|sb_publishable_)/.test(value);
      if (result?.ok === true && validToken(result.data?.access_token)) {
        operation.pendingToken = result.data.access_token;
      }
      if (attempt !== generation || controller.signal.aborted) return failure('aborted');
      if (result?.ok === false) {
        const allowed = ['invalid-input', 'aborted', 'unauthorized', 'rate-limited',
          'request-failed', 'network-error', 'invalid-response'];
        return failure(allowed.includes(result.code) ? result.code : 'request-failed',
          result.retryable === true);
      }
      const data = result?.data;
      if (result?.ok !== true || !data
        || typeof data.access_token !== 'string' || !data.access_token.trim()
        || typeof data.refresh_token !== 'string' || !data.refresh_token.trim()) {
        return failure('invalid-response');
      }
      const userId = data.user?.id;
      if (!validToken(data.access_token) || !validToken(data.refresh_token)
        || typeof userId !== 'string' || !userId.trim()
        || !Number.isFinite(startedAt)
        || !Number.isSafeInteger(data.expires_at) || data.expires_at <= 0
        || (data.expires_in !== undefined && (!Number.isSafeInteger(data.expires_in) || data.expires_in <= 0))
        || (data.token_type !== undefined && (typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer'))) {
        return failure('invalid-response');
      }
      const expiresAt = Math.min(data.expires_at,
        data.expires_in === undefined ? Infinity : startedAt / 1000 + data.expires_in);
      const accessToken = data.access_token;
      const expired = () => {
        const current = now();
        return !Number.isFinite(current) || current >= expiresAt * 1000;
      };
      if (expired()) return failure('session-expired');
      // Supabase validates the access token and supplies the authoritative identity.
      const verified = await transport.getUser(accessToken, controller.signal);
      if (attempt !== generation || controller.signal.aborted) return failure('aborted');
      if (verified?.ok !== true) {
        const allowed = ['unauthorized', 'rate-limited', 'network-error', 'aborted', 'request-failed', 'invalid-response'];
        return failure(allowed.includes(verified?.code) ? verified.code : 'invalid-response',
          verified?.retryable === true);
      }
      if (verified.data?.id !== userId) return failure('identity-mismatch');
      if (expired()) return failure('session-expired');
      credentials = { accessToken, expiresAt, userId };
      operation.pendingToken = null;
      return { ok: true };
    } catch {
      return attempt !== generation || controller.signal.aborted
        ? failure('aborted') : failure('network-error', true);
    } finally {
      const abandoned = operation.pendingToken;
      operation.pendingToken = null;
      // Do not revoke a token currently owned by a newer operation or session.
      if (abandoned && credentials?.accessToken !== abandoned
        && activeOperation?.pendingToken !== abandoned
        && activeOperation?.mutationToken !== abandoned) {
        revokeToken(abandoned);
      }
    }
    };
    try {
      return await Promise.race([perform(), aborted]);
    } finally {
      signal?.removeEventListener('abort', cancel);
      controller.signal.removeEventListener('abort', onAbort);
      if (activeOperation === operation) activeOperation = null;
    }
  }

  // A password mutation consumes the verified session, even on ambiguous failure.
  async function updatePassword(password, signal) {
    const failure = (code, retryable = false) => ({ ok: false, code, retryable });
    if (typeof password !== 'string' || !password.trim()) return failure('invalid-input');
    if (signal?.aborted) return failure('aborted');
    if (activeOperation) return failure('busy');
    if (!credentials) return failure('no-session');
    if (!getContext()) return failure('session-expired');
    if (typeof transport?.updateRecoveryPassword !== 'function'
      || typeof transport?.signOut !== 'function') return failure('invalid-configuration');

    const accessToken = credentials.accessToken;
    credentials = null;
    generation += 1;
    const controller = new AbortController();
    const operation = { controller, mutation: true, mutationToken: accessToken };
    activeOperation = operation;
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    let settleAbort;
    const aborted = new Promise(resolve => { settleAbort = resolve; });
    const onAbort = () => settleAbort(failure('aborted'));
    controller.signal.addEventListener('abort', onAbort, { once: true });
    const normalize = result => {
      if (result?.ok === true) return { ok: true };
      const allowed = ['invalid-input', 'aborted', 'unauthorized', 'rate-limited', 'weak-password',
        'request-failed', 'network-error', 'invalid-response'];
      return failure(allowed.includes(result?.code) ? result.code : 'invalid-response');
    };
    const update = async () => {
      try {
        return normalize(await transport.updateRecoveryPassword(accessToken, password, controller.signal));
      } catch {
        return failure('network-error');
      }
    };
    try {
      const updated = await Promise.race([update(), aborted]);
      // Do not report a known success as failure if cancellation occurs during cleanup.
      // Cleanup must not inherit the cancelled mutation signal.
      // The REST transport bounds this request with its own timeout.
      let revoked;
      try {
        revoked = normalize(await transport.signOut(accessToken));
      } catch {
        revoked = failure('network-error');
      }
      const revocation = revoked.ok ? { ok: true } : revoked;
      if (!updated.ok) return { ...updated, revocation };
      return { ok: true, revocation };
    } finally {
      signal?.removeEventListener('abort', cancel);
      controller.signal.removeEventListener('abort', onAbort);
      if (activeOperation === operation) activeOperation = null;
    }
  }

  return Object.freeze({ getContext, invalidate, exchangeRecoveryCode, updatePassword });
}
