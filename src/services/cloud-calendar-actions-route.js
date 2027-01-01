/** Binds an account-owned action to the complete application context, including selection. */
export function createCalendarActionsRoute({ applicationContext, adapter, begin = () => {}, end = () => {} }) {
  if (adapter != null && ['getContext','isCurrent','listCalendars','calendarActionCapabilities','prepareCalendarAction',
    'sendCalendarAction','replayCalendarAction','readCalendarAction','releaseCalendarAction','invalidateCalendarActions']
    .some(method => typeof adapter[method] !== 'function')) throw new TypeError('invalid-cloud-calendar-actions-adapter');
  const attempts = new WeakMap(), results = new WeakMap();
  let scope = null;
  const failure = (code, outcome = 'not-sent') => ({ ok: false, code, outcome });
  const current = entry => applicationContext.isCurrent(entry.context)
    && adapter?.isCurrent({ ok: true, context: entry.adapterContext });
  async function prepareCalendarAction(input) {
    const context = applicationContext.getContext();
    if (!adapter || context?.backend !== 'supabase' || !context.userId) return failure('calendar-action-not-allowed');
    if (!input || !['rename','delete'].includes(input.kind)) return failure('invalid-calendar-action');
    if (scope && !current(scope)) { adapter.invalidateCalendarActions(); scope = null; }
    const adapterContext = adapter.getContext();
    if (adapterContext?.userId !== context.userId) return failure('session-context-mismatch');
    // A committed delete may already be absent from the catalog while its
    // response is still uncertain. Resolve the existing scoped attempt first;
    // a fresh catalog/role lookup cannot classify that pending operation.
    if (scope?.pending) return failure('calendar-action-pending');
    begin();
    try {
      const catalog = await adapter.listCalendars();
      if (!applicationContext.isCurrent(context) || !adapter.isCurrent(catalog)) return failure('stale-request');
      if (catalog.data.find(row => row.id === input.calendarId)?.role !== 'owner') return failure('calendar-action-not-allowed');
      const capability = await adapter.calendarActionCapabilities();
      if (!applicationContext.isCurrent(context) || !adapter.isCurrent({ok:true,context:adapterContext})) return failure('stale-request');
      if (!capability.ok || capability[input.kind] !== true) return failure('calendar-action-unavailable');
      const prepared = adapter.prepareCalendarAction({ ...input, activeCalendarId: context.calendarId });
      if (!prepared.ok) return prepared;
      const attempt = Object.freeze({ ...prepared.attempt });
      const entry = { context, adapterContext, handle: prepared.attempt, task: null, pending: false };
      scope = entry; attempts.set(attempt,entry);
      return { ...prepared, context, attempt };
    } finally { end(); }
  }
  function operation(attempt, method) {
    const entry = attempts.get(attempt);
    if (!entry || !current(entry)) return Promise.resolve(failure('stale-request','uncertain'));
    if (entry.task) return entry.task;
    begin();
    entry.pending = true;
    const task = (async () => {
      const result = await adapter[method](entry.handle);
      if (!current(entry)) return failure('stale-request','uncertain');
      if (!result.ok) { if (result.outcome === 'rejected') entry.pending = false; return result; }
      if (!adapter.isCurrent(result) || result.operationId !== attempt.operationId || result.calendarId !== attempt.calendarId
        || result.outcome !== 'confirmed') return failure('response-uncertain','uncertain');
      const confirmed = Object.freeze({ ...result, context: entry.context }); results.set(confirmed,{ entry, result }); return confirmed;
    })().catch(() => failure('response-uncertain','uncertain')).finally(() => { entry.task = null; end(); });
    entry.task = task; return task;
  }
  return Object.freeze({ prepareCalendarAction,
    sendCalendarAction: attempt => operation(attempt,'sendCalendarAction'),
    replayCalendarAction: attempt => operation(attempt,'replayCalendarAction'),
    readCalendarAction: attempt => operation(attempt,'readCalendarAction'),
    releaseCalendarAction(attempt) { const entry = attempts.get(attempt); if (entry) { adapter.releaseCalendarAction(entry.handle); entry.pending = false; } },
    hasPending: () => !!scope?.pending && current(scope),
    isCurrent(result) { const known = results.get(result); return !!known && current(known.entry) && adapter.isCurrent(known.result); }
  });
}
