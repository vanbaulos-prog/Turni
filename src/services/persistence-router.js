const reads = ['listCalendars', 'readExistingCalendarCatalog', 'loadCalendarState', 'readAllCalendarSnapshots'];
const mutations = ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState', 'ensureCalendarOriginId', 'importCalendarSnapshots', 'initializeCalendar'];

/**
 * Routes one operation to one backend, never falling back.
 * Backend transitions must use this router's transition method so that
 * pending local transactions cannot overlap a context change.
 * Direct context changes are detected but cannot undo committed writes.
 */
export function createPersistenceRouter({ applicationContext, local, cloud }) {
  let pending = 0;
  const error = code => Object.assign(new Error('Persistenza: ' + code), { code });

  async function invoke(method, args) {
    const captured = applicationContext.getContext();
    if (!captured) throw error('session-required');
    const target = captured.backend === 'local' ? local :
      captured.backend === 'supabase' ? cloud : null;
    if (captured.backend === 'supabase' && mutations.includes(method)) {
      if (['ensureCalendarOriginId', 'importCalendarSnapshots'].includes(method)) throw error('read-only');
      return { ok: false, backend: 'supabase', conflict: false,
        error: error(method === 'initializeCalendar' ? 'calendar-selection-required' : 'read-only') };
    }
    if (!target || typeof target[method] !== 'function') throw error('unsupported-operation');
    pending++;
    try {
      const result = await target[method](...args);
      if (!applicationContext.isCurrent(captured)) throw error('stale-request');
      return result;
    } catch (cause) {
      if (!applicationContext.isCurrent(captured)) throw error('stale-request');
      throw cause;
    } finally {
      pending--;
    }
  }

  function transition(mode) {
    if (mode !== 'local' && mode !== 'supabase') throw error('invalid-backend');
    if (pending !== 0) throw error('operation-pending');
    return mode === 'local' ? applicationContext.useLocal() : applicationContext.useCloud();
  }

  const persistence = Object.freeze(Object.fromEntries(
    [...reads, ...mutations].map(method => [method, (...args) => invoke(method, args)])
  ));
  return Object.freeze({ persistence, transition, get busy() { return pending !== 0; } });
}
