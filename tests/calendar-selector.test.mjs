import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCalendar, createDefaultShiftTypes, createInitialState, listCalendars, loadCalendarState, saveCalendarState } from '../src/services/storage.js';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';

const dialogElements = new Map();
const lastActiveCalendarKey = 'turni:lastActiveCalendarId';

class Element {
  constructor() {
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this.captureListeners = new Map();
    this.style = {};
    this.value = '';
    this.open = false;
    this.className = '';
    this.classList = {
      contains: name => this.className.split(' ').includes(name),
      add: name => { this.className = [...new Set([...this.className.split(' '), name])].join(' '); },
      remove: name => { this.className = this.className.split(' ').filter(part => part !== name).join(' '); }
    };
  }

  addEventListener(name, listener, capture = false) {
    const registry = capture === true ? this.captureListeners : this.listeners;
    const listeners = registry.get(name) || [];
    listeners.push(listener);
    registry.set(name, listeners);
  }

  removeEventListener(name, listener) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== listener));
  }

  async dispatch(name, { skipCapture = false } = {}) {
    let stopped = false;
    const event = {
      currentTarget: this,
      target: this,
      preventDefault() {},
      stopImmediatePropagation() { stopped = true; }
    };
    if (!skipCapture) {
      const ancestors = [];
      for (let parent = this.parent; parent; parent = parent.parent) ancestors.unshift(parent);
      for (const ancestor of ancestors) {
        for (const listener of ancestor.captureListeners.get(name) || []) {
          listener(event);
          if (stopped) return { stopped };
        }
      }
    }
    for (const listener of this.listeners.get(name) || []) {
      await listener(event);
    }
    return { stopped };
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(item) { item.parent = this; this.children.push(item); }
  append(...items) { items.forEach(item => this.appendChild(item)); }
  replaceChildren(...items) {
    this.children.forEach(child => { child.parent = null; });
    this.children = [];
    this.append(...items);
  }
  set innerHTML(value) { this.html = value; this.replaceChildren(); }
  get innerHTML() { return this.html; }
  get selectedOptions() { return this.children.filter(option => option.value === this.value); }
  focus() {
    if (this.disabled) return;
    document.activeElement = this;
    for (let target = this; target; target = target.parent) {
      for (const listener of target.listeners.get('focusin') || []) listener({ target: this });
    }
  }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    return this.dispatch('close');
  }

  querySelector(selector) {
    assert.equal(selector, '.dialog-btn--secondary');
    return this.children.find(child => child.classList.contains('dialog-btn--secondary'));
  }
}

function installBrowser(t, indexedDB, reload = () => assert.fail('Cambio calendario con reload'), storage = new FakeLocalStorage()) {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const elements = new Map();
  for (const [, tag, attributes] of html.matchAll(/<([a-z][\w-]*)\b([^>]*\bid="[^"]+"[^>]*)>/g)) {
    const id = attributes.match(/\bid="([^"]+)"/)[1];
    const element = dialogElements.get(id) || new Element();
    element.id = id;
    element.tag = tag;
    element.className = attributes.match(/\bclass="([^"]+)"/)?.[1] || '';
    element.defaultValue = attributes.match(/\bvalue="([^"]+)"/)?.[1] || '';
    element.value = element.defaultValue;
    element.style.display = attributes.includes('display:none') ? 'none' : '';
    element.disabled = /\sdisabled\b/.test(attributes);
    elements.set(element.id, element);
    if (id.startsWith('appDialog')) dialogElements.set(id, element);
  }
  const element = id => {
    assert.ok(elements.has(id), 'Elemento presente nel markup: ' + id);
    return elements.get(id);
  };
  const findElement = (root, id) => {
    if (root.id === id) return root;
    for (const child of root.children) {
      const found = findElement(child, id);
      if (found) return found;
    }
  };
  element('appDialogActions').parent = element('appDialog');
  const panels = [...elements.values()].filter(item => item.classList.contains('panel'));
  const app = new Element();
  for (const [id, item] of elements) {
    if (!dialogElements.has(id)) item.parent = app;
  }
  const meta = new Element();
  const radio = new Element();
  const progress = new Element();
  const document = {
    body: new Element(),
    documentElement: { dataset: {} },
    getElementById: id => elements.get(id) || findElement(element('appDialogActions'), id) || null,
    createElement: () => new Element(),
    querySelector(selector) {
      if (selector === '.app') return app;
      if (selector === 'meta[name="theme-color"]') return meta;
      if (selector === '.progress') return progress;
      if (selector === 'input[name="manualInsertionMode"][value="all-day"]') return radio;
      assert.fail('Unexpected selector: ' + selector);
    },
    querySelectorAll(selector) {
      if (selector === '.panel') return panels;
      if (selector === 'input[name="manualInsertionMode"]') return [radio];
      if (selector.startsWith('#calendarSelect, ')) {
        return ['calendarSelect', 'newCalendarButton', 'openManual', 'openEdit', 'openConfig', 'finishManual', 'saveEdit', 'saveType']
          .map(element);
      }
      if (selector === '.app button, .app input, .app select') {
        return [...elements.values()].filter(item => item.parent === app && ['button', 'input', 'select'].includes(item.tag));
      }
      assert.fail('Unexpected selector: ' + selector);
    }
  };
  document.activeElement = document.body;
  const globals = {
    document, indexedDB, navigator: {},
    localStorage: storage,
    window: {
      matchMedia: () => ({ matches: false }),
      location: { reload }
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  return element;
}

async function waitFor(condition) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('La condizione attesa non si è verificata.');
}

function findButton(root, label) {
  if (root.textContent === label && root.listeners.has('click')) return root;
  for (const child of root.children) {
    const match = findButton(child, label);
    if (match) return match;
  }
}

