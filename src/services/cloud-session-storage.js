// Ordinary Auth only. Never imported by recovery or used for drafts/snapshots.
export function createCloudSessionStorage({ origin = globalThis.location?.origin,
  projectUrl, getStorage = () => globalThis.localStorage, locks = globalThis.navigator?.locks,
  events = globalThis.window, nonce = () => globalThis.crypto.randomUUID() } = {}) {
  const allowed = origin === 'https://turni-cloud-dev.pages.dev'
    && projectUrl === 'https://duksuhxqrdbzqojnbjku.supabase.co';
  const key = 'turni:ordinary-auth:duksuhxqrdbzqojnbjku:v1';
  const intentKey = key + ':intent';
  let usable = allowed && typeof locks?.request === 'function';
  const token = value => typeof value === 'string' && value.trim().length > 0
    && !/^(sb_secret_|sbp_|sb_publishable_)/.test(value);
  function read() {
    if (!usable) return { ok: false, code: 'session-storage-unavailable' };
    try {
      const raw = getStorage().getItem(key), intent = getStorage().getItem(intentKey);
      const version = JSON.stringify([raw, intent]);
      if (raw === null) return { ok: true, version, session: null };
      const record = JSON.parse(raw);
      if (record?.version !== 1 || typeof record.stamp !== 'string'
        || Object.keys(record).sort().join(',') !== 'intent,session,stamp,version') throw new Error();
      const s = record.session;
      if (s !== null && (!s || Object.keys(s).sort().join(',') !== 'accessToken,expiresAt,refreshToken,userId'
        || typeof s.userId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s.userId)
        || !token(s.accessToken) || !token(s.refreshToken) || !Number.isSafeInteger(s.expiresAt) || s.expiresAt <= 0)) throw new Error();
      // A cancelled writer cannot resurrect a credential after logout, even if
      // another agent interleaved between its last check and setItem.
      return { ok: true, version, session: record.intent === intent ? s : null };
    } catch { return { ok: false, code: 'session-storage-unavailable' }; }
  }
  function matches(version) { const result = read(); return result.ok && result.version === version; }
  function write(version, session) {
    if (!matches(version)) return { ok: false, code: read().ok ? 'stale-request' : 'session-storage-unavailable' };
    try {
      // Whitelist fields: no password, recovery token, email or operation payload.
      const data = session === null ? null : { userId: session.userId, accessToken: session.accessToken,
        refreshToken: session.refreshToken, expiresAt: session.expiresAt };
      const intent = JSON.parse(version)[1];
      const next = JSON.stringify({ version: 1, stamp: nonce(), intent, session: data });
      getStorage().setItem(key, next);
      if (getStorage().getItem(intentKey) !== intent) {
        if (getStorage().getItem(key) === next) getStorage().removeItem(key);
        return { ok: false, code: 'stale-request' };
      }
      if (getStorage().getItem(key) !== next) return { ok: false, code: 'stale-request' };
      return { ok: true, version: JSON.stringify([next, intent]) };
    } catch { return { ok: false, code: 'session-storage-unavailable' }; }
  }
  function clear(expected) {
    if (!allowed) return { ok: true };
    try {
      const current = getStorage().getItem(key);
      const oldIntent = getStorage().getItem(intentKey);
      if (expected !== undefined && JSON.stringify([current, oldIntent]) !== expected) return { ok: false, code: 'stale-request' };
      // A tombstone fences requests started with an empty store before logout.
      const intent = nonce();
      getStorage().setItem(intentKey, intent);
      const next = JSON.stringify({ version: 1, stamp: nonce(), intent, session: null });
      getStorage().setItem(key, next);
      return { ok: true, version: JSON.stringify([next, intent]) };
    } catch {
      try { getStorage().removeItem(key); return { ok: true, version: JSON.stringify([null, getStorage().getItem(intentKey)]) }; }
      catch { return { ok: false, code: 'session-storage-clear-failed' }; }
    }
  }
  return Object.freeze({ read, write, clear, matches,
    run: operation => usable ? locks.request(key, { mode: 'exclusive' }, operation) : operation(),
    subscribe(callback) {
      if (!allowed || typeof events?.addEventListener !== 'function') return () => {};
      const listener = event => { if (event.key === key || event.key === intentKey || event.key === null) callback(); };
      events.addEventListener('storage', listener);
      return () => events.removeEventListener('storage', listener);
    }
  });
}
