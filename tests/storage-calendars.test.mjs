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

test('i calendari nuovi hanno origini distinte e le conservano dopo rinomina e salvataggi', async () => {
  await withStorage(fixture(), async ({ createCalendar, renameCalendar, loadCalendarState, saveCalendarState, initializeLocalCalendar }) => {
    const initial = await initializeLocalCalendar();
    const created = await createCalendar({ id: 'other', name: 'Altro' });
    assert.equal(initial.ok, true);
    assert.match(initial.calendar.originId, /^[0-9a-f-]{36}$/i);
    assert.notEqual(created.calendar.originId, initial.calendar.originId);
    const origin = created.calendar.originId;
    const renamed = await renameCalendar('other', 'Rinominato', 0);
    assert.equal(renamed.calendar.originId, origin);
    const snapshot = await loadCalendarState('other');
    const shifts = { '2026-12-01': [shift('entry', 'M2')] };
    const shiftTypes = [type('M2', 'M2')];
    assert.equal((await saveCalendarState('other', { shifts, shiftTypes }, snapshot.revision)).ok, true);
    const loaded = await loadCalendarState('other');
    assert.equal(loaded.calendar.originId, origin);
    assert.deepEqual(loaded.shifts, shifts);
    assert.deepEqual(loaded.shiftTypes, shiftTypes);
  });
});

test('inizializzazione origine esistente è idempotente e non cambia revisione o altri metadati', async () => {
  const f = fixture();
  const calendar = { id: 'old', name: 'Esistente', revision: 7, updatedAt: '2026-01-01' };
  f.indexedDB.seed(DATABASE_NAME, {
    [CALENDARS_STORE]: { old: calendar },
    [SHIFTS_STORE]: { 'calendar:old': {} },
    [SHIFT_TYPES_STORE]: { 'calendar:old': [] }
  }, 2);
  await withStorage(f, async ({ ensureCalendarOriginId, loadCalendarState }) => {
    const id = await ensureCalendarOriginId('old');
    assert.equal(await ensureCalendarOriginId('old'), id);
    assert.deepEqual((await loadCalendarState('old')).calendar, { ...calendar, originId: id });
  });
});

test('origine invalida, generazione non disponibile ed errore di scrittura non modificano i record', async () => {
  const f = fixture();
  const invalid = { id: 'bad', name: 'Non valido', revision: 2, originId: 'errato' };
  const old = { id: 'old', name: 'Esistente', revision: 3 };
  f.indexedDB.seed(DATABASE_NAME, {
    [CALENDARS_STORE]: { bad: invalid, old },
    [SHIFTS_STORE]: { 'calendar:bad': {}, 'calendar:old': {} },
    [SHIFT_TYPES_STORE]: { 'calendar:bad': [], 'calendar:old': [] }
  }, 2);
  await withStorage(f, async ({ ensureCalendarOriginId, loadCalendarState, createCalendar }) => {
    await assert.rejects(loadCalendarState('bad'), /origine.*non valido/i);
    assert.deepEqual(f.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'bad'), invalid);
    const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      setGlobal('crypto', {});
      await assert.rejects(ensureCalendarOriginId('old'), /sicura/);
      assert.equal((await createCalendar({ id: 'new', name: 'Nuovo' })).ok, false);
    } finally {
      restoreGlobal('crypto', cryptoDescriptor);
    }
    f.indexedDB.failNextPut({ storeName: CALENDARS_STORE, key: 'old' });
    await assert.rejects(ensureCalendarOriginId('old'));
    assert.deepEqual(f.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'old'), old);
    assert.equal(f.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'new'), undefined);
  });
});

