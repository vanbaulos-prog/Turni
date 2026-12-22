import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCalendarSwipe } from '../src/services/calendar-swipe.js';

// Controlled Pointer Events. Browser gesture arbitration is a manual check.
function setup(t, { supported = true } = {}) {
  const host = new EventTarget();
  host.PointerEvent = supported ? function PointerEvent() {} : undefined;
  host.visualViewport = new EventTarget();
  const document = new EventTarget();
  document.hidden = false;
  const grid = new EventTarget();
  grid.isConnected = true;
  grid.role = 'grid';
  grid.getAttribute = () => grid.role;
  grid.getClientRects = () => [{}];
  grid.getBoundingClientRect = () => ({ width: 300 });
  const classes = new Set(), captures = new Set(), navigations = [];
  grid.classList = { add: name => classes.add(name), remove: name => classes.delete(name) };
  grid.setPointerCapture = id => captures.add(id);
  grid.releasePointerCapture = id => captures.delete(id);
  grid.hasPointerCapture = id => captures.has(id);
  let enabled = true, clicks = 0;
  for (const [name, value] of Object.entries({ window: host, document })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, name, descriptor) : delete globalThis[name]);
  }
  const swipe = createCalendarSwipe(grid, { canNavigate: () => enabled, navigate: amount => navigations.push(amount) });
  grid.addEventListener('click', () => clicks++);
  t.after(() => swipe?.destroy());
  function emit(type, properties = {}) {
    const event = new Event(type, { cancelable: true });
    const defaults = { pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: 250, clientY: 100, detail: 1 };
    for (const [key, value] of Object.entries({ ...defaults, ...properties })) Object.defineProperty(event, key, { value });
    const target = ['pointerdown', 'click', 'lostpointercapture', 'dragstart'].includes(type) ? grid : host;
    target.dispatchEvent(event);
    return event;
  }
  return { grid, host, document, swipe, classes, captures, navigations, emit,
    get clicks() { return clicks; }, disable() { enabled = false; } };
}

for (const [end, direction] of [[50, 1], [450, -1]]) {
  test(`swipe ${direction}: un solo cambio al rilascio, anche oltre il bordo della griglia`, t => {
    const ui = setup(t);
    ui.emit('pointerdown');
    assert.equal(ui.navigations.length, 0);
    ui.emit('pointermove', { clientX: end });
    assert.equal(ui.navigations.length, 0);
    ui.emit('pointerup', { clientX: end, buttons: 0 });
    ui.emit('pointerup', { clientX: end, buttons: 0 });
    assert.deepEqual(ui.navigations, [direction]);
    assert.equal(ui.classes.has('calendar-swipe-dragging'), false);
    assert.equal(ui.captures.size, 0);
    assert.equal(ui.emit('click').defaultPrevented, true);
    assert.equal(ui.clicks, 0);
  });
}

test('gesto breve e inversione verso l’origine conservano il mese e sopprimono il click del drag', t => {
  const ui = setup(t);
  for (const end of [200, 245]) {
    ui.emit('pointerdown');
    ui.emit('pointermove', { clientX: 20 });
    ui.emit('pointerup', { clientX: end });
    assert.equal(ui.emit('click').defaultPrevented, true);
  }
  assert.deepEqual(ui.navigations, []);
});

test('slop touch 18 e mouse 1, click ordinario e tastiera restano disponibili', t => {
  const ui = setup(t);
  ui.emit('pointerdown');
  ui.emit('pointermove', { clientX: 232 });
  ui.emit('pointerup', { clientX: 232 });
  assert.equal(ui.emit('click').defaultPrevented, false);
  assert.equal(ui.clicks, 1);
  ui.emit('pointerdown', { pointerType: 'mouse' });
  ui.emit('pointermove', { pointerType: 'mouse', clientX: 248 });
  ui.emit('pointerup', { pointerType: 'mouse', clientX: 248 });
  assert.equal(ui.emit('click').defaultPrevented, true);
  assert.equal(ui.emit('click', { detail: 0 }).defaultPrevented, false);
  ui.emit('pointerdown');
  ui.emit('pointerup');
  assert.equal(ui.emit('click').defaultPrevented, false);
  assert.equal(ui.clicks, 3);
});

