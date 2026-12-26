import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const source = readFileSync(new URL('../src/services/app-update.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

// Controlled lifecycle and clock. No browser, module loader or network runs.
function setup({ supported = true, readyState = 'loading', register, update } = {}) {
  let time = 0;
  const handlers = { window: new Map(), document: new Map() };
  const registrations = [], updates = [], warnings = [], lifecycle = [];
  const add = (target, name, callback) => {
    const listeners = handlers[target].get(name) ?? [];
    listeners.push(callback);
    handlers[target].set(name, listeners);
  };
  const registration = {
    installing: null, waiting: null,
    async update() { updates.push(time); await update?.(); },
    active: { postMessage() { lifecycle.push('message'); } }
  };
  const serviceWorker = {
    async register(path, options) {
      registrations.push({ path, updateViaCache: options.updateViaCache });
      await register?.();
      return registration;
    },
    addEventListener() { lifecycle.push('controller listener'); },
    startMessages() { lifecycle.push('startMessages'); }
  };
  const document = { readyState, visibilityState: 'visible', addEventListener: (name, callback) => add('document', name, callback) };
  const window = {
    addEventListener: (name, callback) => add('window', name, callback),
    location: { reload() { lifecycle.push('reload'); } }
  };
  const context = createContext({
    navigator: supported ? { serviceWorker } : {}, window, document,
    Date: { now: () => time },
    performance: { now: () => 0 },
    console: { warn: (...args) => warnings.push(args) }
  });
  const evaluate = () => runInContext(source, context, { filename: 'src/services/app-update.js' });
  evaluate();
  return {
    registrations, updates, warnings, lifecycle, registration, handlers, document, context, evaluate,
    at(value) { time = value; },
    async load() { for (const listener of handlers.window.get('load') ?? []) await listener(); },
    async visibility(value = 'visible') {
      document.visibilityState = value;
      for (const listener of handlers.document.get('visibilitychange') ?? []) await listener();
    }
  };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('HTML: un solo script classico di aggiornamento precede il grafo dei moduli principali', () => {
  const scripts = [...html.matchAll(/<script\b([^>]*)\bsrc="([^"]+)"[^>]*><\/script>/g)];
  const updates = scripts.filter(([, , path]) => path === './src/services/app-update.js');
  assert.equal(updates.length, 1);
  assert.doesNotMatch(updates[0][1], /type\s*=\s*["']module/);
  assert.ok(updates[0].index < scripts.find(([, , path]) => path === './src/app.js').index);
  assert.doesNotMatch(source, /^\s*import\b/m);
});

test('il modulo principale in errore lascia disponibili registrazione e aggiornamenti alla ripresa', async () => {
  const app = setup();
  assert.throws(() => runInContext('throw new SyntaxError("Dipendenza principale indisponibile")', app.context), /Dipendenza principale/);
  await app.load();
  assert.deepEqual(app.registrations, [{ path: './sw.js', updateViaCache: 'none' }]);
  assert.equal(app.updates.length, 0);
  app.at(60_000);
  await app.visibility();
  assert.deepEqual(app.updates, [60_000]);
});

test('riprese ravvicinate: almeno 60 secondi dopo la registrazione e ogni verifica conclusa', async () => {
  const app = setup();
  await app.load();
  for (const time of [0, 1000, 59_999]) { app.at(time); await app.visibility(); }
  assert.equal(app.updates.length, 0);
  app.at(60_000);
  await app.visibility();
  for (const time of [60_001, 90_000, 119_999]) { app.at(time); await app.visibility(); }
  assert.equal(app.updates.length, 1);
  app.at(120_000);
  await app.visibility();
  assert.equal(app.updates.length, 2);
});

test('una pagina nascosta non controlla aggiornamenti né consuma la prossima verifica', async () => {
  const app = setup();
  await app.load();
  app.at(90_000);
  await app.visibility('hidden');
  assert.equal(app.updates.length, 0);
  await app.visibility();
  assert.equal(app.updates.length, 1);
});

test('riprese durante una registrazione pendente mantengono una sola richiesta', async () => {
  const pending = deferred();
  const app = setup({ register: () => pending.promise });
  const loading = app.load();
  app.at(90_000);
  await app.visibility();
  assert.equal(app.registrations.length, 1);
  pending.resolve();
  await loading;
  app.at(149_999);
  await app.visibility();
  assert.equal(app.updates.length, 0);
  app.at(150_000);
  await app.visibility();
  assert.equal(app.updates.length, 1);
});

test('aggiornamento pendente: nessuna concorrenza e intervallo dalla conclusione', async () => {
  const pending = deferred();
  const app = setup({ update: () => pending.promise });
  await app.load();
  app.at(60_000);
  const checking = app.visibility();
  app.at(180_000);
  await app.visibility();
  assert.equal(app.updates.length, 1);
  pending.resolve();
  await checking;
  app.at(239_999);
  await app.visibility();
  assert.equal(app.updates.length, 1);
  app.at(240_000);
  await app.visibility();
  assert.equal(app.updates.length, 2);
});

for (const state of ['waiting', 'installing']) {
  test(`versione ${state}: conservata senza messaggi, attivazione forzata o reload`, async () => {
    const app = setup();
    await app.load();
    const worker = { postMessage() { app.lifecycle.push('message'); } };
    app.registration[state] = worker;
    app.at(120_000);
    await app.visibility();
    assert.equal(app.registration[state], worker);
    assert.equal(app.updates.length, 0);
    assert.deepEqual(app.lifecycle, []);
    assert.deepEqual(app.warnings, []);
    app.registration[state] = null;
    await app.visibility();
    assert.equal(app.updates.length, 1);
    assert.deepEqual(app.lifecycle, []);
  });
}

test('errore offline di aggiornamento: gestito e nuovo tentativo dopo l’intervallo', async () => {
  let online = false;
  const app = setup({ update() { if (!online) throw new TypeError('Offline'); } });
  await app.load();
  app.at(60_000);
  await app.visibility();
  assert.equal(app.warnings.length, 1);
  app.at(119_999);
  await app.visibility();
  assert.equal(app.updates.length, 1);
  online = true;
  app.at(120_000);
  await app.visibility();
  assert.equal(app.updates.length, 2);
  assert.equal(app.registrations.length, 1);
});

test('worker in attesa con bozza: le riprese non inviano attivazioni né ricaricano il documento', async () => {
  const app = setup();
  await app.load();
  // Existing editor state belongs to this document. Lifecycle must not reload
  // or message a worker to replace it; this is not a native browser draft test.
  runInContext("window.editorDraft = { date: '2030-01-02', pending: 'synthetic shift' }", app.context);
  const draft = app.context.window.editorDraft;
  app.registration.waiting = { postMessage() { app.lifecycle.push('waiting message'); } };
  for (const time of [60_000, 120_000, 240_000]) {
    app.at(time);
    await app.visibility('hidden');
    await app.visibility();
  }
  assert.equal(app.context.window.editorDraft, draft);
  assert.equal(draft.pending, 'synthetic shift');
  assert.equal(app.updates.length, 0);
  assert.deepEqual(app.lifecycle, []);
});

test('errore iniziale di registrazione: ritento limitato alla successiva ripresa utile', async () => {
  let attempts = 0;
  const app = setup({ register() { if (++attempts === 1) throw new Error('Rete indisponibile'); } });
  await app.load();
  assert.equal(app.warnings.length, 1);
  app.at(59_999);
  await app.visibility();
  assert.equal(app.registrations.length, 1);
  app.at(60_000);
  await app.visibility();
  assert.equal(app.registrations.length, 2);
  app.at(120_000);
  await app.visibility();
  assert.equal(app.registrations.length, 2);
  assert.equal(app.updates.length, 1);
});

test('valutazioni e load ripetuti non duplicano registrazione e listener di ripresa', async () => {
  const app = setup();
  app.evaluate();
  assert.equal(app.handlers.window.get('load').length, 1);
  await app.load();
  app.evaluate();
  await app.load();
  assert.equal(app.registrations.length, 1);
  assert.equal(app.handlers.document.get('visibilitychange').length, 1);
});

test('ripresa dopo sospensione: usa il tempo trascorso anche con performance.now fermo', async () => {
  const app = setup();
  await app.load();
  app.at(3_600_000);
  await app.visibility();
  assert.deepEqual(app.updates, [3_600_000]);
});

test('orologio arretrato: riallinea l’intervallo e limita le successive riprese', async () => {
  const app = setup();
  app.at(120_000);
  await app.load();
  app.at(30_000);
  await app.visibility();
  assert.deepEqual(app.updates, [30_000]);
  app.at(89_999);
  await app.visibility();
  assert.equal(app.updates.length, 1);
  app.at(90_000);
  await app.visibility();
  assert.equal(app.updates.length, 2);
});

test('script caricato dopo load: registrazione disponibile senza attendere un altro evento', async () => {
  const app = setup({ readyState: 'complete' });
  assert.equal(app.registrations.length, 1);
  assert.equal(app.handlers.window.has('load'), false);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(app.handlers.document.get('visibilitychange').length, 1);
});

test('browser senza Service Worker: nessuna registrazione, listener o errore', async () => {
  const app = setup({ supported: false });
  await app.load();
  await app.visibility();
  assert.equal(app.registrations.length, 0);
  assert.equal(app.handlers.window.size, 0);
  assert.equal(app.handlers.document.size, 0);
  assert.deepEqual(app.warnings, []);
});
