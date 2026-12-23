import { localPersistence } from './local-persistence.js';

/**
 * Calendar persistence boundary shared by startup, editors, catalog and exports.
 *
 * All methods are asynchronous. Snapshots retain the existing calendar metadata,
 * date-keyed shifts and shiftTypes. No caller-owned draft is stored separately.
 *
 * initializeCalendar() returns { ok, created, calendar, revision, shifts, shiftTypes }
 * or { ok: false, error }, choosing/creating the initial calendar as before.
 * listCalendars() returns the ordered catalog and may initialize local storage.
 * readExistingCalendarCatalog() returns the existing catalog without creating or
 * upgrading storage; absent storage gives [], unavailable storage rejects.
 * loadCalendarState(id) returns { calendar, revision, shifts, shiftTypes } or null.
 * createCalendar(options) returns { ok, calendar } or the existing failure result.
 * renameCalendar(id, name, expectedRevision) returns the updated calendar/result.
 * deleteCalendar(id, expectedRevision, options) retains replacement validation.
 * saveCalendarState(id, state, expectedRevision) commits a complete snapshot and
 * returns { ok: true, backend, revision } only after transaction completion.
 * Revision conflicts, missing calendars and failures retain their current codes
 * and result shapes; callers preserve proposals and handle rollback as before.
 * ensureCalendarOriginId(id) backfills an absent origin without changing revision.
 * readAllCalendarSnapshots() returns one transactionally coherent catalog/data set.
 * importCalendarSnapshots(validated) atomically adds calendars, returning the actual
 * IDs, names and origins chosen at commit; it rejects if the transaction fails.
 * Catalog/snapshot reads reject storage failures, preserving each API's behavior.
 *
 * The implementation is selected once for the whole application. Existing legacy
 * APIs and pure data helpers remain exported by storage.js for compatibility.
 */
export const persistence = localPersistence;
