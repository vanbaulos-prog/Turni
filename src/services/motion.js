/** Shared Axis X: Flutter animations 2.0.11, bb97da8ec627466fdb45cdd36e2c0e35dee40e9e.
 * SharedAxisTransition + PageTransitionSwitcher. See docs/motion-specification.md.
 * The caller commits its UI synchronously, once; no application state or locks
 * belong here. Single-outgoing retargeting is a documented Web adaptation. */
function createSharedAxisMotion(content, viewport, steps = false, frameChange = false) {
  let active = null;
  let sequence = 0;
  const frameMetrics = () => {
    const host = globalThis.window;
    const visual = host?.visualViewport;
    return [host?.innerWidth, host?.innerHeight, visual?.width, visual?.height,
      visual?.scale, visual?.offsetTop, visual?.offsetLeft];
  };

  function cancel() {
    const effect = active;
    if (!effect) return;
    active = null; // Invalidate finished/rejected promises before cancellation.
    for (const dispose of effect.listeners) dispose();
    effect.observer?.disconnect();
    for (const animation of effect.animations) animation.cancel();
    effect.snapshot.remove();
    viewport.classList.remove('motion-shared-axis-active', 'motion-shared-axis-backward');
  }

  function prepare(direction) {
    const id = ++sequence;
    if (!content?.isConnected || !viewport?.isConnected
      || typeof content.animate !== 'function' || !('inert' in viewport)
      || viewport.firstElementChild !== content
      || typeof globalThis.getComputedStyle !== 'function') return null;
    const preference = globalThis.window?.matchMedia?.('(prefers-reduced-motion: no-preference)');
    if (!preference?.matches || typeof preference.addEventListener !== 'function') return null;
    if (!viewport.getClientRects().length || (!steps && content.contains(document.activeElement))) return null;

    // Read parameters before any snapshot insertion or UI writes.
    const style = getComputedStyle(content);
    const durationValue = style.getPropertyValue('--motion-duration-shared-axis').trim();
    const duration = /ms$/.test(durationValue) ? parseFloat(durationValue)
      : /s$/.test(durationValue) ? parseFloat(durationValue) * 1000 : NaN;
    const distanceValue = style.getPropertyValue('--motion-distance-shared-axis').trim();
    const distance = /px$/.test(distanceValue) ? parseFloat(distanceValue) : NaN;
    const easing = style.getPropertyValue('--motion-easing-legacy').trim();
    const fadeOutEasing = style.getPropertyValue('--motion-easing-legacy-accelerate').trim();
    const fadeInEasing = style.getPropertyValue('--motion-easing-legacy-decelerate').trim();
    const threshold = parseFloat(style.getPropertyValue('--motion-shared-axis-fade-threshold'));
    const hidden = parseFloat(style.getPropertyValue('--motion-opacity-hidden'));
    const visible = parseFloat(style.getPropertyValue('--motion-opacity-visible'));
    if (!(duration > 0) || !(distance > 0) || !easing || !fadeOutEasing || !fadeInEasing
      || !(threshold > 0 && threshold < 1)
      || !Number.isFinite(hidden) || !Number.isFinite(visible)) return null;

    // Sample before cancel(): canonical sequential fades leave at most one
    // surface visible. Preserve that surface, even when it is an older outgoing
    // copy, instead of flashing the latest live day at full opacity on a repeat.
    let source = viewport;
    let initialOpacity = parseFloat(style.opacity);
    if (active) {
      const outgoingOpacity = parseFloat(getComputedStyle(active.snapshot).opacity);
      if (outgoingOpacity > hidden) {
        source = active.snapshot;
        initialOpacity = outgoingOpacity;
      }
    }
    const sourceBody = source.firstElementChild;
    const initialTransform = getComputedStyle(sourceBody).transform;
    if (!Number.isFinite(initialOpacity)) return null;
    const snapshot = source.cloneNode(true);
    if (frameChange) {
      // The manual editor changes from page flow to a fixed mobile frame.
      // Preserve ID-dependent box styles before stripping identity from copies.
      const originals = [source, ...source.querySelectorAll('*')];
      const copies = [snapshot, ...snapshot.querySelectorAll('*')];
      const properties = ['display', 'position', 'inset', 'width', 'height', 'min-width', 'min-height',
        'max-width', 'max-height', 'margin', 'padding', 'border', 'border-radius', 'box-shadow',
        'overflow', 'font-size', 'line-height', 'order'];
      originals.forEach((node, index) => {
        if (!node.getAttribute('id')) return;
        const computed = getComputedStyle(node);
        for (const property of properties) {
          const value = computed.getPropertyValue(property);
          if (value) copies[index].style.setProperty(property, value);
        }
      });
      const bounds = source.getBoundingClientRect();
      Object.assign(snapshot.style, { position: 'fixed', inset: 'auto', top: `${bounds.top}px`,
        left: `${bounds.left}px`, width: `${bounds.width}px`, height: `${bounds.height}px` });
    }
    // Never clone a history of outgoing layers on rapid navigation.
    for (const previous of snapshot.querySelectorAll('.motion-shared-axis-snapshot')) previous.remove();
    snapshot.classList.remove('motion-shared-axis-active', 'motion-shared-axis-backward');
    // cloneNode copies no JS listeners. Strip identity and form association too:
    // cloned radios must never join the live group or change its selection.
    for (const node of [snapshot, ...snapshot.querySelectorAll('*')]) {
      for (const attribute of [...node.attributes]) {
        if (['id', 'name', 'for', 'form', 'autofocus', 'aria-labelledby',
          'aria-describedby', 'aria-controls', 'aria-owns', 'aria-live'].includes(attribute.name)
          || attribute.name.startsWith('on')) node.removeAttribute(attribute.name);
      }
      if (node.matches('input, button, select, textarea, a, summary, [tabindex], [contenteditable]')) {
        node.setAttribute('tabindex', '-1');
      }
    }
    snapshot.inert = true;
    snapshot.setAttribute('aria-hidden', 'true');
    snapshot.classList.add('motion-shared-axis-snapshot');
    const rect = steps ? viewport.getBoundingClientRect() : null;
    const ancestors = [];
    if (steps) {
      for (let node = viewport; node; node = node.parentElement) {
        ancestors.push({ node, top: node.scrollTop, left: node.scrollLeft });
      }
    }
    return { id, consumed: false, rect, ancestors, frameMetrics: frameChange ? frameMetrics() : null,
      snapshot, scrollTop: source.scrollTop, scrollLeft: source.scrollLeft,
      initialOpacity, initialTransform,
      direction: direction < 0 ? -1 : 1, duration, distance, easing, fadeOutEasing,
      fadeInEasing, threshold, hidden, visible, preference };
  }

  function discard(prepared) {
    if (!prepared || prepared.consumed) return;
    prepared.consumed = true;
    prepared.snapshot.remove();
  }

  function capture(direction = 1) {
    try { return prepare(direction); } catch { return null; }
  }

  function play(prepared) {
    if (!prepared || prepared.consumed || prepared.id !== sequence) { discard(prepared); return; }
    prepared.consumed = true;
    cancel();

    const effect = { snapshot: prepared.snapshot, animations: [], listeners: [], observer: null };
    active = effect;
    const stop = () => { if (active === effect) cancel(); };
    const listen = (target, type, listener = stop, options) => {
      target.addEventListener(type, listener, options);
      effect.listeners.push(() => target.removeEventListener(type, listener, options));
    };
    try {
      if (!content.isConnected || !viewport.getClientRects().length || !prepared.preference.matches) {
        stop();
        return;
      }
      if (frameChange && frameMetrics().some((value, index) => value !== prepared.frameMetrics[index])) {
        stop(); return;
      }
      if (steps && !frameChange) {
        const rect = viewport.getBoundingClientRect();
        if (['top', 'left', 'width'].some(key => rect[key] !== prepared.rect[key])
          || prepared.ancestors.some(({ node, top, left }) => node.scrollTop !== top || node.scrollLeft !== left)) {
          stop(); return;
        }
      }
      viewport.classList.add('motion-shared-axis-active');
      if (prepared.direction < 0) viewport.classList.add('motion-shared-axis-backward');
      viewport.appendChild(effect.snapshot);
      // Reproduce the old viewport's visible portion, without moving live scroll.
      effect.snapshot.scrollTop = prepared.scrollTop;
      effect.snapshot.scrollLeft = prepared.scrollLeft;
      const { distance, direction: sign, duration, easing, fadeOutEasing, fadeInEasing,
        threshold, hidden, visible, initialOpacity, initialTransform } = prepared;
      // One DocumentTimeline origin for spatial movement and both opacity phases.
      const startTime = document.timeline?.currentTime;
      if (typeof startTime !== 'number') { stop(); return; }
      const finished = [];
      const animate = (target, keyframes, options) => {
        const animation = target.animate(keyframes, options);
        effect.animations.push(animation);
        const completion = animation.finished;
        // Attach rejection handling before starting another effect or listener:
        // a partial setup failure can cancel an already-created animation.
        completion.catch(() => {});
        finished.push(completion);
        animation.startTime = startTime;
      };
      animate(effect.snapshot.firstElementChild, [
        { transform: initialTransform },
        { transform: `translateX(${-sign * distance}px)` }
      ], { duration, easing, fill: 'both' });
      animate(content, [
        { transform: `translateX(${sign * distance}px)` },
        { transform: 'translateX(0)' }
      ], { duration, easing, fill: 'both' });
      // Fade the stationary outgoing fill and its moving child together. Hold
      // alpha zero after 30% so this surface cannot flash back before cleanup.
      animate(effect.snapshot, [
        { opacity: initialOpacity }, { opacity: hidden }
      ], { duration: duration * threshold, easing: fadeOutEasing, fill: 'both' });
      // Interval(0.3, 1) is linear time, followed by legacyDecelerate locally;
      // a global cubic-bezier would incorrectly shift the interval boundary.
      animate(content, [
        { opacity: hidden }, { opacity: visible }
      ], { delay: duration * threshold, duration: duration * (1 - threshold),
        easing: fadeInEasing, fill: 'both' });

      listen(prepared.preference, 'change', () => { if (!prepared.preference.matches) stop(); });
      // Stop motion before interacting with the real controls, never block them.
      const interactions = steps ? ['pointerdown', 'keydown', 'wheel', 'touchstart']
        : ['pointerdown', 'keydown', 'focusin', 'wheel', 'touchstart'];
      for (const type of interactions) {
        listen(content, type, stop, { capture: true, passive: true });
      }
      if (steps) {
        listen(window, 'keydown', event => { if (event.key === 'Tab') stop(); }, { capture: true });
        listen(window, 'scroll', stop, { capture: true, passive: true });
        if (typeof globalThis.ResizeObserver === 'function') {
          const rect = viewport.getBoundingClientRect();
          const observer = new ResizeObserver(() => {
            const current = viewport.getBoundingClientRect();
            if (current.width !== rect.width || current.height !== rect.height) stop();
          });
          observer.observe(viewport);
          effect.listeners.push(() => observer.disconnect());
        }
      }
      listen(window, 'resize');
      listen(window, 'scroll');
      listen(window, 'pagehide');
      listen(document, 'visibilitychange');
      if (window.visualViewport) {
        listen(window.visualViewport, 'resize');
        listen(window.visualViewport, 'scroll');
      }
      // Ancestor visibility changes (panel switch, reset, modal context) cannot
      // leave an outgoing picture alive in a hidden editor. Observe only attrs.
      if (typeof globalThis.MutationObserver === 'function') {
        effect.observer = new MutationObserver(() => {
          if (active === effect && (!content.isConnected || !viewport.getClientRects().length)) stop();
        });
        for (let node = viewport; node; node = node.parentElement) {
          effect.observer.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'inert'] });
        }
      }
      // Rejections from cancel() are handled; only the owning effect can clean up.
      Promise.all(finished).then(stop, stop);
    } catch {
      stop(); // Missing/failed WAAPI or CSS: retain the already-committed UI.
    }
  }

  function run(update, { direction = 1 } = {}) {
    const prepared = capture(direction);
    cancel();
    // Application rendering remains synchronous, once, and errors propagate.
    const result = update();
    play(prepared);
    return result;
  }

  return { run, cancel, prepare: capture, play, discard };
}

