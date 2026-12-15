import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/services/storage.js';
import {
  createActiveCalendarSaver,
  loadActiveCalendarIntoState,
  normalizeActiveCalendarShifts,
  reloadActiveCalendarState,
  switchActiveCalendar
} from '../src/services/active-calendar.js';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';

const DATABASE_NAME = 'turni-gloria';
const CALENDARS_STORE = 'calendars';
const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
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
    const url = new URL(`../src/services/storage.js?active-calendar-test=${++importSequence}`, import.meta.url);
    const storage = await import(url.href);
    await callback(storage, fixture);
  } finally {
    restoreGlobal('indexedDB', originalIndexedDB);
    restoreGlobal('localStorage', originalLocalStorage);
  }
}

function calendarResult({ id = 'local-default', revision = 0, shifts = {}, shiftTypes = [] } = {}) {
  return {
    ok: true,
    created: false,
    calendar: { id, name: 'Calendario locale', revision },
    revision,
    shifts,
    shiftTypes
  };
}

function reloadFixture({
  id = 'calendar-active', metadataId = id, name = 'Attivo', revision = 5, shifts = {}, shiftTypes = []
} = {}) {
  const indexedDB = new FakeIndexedDB();
  indexedDB.seed(DATABASE_NAME, {
    [CALENDARS_STORE]: {
      [id]: { id: metadataId, name, originId: '01234567-89ab-4cde-8f01-23456789abcd', createdAt: '2026-01-01', updatedAt: '2026-01-01', revision }
    },
    [SHIFTS_STORE]: { ['calendar:' + id]: shifts },
    [SHIFT_TYPES_STORE]: { ['calendar:' + id]: shiftTypes }
  }, 2);
  return { indexedDB, localStorage: new FakeLocalStorage() };
}

function stateBeforeReload() {
  const state = createInitialState();
  state.activeCalendarId = 'calendar-active';
  state.calendarRevision = 2;
  state.shifts = { '2026-08-01': [{ id: 'local-shift', kind: 'all-day', typeId: 'OLD' }] };
  state.shiftTypes = [{ id: 'OLD', code: 'OLD', description: 'Locale', color: '#123456' }];
  return state;
}

function stateBeforeSwitch() {
  const state = stateBeforeReload();
  state.activeCalendarName = 'Calendario A';
  state.calendarConflict = { calendarId: state.activeCalendarId, expectedRevision: state.calendarRevision };
  state.draft = { date: state.selectedKey, typeId: 'OLD' };
  return state;
}

test('il primo bootstrap trasferisce ID, revisione e dati nello stato condiviso', async () => {
  const state = createInitialState();
  const shifts = {};
  const shiftTypes = [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }];
  let calls = 0;

  const result = await loadActiveCalendarIntoState(state, async () => {
    calls++;
    return { ...calendarResult({ shifts, shiftTypes }), created: true };
  });

  assert.equal(calls, 1);
  assert.equal(result.created, true);
  assert.equal(state.activeCalendarId, 'local-default');
  assert.equal(state.calendarRevision, 0);
  assert.deepEqual(state.shifts, {});
  assert.deepEqual(state.shiftTypes, shiftTypes);
});

test('un avvio successivo trasferisce il calendario già esistente senza cambiare revisione', async () => {
  const state = createInitialState();
  const shifts = { '2026-08-03': [{ id: 'existing-shift', kind: 'all-day', typeId: 'M2' }] };
  const shiftTypes = [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }];
  const result = await loadActiveCalendarIntoState(state, async () =>
    calendarResult({ revision: 7, shifts, shiftTypes })
  );

  assert.equal(result.created, false);
  assert.equal(state.activeCalendarId, 'local-default');
  assert.equal(state.calendarRevision, 7);
  assert.deepEqual(state.shifts, shifts);
  assert.deepEqual(state.shiftTypes, shiftTypes);
});

