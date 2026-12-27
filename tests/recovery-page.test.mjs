import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryPage } from '../src/components/recovery.js';
import { createRecoverySession } from '../src/services/recovery-session.js';
import { createRecoveryVerifierStore } from '../src/services/recovery-pkce.js';

const redirectTo = 'https://example.invalid/recovery/';
const verifier = 'A'.repeat(43);
const payload = { access_token: 'synthetic-recovery-access', refresh_token: 'synthetic-recovery-refresh',
  expires_at: 1900000060, user: { id: 'synthetic-user' } };
const settle = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function fixture({ stored = true, diagnostics = false, href = redirectTo + '?code=synthetic-code', exchange, user,
  update, revoke, replaceUrl } = {}) {
  const values = new Map();
  const events = [];
  const updates = [];
  const revoked = [];
  let clock = 1900000000000;
  let cleanUrl = href;
  const store = createRecoveryVerifierStore({ diagnostics, now: () => clock, storage: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  } });
  if (stored) store.save(verifier);
  const session = createRecoverySession({ now: () => clock, transport: {
    exchangeRecoveryCode(...args) { events.push('exchange'); return exchange ? exchange(...args) : Promise.resolve({ ok: true, data: payload }); },
    getUser(...args) { events.push('identity'); return user ? user(...args) : Promise.resolve({ ok: true, data: payload.user }); },
    updateRecoveryPassword(...args) { updates.push(args); return update ? update(...args) : Promise.resolve({ ok: true }); },
    signOut(...args) { revoked.push(args); return revoke ? revoke(...args) : Promise.resolve({ ok: true }); }
  } });
  const elements = new Map();
  const documentHandlers = {};
  const document = { activeElement: null, getElementById: element,
    addEventListener(name, handler) { documentHandlers[name] = handler; } };
  function element(id) {
    if (!elements.has(id)) elements.set(id, { value: '', type: 'password', hidden: id === 'recoveryForm',
      disabled: false, attributes: {}, handlers: {}, customError: '',
      setAttribute(name, value) { this.attributes[name] = value; },
      setCustomValidity(message) { this.customError = message; },
      addEventListener(name, handler) { this.handlers[name] = handler; },
      focus() { document.activeElement = this; },
      reportValidity() { return ['recoveryPassword', 'recoveryConfirmation'].every(key => element(key).value && !element(key).customError); },
      fire(name, details = {}) { this.handlers[name]({ preventDefault() {}, ...details }); }
    });
    return elements.get(id);
  }
  const page = createRecoveryPage({ document, session, verifierStore: store, href, redirectTo,
    replaceUrl: value => { events.push('scrub'); if (replaceUrl) replaceUrl(value); cleanUrl = value; } });
  function submit(value = ' synthetic new password ', confirm = value) {
    element('recoveryPassword').value = value;
    element('recoveryConfirmation').value = confirm;
    element('recoverySubmit').focus();
    element('recoveryForm').fire('submit');
  }
  return { page, session, store, element, document, documentHandlers, events, updates, revoked, values, submit,
    advance: ms => { clock += ms; }, get cleanUrl() { return cleanUrl; } };
}

test('callback scrubs URL and consumes verifier once before exchange; repeated start is idempotent', async () => {
  const s = fixture();
  const first = s.page.start();
  assert.equal(first, s.page.start());
  await first;
  assert.deepEqual(s.events, ['scrub', 'exchange', 'identity']);
  assert.equal(s.cleanUrl, redirectTo);
  assert.equal(s.values.size, 0);
  assert.equal(s.element('recoveryForm').hidden, false);
  assert.equal(s.document.activeElement, s.element('recoveryPassword'));
  assert.deepEqual(Object.keys(s.session.getContext()), ['generation']);
});

test('missing verifier, expired verifier and reload without code never call Auth', async () => {
  for (const reason of ['missing', 'expired', 'reload']) {
    const s = fixture({ stored: reason !== 'missing', href: reason === 'reload' ? redirectTo : undefined });
    if (reason === 'expired') s.advance(15 * 60 * 1000);
    await s.page.start();
    assert.deepEqual(s.events, ['scrub']);
    assert.equal(s.session.getContext(), null);
    assert.equal(s.element('recoveryForm').hidden, true);
    assert.match(s.element('accountStatus').textContent, reason === 'reload' ? /senza un codice/ : /nuovo link/);
    if (reason === 'reload') assert.equal(s.values.has('turni.recovery.pkce.v1'), true);
  }
});

