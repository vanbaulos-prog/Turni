import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountInterface } from '../src/components/account.js';

function fixture(overrides = {}) {
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: id === 'accountPanel', value: '', type: id === 'accountPassword' ? 'password' : '',
      attributes: {}, handlers: {}, disabled: false,
      setAttribute(k,v) { this.attributes[k] = v; },
      setCustomValidity(message) { this.customError = message; },
      addEventListener(k,v) { this.handlers[k] = v; },
      reportValidity() { return this.valid !== false; },
      focus() { this.focused = true; document.activeElement = this; },
      fire(k, properties = {}) { this.handlers[k]({ preventDefault() {}, ...properties }); }
    });
    return elements.get(id);
  }
  const events = [];
  const document = { getElementById: element, querySelector: element, activeElement: null };
  const ui = createAccountInterface({
    document,
    registrationProfileAvailable: () => true,
    getCloudContext: () => null, getPersistenceContext: () => ({ backend: 'local' }),
    isSuspended: () => false, canOpen: () => true,
    signIn: async () => ({ ok: true }), signOut: async () => ({ ok: true }),
    motion: { cancel() {}, prepare(outgoing) { events.push(['prepare', outgoing]); return {}; },
      play(ticket, incoming) { events.push(['play', incoming]); } },
    ...overrides
  });
  element('accountFirstName').value = 'Test'; element('accountLastName').value = 'Persona'; element('accountDisplayName').value = 'Test P';
  return { element, events, ui, document };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test('profile registration deployment gate preserves fields and prevents any signup', async () => {
  const s = fixture({ registrationProfileAvailable: () => false, register: () => assert.fail('SQL-dependent signup must stay blocked') });
  s.element('openAccount').fire('click'); s.element('accountRegister').fire('click');
  assert.equal(s.element('accountSubmit').disabled, true);
  s.element('accountForm').fire('submit'); await settle();
  assert.equal(s.element('accountFirstName').value, 'Test');
  assert.match(s.element('accountStatus').textContent, /non ancora attivata/);
});

test('profile registration requires each name and sends explicit private/public fields', async () => {
  const calls = [];
  const s = fixture({ register: async (...args) => { calls.push(args); return { ok: true }; } });
  s.element('openAccount').fire('click'); s.element('accountRegister').fire('click');
  s.element('accountFirstName').value = ''; s.element('accountForm').fire('submit');
  assert.equal(calls.length, 0); assert.equal(s.document.activeElement, s.element('accountFirstName'));
  s.element('accountFirstName').value = 'Test'; s.element('accountEmail').value = 'synthetic@example.invalid';
  s.element('accountPassword').value = s.element('accountConfirmation').value = 'a synthetic long password';
  s.element('accountForm').fire('submit'); await settle();
  assert.deepEqual(calls[0][3], { first_name: 'Test', last_name: 'Persona', display_name: 'Test P' });
  assert.equal(s.element('accountFirstName').value, 'Test');
});

test('local recovery details refresh during a pending send without another request or secret output', async () => {
  let release, sends = 0;
  let state = { request: 'send-pending', verifier: 'verifier-valid', storage: 'storage-context-known', callback: 'callback-unobserved' };
  const s = fixture({ recoveryAvailable: () => true, recoveryDiagnostic: () => state,
    requestRecovery: () => { sends++; return new Promise(resolve => { release = resolve; }); } });
  s.element('openAccount').fire('click'); s.element('accountRecovery').fire('click');
  assert.equal(s.element('accountRecoveryDiagnostic').hidden, false);
  s.element('accountForm').fire('submit');
  s.element('accountRecoveryDiagnosticRefresh').fire('click');
  assert.match(s.element('accountRecoveryDiagnosticCodes').textContent, /send-pending/);
  assert.equal(sends, 1);
  state = { request: 'private-email', verifier: 'private-verifier', storage: 'private-url', callback: 'private-token' };
  s.element('accountRecoveryDiagnosticRefresh').fire('click');
  assert.doesNotMatch(s.element('accountRecoveryDiagnosticCodes').textContent, /private/);
  state = { request: 'send-succeeded', verifier: 'verifier-valid', storage: 'storage-context-known', callback: 'callback-unobserved' };
  release({ ok: true }); await settle();
  assert.match(s.element('accountRecoveryDiagnosticCodes').textContent, /send-succeeded/);
  assert.equal(sends, 1);
});

