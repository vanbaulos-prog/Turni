// Material Web 2.5.0, 86a9ab8b346eb38c333f1fa81d870ef52587fc12.
// Dialog animations.ts / menu.ts. Web lifecycle adaptations are documented in
// motion-specification §8.11. Visual exits never own application completion.
const emphasized = 'cubic-bezier(0.3, 0, 0, 1)';
const accelerate = 'cubic-bezier(0.3, 0, 0.8, 0.15)';
const exits = new Set();

function cancelExits() { for (const cancel of [...exits]) cancel(); }

function permitted(surface) {
  const host = globalThis.window;
  try { return surface?.isConnected && typeof surface.animate === 'function'
    && 'inert' in surface
    && surface.childNodes
    && typeof surface.cloneNode === 'function' && typeof globalThis.getComputedStyle === 'function'
    && getComputedStyle(surface).getPropertyValue('--motion-material-surfaces').trim() === '1'
    && host?.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    && !host.matchMedia('(forced-colors: active)').matches
    && !host.matchMedia('(prefers-reduced-transparency: reduce)').matches
    && !globalThis.document?.hidden;
  } catch { return false; }
}

function snapshot(surface, modal) {
  const rect = surface.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.className = 'motion-surface-exit';
  layer.inert = true;
  layer.setAttribute('aria-hidden', 'true');
  const copy = document.createElement('div');
  copy.className = surface.className;
  copy.style.cssText = surface.style.cssText;
  for (const child of surface.childNodes) copy.appendChild(child.cloneNode(true));
  const originals = [...surface.querySelectorAll('input, select, textarea')];
  [...copy.querySelectorAll('input, select, textarea')].forEach((field, index) => {
    field.value = originals[index].value;
    if ('checked' in field) field.checked = originals[index].checked;
  });
  for (const node of copy.querySelectorAll('*')) {
    for (const attribute of [...node.attributes]) {
      if (['id', 'name', 'for', 'form', 'autofocus', 'aria-labelledby', 'aria-describedby',
        'aria-controls', 'aria-live'].includes(attribute.name) || attribute.name.startsWith('on')) node.removeAttribute(attribute.name);
    }
    if (node.matches('input, button, select, textarea, a, [tabindex]')) node.setAttribute('tabindex', '-1');
  }
  Object.assign(copy.style, {
    position: 'fixed', inset: 'auto', left: `${rect.left}px`, top: `${rect.top}px`,
    width: `${rect.width}px`, height: `${rect.height}px`, minWidth: '0', minHeight: '0',
    maxWidth: 'none', maxHeight: 'none', margin: '0', pointerEvents: 'none'
  });
  let scrim;
  if (modal) {
    scrim = document.createElement('div');
    scrim.className = 'motion-modal-backdrop';
    layer.appendChild(scrim);
  }
  layer.appendChild(copy);
  document.body.appendChild(layer);
  copy.scrollTop = surface.scrollTop;
  copy.scrollLeft = surface.scrollLeft;
  return { layer, copy, scrim };
}

function run(surface, recipe, complete) {
  const animations = [], dispose = [];
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const remove of dispose) remove();
    for (const animation of animations) animation.cancel();
    complete();
  };
  const animate = (target, frames, options) => {
    const animation = target.animate(frames, { fill: 'both', ...options });
    animations.push(animation);
    if (typeof document.timeline?.currentTime === 'number') animation.startTime = document.timeline.currentTime;
    animation.finished.catch(() => {});
    if (options.pseudoElement && animation.effect?.pseudoElement !== options.pseudoElement) throw new Error('Pseudo-element animation unavailable');
  };
  const listen = (target, type, listener = stop, options) => {
    target?.addEventListener?.(type, listener, options);
    dispose.push(() => target?.removeEventListener?.(type, listener, options));
  };
  try {
    recipe(animate);
    const preference = window.matchMedia('(prefers-reduced-motion: no-preference)');
    listen(preference, 'change');
    listen(window.matchMedia('(forced-colors: active)'), 'change');
    listen(window.matchMedia('(prefers-reduced-transparency: reduce)'), 'change');
    listen(window, 'resize');
    listen(window, 'pagehide');
    listen(window, 'scroll', stop, { capture: true, passive: true });
    listen(document, 'visibilitychange');
    listen(window.visualViewport, 'resize');
    listen(window.visualViewport, 'scroll');
    if (surface.classList.contains('motion-material-fade')) {
      for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) listen(surface, type, stop, { capture: true, passive: true });
      listen(window, 'keydown', event => { if (event.key === 'Tab') stop(); }, true);
      if (typeof globalThis.ResizeObserver === 'function') {
        const width = surface.offsetWidth, height = surface.offsetHeight;
        const observer = new ResizeObserver(() => {
          if (surface.offsetWidth !== width || surface.offsetHeight !== height) stop();
        });
        observer.observe(surface);
        dispose.push(() => observer.disconnect());
      }
    }
    if (typeof globalThis.ResizeObserver === 'function' && surface.classList.contains('motion-material-dialog')
      && !surface.classList.contains('motion-dialog-snapshot')) {
      const before = surface.getBoundingClientRect();
      const observer = new ResizeObserver(() => {
        const after = surface.getBoundingClientRect();
        if (after.width !== before.width || after.height !== before.height) stop();
      });
      observer.observe(surface);
      dispose.push(() => observer.disconnect());
    }
    if (surface.classList.contains('motion-dialog-snapshot') || surface.classList.contains('motion-menu-snapshot')
      || surface.classList.contains('motion-presence-snapshot')) {
      listen(window, 'pointerdown', stop, true);
      listen(window, 'keydown', stop, true);
    }
    Promise.all(animations.map(animation => animation.finished)).then(stop, stop);
  } catch { stop(); }
  return stop;
}

