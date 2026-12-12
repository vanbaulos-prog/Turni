import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';

const DATABASE_NAME = 'turni-gloria';
const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
const CALENDARS_STORE = 'calendars';
const CURRENT_KEY = 'current';
const META_KEY = '__turni_persistence_meta__';
let importSequence = 0;

const originalIndexedDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: true,
    writable: true,
    value
  });
}

function restoreGlobal(name, descriptor) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete globalThis[name];
}

async function withStorage(fixture, callback) {
  setGlobal('indexedDB', fixture.indexedDB);
  setGlobal('localStorage', fixture.localStorage);
  try {
    const url = new URL(`../src/services/storage.js?calendar-test=${++importSequence}`, import.meta.url);
    const storage = await import(url.href);
    await callback(storage, fixture);
  } finally {
    restoreGlobal('indexedDB', originalIndexedDB);
    restoreGlobal('localStorage', originalLocalStorage);
  }
}

function fixture() {
  return { indexedDB: new FakeIndexedDB(), localStorage: new FakeLocalStorage() };
}

function shift(id, typeId) {
  return { id, kind: 'all-day', typeId };
}

function type(id, code) {
  return { id, code, description: 'Descrizione ' + code, color: '#f5d76e' };
}

function seedLegacyDatabase(testFixture, shifts, shiftTypes, revision, version = 1) {
  testFixture.indexedDB.seed(DATABASE_NAME, {
    [SHIFTS_STORE]: { [CURRENT_KEY]: shifts },
    [SHIFT_TYPES_STORE]: { [CURRENT_KEY]: shiftTypes, [META_KEY]: { revision } }
  }, version);
}

class UnavailableLocalStorage extends FakeLocalStorage {
  getItem() {
    throw new Error('LocalStorage non disponibile nel test.');
  }
}

test('crea lo schema v2, elenca il catalogo e carica soltanto il calendario richiesto', async () => {
  const testFixture = fixture();
  const shifts = { '2026-06-01': [shift('legacy-shift-id', 'M2')] };
  const shiftTypes = [type('legacy-type-id', 'M2'), { ...type('archived-id', 'N'), archived: true }];

  await withStorage(testFixture, async ({ listCalendars, createCalendar, loadCalendarState }) => {
    assert.deepEqual(await listCalendars(), []);
    const database = testFixture.indexedDB.databasesByName.get(DATABASE_NAME);
    assert.equal(database.version, 2);
    assert.equal(database.objectStoreNames.contains(CALENDARS_STORE), true);

    const created = await createCalendar({ id: 'alpha', name: 'Personale', shifts, shiftTypes });
    assert.equal(created.ok, true);
    assert.equal(created.calendar.id, 'alpha');
    assert.equal(created.calendar.name, 'Personale');
    assert.equal(created.calendar.revision, 0);

    assert.deepEqual(await listCalendars(), [created.calendar]);
    const loaded = await loadCalendarState('alpha');
    assert.equal(loaded.calendar.id, 'alpha');
    assert.equal(loaded.revision, 0);
    assert.deepEqual(loaded.shifts, shifts);
    assert.deepEqual(loaded.shiftTypes, shiftTypes);
    assert.equal(loaded.shifts['2026-06-01'][0].id, 'legacy-shift-id');
    assert.equal(loaded.shiftTypes[0].id, 'legacy-type-id');
    assert.equal(await loadCalendarState('missing'), null);
  });
});

test('due calendari hanno turni, tipologie e revisioni indipendenti', async () => {
  const testFixture = fixture();
  const firstShifts = { '2026-06-01': [shift('same-shift-id', 'M2')] };
  const secondShifts = { '2026-06-01': [shift('same-shift-id', 'M2')] };
  const firstTypes = [type('same-type-id', 'M2')];
  const secondTypes = [type('same-type-id', 'M2')];

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, saveCalendarState }) => {
    await createCalendar({ id: 'first', name: 'Primo', shifts: firstShifts, shiftTypes: firstTypes });
    await createCalendar({ id: 'second', name: 'Secondo', shifts: secondShifts, shiftTypes: secondTypes });

    const first = await loadCalendarState('first');
    const second = await loadCalendarState('second');
    first.shifts['2026-06-02'] = [shift('only-first', 'M2')];
    first.shiftTypes = [{ ...first.shiftTypes[0], description: 'Aggiornata nel primo' }];

    const firstSave = await saveCalendarState('first', first, first.revision);
    assert.deepEqual(firstSave, { ok: true, backend: 'indexedDB', revision: 1 });
    assert.equal((await loadCalendarState('first')).revision, 1);
    assert.equal((await loadCalendarState('second')).revision, 0);
    assert.deepEqual((await loadCalendarState('second')).shifts, secondShifts);
    assert.deepEqual((await loadCalendarState('second')).shiftTypes, secondTypes);

    second.shifts['2026-06-03'] = [shift('only-second', 'M2')];
    const secondSave = await saveCalendarState('second', second, second.revision);
    assert.deepEqual(secondSave, { ok: true, backend: 'indexedDB', revision: 1 });
    assert.equal((await loadCalendarState('first')).shifts['2026-06-03'], undefined);
    assert.deepEqual((await loadCalendarState('second')).shifts['2026-06-03'], [shift('only-second', 'M2')]);
  });
});

