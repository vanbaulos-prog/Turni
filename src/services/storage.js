import { copyTypeRecords } from './type-utils.js';

export const STORAGE_KEY = 'gloriaCalendarData';
export const DATABASE_NAME = 'turni-gloria';
export const DATABASE_VERSION = 2;

const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
const CALENDARS_STORE = 'calendars';
const CURRENT_KEY = 'current';
const META_KEY = '__turni_persistence_meta__';
const CALENDAR_KEY_PREFIX = 'calendar:';
const DEFAULT_CALENDAR_ID = 'local-default';
const calendarNameCollator = new Intl.Collator('en', {
  usage: 'search',
  sensitivity: 'accent',
  ignorePunctuation: false
});
let calendarIdSequence = 0;

function validRevision(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

const initialTypes = [
  { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
  { id: 'M4', code: 'M4', description: 'Pomeriggio', color: '#8fc7f5' },
  { id: 'M4C', code: 'M4C', description: 'Pomeriggio corto', color: '#c5a5ed' },
  { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' },
  { id: 'RP', code: 'RP', description: 'Riposo', color: '#8bd5a5' }
];

export function createDefaultShiftTypes() {
  return copyTypeRecords(initialTypes);
}

const initialShifts = {
  '2026-12-01': 'M4', '2026-12-02': 'RP', '2026-12-03': 'RP',
  '2026-12-04': 'M4', '2026-12-05': 'RP', '2026-12-06': 'M2',
  '2026-12-07': 'M2', '2026-12-08': 'RP', '2026-12-09': 'M2',
  '2026-12-10': 'M4', '2026-12-11': 'M4', '2026-12-12': 'RP',
  '2026-12-13': 'M4C', '2026-12-14': 'N', '2026-12-15': 'N',
  '2026-12-16': 'RP', '2026-12-17': 'RP', '2026-12-18': 'M4',
  '2026-12-19': 'M4', '2026-12-20': 'RP', '2026-12-21': 'M4',
  '2026-12-22': 'M2', '2026-12-23': 'M2', '2026-12-24': 'M4',
  '2026-12-25': 'RP', '2026-12-26': 'M2', '2026-12-27': 'M4',
  '2026-12-28': 'N', '2026-12-29': 'N', '2026-12-30': 'RP',
  '2026-12-31': 'RP'
};

let loadedRevision = 0;
let unresolvedLegacyConflict = false;
let loadedFromLocalStorage = false;

export function createInitialState() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');

  return {
    shiftTypes: [],
    shifts: {},
    shownYear: year,
    shownMonth: today.getMonth(),
    selectedKey: `${year}-${month}-${day}`
  };
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB non è disponibile.'));
      return;
    }

    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SHIFTS_STORE)) database.createObjectStore(SHIFTS_STORE);
      if (!database.objectStoreNames.contains(SHIFT_TYPES_STORE)) database.createObjectStore(SHIFT_TYPES_STORE);
      if (!database.objectStoreNames.contains(CALENDARS_STORE)) database.createObjectStore(CALENDARS_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Apertura IndexedDB non riuscita.'));
    request.onblocked = () => reject(new Error('Apertura IndexedDB bloccata da un’altra scheda.'));
  });
}

function calendarDataKey(calendarId) {
  return CALENDAR_KEY_PREFIX + calendarId;
}

function createCalendarId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return 'calendar-' + Date.now().toString(36) + '-' + calendarIdSequence++ + '-' + Math.random().toString(36).slice(2);
}

