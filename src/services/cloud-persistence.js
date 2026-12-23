/**
 * Read-only cloud implementation of the calendar persistence boundary.
 * Never falls back to local storage. Consumers must also guard publication
 * after awaiting these methods using their captured application context.
 */
export function createCloudPersistence({ provider, applicationContext }) {
  function error(code) {
    return Object.assign(new Error('Operazione cloud non disponibile: ' + code), { code });
  }

  async function read(operation) {
    const captured = applicationContext.getContext();
    if (captured?.backend !== 'supabase') throw error('session-required');
    const result = await operation();
    if (!applicationContext.isCurrent(captured)) throw error('stale-request');
    if (!result?.ok) throw error(result?.code ?? 'request-failed');
    if (!provider.isCurrent(result)) throw error('stale-request');
    return result.data;
  }

  const listCalendars = () => read(() => provider.listCalendars());
  const loadCalendarState = id => read(() => provider.loadCalendarState(id));
  const denied = async () => ({ ok: false, backend: 'supabase', conflict: false, error: error('read-only') });
  const deniedRead = async () => { throw error('unsupported-operation'); };
  async function initializeCalendar() {
    // Cloud initialization is deliberately explicit: no implicit creation
    // or selection of a calendar, including when the catalog is empty.
    return { ok: false, backend: 'supabase', error: error('calendar-selection-required') };
  }

  return Object.freeze({
    initializeCalendar,
    listCalendars,
    readExistingCalendarCatalog: listCalendars,
    loadCalendarState,
    createCalendar: denied,
    renameCalendar: denied,
    deleteCalendar: denied,
    saveCalendarState: denied,
    ensureCalendarOriginId: deniedRead,
    readAllCalendarSnapshots: deniedRead,
    importCalendarSnapshots: deniedRead
  });
}
