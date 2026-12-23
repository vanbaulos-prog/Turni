import { loadValidatedCalendarSnapshot } from './active-calendar.js';

/** Read a context's data without mutating application state or local preferences. */
export async function loadContextData(context, persistence, { preferredId } = {}) {
  const catalog = await persistence.listCalendars();
  if (!Array.isArray(catalog)) throw new Error('Catalogo non valido.');
  const ids = new Set();
  for (const entry of catalog) {
    if (typeof entry?.id !== 'string' || !entry.id.trim() || ids.has(entry.id)
      || typeof entry.name !== 'string' || !entry.name.trim()
      || (context.backend === 'supabase' && !['owner', 'editor', 'viewer'].includes(entry.role))) {
      throw new Error('Voce del catalogo non valida.');
    }
    ids.add(entry.id);
  }
  if (catalog.length === 0) {
    if (context.backend === 'supabase') return { catalog, snapshot: null };
    throw new Error('Catalogo locale vuoto.');
  }
  const selected = catalog.find(entry => entry.id === preferredId)
    ?? (context.backend === 'local' ? catalog.find(entry => entry.id === 'local-default') : undefined)
    ?? catalog[0];
  const snapshot = await loadValidatedCalendarSnapshot(selected.id, id => persistence.loadCalendarState(id));
  return { catalog, snapshot };
}
