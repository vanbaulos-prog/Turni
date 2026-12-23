import {
  createCalendar,
  deleteCalendar,
  ensureCalendarOriginId,
  importCalendarSnapshots,
  initializeLocalCalendar,
  listCalendars,
  loadCalendarState,
  readAllCalendarSnapshots,
  readExistingCalendarCatalog,
  renameCalendar,
  saveCalendarState
} from './storage.js';

/** Local implementation of the calendar persistence contract, with unchanged transactions. */
export const localPersistence = Object.freeze({
  initializeCalendar: initializeLocalCalendar,
  listCalendars,
  readExistingCalendarCatalog,
  createCalendar,
  renameCalendar,
  deleteCalendar,
  loadCalendarState,
  saveCalendarState,
  ensureCalendarOriginId,
  readAllCalendarSnapshots,
  importCalendarSnapshots
});