test('il selettore conserva il contesto attivo, protegge il cambio e indirizza i salvataggi al calendario selezionato', { timeout: 5000 }, async t => {
  const indexedDB = new FakeIndexedDB();
  const element = installBrowser(t, indexedDB);
  const localId = 'local-default';
  const otherId = 'calendar-b';
  const date = createInitialState().selectedKey;
  const types = description => [{ id: 'M', code: 'M', description, color: '#123456' }];
  const shifts = id => ({ [date]: [{ id, kind: 'timed', typeId: 'M', startTime: '08:00', endTime: '12:00' }] });
  assert.equal((await createCalendar({
    id: localId, name: 'Lavoro', shifts: shifts('local-shift'), shiftTypes: types('Turno lavoro')
  })).ok, true);
  assert.equal((await createCalendar({
    id: otherId, name: 'Personale', shifts: shifts('personal-shift'), shiftTypes: types('Turno personale')
  })).ok, true);
  assert.equal((await saveCalendarState(otherId, {
    shifts: shifts('personal-shift'), shiftTypes: types('Turno personale')
  }, 0)).ok, true);

  const select = element('calendarSelect');
  const change = id => {
    select.value = id;
    return select.dispatch('change');
  };
  const click = id => element(id).dispatch('click');
  const dialogTitle = () => element('appDialogTitle').textContent;
  const switchTitle = 'Vuoi cambiare calendario?';
  const dismiss = async (title, action = 0) => {
    await waitFor(() => element('appDialog').open && dialogTitle() === title);
    await element('appDialogActions').children[action].dispatch('click');
  };

  await import('../src/app.js');
  await waitFor(() => !select.disabled);

  await t.test('l’avvio popola il catalogo e mostra il nome attivo', () => {
    assert.deepEqual(new Map(select.children.map(option => [option.value, option.textContent])), new Map([
      [localId, 'Lavoro'], [otherId, 'Personale']
    ]));
    assert.equal(select.value, localId);
    assert.match(element('dayDetail').innerHTML, /Turno lavoro/);
  });

  await t.test('il cambio A → B → A aggiorna dettaglio e preferenza senza scrivere gli snapshot', async t => {
    const original = await loadCalendarState(localId);
    const otherOriginal = await loadCalendarState(otherId);
    const storage = globalThis.localStorage;
    const setItem = storage.setItem.bind(storage);
    const writes = t.mock.method(storage, 'setItem', (key, value) => {
      assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'true');
      assert.equal(element('calendarPanel').classList.contains('active'), true);
      assert.equal(select.value, value);
      assert.match(element('dayDetail').innerHTML, value === otherId ? /Turno personale/ : /Turno lavoro/);
      setItem(key, value);
    });
    await change(otherId);
    assert.equal(storage.getItem(lastActiveCalendarKey), otherId);
    assert.equal(select.selectedOptions[0].textContent, 'Personale');
    assert.match(element('dayDetail').innerHTML, /Turno personale/);
    await change(localId);
    assert.equal(storage.getItem(lastActiveCalendarKey), localId);
    assert.equal(select.value, localId);
    assert.match(element('dayDetail').innerHTML, /Turno lavoro/);
    assert.deepEqual(await loadCalendarState(localId), original);
    assert.deepEqual(await loadCalendarState(otherId), otherOriginal);
    assert.deepEqual(writes.mock.calls.map(call => call.arguments), [
      [lastActiveCalendarKey, otherId], [lastActiveCalendarKey, localId]
    ]);
  });

  await t.test('i pannelli aperti e invariati consentono il cambio senza conferma', async () => {
    for (const [open, panel, prepare] of [
      ['openManual', 'manualPanel', () => click('startManual')],
      ['openEdit', 'editPanel', () => click('loadEdit')],
      ['openConfig', 'configPanel', () => findButton(element('configList'), 'Modifica').dispatch('click')]
    ]) {
      await click(open);
      await prepare();
      assert.equal(element(panel).classList.contains('active'), true);
      await change(otherId);
      assert.equal(select.value, otherId);
      assert.ok(!element('appDialog').open);
      assert.equal(element(panel).classList.contains('active'), false);
      assert.equal(element('calendarPanel').classList.contains('active'), true);
      await change(localId);
    }
  });

  await t.test('Resta qui ed Esc conservano la bozza aperta, la conferma la azzera dopo il cambio', async () => {
    const original = await loadCalendarState(localId);
    await click('openManual');
    element('startDate').value = '2030-12-01';
    await click('startManual');
    await element('manualChoices').children[0].dispatch('click');
    await click('manualBack');
    const rows = element('manualDayEntries').children;
    assert.equal(rows.length, 1);
    for (const escape of [false, true]) {
      const switching = change(otherId);
      await waitFor(() => element('appDialog').open && dialogTitle() === switchTitle);
      assert.equal(select.value, localId);
      assert.equal(select.disabled, true);
      assert.equal(element('appDialogMessage').textContent, 'Hai modifiche non salvate che andranno perse.');
      assert.deepEqual(element('appDialogActions').children.map(button => button.textContent), [
        'Resta qui', 'Cambia calendario'
      ]);
      if (escape) await element('appDialog').dispatch('cancel');
      else await dismiss(switchTitle);
      await switching;
      assert.equal(select.value, localId);
      assert.equal(localStorage.getItem(lastActiveCalendarKey), localId);
      assert.equal(select.disabled, false);
      assert.equal(element('manualPanel').classList.contains('active'), true);
      assert.equal(element('manualSetup').style.display, 'block');
      assert.equal(element('startDate').value, '2030-12-01');
      assert.strictEqual(element('manualDayEntries').children, rows);
    }
    const switching = change(otherId);
    await dismiss(switchTitle, 1);
    await switching;
    assert.equal(select.value, otherId);
    assert.equal(element('calendarPanel').classList.contains('active'), true);
    assert.equal(element('manualDayEntries').children.length, 0);
    assert.equal(element('manualChoices').children.length, 0);
    assert.deepEqual(await loadCalendarState(localId), original);
    await change(localId);
  });

  await t.test('una proposta di modifica resta protetta e blocca cambi e salvataggi concorrenti durante la conferma', async () => {
    const original = await loadCalendarState(localId);
    await click('openEdit');
    await click('loadEdit');
    element('editStartTime').value = '09:00';
    const first = change(otherId);
    await waitFor(() => element('appDialog').open && dialogTitle() === switchTitle);
    assert.equal(select.disabled, true);
    assert.equal(element('saveEdit').disabled, true);
    assert.equal(select.value, localId);

    // Dispatch even though the controls are disabled to exercise the shared lock.
    const second = change(otherId);
    const attemptedSave = click('saveEdit');
    await dismiss(switchTitle);
    await dismiss('Operazione in corso');
    await dismiss('Operazione in corso');
    await Promise.all([first, second, attemptedSave]);
    assert.equal(select.value, localId);
    assert.equal(element('editPanel').classList.contains('active'), true);
    assert.equal(element('editStartTime').value, '09:00');
    assert.deepEqual(await loadCalendarState(localId), original);

    const confirmed = change(otherId);
    await dismiss(switchTitle, 1);
    await confirmed;
    assert.equal(select.value, otherId);
    assert.equal(element('editStartTime').value, '');
    assert.equal(element('editTimedEntries').children.length, 0);
    assert.equal(element('editChoices').children.length, 0);
    assert.equal(element('deleteSelectedShift').hidden, true);
    assert.match(element('dayDetail').innerHTML, /Turno personale/);
    await change(localId);
  });

  await t.test('un intento di eliminazione resta pendente anche dopo il riallineamento del turno', async () => {
    const snapshot = await loadCalendarState(localId);
    assert.equal((await saveCalendarState(localId, snapshot, snapshot.revision)).ok, true);
    const remote = await loadCalendarState(localId);
    await click('openEdit');
    await click('loadEdit');
    const deletion = click('deleteSelectedShift');
    await dismiss('Conferma eliminazione turno', 1);
    await dismiss('Il calendario è stato aggiornato', 1);
    await dismiss('Versione più recente caricata');
    await deletion;
    await click('backEdit');
    await click('cancelEdit');

    const switching = change(otherId);
    await dismiss(switchTitle, 1);
    await switching;
    assert.equal(select.value, otherId);
    assert.equal(element('editTimedEntries').children.length, 0);
    assert.deepEqual(await loadCalendarState(localId), remote);
    await change(localId);
    assert.equal(select.value, localId);
    assert.ok(!element('appDialog').open);
  });

  await t.test('una tipologia con un’intenzione pendente a pannello chiuso richiede conferma', async () => {
    const snapshot = await loadCalendarState(localId);
    assert.equal((await saveCalendarState(localId, snapshot, snapshot.revision)).ok, true);
    const remote = await loadCalendarState(localId);
    await click('openConfig');
    const archive = findButton(element('configList'), 'Archivia').dispatch('click');
    await dismiss('Archivia tipologia', 1);
    await dismiss('Il calendario è stato aggiornato', 1);
    await dismiss('Versione più recente caricata');
    await archive;
    await click('cancelConfig');
    assert.ok(findButton(element('configList'), 'Riprova operazione'));
    assert.equal(element('typeCode').value, '');

    const cancel = change(otherId);
    await dismiss(switchTitle);
    await cancel;
    assert.equal(select.value, localId);
    assert.ok(findButton(element('configList'), 'Riprova operazione'));

    const confirmed = change(otherId);
    await dismiss(switchTitle, 1);
    await confirmed;
    assert.equal(select.value, otherId);
    assert.equal(element('configList').children.length, 0);
    assert.deepEqual(await loadCalendarState(localId), remote);
    await change(localId);
    assert.equal(select.value, localId);
  });

  await t.test('un cambio in corso blocca un secondo cambio e mantiene l’opzione attiva durante la lettura', async () => {
    const gate = indexedDB.holdNextComplete();
    const first = change(otherId);
    await Promise.race([gate.held, first]);
    try {
      assert.equal(select.disabled, true);
      assert.equal(select.value, localId);
      const second = change(otherId);
      await dismiss('Operazione in corso');
      await second;
      assert.equal(select.value, localId);
    } finally {
      gate.release();
    }
    await first;
    assert.equal(select.value, otherId);
    assert.equal(select.disabled, false);
  });

  await t.test('una voce di catalogo rimossa ripristina il selettore e il dettaglio precedente', async () => {
    const catalog = indexedDB.databasesByName.get('turni-gloria').stores.get('calendars');
    const metadata = catalog.get(localId);
    catalog.delete(localId);
    try {
      const failed = change(localId);
      await dismiss('Calendario non caricato');
      await failed;
      assert.match(element('appDialogMessage').textContent, /non è disponibile/);
      assert.equal(select.value, otherId);
      assert.match(element('dayDetail').innerHTML, /Turno personale/);
    } finally {
      catalog.set(localId, metadata);
    }
  });

  await t.test('un errore di lettura dopo la conferma conserva il modulo compilato e il calendario attivo', async () => {
    const original = await loadCalendarState(otherId);
    await click('openConfig');
    element('typeCode').value = 'X';
    element('typeDescription').value = 'Proposta';
    element('typeColor').value = '#abcdef';
    const rows = element('configList').children;
    const database = indexedDB.databasesByName.get('turni-gloria');
    const transaction = database.transaction;
    database.transaction = () => { throw new Error('Lettura del calendario non riuscita.'); };
    try {
      const failed = change(localId);
      await dismiss(switchTitle, 1);
      await dismiss('Calendario non caricato');
      await failed;
      assert.match(element('appDialogMessage').textContent, /Lettura del calendario non riuscita/);
      assert.equal(select.value, otherId);
      assert.match(element('dayDetail').innerHTML, /Turno personale/);
      assert.equal(element('configPanel').classList.contains('active'), true);
      assert.equal(localStorage.getItem(lastActiveCalendarKey), otherId);
      assert.equal(element('typeCode').value, 'X');
      assert.equal(element('typeDescription').value, 'Proposta');
      assert.equal(element('typeColor').value, '#abcdef');
      assert.strictEqual(element('configList').children, rows);
      assert.ok(!document.querySelector('.app').inert);
      assert.equal(select.disabled, false);
    } finally {
      database.transaction = transaction;
    }
    const retry = change(localId);
    await dismiss(switchTitle, 1);
    await retry;
    assert.equal(select.value, localId);
    assert.equal(element('calendarPanel').classList.contains('active'), true);
    assert.equal(element('typeCode').value, '');
    assert.equal(element('typeDescription').value, '');
    assert.equal(element('typeColor').value, '#f5d76e');
    assert.equal(element('configList').children.length, 0);
    assert.deepEqual(await loadCalendarState(otherId), original);
    await change(otherId);
  });

  await t.test('un salvataggio manuale usa la revisione e lo snapshot del calendario selezionato', async () => {
    const original = await loadCalendarState(localId);
    const draftDate = '2030-12-01';
    await click('openManual');
    element('startDate').value = draftDate;
    await click('startManual');
    await element('manualChoices').children[0].dispatch('click');
    const gate = indexedDB.holdNextComplete();
    const save = click('finishManual');
    await dismiss('Salvare i turni?', 1);
    await Promise.race([gate.held, save]);
    try {
      const blocked = change(localId);
      await dismiss('Operazione in corso');
      await blocked;
      assert.equal(select.value, otherId);
    } finally {
      gate.release();
    }
    await save;
    await click('returnCalendarBtn');
    const result = await loadCalendarState(otherId);
    assert.equal(result.revision, 2);
    assert.equal(result.shifts[draftDate][0].typeId, 'M');
    assert.deepEqual(await loadCalendarState(localId), original);
    await change(localId);
    assert.equal(select.value, localId);
  });

  await t.test('un conflitto senza bozza non richiede conferma', async () => {
    const snapshot = await loadCalendarState(localId);
    assert.equal((await saveCalendarState(localId, snapshot, snapshot.revision)).ok, true);
    const remote = await loadCalendarState(localId);
    await click('openConfig');
    element('typeCode').value = 'X';
    element('typeDescription').value = 'Proposta';
    const saving = click('saveType');
    await dismiss('Il calendario è stato aggiornato');
    await saving;
    element('typeCode').value = '';
    element('typeDescription').value = '';
    await change(otherId);
    assert.equal(select.value, otherId);
    assert.ok(!element('appDialog').open);
    assert.deepEqual(await loadCalendarState(localId), remote);
  });
});