test('scroll verticale o diagonale dominante non viene intercettato né riconvertito in swipe', t => {
  const ui = setup(t);
  ui.emit('pointerdown');
  assert.equal(ui.emit('pointermove', { clientX: 230, clientY: 140 }).defaultPrevented, false);
  ui.emit('pointermove', { clientX: 0, clientY: 145 });
  ui.emit('pointerup', { clientX: 0, clientY: 145 });
  assert.deepEqual(ui.navigations, []);
  assert.equal(ui.captures.size, 0);
});

for (const interruption of ['pointercancel', 'lostpointercapture', 'resize', 'blur', 'pagehide', 'scroll', 'keydown', 'hidden', 'viewport', 'cancel']) {
  test(`interruzione ${interruption}: nessun mese modificato e pulizia del gesto`, t => {
    const ui = setup(t);
    ui.emit('pointerdown');
    ui.emit('pointermove', { clientX: 40 });
    if (interruption === 'lostpointercapture') ui.captures.clear();
    if (interruption === 'hidden') { ui.document.hidden = true; ui.document.dispatchEvent(new Event('visibilitychange')); }
    else if (interruption === 'viewport') ui.host.visualViewport.dispatchEvent(new Event('resize'));
    else if (interruption === 'cancel') ui.swipe.cancel();
    else ui.emit(interruption);
    ui.emit('pointerup', { clientX: 40 });
    assert.deepEqual(ui.navigations, []);
    assert.equal(ui.classes.has('calendar-swipe-dragging'), false);
    assert.equal(ui.captures.size, 0);
    assert.equal(ui.emit('click').defaultPrevented, true);
  });
}

test('secondo dito e pointer estraneo annullano il gesto senza riattivare il click', t => {
  const ui = setup(t);
  ui.emit('pointerdown');
  ui.emit('pointermove', { clientX: 40 });
  const second = new Event('pointerdown');
  Object.defineProperty(second, 'pointerId', { value: 2 });
  ui.host.dispatchEvent(second);
  ui.emit('pointerdown', { pointerId: 2, isPrimary: false });
  ui.emit('pointerup', { clientX: 40 });
  assert.deepEqual(ui.navigations, []);
  assert.equal(ui.emit('click').defaultPrevented, true);
});

test('50 trascinamenti rapidi producono al massimo 50 comandi, senza code', t => {
  const ui = setup(t);
  for (let index = 0; index < 50; index++) {
    ui.emit('pointerdown');
    ui.emit('pointermove', { clientX: 40 });
    ui.emit('pointerup', { clientX: 40 });
    ui.emit('pointermove', { clientX: 0 });
  }
  assert.equal(ui.navigations.length, 50);
});

for (const reason of ['view', 'guard', 'capture']) {
  test(`fallback ${reason}: conserva il periodo e i comandi alternativi`, t => {
    const ui = setup(t);
    if (reason === 'view') ui.grid.role = 'list';
    if (reason === 'guard') ui.disable();
    if (reason === 'capture') ui.grid.setPointerCapture = () => { throw new Error('Unsupported'); };
    ui.emit('pointerdown');
    ui.emit('pointermove', { clientX: 40 });
    ui.emit('pointerup', { clientX: 40 });
    assert.deepEqual(ui.navigations, []);
    if (reason === 'capture') assert.equal(ui.emit('click').defaultPrevented, true);
  });
}

test('API mancanti lasciano touch-action e comandi senza intercettazioni', t => {
  const ui = setup(t, { supported: false });
  assert.equal(ui.swipe, null);
  assert.equal(ui.classes.size, 0);
  assert.equal(ui.emit('click').defaultPrevented, false);
});

test('destroy interrompe il gesto e rimuove listener, cattura e classi', t => {
  const ui = setup(t);
  ui.emit('pointerdown');
  ui.emit('pointermove', { clientX: 40 });
  ui.swipe.destroy();
  ui.emit('pointerdown');
  ui.emit('pointermove', { clientX: 40 });
  ui.emit('pointerup', { clientX: 40 });
  assert.equal(ui.captures.size, 0);
  assert.equal(ui.classes.size, 0);
  assert.deepEqual(ui.navigations, []);
  assert.equal(ui.emit('click').defaultPrevented, false);
});

test('CSS: solo la griglia Mese abilita pan-y e pinch, con feedback non animato', () => {
  const css = readFileSync(new URL('../styles/calendar.css', import.meta.url), 'utf8');
  assert.match(css, /#calendar\.calendar-swipe-ready\[role="grid"\] \{ touch-action: pan-y pinch-zoom/);
  assert.doesNotMatch(css, /calendar-swipe[^{}]*\{[^}]*(?:animation|transition|touch-action: none)/);
});
