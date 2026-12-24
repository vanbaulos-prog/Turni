export function createAccountInterface({ document, getCloudContext, getPersistenceContext, isSuspended, canOpen, signIn, signOut, register, motion, cancelCalendarMotion = () => {} }) {
  const panel = document.getElementById('accountPanel');
  const opener = document.getElementById('openAccount');
  if (!panel || !opener) return;
  const app = document.querySelector('.app');
  const form = document.getElementById('accountForm');
  const email = document.getElementById('accountEmail');
  const password = document.getElementById('accountPassword');
  const status = document.getElementById('accountStatus');
  const local = document.getElementById('accountLocal');
  const close = document.getElementById('accountClose');
  const submit = document.getElementById('accountSubmit');
  const registerButton = document.getElementById('accountRegister');
  const toggle = document.getElementById('accountPasswordToggle');
  function resetPassword() {
    password.value = '';
    password.type = 'password';
    toggle.textContent = 'Mostra';
    toggle.setAttribute('aria-pressed', 'false');
  }
  toggle.addEventListener('click', () => {
    const visible = password.type === 'password';
    password.type = visible ? 'text' : 'password';
    toggle.textContent = visible ? 'Nascondi' : 'Mostra';
    toggle.setAttribute('aria-pressed', String(visible));
  });
  let busy = false;
  function show(message = '') {
    const changing = panel.hidden;
    if (changing) { motion?.cancel(); cancelCalendarMotion(); }
    const ticket = changing ? motion?.prepare(app) : null;
    app.hidden = true;
    panel.hidden = false;
    const signedIn = !!getCloudContext();
    form.hidden = signedIn;
    document.getElementById('accountDescription').textContent = signedIn ? 'Sessione cloud attiva. I calendari sono attualmente in sola lettura.' : 'Accedi ai tuoi calendari cloud e condivisi.';
    local.textContent = signedIn ? 'Esci e torna in locale' : 'Continua in locale';
    close.hidden = isSuspended();
    status.textContent = message;
    document.getElementById('accountTitle').focus();
    if (changing) motion?.play(ticket, panel);
  }
  function hide() {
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
    [email,password,submit,local,close,toggle,registerButton].forEach(control => { control.disabled = true; });
    status.textContent = 'Operazione in corso…';
    try {
      const result = await action();
      if (result.ok && successMessage) show(successMessage);
      else if (result.ok) { busy = false; hide(); }
      else show(result.code === 'operation-pending' ? 'Operazione in corso. Riprova.' : 'Accesso non disponibile. Riprova o continua in locale.');
    } catch { show('Operazione non riuscita. Riprova.'); }
    finally {
      resetPassword();
      busy = false;
      panel.setAttribute('aria-busy', 'false');
      [email,password,submit,local,close,toggle,registerButton].forEach(control => { control.disabled = false; });
    }
  }
  opener.addEventListener('click', () => {
    if (!canOpen()) return;
    show();
  });
  close.addEventListener('click', hide);
  form.addEventListener('submit', event => {
    event.preventDefault();
    void run(() => signIn(email.value.trim(), password.value));
  });
  registerButton.addEventListener('click', () => {
    if (!register || busy || getCloudContext()) return;
    if (!form.reportValidity()) return;
    void run(() => register(email.value.trim(), password.value), 'Richiesta ricevuta. Se necessario, verifica la tua email prima di accedere.');
  });
  local.addEventListener('click', () => {
    if (getPersistenceContext()?.backend === 'local' && !isSuspended()) hide();
    else void run(signOut);
  });
  return { show };
}