const postLoadFailures = [
  ['reset manuale', (element, fail) => { element('manualChoices').replaceChildren = fail; }],
  ['reset modifica turni', (element, fail) => { element('editChoices').replaceChildren = fail; }],
  ['reset tipologie', (element, fail) => { element('configList').replaceChildren = fail; }],
  ['aggiornamento del selettore', (element, fail) => {
    Object.defineProperty(element('calendarSelect'), 'selectedOptions', { get: fail });
  }],
  ['chiusura dei pannelli', (element, fail) => { element('configPanel').classList.remove = fail; }],
  ['rendering', (element, fail) => { element('calendar').appendChild = fail; }]
];

for (const [phase, injectFailure] of postLoadFailures) {
  test(`un errore dopo l’attivazione (${phase}) blocca cambi e salvataggi`, { timeout: 5000 }, async t => {
    const indexedDB = new FakeIndexedDB();
    let reloads = 0;
    const element = installBrowser(t, indexedDB, () => { reloads++; });
    const localId = 'local-default';
    const otherId = 'calendar-b';
    assert.equal((await createCalendar({ id: localId, name: 'Lavoro' })).ok, true);
    assert.equal((await createCalendar({ id: otherId, name: 'Personale' })).ok, true);
    const beforeA = await loadCalendarState(localId);
    const beforeB = await loadCalendarState(otherId);
    const errors = t.mock.method(console, 'error', () => {});

    await import(`../src/app.js?post-load-failure=${encodeURIComponent(phase)}`);
    const select = element('calendarSelect');
    await waitFor(() => !select.disabled);
    localStorage.setItem(lastActiveCalendarKey, localId);
    const preferenceWrites = t.mock.method(localStorage, 'setItem');
    await element('openConfig').dispatch('click');
    element('typeCode').value = 'OLD';
    element('typeDescription').value = 'Bozza preparata su A';

    const failure = new Error('Guasto simulato: ' + phase);
    injectFailure(element, () => { throw failure; });
    const db = indexedDB.databasesByName.get('turni-gloria');
    const transaction = db.transaction.bind(db);
    const modes = [];
    db.transaction = (stores, mode) => {
      modes.push(mode);
      return transaction(stores, mode);
    };

    select.value = otherId;
    const switching = select.dispatch('change');
    await waitFor(() => element('appDialog').open && element('appDialogTitle').textContent === 'Vuoi cambiare calendario?');
    await element('appDialogActions').children[1].dispatch('click');
    await waitFor(() => element('appDialog').open && element('appDialogTitle').textContent === 'Ricarica l’app');
    assert.equal(errors.mock.callCount(), 1);
    assert.deepEqual(errors.mock.calls[0].arguments[1], { calendarId: otherId, error: failure });
    assert.match(element('appDialogMessage').textContent, /cambio di calendario è riuscito/);
    assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
    assert.equal(document.querySelector('.app').inert, true);
    assert.equal(select.disabled, true);
    assert.equal(element('saveType').disabled, true);
    assert.equal(element('stateOperationStatus').hidden, false);
    assert.equal(reloads, 0);

    const chooseReload = phase === 'rendering';
    await element('appDialogActions').children[chooseReload ? 1 : 0].dispatch('click');
    await switching;
    assert.equal(reloads, chooseReload ? 1 : 0);
    assert.equal(document.querySelector('.app').inert, true);
    assert.equal(select.disabled, true);
    assert.equal(element('saveType').disabled, true);

    const saveButton = element('saveType');
    element('typeCode').value = 'OLD';
    element('typeDescription').value = 'Bozza preparata su A';
    assert.equal((await saveButton.dispatch('keydown')).stopped, true);
    assert.equal((await saveButton.dispatch('click')).stopped, true);

    // Exercise the existing controller handler even without DOM event protection.
    const staleSave = saveButton.dispatch('click', { skipCapture: true });
    await waitFor(() => element('appDialog').open && element('appDialogTitle').textContent === 'Operazione in corso');
    await element('appDialogActions').children[0].dispatch('click');
    await staleSave;
    select.value = localId;
    assert.equal((await select.dispatch('change')).stopped, true);
    await select.dispatch('change', { skipCapture: true });
    assert.equal(element('appDialog').open, false);
    assert.deepEqual(modes, ['readonly'], 'solo la lettura del cambio iniziale raggiunge IndexedDB');
    assert.deepEqual(await loadCalendarState(localId), beforeA);
    assert.deepEqual(await loadCalendarState(otherId), beforeB);
    assert.equal(localStorage.getItem(lastActiveCalendarKey), localId);
    assert.equal(preferenceWrites.mock.callCount(), 0);
  });
}

