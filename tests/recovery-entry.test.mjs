import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { startRecoveryPage } from '../src/recovery-page.js';

const root = new URL('../', import.meta.url);
const redirectTo = 'https://example.invalid/recovery/';
const settle = () => new Promise(resolve => setImmediate(resolve));

test('bare callback entry preserves pending verifier across visibility, focus and actual pagehide wiring', async () => {
  const elements = new Map(), handlers = {};
  const key = 'turni.recovery.pkce.v1';
  const values = new Map([[key, JSON.stringify({ verifier: 'A'.repeat(43), issuedAt: Date.now() })],
    ['turni.recovery.status.v1', JSON.stringify({ request: 'send-succeeded', verifier: 'verifier-valid', callback: 'callback-unobserved' })]]);
  const original = values.get(key);
  const document = { activeElement: null, visibilityState: 'visible',
    addEventListener(name, callback) { handlers['document:' + name] = callback; },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { value: '', handlers: {},
        addEventListener(name, callback) { this.handlers[name] = callback; },
        setAttribute() {}, setCustomValidity() {}, focus() { document.activeElement = this; } });
      return elements.get(id);
    } };
  const window = { addEventListener(name, callback) { handlers[name] = callback; }, sessionStorage: {
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  } };
  await startRecoveryPage({ document, window, href: redirectTo, redirectTo, replaceUrl() {},
    fetch: () => assert.fail('an empty callback cannot start Auth') });
  assert.equal(values.get(key), original);
  handlers['document:visibilitychange']();
  handlers.focus();
  handlers.pagehide();
  assert.equal(values.get(key), original);
  assert.equal(JSON.parse(values.get('turni.recovery.status.v1')).callback, 'callback-empty');
  assert.equal(elements.get('recoveryForm').hidden, true);
});
const bootSource = readFileSync(new URL('recovery/boot.js', root), 'utf8');

function boot({ cleanupFails = false, load } = {}) {
  const events = [];
  const handlers = {};
  const elements = new Map();
  const document = { readyState: 'complete', currentScript: { src: redirectTo + 'boot.js' },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { hidden: id === 'recoveryForm', focus() { events.push('focus'); } });
      return elements.get(id);
    } };
  const window = { location: { href: redirectTo + '?code=synthetic-code#sensitive' },
    history: { replaceState(_state, _title, url) {
      events.push('scrub');
      if (cleanupFails) throw new Error('private history details');
      window.location.href = url;
    } },
    addEventListener(name, handler) { handlers[name] = handler; },
    removeEventListener(name, handler) { if (handlers[name] === handler) delete handlers[name]; } };
  // Substitute only the module loader, leaving classic boot control flow intact.
  // No network/browser or experimental VM module loader is needed by these tests.
  runInNewContext(bootSource.replace("import('../src/recovery-page.js')", 'loadPageModule()'), {
    window, document, URL,
    loadPageModule: () => { events.push('load'); return load ? load() : Promise.resolve({
      startRecoveryPage(options) {
        events.push('start');
        assert.equal(window.location.href, redirectTo);
        assert.equal(options.href, redirectTo + '?code=synthetic-code#sensitive');
        assert.equal(options.redirectTo, redirectTo);
      }
    }); }
  });
  return { events, handlers, document, window };
}

test('classic callback boot scrubs the address before loading the module or starting Auth', async () => {
  const s = boot();
  assert.deepEqual(s.events, ['scrub', 'load']);
  await settle();
  assert.deepEqual(s.events, ['scrub', 'load', 'start']);
});

test('boot cleanup failure never loads Auth and exposes only a sanitized error', async () => {
  const s = boot({ cleanupFails: true });
  await settle();
  assert.deepEqual(s.events, ['scrub', 'focus']);
  assert.match(s.document.getElementById('accountStatus').textContent, /Nessuna verifica avviata/);
  assert.doesNotMatch(s.document.getElementById('accountStatus').textContent, /private|synthetic-code/);
});

test('leaving during module load prevents callback acquisition when loading completes later', async () => {
  let release;
  const s = boot({ load: () => new Promise(resolve => { release = resolve; }) });
  s.handlers.pagehide();
  release({ startRecoveryPage() { assert.fail('must not acquire recovery after pagehide'); } });
  await settle();
  assert.equal(s.window.location.href, redirectTo);
  assert.deepEqual(s.events, ['scrub', 'load']);
});

test('module load error leaves a scrubbed URL and a non-success result', async () => {
  const s = boot({ load: async () => { throw new Error('private module failure'); } });
  await settle();
  assert.equal(s.window.location.href, redirectTo);
  assert.match(s.document.getElementById('accountStatus').textContent, /Nessun esito confermato/);
  assert.doesNotMatch(s.document.getElementById('accountStatus').textContent, /private/);
});