function createCalendarOriginId() {
  const crypto = globalThis.crypto;
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto?.getRandomValues !== 'function') {
    throw new Error('Generazione sicura dell’identificativo di origine non disponibile.');
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function validateCalendarOriginId(originId) {
  if (typeof originId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(originId)) {
    throw new Error('Identificativo di origine del calendario non valido.');
  }
}

export async function ensureCalendarOriginId(calendarId) {
  validateCalendarId(calendarId);
  return withDatabase(database => runCalendarTransaction(
    database, [CALENDARS_STORE], 'readwrite',
    (transaction, setResult, fail) => {
      const store = transaction.objectStore(CALENDARS_STORE);
      const request = store.get(calendarId);
      request.onerror = () => fail(request.error || new Error('Lettura del calendario non riuscita.'), false);
      request.onsuccess = () => {
        try {
          const calendar = request.result;
          if (!calendar) throw Object.assign(new Error('Calendario non disponibile.'), { code: 'calendar-not-found' });
          if (Object.hasOwn(calendar, 'originId')) {
            validateCalendarOriginId(calendar.originId);
            setResult(calendar.originId);
            return;
          }
          const originId = createCalendarOriginId();
          validateCalendarOriginId(originId);
          store.put({ ...calendar, originId }, calendarId);
          setResult(originId);
        } catch (error) {
          fail(error);
        }
      };
    }
  ));
}

function validateCalendarId(calendarId) {
  if (typeof calendarId !== 'string' || !calendarId.trim()) {
    throw new Error('L’identificativo del calendario deve essere una stringa non vuota.');
  }
  return calendarId;
}

function validateCalendarName(name) {
  const calendarName = typeof name === 'string' ? name.trim() : '';
  if (!calendarName) {
    throw Object.assign(new Error('Il nome del calendario è obbligatorio.'), { code: 'invalid-calendar-name' });
  }
  if ([...calendarName].length > 60) {
    throw Object.assign(new Error('Il nome del calendario può contenere al massimo 60 caratteri.'), { code: 'invalid-calendar-name' });
  }
  return calendarName;
}

function validateUniqueCalendarName(records, calendarName, excludedId) {
  const nameKey = calendarName.normalize('NFC');
  if (records.some(record => typeof record?.name === 'string'
    && (excludedId === undefined || record.id !== excludedId)
    && calendarNameCollator.compare(record.name.trim().normalize('NFC'), nameKey) === 0)) {
    throw Object.assign(new Error('Esiste già un calendario con questo nome.'), {
      code: 'duplicate-calendar-name', conflict: true
    });
  }
}

/** Proposes a unique name using the same NFC/collator rules as calendar creation. */
export function suggestImportedCalendarName(name, reserved) {
  const clean = validateCalendarName(name);
  const matches = candidate => reserved.some(other => typeof other === 'string'
    && calendarNameCollator.compare(candidate.normalize('NFC'), other.trim().normalize('NFC')) === 0);
  if (!matches(clean)) return clean;
  for (let number = 1; ; number++) {
    const suffix = number === 1 ? ' (importato)' : ` (importato ${number})`;
    const prefix = [...clean].slice(0, 60 - [...suffix].length).join('').trimEnd();
    const candidate = prefix + suffix;
    if (!matches(candidate)) return candidate;
  }
}

/** Imports validated snapshots in one transaction. IDs are always fresh UUIDs. */
export async function importCalendarSnapshots(validated) {
  return withDatabase(database => runCalendarTransaction(
    database, [CALENDARS_STORE, SHIFTS_STORE, SHIFT_TYPES_STORE], 'readwrite',
    (transaction, setResult, fail) => {
      const store = transaction.objectStore(CALENDARS_STORE);
      const request = store.getAll();
      request.onerror = () => fail(request.error || new Error('Lettura del catalogo non riuscita.'), false);
      request.onsuccess = () => {
        try {
          if (!Array.isArray(request.result)) throw new Error('Catalogo non valido.');
          const names = request.result.map(item => item?.name).filter(name => typeof name === 'string');
          const ids = new Set(request.result.map(item => item?.id));
          const origins = new Set(request.result.map(item => typeof item?.originId === 'string' ? item.originId.toLowerCase() : null));
          const result = [];
          setResult(result);
          const uniqueOrigin = () => {
            for (let n = 0; n < 32; n++) {
              const candidate = createCalendarOriginId();
              validateCalendarOriginId(candidate);
              if (!origins.has(candidate.toLowerCase())) return candidate;
            }
            throw new Error('Generazione identificativo univoco non riuscita.');
          };
          const writeNext = index => {
            try {
              if (index === validated.length) return;
              const source = validated[index];
              const calendar = source.calendar;
              const name = suggestImportedCalendarName(calendar.name, names);
              const originChanged = origins.has(calendar.originId.toLowerCase());
              const originId = originChanged ? uniqueOrigin() : calendar.originId;
              const findId = attempts => {
                try {
                  if (attempts >= 32) throw new Error('Generazione identificativo univoco non riuscita.');
                  const id = 'import-' + createCalendarOriginId();
                  if (ids.has(id)) { findId(attempts + 1); return; }
                  const key = calendarDataKey(id);
                  const checks = [store.get(id), transaction.objectStore(SHIFTS_STORE).get(key), transaction.objectStore(SHIFT_TYPES_STORE).get(key)];
                  let remaining = checks.length, occupied = false;
                  for (const check of checks) {
                    check.onerror = () => fail(check.error || new Error('Verifica identificativi non riuscita.'), false);
                    check.onsuccess = () => {
                      occupied ||= check.result !== undefined;
                      if (--remaining !== 0) return;
                      try {
                        if (occupied) { findId(attempts + 1); return; }
                        const now = new Date().toISOString();
                        const metadata = { id, originId, name, createdAt: calendar.createdAt ?? now, updatedAt: calendar.updatedAt ?? now, revision: 0 };
                        store.put(metadata, id);
                        transaction.objectStore(SHIFTS_STORE).put(calendar.shifts, key);
                        transaction.objectStore(SHIFT_TYPES_STORE).put(calendar.shiftTypes, key);
                        ids.add(id); names.push(name); origins.add(originId.toLowerCase());
                        result.push({ id, name, originalName: calendar.name, originId, originChanged, nameChanged: name !== calendar.name });
                        writeNext(index + 1);
                      } catch (error) { fail(error); }
                    };
                  }
                } catch (error) { fail(error); }
              };
              findId(0);
            } catch (error) { fail(error); }
          };
          writeNext(0);
        } catch (error) { fail(error); }
      };
    }
  ));
}

function validateCalendarSnapshot(shifts, shiftTypes) {
  const shiftsPrototype = shifts !== null && typeof shifts === 'object'
    ? Object.getPrototypeOf(shifts)
    : undefined;
  if (shifts === null || typeof shifts !== 'object'
    || (shiftsPrototype !== Object.prototype && shiftsPrototype !== null)
    || !Array.isArray(shiftTypes)) {
    throw new Error('I dati del calendario devono contenere una mappa turni e un array di tipologie.');
  }
}

function runCalendarTransaction(database, storeNames, mode, setup, finalize = value => value) {
  return new Promise((resolve, reject) => {
    let transaction;
    let result;
    let operationError = null;
    let abortRequested = false;

    try {
      transaction = database.transaction(storeNames, mode);
    } catch (error) {
      reject(error);
      return;
    }

    const fail = (error, abort = true) => {
      operationError ||= error || new Error('Operazione IndexedDB non riuscita.');
      if (abort && !abortRequested) {
        abortRequested = true;
        transaction.abort();
      }
    };

    transaction.oncomplete = () => {
      try {
        resolve(finalize(result));
      } catch (error) {
        reject(error);
      }
    };
    transaction.onerror = () => {
      operationError ||= transaction.error || new Error('Transazione IndexedDB non riuscita.');
    };
    transaction.onabort = () => {
      reject(operationError || transaction.error || new Error('Transazione IndexedDB annullata.'));
    };

    try {
      setup(transaction, value => { result = value; }, fail);
    } catch (error) {
      fail(error);
    }
  });
}

async function withDatabase(callback) {
  const database = await openDatabase();
  try {
    return await callback(database);
  } finally {
    database.close();
  }
}

/** Reads the preview catalog without creating or upgrading a database. */
export function readExistingCalendarCatalog() {
  // Opening a nonexistent database normally creates it; abort that upgrade instead.
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Catalogo calendari non disponibile.')); return; }
    let absent = false;
    const request = indexedDB.open(DATABASE_NAME);
    request.onupgradeneeded = () => { absent = true; request.transaction.abort(); };
    request.onblocked = () => reject(new Error('Catalogo calendari non disponibile.'));
    request.onerror = () => absent ? resolve([]) : reject(new Error('Lettura del catalogo non riuscita.'));
    request.onsuccess = () => {
      const database = request.result;
      let transaction;
      try {
        transaction = database.transaction(['calendars'], 'readonly');
        const get = transaction.objectStore('calendars').getAll();
        let entries;
        get.onsuccess = () => { entries = get.result; };
        get.onerror = () => { /* The failed request aborts the transaction. */ };
        transaction.oncomplete = () => { database.close(); resolve(entries); };
        transaction.onabort = () => { database.close(); reject(new Error('Lettura del catalogo non riuscita.')); };
      } catch {
        database.close();
        reject(new Error('Catalogo calendari non disponibile.'));
      }
    };
  });
}

