import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { persistence } from '../src/services/persistence.js';
import { createInitialState, loadState, saveState } from '../src/services/storage.js';
import {
  createActiveCalendarSaver,
  loadActiveCalendarIntoState,
  normalizeActiveCalendarShifts,
  reloadActiveCalendarState
} from '../src/services/active-calendar.js';
import { exportBackup } from '../src/services/backup.js';
import { previewBackupImport, validateBackup } from '../src/services/backup-preview.js';
import { importBackup } from '../src/services/backup-import.js';
import { generateIcs } from '../src/services/ics.js';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';

const databaseName = 'turni-gloria';
const originId = '01234567-89ab-4cde-8f01-23456789abcd';
const exportedAt = new Date('2026-12-15T10:00:00.000Z');
const shiftTypes = [{ id: 'N', code: 'N', description: 'Notte', color: '#123456', archived: true }];
const shifts = {
  '2026-12-31': [{ id: 'night', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00', endDate: '2027-01-01' }]
};

function fixture(t) {
  const indexedDB = new FakeIndexedDB();
  const localStorage = new FakeLocalStorage();
  for (const [name, value] of Object.entries({ indexedDB, localStorage })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  return indexedDB;
}

function seedExisting(indexedDB, values = shifts) {
  return indexedDB.seed(databaseName, {
    calendars: {
      'calendar-existing': {
        id: 'calendar-existing', name: 'Esistente', originId, revision: 7,
        createdAt: exportedAt.toISOString(), updatedAt: exportedAt.toISOString()
      }
    },
    turni: { 'calendar:calendar-existing': values, current: { '2026-01-01': 'N' } },
    tipologieTurno: { 'calendar:calendar-existing': shiftTypes, current: shiftTypes },
    unrelated: { keep: 'intatto' }
  }, 2);
}

function backup(calendars) {
  return JSON.stringify({ format: 'turni-backup', version: 1, exportedAt: exportedAt.toISOString(), calendars });
}

function calendar(id, name, origin = originId) {
  return { id, name, originId: origin, shifts, shiftTypes };
}

test('contratto locale: avvio sul database esistente conserva ID, revisione e ogni store', async t => {
  const indexedDB = fixture(t);
  const database = seedExisting(indexedDB);
  const before = structuredClone(database.stores);
  const state = createInitialState();
  const result = await loadActiveCalendarIntoState(state);
  assert.equal(result.ok, true);
  assert.equal(result.created, false);
  assert.equal(state.activeCalendarId, 'calendar-existing');
  assert.equal(state.calendarRevision, 7);
  assert.deepEqual(state.shifts, shifts);
  assert.deepEqual(state.shiftTypes, shiftTypes);
  assert.equal(database.version, 2);
  assert.deepEqual(database.stores, before);
});

test('contratto locale: bootstrap vuoto crea una sola volta il calendario iniziale', async t => {
  fixture(t);
  const first = await persistence.initializeCalendar();
  const second = await persistence.initializeCalendar();
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.calendar.id, first.calendar.id);
  assert.equal(second.calendar.originId, first.calendar.originId);
  assert.equal(second.revision, 0);
  assert.deepEqual(second.shifts, {});
  assert.equal((await persistence.listCalendars()).length, 1);
});

test('contratto locale: anteprima non crea né aggiorna un database e non scrive i dati', async t => {
  const indexedDB = fixture(t);
  assert.deepEqual(await persistence.readExistingCalendarCatalog(), []);
  assert.equal(indexedDB.databasesByName.size, 0);
  const database = indexedDB.seed(databaseName, { calendars: {} }, 1);
  const before = structuredClone(database.stores);
  assert.deepEqual(await persistence.readExistingCalendarCatalog(), []);
  assert.equal((await previewBackupImport(backup([calendar('source', 'Nuovo')]))).calendarCount, 1);
  assert.equal(database.version, 1);
  assert.deepEqual(database.stores, before);
});

test('contratto locale: il salvatore avanza la revisione solo dopo il commit', async t => {
  const indexedDB = fixture(t);
  seedExisting(indexedDB);
  const state = createInitialState();
  await loadActiveCalendarIntoState(state);
  state.shiftTypes = [...state.shiftTypes, { id: 'M', code: 'M', description: 'Mattina', color: '#654321' }];
  const gate = indexedDB.holdNextComplete();
  let settled = false;
  const saving = createActiveCalendarSaver(state)(state).then(result => { settled = true; return result; });
  await gate.held;
  try {
    assert.equal(settled, false);
    assert.equal(state.calendarRevision, 7);
    assert.equal(indexedDB.read(databaseName, 'calendars', state.activeCalendarId).revision, 7);
  } finally {
    gate.release();
  }
  const result = await saving;
  assert.equal(result.status, 'saved');
  assert.equal(result.backend, 'indexedDB');
  assert.equal(state.calendarRevision, 8);
  assert.deepEqual((await persistence.loadCalendarState(state.activeCalendarId)).shiftTypes, state.shiftTypes);
});

test('contratto locale: revisioni obsolete conservano proposta e richiedono riallineamento', async t => {
  const indexedDB = fixture(t);
  seedExisting(indexedDB);
  const first = createInitialState();
  const second = createInitialState();
  await loadActiveCalendarIntoState(first);
  await loadActiveCalendarIntoState(second);
  const selectedKey = second.selectedKey;
  second.proposal = { date: '2026-12-30', typeId: 'N' };
  first.shifts['2026-12-29'] = [{ id: 'added', kind: 'all-day', typeId: 'N' }];
  assert.equal((await createActiveCalendarSaver(first)(first)).ok, true);
  const saveSecond = createActiveCalendarSaver(second);
  assert.equal((await saveSecond(second)).status, 'conflict');
  assert.equal(second.calendarRevision, 7);
  assert.equal((await saveSecond(second)).status, 'pending-realignment');
  await reloadActiveCalendarState(second);
  assert.equal(second.calendarRevision, 8);
  assert.equal(second.calendarConflict, null);
  assert.equal(second.selectedKey, selectedKey);
  assert.deepEqual(second.proposal, { date: '2026-12-30', typeId: 'N' });
  assert.deepEqual(second.shifts, first.shifts);
});

test('contratto locale: errore intermedio annulla metadati, turni e tipologie', async t => {
  const indexedDB = fixture(t);
  const database = seedExisting(indexedDB);
  const before = structuredClone(database.stores);
  indexedDB.failNextPut({ storeName: 'tipologieTurno', key: 'calendar:calendar-existing' });
  const result = await persistence.saveCalendarState('calendar-existing', { shifts: {}, shiftTypes: [] }, 7);
  assert.equal(result.ok, false);
  assert.equal(result.conflict, false);
  assert.deepEqual(database.stores, before);
});

test('contratto locale: normalizzazione iniziale salva una sola volta tramite il salvatore', async t => {
  const indexedDB = fixture(t);
  seedExisting(indexedDB, { '2026-12-31': 'N' });
  const state = createInitialState();
  await loadActiveCalendarIntoState(state);
  const save = createActiveCalendarSaver(state);
  assert.equal((await normalizeActiveCalendarShifts(state, save)).changed, true);
  assert.equal(state.calendarRevision, 8);
  assert.equal(state.shifts['2026-12-31'][0].kind, 'all-day');
  assert.equal((await normalizeActiveCalendarShifts(state, save)).changed, false);
  assert.equal(state.calendarRevision, 8);
  assert.deepEqual((await persistence.loadCalendarState(state.activeCalendarId)).shifts, state.shifts);
});

test('contratto locale: normalizzazione fallita ripristina lo stato e conserva gli store', async t => {
  const indexedDB = fixture(t);
  const database = seedExisting(indexedDB, { '2026-12-31': 'N' });
  const state = createInitialState();
  await loadActiveCalendarIntoState(state);
  const original = state.shifts;
  const before = structuredClone(database.stores);
  indexedDB.abortAfterPut({ storeName: 'turni', key: 'calendar:calendar-existing' });
  const result = await normalizeActiveCalendarShifts(state, createActiveCalendarSaver(state));
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'save');
  assert.equal(state.shifts, original);
  assert.equal(state.calendarRevision, 7);
  assert.deepEqual(database.stores, before);
});

test('contratto locale: catalogo, nomi, revisioni e sostituzione alla cancellazione', async t => {
  const indexedDB = fixture(t);
  seedExisting(indexedDB);
  const created = await persistence.createCalendar({ id: 'other', name: 'Caffè', shifts: {}, shiftTypes: [] });
  assert.equal(created.ok, true);
  const duplicate = await persistence.createCalendar({ id: 'duplicate', name: 'CAFFE\u0300' });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.conflict, true);
  const renamed = await persistence.renameCalendar('other', 'Rinominato', 0);
  assert.equal(renamed.changed, true);
  assert.equal(renamed.calendar.revision, 1);
  assert.equal(renamed.calendar.originId, created.calendar.originId);
  assert.equal((await persistence.renameCalendar('other', 'Rinominato', 1)).changed, false);
  assert.equal((await persistence.renameCalendar('other', 'Obsoleto', 0)).conflict, true);
  const conflict = await persistence.deleteCalendar('other', 1, { replacement: { id: 'calendar-existing', expectedRevision: 6 } });
  assert.equal(conflict.error.code, 'calendar-replacement-conflict');
  assert.ok(await persistence.loadCalendarState('other'));
  assert.equal((await persistence.deleteCalendar('other', 1, { replacement: { id: 'calendar-existing', expectedRevision: 7 } })).ok, true);
  assert.equal(await persistence.loadCalendarState('other'), null);
  assert.equal((await persistence.deleteCalendar('calendar-existing', 7)).error.code, 'last-calendar');
  assert.deepEqual((await persistence.listCalendars()).map(item => item.id), ['calendar-existing']);
});