test('creazione atomica fallita non lascia catalogo o snapshot parziali', async () => {
  const testFixture = fixture();

  await withStorage(testFixture, async ({ createCalendar, listCalendars }) => {
    testFixture.indexedDB.failNextPut({ storeName: SHIFT_TYPES_STORE, key: 'calendar:atomic' });
    const result = await createCalendar({
      id: 'atomic',
      name: 'Da non creare parzialmente',
      shifts: { '2026-06-01': [shift('atomic-shift', 'M2')] },
      shiftTypes: [type('atomic-type', 'M2')]
    });

    assert.equal(result.ok, false);
    assert.deepEqual(await listCalendars(), []);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'atomic'), undefined);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:atomic'), undefined);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, 'calendar:atomic'), undefined);
  });
});

test('salvataggio fallito conserva snapshot e revisione del calendario', async () => {
  const testFixture = fixture();
  const originalShifts = { '2026-06-01': [shift('saved-shift', 'M2')] };
  const originalTypes = [type('saved-type', 'M2')];

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, saveCalendarState }) => {
    await createCalendar({ id: 'save-failure', name: 'Salvataggio', shifts: originalShifts, shiftTypes: originalTypes });
    const loaded = await loadCalendarState('save-failure');
    const changed = {
      shifts: { '2026-06-02': [shift('unsaved-shift', 'N')] },
      shiftTypes: [type('unsaved-type', 'N')]
    };

    testFixture.indexedDB.failNextPut({ storeName: SHIFT_TYPES_STORE, key: 'calendar:save-failure' });
    const result = await saveCalendarState('save-failure', changed, loaded.revision);

    assert.equal(result.ok, false);
    const persisted = await loadCalendarState('save-failure');
    assert.deepEqual(persisted.shifts, originalShifts);
    assert.deepEqual(persisted.shiftTypes, originalTypes);
    assert.equal(persisted.revision, 0);
  });
});

test('createCalendar rifiuta Date e Map senza alterare calendari già salvati', async () => {
  const testFixture = fixture();
  const originalShifts = { '2026-06-01': [shift('preserved-shift', 'M2')] };
  const originalTypes = [type('preserved-type', 'M2')];

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, listCalendars }) => {
    await createCalendar({ id: 'preserved', name: 'Da preservare', shifts: originalShifts, shiftTypes: originalTypes });
    const before = await loadCalendarState('preserved');

    for (const [label, invalidShifts] of [['Date', new Date()], ['Map', new Map()]]) {
      const result = await createCalendar({
        id: 'invalid-' + label.toLowerCase(),
        name: 'Non valido',
        shifts: invalidShifts,
        shiftTypes: [type('invalid-type', 'X')]
      });

      assert.equal(result.ok, false, `${label} deve essere rifiutata`);
      assert.deepEqual(await loadCalendarState('preserved'), before);
      assert.equal(await loadCalendarState('invalid-' + label.toLowerCase()), null);
      assert.deepEqual(await listCalendars(), [before.calendar]);
    }
  });
});

test('saveCalendarState rifiuta Date e Map senza alterare snapshot e revisione', async () => {
  const testFixture = fixture();
  const originalShifts = { '2026-06-01': [shift('preserved-shift', 'M2')] };
  const originalTypes = [type('preserved-type', 'M2')];

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, saveCalendarState }) => {
    await createCalendar({ id: 'save-validation', name: 'Validazione', shifts: originalShifts, shiftTypes: originalTypes });
    const before = await loadCalendarState('save-validation');

    for (const [label, invalidShifts] of [['Date', new Date()], ['Map', new Map()]]) {
      const result = await saveCalendarState('save-validation', {
        shifts: invalidShifts,
        shiftTypes: [type('unsaved-type', 'X')]
      }, before.revision);

      assert.equal(result.ok, false, `${label} deve essere rifiutata`);
      assert.deepEqual(await loadCalendarState('save-validation'), before);
    }
  });
});

