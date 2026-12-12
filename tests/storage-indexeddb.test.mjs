import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';

const DATABASE_NAME = 'turni-gloria';
const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
const CURRENT_KEY = 'current';
const META_KEY = '__turni_persistence_meta__';
const STORAGE_KEY = 'gloriaCalendarData';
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
    const url = new URL(`../src/services/storage.js?storage-test=${++importSequence}`, import.meta.url);
    const storage = await import(url.href);
    await callback(storage, fixture);
  } finally {
    restoreGlobal('indexedDB', originalIndexedDB);
    restoreGlobal('localStorage', originalLocalStorage);
  }
}

function fixtureWithSnapshot({ shifts, shiftTypes, revision }) {
  const indexedDB = new FakeIndexedDB();
  indexedDB.seed(DATABASE_NAME, {
    [SHIFTS_STORE]: { [CURRENT_KEY]: shifts },
    [SHIFT_TYPES_STORE]: {
      [CURRENT_KEY]: shiftTypes,
      [META_KEY]: { revision }
    }
  });
  return { indexedDB, localStorage: new FakeLocalStorage() };
}

function fixtureWithMetadata(metadata, localStorage = new FakeLocalStorage()) {
  const indexedDB = new FakeIndexedDB();
  const typeRecords = { [CURRENT_KEY]: initialTypes };
  if (metadata !== undefined) typeRecords[META_KEY] = metadata;
  indexedDB.seed(DATABASE_NAME, {
    [SHIFTS_STORE]: { [CURRENT_KEY]: initialShifts },
    [SHIFT_TYPES_STORE]: typeRecords
  });
  return { indexedDB, localStorage };
}

class BackupWriteFailingLocalStorage extends FakeLocalStorage {
  setCalls = 0;

  setItem(key, value) {
    this.setCalls++;
    throw new Error('Backup LocalStorage non aggiornato nel test di conflitto.');
  }
}

class ReadFailingLocalStorage extends FakeLocalStorage {
  failReads = false;

  getItem(key) {
    if (this.failReads) throw new Error('Lettura LocalStorage simulata non riuscita.');
    return super.getItem(key);
  }
}

const initialTypes = [
  { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
  { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' }
];

const initialShifts = {
  '2026-06-01': [{ id: 'shift-1', kind: 'all-day', typeId: 'M2' }]
};

test('opening a new database creates required stores and loads initial state', async () => {
  const fixture = { indexedDB: new FakeIndexedDB(), localStorage: new FakeLocalStorage() };
  await withStorage(fixture, async ({ createInitialState, loadState }) => {
    const state = createInitialState();
    const result = await loadState(state);

    assert.equal(result.backend, 'indexedDB');
    assert.equal(result.migrated, true);
    assert.equal(result.revision, 1);
    assert.ok(fixture.indexedDB.databasesByName.get(DATABASE_NAME).objectStoreNames.contains(SHIFTS_STORE));
    assert.ok(fixture.indexedDB.databasesByName.get(DATABASE_NAME).objectStoreNames.contains(SHIFT_TYPES_STORE));
    assert.ok(fixture.indexedDB.databasesByName.get(DATABASE_NAME).objectStoreNames.contains('calendars'));
    assert.equal(fixture.indexedDB.databasesByName.get(DATABASE_NAME).version, 2);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), state.shifts);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), state.shiftTypes);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 1 });
  });
});

test('loadState reads shifts, types and revision from the existing database', async () => {
  const fixture = fixtureWithSnapshot({ shifts: initialShifts, shiftTypes: initialTypes, revision: 7 });
  await withStorage(fixture, async ({ createInitialState, loadState }) => {
    const state = createInitialState();
    const result = await loadState(state);

    assert.equal(result.backend, 'indexedDB');
    assert.equal(result.revision, 7);
    assert.deepEqual(state.shifts, initialShifts);
    assert.deepEqual(state.shiftTypes, initialTypes);
    assert.equal(fixture.localStorage.getItem(STORAGE_KEY), null);
  });
});

