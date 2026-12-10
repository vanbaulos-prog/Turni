import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';

const DATABASE_NAME = 'turni-gloria';
const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
const CURRENT_KEY = 'current';
const META_KEY = '__turni_persistence_meta__';
let importSequence = 0;

const originalIndexedDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

class FailingLocalStorage extends FakeLocalStorage {
  setCalls = 0;

  setItem() {
    this.setCalls++;
    throw new Error('Errore LocalStorage simulato per impedire il fallback.');
  }
}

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

function createFixture() {
  const shifts = {
    '2026-06-01': [{ id: 'saved-1', kind: 'all-day', typeId: 'M2' }]
  };
  const shiftTypes = [
    { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
    { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' }
  ];
  const revision = 12;
  const indexedDB = new FakeIndexedDB();
  indexedDB.seed(DATABASE_NAME, {
    [SHIFTS_STORE]: { [CURRENT_KEY]: shifts },
    [SHIFT_TYPES_STORE]: {
      [CURRENT_KEY]: shiftTypes,
      [META_KEY]: { revision }
    }
  });
  return {
    indexedDB,
    localStorage: new FailingLocalStorage(),
    original: { shifts, shiftTypes, revision }
  };
}

async function runFailedSave({ fault }) {
  const fixture = createFixture();
  setGlobal('indexedDB', fixture.indexedDB);
  setGlobal('localStorage', fixture.localStorage);

  try {
    const url = new URL(`../src/services/storage.js?storage-error-test=${++importSequence}`, import.meta.url);
    const { createInitialState, loadState, saveState } = await import(url.href);
    const state = createInitialState();
    await loadState(state);

    state.shifts = {
      ...state.shifts,
      '2026-06-02': [{ id: 'new-shift', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00', endDate: '2026-06-03' }]
    };
    state.shiftTypes = [{ ...state.shiftTypes[0], description: 'Descrizione modificata' }, ...state.shiftTypes.slice(1)];

    fault(fixture.indexedDB);
    const result = await saveState(state);

    assert.equal(result.ok, false, 'saveState non deve segnalare successo dopo il fallimento IndexedDB e del fallback');
    assert.match(result.error.message, /non riuscito/i);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), fixture.original.shifts);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), fixture.original.shiftTypes);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: fixture.original.revision });
    assert.ok(fixture.localStorage.setCalls > 0, 'il fallback LocalStorage deve essere stato tentato e fallire');
  } finally {
    restoreGlobal('indexedDB', originalIndexedDB);
    restoreGlobal('localStorage', originalLocalStorage);
  }
  return fixture;
}

for (const [label, target, expectedStagedWrites] of [
  ['turni', { storeName: SHIFTS_STORE, key: CURRENT_KEY }, 0],
  ['tipologie', { storeName: SHIFT_TYPES_STORE, key: CURRENT_KEY }, 1],
  ['revisione', { storeName: SHIFT_TYPES_STORE, key: META_KEY }, 2]
]) {
  test(`put() fallita su ${label}: nessuna scrittura parziale e revisione invariata`, async () => {
    const fixture = await runFailedSave({
      fault: indexedDB => indexedDB.failNextPut({
        ...target,
        error: new Error(`Errore put simulato su ${label}.`)
      })
    });
    assert.ok(fixture.indexedDB.lastAbort);
    assert.equal(fixture.indexedDB.lastAbort.stagedWriteCount, expectedStagedWrites);
  });
}

test('abort esplicito dopo una put accodata scarta tutte le scritture pendenti', async () => {
  const fixture = await runFailedSave({
    fault: indexedDB => indexedDB.abortAfterPut({ storeName: SHIFTS_STORE, key: CURRENT_KEY })
  });

  assert.ok(fixture.indexedDB.lastAbort);
  assert.equal(fixture.indexedDB.lastAbort.stagedWriteCount, 1);
  assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, CURRENT_KEY), fixture.original.shifts);
  assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, CURRENT_KEY), fixture.original.shiftTypes);
  assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, META_KEY), { revision: fixture.original.revision });
});

test.after(() => {
  restoreGlobal('indexedDB', originalIndexedDB);
  restoreGlobal('localStorage', originalLocalStorage);
});