test('contratto locale: cancellazione fallita e calendario mancante conservano i risultati esistenti', async t => {
  const indexedDB = fixture(t);
  const database = seedExisting(indexedDB);
  await persistence.createCalendar({ id: 'other', name: 'Altro' });
  const before = structuredClone(database.stores);
  indexedDB.failNextDelete({ storeName: 'tipologieTurno', key: 'calendar:other' });
  assert.equal((await persistence.deleteCalendar('other', 0)).ok, false);
  assert.deepEqual(database.stores, before);
  const result = await persistence.saveCalendarState('missing', { shifts: {}, shiftTypes: [] }, 0);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'calendar-not-found');
  assert.equal(await persistence.loadCalendarState('missing'), null);
});

test('contratto locale: backup additivo ricalcola nomi e origini senza cambiare il calendario attivo', async t => {
  const indexedDB = fixture(t);
  seedExisting(indexedDB);
  const state = createInitialState();
  await loadActiveCalendarIntoState(state);
  const before = structuredClone(state);
  const json = await exportBackup({ exportedAt });
  const preview = await previewBackupImport(json);
  assert.equal(preview.calendars[0].proposedName, 'Esistente (importato)');
  await persistence.createCalendar({ id: 'between', name: 'Esistente (importato)' });
  const imported = await importBackup(json);
  assert.equal(imported.ok, true);
  assert.equal(imported.calendars[0].name, 'Esistente (importato 2)');
  assert.equal(imported.calendars[0].originChanged, true);
  assert.notEqual(imported.calendars[0].originId, originId);
  const copy = await persistence.loadCalendarState(imported.calendars[0].id);
  assert.equal(copy.revision, 0);
  assert.deepEqual(copy.shifts, shifts);
  assert.deepEqual(copy.shiftTypes, shiftTypes);
  assert.deepEqual(state, before);
  assert.deepEqual((await persistence.loadCalendarState(state.activeCalendarId)).shifts, shifts);
});