test('ambiguous callback scrubs all parameters, preserves unrelated verifier and never exchanges', async () => {
  for (const suffix of ['?code=a&code=b', '?code=a&access_token=synthetic', '#access_token=synthetic', '?error=expired']) {
    const s = fixture({ href: redirectTo + suffix });
    await s.page.start();
    assert.equal(s.cleanUrl, redirectTo);
    assert.equal(s.values.has('turni.recovery.pkce.v1'), true);
    assert.deepEqual(s.events, ['scrub']);
    assert.doesNotMatch(s.element('accountStatus').textContent, /synthetic/);
  }
});

test('rejected callback never clears a pending request on pagehide, return or a second cleanup', async () => {
  for (const suffix of ['', '?code=a&code=b', '?error=synthetic']) {
    for (const action of ['pagehide', 'return']) {
      const s = fixture({ diagnostics: true, href: redirectTo + suffix });
      s.store.noteRequest('send-succeeded');
      await s.page.start();
      const callback = suffix ? 'callback-invalid' : 'callback-empty';
      assert.equal(s.store.inspect().verifier, 'verifier-valid');
      assert.equal(s.store.inspect().callback, callback);
      if (action === 'pagehide') s.page.leave();
      else s.element('recoveryReturn').fire('click');
      s.page.leave();
      assert.equal(s.values.has('turni.recovery.pkce.v1'), true);
      assert.equal(s.store.inspect().request, 'send-succeeded');
      assert.equal(s.store.inspect().verifier, 'verifier-valid');
      assert.equal(s.store.inspect().callback, callback);
      assert.deepEqual(s.events, ['scrub']);
      assert.equal(s.session.getContext(), null);
    }
  }
});

test('two isolated callback pages keep their invalidations local', async () => {
  const original = fixture({ diagnostics: true, href: redirectTo });
  const other = fixture({ diagnostics: true, stored: false });
  original.store.noteRequest('send-succeeded');
  await other.page.start();
  assert.match(other.element('recoveryDiagnosticCodes').textContent, /storage-context-unconfirmed/);
  assert.match(other.element('recoveryDiagnosticCodes').textContent, /callback-verifier-rejected/);
  assert.equal(original.store.inspect().callback, 'callback-unobserved');
  assert.equal(original.store.inspect().verifier, 'verifier-valid');
  other.page.leave();
  assert.equal(original.store.inspect().verifier, 'verifier-valid');
  await original.page.start();
  original.page.leave();
  assert.equal(original.store.inspect().callback, 'callback-empty');
  assert.equal(original.store.inspect().verifier, 'verifier-valid');
  assert.equal(original.updates.length + other.updates.length, 0);
});

test('URL cleanup failure prevents consumption and exchange', async () => {
  const s = fixture({ replaceUrl: () => { throw new Error('private history details'); } });
  await s.page.start();
  assert.deepEqual(s.events, ['scrub']);
  assert.equal(s.values.size, 1);
  assert.equal(s.element('recoveryForm').hidden, true);
  assert.doesNotMatch(s.element('accountStatus').textContent, /private/);
});

test('used/invalid link and failed identity verification cannot enable password form', async () => {
  for (const options of [
    { exchange: async () => ({ ok: false, code: 'unauthorized' }) },
    { user: async () => ({ ok: true, data: { id: 'different-user' } }) },
    { user: async () => { throw new Error('private'); } }
  ]) {
    const s = fixture(options);
    await s.page.start();
    assert.equal(s.session.getContext(), null);
    assert.equal(s.element('recoveryForm').hidden, true);
    assert.match(s.element('accountStatus').textContent, /nuovo link/);
    assert.doesNotMatch(s.element('accountStatus').textContent, /private|synthetic-recovery/);
  }
});

test('form remains unavailable until authoritative identity completes', async () => {
  const verified = deferred();
  const entered = deferred();
  const s = fixture({ user: () => { entered.resolve(); return verified.promise; } });
  const pending = s.page.start();
  await entered.promise;
  assert.equal(s.element('recoveryForm').hidden, true);
  s.element('recoveryForm').fire('submit');
  assert.equal(s.updates.length, 0);
  verified.resolve({ ok: true, data: payload.user });
  await pending;
  assert.equal(s.element('recoveryForm').hidden, false);
});

test('verification does not steal focus from the return link already in use', async () => {
  const s = fixture();
  s.element('recoveryReturn').focus();
  await s.page.start();
  assert.equal(s.document.activeElement, s.element('recoveryReturn'));
});

