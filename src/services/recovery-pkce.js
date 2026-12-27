// Recovery-only state. Never stores passwords or session tokens.
const key = 'turni.recovery.pkce.v1';
const diagnosticKey = 'turni.recovery.status.v1';
const requestCodes = new Set(['request-unobserved', 'send-pending', 'send-succeeded', 'send-failed', 'send-rate-limited', 'request-invalidated']);
const verifierCodes = new Set(['verifier-absent', 'verifier-valid', 'verifier-expired', 'verifier-malformed', 'verifier-consumed', 'verifier-invalidated', 'recovery-storage-failed']);
const callbackCodes = new Set(['callback-unobserved', 'callback-empty', 'callback-invalid', 'callback-cleanup-failed', 'callback-load-failed', 'callback-verifier-rejected', 'exchange-pending', 'exchange-failed', 'session-ready', 'callback-cancelled', 'password-update-pending', 'password-update-failed', 'password-updated']);
const storageCodes = new Set(['storage-context-known', 'storage-context-unconfirmed', 'storage-unavailable']);

// Render only allowlisted status codes, even when storage or callers are malformed.
export function recoveryDiagnosticText(snapshot) {
  return [requestCodes.has(snapshot?.request) ? snapshot.request : 'request-unobserved',
    verifierCodes.has(snapshot?.verifier) ? snapshot.verifier : 'verifier-absent',
    storageCodes.has(snapshot?.storage) ? snapshot.storage : 'storage-context-unconfirmed',
    callbackCodes.has(snapshot?.callback) ? snapshot.callback : 'callback-unobserved'].join(' · ');
}
const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function createRecoveryPkce(crypto = globalThis.crypto) {
  if (!crypto?.getRandomValues || !crypto?.subtle) throw new Error('secure-crypto-required');
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return Object.freeze({ verifier, challenge: encode(new Uint8Array(digest)) });
}

export function createRecoveryVerifierStore({ storage, now = Date.now, ttlMs = 15 * 60 * 1000, diagnostics = false }) {
  if (!storage || !Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new TypeError('invalid-recovery-store');
  function readStatus() {
    if (!diagnostics) return null;
    try {
      const data = JSON.parse(storage.getItem(diagnosticKey) || 'null');
      if (!data || !requestCodes.has(data.request) || !verifierCodes.has(data.verifier)
        || !callbackCodes.has(data.callback)) return null;
      return { request: data.request, verifier: data.verifier, callback: data.callback };
    } catch { return null; }
  }
  function note(change) {
    if (!diagnostics) return;
    const previous = readStatus() ?? { request: 'request-unobserved', verifier: 'verifier-absent', callback: 'callback-unobserved' };
    const next = { ...previous };
    if (requestCodes.has(change.request)) next.request = change.request;
    if (verifierCodes.has(change.verifier)) next.verifier = change.verifier;
    if (callbackCodes.has(change.callback)) next.callback = change.callback;
    try { storage.setItem(diagnosticKey, JSON.stringify(next)); } catch { /* Diagnostics never change Auth behavior. */ }
  }
  function classify(raw) {
    if (!raw) return 'verifier-absent';
    try {
      const record = JSON.parse(raw);
      if (!valid(record?.verifier) || !Number.isSafeInteger(record?.issuedAt)) return 'verifier-malformed';
      const age = now() - record.issuedAt;
      if (!Number.isFinite(age) || age < 0 || age >= ttlMs) return 'verifier-expired';
      return 'verifier-valid';
    } catch { return 'verifier-malformed'; }
  }
  function absentCode(status) {
    return ['verifier-expired', 'verifier-malformed', 'verifier-consumed', 'verifier-invalidated'].includes(status?.verifier)
      ? status.verifier : 'verifier-absent';
  }
  function inspect() {
    try {
      const raw = storage.getItem(key);
      const status = readStatus();
      return Object.freeze({ request: status?.request ?? 'request-unobserved',
        verifier: raw ? classify(raw) : absentCode(status),
        storage: raw || status ? 'storage-context-known' : 'storage-context-unconfirmed',
        callback: status?.callback ?? 'callback-unobserved' });
    } catch {
      return Object.freeze({ request: 'request-unobserved', verifier: 'recovery-storage-failed',
        storage: 'storage-unavailable', callback: 'callback-unobserved' });
    }
  }
  function clear(reason = 'verifier-invalidated') {
    storage.removeItem(key);
    note({ verifier: verifierCodes.has(reason) ? reason : 'verifier-invalidated' });
  }
  function save(verifier) {
    if (!valid(verifier)) throw new TypeError('invalid-verifier');
    const issuedAt = now();
    if (!Number.isSafeInteger(issuedAt)) throw new Error('invalid-clock');
    storage.setItem(key, JSON.stringify({ verifier, issuedAt }));
    note({ verifier: 'verifier-valid' });
  }
  function consumeDetailed() {
    const raw = storage.getItem(key);
    const previous = readStatus();
    // Remove before parsing or returning: failed exchanges require a fresh request.
    storage.removeItem(key);
    const code = raw ? classify(raw) : absentCode(previous);
    note({ verifier: code === 'verifier-valid' ? 'verifier-consumed' : code });
    if (code !== 'verifier-valid') return { ok: false, code,
      storage: raw || previous ? 'storage-context-known' : 'storage-context-unconfirmed' };
    return { ok: true, verifier: JSON.parse(raw).verifier };
  }
  function consume() { const result = consumeDetailed(); return result.ok ? result.verifier : null; }
  return Object.freeze({ save, consume, clear, consumeDetailed, inspect,
    noteRequest: code => note({ request: code, ...(code === 'send-pending' ? { callback: 'callback-unobserved' } : {}) }),
    noteCallback: code => note({ callback: code }) });
}
