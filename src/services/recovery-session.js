// Isolated recovery session. Credentials live only in this closure.
export function createRecoverySession({ transport } = {}) {
  let credentials = null;
  let generation = 0;

  function invalidate() {
    credentials = null;
    generation += 1;
  }

  function getContext() {
    if (!credentials) return null;
    return Object.freeze({ generation });
  }

  async function exchangeRecoveryCode(code, verifier, signal) {
    const failure = (code, retryable = false) => ({ ok: false, code, retryable });
    if (typeof code !== 'string' || !code.trim()
      || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
      return failure('invalid-input');
    }
    if (signal?.aborted) return failure('aborted');
    if (typeof transport?.exchangeRecoveryCode !== 'function') return failure('invalid-configuration');

    invalidate();
    const attempt = generation;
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
      // Copy only the fields needed by subsequent recovery checkpoints.
      // Acquisition does not establish a verified identity or expiry.
      credentials = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: typeof data.expires_at === 'number' ? data.expires_at : null,
        expiresIn: typeof data.expires_in === 'number' ? data.expires_in : null,
        userId: typeof data.user?.id === 'string' ? data.user.id : null
      };
      return { ok: true };
    } catch {
      return attempt !== generation || signal?.aborted
        ? failure('aborted') : failure('network-error', true);
    }
  }

  return Object.freeze({ getContext, invalidate, exchangeRecoveryCode });
}