test('il fallback crittografico genera un UUID v4 e un abort annulla l’assegnazione', async () => {
  const f = fixture();
  const old = { id: 'old', name: 'Esistente', revision: 3 };
  f.indexedDB.seed(DATABASE_NAME, {
    [CALENDARS_STORE]: { old },
    [SHIFTS_STORE]: { 'calendar:old': {} },
    [SHIFT_TYPES_STORE]: { 'calendar:old': [] }
  }, 2);
  await withStorage(f, async ({ ensureCalendarOriginId }) => {
    const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    try {
      setGlobal('crypto', { getRandomValues(bytes) { bytes.fill(42); return bytes; } });
      f.indexedDB.abortAfterPut({ storeName: CALENDARS_STORE, key: 'old' });
      await assert.rejects(ensureCalendarOriginId('old'));
      assert.deepEqual(f.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'old'), old);
      assert.equal(await ensureCalendarOriginId('old'), '2a2a2a2a-2a2a-4a2a-aa2a-2a2a2a2a2a2a');
    } finally {
      restoreGlobal('crypto', cryptoDescriptor);
    }
  });
});

test('renameCalendar aggiorna solo i metadati e conserva un nome invariato senza scrivere', async () => {
  const testFixture = fixture();
  const shifts = { '2026-06-01': [shift('shift-id', 'M2')] };
  const shiftTypes = [type('M2', 'M2')];
  await withStorage(testFixture, async ({ createCalendar, renameCalendar, loadCalendarState }) => {
    assert.equal((await createCalendar({ id: 'alpha', name: 'Lavoro', shifts, shiftTypes })).ok, true);
    const records = testFixture.indexedDB.databasesByName.get(DATABASE_NAME).stores.get(CALENDARS_STORE);
    records.set('alpha', { ...records.get('alpha'), updatedAt: '2020-01-01T00:00:00.000Z' });
    const before = await loadCalendarState('alpha');
    const renamed = await renameCalendar('alpha', '  LAVORO  ', 0);
    assert.equal(renamed.ok, true);
    assert.equal(renamed.changed, true);
    assert.ok(renamed.calendar.updatedAt > before.calendar.updatedAt);
    assert.deepEqual(renamed.calendar, { ...before.calendar, name: 'LAVORO', revision: 1, updatedAt: renamed.calendar.updatedAt });
    const after = await loadCalendarState('alpha');
    assert.deepEqual(after, { ...before, calendar: renamed.calendar, revision: 1 });

    testFixture.indexedDB.failNextPut({ storeName: CALENDARS_STORE, key: 'alpha' });
    assert.deepEqual(await renameCalendar('alpha', ' LAVORO ', 1), { ok: true, calendar: renamed.calendar, changed: false });
    assert.equal((await renameCalendar('alpha', 'Altro', 1)).ok, false);
    assert.deepEqual(await loadCalendarState('alpha'), after);
  });
});

test('renameCalendar convalida nome, unicità Unicode, esistenza e revisione', async () => {
  await withStorage(fixture(), async ({ createCalendar, renameCalendar, listCalendars }) => {
    for (const [id, name] of [['alpha', 'Lavoro'], ['beta', 'Caffè'], ['greek', 'ΟΣ']]) {
      assert.equal((await createCalendar({ id, name })).ok, true);
    }
    const before = await listCalendars();
    for (const name of ['', '  ', 42, '😀'.repeat(61)]) {
      const result = await renameCalendar('alpha', name, 0);
      assert.equal(result.ok, false);
      assert.equal(result.conflict, false);
      assert.equal(result.error.code, 'invalid-calendar-name');
    }
    for (const name of ['CAFFÈ', 'Caffe\u0300', 'οσ']) {
      const result = await renameCalendar('alpha', name, 0);
      assert.equal(result.ok, false);
      assert.equal(result.conflict, true);
      assert.equal(result.error.code, 'duplicate-calendar-name');
    }
    const missing = await renameCalendar('missing', 'Altro', 0);
    assert.equal(missing.ok, false);
    assert.match(missing.error.message, /non esiste/);
    for (const name of ['Lavoro', 'Altro']) {
      const stale = await renameCalendar('alpha', name, 1);
      assert.equal(stale.ok, false);
      assert.equal(stale.conflict, true);
    }
    assert.equal((await renameCalendar('alpha', 'Lavoro', -1)).ok, false);
    assert.deepEqual(await listCalendars(), before);
    assert.equal((await renameCalendar('alpha', '😀'.repeat(60), 0)).ok, true);
  });
});