test('un bootstrap fallito non inizializza parzialmente lo stato né permette di proseguire', async () => {
  const state = createInitialState();
  const before = structuredClone(state);
  const failure = new Error('IndexedDB non disponibile.');

  await assert.rejects(
    loadActiveCalendarIntoState(state, async () => ({ ok: false, error: failure })),
    error => error === failure
  );
  assert.deepEqual(state, before);
});

test('un risultato incompleto viene rifiutato prima di modificare lo stato', async () => {
  const state = createInitialState();
  const before = structuredClone(state);

  await assert.rejects(
    loadActiveCalendarIntoState(state, async () => ({
      ok: true,
      calendar: { id: 'local-default' },
      revision: 0,
      shifts: {},
      shiftTypes: null
    })),
    /stato valido e completo/
  );
  assert.deepEqual(state, before);
});

test('rifiuta mappe turni che non sono oggetti semplici senza assegnare campi parziali', async () => {
  const invalidMaps = [
    ['Date', new Date()],
    ['Map', new Map()],
    ['Set', new Set()],
    ['array', []],
    ['null', null],
    ['stringa', 'turno'],
    ['numero', 1],
    ['booleano', false]
  ];

  for (const [label, shifts] of invalidMaps) {
    const state = createInitialState();
    state.activeCalendarId = 'previous-calendar';
    state.calendarRevision = 12;
    state.shifts = { preserved: [{ id: 'preserved', kind: 'all-day', typeId: 'M2' }] };
    state.shiftTypes = [{ id: 'preserved-type', code: 'P', description: 'Preservata', color: '#123456' }];
    const before = structuredClone(state);

    await assert.rejects(
      loadActiveCalendarIntoState(state, async () => calendarResult({ shifts })),
      { message: 'Il calendario caricato non contiene uno stato valido e completo.' },
      label
    );
    assert.deepEqual(state, before, `lo stato è rimasto invariato per ${label}`);
  }
});

test('accetta mappe turni con prototipo Object e null', async () => {
  const ordinaryMap = { '2026-08-04': [] };
  const nullPrototypeMap = Object.assign(Object.create(null), { '2026-08-05': [] });

  for (const shifts of [ordinaryMap, nullPrototypeMap]) {
    const state = createInitialState();
    await loadActiveCalendarIntoState(state, async () => calendarResult({ shifts }));
    assert.strictEqual(state.shifts, shifts);
  }
});

test('il saver attivo usa ID e revisione correnti e aggiorna la revisione solo al successo', async () => {
  const state = createInitialState();
  state.activeCalendarId = 'calendar-active';
  state.calendarRevision = 4;
  const savedState = { shifts: {}, shiftTypes: [] };
  const calls = [];
  const saver = createActiveCalendarSaver(state, async (...args) => {
    calls.push(args);
    return { ok: true, backend: 'indexedDB', revision: 5 };
  });

  const success = await saver(savedState);
  assert.deepEqual(calls, [['calendar-active', savedState, 4]]);
  assert.equal(success.ok, true);
  assert.equal(success.status, 'saved');
  assert.equal(success.pending, false);
  assert.equal(state.calendarRevision, 5);

  const conflictSaver = createActiveCalendarSaver(state, async (...args) => {
    calls.push(args);
    return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
  });
  const conflict = await conflictSaver(savedState);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.status, 'conflict');
  assert.equal(conflict.pending, false);
  assert.equal(calls.at(-1)[0], 'calendar-active');
  assert.equal(calls.at(-1)[2], 5);
  assert.equal(state.calendarRevision, 5);
  assert.deepEqual(state.calendarConflict, { calendarId: 'calendar-active', expectedRevision: 5 });

  const blocked = await conflictSaver(savedState);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.conflict, false);
  assert.equal(blocked.pending, true);
  assert.equal(blocked.status, 'pending-realignment');
  assert.equal(calls.length, 2, 'il tentativo bloccato non invoca la persistenza');
  assert.equal(state.calendarRevision, 5);
});

