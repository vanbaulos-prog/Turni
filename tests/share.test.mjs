import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB } from './fake-indexeddb.mjs';
import { createCalendar, deleteCalendar, loadCalendarState, saveCalendarState } from '../src/services/storage.js';
import { initializeShare } from '../src/components/share.js';
import { generateIcs } from '../src/services/ics.js';

class Element {
  constructor() {
    this.listeners = new Map();
    this.children = [];
    this.value = '';
    this.hidden = false;
    this.disabled = false;
    this.open = false;
    this.isConnected = true;
    this.textContent = '';
  }
  addEventListener(name, callback) { this.listeners.set(name, callback); }
  async dispatch(name) { return this.listeners.get(name)?.({ target: this, preventDefault() {} }); }
  appendChild(child) { this.children.push(child); }
  replaceChildren() { this.children = []; }
  showModal() { this.open = true; }
  close() { this.open = false; this.listeners.get('close')?.(); }
  getClientRects() { return [{}]; }
  focus() {}
  click() { this.clicked = true; }
}

async function setup(t, navigatorValue = {}) {
  const descriptors = new Map();
  for (const name of ['indexedDB', 'document', 'navigator', 'URL']) descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  const set = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const links = [];
  set('document', { getElementById: element, createElement: tag => {
    const node = new Element();
    if (tag === 'a') links.push(node);
    return node;
  } });
  set('indexedDB', new FakeIndexedDB());
  set('navigator', navigatorValue);
  const revoked = [];
  const blobs = [];
  set('URL', { createObjectURL: blob => { blobs.push(blob); return 'blob:test'; }, revokeObjectURL: value => revoked.push(value) });
  const first = await createCalendar({ id: 'a', name: 'Lavoro', shifts: {
    '2026-12-01': [{ id: 'shift', typeId: 'missing', kind: 'all-day' }]
  } });
  const second = await createCalendar({ id: 'b', name: 'Altro' });
  assert.ok(first.ok && second.ok);
  const state = { activeCalendarId: 'a' };
  const controller = { hasPendingChanges: () => true };
  initializeShare(state, [controller], { busy: false });
  await element('openShare').dispatch('click');
  return { element, state, links, revoked, blobs };
}

test('ICS: Esc e Chiudi chiudono subito, e un close precedente non invalida la nuova apertura', async t => {
  const { element } = await setup(t);
  const modal = element('shareDialog');
  await modal.dispatch('cancel');
  assert.equal(modal.open, false);
  await element('openShare').dispatch('click');
  assert.equal(modal.open, true);
  await modal.dispatch('close');
  assert.equal(modal.open, true);
  await element('sharePrepare').dispatch('click');
  assert.equal(element('shareDownload').hidden, false);
  await element('shareClose').dispatch('click');
  assert.equal(modal.open, false);
  assert.equal(element('shareDownload').hidden, true);
});

test('preparazione del file, avviso e download conservano calendario e bozza', async t => {
  const ui = await setup(t);
  const e = ui.element;
  const before = await loadCalendarState('a');
  assert.equal(e('shareDialog').open, true);
  assert.equal(e('shareCalendar').value, 'a');
  assert.equal(e('shareDraftNotice').hidden, false);
  e('sharePeriod').value = 'custom';
  await e('sharePeriod').dispatch('change');
  assert.equal(e('shareDates').hidden, false);
  e('shareStart').value = '2026-12-01';
  e('shareEnd').value = '2026-12-31';
  await e('sharePrepare').dispatch('click');
  assert.match(e('shareStatus').textContent, /descrizione generica/);
  assert.equal(e('shareDownload').hidden, false);
  assert.equal(ui.links.length, 0);
  assert.equal(ui.blobs.length, 0);
  await e('shareDownload').dispatch('click');
  assert.equal(ui.links[0].download, 'turni.ics');
  assert.equal(ui.links[0].clicked, true);
  assert.equal(ui.blobs[0].type, 'text/calendar');
  const content = await ui.blobs[0].text();
  const stamp = content.match(/DTSTAMP:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/);
  assert.ok(stamp);
  const generatedAt = new Date(Date.UTC(...[Number(stamp[1]), Number(stamp[2]) - 1, ...stamp.slice(3).map(Number)]));
  assert.equal(content, (await generateIcs(before, '2026-12-01', '2026-12-31', { generatedAt })).content);
  assert.match(e('shareStatus').textContent, /Calendario scaricato/);
  assert.deepEqual(ui.revoked, ['blob:test']);
  assert.deepEqual(await loadCalendarState('a'), before);
  assert.equal(ui.state.activeCalendarId, 'a');
  await e('shareClose').dispatch('click');
  assert.equal(e('shareDialog').open, false);
});

test('selezione e intervallo invalidano il file e rifiutano periodi errati', async t => {
  const ui = await setup(t);
  const e = ui.element;
  e('shareCalendar').value = 'b';
  await e('shareCalendar').dispatch('change');
  await e('sharePrepare').dispatch('click');
  assert.equal(e('shareDownload').hidden, false);
  e('sharePeriod').value = 'next';
  await e('sharePeriod').dispatch('change');
  assert.equal(e('shareDownload').hidden, true);
  await e('sharePrepare').dispatch('click');
  assert.equal(e('shareDownload').hidden, false);
  e('sharePeriod').value = 'custom';
  await e('sharePeriod').dispatch('change');
  e('shareStart').value = '2026-12-31';
  e('shareEnd').value = '2026-12-01';
  await e('sharePrepare').dispatch('click');
  assert.match(e('shareStatus').textContent, /Intervallo.*non valido/i);
  assert.equal(e('shareDownload').hidden, true);
  assert.equal(ui.state.activeCalendarId, 'a');
});