test('saveState writes shifts, types and the next revision, then reloads the same snapshot', async () => {
  const fixture = fixtureWithSnapshot({ shifts: initialShifts, shiftTypes: initialTypes, revision: 7 });
  await withStorage(fixture, async ({ createInitialState, loadState, saveState }) => {
    const state = createInitialState();
    await loadState(state);

    state.shifts = {
      ...state.shifts,
      '2026-06-02': [{ id: 'shift-2', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00', endDate: '2026-06-03' }]
    };
    state.shiftTypes = [{ ...state.shiftTypes[0], description: 'Mattina aggiornata' }, ...state.shiftTypes.slice(1)];

    const saved = await saveState(state);
    assert.equal(saved.ok, true);
    assert.equal(saved.backend, 'indexedDB');
    assert.equal(saved.revision, 8);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), state.shifts);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), state.shiftTypes);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 8 });

    const legacy = JSON.parse(fixture.localStorage.getItem(STORAGE_KEY));
    assert.deepEqual(legacy.shifts, state.shifts);
    assert.deepEqual(legacy.shiftTypes, state.shiftTypes);
    assert.equal(legacy._revision, 8);

    const reloaded = createInitialState();
    const loaded = await loadState(reloaded);
    assert.equal(loaded.revision, 8);
    assert.deepEqual(reloaded.shifts, state.shifts);
    assert.deepEqual(reloaded.shiftTypes, state.shiftTypes);
  });
});

test('saveState stays pending and does not commit writes until transaction complete', async () => {
  const fixture = fixtureWithSnapshot({ shifts: initialShifts, shiftTypes: initialTypes, revision: 3 });
  await withStorage(fixture, async ({ createInitialState, loadState, saveState }) => {
    const state = createInitialState();
    await loadState(state);
    const beforeShifts = fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY);
    const beforeTypes = fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY);
    const beforeMeta = fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY);

    state.shifts = { '2026-06-04': [{ id: 'pending', kind: 'all-day', typeId: 'M2' }] };
    state.shiftTypes = [{ ...state.shiftTypes[0], description: 'Non ancora confermata' }];

    const gate = fixture.indexedDB.holdNextComplete();
    let settled = false;
    const saving = saveState(state).then(result => {
      settled = true;
      return result;
    });

    await gate.held;
    await Promise.resolve();
    assert.equal(settled, false);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), beforeShifts);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), beforeTypes);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), beforeMeta);
    assert.equal(fixture.localStorage.getItem(STORAGE_KEY), null);

    gate.release();
    const result = await saving;
    assert.equal(result.ok, true);
    assert.equal(result.revision, 4);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), state.shifts);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), state.shiftTypes);
  });
});

test('due istanze con la stessa revisione: la seconda rileva il conflitto senza fallback o sovrascritture', async () => {
  const localStorage = new BackupWriteFailingLocalStorage();
  const fixture = fixtureWithSnapshot({ shifts: initialShifts, shiftTypes: initialTypes, revision: 7 });
  fixture.localStorage = localStorage;

  await withStorage(fixture, async (firstStorage, activeFixture) => {
    const secondUrl = new URL(`../src/services/storage.js?storage-conflict-test=${++importSequence}`, import.meta.url);
    const secondStorage = await import(secondUrl.href);
    const firstState = firstStorage.createInitialState();
    const secondState = secondStorage.createInitialState();
    const firstLoad = await firstStorage.loadState(firstState);
    const secondLoad = await secondStorage.loadState(secondState);
    assert.equal(firstLoad.revision, 7);
    assert.equal(secondLoad.revision, 7);

    firstState.shifts = { '2026-06-02': [{ id: 'first', kind: 'all-day', typeId: 'M2' }] };
    firstState.shiftTypes = [{ ...firstState.shiftTypes[0], description: 'Salvata dalla prima istanza' }];
    secondState.shifts = { '2026-06-03': [{ id: 'second', kind: 'all-day', typeId: 'N' }] };
    secondState.shiftTypes = [{ ...secondState.shiftTypes[0], description: 'Tentativo della seconda istanza' }];

    const originalWarn = console.warn;
    const warnings = [];
    let firstResult;
    try {
      console.warn = (...args) => warnings.push(args);
      firstResult = await firstStorage.saveState(firstState);
    } finally {
      console.warn = originalWarn;
    }
    assert.equal(firstResult.ok, true);
    assert.equal(firstResult.backend, 'indexedDB');
    assert.equal(firstResult.revision, 8);
    assert.match(firstResult.warning, /Backup LocalStorage non aggiornato/);
    assert.equal(warnings.length, 1, 'il primo salvataggio deve segnalare il solo backup LocalStorage non riuscito');
    assert.equal(localStorage.setCalls, 1, 'il primo salvataggio deve tentare solo il backup');

    const savedShifts = activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY);
    const savedTypes = activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY);
    const savedMetadata = activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY);
    const secondResult = await secondStorage.saveState(secondState);

    assert.equal(secondResult.ok, false);
    assert.equal(secondResult.conflict, true);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), savedShifts);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), savedTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), savedMetadata);
    assert.deepEqual(savedShifts, firstState.shifts);
    assert.deepEqual(savedTypes, firstState.shiftTypes);
    assert.deepEqual(savedMetadata, { revision: 8 });
    assert.equal(localStorage.setCalls, 1, 'il conflitto IndexedDB non deve attivare il fallback LocalStorage');
  });
});