// Flutter animations 2.0.11, bb97da8ec627466fdb45cdd36e2c0e35dee40e9e.
// FadeScaleTransition + FadeScaleTransitionConfiguration, inline Web presence.
export function createMaterialFadeMotion(surface) {
  let entry, exit, opening = false;
  function cancelEntry() {
    entry?.(); entry = undefined; opening = false;
  }
  return {
    open() {
      cancelEntry(); exit?.(); cancelExits();
      if (!permitted(surface) || typeof document.timeline?.currentTime !== 'number') return;
      opening = true;
      surface.classList.add('motion-material-fade');
      entry = run(surface, animate => {
        animate(surface, [{ opacity: 0 }, { opacity: 1 }], { duration: 45, easing: 'linear' });
        animate(surface, [{ transform: 'scale(0.8)' }, { transform: 'scale(1)' }], {
          duration: 150, easing: 'cubic-bezier(0, 0, 0.2, 1)'
        });
      }, () => { opening = false; surface.classList.remove('motion-material-fade'); });
    },
    close() {
      const interrupted = opening;
      cancelEntry(); exit?.();
      if (interrupted || surface.hidden || !permitted(surface)) return;
      let visual;
      try {
        visual = snapshot(surface, false);
        visual.copy.classList.add('motion-presence-snapshot');
        let stop;
        stop = run(visual.copy, animate => {
          animate(visual.copy, [{ opacity: 1 }, { opacity: 0 }], { duration: 75, easing: 'linear' });
        }, () => { visual.layer.remove(); exits.delete(stop); });
        exit = stop;
        if (visual.layer.isConnected) exits.add(stop);
      } catch { visual?.layer.remove(); }
    },
    cancel() { cancelEntry(); exit?.(); }
  };
}

function dialogParts(surface) {
  const headline = [...surface.children].filter(node => node.classList.contains('dialog-heading') || node.tagName === 'H2');
  const actionRoot = [...surface.children].find(node => node.classList.contains('dialog-actions'));
  const prompt = actionRoot?.querySelector('.dialog-prompt');
  const actions = prompt ? prompt.querySelector('.dialog-actions') : actionRoot;
  const content = [...surface.children].filter(node => !headline.includes(node) && node !== actionRoot);
  if (prompt) content.push(...[...prompt.children].filter(node => node !== actions));
  return { headline, content, actions: actions ? [actions] : [] };
}

function dialogRecipe(surface, opening, scrim) {
  return animate => {
    const duration = opening ? 500 : 150;
    const easing = opening ? emphasized : accelerate;
    animate(surface, [{ transform: opening ? 'translateY(-50px)' : 'translateY(0)' },
      { transform: opening ? 'translateY(0)' : 'translateY(-50px)' }], { duration, easing });
    // Normalize W's 0..0.32 scrim envelope to the approved TURNI theme tint.
    animate(scrim || surface, [{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }],
      { duration, easing: 'linear', ...(scrim ? {} : { pseudoElement: '::backdrop' }) });
    animate(surface, [{ height: opening ? '35%' : '100%' }, { height: opening ? '100%' : '35%' }],
      { duration, easing, pseudoElement: '::before' });
    animate(surface, [{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }],
      { duration: 50, delay: opening ? 0 : 100, easing: 'linear', pseudoElement: '::before' });
    const parts = dialogParts(surface);
    for (const [name, nodes] of Object.entries(parts)) {
      const actions = name === 'actions';
      const frames = opening ? [{ opacity: 0 }, { opacity: 0, offset: actions ? 0.5 : 0.2 }, { opacity: 1 }]
        : [{ opacity: 1 }, { opacity: 0 }];
      for (const node of nodes) animate(node, frames, { duration: opening ? (actions ? 300 : 250) : 100, easing: 'linear' });
    }
  };
}

