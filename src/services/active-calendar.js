import { persistence, capturePersistenceContext, isPersistenceContextCurrent } from './persistence.js';
import { getShiftInterval, normalizeShifts } from './shift-utils.js';

const defaultContextGuard = { capture: capturePersistenceContext, isCurrent: isPersistenceContextCurrent };
function staleContextError() {
  return Object.assign(new Error('Il contesto del calendario non è più attuale.'), { code: 'stale-request' });
}
function capturePublication(state, guard) {
  const context = guard.capture();
  const id = state.activeCalendarId;
  const revision = state.calendarRevision;
  return () => !!context && guard.isCurrent(context) &&
    state.activeCalendarId === id && state.calendarRevision === revision;
}

function validateLoadedCalendar(result, expectedCalendarId = result?.calendar?.id) {
  if (!result?.ok) {
    throw result?.error || new Error('Caricamento del calendario non riuscito.');
  }
  const calendarId = result.calendar?.id;
  const revision = result.revision;
  const shifts = result.shifts;
  const shiftTypes = result.shiftTypes;
  let shiftsPrototype;
  try {
    shiftsPrototype = shifts !== null && typeof shifts === 'object'
      ? Object.getPrototypeOf(shifts)
      : undefined;
  } catch (error) {
    throw new Error('La mappa turni del calendario non è valida.', { cause: error });
  }
  if (typeof expectedCalendarId !== 'string' || !expectedCalendarId.trim()
    || calendarId !== expectedCalendarId
    || !Number.isSafeInteger(revision) || revision < 0
    || !Number.isSafeInteger(result.calendar?.revision) || result.calendar.revision < 0
    || result.calendar.revision !== revision
    || (shiftsPrototype !== Object.prototype && shiftsPrototype !== null)
    || !Array.isArray(shiftTypes)) {
    throw new Error('Il calendario caricato non contiene uno stato valido e completo.');
  }

  return { calendarId, revision, shifts, shiftTypes };
}

function validateSnapshotShifts(shifts) {
  const shiftIds = new Set();
  for (const [date, entries] of Object.entries(shifts)) {
    if (!Array.isArray(entries) || !getShiftInterval(date, { kind: 'all-day' }).valid) {
      throw new Error(`Giornata non valida nello snapshot: ${date}.`);
    }

    for (const [index, entry] of entries.entries()) {
      const location = `Turno ${index + 1} della giornata ${date}`;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error(`${location}: voce non valida.`);
      }
      if (typeof entry.id !== 'string' || !entry.id.trim() || shiftIds.has(entry.id)) {
        throw new Error(`${location}: identificativo assente, non valido o duplicato.`);
      }
      if (typeof entry.typeId !== 'string' || !entry.typeId.trim()) {
        throw new Error(`${location}: identificativo della tipologia non valido.`);
      }
      if (entry.kind === 'all-day'
        && (entry.startTime !== undefined || entry.endTime !== undefined || entry.endDate !== undefined)) {
        throw new Error(`${location}: un turno a giornata intera non può specificare orari o una data finale.`);
      }
      if (entry.kind === 'timed' && (typeof entry.startTime !== 'string' || typeof entry.endTime !== 'string')) {
        throw new Error(`${location}: gli orari devono essere stringhe.`);
      }

      const interval = getShiftInterval(date, entry);
      if (!interval.valid) throw new Error(`${location}: ${interval.error}`);
      shiftIds.add(entry.id);
    }
  }
}

/** Loads the bootstrapped local calendar into the shared application state. */
export async function loadActiveCalendarIntoState(state, initializeCalendar = persistence.initializeCalendar) {
  const result = await initializeCalendar();
  const snapshot = validateLoadedCalendar(result);

  state.activeCalendarId = snapshot.calendarId;
  state.calendarRevision = snapshot.revision;
  state.shifts = snapshot.shifts;
  state.shiftTypes = snapshot.shiftTypes;
  return result;
}

/** Reloads the latest persisted active-calendar snapshot without saving or merging. */
export async function reloadActiveCalendarState(state, { guard = defaultContextGuard, load = persistence.loadCalendarState } = {}) {
  const isCurrent = capturePublication(state, guard);
  const activeCalendarId = state.activeCalendarId;
  if (typeof activeCalendarId !== 'string' || !activeCalendarId.trim()) {
    throw new Error('L’identificativo del calendario attivo non è valido.');
  }

  const result = await load(activeCalendarId);
  if (!isCurrent()) throw staleContextError();
  if (!result) throw Object.assign(new Error('Il calendario attivo non è più disponibile.'), { code: 'calendar-not-found' });
  const snapshot = validateLoadedCalendar({ ok: true, ...result }, activeCalendarId);
  validateSnapshotShifts(snapshot.shifts);

  state.shifts = snapshot.shifts;
  state.shiftTypes = snapshot.shiftTypes;
  state.calendarRevision = snapshot.revision;
  if (state.calendarConflict?.calendarId === activeCalendarId) {
    state.calendarConflict = null;
  }
  return result;
}