test('fallback LocalStorage: carica, modifica e salva lo snapshot con revisione aggiornata', async () => {
  const shifts = { '2026-06-05': [{ id: 'legacy-shift', kind: 'all-day', typeId: 'M2' }] };
  const shiftTypes = [{ ...initialTypes[0] }];
  const localStorage = new FakeLocalStorage({
    [STORAGE_KEY]: JSON.stringify({ shifts, shiftTypes, _revision: 7 })
  });
  const fixture = { indexedDB: undefined, localStorage };

  await withStorage(fixture, async ({ createInitialState, loadState, saveState }) => {
    const state = createInitialState();
    const loaded = await loadState(state);

    assert.equal(loaded.backend, 'localStorage');
    assert.equal(loaded.revision, 7);
    assert.deepEqual(state.shifts, shifts);
    assert.deepEqual(state.shiftTypes, shiftTypes);

    state.shifts = { '2026-06-06': [{ id: 'updated-shift', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '16:00' }] };
    state.shiftTypes = [{ ...state.shiftTypes[0], description: 'Tipologia aggiornata' }];
    const saved = await saveState(state);

    assert.equal(saved.ok, true);
    assert.equal(saved.backend, 'localStorage');
    assert.equal(saved.revision, 8);

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY));
    assert.deepEqual(persisted.shifts, state.shifts);
    assert.deepEqual(persisted.shiftTypes, state.shiftTypes);
    assert.equal(persisted._revision, 8);
  });
});

test('ripristina in IndexedDB lo snapshot LocalStorage con revisione superiore', async () => {
  const databaseShifts = { '2026-06-08': [{ id: 'database-old', kind: 'all-day', typeId: 'M2' }] };
  const databaseTypes = [{ ...initialTypes[0], description: 'Tipo IndexedDB precedente' }];
  const legacyShifts = { '2026-06-09': [{ id: 'legacy-new', kind: 'all-day', typeId: 'N' }] };
  const legacyTypes = [{ ...initialTypes[1], description: 'Tipo LocalStorage recente' }];
  const legacySerialized = JSON.stringify({ shifts: legacyShifts, shiftTypes: legacyTypes, _revision: 9 });
  const fixture = fixtureWithSnapshot({ shifts: databaseShifts, shiftTypes: databaseTypes, revision: 6 });
  fixture.localStorage = new FakeLocalStorage({ [STORAGE_KEY]: legacySerialized });

  await withStorage(fixture, async ({ createInitialState, loadState }, activeFixture) => {
    const state = createInitialState();
    const result = await loadState(state);

    assert.equal(result.backend, 'indexedDB');
    assert.equal(result.migrated, true);
    assert.equal(result.revision, 9);
    assert.deepEqual(state.shifts, legacyShifts);
    assert.deepEqual(state.shiftTypes, legacyTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), legacyShifts);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), legacyTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 9 });
    assert.equal(activeFixture.localStorage.getItem(STORAGE_KEY), legacySerialized);
  });
});

test('mantiene IndexedDB quando la copia LocalStorage completa ha revisione inferiore', async () => {
  const databaseShifts = { '2026-06-10': [{ id: 'database-current', kind: 'all-day', typeId: 'M2' }] };
  const databaseTypes = [{ ...initialTypes[0], description: 'Tipo IndexedDB corrente' }];
  const legacyShifts = { '2026-06-11': [{ id: 'legacy-old', kind: 'all-day', typeId: 'N' }] };
  const legacyTypes = [{ ...initialTypes[1], description: 'Tipo LocalStorage precedente' }];
  const legacySerialized = JSON.stringify({ shifts: legacyShifts, shiftTypes: legacyTypes, _revision: 4 });
  const fixture = fixtureWithSnapshot({ shifts: databaseShifts, shiftTypes: databaseTypes, revision: 7 });
  fixture.localStorage = new FakeLocalStorage({ [STORAGE_KEY]: legacySerialized });

  await withStorage(fixture, async ({ createInitialState, loadState }, activeFixture) => {
    const state = createInitialState();
    const result = await loadState(state);

    assert.equal(result.backend, 'indexedDB');
    assert.equal(result.revision, 7);
    assert.deepEqual(state.shifts, databaseShifts);
    assert.deepEqual(state.shiftTypes, databaseTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), databaseShifts);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), databaseTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 7 });
    assert.equal(activeFixture.localStorage.getItem(STORAGE_KEY), legacySerialized);
  });
});