test('renameCalendar restituisce un errore e ripristina i metadati se la transazione abortisce dopo il put', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ createCalendar, renameCalendar, loadCalendarState }) => {
    assert.equal((await createCalendar({ id: 'alpha', name: 'Lavoro' })).ok, true);
    const before = await loadCalendarState('alpha');
    testFixture.indexedDB.abortAfterPut({ storeName: CALENDARS_STORE, key: 'alpha' });
    const result = await renameCalendar('alpha', 'Altro', 0);
    assert.equal(result.ok, false);
    assert.equal(result.conflict, false);
    assert.ok(result.error instanceof Error);
    assert.deepEqual(await loadCalendarState('alpha'), before);
    assert.equal((await renameCalendar('alpha', 'Altro', 0)).calendar.revision, 1);
  });
});

async function seedCalendars(createCalendar, ids) {
  for (const id of ids) {
    const result = await createCalendar({ id, name: id, shifts: { '2026-06-01': [shift(`${id}-shift`, 'M2')] }, shiftTypes: [type('M2', 'M2')] });
    assert.equal(result.ok, true);
  }
}

test('deleteCalendar attende il commit e rimuove soltanto i tre record associati', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ createCalendar, deleteCalendar, loadCalendarState }) => {
    await seedCalendars(createCalendar, ['alpha', 'beta']);
    const survivor = await loadCalendarState('beta');
    const records = () => [[CALENDARS_STORE, 'alpha'], [SHIFTS_STORE, 'calendar:alpha'], [SHIFT_TYPES_STORE, 'calendar:alpha']]
      .map(([store, key]) => testFixture.indexedDB.read(DATABASE_NAME, store, key));
    const gate = testFixture.indexedDB.holdNextComplete();
    let completed = false;
    const deleting = deleteCalendar('alpha', 0, { replacement: { id: 'beta', expectedRevision: 0 } })
      .then(result => { completed = true; return result; });
    try {
      await Promise.race([gate.held, deleting]);
      assert.equal(completed, false);
      assert.ok(records().every(record => record !== undefined));
    } finally {
      gate.release();
    }
    assert.deepEqual(await deleting, { ok: true, calendarId: 'alpha' });
    assert.deepEqual(records(), [undefined, undefined, undefined]);
    assert.deepEqual(await loadCalendarState('beta'), survivor);
    assert.equal((await deleteCalendar('alpha', 0)).error.code, 'calendar-not-found');
  });
});

test('deleteCalendar respinge revisioni obsolete, sostituti cambiati e l’ultimo calendario', async () => {
  await withStorage(fixture(), async ({ createCalendar, deleteCalendar, renameCalendar, loadCalendarState, listCalendars }) => {
    await seedCalendars(createCalendar, ['alpha', 'beta', 'gamma']);
    const beta = await loadCalendarState('beta');
    assert.equal((await renameCalendar('alpha', 'Nuovo nome', 0)).ok, true);
    assert.equal((await deleteCalendar('gamma', 0)).ok, true);
    const before = await Promise.all(['alpha', 'beta'].map(loadCalendarState));
    for (const [replacement, code] of [
      [undefined, 'calendar-revision-conflict'],
      [{ id: 'gamma', expectedRevision: 0 }, 'calendar-replacement-conflict'],
      [{ id: 'alpha', expectedRevision: 0 }, 'calendar-replacement-conflict']
    ]) {
      const result = await deleteCalendar(replacement ? 'beta' : 'alpha', 0, { replacement });
      assert.equal(result.ok, false);
      assert.equal(result.conflict, true);
      assert.equal(result.error.code, code);
      assert.deepEqual(await Promise.all(['alpha', 'beta'].map(loadCalendarState)), before);
    }
    assert.equal((await deleteCalendar('alpha', 1)).ok, true);
    const last = await deleteCalendar('beta', 0);
    assert.equal(last.ok, false);
    assert.equal(last.conflict, false);
    assert.equal(last.error.code, 'last-calendar');
    assert.deepEqual(await listCalendars(), [beta.calendar]);
    assert.deepEqual(await loadCalendarState('beta'), beta);
  });
});