test('errore ordinario e eccezione non attivano il blocco da conflitto', async () => {
  for (const fail of [
    () => ({ ok: false, conflict: false, error: new Error('Errore di scrittura.') }),
    () => { throw new Error('Eccezione di scrittura.'); }
  ]) {
    const state = createInitialState();
    state.activeCalendarId = 'calendar-active';
    state.calendarRevision = 3;
    const saver = createActiveCalendarSaver(state, async () => fail());

    const result = await saver(state);
    assert.equal(result.ok, false);
    assert.equal(result.conflict, false);
    assert.equal(result.pending, false);
    assert.equal(result.status, 'error');
    assert.equal(state.calendarRevision, 3);
    assert.equal(state.calendarConflict, undefined);
  }
});

test('il conflitto di un contesto non blocca un altro calendario indipendente', async () => {
  const firstState = createInitialState();
  firstState.activeCalendarId = 'calendar-one';
  firstState.calendarRevision = 2;
  const secondState = createInitialState();
  secondState.activeCalendarId = 'calendar-two';
  secondState.calendarRevision = 6;
  let firstCalls = 0;
  let secondCalls = 0;

  const firstSaver = createActiveCalendarSaver(firstState, async () => {
    firstCalls++;
    return { ok: false, conflict: true, error: new Error('Conflitto.') };
  });
  const secondSaver = createActiveCalendarSaver(secondState, async (id, _snapshot, expectedRevision) => {
    secondCalls++;
    assert.equal(id, 'calendar-two');
    assert.equal(expectedRevision, 6);
    return { ok: true, backend: 'indexedDB', revision: 7 };
  });

  assert.equal((await firstSaver(firstState)).status, 'conflict');
  assert.equal((await firstSaver(firstState)).status, 'pending-realignment');
  const secondResult = await secondSaver(secondState);
  assert.equal(secondResult.status, 'saved');
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 1);
  assert.equal(firstState.calendarRevision, 2);
  assert.equal(secondState.calendarRevision, 7);
  assert.equal(firstState.calendarConflict.calendarId, 'calendar-one');
  assert.equal(secondState.calendarConflict, undefined);
});

test('normalizzazione invariata non salva e conserva la revisione', async () => {
  const state = createInitialState();
  state.activeCalendarId = 'calendar-active';
  state.calendarRevision = 3;
  state.shifts = { '2026-08-06': [{ id: 'canonical', kind: 'all-day', typeId: 'M2' }] };
  let saveCalls = 0;

  const result = await normalizeActiveCalendarShifts(state, async () => {
    saveCalls++;
    return { ok: true, revision: 4 };
  });

  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
  assert.equal(saveCalls, 0);
  assert.equal(state.calendarRevision, 3);
});

test('normalizzazione modificante salva su IndexedDB del calendario attivo e aggiorna la revisione', async () => {
  const fixture = { indexedDB: new FakeIndexedDB(), localStorage: new FakeLocalStorage() };
  fixture.localStorage.setItem('gloriaCalendarData', 'legacy-backup-unchanged');

  await withStorage(fixture, async ({ createCalendar, loadCalendarState }) => {
    const created = await createCalendar({
      id: 'calendar-active',
      name: 'Attivo',
      shifts: {},
      shiftTypes: [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }]
    });
    assert.equal(created.ok, true);

    const state = createInitialState();
    await loadActiveCalendarIntoState(state, async () => ({
      ok: true,
      created: false,
      calendar: created.calendar,
      revision: 0,
      shifts: {},
      shiftTypes: [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }]
    }));
    const saver = createActiveCalendarSaver(state);
    state.shifts = { '2026-08-07': 'M2' };

    const result = await normalizeActiveCalendarShifts(state, saver);
    assert.equal(result.ok, true);
    assert.equal(result.changed, true);
    assert.equal(state.calendarRevision, 1);
    const persisted = await loadCalendarState('calendar-active');
    assert.deepEqual(persisted.shifts, state.shifts);
    assert.equal(persisted.revision, 1);
    assert.equal(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'current'), undefined);
    assert.equal(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, 'current'), undefined);
    assert.equal(fixture.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'calendar-active').revision, 1);
    assert.equal(fixture.localStorage.getItem('gloriaCalendarData'), 'legacy-backup-unchanged');
  });
});

