import { consumeRecoveryCallback } from '../services/recovery-callback.js';
import { createPasswordFields } from '../services/password-fields.js';
import { recoveryDiagnosticText } from '../services/recovery-pkce.js';

const diagnosticMessage = (code, snapshot) => {
  if (code === 'verifier-expired') return 'Il recupero locale è scaduto. Richiedi un nuovo link e aprilo entro 15 minuti nella stessa scheda.';
  if (code === 'verifier-malformed') return 'I dati locali del recupero non sono validi. Richiedi un nuovo link da questa scheda.';
  if (code === 'verifier-consumed') return 'Il verifier locale è già stato consumato da un tentativo. Richiedi un nuovo link.';
  if (snapshot?.request === 'send-pending') return 'La richiesta di invio risulta ancora pendente e il verifier non è disponibile. Torna al client per controllare l’esito; attendi prima di richiedere un nuovo link.';
  if (snapshot?.request === 'send-rate-limited') return 'L’invio è stato limitato e il verifier locale è stato rimosso. Attendi prima di richiedere un nuovo link.';
  if (snapshot?.request === 'send-failed') return 'L’invio non è stato confermato e il verifier locale è stato rimosso. Richiedi un nuovo link quando il servizio è disponibile.';
  if (snapshot?.request === 'request-invalidated' || code === 'verifier-invalidated') return 'Il recupero locale è stato annullato o invalidato da un cambio di contesto. Richiedi un nuovo link.';
  if (snapshot?.storage === 'storage-context-unconfirmed') return 'Verifier mancante: in questo contesto non risulta la richiesta originale. Potrebbe essere un’altra scheda o uno storage svuotato. Torna alla scheda richiedente oppure richiedi un nuovo link.';
  return 'Verifier mancante in questo contesto. Richiedi un nuovo link nella stessa scheda e attendi la conferma dell’invio prima di aprirlo.';
};

const verificationMessage = code => code === 'callback-empty'
  ? 'Questa pagina è stata aperta senza un codice di recupero. Nessuna verifica avviata: l’eventuale richiesta locale è stata conservata. Torna al client per gestire il recupero; un link già usato può richiedere un nuovo invio.'
  : code === 'invalid-callback' ? 'Il link non contiene un codice di recupero valido. Nessuna verifica avviata: l’eventuale richiesta locale è stata conservata. Torna al client per gestire il recupero.'
    : code === 'recovery-verifier-missing'
  ? 'Verifier mancante, scaduto o già usato. Il recupero deve continuare nella scheda e nel browser che lo hanno richiesto. Richiedi un nuovo link da questo dispositivo.'
  : code === 'recovery-storage-failed' ? 'Il browser non consente di leggere o cancellare il recupero. Nessuna verifica completata: richiedi un nuovo link dopo aver ripristinato lo storage.'
    : code === 'callback-cleanup-failed' ? 'Impossibile ripulire il link. Nessuna verifica avviata. Chiudi questa pagina e richiedi un nuovo link.'
      : code === 'rate-limited' ? 'Troppe richieste. Attendi prima di richiedere un nuovo link.'
        : code === 'network-error' ? 'Verifica non completata. Quando la connessione sarà disponibile, richiedi un nuovo link.'
          : 'Link o sessione di recupero non validi, scaduti o già usati. Richiedi un nuovo link.';