test('deleteCalendar annulla tutte le cancellazioni se uno qualsiasi dei tre store fallisce', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ createCalendar, deleteCalendar, loadCalendarState, listCalendars }) => {
    await seedCalendars(createCalendar, ['alpha', 'beta']);
    const before = await Promise.all(['alpha', 'beta'].map(loadCalendarState));
    for (const [storeName, key] of [[CALENDARS_STORE, 'alpha'], [SHIFTS_STORE, 'calendar:alpha'], [SHIFT_TYPES_STORE, 'calendar:alpha']]) {
      const error = new Error(`Cancellazione fallita in ${storeName}`);
      testFixture.indexedDB.failNextDelete({ storeName, key, error });
      assert.deepEqual(await deleteCalendar('alpha', 0), { ok: false, conflict: false, error });
      assert.deepEqual(await listCalendars(), before.map(snapshot => snapshot.calendar));
      assert.deepEqual(await Promise.all(['alpha', 'beta'].map(loadCalendarState)), before);
    }
    assert.equal((await deleteCalendar('alpha', 0)).ok, true);
  });
});

test('deleteCalendar ricontrolla l’ultimo calendario in una seconda transazione concorrente', { timeout: 5000 }, async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ createCalendar, deleteCalendar, loadCalendarState, listCalendars }) => {
    await seedCalendars(createCalendar, ['alpha', 'beta']);
    const beta = await loadCalendarState('beta');
    const database = testFixture.indexedDB.databasesByName.get(DATABASE_NAME);
    const transaction = database.transaction.bind(database);
    const gate = testFixture.indexedDB.holdNextComplete();
    const first = deleteCalendar('alpha', 0);
    await Promise.race([gate.held, first]);
    let notifySecond;
    const secondStarted = new Promise(resolve => { notifySecond = resolve; });
    database.transaction = (stores, mode) => {
      const next = transaction(stores, mode);
      if (mode === 'readwrite' && stores.includes(CALENDARS_STORE)) {
        // The fake does not schedule overlapping write transactions as native IndexedDB does.
        const enqueue = next.enqueue.bind(next);
        next.enqueue = (...args) => { void first.then(() => enqueue(...args)); };
        notifySecond();
      }
      return next;
    };
    const second = deleteCalendar('beta', 0);
    try {
      await Promise.race([secondStarted, second]);
    } finally {
      gate.release();
    }
    const [deleted, blocked] = await Promise.all([first, second]);
    assert.equal(deleted.ok, true);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.error.code, 'last-calendar');
    assert.deepEqual(await listCalendars(), [beta.calendar]);
    assert.deepEqual(await loadCalendarState('beta'), beta);
  });
});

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

test('createCalendar valida il nome normalizzato e conserva i valori predefiniti dello snapshot', async () => {
  await withStorage(fixture(), async ({ createCalendar, listCalendars, loadCalendarState }) => {
    for (const name of ['', ' \t\n ', 42, 'a'.repeat(61)]) {
      const result = await createCalendar({ id: 'invalid-name', name });
      assert.equal(result.ok, false);
      assert.equal(result.conflict, false);
      assert.equal(result.error.code, 'invalid-calendar-name');
    }
    assert.deepEqual(await listCalendars(), []);

    const name = 'a'.repeat(59) + '🌙';
    const created = await createCalendar({ name: `  ${name} \t` });
    assert.equal(created.ok, true);
    assert.equal(typeof created.calendar.id, 'string');
    assert.ok(created.calendar.id.trim());
    assert.deepEqual(await loadCalendarState(created.calendar.id), {
      calendar: { ...created.calendar, name, revision: 0 },
      shifts: {},
      shiftTypes: [],
      revision: 0
    });
  });
});

