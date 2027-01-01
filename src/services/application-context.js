/**
 * Isolated application context. No storage, DOM or backend switching side effects.
 * Consumers must check the captured context immediately before publishing data.
 */
export function createApplicationContext({ cloudProvider } = {}) {
  let generation = 0;
  let backend = 'local';
  let session = null;
  let calendarId = null;
  let role = null;

  function clearCalendar() {
    calendarId = null;
    role = null;
  }

  function useLocal() {
    generation++;
    backend = 'local';
    session = null;
    clearCalendar();
    return getContext();
  }

  function useCloud() {
    generation++;
    backend = 'supabase';
    session = cloudProvider?.getContext() ?? null;
    clearCalendar();
    return getContext();
  }

  function invalidate() {
    generation++;
    session = null;
    clearCalendar();
  }

  function getContext() {
    if (backend === 'supabase' && (!session ||
      !cloudProvider?.isCurrent({ ok: true, context: session }))) return null;
    return Object.freeze({
      backend, generation, userId: session?.userId ?? null,
      calendarId, role, canWrite: backend === 'local'
    });
  }

  function isCurrent(captured) {
    const current = getContext();
    return !!current && !!captured &&
      current.backend === captured.backend &&
      current.generation === captured.generation &&
      current.userId === captured.userId &&
      current.calendarId === captured.calendarId;
  }

  function selectCalendar(captured, id, calendarRole = null) {
    if (!isCurrent(captured) || typeof id !== 'string' || !id.trim()) return null;
    if (backend === 'supabase' && !['owner', 'editor', 'viewer'].includes(calendarRole)) return null;
    generation++;
    calendarId = id;
    role = backend === 'supabase' ? calendarRole : null;
    return getContext();
  }

  function canWrite(captured) {
    return isCurrent(captured) && backend === 'local';
  }

  function clearSelection(captured) {
    if (!isCurrent(captured) || backend !== 'supabase') return null;
    generation++; clearCalendar(); return getContext();
  }

  return Object.freeze({ useLocal, useCloud, invalidate, getContext, isCurrent, selectCalendar, clearSelection, canWrite });
}
