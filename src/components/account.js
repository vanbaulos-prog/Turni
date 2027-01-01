import { createPasswordFields } from '../services/password-fields.js';
import { recoveryDiagnosticText } from '../services/recovery-pkce.js';
import { createProfileInterface } from './profile.js';

export function createAccountInterface({ document, getCloudContext, getPersistenceContext, isSuspended, canOpen, signIn, signOut, register, motion, cancelCalendarMotion = () => {},
  recoveryAvailable = () => false, requestRecovery, cancelRecovery = () => ({ ok: true }), isPersistenceContextCurrent = () => true,
  recoveryDiagnostic = () => null, profileCloud, profileAvailable = () => false, registrationProfileAvailable = () => false }) {
  const panel = document.getElementById('accountPanel');
  const opener = document.getElementById('openAccount');
  if (!panel || !opener) return;
  const app = document.querySelector('.app');
  const form = document.getElementById('accountForm');
  const email = document.getElementById('accountEmail');
  const password = document.getElementById('accountPassword');
  const confirmation = document.getElementById('accountConfirmation');
  const status = document.getElementById('accountStatus');
  const local = document.getElementById('accountLocal');
  const close = document.getElementById('accountClose');
  const submit = document.getElementById('accountSubmit');
  const registerButton = document.getElementById('accountRegister');
  const registerCancel = document.getElementById('accountRegisterCancel');
  const toggle = document.getElementById('accountPasswordToggle');
  const recoveryButton = document.getElementById('accountRecovery');
  const recoveryCancel = document.getElementById('accountRecoveryCancel');
  let recoveryMode = false;
  let registrationMode = false;
  let registrationAttempt = null;
  let recoveryAttempt = null;
  const profile = profileCloud ? createProfileInterface({ document, cloud: profileCloud, available: profileAvailable }) : null;
  const registrationFields = ['accountFirstName','accountLastName','accountDisplayName'].map(id => document.getElementById(id));
  function showRecoveryDiagnostic() {
    let snapshot;
    try { snapshot = recoveryDiagnostic(); } catch { /* No raw diagnostics. */ }
    document.getElementById('accountRecoveryDiagnosticCodes').textContent = recoveryDiagnosticText(snapshot);
  }
  document.getElementById('accountRecoveryDiagnosticRefresh').addEventListener('click', showRecoveryDiagnostic);
  const fields = createPasswordFields({ password, confirmation, status,
    guidance: document.getElementById('accountPasswordGuidance'), error: document.getElementById('accountPasswordError') });
  function renderMode() {
    document.getElementById('accountRecoveryDiagnostic').hidden = !recoveryMode || !recoveryAvailable();
    if (recoveryMode) showRecoveryDiagnostic();
    form.hidden = !!getCloudContext();
    document.getElementById('accountDescription').textContent = recoveryMode ? 'Richiedi un link per recuperare l’accesso.'
      : registrationMode ? 'Crea un account con email e password. Nessun invio finché non confermi.'
        : getCloudContext() ? 'Sessione cloud attiva. Qui trovi il profilo e l’uscita; le azioni sui calendari dipendono dal tuo ruolo.' : 'Accedi ai tuoi calendari cloud e condivisi.';
    document.getElementById('accountTitle').textContent = recoveryMode ? 'Recupero password' : registrationMode ? 'Crea account' : 'Account Turni';
    document.getElementById('accountPasswordField').hidden = recoveryMode;
    document.getElementById('accountProviders').hidden = recoveryMode || registrationMode;
    document.getElementById('accountRegistrationFields').hidden = !registrationMode;
    confirmation.required = registrationMode;
    confirmation.disabled = !registrationMode || busy;
    registrationFields.forEach(control => { control.required = registrationMode; control.disabled = !registrationMode || busy; });
    document.getElementById('accountProfileDeployment').hidden = registrationProfileAvailable();
    password.autocomplete = registrationMode ? 'new-password' : 'current-password';
    password.setAttribute('aria-describedby', registrationMode ? 'accountPasswordHelp accountPasswordError' : '');
    document.getElementById('accountRecoveryInstructions').hidden = !recoveryMode;
    registerButton.hidden = recoveryMode || registrationMode;
    recoveryButton.hidden = recoveryMode || registrationMode;
    registerCancel.hidden = !registrationMode;
    registerCancel.disabled = false;
    recoveryCancel.hidden = !recoveryMode;
    password.required = !recoveryMode;
    email.setAttribute('aria-describedby', recoveryMode ? 'accountRecoveryInstructions accountRecoveryNote' : '');
    submit.textContent = recoveryMode ? 'Invia link di recupero' : registrationMode ? 'Crea account' : 'Accedi';
    [email,password,submit,local,close,toggle,registerButton,recoveryButton,recoveryCancel].forEach(control => { control.disabled = busy; });
    if (recoveryMode) {
      password.disabled = true;
      submit.disabled = busy || !recoveryAvailable();
      // These controls can cancel a send without waiting for its response.
      recoveryCancel.disabled = close.disabled = local.disabled = false;
    }
    if (registrationMode) close.disabled = local.disabled = false;
    if (registrationMode && !registrationProfileAvailable()) submit.disabled = true;
  }
  function stopRegistration() {
    const attempt = registrationAttempt;
    registrationAttempt = null;
    attempt?.controller.abort();
    if (attempt) { busy = false; panel.setAttribute('aria-busy', 'false'); }
  }
  function stopRecovery(cancelSaved = false) {
    const attempt = recoveryAttempt;
    recoveryAttempt = null;
    attempt?.controller.abort();
    let result = { ok: true };
    if (attempt || cancelSaved) {
      try { result = cancelRecovery(); } catch { result = { ok: false }; }
    }
    if (attempt) {
      busy = false;
      form.setAttribute('aria-busy', 'false');
    }
    return result;
  }
  function resetPassword() {
    fields.reset();
    toggle.textContent = 'Mostra';
    toggle.setAttribute('aria-pressed', 'false');
  }
  toggle.addEventListener('click', () => {
    if (recoveryMode || busy) return;
    const visible = password.type === 'password';
    password.type = visible ? 'text' : 'password';
    toggle.textContent = visible ? 'Nascondi' : 'Mostra';
    toggle.setAttribute('aria-pressed', String(visible));
  });
  let busy = false;
  function show(message = '') {
    if (getCloudContext()) void profile?.refresh();
    stopRegistration();
    if (registrationMode) resetPassword();
    registrationMode = false;
    stopRecovery();
    recoveryMode = false;
    renderMode();
    const changing = panel.hidden;
    if (changing) { motion?.cancel(); cancelCalendarMotion(); }
    const ticket = changing ? motion?.prepare(app) : null;
    app.hidden = true;
    panel.hidden = false;
    const signedIn = !!getCloudContext();
    form.hidden = signedIn;
    document.getElementById('accountDescription').textContent = signedIn ? 'Sessione cloud attiva. Qui trovi il profilo e l’uscita; le azioni sui calendari dipendono dal tuo ruolo.' : 'Accedi ai tuoi calendari cloud e condivisi.';
    local.textContent = signedIn ? 'Esci e torna in locale' : 'Continua in locale';
    close.hidden = isSuspended();
    status.textContent = message;
    document.getElementById('accountTitle').focus();
    if (changing) motion?.play(ticket, panel);
  }
  function hide() {
    if (registrationMode) { stopRegistration(); registrationMode = false; resetPassword(); renderMode(); }
    if (recoveryAttempt) { stopRecovery(); renderMode(); }
    if (isSuspended() || busy) return;
    resetPassword();
    email.value = '';
    motion?.cancel();
    const ticket = motion?.prepare(panel);
    panel.hidden = true;
    app.hidden = false;
    opener.focus();
    motion?.play(ticket, app);
  }
  async function run(action, successMessage) {
    if (busy) return;
    busy = true;
    panel.setAttribute('aria-busy', 'true');
    renderMode();
    status.textContent = 'Operazione in corso…';
    try {
      const result = await action();
      if (result.ok && result.sessionWarning) show(result.sessionWarning === 'session-storage-clear-failed'
        ? `Accesso chiuso in questa pagina, ma il browser non consente di cancellare i dati di accesso salvati. Cancella i dati del sito prima di lasciare un dispositivo condiviso. ${result.remoteLogoutOk ? 'La revoca sul server è confermata.' : 'La revoca sul server non è confermata.'}`
        : 'Accesso chiuso su questo dispositivo. La revoca sul server non è confermata: verifica la connessione prima di lasciare un dispositivo condiviso.');
      else if (result.ok && result.persistence === 'memory') show('Accesso riuscito solo per questa pagina: il browser non consente di conservare e coordinare la sessione. Dopo una ricarica dovrai accedere di nuovo.');
      else if (result.ok && successMessage) show(successMessage);
      else if (result.ok) { busy = false; hide(); }
      else if (result.code === 'session-storage-clear-failed') show('Il browser non consente di rimuovere i dati di accesso precedenti. Nessun nuovo accesso è stato completato: controlla le autorizzazioni o cancella i dati del sito in questo profilo, oppure continua in locale.');
      else if (result.code === 'session-storage-unavailable') show('Conservazione o coordinamento dell’accesso non disponibili. Riprova oppure continua in locale.');
      else show(result.code === 'operation-pending' ? 'Operazione in corso. Riprova.' : 'Accesso non disponibile. Riprova o continua in locale.');
    } catch { show('Operazione non riuscita. Riprova.'); }
    finally {
      resetPassword();
      busy = false;
      panel.setAttribute('aria-busy', 'false');
      renderMode();
    }
  }
  opener.addEventListener('click', () => {
    if (!canOpen()) return;
    show();
  });
  close.addEventListener('click', hide);
  function cancelRecoveryView() {
    if (!recoveryMode) return;
    const cleanup = stopRecovery(recoveryAvailable());
    recoveryMode = false;
    renderMode();
    status.textContent = cleanup?.ok === false ? 'Pulizia del recupero non riuscita. Riprova prima di richiedere un altro link.' : '';
    email.focus();
  }
  recoveryButton.addEventListener('click', () => {
    if (busy || getCloudContext()) return;
    resetPassword();
    recoveryMode = true;
    renderMode();
    status.textContent = recoveryAvailable() ? '' : 'Invio non disponibile su questa origine o con questa configurazione. Usa il client https://turni-cloud-dev.pages.dev/.';
    email.focus();
  });
  recoveryCancel.addEventListener('click', cancelRecoveryView);
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && recoveryMode) { event.preventDefault(); cancelRecoveryView(); }
    else if (event.key === 'Escape' && registrationMode) { event.preventDefault(); cancelRegistrationView(); }
  });
  async function sendRecovery() {
    if (busy || panel.hidden || !recoveryMode || getCloudContext()) return;
    if (!recoveryAvailable() || !requestRecovery) {
      status.textContent = 'Invio non disponibile su questa origine o con questa configurazione. Usa il client https://turni-cloud-dev.pages.dev/.';
      return;
    }
    if (!email.reportValidity()) return;
    const captured = getPersistenceContext();
    const attempt = { controller: new AbortController() };
    recoveryAttempt = attempt;
    busy = true;
    form.setAttribute('aria-busy', 'true');
    renderMode();
    resetPassword();
    status.textContent = 'Richiesta del link in corso…';
    recoveryCancel.focus();
    const current = () => recoveryAttempt === attempt && !panel.hidden && recoveryMode;
    const sameContext = () => !getCloudContext() && (captured ? isPersistenceContextCurrent(captured) : !getPersistenceContext());
    try {
      const result = await requestRecovery(email.value.trim(), attempt.controller.signal);
      if (!current()) return;
      if (!sameContext()) { stopRecovery(true); status.textContent = ''; renderMode(); return; }
      showRecoveryDiagnostic();
      status.textContent = result?.ok ? 'Richiesta ricevuta. Se l’account esiste, riceverai un link per il recupero. Aprilo nello stesso browser e nella stessa scheda.'
        : result?.code === 'rate-limited' ? 'Troppe richieste. Attendi prima di riprovare.'
          : result?.code === 'recovery-storage-failed' ? 'Il browser non consente di conservare il recupero. Nessun nuovo invio disponibile: verifica lo storage e riprova.'
            : 'Richiesta non riuscita. Riprova o annulla il recupero.';
    } catch {
      if (current()) {
        if (!sameContext()) { stopRecovery(true); status.textContent = ''; renderMode(); return; }
        status.textContent = 'Richiesta non riuscita. Riprova o annulla il recupero.';
      }
    } finally {
      if (current()) {
        recoveryAttempt = null;
        busy = false;
        form.setAttribute('aria-busy', 'false');
        renderMode();
        if (document.activeElement === recoveryCancel) submit.focus();
      }
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (recoveryMode) { void sendRecovery(); return; }
    if (registrationMode) { void sendRegistration(); return; }
    void run(() => signIn(email.value.trim(), password.value));
  });
  registerButton.addEventListener('click', () => {
    if (!register || busy || recoveryMode || registrationMode || getCloudContext()) return;
    registrationMode = true;
    resetPassword();
    renderMode();
    status.textContent = '';
    email.focus();
  });
  function cancelRegistrationView() {
    if (!registrationMode) return;
    stopRegistration();
    registrationMode = false;
    resetPassword();
    renderMode();
    status.textContent = '';
    registerButton.focus();
  }
  registerCancel.addEventListener('click', cancelRegistrationView);
  async function sendRegistration() {
    if (!registrationMode || busy || panel.hidden || getCloudContext() || !register) return;
    if (!registrationProfileAvailable()) { status.textContent = 'Registrazione con profilo non ancora attivata sul server. I campi restano conservati.'; return; }
    const missing = registrationFields.find(control => !control.value.trim());
    if (missing) { missing.setAttribute('aria-invalid', 'true'); status.textContent = 'Compila nome, cognome e nome visualizzato.'; missing.focus(); return; }
    registrationFields.forEach(control => control.setAttribute('aria-invalid', 'false'));
    if (!email.reportValidity() || !fields.validate() || !form.reportValidity()) return;
    const captured = getPersistenceContext();
    const attempt = { controller: new AbortController() };
    registrationAttempt = attempt;
    const current = () => registrationAttempt === attempt && registrationMode && !panel.hidden;
    const sameContext = () => !getCloudContext() && (captured ? isPersistenceContextCurrent(captured) : !getPersistenceContext());
    busy = true;
    panel.setAttribute('aria-busy', 'true');
    renderMode();
    status.textContent = 'Creazione account in corso…';
    if ([password, confirmation, submit].includes(document.activeElement)) registerCancel.focus();
    try {
      const task = register(email.value.trim(), password.value, attempt.controller.signal, {
        first_name: registrationFields[0].value.trim(), last_name: registrationFields[1].value.trim(), display_name: registrationFields[2].value.trim()
      });
      resetPassword();
      const result = await task;
      if (!current()) return;
      if (!sameContext()) { stopRegistration(); registrationMode = false; resetPassword(); status.textContent = ''; renderMode(); return; }
      registrationAttempt = null;
      busy = false;
      panel.setAttribute('aria-busy', 'false');
      renderMode();
      if (result?.ok) show('Richiesta ricevuta. Se necessario, verifica la tua email prima di accedere.');
      else if (result?.code === 'weak-password') fields.serverError();
      else status.textContent = result?.code === 'rate-limited' ? 'Troppe richieste. Attendi prima di riprovare.' : 'Registrazione non riuscita. Riprova o torna all’accesso.';
    } catch {
      if (current()) {
        resetPassword();
        if (sameContext()) status.textContent = 'Registrazione non riuscita. Riprova o torna all’accesso.';
        else { stopRegistration(); registrationMode = false; status.textContent = ''; renderMode(); }
      }
    } finally {
      if (registrationAttempt === attempt) {
        registrationAttempt = null;
        busy = false;
        panel.setAttribute('aria-busy', 'false');
        renderMode();
      }
    }
  }
  local.addEventListener('click', () => {
    if (registrationMode) { stopRegistration(); registrationMode = false; resetPassword(); renderMode(); }
    if (recoveryAttempt) { stopRecovery(); renderMode(); }
    if (getPersistenceContext()?.backend === 'local' && !isSuspended()) hide();
    else void run(signOut);
  });
  return { show, refreshProfile: () => profile?.refresh(), hasPendingProfileChanges: () => profile?.hasPendingChanges() === true, contextChanged() {
    profile?.clear();
    registrationFields.forEach(control => { control.value = ''; });
    stopRegistration();
    registrationMode = false;
    stopRecovery(recoveryMode && recoveryAvailable());
    recoveryMode = false;
    status.textContent = '';
    resetPassword();
    renderMode();
  } };
}

