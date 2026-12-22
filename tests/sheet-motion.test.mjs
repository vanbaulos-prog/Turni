import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetSpring, createDaySheetMotion, observeModalBackdrops } from '../src/services/sheet-motion.js';

// Numerical checks and controlled frame/native-dialog doubles. These tests
// do not render a browser or run Android/Compose.
function closeTo(actual, expected, tolerance = 0.0001) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

for (const [kind, stiffness, damping] of [['show', 700, Math.fround(0.9)], ['hide', 3800, 1], ['scrim', 1600, 1]]) {
  test(`molla ${kind}: valore e velocità seguono la soluzione analitica AndroidX`, () => {
    for (const [initial, target, velocity] of [[500, 0, 0], [0, 500, -1200], [200, 500, 1500], [0, 1, 0], [0, 0, 250]]) {
      const motion = sheetSpring(kind, initial, target, velocity);
      const frequency = Math.sqrt(stiffness);
      for (const milliseconds of [0, 17, 47, 93]) {
        if (milliseconds >= motion.duration) continue;
        const time = milliseconds / 1000;
        const offset = initial - target;
        let expected;
        let speed;
        if (damping === 1) {
          const coefficient = velocity + frequency * offset;
          expected = (offset + coefficient * time) * Math.exp(-frequency * time);
          speed = (coefficient - frequency * (offset + coefficient * time)) * Math.exp(-frequency * time);
        } else {
          // Amplitude/phase representation, independent of the implementation's
          // cosine/sine coefficient representation of SpringSimulation.
          const damped = frequency * Math.sqrt(1 - damping ** 2);
          const sine = (velocity + damping * frequency * offset) / damped;
          const amplitude = Math.hypot(offset, sine);
          const phase = Math.atan2(sine, offset);
          expected = amplitude * Math.exp(-damping * frequency * time) * Math.cos(damped * time - phase);
          speed = -damping * frequency * expected
            - damped * amplitude * Math.exp(-damping * frequency * time) * Math.sin(damped * time - phase);
        }
        closeTo(motion.sample(milliseconds).value, Math.fround(expected + target));
        closeTo(motion.sample(milliseconds).velocity, Math.fround(speed), 0.001);
      }
    }
  });

  test(`molla ${kind}: durata derivata dalla soglia ufficiale, stato finale esatto`, () => {
    const initial = kind === 'scrim' ? 1 : 500;
    const motion = sheetSpring(kind, initial, 0);
    const frequency = Math.sqrt(stiffness);
    let seconds;
    if (damping < 1) {
      const amplitude = Math.hypot(initial, damping * initial / Math.sqrt(1 - damping ** 2));
      seconds = Math.log(amplitude / Math.fround(0.01)) / (damping * frequency);
    } else {
      // Independent bisection of the critical displacement threshold.
      let left = 0, right = 2;
      for (let i = 0; i < 80; i++) {
        const middle = (left + right) / 2;
        if (initial * (1 + frequency * middle) * Math.exp(-frequency * middle) > Math.fround(0.01)) left = middle;
        else right = middle;
      }
      seconds = (left + right) / 2;
    }
    closeTo(motion.duration, seconds * 1000, 0.002);
    assert.deepEqual(motion.sample(motion.duration), { value: 0, velocity: 0 });
    assert.deepEqual(motion.sample(motion.duration + 100), { value: 0, velocity: 0 });
    assert.ok(sheetSpring(kind, initial / 2, 0).duration < motion.duration);
    assert.equal(sheetSpring(kind, 0, 0).duration, 0);
  });
}

test('durata critica: inversioni con velocità ereditata terminano dopo l’ultimo attraversamento', () => {
  for (const kind of ['hide', 'scrim']) {
    for (const velocity of [-20000, -5000, 5000, 20000]) {
      const motion = sheetSpring(kind, 10, 0, velocity);
      assert.ok(motion.duration > 0 && motion.duration < 2000);
      const before = motion.sample(motion.duration - 0.001);
      closeTo(Math.abs(before.value), 0.01, 0.00002);
      const frequency = Math.sqrt(kind === 'hide' ? 3800 : 1600);
      const later = (motion.duration + 33) / 1000;
      const rawLater = (10 + (velocity + frequency * 10) * later) * Math.exp(-frequency * later);
      assert.ok(Math.abs(rawLater) < 0.01, 'The independently evaluated tail must remain below threshold');
      assert.deepEqual(motion.sample(motion.duration), { value: 0, velocity: 0 });
    }
  }
});

