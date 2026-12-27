import { createRecoveryVerifierStore } from './recovery-pkce.js';
import { createRecoveryRequest } from './recovery-request.js';

export const RECOVERY_ORIGIN = 'https://turni-cloud-dev.pages.dev';
export const RECOVERY_REDIRECT = RECOVERY_ORIGIN + '/recovery/';

// Explicit deployment allowlist, independent of the hosting origin or URL input.
export function createRecoveryBootstrap({ transport, origin, redirectTo, getStorage = () => globalThis.sessionStorage, createPkce } = {}) {
  const unavailable = Object.freeze({ available: false, redirectTo: null, recoveryRequest: null });
  let redirect;
  try {
    if (origin !== RECOVERY_ORIGIN || redirectTo !== RECOVERY_REDIRECT) return unavailable;
    redirect = new URL(redirectTo);
    if (redirect.protocol !== 'https:' || redirect.origin !== new URL(origin).origin
      || redirect.username || redirect.password || redirect.search || redirect.hash
      || typeof getStorage !== 'function') return unavailable;
  } catch { return unavailable; }
  // Resolve browser storage only on use; denial must not prevent local startup.
  const verifierStore = createRecoveryVerifierStore({ diagnostics: true, storage: {
    getItem: key => getStorage().getItem(key),
    setItem: (key, value) => getStorage().setItem(key, value),
    removeItem: key => getStorage().removeItem(key)
  } });
  const coordinator = createRecoveryRequest({ transport, verifierStore, createPkce });
  const recoveryRequest = Object.freeze({
    request(email, target, signal) {
      if (target !== RECOVERY_REDIRECT) return Promise.resolve({ ok: false, code: 'invalid-input', retryable: false });
      return coordinator.request(email, RECOVERY_REDIRECT, signal);
    },
    invalidate: coordinator.invalidate,
    getDiagnostic: verifierStore.inspect
  });
  return Object.freeze({ available: true, redirectTo: redirect.href, recoveryRequest });
}