test('se il ripristino LocalStorage fallisce, recupera in memoria senza alterare le copie persistite', async () => {
  const databaseShifts = { '2026-06-12': [{ id: 'database-old', kind: 'all-day', typeId: 'M2' }] };
  const databaseTypes = [{ ...initialTypes[0], description: 'Tipo IndexedDB precedente' }];
  const legacyShifts = { '2026-06-13': [{ id: 'legacy-recovery', kind: 'all-day', typeId: 'N' }] };
  const legacyTypes = [{ ...initialTypes[1], description: 'Tipo LocalStorage da recuperare' }];
  const legacySerialized = JSON.stringify({ shifts: legacyShifts, shiftTypes: legacyTypes, _revision: 10 });
  const fixture = fixtureWithSnapshot({ shifts: databaseShifts, shiftTypes: databaseTypes, revision: 5 });
  fixture.localStorage = new FakeLocalStorage({ [STORAGE_KEY]: legacySerialized });
  fixture.indexedDB.failNextPut({
    storeName: SHIFT_TYPES_STORE,
    key: CURRENT_KEY,
    error: new Error('Errore put simulato durante il ripristino legacy.')
  });

  await withStorage(fixture, async ({ createInitialState, loadState }, activeFixture) => {
    const state = createInitialState();
    const result = await loadState(state);

    assert.equal(result.backend, 'localStorage');
    assert.equal(result.revision, 10);
    assert.match(result.warning, /put simulato durante il ripristino legacy/i);
    assert.deepEqual(state.shifts, legacyShifts);
    assert.deepEqual(state.shiftTypes, legacyTypes);
    assert.equal(activeFixture.localStorage.getItem(STORAGE_KEY), legacySerialized);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), databaseShifts);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), databaseTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 5 });
    assert.ok(activeFixture.indexedDB.lastAbort);
    assert.equal(activeFixture.indexedDB.lastAbort.stagedWriteCount, 1);
  });
});

test('errore getItem() prima del salvataggio: fallisce senza aprire IndexedDB o modificare i dati', async () => {
  const localStorage = new ReadFailingLocalStorage();
  const fixture = fixtureWithSnapshot({ shifts: initialShifts, shiftTypes: initialTypes, revision: 5 });
  fixture.localStorage = localStorage;

  await withStorage(fixture, async ({ createInitialState, loadState, saveState }, activeFixture) => {
    const state = createInitialState();
    await loadState(state);

    const beforeShifts = activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY);
    const beforeTypes = activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY);
    const beforeMetadata = activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY);
    const beforeLocalStorage = new Map(localStorage.values);
    let openCalls = 0;
    const originalOpen = activeFixture.indexedDB.open.bind(activeFixture.indexedDB);
    activeFixture.indexedDB.open = (...args) => {
      openCalls++;
      return originalOpen(...args);
    };

    state.shifts = { '2026-06-07': [{ id: 'unsaved', kind: 'all-day', typeId: 'M2' }] };
    state.shiftTypes = [{ ...state.shiftTypes[0], description: 'Non salvata' }];
    localStorage.failReads = true;
    const saved = await saveState(state);

    assert.equal(saved.ok, false);
    assert.equal(openCalls, 0, 'l’errore in readLegacyState deve interrompere il percorso prima dell’apertura IndexedDB');
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), beforeShifts);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), beforeTypes);
    assert.deepEqual(activeFixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), beforeMetadata);
    assert.deepEqual(localStorage.values, beforeLocalStorage);
  });
});

for (const [label, metadata] of [
  ['assente', undefined],
  ['non intera', { revision: 1.5 }],
  ['negativa', { revision: -4 }]
]) {
  test(`revisione IndexedDB ${label}: caricamento a zero e successivo salvataggio alla revisione 1`, async () => {
    const fixture = fixtureWithMetadata(metadata);
    await withStorage(fixture, async ({ createInitialState, loadState, saveState }) => {
      const state = createInitialState();
      const loaded = await loadState(state);

      assert.equal(loaded.revision, 0);
      assert.deepEqual(state.shifts, initialShifts);
      assert.deepEqual(state.shiftTypes, initialTypes);

      state.shifts = { '2026-06-04': [{ id: 'after-invalid-revision', kind: 'all-day', typeId: 'M2' }] };
      const saved = await saveState(state);

      assert.equal(saved.ok, true);
      assert.equal(saved.revision, 1);
      assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), state.shifts);
      assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), state.shiftTypes);
      assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: 1 });
    });
  });
}

test.after(() => {
  restoreGlobal('indexedDB', originalIndexedDB);
  restoreGlobal('localStorage', originalLocalStorage);
});
