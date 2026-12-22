import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeRestoreBackup } from '../src/components/restore-backup.js';
import { createOperationCoordinator } from '../src/services/operation-coordinator.js';
import { FakeIndexedDB } from './fake-indexeddb.mjs';
import { createCalendar, loadCalendarState, listCalendars } from '../src/services/storage.js';
import { exportBackup } from '../src/services/backup.js';
import { previewBackupImport } from '../src/services/backup-preview.js';
import { importBackup } from '../src/services/backup-import.js';

function setup(t, overrides = {}) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => previous ? Object.defineProperty(globalThis, 'document', previous) : delete globalThis.document);
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      id, hidden: false, disabled: false, isConnected: true, value: '', textContent: '', files: [], children: [], listeners: {},
      classList: { contains: () => true }, addEventListener(type, fn) { this.listeners[type] = fn; },
      dispatch(type) { return this.listeners[type]?.({ target: this }); },
      replaceChildren() { this.children = []; }, appendChild(child) { this.children.push(child); },
      getClientRects() { return [{}]; }, focus() { document.activeElement = this; }, click() {}, scrollIntoView() {}
    });
    return elements.get(id);
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { getElementById: element, createElement: () => ({ textContent: '' }), activeElement: null } });
  const coordinator = createOperationCoordinator();
  let count = 0, refreshed = 0;
  const preview = { exportedAt: '2026-12-15T10:00:00.000Z', calendarCount: 1, typeCount: 1, shiftCount: 2,
    calendars: [{ originalName: 'Lavoro', proposedName: 'Lavoro', nameConflict: false, originIdConflict: false, warnings: [] }] };
  const options = { coordinator, blocked: () => false, dialog: { confirm: async () => true },
    preview: async () => preview,
    importData: async () => { count++; return { calendarCount: 1, typeCount: 1, shiftCount: 2, calendars: [{ name: 'Lavoro (importato)' }] }; },
    refreshCatalog: async () => { refreshed++; }, ...overrides };
  const ui = initializeRestoreBackup(options);
  return { element, ui, coordinator: options.coordinator, counts: () => ({ count, refreshed }) };
}
async function select(ui, contents = '{}') {
  ui.element('restoreFile').files = [{ size: contents.length, text: async () => contents }];
  await ui.element('restoreFile').dispatch('change');
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('fix lettura: scarto per coordinatore occupato termina lo stato Lettura', async t => {
  const reading = deferred(), busy = deferred();
  const ui = setup(t, { preview: () => reading.promise });
  const pending = select(ui);
  await Promise.resolve();
  const operation = ui.coordinator.run(() => busy.promise);
  reading.resolve({});
  await pending;
  busy.resolve(); await operation;
  assert.doesNotMatch(ui.element('restoreStatus').textContent, /Lettura del backup/);
  assert.equal(ui.element('restorePreview').hidden, true);
});

test('fix lettura: uscita e rientro consentono una nuova scelta prima della lettura precedente', async t => {
  const old = deferred();
  const ui = setup(t);
  ui.element('restoreFile').files = [{ size: 2, text: () => old.promise }];
  const pending = ui.element('restoreFile').dispatch('change');
  ui.ui.leave();
  let clicks = 0;
  ui.element('restoreFile').click = () => { clicks++; };
  ui.element('restoreBackup').dispatch('click');
  old.resolve('{}'); await pending;
  assert.equal(clicks, 1);
  assert.equal(ui.element('restorePreview').hidden, true);
});

test('fix lettura: callback vecchia non sblocca né sovrascrive una nuova lettura', async t => {
  const first = deferred(), second = deferred();
  const ui = setup(t);
  const file = ui.element('restoreFile');
  file.files = [{ size: 2, text: () => first.promise }];
  const old = file.dispatch('change');
  ui.ui.leave();
  file.files = [{ size: 2, text: () => second.promise }];
  const current = file.dispatch('change');
  first.resolve('{}'); await old;
  let clicks = 0;
  file.click = () => { clicks++; };
  ui.element('restoreBackup').dispatch('click');
  assert.equal(clicks, 0);
  assert.match(ui.element('restoreStatus').textContent, /Lettura del backup/);
  second.resolve('{}'); await current;
  assert.equal(ui.element('restorePreview').hidden, false);
  assert.equal(document.activeElement, ui.element('restoreImport'));
});

for (const stage of ['import', 'refresh']) {
  test(`fix contesto: uscita durante ${stage} evita risultato obsoleto e secondo import`, async t => {
    const gate = deferred();
    let imports = 0;
    const result = { calendarCount: 1, typeCount: 1, shiftCount: 1, calendars: [{ name: 'Lavoro' }] };
    const ui = setup(t, {
      importData: async () => { imports++; return stage === 'import' ? gate.promise : result; },
      refreshCatalog: async () => stage === 'refresh' ? gate.promise : undefined
    });
    await select(ui);
    const pending = ui.element('restoreImport').dispatch('click');
    while (!imports) await Promise.resolve();
    if (stage === 'refresh') { await Promise.resolve(); await Promise.resolve(); }
    ui.ui.leave();
    ui.element('restoreBackup').focus();
    gate.resolve(stage === 'import' ? result : undefined); await pending;
    await ui.element('restoreImport').dispatch('click');
    assert.equal(ui.element('restoreResult').hidden, true);
    assert.equal(ui.element('restoreStatus').textContent, '');
    assert.equal(imports, 1);
    assert.equal(document.activeElement, ui.element('restoreBackup'));
  });
}

test('regressione contesto: conferma obsoleta non avvia importazioni', async t => {
  const confirmation = deferred();
  const ui = setup(t, { dialog: { confirm: () => confirmation.promise } });
  await select(ui);
  const pending = ui.element('restoreImport').dispatch('click');
  ui.ui.leave();
  confirmation.resolve(true); await pending;
  assert.equal(ui.counts().count, 0);
  assert.equal(ui.element('restoreResult').hidden, true);
});

for (const state of ['preview', 'result']) {
  test(`regressione selettore: annullare la scelta conserva ${state}`, async t => {
    const ui = setup(t);
    await select(ui);
    if (state === 'result') await ui.element('restoreImport').dispatch('click');
    let clicks = 0;
    ui.element('restoreFile').click = () => { clicks++; };
    ui.element('restoreFile').value = 'backup.json';
    ui.element('restoreBackup').dispatch('click');
    ui.element('restoreFile').files = [];
    await ui.element('restoreFile').dispatch('change');
    assert.equal(clicks, 1);
    assert.equal(ui.element('restoreFile').value, '');
    assert.equal(ui.element(state === 'preview' ? 'restorePreview' : 'restoreResult').hidden, false);
    assert.equal(ui.counts().count, state === 'result' ? 1 : 0);
  });
}

test('anteprima e risultato descrivono i comandi focalizzati senza regioni live duplicate', async t => {
  const ui = setup(t, { preview: async () => ({ exportedAt: '2026-12-15T10:00:00Z', calendarCount: 1, typeCount: 1, shiftCount: 2,
    calendars: [{ originalName: 'Lavoro', proposedName: 'Lavoro (2)', nameConflict: true, originIdConflict: true, warnings: ['mancante'] }] }) });
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="restoreImport"[^>]*aria-describedby="restoreSummary restoreCalendars"/);
  assert.match(html, /id="restoreGoCalendars"[^>]*aria-describedby="restoreResultText restoreResultNames"/);
  for (const id of ['restorePreview', 'restoreResult', 'restoreSummary', 'restoreCalendars', 'restoreResultText', 'restoreResultNames']) {
    const tag = html.match(new RegExp(`<[^>]+id="${id}"[^>]*>`))[0];
    assert.doesNotMatch(tag, /aria-live|role="(?:status|alert)"/);
  }
  await select(ui);
  assert.equal(document.activeElement, ui.element('restoreImport'));
  assert.match(ui.element('restoreSummary').textContent, /Calendari: 1.*turni: 2/);
  const warning = ui.element('restoreCalendars').children[0].textContent;
  for (const message of [/Lavoro \(2\)/, /non disponibile/, /copia indipendente/]) assert.match(warning, message);
  assert.equal(ui.element('restoreStatus').textContent, '');
  await ui.element('restoreImport').dispatch('click');
  assert.equal(document.activeElement, ui.element('restoreGoCalendars'));
  assert.match(ui.element('restoreResultText').textContent, /cambiati rispetto all’anteprima/);
  assert.equal(ui.element('restoreResultNames').children[0].textContent, 'Lavoro (importato)');
  assert.equal(ui.element('restoreStatus').textContent, '');
});

