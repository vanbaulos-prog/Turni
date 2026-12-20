/*
 * Spring calculations adapted from AndroidX SpringSimulation.kt and
 * SpringEstimation.kt, Copyright 2019, 2020 The Android Open Source Project.
 * Licensed under Apache-2.0, see docs/licenses/androidx-Apache-2.0.txt.
 * Pin, component bindings and Web adaptations are in motion-specification §8.8.
 */

const profiles = Object.freeze({
  show: { damping: Math.fround(0.9), stiffness: 700 },
  hide: { damping: 1, stiffness: 3800 },
  scrim: { damping: 1, stiffness: 1600 }
});
const threshold = Math.fround(0.01); // Spring.DefaultDisplacementThreshold

// FloatSpringSpec normalizes displacement and velocity by its Float threshold.
// Only the underdamped and critical cases used by this pinned component are
// ported. There is deliberately no general-purpose configurable spring API.
export function sheetSpring(kind, initial, target, velocity = 0) {
  const { damping, stiffness } = profiles[kind];
  initial = Math.fround(initial);
  target = Math.fround(target);
  velocity = Math.fround(velocity);
  const displacement = Math.fround(initial - target);
  const frequency = Math.sqrt(stiffness);
  const root = -damping * frequency;
  const damped = frequency * Math.sqrt(1 - damping * damping);
  const p = Math.fround(displacement / threshold);
  const v = Math.fround(velocity / threshold);
  const position = Math.abs(p);
  const speed = p < 0 ? -v : v;
  let seconds = 0;

  if (position !== 0 || speed !== 0) {
    if (damping < 1) {
      const sine = (speed - root * position) / damped;
      seconds = Math.log(1 / Math.hypot(position, sine)) / root;
    } else {
      // estimateCriticallyDamped, including the final crossing after an
      // inflection, the six initial iterations and official Newton tolerance.
      const coefficient = speed - root * position;
      const firstGuess = Math.log(Math.abs(1 / position)) / root;
      const guess = Math.log(Math.abs(1 / coefficient));
      let secondGuess = guess;
      for (let i = 0; i <= 5; i++) secondGuess = guess - Math.log(Math.abs(secondGuess / root));
      secondGuess /= root;
      seconds = Number.isFinite(firstGuess) ? firstGuess : secondGuess;
      if (Number.isFinite(firstGuess) && Number.isFinite(secondGuess)) seconds = Math.max(firstGuess, secondGuess);
      const inflection = -(root * position + coefficient) / (root * coefficient);
      const inflectionValue = (position + coefficient * inflection) * Math.exp(root * inflection);
      let signedDelta = -1;
      if (inflection > 0 && -inflectionValue >= 1) {
        seconds = -(2 / root) - position / coefficient;
        signedDelta = 1;
      } else if (inflection > 0 && coefficient < 0 && position > 0) {
        seconds = 0;
      }
      let change = Infinity;
      for (let i = 0; change > 0.001 && i < 100; i++) {
        const previous = seconds;
        const exponential = Math.exp(root * seconds);
        seconds -= ((position + coefficient * seconds) * exponential + signedDelta)
          / ((coefficient * (root * seconds + 1) + position * root) * exponential);
        change = Math.abs(previous - seconds);
      }
    }
  }
  // The pinned nanosecond flag is enabled. Long truncation, then JS ms clock.
  const duration = Math.max(0, Math.trunc(seconds * 1e9) / 1e6);
  if (!Number.isFinite(duration)) throw new Error('Invalid sheet spring duration');

  return {
    duration,
    sample(milliseconds) {
      if (milliseconds >= duration) return { value: target, velocity: 0 };
      const time = Math.max(0, milliseconds) / 1000;
      const exponential = Math.exp(root * time);
      let offset;
      let currentVelocity;
      if (damping === 1) {
        const coefficient = velocity + frequency * displacement;
        offset = (displacement + coefficient * time) * exponential;
        currentVelocity = offset * -frequency + coefficient * exponential;
      } else {
        const sine = (-root * displacement + velocity) / damped;
        offset = exponential * (displacement * Math.cos(damped * time) + sine * Math.sin(damped * time));
        currentVelocity = offset * root + exponential * damped
          * (-displacement * Math.sin(damped * time) + sine * Math.cos(damped * time));
      }
      return { value: Math.fround(offset + target), velocity: Math.fround(currentVelocity) };
    }
  };
}

