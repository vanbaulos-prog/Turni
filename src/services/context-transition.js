/**
 * Coordinates backend changes without owning DOM or authentication.
 * The caller must block all interaction while suspended, including drafts,
 * and must not bypass the router or change session during local writes.
 */
export function createContextTransition({ boundary, coordinator, suspend, clear, load, publish, resume, select = context => context }) {
  let pending = false;
  const failure = code => ({ ok: false, code });

  async function change(mode) {
    if (mode !== 'local' && mode !== 'supabase') return failure('invalid-backend');
    if (pending || boundary.busy || coordinator.busy) return failure('operation-pending');
    pending = true;
    try {
      suspend();
      let captured = boundary.transition(mode);
      clear();
      if (!captured) return failure('session-required');
      const data = await load(captured, boundary.persistence);
      if (!boundary.applicationContext.isCurrent(captured)) return failure('stale-request');
      captured = select(captured, data);
      if (!captured || !boundary.applicationContext.isCurrent(captured)) return failure('stale-request');
      // Publication and resume must be synchronous; no await between guard and install.
      publish(data, captured);
      if (!boundary.applicationContext.isCurrent(captured)) {
        clear();
        return failure('stale-request');
      }
      resume(captured);
      return { ok: true, context: captured };
    } catch (error) {
      // Fail closed; do not restore the previous account's presentation.
      clear();
      return failure(error?.code ?? 'transition-failed');
    } finally {
      pending = false;
    }
  }

  return Object.freeze({ change, get busy() { return pending; } });
}