test('i nomi duplicati vengono rifiutati senza riscrivere il calendario preesistente', async () => {
  const testFixture = fixture();
  const calendar = { id: 'existing', name: '  Reparto A  ', originId: '01234567-89ab-4cde-8f01-23456789abcd', revision: 4 };
  testFixture.indexedDB.seed(DATABASE_NAME, {
    [CALENDARS_STORE]: { existing: calendar },
    [SHIFTS_STORE]: { 'calendar:existing': { '2026-06-01': [shift('original', 'M2')] } },
    [SHIFT_TYPES_STORE]: { 'calendar:existing': [type('M2', 'M2')] }
  }, 2);

  await withStorage(testFixture, async ({ createCalendar, loadCalendarState, listCalendars }) => {
    const before = await loadCalendarState('existing');
    for (const name of ['Reparto A', 'reparto a', ' \tReparto A  ']) {
      const result = await createCalendar({ id: 'duplicate-name', name });
      assert.equal(result.ok, false);
      assert.equal(result.conflict, true);
      assert.equal(result.error.code, 'duplicate-calendar-name');
    }

    assert.deepEqual(await listCalendars(), [calendar]);
    assert.deepEqual(await loadCalendarState('existing'), before);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:duplicate-name'), undefined);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, 'calendar:duplicate-name'), undefined);
  });
});

test('createCalendar confronta i nomi Unicode esistenti senza modificare gli snapshot', async () => {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ createCalendar, listCalendars, loadCalendarState }) => {
    const duplicates = [
      ['Lavoro', ['LAVORO']],
      ['Caffè', ['CAFFÈ', 'Caffe\u0300']],
      ['ΟΣ', ['οσ']]
    ];
    for (const [index, [name]] of duplicates.entries()) {
      const created = await createCalendar({
        id: `existing-${index}`,
        name,
        shifts: { '2026-06-01': [shift('original', 'M2')] },
        shiftTypes: [type('M2', 'M2')]
      });
      assert.equal(created.ok, true);
      assert.equal(created.calendar.name, name);
    }

    const existing = await listCalendars();
    const snapshots = await Promise.all(existing.map(({ id }) => loadCalendarState(id)));
    for (const [name, variants] of duplicates) {
      for (const duplicateName of variants) {
        const id = `duplicate-${duplicateName}`;
        const result = await createCalendar({ id, name: duplicateName });
        assert.equal(result.ok, false, `Duplicato di ${name}: ${duplicateName}`);
        assert.equal(result.conflict, true);
        assert.equal(result.error.code, 'duplicate-calendar-name');
        assert.equal(await loadCalendarState(id), null);
        assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, `calendar:${id}`), undefined);
        assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, `calendar:${id}`), undefined);
      }
    }
    assert.deepEqual(await listCalendars(), existing);
    assert.deepEqual(await Promise.all(existing.map(({ id }) => loadCalendarState(id))), snapshots);

    for (const name of ['Caffe', 'Lavoro 2']) {
      const created = await createCalendar({ name });
      assert.equal(created.ok, true);
      assert.equal((await loadCalendarState(created.calendar.id)).calendar.name, name);
    }
    assert.equal((await listCalendars()).length, existing.length + 2);
  });
});

