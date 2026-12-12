import { initializeLocalCalendar, loadCalendarState, saveCalendarState } from './storage.js';
import { normalizeShifts } from './shift-utils.js';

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

/** Loads the bootstrapped local calendar into the shared application state. */
export async function loadActiveCalendarIntoState(state, initializeCalendar = initializeLocalCalendar) {
  const result = await initializeCalendar();
  const snapshot = validateLoadedCalendar(result);

  state.activeCalendarId = snapshot.calendarId;
  state.calendarRevision = snapshot.revision;
  state.shifts = snapshot.shifts;
  state.shiftTypes = snapshot.shiftTypes;
  return result;
}

/** Reloads the latest persisted active-calendar snapshot without saving or merging. */
export async function reloadActiveCalendarState(state) {
  const activeCalendarId = state.activeCalendarId;
  if (typeof activeCalendarId !== 'string' || !activeCalendarId.trim()) {
    throw new Error('L’identificativo del calendario attivo non è valido.');
  }

  const result = await loadCalendarState(activeCalendarId);
  if (!result) throw new Error('Il calendario attivo non è più disponibile.');
  const snapshot = validateLoadedCalendar({ ok: true, ...result }, activeCalendarId);

  state.shifts = snapshot.shifts;
  state.shiftTypes = snapshot.shiftTypes;
  state.calendarRevision = snapshot.revision;
  if (state.calendarConflict?.calendarId === activeCalendarId) {
    state.calendarConflict = null;
  }
  return result;
}

/** Saves the current calendar snapshot and advances its revision only after success. */
export function createActiveCalendarSaver(state, persistCalendar = saveCalendarState) {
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

    let result;
    try {
      result = await persistCalendar(state.activeCalendarId, currentState, state.calendarRevision);
    } catch (error) {
      return { ok: false, conflict: false, pending: false, status: 'error', backend: null, error };
    }

    if (!result?.ok) {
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