test('createCalendar accetta mappe con prototipo Object o null', async () => {
  const testFixture = fixture();
  const ordinaryMap = { '2026-06-01': [shift('ordinary-map-shift', 'M2')] };
  const nullPrototypeMap = Object.assign(Object.create(null), {
    '2026-06-02': [shift('null-map-shift', 'N')]
  });

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState }) => {
    assert.equal((await createCalendar({ id: 'ordinary-map', name: 'Mappa normale', shifts: ordinaryMap })).ok, true);
    assert.equal((await createCalendar({ id: 'null-map', name: 'Mappa null', shifts: nullPrototypeMap })).ok, true);
    assert.deepEqual((await loadCalendarState('ordinary-map')).shifts, ordinaryMap);
    assert.deepEqual((await loadCalendarState('null-map')).shifts, { '2026-06-02': [shift('null-map-shift', 'N')] });
  });
});

test('ID calendario duplicato viene rifiutato senza alterare metadati, dati o revisione', async () => {
  const testFixture = fixture();
  const originalShifts = { '2026-06-01': [shift('original-shift', 'M2')] };
  const originalTypes = [type('original-type', 'M2')];

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, listCalendars, saveCalendarState }) => {
    await createCalendar({ id: 'duplicate-id', name: 'Originale', shifts: originalShifts, shiftTypes: originalTypes });
    const loaded = await loadCalendarState('duplicate-id');
    await saveCalendarState('duplicate-id', loaded, loaded.revision);
    const before = await loadCalendarState('duplicate-id');

    const duplicate = await createCalendar({
      id: 'duplicate-id',
      name: 'Tentativo sostitutivo',
      shifts: { '2026-06-02': [shift('replacement-shift', 'N')] },
      shiftTypes: [type('replacement-type', 'N')]
    });

    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.conflict, true);
    assert.deepEqual(await loadCalendarState('duplicate-id'), before);
    assert.deepEqual(await listCalendars(), [before.calendar]);
  });
});

test('revisione superata rifiutata senza sovrascrivere il calendario', async () => {
  const testFixture = fixture();
  const originalShifts = { '2026-06-01': [shift('original', 'M2')] };
  const originalTypes = [type('M2', 'M2')];

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, saveCalendarState }) => {
    await createCalendar({ id: 'revision-check', name: 'Revisioni', shifts: originalShifts, shiftTypes: originalTypes });
    const loaded = await loadCalendarState('revision-check');
    const firstSave = await saveCalendarState('revision-check', {
      shifts: { '2026-06-02': [shift('first-write', 'M2')] },
      shiftTypes: originalTypes
    }, loaded.revision);
    assert.equal(firstSave.ok, true);

    const staleSave = await saveCalendarState('revision-check', {
      shifts: { '2026-06-03': [shift('stale-write', 'M2')] },
      shiftTypes: originalTypes
    }, loaded.revision);
    assert.equal(staleSave.ok, false);
    assert.equal(staleSave.conflict, true);
    assert.deepEqual((await loadCalendarState('revision-check')).shifts, {
      '2026-06-02': [shift('first-write', 'M2')]
    });
    assert.equal((await loadCalendarState('revision-check')).revision, 1);
  });
});

test('upgrade v1 al catalogo v2 conserva gli snapshot legacy senza migrarli né sovrascriverli', async () => {
  const legacyShifts = { '2026-06-04': [shift('legacy-id', 'M2')] };
  const legacyTypes = [type('M2', 'M2')];
  const legacyBackup = JSON.stringify({ shifts: legacyShifts, shiftTypes: legacyTypes, _revision: 6 });
  const testFixture = fixture();
  testFixture.indexedDB.seed(DATABASE_NAME, {
    [SHIFTS_STORE]: { [CURRENT_KEY]: legacyShifts },
    [SHIFT_TYPES_STORE]: { [CURRENT_KEY]: legacyTypes, [META_KEY]: { revision: 6 } }
  }, 1);
  testFixture.localStorage.setItem('gloriaCalendarData', legacyBackup);

  await withStorage(testFixture, async ({ listCalendars }) => {
    assert.deepEqual(await listCalendars(), []);
    assert.equal(testFixture.indexedDB.databasesByName.get(DATABASE_NAME).version, 2);
    assert.deepEqual(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), legacyShifts);
    assert.deepEqual(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), legacyTypes);
    assert.deepEqual(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 6 });
    assert.equal(testFixture.localStorage.getItem('gloriaCalendarData'), legacyBackup);
  });
});

