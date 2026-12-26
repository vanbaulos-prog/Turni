import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPasswordFields, passwordGuidance } from '../src/services/password-fields.js';

function fixture() {
  let active;
  const input = () => ({ value: '', attributes: {}, handlers: {},
    setCustomValidity(message) { this.error = message; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, callback) { this.handlers[name] = callback; },
    focus() { active = this; }
  });
  const password = input(), confirmation = input(), guidance = {}, error = {}, status = {};
  const fields = createPasswordFields({ password, confirmation, guidance, error, status });
  return { password, confirmation, guidance, error, status, fields, get active() { return active; } };
}

test('empty password and confirmation have associated errors and coherent focus', () => {
  const s = fixture();
  assert.equal(s.fields.validate(), false);
  assert.equal(s.active, s.password);
  assert.equal(s.password.attributes['aria-invalid'], 'true');
  s.password.value = 'synthetic new password';
  assert.equal(s.fields.validate(), false);
  assert.equal(s.active, s.confirmation);
  assert.equal(s.confirmation.error, s.error.textContent);
  assert.equal(s.status.textContent, 'Correggi il campo password indicato.');
});

test('mismatch clears on either input/change and does not echo the password', () => {
  const s = fixture();
  s.password.value = 'synthetic secret one';
  s.confirmation.value = 'synthetic secret two';
  assert.equal(s.fields.validate(), false);
  assert.equal(s.active, s.confirmation);
  assert.doesNotMatch(JSON.stringify([s.guidance, s.error, s.status]), /synthetic secret/);
  s.confirmation.value = s.password.value;
  s.password.handlers.input();
  assert.equal(s.confirmation.attributes['aria-invalid'], 'false');
  assert.equal(s.fields.validate(), true);
  s.confirmation.handlers.change();
  assert.equal(s.error.textContent, '');
});

test('guidance is advisory: short, Unicode, spaces and long pasted passwords are not blocked or changed', () => {
  for (const value of ['short', '  a synthetic long phrase  ', '🔒'.repeat(16), 'synthetic long '.repeat(100)]) {
    const s = fixture();
    s.password.value = s.confirmation.value = value;
    assert.equal(s.fields.validate(), true);
    assert.equal(s.password.value, value);
    assert.equal(s.confirmation.value, value);
  }
  assert.match(passwordGuidance('short'), /breve/);
  assert.match(passwordGuidance('x'.repeat(30)), /ripetizioni/);
  assert.match(passwordGuidance('a long synthetic password'), /Non è una garanzia/);
});

test('advisory live text changes only with category, not each keystroke', () => {
  const s = fixture();
  let writes = 0, text;
  Object.defineProperty(s.guidance, 'textContent', { get: () => text, set: value => { writes++; text = value; } });
  s.password.value = 'ab'; s.password.handlers.input();
  s.password.value = 'abc'; s.password.handlers.input();
  assert.equal(writes, 1);
  s.password.value = 'a synthetic longer phrase'; s.password.handlers.change();
  assert.equal(writes, 2);
});

test('reset erases both fields, feedback errors and visible password modes', () => {
  const s = fixture();
  s.password.value = 'synthetic'; s.confirmation.value = 'different';
  s.password.type = s.confirmation.type = 'text';
  s.fields.validate();
  s.fields.reset();
  assert.equal(s.password.value + s.confirmation.value, '');
  assert.equal(s.password.type, 'password');
  assert.equal(s.confirmation.type, 'password');
  assert.equal(s.error.textContent, '');
});

test('HTML permits password managers/paste and imposes no client length or composition rule', () => {
  const main = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const recovery = readFileSync(new URL('../recovery/index.html', import.meta.url), 'utf8');
  assert.match(main, /id="accountConfirmation"[^>]*autocomplete="new-password"/);
  for (const html of [main, recovery]) {
    const fields = [...html.matchAll(/<input\b[^>]*type="password"[^>]*>/g)].map(match => match[0]);
    assert.ok(fields.length >= 2);
    for (const field of fields) assert.doesNotMatch(field, /maxlength|minlength|pattern|onpaste|oncopy|oncut/);
  }
  assert.match(recovery, /for="recoveryConfirmation">Ripeti password/);
  assert.match(recovery, /id="recoveryConfirmation"[^>]*aria-describedby="recoveryPasswordHelp recoveryPasswordError"/);
});