test('importazione annuncia attività dopo la conferma e conserva gli avvisi di aggiornamento', async t => {
  let resolve;
  const ui = setup(t, { importData: () => new Promise(r => { resolve = r; }), refreshCatalog: async () => { throw new Error('test'); } });
  await select(ui);
  const pending = ui.element('restoreImport').dispatch('click');
  while (!resolve) await Promise.resolve();
  assert.match(ui.element('restoreStatus').textContent, /in corso/);
  resolve({ calendarCount: 1, typeCount: 1, shiftCount: 2, calendars: [{ name: 'Lavoro' }] });
  await pending;
  assert.match(ui.element('restoreResultText').textContent, /Impossibile aggiornare la lista/);
  assert.equal(document.activeElement, ui.element('restoreGoCalendars'));
  assert.equal(ui.element('restoreStatus').textContent, '');
});

test('anteprima non scrive, conferma importa una volta e mostra i nomi effettivi', async t => {
  const ui = setup(t);
  await select(ui);
  assert.equal(ui.element('restorePreview').hidden, false);
  assert.equal(ui.counts().count, 0);
  const first = ui.element('restoreImport').dispatch('click');
  const second = ui.element('restoreImport').dispatch('click');
  await Promise.all([first, second]);
  assert.deepEqual(ui.counts(), { count: 1, refreshed: 1 });
  assert.equal(ui.element('restoreResult').hidden, false);
  assert.match(ui.element('restoreResultText').textContent, /cambiati rispetto all’anteprima/);
  assert.equal(ui.element('restoreResultNames').children[0].textContent, 'Lavoro (importato)');
  assert.equal(document.activeElement, ui.element('restoreGoCalendars'));
});