test('callback messages distinguish missing context, expiry, malformed and consumed local state', async () => {
  for (const kind of ['absent', 'expired', 'malformed', 'consumed']) {
    const s = fixture({ diagnostics: true, stored: kind !== 'absent' });
    if (kind === 'expired') s.advance(15 * 60 * 1000);
    if (kind === 'malformed') s.values.set('turni.recovery.pkce.v1', '{');
    if (kind === 'consumed') s.store.consume();
    await s.page.start();
    const text = s.element('accountStatus').textContent;
    assert.match(text, kind === 'absent' ? /contesto non risulta|in questo contesto/ : kind === 'expired' ? /scaduto/ : kind === 'malformed' ? /non sono validi/ : /già stato consumato/);
    assert.match(s.element('recoveryDiagnosticCodes').textContent, new RegExp('verifier-' + kind));
    if (kind === 'absent') assert.match(s.element('recoveryDiagnosticCodes').textContent, /storage-context-unconfirmed/);
    assert.deepEqual(s.events, ['scrub']);
    assert.equal(s.element('recoveryForm').hidden, true);
  }
});

test('callback without verifier explains pending, failed, rate-limited and explicitly cancelled sends', async () => {
  for (const [request, expected] of [['send-pending', /ancora pendente/], ['send-failed', /non è stato confermato/],
    ['send-rate-limited', /è stato limitato/], ['request-invalidated', /annullato o invalidato/]]) {
    const s = fixture({ diagnostics: true, stored: false });
    s.store.noteRequest(request);
    await s.page.start();
    assert.match(s.element('accountStatus').textContent, expected);
    assert.match(s.element('recoveryDiagnosticCodes').textContent, new RegExp(request));
    assert.deepEqual(s.events, ['scrub']);
  }
});

test('password mismatch and empty input retain the verified session without a mutation', async () => {
  const s = fixture();
  await s.page.start();
  s.submit('first', 'second');
  assert.equal(s.document.activeElement, s.element('recoveryConfirmation'));
  assert.equal(s.element('recoveryConfirmation').attributes['aria-invalid'], 'true');
  assert.match(s.element('recoveryPasswordError').textContent, /non coincidono/);
  assert.equal(s.updates.length, 0);
  s.element('recoveryConfirmation').fire('input');
  s.submit('');
  assert.equal(s.document.activeElement, s.element('recoveryPassword'));
  s.submit('   ');
  assert.equal(s.updates.length, 0);
  assert.notEqual(s.session.getContext(), null);
});

test('recovery guidance updates while typing and accepts long pasted passwords unchanged', async () => {
  const s = fixture();
  await s.page.start();
  s.element('recoveryPassword').value = 'short';
  s.element('recoveryPassword').fire('input');
  assert.match(s.element('recoveryPasswordGuidance').textContent, /breve/);
  assert.doesNotMatch(s.element('recoveryPasswordGuidance').textContent, /short/);
  const long = 'synthetic long passphrase '.repeat(100);
  s.element('recoveryPassword').value = long;
  s.element('recoveryPassword').fire('change');
  assert.match(s.element('recoveryPasswordGuidance').textContent, /Non è una garanzia/);
  s.submit(long);
  await settle();
  assert.equal(s.updates[0][1], long);
  assert.equal(s.session.getContext(), null);
  assert.match(s.element('accountStatus').textContent, /^Password aggiornata/);
});

test('server weak password rejection closes the temporary session and requests a fresh link', async () => {
  const s = fixture({ update: async () => ({ ok: false, code: 'weak-password', message: 'private detail' }) });
  await s.page.start();
  s.submit();
  await settle();
  assert.equal(s.session.getContext(), null);
  assert.equal(s.element('recoveryForm').hidden, true);
  assert.equal(s.element('recoveryPassword').value + s.element('recoveryConfirmation').value, '');
  assert.match(s.element('accountStatus').textContent, /troppo debole/);
  assert.match(s.element('accountStatus').textContent, /nuovo link/);
  assert.doesNotMatch(s.element('accountStatus').textContent, /private detail/);
  assert.equal(s.document.activeElement, s.element('recoveryTitle'));
  assert.equal(s.revoked.length, 1);
});

test('cancel after a mismatch removes field errors, feedback and temporary session', async () => {
  const s = fixture();
  await s.page.start();
  s.submit('synthetic one', 'synthetic two');
  s.element('recoveryCancel').fire('click');
  assert.equal(s.element('recoveryPasswordError').textContent, '');
  assert.equal(s.element('recoveryConfirmation').attributes['aria-invalid'], 'false');
  assert.equal(s.element('recoveryPassword').value + s.element('recoveryConfirmation').value, '');
  assert.equal(s.session.getContext(), null);
  assert.equal(s.updates.length, 0);
});