export function createSharedAxisTransition(content, viewport) {
  const { run, cancel } = createSharedAxisMotion(content, viewport);
  return { run, cancel };
}

// Same Flutter recipe, with separate capture/play for accepted editor steps.
// Initial application focus is immediate; actual input interrupts presentation.
export function createSharedAxisStepTransition(content, viewport, { frameChange = false } = {}) {
  const { prepare, play, discard, cancel } = createSharedAxisMotion(content, viewport, true, frameChange);
  return { prepare, play, discard, cancel };
}

/** Fade Through F-FT: Flutter animations 2.0.11, same pinned source as above.
 * Capture before controller resets/operation locks; play only after acceptance.
 * No focus, scrolling, application callbacks or locks belong to this service. */
export function createFadeThroughTransition(viewport, { content = false, editor = false } = {}) {
  const local = content || editor;
  let active = null;
  let sequence = 0;

  function cancel() {
    const effect = active;
    if (!effect) return;
    active = null;
    for (const dispose of effect.listeners) dispose();
    effect.observer?.disconnect();
    for (const animation of effect.animations) animation.cancel();
    effect.snapshot.remove();
    effect.incoming.classList.remove('motion-fade-through-incoming');
    viewport.classList.remove('motion-fade-through-active');
  }

  function prepare(outgoing) {
    const id = ++sequence;
    try {
      if (!viewport?.isConnected || !outgoing?.isConnected
        || typeof outgoing.animate !== 'function' || !('inert' in viewport)
        || typeof globalThis.getComputedStyle !== 'function') return null;
      const preference = window.matchMedia?.('(prefers-reduced-motion: no-preference)');
      if (!preference?.matches || typeof preference.addEventListener !== 'function'
        || !viewport.getClientRects().length) return null;
      if (local && outgoing.contains(document.activeElement)) return null;
      const style = getComputedStyle(outgoing);
      const durationValue = style.getPropertyValue('--motion-duration-fade-through').trim();
      const duration = /ms$/.test(durationValue) ? parseFloat(durationValue)
        : /s$/.test(durationValue) ? parseFloat(durationValue) * 1000 : NaN;
      const threshold = parseFloat(style.getPropertyValue('--motion-fade-through-threshold'));
      const scale = parseFloat(style.getPropertyValue('--motion-fade-through-scale-enter'));
      const hidden = parseFloat(style.getPropertyValue('--motion-opacity-hidden'));
      const visible = parseFloat(style.getPropertyValue('--motion-opacity-visible'));
      const exitEasing = style.getPropertyValue('--motion-easing-legacy-accelerate').trim();
      const enterEasing = style.getPropertyValue('--motion-easing-legacy-decelerate').trim();
      if (!(duration > 0) || !(threshold > 0 && threshold < 1) || !(scale > 0 && scale <= 1)
        || !Number.isFinite(hidden) || !Number.isFinite(visible) || !exitEasing || !enterEasing) return null;

      // Retarget the currently visible surface, not a fully opaque new frame.
      let source = outgoing;
      if (active && parseFloat(getComputedStyle(active.snapshot).opacity) > hidden) source = active.snapshot;
      const sourceStyle = getComputedStyle(source);
      const opacity = parseFloat(sourceStyle.opacity);
      if (!Number.isFinite(opacity)) return null;
      const rect = viewport.getBoundingClientRect();
      const height = source.offsetHeight;
      if (!(rect.width > 0) || !(height > 0)) return null;
      const snapshot = source.cloneNode(true);
      const sourceNodes = [source, ...source.querySelectorAll('*')];
      const copyNodes = [snapshot, ...snapshot.querySelectorAll('*')];
      const scrolls = sourceNodes.flatMap((node, index) => node.scrollTop || node.scrollLeft
        ? [{ node: copyNodes[index], top: node.scrollTop, left: node.scrollLeft }] : []);
      // Keep descendant .panel styles, but never let the picture participate in
      // activePanelId() or selectors for the application's active destination.
      snapshot.classList.remove('active', 'motion-fade-through-incoming');
      for (const node of copyNodes) {
        // Preserve the few ID-dependent layout rules without duplicating IDs.
        const sourceId = node.getAttribute('id');
        if (sourceId) node.setAttribute('data-motion-source-id', sourceId);
        for (const attribute of [...node.attributes]) {
          if (['id', 'name', 'for', 'form', 'autofocus', 'aria-labelledby', 'aria-describedby',
            'aria-controls', 'aria-owns', 'aria-live'].includes(attribute.name)
            || attribute.name.startsWith('on')) node.removeAttribute(attribute.name);
        }
        if (node.matches('input, button, select, textarea, a, summary, [tabindex], [contenteditable]')) {
          node.setAttribute('tabindex', '-1');
        }
      }
      snapshot.inert = true;
      snapshot.setAttribute('aria-hidden', 'true');
      snapshot.classList.add('motion-fade-through-snapshot');
      if (content) snapshot.classList.add('motion-calendar-snapshot');
      snapshot.style.height = `${height}px`;
      const ancestors = [];
      if (local) {
        for (let node = editor ? viewport : viewport.parentElement; node; node = node.parentElement) {
          ancestors.push({ node, top: node.scrollTop, left: node.scrollLeft });
        }
      }
      return { id, snapshot, rect, preference, duration, threshold, scale, hidden, visible,
        exitEasing, enterEasing, opacity, transform: sourceStyle.transform,
        scrolls, ancestors, consumed: false };
    } catch { return null; } // Unsupported capability: retain the static UI.
  }

  function discard(ticket) {
    if (!ticket || ticket.consumed) return;
    ticket.consumed = true;
    ticket.snapshot.remove();
  }

  function play(ticket, incoming) {
    if (!ticket || ticket.consumed || ticket.id !== sequence) { discard(ticket); return; }
    ticket.consumed = true;
    cancel();
    const effect = { snapshot: ticket.snapshot, incoming, animations: [], listeners: [], observer: null };
    active = effect;
    const stop = () => { if (active === effect) cancel(); };
    const listen = (target, type, listener = stop, options) => {
      target.addEventListener(type, listener, options);
      effect.listeners.push(() => target.removeEventListener(type, listener, options));
    };
    try {
      const rect = viewport.getBoundingClientRect();
      // View modes retain their existing block layout (compact month chrome).
      // Position the picture in that final local frame, but never conceal an
      // actual scroll/clamp or inline-size change with a misaligned animation.
      const geometryKeys = content && !editor ? ['left', 'width'] : ['top', 'left', 'width'];
      if (!incoming.isConnected || !viewport.getClientRects().length || !ticket.preference.matches
        || (editor && incoming.contains(document.activeElement))
        || geometryKeys.some(key => editor ? rect[key] !== ticket.rect[key] : Math.abs(rect[key] - ticket.rect[key]) > 1)
        || ticket.ancestors.some(({ node, top, left }) => node.scrollTop !== top || node.scrollLeft !== left)) {
        stop(); return;
      }
      const startTime = document.timeline?.currentTime;
      if (typeof startTime !== 'number') { stop(); return; }
      viewport.classList.add('motion-fade-through-active');
      incoming.classList.add('motion-fade-through-incoming');
      viewport.appendChild(effect.snapshot);
      // cloneNode does not preserve scroll positions, including the calendar card.
      for (const { node, top, left } of ticket.scrolls) {
        node.scrollTop = top;
        node.scrollLeft = left;
      }
      const finished = [];
      const animate = (target, frames, options) => {
        const animation = target.animate(frames, options);
        effect.animations.push(animation);
        animation.finished.catch(() => {});
        finished.push(animation.finished);
        animation.startTime = startTime;
      };
      const { duration, threshold, scale, hidden, visible, exitEasing, enterEasing } = ticket;
      // The sampled scale remains stationary on exit. Only the incoming scales.
      effect.snapshot.style.transform = ticket.transform;
      animate(effect.snapshot, [{ opacity: ticket.opacity }, { opacity: hidden }],
        { duration: duration * threshold, easing: exitEasing, fill: 'both' });
      const entering = { delay: duration * threshold, duration: duration * (1 - threshold),
        easing: enterEasing, fill: 'both' };
      animate(incoming, [{ opacity: hidden }, { opacity: visible }], entering);
      animate(incoming, [{ transform: `scale(${scale})` }, { transform: 'scale(1)' }], entering);

      if (editor) {
        listen(incoming, 'focusin');
        if (typeof globalThis.ResizeObserver === 'function') {
          const before = viewport.getBoundingClientRect();
          const observer = new ResizeObserver(() => {
            const after = viewport.getBoundingClientRect();
            if (['top', 'left', 'width', 'height'].some(key => before[key] !== after[key])) stop();
          });
          observer.observe(viewport);
          effect.listeners.push(() => observer.disconnect());
        }
      }

      // Expected programmatic heading focus must not cancel the effect.
      // Actual input ends it before the live controls are used; never prevent it.
      for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
        listen(viewport, type, stop, { capture: true, passive: true });
      }
      // Tab may originate in the navigation (outside this viewport). Finish
      // before its default action focuses a control in the entering surface.
      listen(window, 'keydown', event => { if (event.key === 'Tab') stop(); }, { capture: true });
      listen(ticket.preference, 'change', () => { if (!ticket.preference.matches) stop(); });
      listen(window, 'resize');
      listen(window, 'scroll', stop, { capture: true, passive: true });
      listen(window, 'pagehide');
      listen(document, 'visibilitychange');
      if (window.visualViewport) {
        listen(window.visualViewport, 'resize');
        listen(window.visualViewport, 'scroll');
      }
      if (typeof globalThis.MutationObserver === 'function') {
        effect.observer = new MutationObserver(() => {
          if (active === effect && (!incoming.isConnected || !incoming.getClientRects().length)) stop();
        });
        for (let node = incoming; node; node = node.parentElement) {
          effect.observer.observe(node, { attributes: true, attributeFilter: ['class', 'style', 'hidden', 'inert'] });
        }
      }
      Promise.all(finished).then(stop, stop);
    } catch { stop(); }
  }

  return { prepare, play, discard, cancel };
}