test('catalogo vuoto: inizializza il calendario locale con turni vuoti e tipologie iniziali', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ initializeLocalCalendar, listCalendars }) => {
    const result = await initializeLocalCalendar();
    assert.equal(result.ok, true);
    assert.equal(result.created, true);
    assert.equal(result.calendar.id, 'local-default');
    assert.equal(result.calendar.name, 'Calendario locale');
    assert.deepEqual(result.shifts, {});
    assert.deepEqual(result.shiftTypes, [
      { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
      { id: 'M4', code: 'M4', description: 'Pomeriggio', color: '#8fc7f5' },
      { id: 'M4C', code: 'M4C', description: 'Pomeriggio corto', color: '#c5a5ed' },
      { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' },
      { id: 'RP', code: 'RP', description: 'Riposo', color: '#8bd5a5' }
    ]);
    assert.equal(result.revision, 0);
    assert.equal((await listCalendars()).length, 1);
  });
});

test('avvio successivo carica il calendario locale senza crearne un duplicato', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ initializeLocalCalendar, listCalendars }) => {
    const first = await initializeLocalCalendar();
    const second = await initializeLocalCalendar();
    assert.equal(first.created, true);
    assert.equal(second.ok, true);
    assert.equal(second.created, false);
    assert.deepEqual(second.shifts, {});
    assert.equal(second.revision, 0);
    assert.equal((await listCalendars()).length, 1);
  });
});

test('calendario preesistente: carica i dati senza alterazioni', async () => {
  const testFixture = fixture();
  const shifts = { '2026-06-20': [shift('existing-shift', 'existing-type')] };
  const shiftTypes = [type('existing-type', 'M2')];
  await withStorage(testFixture, async ({ createCalendar, saveCalendarState, initializeLocalCalendar, loadCalendarState }) => {
    await createCalendar({ id: 'local-default', name: 'Calendario locale', shifts, shiftTypes });
    await saveCalendarState('local-default', { shifts, shiftTypes }, 0);
    const before = await loadCalendarState('local-default');
    const initialized = await initializeLocalCalendar();
    assert.equal(initialized.ok, true);
    assert.equal(initialized.created, false);
    assert.deepEqual(initialized.shifts, shifts);
    assert.deepEqual(initialized.shiftTypes, shiftTypes);
    assert.equal(initialized.revision, 1);
    assert.deepEqual(await loadCalendarState('local-default'), before);
  });
});

test('snapshot legacy presenti vengono ignorati dal bootstrap locale', async () => {
  const legacyShifts = { '2026-06-21': 'M4' };
  const legacyTypes = [type('legacy-type', 'OLD')];
  const localSnapshot = JSON.stringify({ shifts: legacyShifts, shiftTypes: legacyTypes, _revision: 99 });
  const testFixture = fixture();
  testFixture.indexedDB.seed(DATABASE_NAME, {
    [SHIFTS_STORE]: { [CURRENT_KEY]: legacyShifts },
    [SHIFT_TYPES_STORE]: { [CURRENT_KEY]: legacyTypes, [META_KEY]: { revision: 99 } }
  }, 1);
  testFixture.localStorage.setItem('gloriaCalendarData', localSnapshot);

  await withStorage(testFixture, async ({ initializeLocalCalendar, loadCalendarState }) => {
    const result = await initializeLocalCalendar();
    assert.equal(result.ok, true);
    assert.equal(result.created, true);
    assert.deepEqual(result.shifts, {});
    assert.deepEqual(result.shiftTypes, [
      { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
      { id: 'M4', code: 'M4', description: 'Pomeriggio', color: '#8fc7f5' },
      { id: 'M4C', code: 'M4C', description: 'Pomeriggio corto', color: '#c5a5ed' },
      { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' },
      { id: 'RP', code: 'RP', description: 'Riposo', color: '#8bd5a5' }
    ]);
    assert.equal(result.revision, 0);
    assert.deepEqual(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), legacyShifts);
    assert.deepEqual(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), legacyTypes);
    assert.deepEqual(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 99 });
    assert.equal(testFixture.localStorage.getItem('gloriaCalendarData'), localSnapshot);
    assert.deepEqual((await loadCalendarState('local-default')).shifts, {});
  });
});

test('errore durante la creazione atomica non lascia un calendario parziale', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ initializeLocalCalendar, listCalendars, loadCalendarState }) => {
    testFixture.indexedDB.failNextPut({ storeName: SHIFT_TYPES_STORE, key: 'calendar:local-default' });
    const failed = await initializeLocalCalendar();
    assert.equal(failed.ok, false);
    assert.deepEqual(await listCalendars(), []);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'local-default'), undefined);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:local-default'), undefined);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, 'calendar:local-default'), undefined);
    assert.equal(await loadCalendarState('local-default'), null);

    const retry = await initializeLocalCalendar();
    assert.equal(retry.ok, true);
    assert.equal(retry.created, true);
    assert.equal(retry.revision, 0);
    assert.equal((await listCalendars()).length, 1);
  });
});