test('account opens with focus and delegates destination motion', () => {
  const { element, events } = fixture();
  element('openAccount').fire('click');
  assert.equal(element('.app').hidden, true);
  assert.equal(element('accountPanel').hidden, false);
  assert.equal(element('accountTitle').focused, true);
  assert.deepEqual(events.map(e => e[0]), ['prepare','play']);
});
test('blocked account opening leaves calendar unchanged', () => {
  const { element, events } = fixture({ canOpen: () => false });
  element('openAccount').fire('click');
  assert.equal(element('accountPanel').hidden, true);
  assert.equal(events.length, 0);
});
test('password visibility resets before outgoing snapshot', () => {
  const { element } = fixture();
  element('openAccount').fire('click');
  element('accountPassword').value = 'synthetic';
  element('accountPasswordToggle').fire('click');
  assert.equal(element('accountPassword').type, 'text');
  element('accountClose').fire('click');
  assert.equal(element('accountPassword').type, 'password');
  assert.equal(element('accountPassword').value, '');
  assert.equal(element('accountPasswordToggle').attributes['aria-pressed'], 'false');
});
test('login failure clears password and leaves recovery available', async () => {
  const { element } = fixture({ signIn: async () => ({ ok: false, code: 'request-failed' }) });
  element('openAccount').fire('click');
  element('accountPassword').value = 'synthetic';
  element('accountForm').fire('submit');
  assert.equal(element('accountSubmit').disabled, true);
  await settle();
  assert.equal(element('accountPassword').value, '');
  assert.equal(element('accountPanel').hidden, false);
  assert.equal(element('accountLocal').disabled, false);
});
test('successful login returns focus to calendar', async () => {
  const { element } = fixture();
  element('openAccount').fire('click');
  element('accountForm').fire('submit');
  await settle();
  assert.equal(element('accountPanel').hidden, true);
  assert.equal(element('.app').hidden, false);
  assert.equal(element('openAccount').focused, true);
});
test('expired session cannot dismiss recovery into suspended calendar', () => {
  const { element, ui } = fixture({ isSuspended: () => true });
  ui.show('Sessione scaduta');
  element('accountClose').fire('click');
  assert.equal(element('accountPanel').hidden, false);
  assert.equal(element('accountClose').hidden, true);
});

test('registration remains on account and clears password', async () => {
  let calls = 0;
  const { element } = fixture({ register: async (email, password) => {
    calls++;
    assert.equal(email, 'a@example.invalid');
    assert.equal(password, 'synthetic');
    return { ok: true };
  } });
  element('openAccount').fire('click');
  element('accountEmail').value = 'a@example.invalid';
  element('accountRegister').fire('click');
  element('accountPassword').value = element('accountConfirmation').value = 'synthetic';
  element('accountForm').fire('submit');
  element('accountForm').fire('submit');
  await settle();
  assert.equal(calls, 1);
  assert.equal(element('accountPanel').hidden, false);
  assert.equal(element('accountPassword').value, '');
  assert.match(element('accountStatus').textContent, /Richiesta ricevuta/);
});
test('invalid registration form does not submit', () => {
  const { element } = fixture({ register: () => assert.fail('unexpected registration') });
  element('openAccount').fire('click');
  element('accountForm').valid = false;
  element('accountRegister').fire('click');
  element('accountPassword').value = element('accountConfirmation').value = 'synthetic';
  element('accountForm').fire('submit');
});