async function setupCalendarCreation(t, scenario, { secondary = false } = {}) {
  const indexedDB = new FakeIndexedDB();
  const element = installBrowser(t, indexedDB);
  const localId = 'local-default';
  const defaultTypes = createDefaultShiftTypes();
  const date = createInitialState().selectedKey;
  const shifts = { [date]: [{ id: 'existing', kind: 'all-day', typeId: 'M2' }] };
  assert.equal((await createCalendar({ id: localId, name: 'Lavoro', shifts, shiftTypes: defaultTypes })).ok, true);
  assert.equal((await saveCalendarState(localId, { shifts, shiftTypes: defaultTypes }, 0)).ok, true);
  if (secondary) {
    assert.equal((await createCalendar({ id: 'calendar-b', name: 'Personale', shifts, shiftTypes: defaultTypes })).ok, true);
  }
  const before = await loadCalendarState(localId);
  await import(`../src/app.js?create-calendar=${scenario}`);

  const button = element('newCalendarButton');
  const select = element('calendarSelect');
  const modal = element('appDialog');
  const actions = element('appDialogActions');
  const activeTitle = () => element('appDialogTitle').textContent;
  await waitFor(() => !button.disabled);
  localStorage.setItem(lastActiveCalendarKey, localId);

  const prompt = () => {
    const [form] = actions.children;
    const [, field, , error, row] = form.children;
    return { form, field, error, cancel: row.children[0] };
  };
  const waitForDialog = title => waitFor(() => modal.open && activeTitle() === title);
  const open = async () => {
    button.focus();
    const flow = button.dispatch('click');
    await waitForDialog('Nuovo calendario');
    return { flow, ...prompt() };
  };
  const enterName = (currentPrompt, name) => {
    currentPrompt.field.value = name;
    return currentPrompt.form.dispatch('submit');
  };
  const makeDraft = async () => {
    await element('openConfig').dispatch('click');
    element('typeCode').value = 'DRAFT';
    element('typeDescription').value = 'Descrizione da conservare';
  };
  const assertDraft = () => {
    assert.equal(element('typeCode').value, 'DRAFT');
    assert.equal(element('typeDescription').value, 'Descrizione da conservare');
    assert.equal(element('configPanel').classList.contains('active'), true);
  };
  return {
    indexedDB, element, localId, before, button, select, modal, actions,
    open, prompt, enterName, waitForDialog, makeDraft, assertDraft
  };
}