test('annullamento conserva anteprima, errore consente nuovo tentativo', async t => {
  let confirmed = false;
  const ui = setup(t, { dialog: { confirm: async () => confirmed }, importData: async () => { throw new Error('test'); } });
  await select(ui);
  await ui.element('restoreImport').dispatch('click');
  assert.equal(ui.element('restorePreview').hidden, false);
  confirmed = true;
  await ui.element('restoreImport').dispatch('click');
  assert.equal(ui.element('restorePreview').hidden, false);
  assert.match(ui.element('restoreStatus').textContent, /Nessun calendario/);
  await ui.element('restoreCancel').dispatch('click');
  assert.equal(ui.element('restorePreview').hidden, true);
  assert.equal(document.activeElement, ui.element('restoreBackup'));
});

test('anteprima obsoleta non attiva importazioni', async t => {
  let resolve;
  const ui = setup(t, { preview: () => new Promise(r => { resolve = r; }) });
  const pending = select(ui);
  await Promise.resolve();
  ui.ui.leave();
  resolve({ calendars: [], exportedAt: '2026-12-15T10:00:00.000Z' });
  await pending;
  assert.equal(ui.element('restorePreview').hidden, true);
  assert.equal(ui.counts().count, 0);
});

test('backup non valido mostra errore e permette una nuova selezione', async t => {
  let valid = false;
  const ui = setup(t, { preview: async () => {
    if (!valid) throw new Error('File JSON non valido.');
    return { exportedAt: '2026-12-15T10:00:00.000Z', calendarCount: 0, typeCount: 0, shiftCount: 0, calendars: [] };
  } });
  await select(ui);
  assert.match(ui.element('restoreStatus').textContent, /non valido/);
  assert.equal(ui.counts().count, 0);
  valid = true;
  await select(ui);
  assert.equal(ui.element('restorePreview').hidden, false);
});

test('servizi reali: anteprima senza scritture, ripristino additivo e catalogo aggiornato', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const db = new FakeIndexedDB();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: db });
  t.after(() => previous ? Object.defineProperty(globalThis, 'indexedDB', previous) : delete globalThis.indexedDB);
  await createCalendar({ id: 'active', name: 'Lavoro', shifts: { '2026-12-01': [{ id: 't', kind: 'all-day', typeId: 'old' }] } });
  const before = await loadCalendarState('active');
  const backup = await exportBackup();
  let catalog;
  const ui = setup(t, { preview: previewBackupImport, importData: importBackup, refreshCatalog: async () => { catalog = await listCalendars(); } });
  const stores = structuredClone(db.databasesByName.get('turni-gloria').stores);
  await select(ui, backup);
  assert.deepEqual(db.databasesByName.get('turni-gloria').stores, stores);
  await ui.element('restoreImport').dispatch('click');
  assert.equal(catalog.length, 2);
  assert.deepEqual(await loadCalendarState('active'), before);
  assert.equal(ui.element('restoreResult').hidden, false);
});
