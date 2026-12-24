// Recovery-only state. Never stores passwords or session tokens.
const key = 'turni.recovery.pkce.v1';
const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function createRecoveryPkce(crypto = globalThis.crypto) {
  if (!crypto?.getRandomValues || !crypto?.subtle) throw new Error('secure-crypto-required');
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return Object.freeze({ verifier, challenge: encode(new Uint8Array(digest)) });
}

export function createRecoveryVerifierStore({ storage, now = Date.now, ttlMs = 15 * 60 * 1000 }) {
  if (!storage || !Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new TypeError('invalid-recovery-store');
  function clear() { storage.removeItem(key); }
  function save(verifier) {
    if (!valid(verifier)) throw new TypeError('invalid-verifier');
    const issuedAt = now();
    if (!Number.isSafeInteger(issuedAt)) throw new Error('invalid-clock');
    storage.setItem(key, JSON.stringify({ verifier, issuedAt }));
  }
  function consume() {
    const raw = storage.getItem(key);
    // Remove before parsing or returning: failed exchanges require a fresh request.
    clear();
    if (!raw) return null;
    try {
      const record = JSON.parse(raw);
      const age = now() - record?.issuedAt;
      if (!valid(record?.verifier) || !Number.isSafeInteger(record.issuedAt)
        || !Number.isFinite(age) || age < 0 || age >= ttlMs) return null;
      return record.verifier;
    } catch { return null; }
  }
  return Object.freeze({ save, consume, clear });
}
