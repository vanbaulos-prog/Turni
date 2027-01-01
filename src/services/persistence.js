import { applicationCloud } from './application-cloud.js';
import { localPersistence } from './local-persistence.js';
import { createApplicationContext } from './application-context.js';
import { createCloudPersistence } from './cloud-persistence.js';
import { createPersistenceRouter } from './persistence-router.js';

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
 * The shared router starts in local mode; cloud activation is not exposed yet.
 * Existing legacy
 * APIs and pure data helpers remain exported by storage.js for compatibility.
 */


/**
 * Creates an isolated persistence boundary for an application lifecycle.
 * No global backend mutation, authentication, storage access or UI side effects.
 * The caller owns session transitions and must coordinate UI publication.
 * cloudSaveAdapter is an optional, already authenticated isolated adapter.
 * cloudSave is a separate capability: legacy saveCalendarState and UI guards
 * remain read-only in cloud mode. Confirmed results require cloudSave.isCurrent
 * immediately before a future controller publishes data or advances revision.
 * cloudCreateAdapter is the optional ordinary-session creation capability.
 * cloudCreate.prepareCreateAttempt is asynchronous (lazy identity verification).
 * Its results never activate a calendar; check cloudCreate.isCurrent and refresh.
 */
export function createApplicationPersistence({ cloudProvider, local = localPersistence, cloudSaveAdapter = null, cloudCreateAdapter = null, cloudActionsAdapter = null } = {}) {
  const applicationContext = createApplicationContext({ cloudProvider });
  const cloud = createCloudPersistence({ provider: cloudProvider, applicationContext });
  const router = createPersistenceRouter({ applicationContext, local, cloud, cloudSaveAdapter, cloudCreateAdapter, cloudActionsAdapter });
  return Object.freeze({
    persistence: router.persistence,
    // Explicit route only; existing UI/legacy mutations stay guarded.
    cloudSave: router.cloudSave,
    cloudCreate: router.cloudCreate,
    cloudActions: router.cloudActions,
    applicationContext,
    transition: router.transition,
    get busy() { return router.busy; }
  });
}

// One stable boundary for all existing consumers. No cloud session is configured.
export const applicationPersistence = createApplicationPersistence({
  cloudProvider: applicationCloud, cloudSaveAdapter: applicationCloud, cloudCreateAdapter: applicationCloud, cloudActionsAdapter: applicationCloud
});
export const persistence = applicationPersistence.persistence;

// Read-only context access for publication guards in existing consumers.
export const capturePersistenceContext = applicationPersistence.applicationContext.getContext;
export const isPersistenceContextCurrent = applicationPersistence.applicationContext.isCurrent;