test('contratto locale: importazione batch fallita annulla tutte le copie', async t => {
  const indexedDB = fixture(t);
  const database = seedExisting(indexedDB);
  const before = structuredClone(database.stores);
  const input = backup([
    calendar('one', 'Uno'),
    calendar('two', 'Due', '11234567-89ab-4cde-8f01-23456789abcd')
  ]);
  const { validated } = validateBackup(input);
  const transact = database.transaction.bind(database);
  t.mock.method(database, 'transaction', (stores, mode) => {
    const transaction = transact(stores, mode);
    const getStore = transaction.objectStore.bind(transaction);
    let writes = 0;
    transaction.objectStore = name => {
      const store = getStore(name);
      if (name === 'tipologieTurno') {
        const put = store.put.bind(store);
        store.put = (value, key) => {
          if (++writes === 2) indexedDB.failNextPut({ storeName: name, key });
          return put(value, key);
        };
      }
      return store;
    };
    return transaction;
  });
  await assert.rejects(persistence.importCalendarSnapshots(validated));
  assert.deepEqual(database.stores, before);
});

test('contratto locale: export coerente e trasporto JSON conservano gli UID ICS', async t => {
  const indexedDB = fixture(t);
  seedExisting(indexedDB);
  const snapshot = await persistence.loadCalendarState('calendar-existing');
  const generate = data => generateIcs(data, '2026-12-01', '2026-12-31', { generatedAt: exportedAt });
  const before = await generate(snapshot);
  await persistence.renameCalendar('calendar-existing', 'Nuovo nome', 7);
  assert.equal((await generate(await persistence.loadCalendarState('calendar-existing'))).content, before.content);
  const json = await exportBackup({ exportedAt });
  assert.equal(JSON.parse(json).calendars[0].originId, originId);
  assert.equal((await persistence.loadCalendarState('calendar-existing')).revision, 8);
  assert.deepEqual((await persistence.readAllCalendarSnapshots())[0].shifts, shifts);
  globalThis.indexedDB = new FakeIndexedDB();
  const imported = await importBackup(json);
  assert.equal(imported.calendars[0].originChanged, false);
  const restored = await persistence.loadCalendarState(imported.calendars[0].id);
  assert.equal((await generate(restored)).content, before.content);
});

