import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB } from './fake-indexeddb.mjs';
import { createCalendar, listCalendars, loadCalendarState } from '../src/services/storage.js';
import { importBackup } from '../src/services/backup-import.js';

const origin = '01234567-89ab-4cde-8f01-23456789abcd';
const origin2 = '11234567-89ab-4cde-8f01-23456789abcd';
const data = calendars => JSON.stringify({ format: 'turni-backup', version: 1, exportedAt: '2026-12-15T10:00:00.000Z', calendars });
const item = (id, name, originId) => ({ id, name, originId, shiftTypes: [{ id: 'old', code: 'N', archived: true }], shifts: {
  '2026-12-31': [{ id: 'shift', typeId: 'old', kind: 'timed', startTime: '22:00', endTime: '06:00', endDate: '2027-01-01' },
    { id: 'orphan', typeId: 'missing', kind: 'all-day' }]
} });
function setup(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const fake = new FakeIndexedDB();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: fake });
  t.after(() => previous ? Object.defineProperty(globalThis, 'indexedDB', previous) : delete globalThis.indexedDB);
  return fake;
}

test('importa atomicamente calendari e turni storici nel database vuoto', async t => {
  setup(t);
  const result = await importBackup(data([item('a', 'Lavoro', origin), item('b', 'Lavoro', origin2)]));
  assert.equal(result.ok, true);
  assert.equal(result.calendarCount, 2);
  assert.equal(result.shiftCount, 4);
  assert.equal(result.typeCount, 2);
  assert.deepEqual(result.calendars.map(c => c.name), ['Lavoro', 'Lavoro (importato)']);
  assert.ok(result.calendars.every(c => c.id.startsWith('import-')));
  assert.deepEqual(result.calendars.map(c => c.originId), [origin, origin2]);
  const loaded = await loadCalendarState(result.calendars[0].id);
  assert.deepEqual(loaded.shifts, item('a', 'Lavoro', origin).shifts);
  assert.deepEqual(loaded.shiftTypes, item('a', 'Lavoro', origin).shiftTypes);
  assert.equal(loaded.revision, 0);
});

test('conflitti sono risolti sul catalogo corrente senza alterare dati esistenti', async t => {
  setup(t);
  const existing = await createCalendar({ id: 'a', name: 'Lavoro' });
  const before = await loadCalendarState('a');
  const result = await importBackup(data([item('a', 'Lavoro', existing.calendar.originId)]));
  const created = result.calendars[0];
  assert.notEqual(created.id, 'a');
  assert.notEqual(created.originId, existing.calendar.originId);
  assert.equal(created.originChanged, true);
  assert.equal(created.name, 'Lavoro (importato)');
  assert.equal(created.nameChanged, true);
  assert.deepEqual(await loadCalendarState('a'), before);
  assert.equal((await loadCalendarState(created.id)).revision, 0);
});

test('un errore intermedio annulla tutte le scritture e non lascia calendari parziali', async t => {
  const fake = setup(t);
  await createCalendar({ id: 'existing', name: 'Esistente' });
  const db = fake.databasesByName.get('turni-gloria');
  const before = structuredClone(db.stores);
  const original = db.transaction.bind(db);
  db.transaction = (stores, mode) => {
    const tx = original(stores, mode);
    if (mode === 'readwrite' && stores.length === 3) {
      const objectStore = tx.objectStore.bind(tx);
      let calls = 0;
      tx.objectStore = name => {
        const store = objectStore(name);
        if (name === 'turni') {
          const put = store.put.bind(store);
          store.put = (value, key) => { if (++calls === 2) fake.failNextPut({ storeName: 'turni', key }); return put(value, key); };
        }
        return store;
      };
    }
    return tx;
  };
  await assert.rejects(importBackup(data([item('a', 'Uno', origin), item('b', 'Due', origin2)])), /Nessun calendario/);
  assert.deepEqual(db.stores, before);
});

test('backup invalido e abort della transazione non producono modifiche', async t => {
  const fake = setup(t);
  await assert.rejects(importBackup('{'));
  assert.equal(fake.databasesByName.size, 0);
  await createCalendar({ id: 'existing', name: 'Esistente' });
  const db = fake.databasesByName.get('turni-gloria');
  const before = structuredClone(db.stores);
  const original = db.transaction.bind(db);
  db.transaction = (stores, mode) => {
    const tx = original(stores, mode);
    if (mode === 'readwrite' && stores.length === 3) queueMicrotask(() => tx.abort());
    return tx;
  };
  await assert.rejects(importBackup(data([item('a', 'Uno', origin)])));
  assert.deepEqual(db.stores, before);
  assert.equal((await listCalendars()).length, 1);
});