async function assertConcurrentCalendarNames(firstName, secondName) {
  const testFixture = fixture();
  await withStorage(testFixture, async ({ createCalendar, listCalendars, loadCalendarState }) => {
    await listCalendars();
    const database = testFixture.indexedDB.databasesByName.get(DATABASE_NAME);
    const transaction = database.transaction.bind(database);
    const gate = testFixture.indexedDB.holdNextComplete();
    const first = createCalendar({ id: 'first', name: firstName, shiftTypes: [type('M2', 'M2')] });

    await gate.held;
    let notifySecondTransaction;
    const secondTransaction = new Promise(resolve => { notifySecondTransaction = resolve; });
    database.transaction = (stores, mode) => {
      const next = transaction(stores, mode);
      if (mode === 'readwrite' && stores.includes(CALENDARS_STORE)) {
        // Model the native scheduler for overlapping write transactions.
        const enqueue = next.enqueue.bind(next);
        next.enqueue = (...args) => { void first.then(() => enqueue(...args)); };
        notifySecondTransaction();
      }
      return next;
    };

    const second = createCalendar({ id: 'second', name: secondName });
    await Promise.race([secondTransaction, second]);
    gate.release();
    const [created, duplicate] = await Promise.all([first, second]);
    assert.equal(created.ok, true);
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.conflict, true);
    assert.equal(duplicate.error.code, 'duplicate-calendar-name');

    assert.equal(created.calendar.name, firstName);
    assert.deepEqual(await listCalendars(), [created.calendar]);
    assert.deepEqual(await loadCalendarState('first'), {
      calendar: created.calendar, shifts: {}, shiftTypes: [type('M2', 'M2')], revision: 0
    });
    assert.equal(await loadCalendarState('second'), null);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:second'), undefined);
    assert.equal(testFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, 'calendar:second'), undefined);
  });
}

test('due creazioni concorrenti persistono un solo calendario con lo stesso nome', { timeout: 5000 }, async () => {
  await assertConcurrentCalendarNames('Squadra', '  SQUADRA  ');
});

test('due creazioni concorrenti persistono un solo calendario con nomi Unicode equivalenti', { timeout: 5000 }, async () => {
  await assertConcurrentCalendarNames('Caffe\u0300 ΟΣ', 'CAFFÈ οσ');
});

test('le tipologie predefinite sono copie indipendenti e le tipologie esplicite restano supportate', async () => {
  await withStorage(fixture(), async ({
    createCalendar, createDefaultShiftTypes, initializeLocalCalendar, loadCalendarState, saveCalendarState
  }) => {
    const local = await initializeLocalCalendar();
    assert.equal(local.ok, true);
    const defaultsA = createDefaultShiftTypes();
    const defaultsB = createDefaultShiftTypes();
    assert.deepEqual(defaultsA, local.shiftTypes);
    assert.deepEqual(defaultsB, local.shiftTypes);
    assert.notEqual(defaultsA, defaultsB);
    defaultsA.forEach((record, index) => assert.notEqual(record, defaultsB[index]));

    assert.equal((await createCalendar({ id: 'first', name: 'Primo', shiftTypes: defaultsA })).ok, true);
    assert.equal((await createCalendar({ id: 'second', name: 'Secondo', shiftTypes: defaultsB })).ok, true);
    assert.equal((await createCalendar({ id: 'empty', name: 'Vuoto', shiftTypes: [] })).ok, true);
    const first = await loadCalendarState('first');
    first.shiftTypes[0].description = 'Tipologia modificata';
    assert.equal((await saveCalendarState('first', first, first.revision)).ok, true);

    defaultsA[0].color = '#000000';
    assert.deepEqual(defaultsB, local.shiftTypes);
    assert.deepEqual(createDefaultShiftTypes(), local.shiftTypes);
    assert.deepEqual((await loadCalendarState('first')).shiftTypes, first.shiftTypes);
    assert.deepEqual((await loadCalendarState('second')).shiftTypes, local.shiftTypes);
    assert.deepEqual((await loadCalendarState('empty')).shiftTypes, []);
    assert.deepEqual((await loadCalendarState('local-default')).shiftTypes, local.shiftTypes);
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
    assert.equal(result.conflict, false);
    assert.equal(result.error.code, undefined);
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