test('contratto locale: export completa solo origini assenti senza incrementare la revisione', async t => {
  const indexedDB = fixture(t);
  const database = seedExisting(indexedDB);
  delete database.stores.get('calendars').get('calendar-existing').originId;
  const first = JSON.parse(await exportBackup({ exportedAt })).calendars[0];
  assert.match(first.originId, /^[0-9a-f-]{36}$/i);
  assert.equal((await persistence.loadCalendarState('calendar-existing')).revision, 7);
  await persistence.ensureCalendarOriginId('calendar-existing');
  const second = JSON.parse(await exportBackup({ exportedAt })).calendars[0];
  assert.equal(second.originId, first.originId);
});

test('contratto locale: indisponibilità e validazione mantengono reject e risultati di errore', async t => {
  fixture(t);
  globalThis.indexedDB = undefined;
  await assert.rejects(persistence.listCalendars(), /IndexedDB/);
  await assert.rejects(persistence.readExistingCalendarCatalog(), /Catalogo/);
  assert.equal((await persistence.initializeCalendar()).ok, false);
  assert.equal((await persistence.saveCalendarState('a', { shifts: {}, shiftTypes: [] }, 0)).ok, false);
  await assert.rejects(importBackup('{'), /JSON/);
});

test('compatibilità: API legacy restano disponibili con il loro salvataggio e caricamento', async t => {
  fixture(t);
  const legacyState = createInitialState();
  await loadState(legacyState);
  legacyState.shifts = structuredClone(shifts);
  legacyState.shiftTypes = structuredClone(shiftTypes);
  assert.equal((await saveState(legacyState)).ok, true);
  const restored = createInitialState();
  await loadState(restored);
  assert.deepEqual(restored.shifts, shifts);
  assert.deepEqual(restored.shiftTypes, shiftTypes);
});

function calendarStorageImports(source) {
  // Match the exact module basename, not cloud-session-storage.js or other
  // services whose names happen to end with "storage.js".
  return [...source.matchAll(/import\s+\{([^}]+)\}\s+from\s+['"](?:[^'"]*\/)?storage\.js['"]/g)]
    .flatMap(match => match[1].split(',').map(value => value.trim()));
}

test('confine: distingue storage.js dei calendari dai moduli Auth con suffisso simile', () => {
  assert.deepEqual(calendarStorageImports(`
    import { createCloudSessionStorage } from './cloud-session-storage.js';
    import { unrelated } from '../services/other-storage.js';
    import { saveCalendarState, createInitialState } from '../services/storage.js';
    import { deleteCalendar } from './storage.js';
  `), ['saveCalendarState', 'createInitialState', 'deleteCalendar']);
  assert.deepEqual(calendarStorageImports(`import { loadState } from 'storage.js';`), ['loadState']);
});

test('confine: i chiamanti applicativi usano il contratto per ogni operazione persistente', () => {
  const sourceRoot = new URL('../src/', import.meta.url);
  const helpers = new Set(['createDefaultShiftTypes', 'createInitialState', 'suggestImportedCalendarName']);
  for (const entry of readdirSync(sourceRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    const path = join(entry.parentPath, entry.name);
    const source = readFileSync(path, 'utf8');
    if (entry.name === 'storage.js') continue;
    assert.doesNotMatch(source, /\bindexedDB\b/, path);
    if (entry.name === 'local-persistence.js') continue;
    for (const name of calendarStorageImports(source)) {
      assert.ok(helpers.has(name), `${path}: accesso diretto ${name}`);
    }
  }
});
