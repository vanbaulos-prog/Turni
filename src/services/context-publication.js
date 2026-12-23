import { installCalendarSnapshot } from './active-calendar.js';

export function clearContextData(state, catalog) {
  Object.assign(state, {
    activeCalendarId: null, activeCalendarName: '', calendarRevision: null,
    shifts: {}, shiftTypes: [], calendarConflict: null
  });
  catalog.splice(0, catalog.length);
}

/** Synchronous publication of data already validated by loadContextData. */
export function publishContextData({ state, catalog, data, context, isCurrent }) {
  if (!context || !isCurrent(context)) {
    throw Object.assign(new Error('Contesto non più attuale.'), { code: 'stale-request' });
  }
  if (!Array.isArray(data?.catalog)
    || (data.snapshot ? !data.catalog.some(entry => entry.id === data.snapshot.calendar.id)
      : context.backend !== 'supabase' || data.catalog.length !== 0)) {
    throw new Error('Dati del contesto incoerenti.');
  }
  clearContextData(state, catalog);
  catalog.push(...data.catalog);
  if (data.snapshot) installCalendarSnapshot(state, data.snapshot);
  return Object.freeze({
    hasCalendar: !!data.snapshot,
    canWrite: context.backend === 'local' && !!data.snapshot
  });
}