test('registration reveals confirmation without sending; returning to login removes it', () => {
  const s = fixture({ register: () => assert.fail('opening is not a send') });
  s.element('openAccount').fire('click');
  s.element('accountRegister').fire('click');
  assert.equal(s.element('accountRegistrationFields').hidden, false);
  assert.equal(s.element('accountPassword').autocomplete, 'new-password');
  assert.equal(s.element('accountConfirmation').required, true);
  s.element('accountPassword').value = s.element('accountConfirmation').value = 'synthetic';
  s.element('accountRegisterCancel').fire('click');
  assert.equal(s.element('accountRegistrationFields').hidden, true);
  assert.equal(s.element('accountConfirmation').disabled, true);
  assert.equal(s.element('accountConfirmation').required, false);
  assert.equal(s.element('accountPassword').autocomplete, 'current-password');
  assert.equal(s.element('accountConfirmation').value, '');
  assert.equal(s.document.activeElement, s.element('accountRegister'));
});

test('registration empty/mismatched values do not submit and focus the affected field', () => {
  const s = fixture({ register: () => assert.fail('invalid registration must not send') });
  s.element('openAccount').fire('click'); s.element('accountRegister').fire('click');
  s.element('accountForm').fire('submit');
  assert.equal(s.document.activeElement, s.element('accountPassword'));
  s.element('accountPassword').value = 'synthetic first';
  s.element('accountConfirmation').value = 'synthetic second';
  s.element('accountForm').fire('submit');
  assert.equal(s.document.activeElement, s.element('accountConfirmation'));
  assert.equal(s.element('accountConfirmation').attributes['aria-invalid'], 'true');
  assert.match(s.element('accountPasswordError').textContent, /non coincidono/);
  assert.doesNotMatch(s.element('accountStatus').textContent, /synthetic/);
});

test('weak registration password is sanitized, associated with the field and allows a new attempt', async () => {
  let calls = 0;
  const s = fixture({ register: async () => { calls++; return { ok: false, code: 'weak-password', message: 'private server detail' }; } });
  s.element('openAccount').fire('click'); s.element('accountRegister').fire('click');
  s.element('accountPassword').value = s.element('accountConfirmation').value = 'synthetic';
  s.element('accountForm').fire('submit');
  await settle();
  assert.equal(calls, 1);
  assert.equal(s.element('accountPassword').value, '');
  assert.equal(s.element('accountConfirmation').value, '');
  assert.equal(s.document.activeElement, s.element('accountPassword'));
  assert.match(s.element('accountPasswordError').textContent, /troppo debole/);
  assert.doesNotMatch(s.element('accountPasswordError').textContent, /private server/);
  assert.equal(s.element('accountSubmit').disabled, false);
});

test('generic server errors and synchronous registration failures clear both password fields', async () => {
  for (const register of [async () => ({ ok: false, code: 'request-failed', message: 'private' }),
    () => { throw new Error('private'); }]) {
    const s = fixture({ register });
    s.element('openAccount').fire('click'); s.element('accountRegister').fire('click');
    s.element('accountPassword').value = s.element('accountConfirmation').value = 'synthetic';
    s.element('accountForm').fire('submit');
    await settle();
    assert.equal(s.element('accountPassword').value + s.element('accountConfirmation').value, '');
    assert.match(s.element('accountStatus').textContent, /Registrazione non riuscita/);
    assert.doesNotMatch(s.element('accountStatus').textContent, /private/);
    assert.equal(s.element('accountSubmit').disabled, false);
  }
});

test('cancel/context change during registration clears fields and ignores late replies', async () => {
  for (const action of ['cancel', 'escape', 'close', 'context']) {
    let release, signal;
    const s = fixture({ register: (_email, _password, requestSignal) => {
      signal = requestSignal; return new Promise(resolve => { release = resolve; });
    } });
    s.element('openAccount').fire('click'); s.element('accountRegister').fire('click');
    s.element('accountPassword').value = s.element('accountConfirmation').value = 'synthetic';
    s.element('accountForm').fire('submit');
    if (action === 'context') s.ui.contextChanged();
    else if (action === 'escape') s.element('accountPanel').fire('keydown', { key: 'Escape' });
    else s.element(action === 'cancel' ? 'accountRegisterCancel' : 'accountClose').fire('click');
    assert.equal(signal.aborted, true);
    const message = s.element('accountStatus').textContent;
    release({ ok: true }); await settle();
    assert.equal(s.element('accountStatus').textContent, message);
    assert.equal(s.element('accountPassword').value + s.element('accountConfirmation').value, '');
  }
});