test('conflitto o errore di salvataggio ripristina i turni e non avanza la revisione', async () => {
  for (const failure of [
    { ok: false, conflict: true, error: new Error('Conflitto.') },
    new Error('Errore di storage.')
  ]) {
    const state = createInitialState();
    state.activeCalendarId = 'calendar-active';
    state.calendarRevision = 2;
    state.shifts = { '2026-08-08': 'M2' };
    const originalShifts = structuredClone(state.shifts);
    const saver = createActiveCalendarSaver(state, async () => {
      if (failure instanceof Error) throw failure;
      return failure;
    });

    const result = await normalizeActiveCalendarShifts(state, saver);
    assert.equal(result.ok, false);
    assert.equal(result.stage, 'save');
    assert.deepEqual(state.shifts, originalShifts);
    assert.equal(state.calendarRevision, 2);
  }
});

test('ricarica lo snapshot attivo e aggiorna turni, tipologie e revisione senza cambiare ID', async () => {
  const shifts = { '2026-08-09': [{ id: 'latest-shift', kind: 'all-day', typeId: 'NEW' }] };
  const shiftTypes = [{ id: 'NEW', code: 'NEW', description: 'Aggiornata', color: '#abcdef' }];
  const fixture = reloadFixture({ shifts, shiftTypes, revision: 8 });
  fixture.localStorage.setItem('gloriaCalendarData', 'legacy-unchanged');
  fixture.indexedDB.failNextPut({ storeName: SHIFTS_STORE, key: 'calendar:calendar-active' });

  await withStorage(fixture, async () => {
    const state = stateBeforeReload();
    state.calendarConflict = { calendarId: 'calendar-active', expectedRevision: 2 };
    const result = await reloadActiveCalendarState(state);

    assert.equal(result.revision, 8);
    assert.equal(state.activeCalendarId, 'calendar-active');
    assert.equal(state.calendarRevision, 8);
    assert.deepEqual(state.shifts, shifts);
    assert.deepEqual(state.shiftTypes, shiftTypes);
    assert.equal(state.calendarConflict, null);
    assert.equal(fixture.indexedDB.putFailures.length, 1, 'nessuna put è stata eseguita');
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:calendar-active'), shifts);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFT_TYPES_STORE, 'calendar:calendar-active'), shiftTypes);
    assert.equal(fixture.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'calendar-active').revision, 8);
    assert.equal(fixture.localStorage.getItem('gloriaCalendarData'), 'legacy-unchanged');
  });
});

test('un salvataggio esplicito dopo il riallineamento usa la revisione appena caricata', async () => {
  const fixture = reloadFixture({ revision: 11 });
  await withStorage(fixture, async ({ saveCalendarState }) => {
    const state = stateBeforeReload();
    state.calendarConflict = { calendarId: 'calendar-active', expectedRevision: 2 };
    await reloadActiveCalendarState(state);
    assert.equal(state.calendarRevision, 11);
    assert.equal(state.calendarConflict, null);

    const saver = createActiveCalendarSaver(state, saveCalendarState);
    const saveResult = await saver({
      shifts: { '2026-08-10': [{ id: 'reapplied', kind: 'all-day', typeId: 'M2' }] },
      shiftTypes: [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }]
    });
    assert.equal(saveResult.status, 'saved');
    assert.equal(saveResult.revision, 12);
    assert.equal(state.calendarRevision, 12);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, CALENDARS_STORE, 'calendar-active').revision, 12);
  });
});

test('rifiuta un ID metadata non corrispondente senza modificare alcun campo dello stato', async () => {
  const fixture = reloadFixture({ metadataId: 'another-calendar' });
  await withStorage(fixture, async () => {
    const state = stateBeforeReload();
    const before = structuredClone(state);
    await assert.rejects(reloadActiveCalendarState(state), /stato valido e completo/);
    assert.deepEqual(state, before);
  });
});