/** Lists local calendars without loading or migrating legacy snapshots. */
export async function listCalendars() {
  return withDatabase(database => runCalendarTransaction(
    database,
    [CALENDARS_STORE],
    'readonly',
    (transaction, setResult, fail) => {
      const request = transaction.objectStore(CALENDARS_STORE).getAll();
      request.onsuccess = () => setResult(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => fail(request.error || new Error('Lettura del catalogo calendari non riuscita.'), false);
    },
    calendars => calendars.sort((first, second) =>
      String(first.createdAt || '').localeCompare(String(second.createdAt || ''))
      || String(first.id).localeCompare(String(second.id))
    )
  ));
}

/** Creates catalog metadata and its initial turn/type snapshots atomically. */
export async function createCalendar({ id, name, shifts = {}, shiftTypes = [] } = {}) {
  let database;
  try {
    const calendarId = validateCalendarId(id === undefined ? createCalendarId() : id);
    const calendarName = validateCalendarName(name);
    validateCalendarSnapshot(shifts, shiftTypes);

    const now = new Date().toISOString();
    const originId = createCalendarOriginId();
    validateCalendarOriginId(originId);
    const calendar = { id: calendarId, name: calendarName, originId, createdAt: now, updatedAt: now, revision: 0 };
    const shiftsSnapshot = { ...shifts };
    const typesSnapshot = copyTypeRecords(shiftTypes);
    database = await openDatabase();

    const created = await runCalendarTransaction(
      database,
      [CALENDARS_STORE, SHIFTS_STORE, SHIFT_TYPES_STORE],
      'readwrite',
      (transaction, setResult, fail) => {
        const calendars = transaction.objectStore(CALENDARS_STORE);
        const idRequest = calendars.get(calendarId);
        idRequest.onerror = () => fail(idRequest.error || new Error('Verifica dell’ID calendario non riuscita.'), false);
        idRequest.onsuccess = () => {
          if (idRequest.result !== undefined) {
            fail(Object.assign(new Error('Esiste già un calendario con ID "' + calendarId + '".'), { conflict: true }));
          }
        };

        const catalogRequest = calendars.getAll();
        catalogRequest.onerror = () => fail(catalogRequest.error || new Error('Verifica del nome calendario non riuscita.'), false);
        catalogRequest.onsuccess = () => {
          try {
            validateUniqueCalendarName(catalogRequest.result, calendarName);
            calendars.put(calendar, calendarId);
            transaction.objectStore(SHIFTS_STORE).put(shiftsSnapshot, calendarDataKey(calendarId));
            transaction.objectStore(SHIFT_TYPES_STORE).put(typesSnapshot, calendarDataKey(calendarId));
            setResult(calendar);
          } catch (error) {
            fail(error);
          }
        };
      }
    );

    return { ok: true, calendar: created };
  } catch (error) {
    return { ok: false, conflict: Boolean(error?.conflict), error };
  } finally {
    if (database) database.close();
  }
}

/** Updates catalog metadata without writing the turn or type snapshots. */
export async function renameCalendar(id, name, expectedRevision) {
  try {
    const calendarId = validateCalendarId(id);
    const calendarName = validateCalendarName(name);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw new Error('La revisione attesa del calendario non è valida.');
    }

    const result = await withDatabase(database => runCalendarTransaction(
      database, [CALENDARS_STORE], 'readwrite', (transaction, setResult, fail) => {
        const calendars = transaction.objectStore(CALENDARS_STORE);
        const request = calendars.getAll();
        request.onerror = () => fail(request.error || new Error('Lettura del catalogo calendari non riuscita.'), false);
        request.onsuccess = () => {
          try {
            const records = request.result;
            const calendar = records.find(record => record?.id === calendarId);
            if (!calendar) throw new Error('Il calendario "' + calendarId + '" non esiste.');
            if (!Number.isSafeInteger(calendar.revision) || calendar.revision < 0) {
              throw new Error('La revisione del calendario "' + calendarId + '" non è valida.');
            }
            if (calendar.revision !== expectedRevision) {
              throw Object.assign(new Error('Il calendario è stato modificato da un’altra operazione.'), { conflict: true });
            }
            if (calendar.name === calendarName) {
              setResult({ calendar, changed: false });
              return;
            }
            if (calendar.revision === Number.MAX_SAFE_INTEGER) {
              throw new Error('La revisione del calendario ha raggiunto il limite supportato.');
            }
            validateUniqueCalendarName(records, calendarName, calendarId);

            const updated = { ...calendar, name: calendarName, updatedAt: new Date().toISOString(), revision: calendar.revision + 1 };
            calendars.put(updated, calendarId);
            setResult({ calendar: updated, changed: true });
          } catch (error) {
            fail(error);
          }
        };
      }
    ));
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, conflict: Boolean(error?.conflict), error };
  }
}