test('successful mutation immediately clears fields and closes the temporary session after revocation', async () => {
  const write = deferred();
  const s = fixture({ update: () => write.promise });
  await s.page.start();
  s.submit();
  assert.equal(s.element('recoveryPassword').value, '');
  assert.equal(s.element('recoveryConfirmation').value, '');
  assert.equal(s.element('recoveryForm').attributes['aria-busy'], 'true');
  assert.equal(s.session.getContext(), null);
  s.element('recoveryForm').fire('submit');
  assert.equal(s.updates.length, 1);
  assert.equal(s.updates[0][1], ' synthetic new password ');
  write.resolve({ ok: true });
  await settle();
  assert.equal(s.element('recoveryForm').hidden, true);
  assert.match(s.element('accountStatus').textContent, /^Password aggiornata/);
  assert.deepEqual(s.revoked, [[payload.access_token]]);
});

test('known success remains success when remote revocation is not confirmed', async () => {
  const s = fixture({ revoke: async () => ({ ok: false, code: 'network-error' }) });
  await s.page.start();
  s.submit();
  await settle();
  assert.match(s.element('accountStatus').textContent, /^Password aggiornata/);
  assert.match(s.element('accountStatus').textContent, /revoca remota non è confermata/);
  assert.equal(s.session.getContext(), null);
});

test('failed or ambiguous mutation consumes session and offers a new link without raw errors', async () => {
  for (const update of [async () => ({ ok: false, code: 'request-failed', data: { private: 'secret' } }),
    async () => { throw new Error('private failure'); }]) {
    const s = fixture({ update });
    await s.page.start();
    s.submit();
    await settle();
    assert.equal(s.element('recoveryForm').hidden, true);
    assert.equal(s.session.getContext(), null);
    assert.match(s.element('accountStatus').textContent, /nuovo link/);
    assert.doesNotMatch(s.element('accountStatus').textContent, /private|secret/);
    assert.equal(s.revoked.length, 1);
  }
});

test('expiry is rechecked on resume and before password submission', async () => {
  for (const resume of [true, false]) {
    const s = fixture();
    await s.page.start();
    s.advance(60000);
    if (resume) s.page.checkSession();
    else s.submit();
    assert.equal(s.updates.length, 0);
    assert.equal(s.element('recoveryForm').hidden, true);
    assert.equal(s.revoked.length, 1);
  }
});

test('cancel before start cannot later exchange the callback', async () => {
  const s = fixture();
  s.page.cancel();
  await s.page.start();
  assert.deepEqual(s.events, []);
  assert.equal(s.values.size, 0);
});

test('cancellation during identity verification revokes once and a late reply cannot reopen form', async () => {
  const verified = deferred();
  const entered = deferred();
  const s = fixture({ user: () => { entered.resolve(); return verified.promise; } });
  const pending = s.page.start();
  await entered.promise;
  s.documentHandlers.keydown({ key: 'Escape', preventDefault() {} });
  await pending;
  const message = s.element('accountStatus').textContent;
  assert.equal(s.revoked.length, 1);
  verified.resolve({ ok: true, data: payload.user });
  await settle();
  assert.equal(s.element('recoveryForm').hidden, true);
  assert.equal(s.element('accountStatus').textContent, message);
  assert.equal(s.revoked.length, 1);
});

test('cancellation during mutation is immediate and late success cannot replace cancellation message', async () => {
  const write = deferred();
  const s = fixture({ update: () => write.promise });
  await s.page.start();
  s.submit();
  s.element('recoveryCancel').fire('click');
  const message = s.element('accountStatus').textContent;
  assert.match(message, /potrebbe essere stata aggiornata/);
  assert.equal(s.element('recoveryForm').hidden, true);
  write.resolve({ ok: true });
  await settle();
  assert.equal(s.element('accountStatus').textContent, message);
  assert.equal(s.revoked.length, 1);
});

test('pagehide and return link close recovery without stealing link focus or restoring data', async () => {
  for (const action of ['leave', 'return']) {
    const s = fixture();
    await s.page.start();
    s.element('recoveryPassword').value = 'synthetic';
    s.element('recoveryReturn').focus();
    if (action === 'leave') s.page.leave();
    else s.element('recoveryReturn').fire('click');
    assert.equal(s.element('recoveryPassword').value, '');
    assert.equal(s.session.getContext(), null);
    assert.equal(s.document.activeElement, s.element('recoveryReturn'));
    await s.page.start();
    assert.equal(s.events.filter(event => event === 'exchange').length, 1);
  }
});

test('a late acquisition after cancellation cleans its token without publishing credentials', async () => {
  const acquired = deferred();
  const s = fixture({ exchange: () => acquired.promise });
  const pending = s.page.start();
  s.page.cancel();
  await pending;
  acquired.resolve({ ok: true, data: payload });
  await settle();
  assert.equal(s.session.getContext(), null);
  assert.equal(s.revoked.length, 1);
  assert.doesNotMatch(s.element('accountStatus').textContent, /synthetic-recovery-access/);
});
