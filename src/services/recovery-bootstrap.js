import { createRecoveryVerifierStore } from './recovery-pkce.js';
import { createRecoveryRequest } from './recovery-request.js';

// The redirect is public configuration, never taken from query/hash input.
// Deploy the callback on the same origin before explicitly enabling this block.
export function createRecoveryBootstrap({ transport, origin, redirectTo, getStorage = () => globalThis.sessionStorage, createPkce } = {}) {
  const unavailable = Object.freeze({ available: false, redirectTo: null, recoveryRequest: null });
  let redirect;
  try {
    redirect = new URL(redirectTo);
    if (redirect.protocol !== 'https:' || redirect.origin !== new URL(origin).origin
      || redirect.username || redirect.password || redirect.search || redirect.hash
      || typeof getStorage !== 'function') return unavailable;
  } catch { return unavailable; }
  // Resolve browser storage only on use; denial must not prevent local startup.
  const verifierStore = createRecoveryVerifierStore({ storage: {
    getItem: key => getStorage().getItem(key),
    setItem: (key, value) => getStorage().setItem(key, value),
    removeItem: key => getStorage().removeItem(key)
  } });
  const recoveryRequest = createRecoveryRequest({ transport, verifierStore, createPkce });
  return Object.freeze({ available: true, redirectTo: redirect.href, recoveryRequest });
}
