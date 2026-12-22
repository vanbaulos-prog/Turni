// Material CalendarDatePicker/PageView, Flutter 3.22.0 pin FE.
// Recognition slop from computeHitSlop (18 touch/pen, 1 mouse). A deliberate
// distance-only Web command commits at half a grid, then uses existing motion.
// Full source references and differences are documented in motion-specification.
export function createCalendarSwipe(grid, { canNavigate, navigate }) {
  const host = globalThis.window;
  const document = globalThis.document;
  if (typeof host?.PointerEvent !== 'function' || typeof host.addEventListener !== 'function'
    || typeof grid?.setPointerCapture !== 'function' || typeof grid.releasePointerCapture !== 'function') return null;

  let gesture;
  let suppressClick = false;
  const listeners = [];
  const listen = (target, type, callback, options) => {
    target?.addEventListener?.(type, callback, options);
    listeners.push(() => target?.removeEventListener?.(type, callback, options));
  };
  const available = () => grid.isConnected && grid.getAttribute('role') === 'grid'
    && grid.getClientRects().length && !document.hidden && canNavigate();

  function cancel() {
    const previous = gesture;
    gesture = undefined;
    grid.classList.remove('calendar-swipe-dragging');
    if (previous?.horizontal) {
      suppressClick = true;
      try { grid.releasePointerCapture(previous.id); } catch { /* Capture may already be released. */ }
    }
  }

  function down(event) {
    if (gesture) { if (event.pointerId !== gesture.id) cancel(); return; }
    if (event.isPrimary === false || event.button !== 0) return;
    suppressClick = false;
    if (!['touch', 'mouse', 'pen'].includes(event.pointerType)
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !available()) return;
    const rect = grid.getBoundingClientRect();
    if (!(rect.width > 0) || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    gesture = {
      id: event.pointerId, x: event.clientX, y: event.clientY, width: rect.width,
      slop: event.pointerType === 'mouse' ? 1 : 18, horizontal: false
    };
  }

  function move(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (!available() || (event.buttons !== undefined && event.buttons !== 1)) { cancel(); return; }
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) { cancel(); return; }
    if (!gesture.horizontal) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= gesture.slop) return;
      if (Math.abs(dy) >= Math.abs(dx)) { cancel(); return; }
      gesture.horizontal = true;
      suppressClick = true;
      try { grid.setPointerCapture(gesture.id); } catch { cancel(); return; }
      grid.classList.add('calendar-swipe-dragging');
    }
    if (event.cancelable) event.preventDefault();
  }

  function up(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const current = gesture;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    const accepted = current.horizontal && available() && Math.abs(dx) >= current.width / 2
      && Math.abs(dx) > Math.abs(dy);
    // Invalidate ownership before capture release, rendering or another input.
    cancel();
    if (accepted) navigate(dx < 0 ? 1 : -1);
  }

  listen(grid, 'pointerdown', down, true);
  listen(host, 'pointerdown', event => { if (gesture && gesture.id !== event.pointerId) cancel(); }, true);
  listen(host, 'pointermove', move, { capture: true, passive: false });
  listen(host, 'pointerup', up, true);
  listen(host, 'pointercancel', event => { if (event.pointerId === gesture?.id) cancel(); }, true);
  listen(grid, 'lostpointercapture', event => {
    if (event.pointerId === gesture?.id && gesture.horizontal && !grid.hasPointerCapture?.(event.pointerId)) cancel();
  });
  listen(grid, 'click', event => {
    // Keyboard/assistive activation remains available. The next pointerdown
    // resets suppression, so a later tap never inherits a cancelled drag.
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  listen(grid, 'dragstart', event => { if (gesture) event.preventDefault(); });
  listen(host, 'keydown', cancel, true);
  listen(host, 'scroll', cancel, { capture: true, passive: true });
  listen(host, 'resize', cancel);
  listen(host, 'blur', cancel);
  listen(host, 'pagehide', cancel);
  listen(host.visualViewport, 'resize', cancel);
  listen(host.visualViewport, 'scroll', cancel);
  listen(document, 'visibilitychange', cancel);
  grid.classList.add('calendar-swipe-ready');
  return {
    cancel,
    destroy() {
      cancel();
      for (const dispose of listeners) dispose();
      grid.classList.remove('calendar-swipe-ready');
      suppressClick = false;
    }
  };
}