test('rifiuta revisioni raw non valide o discordanti senza modificare lo stato', async () => {
  for (const revision of [-1, 1.5, '5', Number.MAX_SAFE_INTEGER + 1]) {
    const fixture = reloadFixture({ revision });
    await withStorage(fixture, async () => {
      const state = stateBeforeReload();
      const before = structuredClone(state);
      await assert.rejects(reloadActiveCalendarState(state), /stato valido e completo/);
      assert.deepEqual(state, before, `stato invariato con revisione ${String(revision)}`);
    });
  }
});

test('una ricarica fallita conserva lo stato e il blocco di conflitto', async () => {
  const fixture = reloadFixture({ revision: -1 });
  await withStorage(fixture, async () => {
    const state = stateBeforeReload();
    state.calendarConflict = { calendarId: 'calendar-active', expectedRevision: 2 };
    const before = structuredClone(state);
    await assert.rejects(reloadActiveCalendarState(state), /stato valido e completo/);
    assert.deepEqual(state, before);
  });
});

test('rifiuta ogni shifts che non sia una mappa semplice senza modifiche parziali', async () => {
  const invalidMaps = [
    ['Date', new Date()],
    ['Map', new Map()],
    ['Set', new Set()],
    ['array', []],
    ['null', null],
    ['stringa', 'turno'],
    ['numero', 7],
    ['booleano', false]
  ];

  for (const [label, shifts] of invalidMaps) {
    const fixture = reloadFixture({ shifts });
    await withStorage(fixture, async () => {
      const state = stateBeforeReload();
      const before = structuredClone(state);
      await assert.rejects(reloadActiveCalendarState(state), /stato valido e completo/, label);
      assert.deepEqual(state, before, `stato invariato per ${label}`);
    });
  }
});

test('rifiuta shiftTypes non array e conserva integralmente lo stato precedente', async () => {
  const fixture = reloadFixture({ shiftTypes: { id: 'not-an-array' } });
  await withStorage(fixture, async () => {
    const state = stateBeforeReload();
    const before = structuredClone(state);
    await assert.rejects(reloadActiveCalendarState(state));
    assert.deepEqual(state, before);
  });
});

test('un errore di lettura non modifica lo stato e non tenta scritture', async () => {
  const state = stateBeforeReload();
  const before = structuredClone(state);
  setGlobal('indexedDB', undefined);
  try {
    await assert.rejects(reloadActiveCalendarState(state), /IndexedDB non è disponibile/);
    assert.deepEqual(state, before);
  } finally {
    restoreGlobal('indexedDB', originalIndexedDB);
  }
});

