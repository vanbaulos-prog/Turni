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
      addEventListener(k,v) { this.handlers[k] = v; },
      reportValidity() { return this.valid !== false; },
      focus() { this.focused = true; },
      fire(k) { this.handlers[k]({ preventDefault() {} }); }
    });
    return elements.get(id);
  }
  const events = [];
  const ui = createAccountInterface({
    document: { getElementById: element, querySelector: element },
    getCloudContext: () => null, getPersistenceContext: () => ({ backend: 'local' }),
    isSuspended: () => false, canOpen: () => true,
    signIn: async () => ({ ok: true }), signOut: async () => ({ ok: true }),
    motion: { cancel() {}, prepare(outgoing) { events.push(['prepare', outgoing]); return {}; },
      play(ticket, incoming) { events.push(['play', incoming]); } },
    ...overrides
  });
  return { element, events, ui };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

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
  element('accountPassword').value = 'synthetic';
  element('accountRegister').fire('click');
  element('accountRegister').fire('click');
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
});