/** Product-approved Web adaptation of Material Web Tabs ANIMATE_INDICATOR,
 * 86a9ab8b346eb38c333f1fa81d870ef52587fc12, tab.ts + _tab.scss.
 * Only the decoration moves; native radios own selection, focus and keyboard.
 * EASING.EMPHASIZED is the approximation explicitly used by that source. */
export function createSelectionIndicator(group, radios) {
  const noop = { sync() {}, destroy() {} };
  if (!group?.isConnected || typeof group.animate !== 'function'
    || !radios?.length || radios.some(radio => !radio?.nextElementSibling)
    || typeof globalThis.getComputedStyle !== 'function') return noop;
  let indicator, animation, selected, observer;
  const listeners = [];
  let destroyed = false;
  const stop = () => {
    const previous = animation;
    animation = null;
    previous?.cancel();
  };
  const clear = () => {
    stop();
    group.classList.remove('selection-indicator-ready');
    if (indicator) indicator.hidden = true;
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    clear();
    observer?.disconnect();
    for (const dispose of listeners) dispose();
    indicator?.remove();
  };
  let preference, forcedColors;

  // Normalize screen rectangles into the group's local coordinates. Ancestor
  // Fade Through scaling must not change the stored capsule size/position.
  function localRect(node) {
    const bounds = group.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const sx = bounds.width / group.offsetWidth;
    const sy = bounds.height / group.offsetHeight;
    if (!(sx > 0) || !(sy > 0) || !(rect.width > 0) || !(rect.height > 0)) return null;
    return { left: (rect.left - bounds.left) / sx - group.clientLeft,
      top: (rect.top - bounds.top) / sy - group.clientTop,
      width: rect.width / sx, height: rect.height / sy };
  }

  function sync({ animate = true } = {}) {
    if (destroyed) return;
    try {
      const radio = radios.find(option => option.checked);
      if (!radio || !group.isConnected || !group.getClientRects().length || forcedColors?.matches) {
        clear(); selected = undefined; return;
      }
      const style = getComputedStyle(group);
      const durationValue = style.getPropertyValue('--motion-duration-selection-indicator').trim();
      const duration = /ms$/.test(durationValue) ? parseFloat(durationValue)
        : /s$/.test(durationValue) ? parseFloat(durationValue) * 1000 : NaN;
      const easing = style.getPropertyValue('--motion-easing-emphasized-web').trim();
      if (!(duration > 0) || !easing) { clear(); return; }
      if (animate && selected === radio && !indicator.hidden) return;
      const target = localRect(radio.nextElementSibling);
      if (!target) { clear(); return; }
      const from = !indicator.hidden ? localRect(indicator) : null;
      // Sample the painted capsule before cancelling an interrupted journey.
      stop();
      const previous = selected;
      selected = radio;
      Object.assign(indicator.style, { left: `${target.left}px`, top: `${target.top}px`,
        width: `${target.width}px`, height: `${target.height}px` });
      indicator.hidden = false;
      group.classList.add('selection-indicator-ready');
      if (!animate || !previous || !from || !preference.matches) return;
      // Same measured translate/scale composition and origin as W Tabs. Height
      // and the capsule shape are product styling, not an extra motion track.
      const current = indicator.animate([
        { transform: `translateX(${(from.left - target.left).toFixed(4)}px) scaleX(${(from.width / target.width).toFixed(4)})` },
        { transform: 'none' } // Explicit none retains the upstream Safari fix.
      ], { duration, easing });
      animation = current;
      const finish = () => {
        if (animation !== current) return;
        animation = null;
        current.cancel();
      };
      current.finished.then(finish, finish);
    } catch { clear(); } // Static checked styling remains the fallback.
  }

  try {
    preference = window.matchMedia('(prefers-reduced-motion: no-preference)');
    forcedColors = window.matchMedia('(forced-colors: active)');
    if (!preference?.addEventListener || !forcedColors?.addEventListener) return noop;
    indicator = document.createElement('span');
    indicator.className = 'selection-indicator';
    indicator.setAttribute('aria-hidden', 'true');
    indicator.inert = true;
    indicator.hidden = true;
    group.appendChild(indicator);
    const listen = (target, type, fn) => {
      target.addEventListener(type, fn);
      listeners.push(() => target.removeEventListener(type, fn));
    };
    const settle = () => sync({ animate: false });
    listen(preference, 'change', settle);
    listen(forcedColors, 'change', settle);
    listen(window, 'resize', settle);
    listen(window, 'pagehide', clear);
    if (window.visualViewport) listen(window.visualViewport, 'resize', settle);
    if (document.fonts) listen(document.fonts, 'loadingdone', settle);
    if (typeof globalThis.ResizeObserver === 'function') {
      observer = new ResizeObserver(settle);
      observer.observe(group);
    }
    sync({ animate: false });
  } catch { destroy(); return noop; }
  return { sync, destroy };
}
