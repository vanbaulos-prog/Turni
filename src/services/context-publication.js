import { installCalendarSnapshot } from './active-calendar.js';
import { loadContextData } from './context-data.js';

/** Bind the validated read selection before exposing its controls/writer. */
export function selectCalendarForPublication(applicationContext, context, data) {
  if (!applicationContext.isCurrent(context)) throw Object.assign(new Error('Contesto non più attuale.'), { code: 'stale-request' });
  if (context.backend !== 'supabase') return context;
  if (!data?.snapshot && Array.isArray(data?.catalog) && data.catalog.length === 0) return context;
  const selected = data?.catalog?.find(entry => entry.id === data.snapshot?.calendar?.id);
  if (!selected || !['owner', 'editor', 'viewer'].includes(selected.role)) throw new Error('Selezione cloud incoerente.');
  const next = applicationContext.selectCalendar(context, selected.id, selected.role);
  if (!next) throw Object.assign(new Error('Contesto non più attuale.'), { code: 'stale-request' });
  return next;
}

/** Explicit switch: fresh catalog/role and snapshot; no stale role or local fallback. */
export async function activateCloudCalendar({ state, catalog, boundary, calendarId }) {
  const context = boundary.applicationContext.getContext();
  if (context?.backend !== 'supabase') throw new Error('Contesto cloud richiesto.');
  const data = await loadContextData(context, boundary.persistence, { preferredId: calendarId });
  if (data.snapshot?.calendar.id !== calendarId) throw Object.assign(new Error('Calendario non più accessibile.'), { code: 'calendar-not-found' });
  const selected = selectCalendarForPublication(boundary.applicationContext, context, data);
  publishContextData({ state, catalog, data, context: selected, isCurrent: boundary.applicationContext.isCurrent });
  return selected;
}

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