// The native dialog owns modality and focus. Only a user dismissal waits for
// its visual exit. cancel() always settles synchronously for application flows.
export function createDaySheetMotion(sheet) {
  const host = globalThis.window;
  const document = globalThis.document;
  const preference = host?.matchMedia?.('(prefers-reduced-motion: no-preference)');
  let frame;
  let active;

  function clear() {
    if (frame !== undefined) host.cancelAnimationFrame(frame);
    frame = undefined;
    active?.content?.style.removeProperty?.('transform');
    active = undefined;
    sheet.style.removeProperty?.('transform');
    sheet.style.removeProperty?.('--day-sheet-scrim-opacity');
  }

  function finish() {
    const complete = active?.complete;
    clear();
    complete?.();
  }

  function run(opening, complete) {
    let completed = false;
    const completeOnce = () => {
      if (completed) return;
      completed = true;
      complete?.();
    };
    const previous = active;
    const now = host?.performance?.now?.();
    const elapsed = previous ? now - previous.start : 0;
    const current = previous?.position.sample(elapsed);
    const scrim = previous?.scrim.sample(elapsed);
    clear();
    try {
      if (!preference?.matches || typeof host?.requestAnimationFrame !== 'function'
        || typeof host?.cancelAnimationFrame !== 'function' || !Number.isFinite(now)
        || !sheet.open || !sheet.isConnected || document?.hidden) {
        completeOnce();
        return;
      }
      // Native anchors retain the existing safe-area/bottom-navigation gap.
      // Hidden is below the visual viewport, not merely below the sheet's box.
      const rect = sheet.getBoundingClientRect();
      const height = sheet.offsetHeight || rect.height;
      const viewport = host.visualViewport;
      const bottom = viewport ? viewport.offsetTop + viewport.height : host.innerHeight;
      const distance = Math.max(height, bottom - rect.top);
      if (!(distance > 0) || !Number.isFinite(distance)) { completeOnce(); return; }
      const target = opening ? 0 : distance;
      const position = sheetSpring(opening ? 'show' : 'hide', current?.value ?? (opening ? distance : 0), target, current?.velocity);
      const opacity = sheetSpring('scrim', scrim?.value ?? (opening ? 0 : 1), opening ? 1 : 0, scrim?.velocity);
      const content = sheet.firstElementChild;
      const operation = { position, scrim: opacity, content, start: now, complete: opening ? undefined : completeOnce };
      active = operation;
      const paint = elapsedTime => {
        const value = position.sample(elapsedTime).value;
        // SheetDefaults.verticalScaleUp/Down: fill the bottom edge during
        // overshoot while preserving the content's aspect ratio.
        const scale = value < 0 ? (height - value) / height : 1;
        sheet.style.transform = `translateY(${value}px)${scale > 1 ? ` scaleY(${scale})` : ''}`;
        if (scale > 1 && content) content.style.transform = `scaleY(${1 / scale})`;
        else content?.style.removeProperty?.('transform');
        sheet.style.setProperty('--day-sheet-scrim-opacity', String(Math.max(0, Math.min(1, opacity.sample(elapsedTime).value))));
      };
      paint(0);
      const tick = time => {
        if (active !== operation) return;
        try {
          const elapsedTime = time - now;
          if (!sheet.open || !sheet.isConnected || elapsedTime >= Math.max(position.duration, opacity.duration)) {
            finish();
            return;
          }
          paint(elapsedTime);
          frame = host.requestAnimationFrame(tick);
        } catch { finish(); }
      };
      frame = host.requestAnimationFrame(tick);
    } catch { clear(); completeOnce(); }
  }

  const settle = () => finish();
  const visibility = () => { if (document?.hidden) finish(); };
  const nativeClose = () => { if (!sheet.open) clear(); };
  preference?.addEventListener?.('change', settle);
  host?.addEventListener?.('resize', settle);
  host?.visualViewport?.addEventListener?.('resize', settle);
  host?.visualViewport?.addEventListener?.('scroll', settle);
  host?.addEventListener?.('pagehide', settle);
  document?.addEventListener?.('visibilitychange', visibility);
  sheet.addEventListener('close', nativeClose);
  return {
    get closing() { return Boolean(active?.complete); },
    open() { run(true); },
    dismiss(complete) { if (!active?.complete) run(false, complete); },
    cancel: clear,
    destroy() {
      clear();
      preference?.removeEventListener?.('change', settle);
      host?.removeEventListener?.('resize', settle);
      host?.visualViewport?.removeEventListener?.('resize', settle);
      host?.visualViewport?.removeEventListener?.('scroll', settle);
      host?.removeEventListener?.('pagehide', settle);
      document?.removeEventListener?.('visibilitychange', visibility);
      sheet.removeEventListener('close', nativeClose);
    }
  };
}

// Native top-layer order follows showModal(), not DOM order. Observe open
// mutations to give only the most recently opened eligible modal a scrim/blur.
// Native dialogs without this optional observer keep their ordinary backdrops.
export function observeModalBackdrops(root = globalThis.document) {
  if (typeof globalThis.MutationObserver !== 'function' || !root?.documentElement) return null;
  const selector = '.app-dialog, .calendar-toolbar-sheet, .day-detail-sheet';
  const order = [...root.querySelectorAll(selector)].filter(dialog => dialog.open);
  const update = records => {
    for (const { target, oldValue } of records) {
      if (!target.matches?.(selector)) continue;
      const index = order.indexOf(target);
      if (!target.open || oldValue === null) {
        if (index >= 0) order.splice(index, 1);
        if (target.open) order.push(target);
      }
    }
    for (const dialog of root.querySelectorAll(selector)) {
      if (dialog.open && !order.includes(dialog)) order.push(dialog);
    }
    const live = order.filter(dialog => dialog.open && dialog.isConnected);
    for (const dialog of root.querySelectorAll(selector)) {
      dialog.classList.toggle('modal-backdrop-covered', dialog.open && live.at(-1) !== dialog);
    }
  };
  const observer = new MutationObserver(update);
  observer.observe(root.documentElement, { subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ['open'] });
  update([]);
  return {
    disconnect() {
      observer.disconnect();
      for (const dialog of root.querySelectorAll(selector)) dialog.classList.remove('modal-backdrop-covered');
    }
  };
}