/** Reads and validates a calendar without changing the active state. */
export async function loadValidatedCalendarSnapshot(calendarId, load = persistence.loadCalendarState) {
  const result = await load(calendarId);
  if (!result) throw new Error('Il calendario richiesto non è disponibile.');

  const snapshot = validateLoadedCalendar({ ok: true, ...result }, calendarId);
  const name = result.calendar.name;
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error('Il calendario richiesto non ha un nome valido.');
  }
  validateSnapshotShifts(snapshot.shifts);
  return result;
}

/** Installs a snapshot returned by loadValidatedCalendarSnapshot. */
export function installCalendarSnapshot(state, snapshot) {
  Object.assign(state, {
    activeCalendarId: snapshot.calendar.id,
    activeCalendarName: snapshot.calendar.name,
    calendarRevision: snapshot.revision,
    shifts: snapshot.shifts,
    shiftTypes: snapshot.shiftTypes,
    calendarConflict: null
  });
}

/** Loads and activates an existing calendar. Callers coordinate with pending operations. */
export async function switchActiveCalendar(state, calendarId, { guard = defaultContextGuard, load = persistence.loadCalendarState } = {}) {
  const isCurrent = capturePublication(state, guard);
  const result = await loadValidatedCalendarSnapshot(calendarId, load);
  if (!isCurrent()) throw staleContextError();
  installCalendarSnapshot(state, result);
  return result;
}

/** Saves the current calendar snapshot and advances its revision only after success. */
export function createActiveCalendarSaver(state, persistCalendar = persistence.saveCalendarState, guard = defaultContextGuard) {
  return async currentState => {
    if (typeof state.activeCalendarId !== 'string' || !state.activeCalendarId.trim()
      || !Number.isSafeInteger(state.calendarRevision) || state.calendarRevision < 0) {
      return {
        ok: false,
        conflict: false,
        pending: false,
        status: 'error',
        backend: null,
        error: new Error('Il calendario attivo o la revisione corrente non sono validi.')
      };
    }

    if (state.calendarConflict?.calendarId === state.activeCalendarId) {
      return {
        ok: false,
        conflict: false,
        pending: true,
        status: 'pending-realignment',
        backend: null,
        error: new Error('Il calendario deve essere riallineato prima di poter salvare nuove modifiche.')
      };
    }

    const isCurrent = capturePublication(state, guard);
    let result;
    try {
      if (!isCurrent()) throw staleContextError();
      result = await persistCalendar(state.activeCalendarId, currentState, state.calendarRevision);
    } catch (error) {
      return { ok: false, conflict: false, pending: false, status: 'error', backend: null, error };
    }

    if (!isCurrent()) {
      return { ok: false, conflict: false, pending: false, status: 'error',
        backend: result?.backend ?? null, error: staleContextError(),
        committed: result?.ok === true };
    }
    if (!result?.ok) {
      if (result?.error?.code === 'calendar-not-found') {
        return { ...result, conflict: false, pending: false, status: 'calendar-not-found' };
      }
      if (result?.conflict === true) {
        state.calendarConflict = {
          calendarId: state.activeCalendarId,
          expectedRevision: state.calendarRevision
        };
        return { ...result, pending: false, status: 'conflict' };
      }
      return { ...result, conflict: false, pending: false, status: 'error' };
    }
    if (!Number.isSafeInteger(result.revision) || result.revision < 0) {
      return {
        ok: false,
        conflict: false,
        pending: false,
        status: 'error',
        backend: result.backend || null,
        error: new Error('Il salvataggio non ha restituito una revisione valida.')
      };
    }

    state.calendarRevision = result.revision;
    return { ...result, conflict: false, pending: false, status: 'saved' };
  };
}

/** Normalizes loaded shifts and persists only when their serialized value changes. */
export async function normalizeActiveCalendarShifts(state, persistState) {
  const originalShifts = state.shifts;
  let normalized;
  try {
    normalized = normalizeShifts(originalShifts);
  } catch (error) {
    return { ok: false, stage: 'normalize', error };
  }

  if (normalized.anomalies.length > 0) {
    return { ok: false, stage: 'anomalies', anomalies: normalized.anomalies };
  }

  for (const [date, entries] of Object.entries(normalized.shifts)) {
    if (entries.length === 0) delete normalized.shifts[date];
  }

  let originalSnapshot;
  let normalizedSnapshot;
  try {
    originalSnapshot = JSON.stringify(originalShifts);
    normalizedSnapshot = JSON.stringify(normalized.shifts);
  } catch (error) {
    return { ok: false, stage: 'compare', error };
  }

  if (originalSnapshot === normalizedSnapshot) return { ok: true, changed: false };

  state.shifts = normalized.shifts;
  let saveResult;
  try {
    saveResult = await persistState(state);
  } catch (error) {
    state.shifts = originalShifts;
    return { ok: false, stage: 'save', error };
  }

  if (!saveResult?.ok) {
    state.shifts = originalShifts;
    return {
      ok: false,
      stage: 'save',
      error: saveResult?.error || new Error('Esito del salvataggio non valido.'),
      saveResult
    };
  }

  return { ok: true, changed: true, saveResult };
}