test('registration forwards a long pasted password unchanged and a stale result cannot clear a new attempt', async () => {
  let oldResolve, newResolve;
  let calls = 0;
  const long = 'synthetic long phrase '.repeat(100);
  const s = fixture({ register: (_email, password) => {
    assert.equal(password, long);
    return new Promise(resolve => { if (++calls === 1) oldResolve = resolve; else newResolve = resolve; });
  } });
  const send = () => {
    s.element('accountRegister').fire('click');
    s.element('accountPassword').value = s.element('accountConfirmation').value = long;
    s.element('accountForm').fire('submit');
  };
  s.element('openAccount').fire('click'); send();
  s.element('accountRegisterCancel').fire('click'); send();
  oldResolve({ ok: false, code: 'weak-password' }); await settle();
  assert.equal(s.element('accountSubmit').disabled, true);
  assert.equal(s.element('accountPanel').attributes['aria-busy'], 'true');
  newResolve({ ok: true }); await settle();
  assert.match(s.element('accountStatus').textContent, /Richiesta ricevuta/);
});

test('recovery is reachable but send remains blocked without explicit callback configuration', async () => {
  const { element } = fixture({ requestRecovery: () => assert.fail('must not send') });
  element('openAccount').fire('click');
  element('accountPassword').value = 'synthetic';
  element('accountRecovery').fire('click');
  assert.equal(element('accountPassword').value, '');
  assert.equal(element('accountPassword').disabled, true);
  assert.equal(element('accountPassword').required, false);
  assert.equal(element('accountSubmit').disabled, true);
  assert.equal(element('accountEmail').focused, true);
  assert.match(element('accountStatus').textContent, /Invio non disponibile su questa origine/);
  element('accountForm').fire('submit');
  await settle();
  element('accountRecoveryCancel').fire('click');
  assert.equal(element('accountPassword').required, true);
  assert.equal(element('accountSubmit').disabled, false);
});

test('configured recovery validates only email and presents a neutral result without changing session', async () => {
  let calls = 0;
  const { element, document } = fixture({ recoveryAvailable: () => true,
    signIn: () => assert.fail('must not sign in'), requestRecovery: async (email, signal) => {
      calls++;
      assert.equal(email, 'a@example.invalid');
      assert.equal(signal.aborted, false);
      return { ok: true, data: { private: 'do not display' } };
    } });
  element('openAccount').fire('click');
  element('accountEmail').value = ' a@example.invalid ';
  element('accountPassword').valid = false;
  element('accountRecovery').fire('click');
  element('accountForm').fire('submit');
  assert.equal(element('accountForm').attributes['aria-busy'], 'true');
  assert.equal(element('accountSubmit').disabled, true);
  assert.equal(element('accountRecoveryCancel').disabled, false);
  await settle();
  assert.equal(calls, 1);
  assert.equal(element('accountPanel').hidden, false);
  assert.match(element('accountStatus').textContent, /Se l’account esiste/);
  assert.doesNotMatch(element('accountStatus').textContent, /private|do not display/);
  assert.equal(document.activeElement, element('accountSubmit'));
  assert.equal(element('accountForm').attributes['aria-busy'], 'false');
});

test('invalid email prevents recovery and a rapid double submit sends once', async () => {
  let calls = 0;
  let release;
  const { element } = fixture({ recoveryAvailable: () => true,
    requestRecovery: () => { calls++; return new Promise(resolve => { release = resolve; }); } });
  element('openAccount').fire('click');
  element('accountRecovery').fire('click');
  element('accountEmail').valid = false;
  element('accountForm').fire('submit');
  assert.equal(calls, 0);
  element('accountEmail').valid = true;
  element('accountForm').fire('submit');
  element('accountForm').fire('submit');
  assert.equal(calls, 1);
  release({ ok: true });
  await settle();
});

