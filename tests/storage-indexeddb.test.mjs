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

test.after(() => {
  restoreGlobal('indexedDB', originalIndexedDB);
  restoreGlobal('localStorage', originalLocalStorage);
});
