// Low-level Auth transport. No session storage, UI or provider registration.
const failure = (code, retryable = false) => ({ ok: false, code, retryable });

export function createCloudAuthTransport({ url, publishableKey, fetch: fetchRequest = globalThis.fetch, timeoutMs = 25000 }) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password
    || endpoint.pathname !== '/' || endpoint.search || endpoint.hash
    || typeof publishableKey !== 'string' || !publishableKey.startsWith('sb_publishable_')
    || typeof fetchRequest !== 'function' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('Invalid cloud Auth configuration.');
  }

  async function request(path, { body, token, signal, empty = false } = {}) {
    const controller = new AbortController();
    let settleAbort;
    const aborted = new Promise(resolve => { settleAbort = resolve; });
    const abort = () => {
      controller.abort();
      settleAbort(failure(signal?.aborted ? 'aborted' : 'network-error', !signal?.aborted));
    };
    if (signal?.aborted) return failure('aborted');
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeoutMs);
    const perform = async () => {
      try {
      const response = await fetchRequest(endpoint.origin + '/auth/v1/' + path, {
        method: body === undefined && !empty ? 'GET' : 'POST',
        headers: {
          apikey: publishableKey,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal, redirect: 'error', cache: 'no-store', credentials: 'omit'
      });
      if (controller.signal.aborted) return failure(signal?.aborted ? 'aborted' : 'network-error', !signal?.aborted);
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) return failure('unauthorized');
        if (response.status === 429) return failure('rate-limited', true);
        return failure('request-failed', response.status >= 500);
      }
      const data = empty ? null : await response.json();
      if (controller.signal.aborted) return failure(signal?.aborted ? 'aborted' : 'network-error', !signal?.aborted);
      return { ok: true, data };
    } catch (error) {
      if (signal?.aborted) return failure('aborted');
      if (error instanceof SyntaxError && !controller.signal.aborted) return failure('invalid-response');
      return failure('network-error', true);
      }
    };
    try {
      return await Promise.race([perform(), aborted]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  const nonempty = value => typeof value === 'string' && value.trim().length > 0;
  const validToken = value => nonempty(value) && !/^(sb_secret_|sbp_|sb_publishable_)/.test(value);
  return Object.freeze({
    async register(email, password, signal) {
      if (!nonempty(email) || !nonempty(password)) return failure('invalid-input');
      const result = await request('signup', { body: { email, password }, signal });
      return result.ok ? { ok: true } : result;
    },
    signIn(email, password, signal) {
      if (!nonempty(email) || !nonempty(password)) return Promise.resolve(failure('invalid-input'));
      return request('token?grant_type=password', { body: { email, password }, signal });
    },
    refresh(refreshToken, signal) {
      if (!validToken(refreshToken)) return Promise.resolve(failure('invalid-input'));
      return request('token?grant_type=refresh_token', { body: { refresh_token: refreshToken }, signal });
    },
    getUser(accessToken, signal) {
      if (!validToken(accessToken)) return Promise.resolve(failure('invalid-input'));
      return request('user', { token: accessToken, signal });
    },
    signOut(accessToken, signal) {
      if (!validToken(accessToken)) return Promise.resolve(failure('invalid-input'));
      return request('logout?scope=local', { token: accessToken, signal, empty: true });
    }
  });
}