/** Deletes a calendar and both snapshots, optionally checking a replacement before the commit. */
export async function deleteCalendar(id, expectedRevision, options = {}) {
  try {
    const { replacement } = options;
    const calendarId = validateCalendarId(id);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw Object.assign(new Error('La revisione attesa del calendario non è valida.'), { code: 'invalid-calendar-revision' });
    }
    if (replacement !== undefined && (
      typeof replacement?.id !== 'string' || !replacement.id.trim() || replacement.id === calendarId
      || !Number.isSafeInteger(replacement.expectedRevision) || replacement.expectedRevision < 0
    )) {
      throw Object.assign(new Error('Il riferimento al calendario sostitutivo non è valido.'), { code: 'invalid-calendar-replacement' });
    }

    await withDatabase(database => runCalendarTransaction(
      database, [CALENDARS_STORE, SHIFTS_STORE, SHIFT_TYPES_STORE], 'readwrite', (transaction, _setResult, fail) => {
        const request = transaction.objectStore(CALENDARS_STORE).getAll();
        request.onerror = () => fail(request.error || new Error('Lettura del catalogo calendari non riuscita.'), false);
        request.onsuccess = () => {
          try {
            const records = request.result;
            const calendar = records.find(record => record?.id === calendarId);
            if (!calendar) {
              throw Object.assign(new Error('Il calendario richiesto non esiste.'), { code: 'calendar-not-found' });
            }
            if (calendar.revision !== expectedRevision) {
              throw Object.assign(new Error('Il calendario è stato modificato da un’altra operazione.'), {
                code: 'calendar-revision-conflict', conflict: true
              });
            }
            if (!records.some(record => record?.id && record.id !== calendarId)) {
              throw Object.assign(new Error('Non è possibile eliminare l’ultimo calendario.'), { code: 'last-calendar' });
            }
            if (replacement) {
              const candidate = records.find(record => record?.id === replacement.id);
              if (!candidate || candidate.revision !== replacement.expectedRevision) {
                throw Object.assign(new Error('Il calendario sostitutivo non è più disponibile alla revisione attesa.'), {
                  code: 'calendar-replacement-conflict', conflict: true
                });
              }
            }

            const snapshotKey = calendarDataKey(calendarId);
            for (const [store, key] of [[CALENDARS_STORE, calendarId], [SHIFTS_STORE, snapshotKey], [SHIFT_TYPES_STORE, snapshotKey]]) {
              const deletion = transaction.objectStore(store).delete(key);
              deletion.onerror = () => fail(deletion.error || new Error('Eliminazione dei dati del calendario non riuscita.'), false);
            }
          } catch (error) {
            fail(error);
          }
        };
      }
    ));
    return { ok: true, calendarId };
  } catch (error) {
    return { ok: false, conflict: Boolean(error?.conflict), error };
  }
}

