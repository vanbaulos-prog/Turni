import { consumeRecoveryCallback } from '../services/recovery-callback.js';

const verificationMessage = code => code === 'recovery-verifier-missing'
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
  let phase = 'initial';
  let generation = 0;
  let operation = null;
  let startTask;

  function clearPasswords() {
    password.value = confirmation.value = '';
    password.type = confirmation.type = 'password';
    confirmation.setCustomValidity('');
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
    try { verifierStore.clear(); } catch { cleanupFailed = true; }
    clearPasswords();
    if (wasDone) return;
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
    if (!callback.ok) { session.invalidate(); finish(verificationMessage(callback.code)); return; }
    operation = new AbortController();
    try {
      const result = await session.exchangeRecoveryCode(callback.code, callback.verifier, operation.signal);
      if (attempt !== generation) return;
      operation = null;
      if (!result?.ok || !session.getContext()) {
        session.invalidate();
        finish(verificationMessage(result?.code));
        return;
      }
      phase = 'ready';
      form.hidden = false;
      password.disabled = confirmation.disabled = submit.disabled = false;
      status.textContent = 'Link verificato. Inserisci e conferma la nuova password.';
      if (document.activeElement === title) password.focus();
    } catch {
      if (attempt !== generation) return;
      operation = null;
      session.invalidate();
      finish(verificationMessage('network-error'));
    }
  }

  async function update() {
    if (phase !== 'ready') return;
    confirmation.setCustomValidity('');
    if (!form.reportValidity()) return;
    if (!password.value.trim()) {
      status.textContent = 'Inserisci una nuova password valida.';
      password.focus();
      return;
    }
    if (password.value !== confirmation.value) {
      confirmation.setCustomValidity('Le password non coincidono.');
      status.textContent = 'Le password non coincidono. Correggi la conferma.';
      confirmation.focus();
      return;
    }
    checkSession();
    if (phase !== 'ready') return;
    const attempt = ++generation;
    const moveFocus = ownsFocus();
    phase = 'updating';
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
        finish('Password aggiornata. Torna al client di sviluppo ed effettua un nuovo accesso.'
          + (result.revocation?.ok === true ? '' : ' La revoca remota non è confermata; la sessione temporanea su questo dispositivo è stata chiusa.'));
      } else {
        finish('Aggiornamento non riuscito o non confermato. Prova ad accedere con la nuova password; se necessario richiedi un nuovo link.'
          + (result?.revocation?.ok === false ? ' La revoca remota non è confermata.' : ''));
      }
    } catch {
      if (attempt === generation) {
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

  for (const input of [password, confirmation]) {
    input.addEventListener('input', () => confirmation.setCustomValidity(''));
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
