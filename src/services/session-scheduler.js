// No token storage or network access: the lifecycle owns authentication.
export function createSessionScheduler({
  getContext, refresh, expire, now = Date.now,
  setTimer = setTimeout, clearTimer = clearTimeout,
  leadMs = 60000, retryMs = 1000, recoverExpired = false
}) {
  let timer = null;
  let deadline = null;
  let generation = 0;
  let running = false;
  let recovering = false;
  function cancelTimer() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }
  function stop() {
    generation++;
    cancelTimer();
    deadline = null;
    recovering = false;
  }
  function schedule(delay) {
    cancelTimer();
    const epoch = generation;
    timer = setTimer(() => { if (epoch !== generation) return; timer = null; void check(); }, Math.max(0, Math.min(delay, 2147483647)));
  }
  function start() {
    stop();
    const context = getContext();
    if (!context || !Number.isFinite(context.expiresAt)) return false;
    deadline = context.expiresAt;
    schedule(deadline - now() - leadMs);
    return true;
  }
  async function check() {
    if (deadline === null || running) return;
    cancelTimer();
    const epoch = generation;
    running = true;
    try {
      const remaining = deadline - now();
      const context = getContext();
      if (remaining <= 0 || (!context && !recovering)) {
        if (recoverExpired && remaining <= 0) {
          const restored = await refresh();
          if (epoch !== generation) return;
          if (restored?.ok && getContext()) { start(); return; }
          if (restored?.code === 'operation-pending') { schedule(retryMs); return; }
        }
        const result = await expire();
        if (epoch !== generation) return;
        if (result?.code === 'operation-pending') schedule(retryMs);
        else stop();
        return;
      }
      if (!recovering && remaining > leadMs) {
        schedule(remaining - leadMs);
        return;
      }
      const result = await refresh();
      if (epoch !== generation) return;
      if (result?.ok && getContext()) start();
      else if (result?.code === 'operation-pending') schedule(Math.min(retryMs, Math.max(0, deadline - now())));
      else if (result?.retryable === true && now() < deadline) {
        recovering = true;
        schedule(Math.min(retryMs, deadline - now()));
      } else {
        // A failed refresh may already have cleared the verified context.
        const expired = await expire();
        if (epoch !== generation) return;
        if (expired?.code === 'operation-pending') schedule(retryMs);
        else stop();
      }
    } catch {
      if (epoch === generation) schedule(retryMs);
    } finally {
      running = false;
    }
  }
  return Object.freeze({ start, stop, check });
}