function environment(t) {
  const preference = new EventTarget();
  preference.matches = true;
  const document = new EventTarget();
  const host = new EventTarget();
  host.visualViewport = new EventTarget();
  host.visualViewport.offsetTop = 0;
  host.visualViewport.height = 800;
  let time = 0, id = 0;
  const frames = new Map();
  const discarded = [];
  host.performance = { now: () => time };
  host.innerHeight = 800;
  host.matchMedia = () => preference;
  host.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  host.cancelAnimationFrame = id => { if (frames.has(id)) discarded.push(frames.get(id)); frames.delete(id); };
  const sheet = new EventTarget();
  sheet.open = true;
  sheet.isConnected = true;
  sheet.style = {
    setProperty(name, value) { this[name] = value; },
    removeProperty(name) { delete this[name]; }
  };
  sheet.getBoundingClientRect = () => ({ top: 350 + (parseFloat(sheet.style.transform?.match(/\(([^p]+)/)?.[1]) || 0), height: 377 });
  for (const [name, value] of Object.entries({ window: host, document })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]);
  }
  const motion = createDaySheetMotion(sheet);
  t.after(() => motion.destroy());
  return {
    sheet, motion, host, document, preference, frames, discarded,
    tick(value) { time = value; const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time)); }
  };
}

test('sheet: ingresso dal fondo del viewport, scrim e pulizia senza modificare focus o scroll', t => {
  const { motion, sheet, tick, frames, document } = environment(t);
  document.activeElement = {};
  sheet.scrollTop = 125;
  const focus = document.activeElement;
  motion.open();
  assert.equal(sheet.style.transform, 'translateY(450px)');
  assert.equal(sheet.style['--day-sheet-scrim-opacity'], '0');
  tick(100);
  assert.ok(parseFloat(sheet.style['--day-sheet-scrim-opacity']) > 0);
  assert.notEqual(sheet.style.transform, 'translateY(450px)');
  tick(1500);
  assert.equal(frames.size, 0);
  assert.equal(sheet.style.transform, undefined);
  assert.equal(sheet.style['--day-sheet-scrim-opacity'], undefined);
  assert.equal(document.activeElement, focus);
  assert.equal(sheet.scrollTop, 125);
  assert.equal(sheet.open, true);
});