export function createRecoveryPage({ document, session, verifierStore, href, redirectTo, replaceUrl }) {
  const title = document.getElementById('recoveryTitle');
  const form = document.getElementById('recoveryForm');
  const password = document.getElementById('recoveryPassword');
  const confirmation = document.getElementById('recoveryConfirmation');
  const submit = document.getElementById('recoverySubmit');
  const cancelButton = document.getElementById('recoveryCancel');
  const returnLink = document.getElementById('recoveryReturn');
  const status = document.getElementById('accountStatus');
  const fields = createPasswordFields({ password, confirmation, status,
    guidance: document.getElementById('recoveryPasswordGuidance'), error: document.getElementById('recoveryPasswordError') });
  let phase = 'initial';
  let generation = 0;
  let operation = null;
  let startTask;
  let evidence;
  let rejectedBeforeConsumption = false;
  function noteDiagnostic(code) {
    try { verifierStore.noteCallback?.(code); } catch { /* Optional, never controls Auth. */ }
    let snapshot;
    try { snapshot = verifierStore.inspect?.(); } catch { /* No error details. */ }
    document.getElementById('recoveryDiagnosticCodes').textContent = recoveryDiagnosticText({ ...snapshot,
      ...(evidence ? { storage: evidence.storage, request: evidence.request, verifier: evidence.verifier } : {}), callback: code });
  }

  function clearPasswords() {
    fields.reset();
  }
  function ownsFocus() {
    return [title, password, confirmation, submit, cancelButton].includes(document.activeElement);
  }
  function finish(message, focus = true) {
    const shouldFocus = focus && ownsFocus();
    phase = 'done';
    form.hidden = true;
    form.setAttribute('aria-busy', 'false');
    password.disabled = confirmation.disabled = submit.disabled = true;
    cancelButton.hidden = true;
    clearPasswords();
    status.textContent = message;
    if (shouldFocus) title.focus();
  }
  function cancel(focus = true) {
    const wasUpdating = phase === 'updating';
    const wasDone = phase === 'done';
    generation++;
    href = null;
    operation?.abort();
    operation = null;
    session.invalidate();
    let cleanupFailed = false;
    if (!rejectedBeforeConsumption) {
      try { verifierStore.clear(); } catch { cleanupFailed = true; }
    }
    clearPasswords();
    if (wasDone) return;
    noteDiagnostic('callback-cancelled');
    finish((wasUpdating
      ? 'Operazione annullata su questo dispositivo. La password potrebbe essere stata aggiornata: prova ad accedere o richiedi un nuovo link.'
      : 'Recupero annullato. La sessione temporanea su questo dispositivo è stata chiusa. Richiedi un nuovo link per riprovare.')
      + (cleanupFailed ? ' Non è stato possibile confermare la pulizia dello storage.' : ''), focus);
  }
  function checkSession() {
    if (phase === 'ready' && !session.getContext()) {
      session.invalidate();
      finish(verificationMessage('session-expired'));
    }
  }

  async function initialize() {
    const attempt = ++generation;
    phase = 'verifying';
    form.hidden = true;
    cancelButton.disabled = false;
    status.textContent = 'Verifica del link di recupero in corso…';
    if (!document.activeElement || document.activeElement === document.body) title.focus();
    const callback = consumeRecoveryCallback({ href, redirectTo, replaceUrl, verifierStore });
    // Drop the URL from this controller once the one-time callback has been read.
    href = null;
    if (!callback.ok) {
      rejectedBeforeConsumption = callback.code === 'callback-empty' || callback.code === 'invalid-callback';
      let snapshot;
      try { snapshot = verifierStore.inspect?.(); } catch { /* No raw errors. */ }
      if (callback.diagnostic) evidence = { ...snapshot, storage: callback.storage, verifier: callback.diagnostic };
      noteDiagnostic(callback.code === 'callback-cleanup-failed' ? 'callback-cleanup-failed'
        : callback.code === 'callback-empty' ? 'callback-empty'
          : callback.code === 'invalid-callback' ? 'callback-invalid' : 'callback-verifier-rejected');
      session.invalidate();
      finish(callback.diagnostic ? diagnosticMessage(callback.diagnostic, evidence) : verificationMessage(callback.code));
      return;
    }
    noteDiagnostic('exchange-pending');
    operation = new AbortController();
    try {
      const result = await session.exchangeRecoveryCode(callback.code, callback.verifier, operation.signal);
      if (attempt !== generation) return;
      operation = null;
      if (!result?.ok || !session.getContext()) {
        noteDiagnostic('exchange-failed');
        session.invalidate();
        finish(verificationMessage(result?.code));
        return;
      }
      phase = 'ready';
      noteDiagnostic('session-ready');
      fields.refresh();
      form.hidden = false;
      password.disabled = confirmation.disabled = submit.disabled = false;
      status.textContent = 'Link verificato. Inserisci e conferma la nuova password.';
      if (document.activeElement === title) password.focus();
    } catch {
      if (attempt !== generation) return;
      operation = null;
      session.invalidate();
      noteDiagnostic('exchange-failed');
      finish(verificationMessage('network-error'));
    }
  }

  async function update() {
    if (phase !== 'ready') return;
    if (!fields.validate() || !form.reportValidity()) return;
    checkSession();
    if (phase !== 'ready') return;
    const attempt = ++generation;
    const moveFocus = ownsFocus();
    phase = 'updating';
    noteDiagnostic('password-update-pending');
    operation = new AbortController();
    form.setAttribute('aria-busy', 'true');
    status.textContent = 'Aggiornamento della password in corso…';
    password.disabled = confirmation.disabled = submit.disabled = true;
    if (moveFocus) cancelButton.focus();
    let task;
    try {
      task = session.updatePassword(password.value, operation.signal);
      // No password remains in the DOM while the request/remote revocation is pending.
      clearPasswords();
      const result = await task;
      if (attempt !== generation) return;
      operation = null;
      if (result?.ok) {
        noteDiagnostic('password-updated');
        finish('Password aggiornata. Torna al client di sviluppo ed effettua un nuovo accesso.'
          + (result.revocation?.ok === true ? '' : ' La revoca remota non è confermata; la sessione temporanea su questo dispositivo è stata chiusa.'));
      } else if (result?.code === 'weak-password') {
        noteDiagnostic('password-update-failed');
        finish('Il servizio ha rifiutato la password perché troppo debole o non conforme ai suoi requisiti. La sessione temporanea è chiusa: richiedi un nuovo link e scegli una password diversa.');
      } else {
        noteDiagnostic('password-update-failed');
        finish('Aggiornamento non riuscito o non confermato. Prova ad accedere con la nuova password; se necessario richiedi un nuovo link.'
          + (result?.revocation?.ok === false ? ' La revoca remota non è confermata.' : ''));
      }
    } catch {
      if (attempt === generation) {
        noteDiagnostic('password-update-failed');
        finish('Aggiornamento non confermato. Prova ad accedere con la nuova password o richiedi un nuovo link.');
      }
    } finally {
      if (attempt === generation) {
        operation = null;
        clearPasswords();
        session.invalidate();
      }
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); void update(); });
  cancelButton.addEventListener('click', () => cancel());
  returnLink.addEventListener('click', () => cancel(false));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && phase !== 'done') { event.preventDefault(); cancel(); }
  });
  return Object.freeze({ start() {
    if (!startTask) startTask = phase === 'done' ? Promise.resolve() : initialize();
    return startTask;
  }, cancel, checkSession,
    leave: () => cancel(false) });
}