test('il riallineamento rifiuta turni malformati e riparte solo con una nuova lettura esplicita', async () => {
  const date = '2026-12-01';
  const invalidCases = [
    { entry: null, error: /voce non valida/ },
    {
      entry: { id: 'bad-time', kind: 'timed', typeId: 'N', startTime: '24:00', endTime: '06:00' },
      error: /Orari assenti o non validi/
    }
  ];
  const shiftTypes = [{ id: 'N', code: 'N', description: 'Notte', color: '#7776b5', archived: true }];
  const validShifts = {
    [date]: [
      { id: 'historic-day', kind: 'all-day', typeId: 'N' },
      { id: 'historic-night', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' }
    ]
  };

  for (const { entry, error } of invalidCases) {
    const invalidShifts = { [date]: [entry] };
    const fixture = reloadFixture({ shifts: invalidShifts, shiftTypes });
    const database = fixture.indexedDB.databasesByName.get(DATABASE_NAME);
    const transaction = database.transaction.bind(database);
    const modes = [];
    database.transaction = (stores, mode) => {
      modes.push(mode);
      return transaction(stores, mode);
    };
    fixture.localStorage.setItem('gloriaCalendarData', 'legacy-unchanged');

    await withStorage(fixture, async ({ saveCalendarState }) => {
      const state = stateBeforeSwitch();
      const id = state.activeCalendarId;
      const before = structuredClone(state);
      const references = { ...state };
      await assert.rejects(reloadActiveCalendarState(state), error);
      assert.deepEqual(state, before);
      for (const [key, value] of Object.entries(references)) assert.strictEqual(state[key], value);
      assert.deepEqual(modes, ['readonly']);
      assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:' + id), invalidShifts);

      // Simulate a valid snapshot saved by another context before the explicit retry.
      const saved = await saveCalendarState(id, { shifts: validShifts, shiftTypes }, 5);
      assert.equal(saved.ok, true);
      const result = await reloadActiveCalendarState(state);
      assert.deepEqual(state, {
        ...before,
        shifts: validShifts,
        shiftTypes,
        calendarRevision: saved.revision,
        calendarConflict: null
      });
      assert.strictEqual(state.shifts, result.shifts);
      assert.deepEqual(modes, ['readonly', 'readwrite', 'readonly']);
      assert.equal(fixture.localStorage.getItem('gloriaCalendarData'), 'legacy-unchanged');
    });
  }
});

test('il bootstrap continua a lasciare la normalizzazione iniziale al percorso previsto', async () => {
  const date = '2026-12-01';
  const shifts = { [date]: 'M2' };
  const state = createInitialState();
  await loadActiveCalendarIntoState(state, async () => calendarResult({ shifts }));
  assert.strictEqual(state.shifts, shifts);

  let savedShifts;
  const result = await normalizeActiveCalendarShifts(state, async snapshot => {
    savedShifts = snapshot.shifts;
    return { ok: true };
  });
  assert.equal(result.changed, true);
  assert.deepEqual(savedShifts[date], [{ id: `legacy:${date}:0`, kind: 'all-day', typeId: 'M2' }]);
  assert.equal(shifts[date], 'M2');
});

test('il cambio A → B attiva lo snapshot completo dopo la lettura senza scrivere né trasferire il conflitto', async () => {
  const id = 'calendar-b';
  const name = 'Calendario B';
  const shifts = { '2026-08-03': [{ id: 'b-shift', kind: 'all-day', typeId: 'B' }] };
  const shiftTypes = [{ id: 'B', code: 'B', description: 'Turno B', color: '#123456' }];
  const fixture = reloadFixture({ id, name, revision: 9, shifts, shiftTypes });
  const database = fixture.indexedDB.databasesByName.get(DATABASE_NAME);
  const transaction = database.transaction.bind(database);
  const modes = [];
  database.transaction = (stores, mode) => {
    modes.push(mode);
    return transaction(stores, mode);
  };
  fixture.localStorage.setItem('gloriaCalendarData', 'legacy-unchanged');

  await withStorage(fixture, async () => {
    const state = stateBeforeSwitch();
    const before = structuredClone(state);
    const draft = state.draft;
    const gate = fixture.indexedDB.holdNextComplete();
    const switching = switchActiveCalendar(state, id);
    try {
      await Promise.race([gate.held, switching]);
      assert.deepEqual(state, before);
    } finally {
      gate.release();
    }

    const result = await switching;
    assert.equal(result.calendar.name, name);
    assert.deepEqual(state, {
      ...before,
      activeCalendarId: id,
      activeCalendarName: name,
      calendarRevision: 9,
      shifts,
      shiftTypes,
      calendarConflict: null
    });
    assert.strictEqual(state.draft, draft);
    assert.deepEqual(modes, ['readonly']);
    assert.equal(fixture.localStorage.getItem('gloriaCalendarData'), 'legacy-unchanged');
  });
});

test('il bootstrap e lo stesso saver funzionano con revisioni e dati isolati nel giro A → B → A', async () => {
  const fixture = { indexedDB: new FakeIndexedDB(), localStorage: new FakeLocalStorage() };
  await withStorage(fixture, async ({ createCalendar, loadCalendarState }) => {
    const state = createInitialState();
    await loadActiveCalendarIntoState(state);
    const idA = state.activeCalendarId;
    const saver = createActiveCalendarSaver(state);
    const date = '2026-08-05';
    const shiftsA = { [date]: [{ id: 'a-shift', kind: 'all-day', typeId: 'M2' }] };
    const typesA = state.shiftTypes;
    assert.equal((await saver({ shifts: shiftsA, shiftTypes: typesA })).revision, 1);

    const idB = 'calendar-b';
    const typesB = [{ id: 'M2', code: 'M2', description: 'Personale', color: '#123456' }];
    assert.equal((await createCalendar({ id: idB, name: 'Personale', shiftTypes: typesB })).ok, true);
    await switchActiveCalendar(state, idB);
    assert.equal(state.calendarRevision, 0);
    assert.deepEqual(state.shifts, {});
    assert.deepEqual(state.shiftTypes, typesB);

    const shiftsB = { [date]: [{ id: 'b-shift', kind: 'all-day', typeId: 'M2' }] };
    assert.equal((await saver({ shifts: shiftsB, shiftTypes: typesB })).revision, 1);
    assert.equal((await saver({ shifts: shiftsB, shiftTypes: typesB })).revision, 2);

    await switchActiveCalendar(state, idA);
    assert.equal(state.activeCalendarId, idA);
    assert.equal(state.activeCalendarName, 'Calendario locale');
    assert.equal(state.calendarRevision, 1);
    assert.deepEqual(state.shifts, shiftsA);
    assert.deepEqual(state.shiftTypes, typesA);
    const persistedB = await loadCalendarState(idB);
    assert.equal(persistedB.revision, 2);
    assert.deepEqual(persistedB.shifts, shiftsB);
    assert.deepEqual(persistedB.shiftTypes, typesB);
  });
});

test('un calendario inesistente o un ID non valido lasciano invariato tutto lo stato', async () => {
  await withStorage(reloadFixture(), async () => {
    const state = stateBeforeSwitch();
    const before = structuredClone(state);
    await assert.rejects(switchActiveCalendar(state, 'missing-calendar'), /non è disponibile/);
    assert.deepEqual(state, before);
    await assert.rejects(switchActiveCalendar(state, '  '), /identificativo/i);
    assert.deepEqual(state, before);
  });
});

test('il cambio propaga un errore di lettura, conserva lo stato e non ritenta', async () => {
  const id = 'calendar-b';
  const fixture = reloadFixture({ id });
  const database = fixture.indexedDB.databasesByName.get(DATABASE_NAME);
  const error = new Error('Lettura fallita.');
  const modes = [];
  database.transaction = (_stores, mode) => {
    modes.push(mode);
    throw error;
  };

  await withStorage(fixture, async () => {
    const state = stateBeforeSwitch();
    const before = structuredClone(state);
    const references = { ...state };
    await assert.rejects(switchActiveCalendar(state, id), failure => failure === error);
    assert.deepEqual(state, before);
    for (const [key, value] of Object.entries(references)) assert.strictEqual(state[key], value);
    assert.deepEqual(modes, ['readonly']);
  });
});

test('il cambio rifiuta metadati, revisioni e dati dello snapshot non validi senza modifiche parziali', async () => {
  const id = 'calendar-b';
  const invalidSnapshots = [
    { options: { metadataId: 'wrong-id' }, error: /stato valido e completo/ },
    { options: { name: '  ' }, error: /nome valido/ },
    { options: { name: null }, error: /nome valido/ },
    { options: { revision: -1 }, error: /stato valido e completo/ },
    { options: { revision: '5' }, error: /stato valido e completo/ },
    { options: { shifts: [] }, error: /stato valido e completo/ },
    { options: { shiftTypes: {} }, error: /Snapshot incompleto/ }
  ];

  for (const { options, error } of invalidSnapshots) {
    await withStorage(reloadFixture({ id, ...options }), async () => {
      const state = stateBeforeSwitch();
      const before = structuredClone(state);
      await assert.rejects(switchActiveCalendar(state, id), error);
      assert.deepEqual(state, before);
    });
  }
});

test('il cambio rifiuta giornate e turni malformati senza modificare lo stato né scrivere', async () => {
  const id = 'calendar-b';
  const date = '2026-12-01';
  const allDay = { id: 'day', kind: 'all-day', typeId: 'M2' };
  const timed = { id: 'night', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' };
  const cases = [
    ['turno nullo dopo un turno valido', { [date]: [allDay, null] }],
    ['turno primitivo', { [date]: ['M2'] }],
    ['ID mancante', { [date]: [{ ...allDay, id: undefined }] }],
    ['ID vuoto', { [date]: [{ ...allDay, id: ' ' }] }],
    ['ID non testuale', { [date]: [{ ...allDay, id: 1 }] }],
    ['ID duplicato tra giornate', { [date]: [allDay], '2026-12-02': [allDay] }],
    ['kind non supportato', { [date]: [{ ...allDay, kind: 'weekly' }] }],
    ['typeId assente', { [date]: [{ ...allDay, typeId: undefined }] }],
    ['typeId vuoto', { [date]: [{ ...allDay, typeId: ' ' }] }],
    ['giornata non rappresentata da un array', { [date]: allDay }],
    ['formato della data non valido', { '2026-12-1': [allDay] }],
    ['giornata vuota con data impossibile', { '2026-02-29': [] }],
    ['orario in un turno giornaliero', { [date]: [{ ...allDay, startTime: '08:00' }] }],
    ['endDate in un turno giornaliero', { [date]: [{ ...allDay, endDate: '2026-12-02' }] }],
    ['orario fuori intervallo', { [date]: [{ ...timed, startTime: '24:00' }] }],
    ['orario non testuale', { [date]: [{ ...timed, endTime: ['06:00'] }] }],
    ['orario finale assente', { [date]: [{ ...timed, endTime: undefined }] }],
    ['durata nulla', { [date]: [{ ...timed, endTime: '22:00' }] }],
    ['endDate impossibile', { [date]: [{ ...timed, endDate: '2026-12-32' }] }],
    ['fine del notturno nella stessa data', { [date]: [{ ...timed, endDate: date }] }],
    ['fine precedente alla data iniziale', { [date]: [{ ...timed, endDate: '2026-11-30' }] }],
    ['durata superiore a un giorno', { [date]: [{ ...timed, endDate: '2026-12-03' }] }]
  ];

  for (const [label, shifts] of cases) {
    const fixture = reloadFixture({ id, shifts });
    const database = fixture.indexedDB.databasesByName.get(DATABASE_NAME);
    const transaction = database.transaction.bind(database);
    const modes = [];
    database.transaction = (stores, mode) => {
      modes.push(mode);
      return transaction(stores, mode);
    };

    await withStorage(fixture, async () => {
      const state = stateBeforeSwitch();
      const before = structuredClone(state);
      const references = { ...state };
      await assert.rejects(switchActiveCalendar(state, id), /Giornata|Turno/, label);
      assert.deepEqual(state, before, label);
      for (const [key, value] of Object.entries(references)) assert.strictEqual(state[key], value, label);
      assert.deepEqual(modes, ['readonly'], label);
      assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:' + id), shifts, label);
    });
  }
});

test('il cambio conserva senza normalizzare turni storici sovrapposti e tipologie archiviate', async () => {
  const id = 'calendar-b';
  const date = '2026-12-01';
  const shifts = {
    [date]: [
      { id: 'historic-day', kind: 'all-day', typeId: 'N' },
      { id: 'historic-night', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' }
    ]
  };
  const shiftTypes = [{ id: 'N', code: 'N', description: 'Notte', color: '#7776b5', archived: true }];
  const fixture = reloadFixture({ id, shifts, shiftTypes });
  const state = stateBeforeSwitch();

  await withStorage(fixture, async () => {
    const result = await switchActiveCalendar(state, id);
    assert.deepEqual(state.shifts, shifts);
    assert.deepEqual(state.shiftTypes, shiftTypes);
    assert.strictEqual(state.shifts, result.shifts);
    assert.equal(state.calendarRevision, 5);
    assert.deepEqual(fixture.indexedDB.read(DATABASE_NAME, SHIFTS_STORE, 'calendar:' + id), shifts);
  });
});