test('annullare il nuovo calendario da Annulla, Esc o Resta qui conserva dati e focus', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'cancel');
  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  const transaction = db.transaction.bind(db);
  const modes = [];
  db.transaction = (stores, mode) => { modes.push(mode); return transaction(stores, mode); };

  await ui.makeDraft();
  for (const cancel of [prompt => prompt.cancel.dispatch('click'), () => ui.modal.dispatch('cancel')]) {
    const prompt = await ui.open();
    assert.equal(document.activeElement, prompt.field);
    assert.equal(ui.button.disabled, true);
    assert.equal(ui.select.disabled, true);
    prompt.field.value = 'Personale';
    await cancel(prompt);
    await prompt.flow;
    assert.equal(document.activeElement, ui.button);
    assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
    ui.assertDraft();
  }

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  assert.deepEqual(ui.actions.children.map(action => action.textContent), ['Resta qui', 'Crea e apri']);
  assert.equal(ui.button.disabled, true);
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  assert.equal(document.activeElement, ui.button);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  ui.assertDraft();
  assert.equal(ui.select.value, ui.localId);
  assert.deepEqual(modes, []);
  assert.deepEqual(await listCalendars(), [ui.before.calendar]);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('un duplicato si corregge nello stesso flusso e il nuovo calendario riceve i salvataggi', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'duplicate');
  const preferenceWrites = t.mock.method(localStorage, 'setItem');
  await ui.makeDraft();
  const prompt = await ui.open();
  await ui.enterName(prompt, '  LAVORO  ');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Nuovo calendario');
  const retry = ui.prompt();
  assert.equal(retry.error.textContent, 'Esiste già un calendario con questo nome');
  assert.equal(retry.field.value, 'LAVORO');
  assert.equal(retry.field.attributes.get('aria-invalid'), 'true');
  assert.equal(document.activeElement, retry.field);
  ui.assertDraft();
  assert.deepEqual(await listCalendars(), [ui.before.calendar]);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  assert.equal(preferenceWrites.mock.callCount(), 0);

  await ui.enterName(retry, '  Personale  ');
  await prompt.flow;
  const newId = ui.select.value;
  const created = await loadCalendarState(newId);
  assert.notEqual(newId, ui.localId);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), newId);
  assert.deepEqual(preferenceWrites.mock.calls.map(call => call.arguments), [[lastActiveCalendarKey, newId]]);
  assert.equal(created.calendar.name, 'Personale');
  assert.equal(created.revision, 0);
  assert.deepEqual(created.shifts, {});
  assert.deepEqual(created.shiftTypes, createDefaultShiftTypes());
  assert.equal(created.shiftTypes.length, 5);
  assert.equal(document.activeElement, ui.select);
  assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
  assert.equal(ui.element('typeCode').value, '');

  await ui.element('openConfig').dispatch('click');
  ui.element('typeCode').value = 'NEW';
  ui.element('typeDescription').value = 'Solo sul nuovo calendario';
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Tipologia salvata');
  await ui.actions.children[0].dispatch('click');
  await saving;
  const saved = await loadCalendarState(newId);
  assert.equal(saved.revision, 1);
  assert.equal(saved.shiftTypes.some(type => type.code === 'NEW'), true);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  ui.select.value = ui.localId;
  await ui.select.dispatch('change');
  assert.equal(ui.select.value, ui.localId);
  assert.deepEqual(await loadCalendarState(newId), saved);
});

test('un errore di scrittura conserva il nome e la bozza senza record parziali', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'create-error');
  await ui.makeDraft();
  const failPut = ui.indexedDB.takePutFailure.bind(ui.indexedDB);
  ui.indexedDB.takePutFailure = (store, key) => store === 'tipologieTurno' && key !== 'calendar:local-default'
    ? new Error('Scrittura simulata fallita') : failPut(store, key);

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Nuovo calendario');
  const retry = ui.prompt();
  assert.equal(retry.field.value, 'Personale');
  assert.match(retry.error.textContent, /Non è stato possibile creare/);
  ui.assertDraft();
  assert.equal(ui.button.disabled, true);
  assert.deepEqual(await listCalendars(), [ui.before.calendar]);
  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  assert.deepEqual([...db.stores.get('turni').keys()], ['calendar:local-default']);
  assert.deepEqual([...db.stores.get('tipologieTurno').keys()], ['calendar:local-default']);
  ui.indexedDB.takePutFailure = failPut;
  await ui.enterName(retry, retry.field.value);
  await prompt.flow;
  assert.equal(document.activeElement, ui.select);
  assert.equal((await loadCalendarState(ui.select.value)).calendar.name, 'Personale');
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('se il nuovo calendario non si apre resta nel selettore e la bozza rimane disponibile', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'activation-error');
  await ui.makeDraft();
  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  const transaction = db.transaction.bind(db);
  db.transaction = (stores, mode) => {
    if (mode === 'readonly' && stores.length === 3) {
      db.transaction = transaction;
      throw new Error('Lettura del calendario appena creato fallita');
    }
    return transaction(stores, mode);
  };

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Calendario creato. Non è stato possibile aprirlo');
  assert.equal(ui.select.value, ui.localId);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  const option = ui.select.children.find(child => child.textContent === 'Personale');
  assert.equal((await loadCalendarState(option.value)).revision, 0);
  assert.equal((await listCalendars()).length, 2);
  assert.equal(document.querySelector('.app').inert, undefined);
  ui.assertDraft();
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  assert.equal(document.activeElement, ui.button);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  ui.select.value = option.value;
  const switching = ui.select.dispatch('change');
  await ui.waitForDialog('Vuoi cambiare calendario?');
  await ui.actions.children[1].dispatch('click');
  await switching;
  assert.equal(ui.select.value, option.value);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), option.value);
  assert.equal(ui.element('typeCode').value, '');
  assert.equal((await listCalendars()).length, 2);
});

test('durante la creazione coordinata vengono respinti i doppi invii e gli altri cambi', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'busy');
  const existing = await createCalendar({ id: 'altro', name: 'Altro' });
  assert.equal(existing.ok, true);
  const staleOption = await loadCalendarState('altro');
  const prompt = await ui.open();
  await ui.button.dispatch('click');
  assert.equal(ui.prompt().field, prompt.field);

  const gate = ui.indexedDB.holdNextComplete();
  await ui.enterName(prompt, 'Personale');
  await gate.held;
  try {
    assert.equal(ui.button.disabled, true);
    assert.equal(ui.select.disabled, true);
    await ui.button.dispatch('click');
    await ui.enterName(prompt, 'Duplicato involontario');

    ui.select.value = 'altro';
    const change = ui.select.dispatch('change');
    await ui.waitForDialog('Operazione in corso');
    assert.equal(ui.select.value, ui.localId);
    await ui.actions.children[0].dispatch('click');
    await change;

    ui.element('typeCode').value = 'BUSY';
    ui.element('typeDescription').value = 'Tentativo durante la creazione';
    const saving = ui.element('saveType').dispatch('click', { skipCapture: true });
    await ui.waitForDialog('Operazione in corso');
    await ui.actions.children[0].dispatch('click');
    await saving;
  } finally {
    gate.release();
  }
  await prompt.flow;
  const created = await loadCalendarState(ui.select.value);
  assert.equal(created.calendar.name, 'Personale');
  assert.deepEqual(created.shiftTypes, createDefaultShiftTypes());
  assert.equal((await listCalendars()).length, 3);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  assert.deepEqual(await loadCalendarState('altro'), staleOption);
});

