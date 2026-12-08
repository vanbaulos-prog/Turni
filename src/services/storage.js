export const STORAGE_KEY = 'gloriaCalendarData';
export const DATABASE_NAME = 'turni-gloria';
export const DATABASE_VERSION = 1;

const SHIFTS_STORE = 'turni';
const SHIFT_TYPES_STORE = 'tipologieTurno';
const CURRENT_KEY = 'current';

const initialTypes = [
  { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
  { id: 'M4', code: 'M4', description: 'Pomeriggio', color: '#8fc7f5' },
  { id: 'M4C', code: 'M4C', description: 'Pomeriggio corto', color: '#c5a5ed' },
  { id: 'N', code: 'N', description: 'Notte', color: '#7776b5' },
  { id: 'RP', code: 'RP', description: 'Riposo', color: '#8bd5a5' }
];

const initialShifts = {
  '2026-12-01': 'M4',
  '2026-12-02': 'RP',
  '2026-12-03': 'RP',
  '2026-12-04': 'M4',
  '2026-12-05': 'RP',
  '2026-12-06': 'M2',
  '2026-12-07': 'M2',
  '2026-12-08': 'RP',
  '2026-12-09': 'M2',
  '2026-12-10': 'M4',
  '2026-12-11': 'M4',
  '2026-12-12': 'RP',
  '2026-12-13': 'M4C',
  '2026-12-14': 'N',
  '2026-12-15': 'N',
  '2026-12-16': 'RP',
  '2026-12-17': 'RP',
  '2026-12-18': 'M4',
  '2026-12-19': 'M4',
  '2026-12-20': 'RP',
  '2026-12-21': 'M4',
  '2026-12-22': 'M2',
  '2026-12-23': 'M2',
  '2026-12-24': 'M4',
  '2026-12-25': 'RP',
  '2026-12-26': 'M2',
  '2026-12-27': 'M4',
  '2026-12-28': 'N',
  '2026-12-29': 'N',
  '2026-12-30': 'RP',
  '2026-12-31': 'RP'
};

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
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SHIFTS_STORE)) {
        database.createObjectStore(SHIFTS_STORE);
      }
      if (!database.objectStoreNames.contains(SHIFT_TYPES_STORE)) {
        database.createObjectStore(SHIFT_TYPES_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getValue(database, storeName, key) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(key);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function putValue(database, storeName, key, value) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite');
    const request = transaction.objectStore(storeName).put(value, key);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function loadLegacyState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    console.warn('Impossibile leggere i dati precedenti:', error);
    return null;
  }
}

export async function loadState(state) {
  try {
    const database = await openDatabase();
    const savedShifts = await getValue(database, SHIFTS_STORE, CURRENT_KEY);
    const savedTypes = await getValue(database, SHIFT_TYPES_STORE, CURRENT_KEY);

    let shifts = savedShifts;
    let shiftTypes = savedTypes;

    if (!shifts || !shiftTypes) {
      const legacyState = loadLegacyState();

      if (Array.isArray(legacyState?.shiftTypes)) {
        shiftTypes = legacyState.shiftTypes;
      }

      if (legacyState?.shifts && typeof legacyState.shifts === 'object') {
        shifts = { ...legacyState.shifts };
      }

      shiftTypes ??= initialTypes.map(type => ({ ...type }));
      shifts ??= { ...initialShifts };

      await putValue(database, SHIFTS_STORE, CURRENT_KEY, shifts);
      await putValue(database, SHIFT_TYPES_STORE, CURRENT_KEY, shiftTypes);
      localStorage.removeItem(STORAGE_KEY);
    }

    if (Array.isArray(shiftTypes)) {
      state.shiftTypes = shiftTypes;
    }

    if (shifts && typeof shifts === 'object') {
      state.shifts = { ...shifts };
    }

    database.close();
  } catch (error) {
    console.warn('IndexedDB non disponibile, uso localStorage:', error);

    const legacyState = loadLegacyState();
    if (Array.isArray(legacyState?.shiftTypes)) {
      state.shiftTypes = legacyState.shiftTypes;
    }
    if (legacyState?.shifts && typeof legacyState.shifts === 'object') {
      state.shifts = { ...legacyState.shifts };
    }
  }
}

export async function saveState(state) {
  try {
    const database = await openDatabase();
    await putValue(database, SHIFTS_STORE, CURRENT_KEY, state.shifts);
    await putValue(database, SHIFT_TYPES_STORE, CURRENT_KEY, state.shiftTypes);
    database.close();
  } catch (error) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        shiftTypes: state.shiftTypes,
        shifts: state.shifts
      }));
    } catch (storageError) {
      alert('Non è stato possibile salvare i dati nel browser.');
      console.error(storageError);
    }

    console.error(error);
  }
}
