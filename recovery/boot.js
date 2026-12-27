// Classic, parser-blocking entry. Keep the original URL only in this closure.
(() => {
  const href = window.location.href;
  const redirectTo = new URL('./', document.currentScript.src).href;
  let left = false;
  const onLeave = () => { left = true; };
  window.addEventListener('pagehide', onLeave, { once: true });
  const ready = document.readyState === 'loading'
    ? new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }))
    : Promise.resolve();
  const fail = async (message, code = 'callback-load-failed') => {
    await ready;
    if (left) return;
    document.getElementById('accountStatus').textContent = message;
    const details = document.getElementById('recoveryDiagnosticCodes');
    if (details) details.textContent = code;
    document.getElementById('recoveryCancel').hidden = true;
    if (!document.activeElement || document.activeElement === document.body) {
      document.getElementById('recoveryTitle').focus();
    }
  };
  try {
    window.history.replaceState(null, '', redirectTo);
  } catch {
    void fail('Impossibile ripulire il link. Nessuna verifica avviata. Chiudi questa pagina e richiedi un nuovo link.', 'callback-cleanup-failed');
    return;
  }
  const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (systemTheme) {
    const applyTheme = () => { document.documentElement.dataset.theme = systemTheme.matches ? 'dark' : 'light'; };
    applyTheme();
    systemTheme.addEventListener?.('change', applyTheme);
  }
  Promise.all([ready, import('../src/recovery-page.js')]).then(([, module]) => {
    if (left) return;
    return module.startRecoveryPage({ document, window, href, redirectTo,
      replaceUrl: url => window.history.replaceState(null, '', url) });
  }).catch(() => fail('Impossibile caricare il recupero. Nessun esito confermato: verifica la connessione e richiedi un nuovo link.'))
    .finally(() => window.removeEventListener('pagehide', onLeave));
})();
