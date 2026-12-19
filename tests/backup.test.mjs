import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB } from './fake-indexeddb.mjs';
import { createCalendar, loadCalendarState } from '../src/services/storage.js';
import { exportBackup } from '../src/services/backup.js';

const database = 'turni-gloria';
const when = new Date('2026-12-15T10:00:00.000Z');

function setup(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const fake = new FakeIndexedDB();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: fake });
  t.after(() => previous ? Object.defineProperty(globalThis, 'indexedDB', previous) : delete globalThis.indexedDB);
  return fake;
}

test('backup vuoto è JSON valido e non contiene preferenze', async t => {
  setup(t);
  assert.deepEqual(JSON.parse(await exportBackup({ exportedAt: when })), {
    format: 'turni-backup', version: 1, exportedAt: when.toISOString(), calendars: []
  });
});

test('backup ordinato conserva calendari, turni storici, origini e dati senza cambiare revisioni', async t => {
  setup(t);
  const shifts = {
    '2026-12-15': [{ id: 'day', typeId: 'old', kind: 'all-day' }, { id: 'timed', typeId: 'old', kind: 'timed', startTime: '10:00', endTime: '11:00' }],
    '2026-12-31': [{ id: 'night', typeId: 'old', kind: 'timed', startTime: '22:00', endTime: '06:00', endDate: '2027-01-01' }]
  };
  const types = [{ id: 'old', code: 'N', description: 'Notte', color: '#123456', archived: true, version: 2 }];
  assert.equal((await createCalendar({ id: 'z', name: 'Storico', shifts, shiftTypes: types })).ok, true);
  assert.equal((await createCalendar({ id: 'a', name: 'Vuoto' })).ok, true);
  const before = await loadCalendarState('z');
  const result = JSON.parse(await exportBackup({ exportedAt: when }));
  assert.deepEqual(result.calendars.map(c => c.id), ['a', 'z']);
  assert.deepEqual(result.calendars[1].shifts, shifts);
  assert.deepEqual(result.calendars[1].shiftTypes, types);
  assert.equal(result.calendars[1].originId, before.calendar.originId);
  assert.equal(result.calendars[1].createdAt, before.calendar.createdAt);
  assert.equal(Object.hasOwn(result.calendars[1], 'revision'), false);
  assert.deepEqual(await loadCalendarState('z'), before);
  assert.equal(await exportBackup({ exportedAt: when }), JSON.stringify(result, null, 2));
});

test('inizializza origine mancante senza cambiare revisione e rifiuta origine invalida', async t => {
  const fake = setup(t);
  fake.seed(database, {
    calendars: { old: { id: 'old', name: 'Vecchio', revision: 7 } },
    turni: { 'calendar:old': {} }, tipologieTurno: { 'calendar:old': [] }
  }, 2);
  const first = JSON.parse(await exportBackup({ exportedAt: when }));
  assert.match(first.calendars[0].originId, /^[0-9a-f-]{36}$/i);
  assert.equal(fake.read(database, 'calendars', 'old').revision, 7);
  assert.equal(JSON.parse(await exportBackup({ exportedAt: when })).calendars[0].originId, first.calendars[0].originId);
  const records = fake.databasesByName.get(database).stores.get('calendars');
  records.set('old', { ...records.get('old'), originId: 'invalido' });
  await assert.rejects(exportBackup(), /origine.*non valido/i);
  assert.equal(records.get('old').originId, 'invalido');
});

test('snapshot mancanti, valori non esportabili ed errori di scrittura impediscono backup parziali', async t => {
  const fake = setup(t);
  fake.seed(database, {
    calendars: { old: { id: 'old', name: 'Vecchio', revision: 7 } },
    turni: { 'calendar:old': {} }, tipologieTurno: { 'calendar:old': [] }
  }, 2);
  fake.failNextPut({ storeName: 'calendars', key: 'old' });
  await assert.rejects(exportBackup());
  assert.equal(Object.hasOwn(fake.read(database, 'calendars', 'old'), 'originId'), false);
  await exportBackup();
  const stores = fake.databasesByName.get(database).stores;
  stores.get('turni').delete('calendar:old');
  await assert.rejects(exportBackup(), /mappa turni/i);
  stores.get('turni').set('calendar:old', { '2026-12-01': [undefined] });
  await assert.rejects(exportBackup(), /non esportabili/i);
});

test('la lettura finale usa una singola transazione sui tre store e attende il completamento', async t => {
  const fake = setup(t);
  assert.equal((await createCalendar({ id: 'one', name: 'Uno' })).ok, true);
  const db = fake.databasesByName.get(database);
  const original = db.transaction.bind(db);
  const seen = [];
  db.transaction = (stores, mode) => {
    seen.push({ stores: [...stores], mode });
    return original(stores, mode);
  };
  const output = JSON.parse(await exportBackup({ exportedAt: when }));
  assert.equal(output.calendars.length, 1);
  assert.deepEqual(seen.filter(x => x.stores.length === 3), [{
    stores: ['calendars', 'turni', 'tipologieTurno'], mode: 'readonly'
  }]);
});

test('un abort della transazione finale non produce un backup', async t => {
  const fake = setup(t);
  assert.equal((await createCalendar({ id: 'one', name: 'Uno' })).ok, true);
  const db = fake.databasesByName.get(database);
  const original = db.transaction.bind(db);
  db.transaction = (stores, mode) => {
    const tx = original(stores, mode);
    if (stores.length === 3) queueMicrotask(() => tx.abort());
    return tx;
  };
  await assert.rejects(exportBackup(), /annullata/i);
});

test('un errore di lettura dello snapshot impedisce il backup', async t => {
  const fake = setup(t);
  assert.equal((await createCalendar({ id: 'one', name: 'Uno' })).ok, true);
  const db = fake.databasesByName.get(database);
  const original = db.transaction.bind(db);
  db.transaction = (stores, mode) => {
    const tx = original(stores, mode);
    if (stores.length === 3) {
      const objectStore = tx.objectStore.bind(tx);
      tx.objectStore = name => name === 'turni'
        ? { get() { throw new Error('Lettura turni fallita'); } }
        : objectStore(name);
    }
    return tx;
  };
  await assert.rejects(exportBackup(), /Lettura turni fallita/);
});