/** Loads one calendar only; absent calendars return null without a legacy fallback. */
async function readCalendarState(calendarId) {
  return withDatabase(database => runCalendarTransaction(
    database,
    [CALENDARS_STORE, SHIFTS_STORE, SHIFT_TYPES_STORE],
    'readonly',
    (transaction, setResult, fail) => {
      const values = {};
      const requests = {
        calendar: transaction.objectStore(CALENDARS_STORE).get(calendarId),
        shifts: transaction.objectStore(SHIFTS_STORE).get(calendarDataKey(calendarId)),
        shiftTypes: transaction.objectStore(SHIFT_TYPES_STORE).get(calendarDataKey(calendarId))
      };
      for (const [key, request] of Object.entries(requests)) {
        request.onsuccess = () => {
          values[key] = request.result;
          setResult(values);
        };
        request.onerror = () => fail(request.error || new Error('Lettura del calendario non riuscita: ' + key + '.'), false);
      }
    },
    values => {
      if (!values || values.calendar === undefined) return null;
      if (values.shifts === undefined || !Array.isArray(values.shiftTypes)) {
        throw new Error('Snapshot incompleto per il calendario "' + calendarId + '".');
      }
      return {
        calendar: values.calendar,
        shifts: values.shifts,
        shiftTypes: values.shiftTypes,
        revision: validRevision(values.calendar.revision)
      };
    }
  ));
}

export async function loadCalendarState(calendarId) {
  validateCalendarId(calendarId);
  let snapshot = await readCalendarState(calendarId);
  if (!snapshot) return null;
  if (!Object.hasOwn(snapshot.calendar, 'originId')) {
    await ensureCalendarOriginId(calendarId);
    snapshot = await readCalendarState(calendarId);
    if (!snapshot) return null;
  }
  validateCalendarOriginId(snapshot.calendar.originId);
  return snapshot;
}

/** Reads the catalog and all associated data in one IndexedDB transaction. */
export async function readAllCalendarSnapshots() {
  return withDatabase(database => runCalendarTransaction(
    database, [CALENDARS_STORE, SHIFTS_STORE, SHIFT_TYPES_STORE], 'readonly',
    (transaction, setResult, fail) => {
      const request = transaction.objectStore(CALENDARS_STORE).getAll();
      request.onerror = () => fail(request.error || new Error('Lettura del catalogo non riuscita.'), false);
      request.onsuccess = () => {
        try {
          if (!Array.isArray(request.result)) throw new Error('Catalogo calendari non valido.');
          const snapshots = [];
          const ids = new Set();
          setResult(snapshots);
          for (const calendar of request.result) {
            if (!calendar || typeof calendar !== 'object') throw new Error('Metadati calendario non validi.');
            const id = validateCalendarId(calendar.id);
            if (ids.has(id)) throw new Error('Identificativo calendario duplicato.');
            ids.add(id);
            validateCalendarOriginId(calendar.originId);
            if (typeof calendar.name !== 'string' || !calendar.name.trim()) throw new Error('Nome calendario non valido.');
            const snapshot = { calendar };
            snapshots.push(snapshot);
            for (const [field, store] of [['shifts', SHIFTS_STORE], ['shiftTypes', SHIFT_TYPES_STORE]]) {
              const entry = transaction.objectStore(store).get(calendarDataKey(id));
              entry.onerror = () => fail(entry.error || new Error('Lettura dei dati del calendario non riuscita.'), false);
              entry.onsuccess = () => { snapshot[field] = entry.result; };
            }
          }
        } catch (error) { fail(error); }
      };
    },
    snapshots => {
      for (const snapshot of snapshots) validateCalendarSnapshot(snapshot.shifts, snapshot.shiftTypes);
      return snapshots;
    }
  ));
}

/** Loads an existing local calendar or creates the initial empty default calendar. */
export async function initializeLocalCalendar() {
  try {
    const calendars = await listCalendars();
    const existing = calendars.find(calendar => calendar.id === DEFAULT_CALENDAR_ID) || calendars[0];
    if (existing) {
      const state = await loadCalendarState(existing.id);
      if (!state) throw new Error('Il calendario presente nel catalogo non è disponibile.');
      return { ok: true, created: false, ...state };
    }

    const created = await createCalendar({
      id: DEFAULT_CALENDAR_ID,
      name: 'Calendario locale',
      shifts: {},
      shiftTypes: createDefaultShiftTypes()
    });
    if (!created.ok) {
      if (created.conflict) {
        const concurrentCalendar = await loadCalendarState(DEFAULT_CALENDAR_ID);
        if (concurrentCalendar) return { ok: true, created: false, ...concurrentCalendar };
      }
      return created;
    }

    const state = await loadCalendarState(DEFAULT_CALENDAR_ID);
    if (!state) throw new Error('Il calendario iniziale è stato creato ma non è disponibile per il caricamento.');
    return { ok: true, created: true, ...state };
  } catch (error) {
    return { ok: false, error };
  }
}

