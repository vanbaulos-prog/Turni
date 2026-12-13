import test from 'node:test';
import assert from 'node:assert/strict';
import { readLastActiveCalendarId, saveLastActiveCalendarId } from '../src/services/calendar-preferences.js';
import { FakeLocalStorage } from './fake-indexeddb.mjs';

const calendarKey = 'turni:lastActiveCalendarId';
const themeKey = 'gloriaCalendarTheme';

function replaceGlobal(t, name, descriptor) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { ...descriptor, configurable: true });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

test('la lettura restituisce null per preferenze assenti, vuote o di soli spazi', t => {
  const storage = new FakeLocalStorage();
  replaceGlobal(t, 'localStorage', { value: storage });

  assert.equal(readLastActiveCalendarId(), null);
  for (const value of ['', ' \t\n ']) {
    storage.setItem(calendarKey, value);
    assert.equal(readLastActiveCalendarId(), null);
  }
});

test('la lettura conserva l’ID esatto e osserva le modifiche successive', t => {
  const storage = new FakeLocalStorage({ [calendarKey]: '  calendario A  ' });
  replaceGlobal(t, 'localStorage', { value: storage });

  assert.equal(readLastActiveCalendarId(), '  calendario A  ');
  storage.setItem(calendarKey, 'calendario-b');
  assert.equal(readLastActiveCalendarId(), 'calendario-b');
});

test('LocalStorage non disponibile produce una lettura assente e una scrittura fallita', t => {
  replaceGlobal(t, 'localStorage', { value: undefined });

  assert.equal(readLastActiveCalendarId(), null);
  const result = saveLastActiveCalendarId('calendario-a');
  assert.equal(result.ok, false);
  assert.ok(result.error instanceof Error);
});

test('un errore di accesso a LocalStorage non viene propagato', async t => {
  const error = new Error('Accesso a LocalStorage negato');
  const access = t.mock.fn(() => { throw error; });
  replaceGlobal(t, 'localStorage', { get: access });

  const freshModule = await import('../src/services/calendar-preferences.js?no-access-at-import');
  assert.equal(access.mock.callCount(), 0);
  assert.equal(freshModule.readLastActiveCalendarId(), null);
  assert.deepEqual(freshModule.saveLastActiveCalendarId('calendario-a'), { ok: false, error });
  assert.equal(access.mock.callCount(), 2);
});

test('un errore di getItem non provoca una scrittura né un retry', t => {
  const error = new Error('Preferenza illeggibile');
  const getItem = t.mock.fn(() => { throw error; });
  const setItem = t.mock.fn();
  replaceGlobal(t, 'localStorage', { value: { getItem, setItem } });

  assert.equal(readLastActiveCalendarId(), null);
  assert.deepEqual(saveLastActiveCalendarId('calendario-a'), { ok: false, error });
  assert.equal(getItem.mock.callCount(), 2);
  assert.equal(setItem.mock.callCount(), 0);
});

test('salva solo l’ID e salta setItem quando il valore è già identico', t => {
  const storage = new FakeLocalStorage({ [themeKey]: 'dark' });
  const setItem = t.mock.method(storage, 'setItem');
  replaceGlobal(t, 'localStorage', { value: storage });
  const getIndexedDB = t.mock.fn(() => { throw new Error('IndexedDB non deve essere usato'); });
  replaceGlobal(t, 'indexedDB', { get: getIndexedDB });

  assert.deepEqual(saveLastActiveCalendarId('calendario-a'), { ok: true, changed: true });
  assert.deepEqual(saveLastActiveCalendarId('calendario-a'), { ok: true, changed: false });
  assert.equal(readLastActiveCalendarId(), 'calendario-a');
  assert.deepEqual(setItem.mock.calls.map(call => call.arguments), [[calendarKey, 'calendario-a']]);
  assert.deepEqual(Object.fromEntries(storage.values), { [themeKey]: 'dark', [calendarKey]: 'calendario-a' });
  assert.equal(getIndexedDB.mock.callCount(), 0);
});

test('un errore di setItem conserva il valore precedente e non viene ritentato', t => {
  const storage = new FakeLocalStorage({ [calendarKey]: 'calendario-a' });
  const error = new Error('Scrittura rifiutata');
  const setItem = t.mock.method(storage, 'setItem', () => { throw error; });
  replaceGlobal(t, 'localStorage', { value: storage });

  assert.deepEqual(saveLastActiveCalendarId('calendario-b'), { ok: false, error });
  assert.equal(setItem.mock.callCount(), 1);
  assert.equal(readLastActiveCalendarId(), 'calendario-a');
});

test('gli ID invalidi vengono rifiutati prima di accedere alla persistenza', t => {
  const access = t.mock.fn();
  replaceGlobal(t, 'localStorage', { get: access });

  for (const value of ['', ' \t ', null, undefined, 123, { id: 'calendario-a' }]) {
    const result = saveLastActiveCalendarId(value);
    assert.equal(result.ok, false);
    assert.ok(result.error instanceof TypeError);
  }
  assert.equal(access.mock.callCount(), 0);
});
