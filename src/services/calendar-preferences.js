const LAST_ACTIVE_CALENDAR_KEY = 'turni:lastActiveCalendarId';

function isValidCalendarId(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Returns the stored calendar ID, or null if absent, invalid or unreadable. */
export function readLastActiveCalendarId() {
  try {
    const calendarId = globalThis.localStorage.getItem(LAST_ACTIVE_CALENDAR_KEY);
    return isValidCalendarId(calendarId) ? calendarId : null;
  } catch {
    return null;
  }
}

/** Returns { ok: true, changed } or { ok: false, error }. */
export function saveLastActiveCalendarId(calendarId) {
  if (!isValidCalendarId(calendarId)) {
    return { ok: false, error: new TypeError('L’identificativo del calendario deve essere una stringa non vuota.') };
  }

  try {
    const storage = globalThis.localStorage;
    if (storage.getItem(LAST_ACTIVE_CALENDAR_KEY) === calendarId) {
      return { ok: true, changed: false };
    }
    storage.setItem(LAST_ACTIVE_CALENDAR_KEY, calendarId);
    return { ok: true, changed: true };
  } catch (error) {
    return { ok: false, error };
  }
}
