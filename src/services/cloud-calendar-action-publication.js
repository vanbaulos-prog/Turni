import { publishContextData } from './context-publication.js';

/** Publishes a reread only; a historical receipt is never an installable snapshot.
 * Deliberately separate from the router, which must not import active-calendar/persistence.
 */
export function publishCalendarAction({ result, route, applicationContext, state, catalog, preserveBase = false }) {
  if (!route.isCurrent(result) || !result.refresh?.ok || !result.data) return false;
  const { snapshot, catalog: rows } = result.data;
  const before = applicationContext.getContext();
  const switchSelection = result.kind === 'delete' && state.activeCalendarId !== (snapshot?.calendar.id ?? null);
  if (switchSelection) {
    const row = rows.find(entry => entry.id === snapshot?.calendar.id);
    const selected = row ? applicationContext.selectCalendar(before,row.id,row.role) : applicationContext.clearSelection(before);
    if (!selected) return false;
    publishContextData({ state, catalog, data: result.data, context: selected, isCurrent: applicationContext.isCurrent });
  } else {
    // Keep every editor draft and snapshot. Do not advance its base revision if
    // the reread includes remote data that the editor has not incorporated.
    catalog.splice(0,catalog.length,...rows);
    const row = rows.find(entry => entry.id === state.activeCalendarId);
    if (row) state.activeCalendarName = row.name;
    if (!preserveBase && snapshot?.calendar.id === state.activeCalendarId
      && JSON.stringify(snapshot.shifts) === JSON.stringify(state.shifts)
      && JSON.stringify(snapshot.shiftTypes) === JSON.stringify(state.shiftTypes)) state.calendarRevision = snapshot.revision;
  }
  return { switchSelection };
}