test('sheet: overshoot compensa il fondo e mantiene le proporzioni del contenuto', t => {
  const { motion, sheet, tick } = environment(t);
  sheet.firstElementChild = { style: { removeProperty(name) { delete this[name]; } } };
  motion.open();
  tick(300);
  assert.match(sheet.style.transform, /scaleY\(/);
  assert.match(sheet.firstElementChild.style.transform, /scaleY\(/);
  const scale = Number(sheet.style.transform.match(/scaleY\(([^)]+)/)[1]);
  const inverse = Number(sheet.firstElementChild.style.transform.match(/scaleY\(([^)]+)/)[1]);
  closeTo(scale * inverse, 1, 1e-12);
  tick(1500);
  assert.equal(sheet.firstElementChild.style.transform, undefined);
});

test('sheet: chiusura volontaria verso il basso, una sola conclusione per pressioni ripetute', t => {
  const { motion, sheet, tick, frames } = environment(t);
  let closed = 0;
  motion.dismiss(() => { closed++; sheet.open = false; });
  motion.dismiss(() => { closed += 100; });
  assert.equal(motion.closing, true);
  assert.equal(closed, 0);
  tick(40);
  assert.ok(parseFloat(sheet.style.transform.match(/\(([^p]+)/)[1]) > 0);
  tick(1500);
  assert.equal(closed, 1);
  assert.equal(motion.closing, false);
  assert.equal(frames.size, 0);
  assert.equal(sheet.style.transform, undefined);
});

test('sheet: riapertura rapida conserva posizione e velocità, invalida la vecchia chiusura', t => {
  const { motion, sheet, tick, discarded } = environment(t);
  let closed = 0;
  motion.open();
  tick(90);
  const position = sheet.style.transform;
  motion.dismiss(() => closed++);
  assert.equal(sheet.style.transform, position);
  tick(120);
  const turning = sheet.style.transform;
  motion.open();
  assert.equal(sheet.style.transform, turning);
  for (const callback of discarded) callback(1000);
  assert.equal(closed, 0);
  assert.equal(sheet.style.transform, turning);
  tick(2000);
  assert.equal(closed, 0);
  assert.equal(sheet.open, true);
});

test('sheet: cancellazione tecnica immediata, callback precedente inoffensiva', t => {
  const { motion, sheet, tick, discarded, frames } = environment(t);
  let closed = 0;
  motion.dismiss(() => closed++);
  tick(30);
  motion.cancel();
  sheet.open = false;
  for (const callback of discarded) callback(2000);
  assert.equal(closed, 0);
  assert.equal(frames.size, 0);
  assert.equal(sheet.style.transform, undefined);
});

for (const event of ['resize', 'viewport-resize', 'viewport-scroll', 'preference', 'hidden', 'pagehide']) {
  test(`sheet: ${event} assesta l’effetto e completa una chiusura pendente`, t => {
    const { motion, host, document, preference, sheet, frames } = environment(t);
    let closed = 0;
    motion.dismiss(() => closed++);
    if (event === 'preference') { preference.matches = false; preference.dispatchEvent(new Event('change')); }
    else if (event === 'hidden') { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); }
    else if (event.startsWith('viewport-')) host.visualViewport.dispatchEvent(new Event(event.slice(9)));
    else host.dispatchEvent(new Event(event));
    assert.equal(closed, 1);
    assert.equal(frames.size, 0);
    assert.equal(sheet.style.transform, undefined);
  });
}

for (const fallback of ['reduced', 'raf', 'geometry', 'detached', 'hidden', 'style-error']) {
  test(`sheet: fallback ${fallback} conserva la chiusura disponibile e pulisce`, t => {
    const { motion, preference, host, sheet, document, frames } = environment(t);
    if (fallback === 'reduced') preference.matches = false;
    if (fallback === 'raf') host.requestAnimationFrame = undefined;
    if (fallback === 'geometry') sheet.getBoundingClientRect = () => ({ top: NaN, height: NaN });
    if (fallback === 'detached') sheet.isConnected = false;
    if (fallback === 'hidden') document.hidden = true;
    if (fallback === 'style-error') sheet.style.setProperty = () => { throw new Error('CSS unsupported'); };
    let closed = 0;
    motion.open();
    motion.dismiss(() => closed++);
    assert.equal(closed, 1);
    assert.equal(frames.size, 0);
    assert.equal(sheet.style.transform, undefined);
  });
}

test('sheet: chiusura nativa diretta pulisce anche durante l’ingresso', t => {
  const { motion, sheet, frames } = environment(t);
  motion.open();
  sheet.open = false;
  sheet.dispatchEvent(new Event('close'));
  assert.equal(frames.size, 0);
  assert.equal(sheet.style.transform, undefined);
});

test('sheet: evento close accodato del dialogo precedente preserva la nuova apertura', t => {
  const { motion, sheet, frames, tick } = environment(t);
  motion.open();
  motion.cancel();
  sheet.open = false;
  sheet.open = true;
  motion.open();
  sheet.dispatchEvent(new Event('close'));
  assert.equal(frames.size, 1);
  assert.equal(sheet.style.transform, 'translateY(450px)');
  tick(1500);
  assert.equal(sheet.open, true);
  assert.equal(frames.size, 0);
});

test('backdrop: ordine di apertura, rimozione e riapertura, con un solo filtro attivo', t => {
  const dialogs = Array.from({ length: 4 }, () => {
    const classes = new Set();
    return { open: false, isConnected: true, matches: () => true,
      classList: { toggle(name, on) { on ? classes.add(name) : classes.delete(name); }, remove: name => classes.delete(name), contains: name => classes.has(name) } };
  });
  let callback, options, disconnected = false;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
  Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, value: class {
    constructor(fn) { callback = fn; }
    observe(root, configuration) { options = configuration; }
    disconnect() { disconnected = true; }
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'MutationObserver', previous) : delete globalThis.MutationObserver);
  const manager = observeModalBackdrops({ documentElement: {}, querySelectorAll: () => dialogs });
  const change = (target, open) => { const oldValue = target.open ? '' : null; target.open = open; callback([{ target, oldValue }]); };
  const covered = target => target.classList.contains('modal-backdrop-covered');
  change(dialogs[3], true);
  change(dialogs[0], true);
  assert.equal(covered(dialogs[3]), true);
  assert.equal(covered(dialogs[0]), false);
  change(dialogs[0], false);
  assert.equal(covered(dialogs[3]), false);
  change(dialogs[1], true);
  dialogs[1].isConnected = false;
  callback([]);
  assert.equal(covered(dialogs[3]), false);
  change(dialogs[3], false);
  change(dialogs[0], true);
  change(dialogs[3], true);
  assert.equal(covered(dialogs[0]), true);
  assert.equal(covered(dialogs[3]), false);
  assert.equal(options.attributeOldValue, true);
  assert.deepEqual(options.attributeFilter, ['open']);
  manager.disconnect();
  assert.equal(disconnected, true);
  assert.equal(dialogs.some(covered), false);
});

test('CSS: blur condiviso 2px, fallback, accessibilità e coreografia dialoghi conservata', () => {
  const css = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');
  const palette = readFileSync(new URL('../styles/base.css', import.meta.url), 'utf8');
  assert.match(palette, /:root, :is\(\.app-dialog, \.calendar-toolbar-sheet, \.day-detail-sheet\)::backdrop\s*\{\s*--bg: #f6f1fa;\s*--scrim: rgba\(25, 16, 33, \.6\)/);
  assert.match(palette, /:root\[data-theme="dark"\] :is\(\.app-dialog, \.calendar-toolbar-sheet, \.day-detail-sheet\)::backdrop\s*\{\s*--bg: #15111b;\s*--scrim: rgba\(0, 0, 0, \.68\)/);
  assert.match(css, /-webkit-backdrop-filter: blur\(2px\)/);
  assert.match(css, /backdrop-filter: blur\(2px\)/);
  assert.match(css, /prefers-reduced-transparency: reduce/);
  assert.match(css, /forced-colors: active/);
  assert.match(css, /modal-backdrop-covered::backdrop/);
  assert.doesNotMatch(css, /animation-name: motion-surface-enter|--motion-duration-short: 160ms/);
  assert.match(css, /\.app-dialog\.motion-material-dialog::before/);
  assert.doesNotMatch(css, /transition[^;]*backdrop-filter|filter: blur\((?!2px)/);
});

test('CSS: tinta leggera solo con blur supportato e ripiego tematico più coprente', () => {
  const css = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');
  const palette = readFileSync(new URL('../styles/base.css', import.meta.url), 'utf8');
  const calendar = readFileSync(new URL('../styles/calendar.css', import.meta.url), 'utf8');
  const dialogs = readFileSync(new URL('../styles/dialog.css', import.meta.url), 'utf8');
  assert.match(palette, /--modal-blur-scrim: rgba\(25, 16, 33, \.24\)/);
  assert.match(palette, /--modal-blur-scrim: rgba\(0, 0, 0, \.32\)/);
  assert.match(css, /@supports \(backdrop-filter: blur\(2px\)\) or \(-webkit-backdrop-filter: blur\(2px\)\)\s*\{\s*:is\(\.app-dialog, \.calendar-toolbar-sheet, \.day-detail-sheet\)::backdrop,\s*\.motion-modal-backdrop\s*\{\s*background: var\(--modal-blur-scrim\)/);
  assert.match(calendar, /\.day-detail-sheet::backdrop\s*\{ background: var\(--scrim\)/);
  assert.match(calendar, /\.calendar-toolbar-sheet::backdrop\s*\{ background: var\(--scrim\)/);
  assert.match(dialogs, /\.app-dialog::backdrop\s*\{\s*background: var\(--scrim\)/);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\)[\s\S]*background: var\(--bg\);\s*opacity: 1/);
  assert.match(css, /@media \(forced-colors: active\)[\s\S]*background: Canvas;\s*opacity: 1/);
  assert.doesNotMatch(css, /(?:calendar-actions-menu|day-detail-slot)[^{}]*\{[^}]*backdrop-filter/);
});
