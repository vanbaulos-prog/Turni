// Isolated recovery session. Credentials live only in this closure.
export function createRecoverySession({ transport, now = Date.now } = {}) {
  let credentials = null;
  let generation = 0;

  function invalidate() {
    credentials = null;
    generation += 1;
  }

  function getContext() {
    if (!credentials) return null;
    if (!Number.isFinite(now()) || now() >= credentials.expiresAt * 1000) {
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
    if (typeof transport?.exchangeRecoveryCode !== 'function' || typeof transport?.getUser !== 'function') return failure('invalid-configuration');

    invalidate();
    const attempt = generation;
    const startedAt = now();
    try {
      const result = await transport.exchangeRecoveryCode(code, verifier, signal);
      if (attempt !== generation || signal?.aborted) return failure('aborted');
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
      const validToken = value => typeof value === 'string' && /^[^\s]+$/.test(value)
        && !/^(sb_secret_|sbp_|sb_publishable_)/.test(value);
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
      const refreshToken = data.refresh_token;
      const expired = () => {
        const current = now();
        return !Number.isFinite(current) || current >= expiresAt * 1000;
      };
      if (expired()) return failure('session-expired');
      // Supabase validates the access token and supplies the authoritative identity.
      const verified = await transport.getUser(accessToken, signal);
      if (attempt !== generation || signal?.aborted) return failure('aborted');
      if (verified?.ok !== true) {
        const allowed = ['unauthorized', 'rate-limited', 'network-error', 'aborted', 'request-failed', 'invalid-response'];
        return failure(allowed.includes(verified?.code) ? verified.code : 'invalid-response',
          verified?.retryable === true);
      }
      if (verified.data?.id !== userId) return failure('identity-mismatch');
      if (expired()) return failure('session-expired');
      credentials = { accessToken, refreshToken, expiresAt, userId };
      return { ok: true };
    } catch {
      return attempt !== generation || signal?.aborted
        ? failure('aborted') : failure('network-error', true);
    }
  }

  return Object.freeze({ getContext, invalidate, exchangeRecoveryCode });
}
