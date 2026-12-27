import { cloudPublicConfig } from './services/cloud-public-config.js';
import { createCloudAuthTransport } from './services/cloud-auth-transport.js';
import { createRecoverySession } from './services/recovery-session.js';
import { createRecoveryVerifierStore } from './services/recovery-pkce.js';
import { createRecoveryPage } from './components/recovery.js';

// Dedicated entry: no applicationCloud, normal Auth provider, persistence or app.js.
export function startRecoveryPage({ document, window, href, redirectTo, replaceUrl, fetch: fetchRequest = globalThis.fetch }) {
  const transport = createCloudAuthTransport({ ...cloudPublicConfig, fetch: fetchRequest });
  const session = createRecoverySession({ transport });
  const verifierStore = createRecoveryVerifierStore({ diagnostics: true, storage: {
    getItem: key => window.sessionStorage.getItem(key),
    setItem: (key, value) => window.sessionStorage.setItem(key, value),
    removeItem: key => window.sessionStorage.removeItem(key)
  } });
  const page = createRecoveryPage({ document, session, verifierStore, href, redirectTo, replaceUrl });
  window.addEventListener('pagehide', page.leave, { once: true });
  window.addEventListener('focus', page.checkSession);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') page.checkSession();
  });
  return page.start();
}