test('un guasto dopo avere attivato il calendario creato mantiene il blocco e protegge gli snapshot', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'post-activation-error');
  const failure = new Error('Reset simulato fallito');
  const errors = t.mock.method(console, 'error', () => {});
  ui.element('manualChoices').replaceChildren = () => { throw failure; };

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Ricarica l’app');
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  const catalog = await listCalendars();
  const created = catalog.find(calendar => calendar.name === 'Personale');
  assert.deepEqual(errors.mock.calls[0].arguments[1], { calendarId: created.id, error: failure });
  const before = await loadCalendarState(created.id);
  assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
  assert.equal(document.querySelector('.app').inert, true);
  assert.equal(ui.button.disabled, true);
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  await ui.button.dispatch('click', { skipCapture: true });
  assert.equal(ui.modal.open, false);

  ui.element('typeCode').value = 'OLD';
  ui.element('typeDescription').value = 'Non salvare';
  const saving = ui.element('saveType').dispatch('click', { skipCapture: true });
  await ui.waitForDialog('Operazione in corso');
  await ui.actions.children[0].dispatch('click');
  await saving;
  assert.deepEqual(await listCalendars(), catalog);
  assert.deepEqual(await loadCalendarState(created.id), before);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('una conferma di archiviazione accodata su A non scrive sul nuovo calendario con lo stesso ID di tipologia', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'stale-archive');
  await ui.element('openConfig').dispatch('click');
  const archive = findButton(ui.element('configList'), 'Archivia');
  const prompt = await ui.open();
  const archiving = archive.dispatch('click', { skipCapture: true });
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Archivia tipologia');
  await prompt.flow;

  const newId = ui.select.value;
  const before = await loadCalendarState(newId);
  const preferenceWrites = t.mock.method(localStorage, 'setItem');
  assert.notEqual(newId, ui.localId);
  assert.equal(before.revision, 0);
  assert.ok(before.shiftTypes.some(type => type.id === 'M2' && !type.archived));
  await ui.actions.children[1].dispatch('click');
  await archiving;
  assert.equal(ui.modal.open, false);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), newId);
  assert.equal(preferenceWrites.mock.callCount(), 0);
  assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
  assert.deepEqual(await loadCalendarState(newId), before);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  await ui.element('openConfig').dispatch('click');
  ui.element('typeCode').value = 'NEW';
  ui.element('typeDescription').value = 'Salvataggio sul nuovo calendario';
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Tipologia salvata');
  await ui.actions.children[0].dispatch('click');
  await saving;
  assert.equal((await loadCalendarState(newId)).revision, 1);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('ritornare da B ad A non riattiva una conferma di archiviazione precedente', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'stale-archive-roundtrip', { secondary: true });
  const beforeB = await loadCalendarState('calendar-b');
  await ui.element('openConfig').dispatch('click');
  const archiving = findButton(ui.element('configList'), 'Archivia').dispatch('click');
  await ui.waitForDialog('Archivia tipologia');

  for (const id of ['calendar-b', ui.localId]) {
    ui.select.value = id;
    await ui.select.dispatch('change', { skipCapture: true });
    assert.equal(ui.select.value, id);
  }
  await ui.actions.children[1].dispatch('click');
  await archiving;
  assert.equal(ui.modal.open, false);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);

  await ui.element('openConfig').dispatch('click');
  const canceled = findButton(ui.element('configList'), 'Archivia').dispatch('click');
  await ui.waitForDialog('Archivia tipologia');
  await ui.actions.children[0].dispatch('click');
  await canceled;
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  const fresh = findButton(ui.element('configList'), 'Archivia').dispatch('click');
  await ui.waitForDialog('Archivia tipologia');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Tipologia archiviata');
  await ui.actions.children[0].dispatch('click');
  await fresh;
  const after = await loadCalendarState(ui.localId);
  assert.equal(after.revision, ui.before.revision + 1);
  assert.equal(after.shiftTypes.find(type => type.id === 'M2').archived, true);
  assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);
});

test('la conferma di un riallineamento avviato su A non ricarica B', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'stale-conflict-recovery', { secondary: true });
  assert.equal((await saveCalendarState(ui.localId, ui.before, ui.before.revision)).ok, true);
  await ui.makeDraft();
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Il calendario è stato aggiornato');

  ui.element('typeCode').value = '';
  ui.element('typeDescription').value = '';
  ui.select.value = 'calendar-b';
  await ui.select.dispatch('change', { skipCapture: true });
  assert.equal(ui.select.value, 'calendar-b');
  assert.equal(localStorage.getItem(lastActiveCalendarKey), 'calendar-b');
  const preferenceWrites = t.mock.method(localStorage, 'setItem');

  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  const transaction = db.transaction.bind(db);
  const modes = [];
  db.transaction = (stores, mode) => { modes.push(mode); return transaction(stores, mode); };
  await ui.actions.children[1].dispatch('click');
  await saving;
  assert.equal(ui.modal.open, false);
  assert.deepEqual(modes, []);
  assert.equal(preferenceWrites.mock.callCount(), 0);
  assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
  assert.equal((await loadCalendarState('calendar-b')).revision, 0);
});

test('la conferma di eliminazione di un turno mantiene il lock sul calendario di origine', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'delete-shift-lock', { secondary: true });
  const beforeB = await loadCalendarState('calendar-b');
  await ui.element('openEdit').dispatch('click');
  await ui.element('loadEdit').dispatch('click');
  const deletion = ui.element('deleteSelectedShift').dispatch('click');
  await ui.waitForDialog('Conferma eliminazione turno');

  await ui.button.dispatch('click', { skipCapture: true });
  ui.select.value = 'calendar-b';
  const change = ui.select.dispatch('change', { skipCapture: true });
  assert.equal(ui.select.value, ui.localId);
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Operazione in corso');
  await ui.actions.children[0].dispatch('click');
  await change;
  await ui.waitForDialog('Turno eliminato');
  await ui.actions.children[0].dispatch('click');
  await deletion;
  const after = await loadCalendarState(ui.localId);
  assert.deepEqual(after.shifts, {});
  assert.equal(after.revision, ui.before.revision + 1);
  assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);
  assert.equal((await listCalendars()).length, 2);
});

function prepareStartup(t, preferredId) {
  const indexedDB = new FakeIndexedDB();
  const element = installBrowser(t, indexedDB);
  const storage = globalThis.localStorage;
  if (preferredId !== undefined) storage.setItem(lastActiveCalendarKey, preferredId);
  const writes = t.mock.method(storage, 'setItem');
  t.after(() => {
    assert.equal(writes.mock.callCount(), 0, 'Il bootstrap non deve scrivere la preferenza');
    assert.equal(storage.values.get(lastActiveCalendarKey), preferredId);
  });
  return { indexedDB, element, select: element('calendarSelect') };
}

async function seedStartupCalendars(date, { defaultShifts, preferredShifts } = {}) {
  const local = {
    id: 'local-default', name: 'Lavoro',
    shifts: defaultShifts ?? { [date]: [{ id: 'local', kind: 'all-day', typeId: 'L' }] },
    shiftTypes: [{ id: 'L', code: 'L', description: 'Turno del calendario locale', color: '#123456' }]
  };
  const preferred = {
    id: 'calendar-b', name: 'Personale',
    shifts: preferredShifts ?? { [date]: [{ id: 'preferred', kind: 'all-day', typeId: 'P' }] },
    shiftTypes: [{ id: 'P', code: 'P', description: 'Turno del calendario preferito', color: '#654321' }]
  };
  for (const calendar of [local, preferred]) {
    assert.equal((await createCalendar(calendar)).ok, true);
  }
  assert.equal((await saveCalendarState(preferred.id, preferred, 0)).ok, true);
  return {
    local: await loadCalendarState(local.id),
    preferred: await loadCalendarState(preferred.id)
  };
}