export function createMaterialDialogMotion(surface) {
  let entry, exit;
  let opening = false;
  const cancelEntry = () => { entry?.(); entry = undefined; opening = false; surface.classList?.remove('motion-material-dialog'); };
  function close() {
    const interrupted = opening;
    cancelEntry();
    exit?.();
    if (interrupted || !surface.open || !permitted(surface) || surface.classList.contains('modal-backdrop-covered')) return;
    let visual;
    try {
      // A body snapshot cannot sit above another native top-layer modal.
      // Use the immediate fallback to avoid tinting its backdrop twice.
      const openDialogs = document.querySelectorAll?.('dialog[open]') || [];
      if ([...openDialogs].some(dialog => dialog !== surface)) return;
      visual = snapshot(surface, true);
      visual.copy.classList.add('motion-material-dialog', 'motion-dialog-snapshot');
      let stop;
      const cleanup = () => { visual.layer.remove(); exits.delete(stop); };
      stop = run(visual.copy, dialogRecipe(visual.copy, false, visual.scrim), cleanup);
      exit = stop;
      if (visual.layer.isConnected) exits.add(stop);
    } catch { visual?.layer.remove(); }
  }
  surface.addEventListener('close', () => { if (!surface.open) cancelEntry(); });
  return {
    open() {
      cancelEntry();
      cancelExits();
      if (!permitted(surface)) return;
      surface.classList.add('motion-material-dialog');
      opening = true;
      entry = run(surface, dialogRecipe(surface, true), () => {
        opening = false;
        surface.classList.remove('motion-material-dialog');
      });
    },
    close,
    cancel() { cancelEntry(); exit?.(); }
  };
}

function menuRecipe(surface, opening) {
  return animate => {
    const height = surface.getBoundingClientRect().height;
    const items = [...surface.querySelectorAll('button')].filter(item => item.getClientRects().length);
    animate(surface, [{ height: `${opening ? 0 : height}px` }, { height: `${opening ? height : height * 0.35}px` }],
      { duration: opening ? 500 : 150, easing: opening ? emphasized : accelerate });
    animate(surface, [{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }],
      { duration: 50, delay: opening ? 0 : 100, easing: 'linear' });
    const order = opening ? items : items.reverse();
    order.forEach((item, index) => animate(item, [{ opacity: opening ? 0 : 1 }, { opacity: opening ? 1 : 0 }], {
      duration: opening ? 250 : 50, delay: opening ? index * 250 / items.length : 50 + index * 50 / items.length, easing: 'linear'
    }));
  };
}

export function createMaterialMenuMotion(surface) {
  let body, entry, exit, padding;
  let opening = false;
  function cancelEntry() {
    entry?.();
    entry = undefined;
    opening = false;
    surface.classList?.remove('motion-menu-active');
  }
  return {
    open() {
      cancelEntry();
      cancelExits();
      if (!permitted(surface)) return;
      if (!body) {
        const nodes = [...surface.childNodes];
        padding = surface.style.padding;
        try {
          const style = getComputedStyle(surface);
          body = document.createElement('div');
          body.className = 'motion-menu-body';
          body.style.padding = style.padding;
          body.style.gap = style.gap;
          body.append(...nodes);
          surface.appendChild(body);
          surface.style.padding = '0px';
        } catch {
          surface.append(...nodes);
          body?.remove();
          surface.style.padding = padding;
          body = undefined;
          return;
        }
      }
      opening = true;
      surface.classList.add('motion-menu-active');
      entry = run(surface, menuRecipe(surface, true), () => {
        opening = false;
        surface.classList.remove('motion-menu-active');
      });
    },
    close() {
      const interrupted = opening;
      cancelEntry();
      exit?.();
      if (interrupted || surface.hidden || !permitted(surface)) return;
      let visual;
      try {
        visual = snapshot(surface, false);
        visual.copy.classList.add('motion-menu-active', 'motion-menu-snapshot');
        let stop;
        stop = run(visual.copy, menuRecipe(visual.copy, false), () => { visual.layer.remove(); exits.delete(stop); });
        exit = stop;
        if (visual.layer.isConnected) exits.add(stop);
      } catch { visual?.layer.remove(); }
    },
    cancel() { cancelEntry(); exit?.(); },
    destroy() {
      cancelEntry(); exit?.();
      if (body) {
        surface.append(...body.childNodes);
        body.remove();
        surface.style.padding = padding;
        body = undefined;
      }
    }
  };
}