/** Saves one calendar snapshot with per-calendar optimistic revision checking. */
export async function saveCalendarState(calendarId, state, expectedRevision) {
  let database;
  try {
    validateCalendarId(calendarId);
    validateCalendarSnapshot(state?.shifts, state?.shiftTypes);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      throw new Error('La revisione attesa del calendario non è valida.');
    }

    const shiftsSnapshot = { ...state.shifts };
    const typesSnapshot = copyTypeRecords(state.shiftTypes);
    database = await openDatabase();
    const revision = await runCalendarTransaction(
      database,
      [CALENDARS_STORE, SHIFTS_STORE, SHIFT_TYPES_STORE],
      'readwrite',
      (transaction, setResult, fail) => {
        const calendars = transaction.objectStore(CALENDARS_STORE);
        const request = calendars.get(calendarId);
        request.onerror = () => fail(request.error || new Error('Lettura della revisione calendario non riuscita.'), false);
        request.onsuccess = () => {
          const calendar = request.result;
          if (calendar === undefined) {
            fail(Object.assign(new Error('Il calendario non è più disponibile.'), { code: 'calendar-not-found' }));
            return;
          }
          if (!Number.isSafeInteger(calendar.revision) || calendar.revision < 0) {
            fail(new Error('La revisione del calendario "' + calendarId + '" non è valida.'));
            return;
          }
          if (calendar.revision !== expectedRevision) {
            const error = new Error('Il calendario "' + calendarId + '" è stato modificato da un’altra operazione.');
            error.conflict = true;
            fail(error);
            return;
          }
          if (calendar.revision === Number.MAX_SAFE_INTEGER) {
            fail(new Error('La revisione del calendario ha raggiunto il limite supportato.'));
            return;
          }

          const nextRevision = calendar.revision + 1;
          const updatedCalendar = { ...calendar, updatedAt: new Date().toISOString(), revision: nextRevision };
          try {
            calendars.put(updatedCalendar, calendarId);
            transaction.objectStore(SHIFTS_STORE).put(shiftsSnapshot, calendarDataKey(calendarId));
            transaction.objectStore(SHIFT_TYPES_STORE).put(typesSnapshot, calendarDataKey(calendarId));
            setResult(nextRevision);
          } catch (error) {
            fail(error);
          }
        };
      }
    );
    return { ok: true, backend: 'indexedDB', revision };
  } catch (error) {
    return { ok: false, conflict: Boolean(error?.conflict), backend: null, error };
  } finally {
    if (database) database.close();
  }
}

function readDatabaseSnapshot(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([SHIFTS_STORE, SHIFT_TYPES_STORE], 'readonly');
    const requests = {
      shifts: transaction.objectStore(SHIFTS_STORE).get(CURRENT_KEY),
      shiftTypes: transaction.objectStore(SHIFT_TYPES_STORE).get(CURRENT_KEY),
      metadata: transaction.objectStore(SHIFT_TYPES_STORE).get(META_KEY)
    };
    const result = {};
    let remaining = Object.keys(requests).length;
    for (const [key, request] of Object.entries(requests)) {
      request.onsuccess = () => {
        result[key] = request.result;
        remaining--;
      };
      request.onerror = () => reject(request.error || new Error(`Lettura IndexedDB non riuscita (${key}).`));
    }
    transaction.oncomplete = () => remaining === 0
      ? resolve(result)
      : reject(new Error('Lettura IndexedDB incompleta.'));
    transaction.onerror = () => reject(transaction.error || new Error('Transazione di lettura IndexedDB non riuscita.'));
    transaction.onabort = () => reject(transaction.error || new Error('Transazione di lettura IndexedDB annullata.'));
  });
}

function writeDatabaseSnapshot(database, shifts, shiftTypes, revision, expectedRevision = null) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([SHIFTS_STORE, SHIFT_TYPES_STORE], 'readwrite');
    let committedRevision = revision;
    let writeError = null;
    const typesStore = transaction.objectStore(SHIFT_TYPES_STORE);
    const write = nextRevision => {
      committedRevision = nextRevision;
      transaction.objectStore(SHIFTS_STORE).put(shifts, CURRENT_KEY);
      typesStore.put(shiftTypes, CURRENT_KEY);
      typesStore.put({ revision: nextRevision }, META_KEY);
    };

    if (expectedRevision === null) {
      write(revision);
    } else {
      const request = typesStore.get(META_KEY);
      request.onsuccess = () => {
        const currentRevision = validRevision(request.result?.revision);
        if (currentRevision > expectedRevision) {
          writeError = new Error('I dati IndexedDB sono stati aggiornati da un’altra sessione. Ricarica prima di salvare.');
          writeError.conflict = true;
          transaction.abort();
          return;
        }
        write(Math.max(currentRevision, revision - 1) + 1);
      };
      request.onerror = () => {
        writeError = request.error || new Error('Lettura della revisione IndexedDB non riuscita.');
        transaction.abort();
      };
    }

    transaction.oncomplete = () => resolve(committedRevision);
    transaction.onerror = () => reject(writeError || transaction.error || new Error('Transazione di scrittura IndexedDB non riuscita.'));
    transaction.onabort = () => reject(writeError || transaction.error || new Error('Transazione di scrittura IndexedDB annullata.'));
  });
}

