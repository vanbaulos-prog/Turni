// Advisory feedback only: the server's actual password policy remains authoritative.
// Never retain, echo, normalize or serialize a password for this feedback.
export function passwordGuidance(value) {
  if (!value) return 'Consiglio: usa almeno 15 caratteri, una password unica e un gestore di password.';
  if (/^(.)\1+$/u.test(value)) return 'Le ripetizioni evidenti sono facili da indovinare. Preferisci una password unica generata o una frase lunga.';
  if (Array.from(value).length < 15) return 'Password breve rispetto al consiglio di 15 caratteri. Aggiungi lunghezza; i requisiti effettivi restano quelli del servizio.';
  return 'Lunghezza consigliata raggiunta. Non è una garanzia di robustezza: evita parole prevedibili, dati personali e password già usate.';
}

export function createPasswordFields({ password, confirmation, guidance, error, status }) {
  function clearError() {
    for (const input of [password, confirmation]) {
      input.setCustomValidity('');
      input.setAttribute('aria-invalid', 'false');
    }
    error.textContent = '';
  }
  function invalid(input, message) {
    error.textContent = message;
    input.setCustomValidity(message);
    input.setAttribute('aria-invalid', 'true');
    status.textContent = 'Correggi il campo password indicato.';
    input.focus();
    return false;
  }
  function refresh() {
    const message = passwordGuidance(password.value);
    // No character counts or password fragments in announcements; update only
    // when the advisory category changes, not for every keystroke.
    if (guidance.textContent !== message) guidance.textContent = message;
  }
  for (const input of [password, confirmation]) {
    for (const event of ['input', 'change']) input.addEventListener(event, () => {
      clearError();
      if (status.textContent === 'Correggi il campo password indicato.') status.textContent = '';
      refresh();
    });
  }
  return Object.freeze({ refresh,
    validate() {
      clearError();
      refresh();
      if (!password.value.trim()) return invalid(password, 'Inserisci una password.');
      if (!confirmation.value) return invalid(confirmation, 'Ripeti la password.');
      if (password.value !== confirmation.value) return invalid(confirmation, 'Le password non coincidono.');
      return true;
    },
    serverError() { return invalid(password, 'Il servizio ha rifiutato la password perché troppo debole o non conforme ai suoi requisiti. Scegline una diversa.'); },
    reset() {
      password.value = confirmation.value = '';
      password.type = confirmation.type = 'password';
      clearError();
      refresh();
    }
  });
}