test('cancel and Escape abort recovery and late results cannot reopen the view or replace its message', async () => {
  for (const action of ['cancel', 'escape', 'close', 'local']) {
    let release, signal;
    let cancelled = 0;
    const { element, ui } = fixture({ recoveryAvailable: () => true,
      requestRecovery: (_email, value) => { signal = value; return new Promise(resolve => { release = resolve; }); },
      cancelRecovery: () => { cancelled++; return { ok: true }; } });
    element('openAccount').fire('click');
    element('accountRecovery').fire('click');
    element('accountForm').fire('submit');
    if (action === 'escape') element('accountPanel').fire('keydown', { key: 'Escape' });
    else element(action === 'cancel' ? 'accountRecoveryCancel' : action === 'close' ? 'accountClose' : 'accountLocal').fire('click');
    assert.equal(signal.aborted, true);
    assert.equal(cancelled, 1);
    ui.show('Nuova schermata');
    release({ ok: true });
    await settle();
    assert.equal(element('accountStatus').textContent, 'Nuova schermata');
    assert.equal(element('accountSubmit').textContent, 'Accedi');
  }
});

test('context change suppresses a late result and clears recovery without publishing its success', async () => {
  let release;
  let valid = true;
  let cancelled = 0;
  const { element } = fixture({ recoveryAvailable: () => true,
    isPersistenceContextCurrent: () => valid,
    requestRecovery: () => new Promise(resolve => { release = resolve; }),
    cancelRecovery: () => { cancelled++; return { ok: true }; } });
  element('openAccount').fire('click');
  element('accountRecovery').fire('click');
  element('accountForm').fire('submit');
  valid = false;
  release({ ok: true });
  await settle();
  assert.equal(cancelled, 1);
  assert.equal(element('accountStatus').textContent, '');
  assert.equal(element('accountForm').attributes['aria-busy'], 'false');
});

test('context lifecycle hook clears recovery immediately and an old exception cannot overwrite the next view', async () => {
  let reject, signal;
  const { element, ui } = fixture({ recoveryAvailable: () => true,
    requestRecovery: (_email, value) => { signal = value; return new Promise((_resolve, fail) => { reject = fail; }); } });
  element('openAccount').fire('click');
  element('accountRecovery').fire('click');
  element('accountForm').fire('submit');
  ui.contextChanged();
  assert.equal(signal.aborted, true);
  ui.show('Sessione cambiata');
  reject(new Error('private response'));
  await settle();
  assert.equal(element('accountStatus').textContent, 'Sessione cambiata');
});

test('recovery errors are sanitized and closing a successful request preserves its verifier ownership', async () => {
  let cancelled = 0;
  let next = { ok: false, code: 'rate-limited', data: { private: 'secret' } };
  const { element } = fixture({ recoveryAvailable: () => true, requestRecovery: async () => next,
    cancelRecovery: () => { cancelled++; return { ok: true }; } });
  element('openAccount').fire('click');
  element('accountRecovery').fire('click');
  element('accountForm').fire('submit');
  await settle();
  assert.match(element('accountStatus').textContent, /Troppe richieste/);
  next = { ok: true };
  element('accountForm').fire('submit');
  await settle();
  element('accountClose').fire('click');
  assert.equal(element('accountPanel').hidden, true);
  assert.equal(cancelled, 0);
});

test('recovery completion does not steal focus from another available command', async () => {
  let release;
  const { element, document } = fixture({ recoveryAvailable: () => true,
    requestRecovery: () => new Promise(resolve => { release = resolve; }) });
  element('openAccount').fire('click');
  element('accountRecovery').fire('click');
  element('accountForm').fire('submit');
  element('accountClose').focus();
  release({ ok: true });
  await settle();
  assert.equal(document.activeElement, element('accountClose'));
});