function readLegacyState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Il contenuto LocalStorage non ha un formato valido.');
    }
    return {
      shiftTypes: Array.isArray(parsed.shiftTypes) ? parsed.shiftTypes : undefined,
      shifts: parsed.shifts && typeof parsed.shifts === 'object' && !Array.isArray(parsed.shifts)
        ? parsed.shifts
        : undefined,
      revision: validRevision(parsed._revision),
      hasTypes: Array.isArray(parsed.shiftTypes),
      hasShifts: Boolean(parsed.shifts && typeof parsed.shifts === 'object' && !Array.isArray(parsed.shifts))
    };
  } catch (error) {
    throw new Error(`Impossibile leggere i dati legacy da LocalStorage: ${error.message}`);
  }
}

function writeLegacyState(shifts, shiftTypes, revision) {
  const current = readLegacyState();
  if (current && (current.revision > revision || (
    current.revision === revision && (
      JSON.stringify(current.shifts) !== JSON.stringify(shifts)
      || JSON.stringify(current.shiftTypes) !== JSON.stringify(shiftTypes)
    )
  ))) return false;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ shiftTypes, shifts, _revision: revision }));
  return true;
}

function validDatabaseData(snapshot) {
  return snapshot.shifts !== undefined && snapshot.shiftTypes !== undefined;
}

function applyState(state, shifts, shiftTypes) {
  if (!shifts || typeof shifts !== 'object' || Array.isArray(shifts) || !Array.isArray(shiftTypes)) {
    throw new Error('I dati salvati non hanno il formato atteso; nessun dato è stato sovrascritto.');
  }
  state.shifts = { ...shifts };
  state.shiftTypes = shiftTypes;
}

export async function loadState(state) {
  let legacy;
  let legacyError;
  try {
    legacy = readLegacyState();
  } catch (error) {
    legacyError = error;
  }

  let database;
  try {
    database = await openDatabase();
    let snapshot;
    try {
      snapshot = await readDatabaseSnapshot(database);
    } catch (error) {
      throw new Error(`Lettura IndexedDB non riuscita: ${error.message}`);
    }

    const dbRevision = validRevision(snapshot.metadata?.revision);

    // A versioned LocalStorage snapshot newer than IndexedDB is a completed fallback save.
    if (legacy?.hasTypes && legacy.hasShifts && legacy.revision > dbRevision) {
      await writeDatabaseSnapshot(database, legacy.shifts, legacy.shiftTypes, legacy.revision);
      applyState(state, legacy.shifts, legacy.shiftTypes);
      loadedRevision = legacy.revision;
      loadedFromLocalStorage = false;
      return { backend: 'indexedDB', migrated: true, revision: loadedRevision };
    }

    if (validDatabaseData(snapshot)) {
      applyState(state, snapshot.shifts, snapshot.shiftTypes);
      loadedRevision = dbRevision;
      loadedFromLocalStorage = false;
      unresolvedLegacyConflict = Boolean(legacy && legacy.revision === dbRevision && (
        JSON.stringify(legacy.shifts) !== JSON.stringify(snapshot.shifts)
        || JSON.stringify(legacy.shiftTypes) !== JSON.stringify(snapshot.shiftTypes)
      ));
      return {
        backend: 'indexedDB',
        revision: loadedRevision,
        warning: unresolvedLegacyConflict
          ? 'IndexedDB e LocalStorage contengono copie legacy diverse senza revisione. Entrambe sono state conservate; i salvataggi sono sospesi per evitare di sovrascrivere la copia più recente.'
          : undefined
      };
    }

    const legacyConflictsWithPartialDatabase = legacy && (
      (snapshot.shifts !== undefined && legacy.hasShifts
        && JSON.stringify(snapshot.shifts) !== JSON.stringify(legacy.shifts))
      || (snapshot.shiftTypes !== undefined && legacy.hasTypes
        && JSON.stringify(snapshot.shiftTypes) !== JSON.stringify(legacy.shiftTypes))
    );
    if (legacyConflictsWithPartialDatabase) {
      unresolvedLegacyConflict = true;
      throw new Error('IndexedDB è incompleto e contiene dati diversi dalla copia LocalStorage. Entrambe le copie sono state conservate; serve un recupero esplicito prima di salvare.');
    }

    // Keep every IndexedDB value already present; fill only missing stores from legacy data.
    const shifts = snapshot.shifts !== undefined
      ? snapshot.shifts
      : legacy?.hasShifts ? legacy.shifts : { ...initialShifts };
    const shiftTypes = snapshot.shiftTypes !== undefined
      ? snapshot.shiftTypes
      : legacy?.hasTypes ? legacy.shiftTypes : createDefaultShiftTypes();
    if (legacyError && (snapshot.shifts === undefined || snapshot.shiftTypes === undefined)) throw legacyError;

    const revision = Math.max(dbRevision, legacy?.revision || 0) + 1;
    await writeDatabaseSnapshot(database, shifts, shiftTypes, revision);
    applyState(state, shifts, shiftTypes);
    loadedRevision = revision;
    unresolvedLegacyConflict = false;
    loadedFromLocalStorage = false;
    // Keep the existing LocalStorage snapshot as a recoverable backup.
    try { writeLegacyState(shifts, shiftTypes, revision); } catch (error) {
      console.warn('Dati migrati in IndexedDB, ma backup LocalStorage non aggiornato:', error);
    }
    return {
      backend: 'indexedDB',
      migrated: true,
      revision
    };
  } catch (indexedDbError) {
    if (database) database.close();
    if (legacy?.hasTypes && legacy.hasShifts) {
      applyState(state, legacy.shifts, legacy.shiftTypes);
      loadedRevision = legacy.revision;
      loadedFromLocalStorage = true;
      return { backend: 'localStorage', revision: loadedRevision, warning: indexedDbError.message };
    }
    if (legacyError) throw new Error(`${indexedDbError.message} Inoltre, ${legacyError.message}`);
    throw indexedDbError;
  } finally {
    if (database) database.close();
  }
}