function trackStartupTransactions(indexedDB) {
  const db = indexedDB.databasesByName.get('turni-gloria');
  const modes = [];
  const transaction = db.transaction.bind(db);
  db.transaction = (stores, mode) => { modes.push(mode); return transaction(stores, mode); };
  return modes;
}

test('il primo avvio inizializza il catalogo prima di leggere la preferenza assente', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t);
  const getItem = localStorage.getItem.bind(localStorage);
  const catalogReady = [];
  t.mock.method(localStorage, 'getItem', key => {
    if (key === lastActiveCalendarKey) catalogReady.push(ui.indexedDB.databasesByName.has('turni-gloria'));
    return getItem(key);
  });

  await import('../src/app.js?startup=first');
  await waitFor(() => !ui.select.disabled);
  assert.deepEqual(catalogReady, [true]);
  assert.equal(ui.select.value, 'local-default');
  assert.equal(ui.select.selectedOptions[0].textContent, 'Calendario locale');
  assert.equal(ui.element('appDialog').open, false);

  const first = await loadCalendarState('local-default');
  assert.deepEqual(await listCalendars(), [first.calendar]);
  assert.deepEqual(first.shifts, {});
  assert.deepEqual(first.shiftTypes, createDefaultShiftTypes());
  assert.equal(first.revision, 0);
});

test('ripristina B, normalizza solo B e salva con la revisione aggiornata di B', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t, 'calendar-b');
  const date = createInitialState().selectedKey;
  const before = await seedStartupCalendars(date, {
    defaultShifts: { [date]: 'L' },
    preferredShifts: { [date]: [{ id: 'preferred', kind: 'timed', typeId: 'P', startTime: '08:00', endTime: '12:00', endDate: date }] }
  });
  const modes = trackStartupTransactions(ui.indexedDB);

  await import('../src/app.js?startup=preferred');
  await waitFor(() => !ui.select.disabled);
  assert.equal(ui.select.value, 'calendar-b');
  assert.equal(ui.select.selectedOptions[0].textContent, 'Personale');
  assert.match(ui.element('dayDetail').innerHTML, /Turno del calendario preferito/);
  assert.equal(ui.element('appDialog').open, false);
  assert.equal(modes.filter(mode => mode === 'readwrite').length, 1);
  assert.deepEqual(await loadCalendarState('local-default'), before.local);
  const normalized = await loadCalendarState('calendar-b');
  assert.equal(normalized.revision, before.preferred.revision + 1);
  assert.deepEqual(normalized.shifts[date], [{ id: 'preferred', kind: 'timed', typeId: 'P', startTime: '08:00', endTime: '12:00' }]);
  assert.deepEqual(normalized.shiftTypes, before.preferred.shiftTypes);

  await ui.element('openConfig').dispatch('click');
  assert.ok(findButton(ui.element('configList'), 'Archivia'));
  ui.element('typeCode').value = 'NEW';
  ui.element('typeDescription').value = 'Salvata sul calendario ripristinato';
  const saving = ui.element('saveType').dispatch('click');
  await waitFor(() => ui.element('appDialog').open && ui.element('appDialogTitle').textContent === 'Tipologia salvata');
  await ui.element('appDialogActions').children[0].dispatch('click');
  await saving;
  const saved = await loadCalendarState('calendar-b');
  assert.equal(saved.revision, normalized.revision + 1);
  assert.deepEqual(saved.shifts, normalized.shifts);
  assert.equal(saved.shiftTypes.some(type => type.code === 'NEW'), true);
  assert.deepEqual(await loadCalendarState('local-default'), before.local);
});

for (const [scenario, preferredId] of [
  ['fuori-catalogo', 'non-esiste'],
  ['preferenza-malformata', ' \t '],
  ['lettura-rifiutata', 'calendar-b'],
  ['snapshot-mancante', 'calendar-b'],
  ['snapshot-non-valido', 'calendar-b']
]) {
  test(`fallback silenzioso e senza scritture con ${scenario}`, { timeout: 5000 }, async t => {
    const ui = prepareStartup(t, preferredId);
    const date = createInitialState().selectedKey;
    const before = await seedStartupCalendars(date, {
      preferredShifts: scenario === 'snapshot-non-valido' ? { [date]: 'P' } : undefined
    });
    const db = ui.indexedDB.databasesByName.get('turni-gloria');
    if (scenario === 'snapshot-mancante') db.stores.get('turni').delete('calendar:calendar-b');
    if (scenario === 'lettura-rifiutata') {
      const getItem = localStorage.getItem.bind(localStorage);
      t.mock.method(localStorage, 'getItem', key => {
        if (key === lastActiveCalendarKey) throw new Error('Lettura della preferenza non consentita');
        return getItem(key);
      });
    }
    const modes = trackStartupTransactions(ui.indexedDB);
    t.mock.method(console, 'warn', () => {});

    await import(`../src/app.js?startup=${scenario}`);
    await waitFor(() => !ui.select.disabled);
    assert.equal(ui.select.value, 'local-default');
    assert.equal(ui.select.selectedOptions[0].textContent, 'Lavoro');
    assert.match(ui.element('dayDetail').innerHTML, /Turno del calendario locale/);
    assert.equal(ui.element('appDialog').open, false);
    assert.equal(modes.includes('readwrite'), false);
    assert.deepEqual(await loadCalendarState('local-default'), before.local);
    if (scenario === 'snapshot-mancante') {
      assert.equal(ui.indexedDB.read('turni-gloria', 'turni', 'calendar:calendar-b'), undefined);
      assert.deepEqual(ui.indexedDB.read('turni-gloria', 'tipologieTurno', 'calendar:calendar-b'), before.preferred.shiftTypes);
      assert.deepEqual(ui.indexedDB.read('turni-gloria', 'calendars', 'calendar-b'), before.preferred.calendar);
    } else {
      assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
    }
  });
}

test('dopo il rifiuto della preferenza la normalizzazione resta attiva sul solo fallback', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t, 'calendar-b');
  const date = createInitialState().selectedKey;
  const before = await seedStartupCalendars(date, { defaultShifts: { [date]: 'L' }, preferredShifts: { [date]: 'P' } });
  const modes = trackStartupTransactions(ui.indexedDB);
  t.mock.method(console, 'warn', () => {});

  await import('../src/app.js?startup=normalize-fallback');
  await waitFor(() => !ui.select.disabled);
  assert.equal(ui.select.value, 'local-default');
  assert.equal(modes.filter(mode => mode === 'readwrite').length, 1);
  const fallback = await loadCalendarState('local-default');
  assert.deepEqual(fallback.shifts, { [date]: [{ id: `legacy:${date}:0`, kind: 'all-day', typeId: 'L' }] });
  assert.equal(fallback.revision, before.local.revision + 1);
  assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
});