test('calendario eliminato e turni invalidi impediscono la preparazione', async t => {
  const ui = await setup(t);
  const e = ui.element;
  assert.equal((await deleteCalendar('b', 0)).ok, true);
  e('shareCalendar').value = 'b';
  await e('shareCalendar').dispatch('change');
  await e('sharePrepare').dispatch('click');
  assert.match(e('shareStatus').textContent, /non è più disponibile/);
  assert.equal(e('shareDownload').hidden, true);

  const current = await loadCalendarState('a');
  assert.equal((await saveCalendarState('a', {
    shifts: { '2026-12-01': [null] }, shiftTypes: current.shiftTypes
  }, current.revision)).ok, true);
  e('shareCalendar').value = 'a';
  e('sharePeriod').value = 'custom';
  e('shareStart').value = '2026-12-01';
  e('shareEnd').value = '2026-12-31';
  await e('sharePrepare').dispatch('click');
  assert.match(e('shareStatus').textContent, /Turno non valido/);
  assert.equal(e('shareDownload').hidden, true);
});

test('chiudere durante la lettura impedisce che il file obsoleto venga mostrato', async t => {
  const ui = await setup(t);
  const e = ui.element;
  const gate = globalThis.indexedDB.holdNextComplete();
  const preparing = e('sharePrepare').dispatch('click');
  await gate.held;
  await e('shareClose').dispatch('click');
  gate.release();
  await preparing;
  assert.equal(e('shareDialog').open, false);
  assert.equal(e('shareDownload').hidden, true);
  assert.equal(ui.state.activeCalendarId, 'a');
});

test('una modifica concorrente durante la preparazione impedisce di usare lo snapshot precedente', async t => {
  const ui = await setup(t);
  const e = ui.element;
  const initial = await loadCalendarState('a');
  const gate = globalThis.indexedDB.holdNextComplete();
  const preparing = e('sharePrepare').dispatch('click');
  await gate.held;
  const saved = await saveCalendarState('a', { shifts: {}, shiftTypes: initial.shiftTypes }, initial.revision);
  assert.equal(saved.ok, true);
  gate.release();
  await preparing;
  assert.match(e('shareStatus').textContent, /cambiato durante la preparazione/);
  assert.equal(e('shareDownload').hidden, true);
});

test('prepara un calendario inattivo privo di origine senza modificare revisione, dati o bozza', async t => {
  const ui = await setup(t);
  const e = ui.element;
  const before = await loadCalendarState('b');
  const records = indexedDB.databasesByName.get('turni-gloria').stores.get('calendars');
  const legacy = { ...records.get('b') };
  delete legacy.originId;
  records.set('b', legacy);
  await e('shareClose').dispatch('click');
  await e('openShare').dispatch('click');
  e('shareCalendar').value = 'b';
  await e('shareCalendar').dispatch('change');
  await e('sharePrepare').dispatch('click');
  assert.equal(e('shareDownload').hidden, false);
  const after = await loadCalendarState('b');
  assert.match(after.calendar.originId, /^[0-9a-f-]{36}$/i);
  assert.equal(after.revision, before.revision);
  assert.equal(after.calendar.updatedAt, before.calendar.updatedAt);
  assert.deepEqual(after.shifts, before.shifts);
  assert.deepEqual(after.shiftTypes, before.shiftTypes);
  assert.equal(ui.state.activeCalendarId, 'a');
  assert.equal(e('shareDraftNotice').hidden, false);
  await e('sharePrepare').dispatch('click');
  assert.equal((await loadCalendarState('b')).calendar.originId, after.calendar.originId);
});

test('origine invalida o errore di scrittura impediscono la preparazione senza modifiche parziali', async t => {
  const ui = await setup(t);
  const e = ui.element;
  const records = indexedDB.databasesByName.get('turni-gloria').stores.get('calendars');
  const invalid = { ...records.get('b'), originId: 'invalido' };
  records.set('b', invalid);
  e('shareCalendar').value = 'b';
  await e('sharePrepare').dispatch('click');
  assert.match(e('shareStatus').textContent, /Impossibile preparare/);
  assert.equal(e('shareDownload').hidden, true);
  assert.deepEqual(records.get('b'), invalid);
  const legacy = { ...invalid };
  delete legacy.originId;
  records.set('b', legacy);
  indexedDB.failNextPut({ storeName: 'calendars', key: 'b' });
  await e('sharePrepare').dispatch('click');
  assert.match(e('shareStatus').textContent, /Impossibile preparare/);
  assert.equal(e('shareDownload').hidden, true);
  assert.deepEqual(records.get('b'), legacy);
  assert.equal(ui.state.activeCalendarId, 'a');
  assert.equal(e('shareDraftNotice').hidden, false);
});