test('callback document and import graph remain independent of main application and session provider', () => {
  const html = readFileSync(new URL('recovery/index.html', root), 'utf8');
  assert.ok(html.indexOf('name="referrer" content="no-referrer"') < html.indexOf('<script'));
  assert.ok(html.indexOf('<script src="./boot.js"') < html.indexOf('<link'));
  assert.doesNotMatch(html, /src\/app\.js|app-update|rel="manifest"/);
  const graph = new Set([new URL('src/recovery-page.js', root).href]);
  for (const file of graph) {
    const source = readFileSync(new URL(file), 'utf8');
    for (const [, path] of source.matchAll(/^import\s+.*?\sfrom\s+['"]([^'"]+)['"]/gm)) {
      graph.add(new URL(path, file).href);
    }
  }
  for (const forbidden of ['src/app.js', 'src/services/application-cloud.js',
    'src/services/cloud-session-provider.js', 'src/services/cloud-auth-session.js',
    'src/services/storage.js', 'src/services/persistence.js']) {
    assert.equal(graph.has(new URL(forbidden, root).href), false, forbidden);
  }
  assert.equal(graph.has(new URL('src/services/recovery-session.js', root).href), true);
  const mainHtml = readFileSync(new URL('index.html', root), 'utf8');
  assert.match(mainHtml, /name="turni-recovery-redirect" content="https:\/\/turni-cloud-dev\.pages\.dev\/recovery\/"/);
});

test('entry with missing verifier scrubs the callback without network, ordinary provider or credential writes', async () => {
  const handlers = {};
  const elements = new Map();
  const events = [];
  const document = { visibilityState: 'visible', activeElement: null,
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { value: '', hidden: id === 'recoveryForm',
        addEventListener() {}, setAttribute() {}, setCustomValidity() {},
        focus() { document.activeElement = this; } });
      return elements.get(id);
    }, addEventListener(name, handler) { handlers['document:' + name] = handler; } };
  const window = { sessionStorage: {
    getItem(key) { if (key === 'turni.recovery.pkce.v1') events.push('get'); return null; },
    removeItem() { events.push('consume'); },
    setItem(key, value) {
      assert.equal(key, 'turni.recovery.status.v1');
      assert.deepEqual(Object.keys(JSON.parse(value)).sort(), ['callback', 'request', 'verifier']);
      assert.doesNotMatch(value, /synthetic-code|access_token|code_verifier|@/);
    }
  }, addEventListener(name, handler) { handlers[name] = handler; } };
  await startRecoveryPage({ document, window, href: redirectTo + '?code=synthetic-code', redirectTo,
    fetch: () => assert.fail('missing verifier must not invoke Auth'),
    replaceUrl(url) { assert.equal(url, redirectTo); events.push('scrub'); } });
  assert.deepEqual(events, ['scrub', 'get', 'consume', 'get', 'get']);
  assert.match(elements.get('accountStatus').textContent, /Verifier mancante/);
  assert.equal(elements.get('recoveryForm').hidden, true);
  handlers.pagehide();
  assert.equal(elements.get('recoveryPassword').value, '');
});

test('entry composes REST, verification, password update and local-scope revocation without an ordinary session', async () => {
  const elements = new Map();
  const values = new Map([['turni.recovery.pkce.v1', JSON.stringify({ verifier: 'A'.repeat(43), issuedAt: Date.now() })]]);
  const requests = [];
  const document = { activeElement: null, visibilityState: 'visible', addEventListener() {},
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { value: '', handlers: {},
        addEventListener(name, handler) { this.handlers[name] = handler; },
        setAttribute() {}, setCustomValidity() {}, reportValidity: () => true,
        focus() { document.activeElement = this; } });
      return elements.get(id);
    } };
  const window = { addEventListener() {}, sessionStorage: {
    getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key),
    setItem(key, value) {
      assert.equal(key, 'turni.recovery.status.v1');
      assert.doesNotMatch(value, /synthetic-temporary|synthetic new password/);
      values.set(key, value);
    }
  } };
  await startRecoveryPage({ document, window, href: redirectTo + '?code=synthetic-code', redirectTo,
    replaceUrl() {}, fetch: async (url, options) => {
      const path = new URL(url).pathname;
      requests.push(options.method + ' ' + path + new URL(url).search);
      if (path.endsWith('/token')) return { ok: true, json: async () => ({
        access_token: 'synthetic-temporary-access', refresh_token: 'synthetic-temporary-refresh',
        expires_at: 4102444800, user: { id: 'synthetic-user' }
      }) };
      assert.equal(options.headers.Authorization, 'Bearer synthetic-temporary-access');
      if (options.method === 'GET') return { ok: true, json: async () => ({ id: 'synthetic-user' }) };
      if (options.method === 'PUT') assert.equal(JSON.parse(options.body).password, 'synthetic new password');
      return { ok: true };
    } });
  assert.equal(elements.get('recoveryForm').hidden, false);
  elements.get('recoveryPassword').value = elements.get('recoveryConfirmation').value = 'synthetic new password';
  elements.get('recoveryForm').handlers.submit({ preventDefault() {} });
  await settle();
  assert.deepEqual(requests, ['POST /auth/v1/token?grant_type=pkce', 'GET /auth/v1/user',
    'PUT /auth/v1/user', 'POST /auth/v1/logout?scope=local']);
  assert.match(elements.get('accountStatus').textContent, /^Password aggiornata/);
  assert.equal(values.has('turni.recovery.pkce.v1'), false);
  assert.equal(elements.get('recoveryPassword').value, '');
});
