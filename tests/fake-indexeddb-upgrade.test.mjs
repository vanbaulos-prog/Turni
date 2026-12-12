import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB } from './fake-indexeddb.mjs';

const DATABASE_NAME = 'turni-upgrade-test';

function open(indexedDB, name, version, onUpgrade) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = event => onUpgrade?.(event);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

test('upgrade v1 → v2 conserva store e dati preesistenti e crea il nuovo store', async () => {
  const indexedDB = new FakeIndexedDB();
  const shifts = { '2026-06-01': [{ id: 'legacy-shift', kind: 'all-day', typeId: 'M2' }] };
  const types = [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }];
  const database = indexedDB.seed(DATABASE_NAME, {
    turni: { current: shifts },
    tipologieTurno: { current: types, __turni_persistence_meta__: { revision: 8 } }
  }, 1);
  let upgradeCalls = 0;

  const upgraded = await open(indexedDB, DATABASE_NAME, 2, event => {
    upgradeCalls++;
    assert.equal(event.oldVersion, 1);
    assert.equal(event.newVersion, 2);
    assert.equal(event.target.transaction.mode, 'versionchange');
    assert.equal(event.target.result.version, 2, 'la nuova versione è visibile durante l’upgrade');
    assert.equal(event.target.result.objectStoreNames.contains('turni'), true);
    assert.equal(event.target.result.objectStoreNames.contains('tipologieTurno'), true);
    event.target.result.createObjectStore('calendars');
  });

  assert.equal(upgraded, database);
  assert.equal(upgraded.version, 2);
  assert.equal(upgradeCalls, 1);
  assert.equal(upgraded.objectStoreNames.contains('calendars'), true);
  assert.deepEqual(indexedDB.read(DATABASE_NAME, 'turni', 'current'), shifts);
  assert.deepEqual(indexedDB.read(DATABASE_NAME, 'tipologieTurno', 'current'), types);
  assert.deepEqual(indexedDB.read(DATABASE_NAME, 'tipologieTurno', '__turni_persistence_meta__'), { revision: 8 });
});

test('riaprire la versione aggiornata non ripete onupgradeneeded', async () => {
  const indexedDB = new FakeIndexedDB();
  indexedDB.seed(DATABASE_NAME, { turni: { current: {} }, tipologieTurno: { current: [] } }, 1);
  let upgradeCalls = 0;

  await open(indexedDB, DATABASE_NAME, 2, event => {
    upgradeCalls++;
    event.target.result.createObjectStore('calendars');
  });
  const reopened = await open(indexedDB, DATABASE_NAME, 2, () => { upgradeCalls++; });

  assert.equal(reopened.version, 2);
  assert.equal(upgradeCalls, 1);
  assert.equal(reopened.objectStoreNames.contains('calendars'), true);
});

test('un upgrade abortito non aggiorna la versione né conserva i nuovi store', async () => {
  const indexedDB = new FakeIndexedDB();
  const shifts = { '2026-06-02': [{ id: 'keep-me', kind: 'all-day', typeId: 'N' }] };
  const types = [{ id: 'N', code: 'N', description: 'Notte', color: '#7776b5' }];
  const database = indexedDB.seed(DATABASE_NAME, {
    turni: { current: shifts },
    tipologieTurno: { current: types, __turni_persistence_meta__: { revision: 4 } }
  }, 1);
  let successCalls = 0;
  let upgradeError;

  await new Promise(resolve => {
    const request = indexedDB.open(DATABASE_NAME, 2);
    request.onupgradeneeded = event => {
      assert.equal(event.target.result.version, 2, 'la nuova versione è visibile durante l’upgrade abortito');
      event.target.result.createObjectStore('calendars');
      event.target.transaction.abort(new Error('Upgrade non completato.'));
    };
    request.onsuccess = () => {
      successCalls++;
      resolve();
    };
    request.onerror = () => {
      upgradeError = request.error;
      resolve();
    };
  });

  assert.equal(successCalls, 0);
  assert.match(upgradeError.message, /Upgrade non completato/);
  assert.equal(database.version, 1);
  assert.equal(database.objectStoreNames.contains('calendars'), false);
  assert.deepEqual(indexedDB.read(DATABASE_NAME, 'turni', 'current'), shifts);
  assert.deepEqual(indexedDB.read(DATABASE_NAME, 'tipologieTurno', 'current'), types);
  assert.deepEqual(indexedDB.read(DATABASE_NAME, 'tipologieTurno', '__turni_persistence_meta__'), { revision: 4 });
});