for (const failure of ['snapshot del fallback mancante', 'anomalie nel fallback']) {
  test(`blocca l’avvio se la preferenza e il fallback falliscono: ${failure}`, { timeout: 5000 }, async t => {
    const ui = prepareStartup(t, 'calendar-b');
    const date = createInitialState().selectedKey;
    const before = await seedStartupCalendars(date, {
      defaultShifts: { [date]: [null] }, preferredShifts: { [date]: [null] }
    });
    if (failure === 'snapshot del fallback mancante') {
      ui.indexedDB.databasesByName.get('turni-gloria').stores.get('turni').delete('calendar:local-default');
    }
    const modes = trackStartupTransactions(ui.indexedDB);
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});

    await import(`../src/app.js?startup=${encodeURIComponent(failure)}`);
    await waitFor(() => ui.element('appDialog').open);
    assert.equal(ui.element('appDialogTitle').textContent, 'Operazioni bloccate');
    assert.equal(ui.select.disabled, true);
    assert.equal(ui.element('openManual').disabled, true);
    assert.equal(ui.element('openManual').listeners.has('click'), false);
    assert.equal(ui.element('newCalendarButton').disabled, true);
    assert.equal(modes.includes('readwrite'), false);
    assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
    await ui.element('appDialogActions').children[0].dispatch('click');
  });
}

test('non ritenta né normalizza uno snapshot rifiutato quando il preferito è anche il fallback', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t, 'local-default');
  const date = createInitialState().selectedKey;
  const before = await seedStartupCalendars(date, { defaultShifts: { [date]: 'L' } });
  const modes = trackStartupTransactions(ui.indexedDB);
  t.mock.method(console, 'error', () => {});

  await import('../src/app.js?startup=same-fallback');
  await waitFor(() => ui.element('appDialog').open);
  assert.equal(ui.element('appDialogTitle').textContent, 'Operazioni bloccate');
  assert.equal(ui.select.disabled, true);
  assert.deepEqual(modes, ['readonly', 'readonly'], 'Una sola lettura del catalogo e una dello snapshot');
  assert.deepEqual(await loadCalendarState('local-default'), before.local);
  assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
  await ui.element('appDialogActions').children[0].dispatch('click');
});

for (const failure of ['setItem rifiutato', 'eccezione imprevista del servizio']) {
  test(`il cambio resta operativo con ${failure}`, { timeout: 5000 }, async t => {
    const ui = await setupCalendarCreation(t, failure, { secondary: true });
    const beforeB = await loadCalendarState('calendar-b');
    const error = new Error(failure);
    const warnings = t.mock.method(console, 'warn', () => {});
    const storage = globalThis.localStorage;
    const writes = failure === 'setItem rifiutato'
      ? t.mock.method(storage, 'setItem', () => { throw error; })
      : t.mock.method(storage, 'setItem');
    let trimMock;
    if (failure === 'eccezione imprevista del servizio') {
      // Inject an exception before the preference service reaches its own LocalStorage try/catch.
      const detail = ui.element('dayDetail');
      const { get, set } = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      let rendered = false;
      Object.defineProperty(detail, 'innerHTML', {
        get,
        set(value) { set.call(this, value); rendered = true; }
      });
      const originalTrim = String.prototype.trim;
      trimMock = t.mock.method(String.prototype, 'trim', function () {
        if (rendered && this === 'calendar-b') throw error;
        return originalTrim.call(this);
      });
    }

    try {
      ui.select.value = 'calendar-b';
      await ui.select.dispatch('change');
    } finally {
      trimMock?.mock.restore();
    }

    assert.equal(warnings.mock.callCount(), 1);
    assert.equal(warnings.mock.calls[0].arguments[1], error);
    assert.equal(writes.mock.callCount(), trimMock ? 0 : 1);
    assert.equal(storage.getItem(lastActiveCalendarKey), ui.localId);
    assert.equal(ui.select.value, 'calendar-b');
    assert.equal(ui.select.disabled, false);
    assert.equal(ui.modal.open, false);
    assert.ok(!document.querySelector('.app').inert);
    assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
    assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
    assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);

    await ui.element('openConfig').dispatch('click');
    ui.element('typeCode').value = 'NEW';
    ui.element('typeDescription').value = 'Salvata dopo il cambio';
    const saving = ui.element('saveType').dispatch('click');
    await ui.waitForDialog('Tipologia salvata');
    await ui.actions.children[0].dispatch('click');
    await saving;
    const saved = await loadCalendarState('calendar-b');
    assert.equal(saved.revision, beforeB.revision + 1);
    assert.deepEqual(saved.shifts, beforeB.shifts);
    assert.equal(saved.shiftTypes.some(type => type.code === 'NEW'), true);
    assert.equal(storage.getItem(lastActiveCalendarKey), ui.localId);
    assert.equal(writes.mock.callCount(), trimMock ? 0 : 1);
  });
}

test('il riallineamento riuscito non sovrascrive una preferenza scritta da un’altra scheda', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'preference-realignment', { secondary: true });
  assert.equal((await saveCalendarState(ui.localId, ui.before, ui.before.revision)).ok, true);
  const remote = await loadCalendarState(ui.localId);
  const storage = globalThis.localStorage;
  storage.setItem(lastActiveCalendarKey, 'calendar-b');
  const writes = t.mock.method(storage, 'setItem');

  await ui.makeDraft();
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Il calendario è stato aggiornato');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Versione più recente caricata');
  await ui.actions.children[0].dispatch('click');
  await saving;

  assert.equal(ui.select.value, ui.localId);
  assert.equal(storage.getItem(lastActiveCalendarKey), 'calendar-b');
  assert.equal(writes.mock.callCount(), 0);
  assert.deepEqual(await loadCalendarState(ui.localId), remote);
  ui.assertDraft();
});

test('una nuova istanza ripristina la preferenza salvata dal cambio', { timeout: 5000 }, async t => {
  const indexedDB = new FakeIndexedDB();
  const storage = new FakeLocalStorage();
  let before;

  await t.test('prima istanza', async t => {
    const element = installBrowser(t, indexedDB, undefined, storage);
    before = await seedStartupCalendars(createInitialState().selectedKey);
    await import('../src/app.js?preference=first-launch');
    const select = element('calendarSelect');
    await waitFor(() => !select.disabled);
    assert.equal(select.value, 'local-default');
    assert.equal(storage.getItem(lastActiveCalendarKey), null);
    select.value = 'calendar-b';
    await select.dispatch('change');
    assert.equal(storage.getItem(lastActiveCalendarKey), 'calendar-b');
  });

  await t.test('avvio successivo', async t => {
    const element = installBrowser(t, indexedDB, undefined, storage);
    const writes = t.mock.method(storage, 'setItem');
    await import('../src/app.js?preference=second-launch');
    const select = element('calendarSelect');
    await waitFor(() => !select.disabled);
    assert.equal(select.value, 'calendar-b');
    assert.equal(select.selectedOptions[0].textContent, 'Personale');
    assert.match(element('dayDetail').innerHTML, /Turno del calendario preferito/);
    assert.equal(storage.getItem(lastActiveCalendarKey), 'calendar-b');
    assert.equal(writes.mock.callCount(), 0);
    assert.deepEqual(await loadCalendarState('local-default'), before.local);
    assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
  });
});