export async function saveState(state) {
  if (unresolvedLegacyConflict) {
    return { ok: false, backend: null, conflict: true,
      error: new Error('Le copie legacy IndexedDB e LocalStorage sono discordanti. Nessun dato è stato sovrascritto.') };
  }
  const shifts = { ...state.shifts };
  const shiftTypes = copyTypeRecords(state.shiftTypes);
  let legacy;
  try {
    legacy = readLegacyState();
  } catch (error) {
    // A corrupt legacy copy is retained; don't overwrite it blindly with a new snapshot.
    return { ok: false, backend: null, error };
  }

  if (legacy && legacy.revision > loadedRevision) {
    return { ok: false, backend: null, conflict: true,
      error: new Error('È presente una copia LocalStorage più recente. Ricarica i dati prima di salvare.') };
  }

  if (loadedFromLocalStorage) {
    try {
      const revision = Math.max(loadedRevision, legacy?.revision || 0) + 1;
      if (!writeLegacyState(shifts, shiftTypes, revision)) {
        return { ok: false, backend: null, conflict: true,
          error: new Error('Una copia LocalStorage più recente è stata conservata; il salvataggio non l’ha sovrascritta.') };
      }
      loadedRevision = revision;
      return { ok: true, backend: 'localStorage', revision,
        warning: 'IndexedDB non è stato usato perché la sua versione esistente non è confrontabile in sicurezza.' };
    } catch (error) {
      return { ok: false, backend: null, error };
    }
  }

  let database;
  try {
    database = await openDatabase();
    const revision = await writeDatabaseSnapshot(
      database, shifts, shiftTypes, Math.max(loadedRevision, legacy?.revision || 0) + 1, loadedRevision
    );
    loadedRevision = Math.max(loadedRevision, revision);
    try {
      if (!writeLegacyState(shifts, shiftTypes, revision)) {
        return { ok: true, backend: 'indexedDB', revision,
          warning: 'Salvataggio IndexedDB completato; una copia LocalStorage più recente è stata conservata.' };
      }
      unresolvedLegacyConflict = false;
      loadedFromLocalStorage = false;
      return { ok: true, backend: 'indexedDB', revision };
    } catch (backupError) {
      console.warn('Salvataggio IndexedDB completato; backup LocalStorage non aggiornato:', backupError);
      return { ok: true, backend: 'indexedDB', revision, warning: backupError.message };
    }
  } catch (indexedDbError) {
    if (indexedDbError.conflict) {
      return { ok: false, backend: null, conflict: true, error: indexedDbError };
    }
    if (legacy && legacy.revision > loadedRevision) {
      return { ok: false, backend: null, conflict: true,
        error: new Error('La copia LocalStorage è più recente dei dati caricati e non è stata sovrascritta.') };
    }
    try {
      const revision = Math.max(loadedRevision, legacy?.revision || 0) + 1;
      if (!writeLegacyState(shifts, shiftTypes, revision)) {
        return { ok: false, backend: null, conflict: true,
          error: new Error('Una copia LocalStorage più recente è stata conservata; il salvataggio non l’ha sovrascritta.') };
      }
      loadedRevision = revision;
      unresolvedLegacyConflict = false;
      loadedFromLocalStorage = true;
      return { ok: true, backend: 'localStorage', revision, warning: indexedDbError.message };
    } catch (storageError) {
      return { ok: false, backend: null,
        error: new Error(`Salvataggio IndexedDB non riuscito: ${indexedDbError.message}. Salvataggio LocalStorage non riuscito: ${storageError.message}.`) };
    }
  } finally {
    if (database) database.close();
  }
}
