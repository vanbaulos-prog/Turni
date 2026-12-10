import { copyTypeRecords } from './type-utils.js';

export const STORAGE_KEY = 'gloriaCalendarData';
export const DATABASE_NAME = 'turni-gloria';
export const DATABASE_VERSION = 1;

const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
const CURRENT_KEY = 'current';
const META_KEY = '__turni_persistence_meta__';

const initialTypes = [
  { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
  { id: 'M4', code: 'M4', description: 'Pomeriggio', color: '#8fc7f5' },
  { id: 'M4C', code: 'M4C', description: 'Pomeriggio corto', color: '#c5a5ed' },
  { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' },
  { id: 'RP', code: 'RP', description: 'Riposo', color: '#8bd5a5' }
];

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
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Apertura IndexedDB non riuscita.'));
    request.onblocked = () => reject(new Error('Apertura IndexedDB bloccata da un’altra scheda.'));
  });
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
        const currentRevision = Number.isSafeInteger(request.result?.revision) ? request.result.revision : 0;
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
      revision: Number.isSafeInteger(parsed._revision) && parsed._revision >= 0 ? parsed._revision : 0,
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

    const dbRevision = Number.isSafeInteger(snapshot.metadata?.revision) ? snapshot.metadata.revision : 0;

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
      : legacy?.hasTypes ? legacy.shiftTypes : initialTypes.map(type => ({ ...type }));
    if (legacyError && (snapshot.shifts === undefined || snapshot.shiftTypes === undefined)) throw legacyError;

    const revision = Math.max(dbRevision, legacy?.revision || 0) + 1;
    await writeDatabaseSnapshot(database, shifts, shiftTypes, revision);
    applyState(state, shifts, shiftTypes);
    loadedRevision = revision;
    unresolvedLegacyConflict = false;
    loadedFromLocalStorage = false;
    // Retain the legacy snapshot as a recoverable backup after migration verification.
    try { writeLegacyState(shifts, shiftTypes, revision); } catch (error) {
      console.warn('Dati migrati in IndexedDB, ma backup LocalStorage non aggiornato:', error);
    }
    return { backend: 'indexedDB', migrated: true, revision };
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
