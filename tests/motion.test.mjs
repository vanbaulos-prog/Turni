import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSharedAxisTransition, createSharedAxisStepTransition, createFadeThroughTransition, createSelectionIndicator } from '../src/services/motion.js';

test('stili Tema/Vista: capsula, focus e contrasto forzato restano distinti senza bordi decorativi', () => {
  const panels = readFileSync(new URL('../styles/panels.css', import.meta.url), 'utf8');
  const calendar = readFileSync(new URL('../styles/calendar.css', import.meta.url), 'utf8');
  const motion = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');
  assert.match(panels, /\.theme-options\s*\{[^}]*border: 1px solid transparent/);
  assert.match(panels, /label \+ label \{ border-inline-start: 1px solid transparent/);
  assert.doesNotMatch(panels, /input:checked \+ span::after \{ border-color: var\(--accent\)/);
  assert.doesNotMatch(calendar, /\.calendar-view-picker \.theme-options(?:::before| label \+ label::before)/);
  assert.match(panels, /input:enabled:focus-visible \+ span\s*\{\s*outline: 3px solid var\(--focus\)/);
  assert.match(panels, /input:checked \+ span::after \{ border-color: CanvasText/);
  assert.match(panels, /outline: 3px dashed Highlight; outline-offset: 2px/);
  assert.match(panels, /label:hover input:enabled \+ span/);
  assert.match(panels, /label:active input:enabled \+ span/);
  assert.match(motion, /\.theme-options.selection-indicator-ready input:checked \+ span \{ background: transparent/);
  assert.match(motion, /forced-colors: active[\s\S]*\.selection-indicator \{ display: none/);
});

test('stili azioni calendario: superficie trasparente, area touch e focus con ripiego di sistema', () => {
  const calendar = readFileSync(new URL('../styles/calendar.css', import.meta.url), 'utf8');
  const base = readFileSync(new URL('../styles/base.css', import.meta.url), 'utf8');
  assert.match(calendar, /\.calendar-toolbar-toggle\s*\{[^}]*width: var\(--control-size\)[^}]*border-color: transparent;[^}]*background: transparent/);
  assert.match(calendar, /\.calendar-toolbar-toggle:enabled:hover/);
  assert.match(calendar, /\.calendar-toolbar-toggle:enabled:active/);
  assert.match(calendar, /\.calendar-toolbar-toggle:focus-visible \{ outline: 3px dashed Highlight/);
  assert.match(calendar, /border-color: ButtonText; background: ButtonFace; color: ButtonText/);
  assert.match(base, /:where\(button, input, select\):focus-visible\s*\{\s*outline: 3px solid var\(--focus\)/);
  assert.doesNotMatch(calendar, /\.calendar-toolbar-toggle[^{}]*\{[^}]*(?:transition|animation|outline:\s*(?:0|none))/);
});

// Controlled DOM/WAAPI doubles: validate lifecycle and orchestration, not pixels
// or the browser's interpolation. Visual approval is supplied by the user.
class Events extends EventTarget {
  listeners = new Map();
  addEventListener(type, fn, options) {
    super.addEventListener(type, fn, options);
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn, options) {
    super.removeEventListener(type, fn, options);
    this.listeners.get(type)?.delete(fn);
  }
  listenerCount() { return [...this.listeners.values()].reduce((n, set) => n + set.size, 0); }
}

class Element extends Events {
  constructor(environment, tag = 'div') {
    super();
    this.environment = environment;
    this.tag = tag;
    this.attrs = new Map();
    this.children = [];
    this.inert = false;
    this.isConnected = true;
    this.hidden = false;
    this.scrollTop = 0;
    this.scrollLeft = 0;
    this.textContent = '';
    this.computed = {};
    this.style = {};
    this.classList = {
      add: (...names) => this.setAttribute('class', [...new Set([...this.classes(), ...names])].join(' ')),
      remove: (...names) => this.setAttribute('class', this.classes().filter(n => !names.includes(n)).join(' ')),
      contains: name => this.classes().includes(name)
    };
  }
  classes() { return (this.getAttribute('class') || '').split(' ').filter(Boolean); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  removeAttribute(name) { this.attrs.delete(name); }
  get firstElementChild() { return this.children[0] ?? null; }
  get nextElementSibling() { return this.parentElement?.children[this.parentElement.children.indexOf(this) + 1] ?? null; }
  get offsetWidth() { return parseFloat(this.style.width) || 600; }
  get offsetHeight() { return parseFloat(this.style.height) || 400; }
  getBoundingClientRect() {
    if (this.rect) return this.rect;
    if (this.classList.contains('selection-indicator')) {
      const group = this.parentElement, bounds = group.getBoundingClientRect();
      const sx = bounds.width / group.offsetWidth, sy = bounds.height / group.offsetHeight;
      return { left: bounds.left + (parseFloat(this.style.left) + group.clientLeft) * sx,
        top: bounds.top + (parseFloat(this.style.top) + group.clientTop) * sy,
        width: parseFloat(this.style.width) * sx, height: parseFloat(this.style.height) * sy };
    }
    return { top: 0, left: 0, width: 600, height: 400 };
  }
  contains(element) { return this === element || this.children.some(child => child.contains(element)); }
  appendChild(child) { child.parentElement = this; child.isConnected = true; this.children.push(child); return child; }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this);
    this.parentElement = null;
    this.isConnected = false;
  }
  getClientRects() {
    for (let node = this; node; node = node.parentElement) if (node.hidden || !node.isConnected) return [];
    return [{}];
  }
  matches(selector) {
    return selector.split(',').some(part => {
      const value = part.trim();
      return value.startsWith('.') ? this.classList.contains(value.slice(1))
        : value.startsWith('[') ? this.attrs.has(value.slice(1, -1)) : this.tag === value;
    });
  }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [
      ...(selector === '*' || child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)
    ]);
  }
  cloneNode() {
    const clone = new Element(this.environment, this.tag);
    clone.attrs = new Map(this.attrs);
    clone.inert = this.inert;
    clone.hidden = this.hidden;
    clone.textContent = this.textContent;
    clone.style = { ...this.style };
    for (const child of this.children) clone.appendChild(child.cloneNode(true));
    return clone;
  }
  animate(keyframes, options) {
    const env = this.environment;
    if (env.throwOnAnimation === env.animations.length + 1) throw new Error('WAAPI unavailable');
    let resolve, reject;
    const finished = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    const animation = {
      target: this, keyframes, options, startTime: null, finished, cancelled: false,
      cancel() { this.cancelled = true; reject(new DOMException('Cancelled', 'AbortError')); },
      finish() { resolve(); }
    };
    env.animations.push(animation);
    return animation;
  }
}

function setup(t) {
  const css = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');
  const tokens = new Map([...css.matchAll(/(--motion-[\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]));
  const env = { animations: [], observers: [], tokens };
  const body = new Element(env), viewport = new Element(env), content = new Element(env);
  viewport.setAttribute('id', 'manualDayContent');
  viewport.classList.add('motion-shared-axis-viewport');
  content.setAttribute('id', 'manualDayBody');
  content.textContent = 'day A';
  body.appendChild(viewport);
  viewport.appendChild(content);
  const input = new Element(env, 'input');
  for (const [key, value] of Object.entries({ id: 'time', name: 'manualInsertionMode', form: 'form', autofocus: '', 'aria-live': 'polite' })) input.setAttribute(key, value);
  content.appendChild(input);
  const footer = new Element(env, 'button');
  body.appendChild(footer);
  const window = new Events(), document = new Events(), preference = new Events();
  preference.matches = true;
  window.matchMedia = query => { assert.equal(query, '(prefers-reduced-motion: no-preference)'); return preference; };
  window.visualViewport = new Events();
  Object.assign(document, { body, activeElement: footer, timeline: { currentTime: 1234 } });
  class Observer {
    constructor(callback) { this.callback = callback; this.disconnected = false; env.observers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
    fire() { if (!this.disconnected) this.callback(); }
  }
  const globals = { window, document, MutationObserver: Observer, getComputedStyle: node => ({
    opacity: node.computed.opacity ?? '1', transform: node.computed.transform ?? 'none',
    getPropertyValue: name => tokens.get(name) ?? ''
  }) };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const controller = createSharedAxisTransition(content, viewport);
  t.after(() => {
    controller.cancel();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  const snapshots = () => viewport.querySelectorAll('.motion-shared-axis-snapshot');
  const assertClean = () => {
    assert.equal(snapshots().length, 0);
    assert.equal(viewport.classList.contains('motion-shared-axis-active'), false);
    assert.equal(viewport.classList.contains('motion-shared-axis-backward'), false);
    for (const events of [content, window, document, preference, window.visualViewport]) assert.equal(events.listenerCount(), 0);
    assert.ok(env.observers.every(observer => observer.disconnected));
    assert.equal(document.activeElement, footer);
  };
  return { ...env, controller, content, viewport, input, window, document, preference, snapshots, assertClean };
}

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

function setupEditorDetails(t) {
  const ui = setup(t);
  const motion = createFadeThroughTransition(ui.viewport, { editor: true });
  t.after(() => motion.cancel());
  return { ...ui, motion, copies: () => ui.viewport.querySelectorAll('.motion-fade-through-snapshot') };
}

test('Fade Through dettagli: markup circoscritto a orari e tipologie', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');
  assert.match(css, /\.motion-editor-details-viewport\s*\{[^}]*margin-bottom: var\(--space-4\)/);
  assert.match(css, /\.edit-details-body > \.shift-choices \{ margin-bottom: 0; \}/);
  const stack = [], ancestors = new Map();
  const voidTags = new Set(['meta', 'link', 'input', 'img', 'br', 'hr']);
  for (const [, closing, tag, attributes] of html.matchAll(/<(\/?)([a-z][\w-]*)([^>]*)>/gi)) {
    if (closing) { stack.pop(); continue; }
    const id = attributes.match(/\bid="([^"]+)"/)?.[1];
    if (id) ancestors.set(id, stack.filter(Boolean));
    if (!voidTags.has(tag) && !/\/\s*$/.test(attributes)) stack.push(id);
  }
  for (const id of ['editTimedFields', 'editChoices']) assert.ok(ancestors.get(id).includes('editDetailsBody'));
  for (const id of ['editDateTitle', 'currentShift', 'editTimedEntries', 'backEdit', 'saveEdit', 'deleteSelectedShift']) {
    assert.equal(ancestors.get(id).includes('editDetailsViewport'), false);
  }
});

test('Fade Through dettagli: profilo Flutter 90/210, scala e copia inerte senza layout calendario', async t => {
  const ui = setupEditorDetails(t);
  const ticket = ui.motion.prepare(ui.content);
  ui.content.textContent = 'new shift';
  ui.motion.play(ticket, ui.content);
  const [out, enter, scale] = ui.animations;
  assert.equal(out.options.duration, 90);
  assert.equal(out.options.easing, 'cubic-bezier(0.4, 0, 1, 1)');
  assert.equal(enter.options.delay, 90);
  assert.equal(enter.options.duration, 210);
  assert.equal(enter.options.easing, 'cubic-bezier(0, 0, 0.2, 1)');
  assert.deepEqual(scale.keyframes, [{ transform: 'scale(0.92)' }, { transform: 'scale(1)' }]);
  assert.ok(ui.animations.every(animation => animation.startTime === 1234));
  assert.equal(ui.copies()[0].inert, true);
  assert.equal(ui.copies()[0].getAttribute('aria-hidden'), 'true');
  assert.equal(ui.copies()[0].querySelectorAll('[id]').length, 0);
  assert.equal(ui.copies()[0].classList.contains('motion-calendar-snapshot'), false);
  ui.animations.forEach(animation => animation.finish()); await flush();
  assert.equal(ui.copies().length, 0);
  assert.equal(ui.content.textContent, 'new shift');
});

for (const timing of ['before', 'after']) {
  test(`Fade Through dettagli: focus interno ${timing} cattura usa il risultato statico`, t => {
    const ui = setupEditorDetails(t);
    if (timing === 'before') ui.document.activeElement = ui.input;
    const ticket = ui.motion.prepare(ui.content);
    ui.document.activeElement = ui.input;
    ui.motion.play(ticket, ui.content);
    assert.equal(ui.animations.length, 0);
    assert.equal(ui.document.activeElement, ui.input);
    assert.equal(ui.copies().length, 0);
  });
}

for (const change of ['top', 'width', 'scroll']) {
  test(`Fade Through dettagli: ${change} variato prima della presentazione usa fallback`, t => {
    const ui = setupEditorDetails(t);
    const ticket = ui.motion.prepare(ui.content);
    if (change === 'scroll') ui.viewport.scrollTop = 100;
    else ui.viewport.rect = { ...ui.viewport.getBoundingClientRect(), [change]: 320 };
    ui.motion.play(ticket, ui.content);
    assert.equal(ui.animations.length, 0);
    assert.equal(ui.copies().length, 0);
  });
}

test('Fade Through dettagli: 50 selezioni, focus e reduced motion eliminano fill e copie', t => {
  const ui = setupEditorDetails(t);
  for (let index = 0; index < 50; index++) {
    const ticket = ui.motion.prepare(ui.content);
    ui.content.textContent = String(index);
    ui.motion.play(ticket, ui.content);
    assert.equal(ui.copies().length, 1);
  }
  ui.content.dispatchEvent(new Event('focusin'));
  assert.equal(ui.copies().length, 0);
  ui.motion.play(ui.motion.prepare(ui.content), ui.content);
  ui.preference.matches = false;
  ui.preference.dispatchEvent(new Event('change'));
  assert.equal(ui.copies().length, 0);
  assert.equal(ui.content.textContent, '49');
  assert.ok(ui.animations.every(animation => animation.cancelled));
});

test('Fade Through dettagli: resize osservato elimina effetti e osservatori', t => {
  const ui = setupEditorDetails(t);
  let resize, disconnected = false;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { disconnected = true; }
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'ResizeObserver', previous) : delete globalThis.ResizeObserver);
  ui.motion.play(ui.motion.prepare(ui.content), ui.content);
  ui.viewport.rect = { top: 0, left: 0, width: 393, height: 300 };
  resize();
  assert.equal(ui.copies().length, 0);
  assert.equal(disconnected, true);
});

for (const failure of ['reduced', 'api', 'partial']) {
  test(`Fade Through dettagli: fallback ${failure} mantiene il contenuto aggiornato`, t => {
    const ui = setupEditorDetails(t);
    if (failure === 'reduced') ui.preference.matches = false;
    if (failure === 'api') ui.content.animate = undefined;
    // The animation fixture shares the environment through each element.
    if (failure === 'partial') ui.content.environment.throwOnAnimation = 2;
    const ticket = ui.motion.prepare(ui.content);
    ui.content.textContent = 'accepted';
    ui.motion.play(ticket, ui.content);
    assert.equal(ui.copies().length, 0);
    assert.equal(ui.content.textContent, 'accepted');
    assert.ok(ui.animations.every(animation => animation.cancelled));
  });
}

for (const direction of [1, -1]) {
  test(`fasi Modifica ${direction}: ricetta Flutter e focus iniziale immediato`, async t => {
    const ui = setup(t);
    const motion = createSharedAxisStepTransition(ui.content, ui.viewport);
    t.after(() => motion.cancel());
    ui.document.activeElement = ui.input;
    const ticket = motion.prepare(direction);
    assert.ok(ticket);
    assert.equal(ui.animations.length, 0);
    ui.content.textContent = 'accepted step';
    motion.play(ticket);
    ui.content.dispatchEvent(new Event('focusin'));
    assert.equal(ui.snapshots().length, 1);
    assert.equal(ui.document.activeElement, ui.input);
    const [exit, enter, fadeOut, fadeIn] = ui.animations;
    assert.equal(exit.keyframes.at(-1).transform, `translateX(${-direction * 30}px)`);
    assert.equal(enter.keyframes[0].transform, `translateX(${direction * 30}px)`);
    assert.equal(exit.options.duration, 300);
    assert.equal(enter.options.easing, 'cubic-bezier(0.4, 0, 0.2, 1)');
    assert.equal(fadeOut.options.duration, 90);
    assert.equal(fadeIn.options.delay, 90);
    assert.equal(fadeIn.options.duration, 210);
    assert.ok(ui.animations.every(animation => animation.startTime === 1234));
    assert.equal(ui.viewport.classList.contains('motion-shared-axis-backward'), direction < 0);
    assert.equal(ui.snapshots()[0].inert, true);
    assert.equal(ui.snapshots()[0].querySelectorAll('[id]').length, 0);
    ui.animations.forEach(animation => animation.finish());
    await flush();
    assert.equal(ui.snapshots().length, 0);
  });
}

test('fasi Modifica: ticket scartati o superati non avviano effetti', t => {
  const ui = setup(t);
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport);
  t.after(() => motion.cancel());
  const rejected = motion.prepare();
  motion.discard(rejected); motion.play(rejected);
  const stale = motion.prepare(), current = motion.prepare(-1);
  motion.play(stale);
  assert.equal(ui.animations.length, 0);
  motion.play(current);
  assert.equal(ui.animations.length, 4);
});

for (const change of ['width', 'scroll', 'reduced', 'hidden']) {
  test(`fasi Modifica: ${change} fra cattura e presentazione conserva il risultato statico`, t => {
    const ui = setup(t);
    const motion = createSharedAxisStepTransition(ui.content, ui.viewport);
    const ticket = motion.prepare();
    if (change === 'width') ui.viewport.rect = { top: 0, left: 0, width: 320, height: 400 };
    if (change === 'scroll') ui.viewport.scrollTop = 100;
    if (change === 'reduced') ui.preference.matches = false;
    if (change === 'hidden') ui.viewport.hidden = true;
    motion.play(ticket);
    assert.equal(ui.animations.length, 0);
    assert.equal(ui.snapshots().length, 0);
  });
}

test('fasi Modifica: 50 ritorni rapidi e input eliminano copie e callback superate', async t => {
  const ui = setup(t);
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport);
  t.after(() => motion.cancel());
  for (let index = 0; index < 50; index++) {
    const ticket = motion.prepare(index % 2 ? -1 : 1);
    ui.content.textContent = String(index);
    motion.play(ticket);
    assert.equal(ui.snapshots().length, 1);
  }
  ui.content.dispatchEvent(new Event('pointerdown'));
  await flush();
  assert.equal(ui.snapshots().length, 0);
  assert.equal(ui.content.textContent, '49');
  assert.ok(ui.animations.every(animation => animation.cancelled));
});

test('fasi Modifica: Tab esterno e movimento ridotto dinamico puliscono gli effetti', t => {
  const ui = setup(t);
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport);
  t.after(() => motion.cancel());
  motion.play(motion.prepare());
  ui.window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Tab' }));
  assert.equal(ui.snapshots().length, 0);
  motion.play(motion.prepare(-1));
  ui.preference.matches = false;
  ui.preference.dispatchEvent(new Event('change'));
  assert.equal(ui.snapshots().length, 0);
});

test('fasi Modifica: variazione di geometria osservata rimuove copia e listener', t => {
  const ui = setup(t);
  let resize, disconnected = false;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { disconnected = true; }
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'ResizeObserver', previous) : delete globalThis.ResizeObserver);
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport);
  motion.play(motion.prepare());
  ui.viewport.rect = { top: 0, left: 0, width: 393, height: 300 };
  resize();
  assert.equal(disconnected, true);
  ui.assertClean();
});

for (const direction of [1, -1]) {
  test(`fasi Inserimento ${direction}: cambio di frame conserva ricetta e copia alle coordinate originarie`, t => {
    const ui = setup(t);
    const motion = createSharedAxisStepTransition(ui.content, ui.viewport, { frameChange: true });
    t.after(() => motion.cancel());
    const ticket = motion.prepare(direction);
    ui.viewport.rect = { top: 50, left: 12, width: 393, height: 640 };
    motion.play(ticket);
    const copy = ui.snapshots()[0];
    assert.equal(copy.style.position, 'fixed');
    assert.equal(copy.style.left, '0px');
    assert.equal(copy.style.width, '600px');
    assert.equal(ui.animations.length, 4);
    assert.equal(ui.animations[0].keyframes.at(-1).transform, `translateX(${-direction * 30}px)`);
    assert.equal(ui.animations[1].options.duration, 300);
    ui.window.visualViewport.dispatchEvent(new Event('resize'));
    assert.equal(ui.snapshots().length, 0);
  });
}

test('fasi Inserimento: tastiera cambiata durante una conferma usa il risultato statico', t => {
  const ui = setup(t);
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport, { frameChange: true });
  const ticket = motion.prepare();
  ui.window.visualViewport.height = 250;
  motion.play(ticket);
  assert.equal(ui.animations.length, 0);
  assert.equal(ui.snapshots().length, 0);
});

test('fasi Inserimento: copia preserva stili dipendenti dagli ID prima di rimuoverli', t => {
  const ui = setup(t);
  const computed = globalThis.getComputedStyle;
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: node => ({
    ...computed(node), getPropertyValue: name => name === 'padding' ? '0px' : computed(node).getPropertyValue(name)
  }) });
  const originalClone = ui.viewport.cloneNode.bind(ui.viewport);
  ui.viewport.cloneNode = () => {
    const copy = originalClone(true);
    for (const node of [copy, ...copy.querySelectorAll('*')]) {
      node.style.setProperty = (name, value) => { node.style[name] = value; };
    }
    return copy;
  };
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport, { frameChange: true });
  t.after(() => motion.cancel());
  motion.play(motion.prepare());
  assert.equal(ui.snapshots()[0].firstElementChild.style.padding, '0px');
  assert.equal(ui.snapshots()[0].querySelectorAll('[id]').length, 0);
});

test('fasi Inserimento: 50 cambi di frame, interazione e preferenza ridotta puliscono le copie', t => {
  const ui = setup(t);
  const motion = createSharedAxisStepTransition(ui.content, ui.viewport, { frameChange: true });
  t.after(() => motion.cancel());
  for (let index = 0; index < 50; index++) {
    const ticket = motion.prepare(index % 2 ? -1 : 1);
    ui.viewport.rect = { top: index % 2 ? 100 : 0, left: 0, width: 393, height: 640 };
    motion.play(ticket);
    assert.equal(ui.snapshots().length, 1);
  }
  ui.content.dispatchEvent(new Event('keydown'));
  assert.equal(ui.snapshots().length, 0);
  ui.preference.matches = false;
  motion.play(motion.prepare());
  assert.equal(ui.snapshots().length, 0);
  assert.ok(ui.animations.every(animation => animation.cancelled));
});

test('fasi Inserimento: frame mobile stabile e contenitori di scorrimento preservati nel CSS', () => {
  const css = readFileSync(new URL('../styles/panels.css', import.meta.url), 'utf8');
  assert.match(css, /#manualPanel\.editing-day #manualStepViewport\s*\{[^}]*position: fixed;[^}]*overflow: hidden/);
  assert.match(css, /#manualPanel\.editing-day #manualStepBody > #manualEntry \{ position: static; \}/);
  assert.match(css, /\.manual-editor-content\s*\{[^}]*overflow: auto/);
  assert.match(css, /\.manual-editor-short \.manual-editor-layout[^}]*overflow: auto/);
});

for (const direction of [1, -1]) {
  test(`Shared Axis ${direction}: rendering immediato e quattro tracce conformi al pin Flutter`, t => {
    const ui = setup(t);
    let updates = 0;
    assert.equal(ui.controller.run(() => { updates++; ui.content.textContent = 'day B'; return 'committed'; }, { direction }), 'committed');
    assert.equal(updates, 1);
    assert.equal(ui.content.textContent, 'day B');
    assert.equal(ui.snapshots()[0].firstElementChild.textContent, 'day A');
    const [exitX, enterX, exitFade, enterFade] = ui.animations;
    assert.equal(ui.animations.length, 4);
    assert.ok(ui.animations.every(animation => animation.startTime === 1234));
    for (const animation of [exitX, enterX]) {
      assert.equal(animation.options.duration, 300);
      assert.equal(animation.options.easing, 'cubic-bezier(0.4, 0, 0.2, 1)');
    }
    assert.equal(exitX.keyframes[1].transform, `translateX(${-direction * 30}px)`);
    assert.equal(enterX.keyframes[0].transform, `translateX(${direction * 30}px)`);
    assert.equal(enterX.keyframes[1].transform, 'translateX(0)');
    assert.deepEqual(exitFade.keyframes, [{ opacity: 1 }, { opacity: 0 }]);
    assert.deepEqual(exitFade.options, { duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'both' });
    assert.deepEqual(enterFade.options, { delay: 90, duration: 210, easing: 'cubic-bezier(0, 0, 0.2, 1)', fill: 'both' });
    assert.equal(exitFade.target, ui.snapshots()[0]);
    assert.equal(enterFade.target, ui.content);
    assert.equal(ui.viewport.classList.contains('motion-shared-axis-backward'), direction < 0);
  });
}

test('50 navigazioni alternate conservano l’ultimo stato senza code o callback obsolete', async t => {
  const ui = setup(t);
  let updates = 0;
  for (let index = 0; index < 50; index++) {
    ui.controller.run(() => { updates++; ui.content.textContent = `day ${index}`; }, { direction: index % 2 ? -1 : 1 });
    assert.equal(ui.snapshots().length, 1);
    assert.equal(ui.snapshots()[0].querySelectorAll('.motion-shared-axis-snapshot').length, 0);
  }
  await flush();
  assert.equal(updates, 50);
  assert.equal(ui.content.textContent, 'day 49');
  assert.ok(ui.animations.slice(0, -4).every(animation => animation.cancelled));
  assert.ok(ui.animations.slice(-4).every(animation => !animation.cancelled));
  assert.equal(ui.snapshots().length, 1);
  ui.animations.slice(-4).forEach(animation => animation.finish());
  await flush();
  ui.assertClean();
});

test('retarget prima del fade-in campiona la copia ancora visibile, senza salto a opacità piena', t => {
  const ui = setup(t);
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  ui.snapshots()[0].computed.opacity = '0.4';
  ui.snapshots()[0].firstElementChild.computed.transform = 'matrix(1, 0, 0, 1, -12, 0)';
  ui.content.computed.opacity = '0';
  ui.controller.run(() => { ui.content.textContent = 'day C'; }, { direction: -1 });
  assert.equal(ui.snapshots()[0].firstElementChild.textContent, 'day A');
  assert.equal(ui.animations[4].keyframes[0].transform, 'matrix(1, 0, 0, 1, -12, 0)');
  assert.equal(ui.animations[6].keyframes[0].opacity, 0.4);
  assert.equal(ui.content.textContent, 'day C');
});

test('retarget dopo il fade-out acquisisce l’entrante e preserva lo scroll della copia', t => {
  const ui = setup(t);
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  ui.snapshots()[0].computed.opacity = '0';
  ui.content.computed.opacity = '0.65';
  ui.content.computed.transform = 'matrix(1, 0, 0, 1, 10, 0)';
  ui.viewport.scrollTop = 120;
  ui.controller.run(() => { ui.content.textContent = 'day C'; ui.viewport.scrollTop = 0; });
  assert.equal(ui.snapshots()[0].firstElementChild.textContent, 'day B');
  assert.equal(ui.snapshots()[0].scrollTop, 120);
  assert.equal(ui.viewport.scrollTop, 0);
  assert.equal(ui.animations[4].keyframes[0].transform, 'matrix(1, 0, 0, 1, 10, 0)');
  assert.equal(ui.animations[6].keyframes[0].opacity, 0.65);
});

test('copia uscente inerte, senza identità o gruppi form duplicati; focus reale invariato', t => {
  const ui = setup(t);
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  const snapshot = ui.snapshots()[0];
  assert.equal(snapshot.inert, true);
  assert.equal(snapshot.getAttribute('aria-hidden'), 'true');
  for (const node of [snapshot, ...snapshot.querySelectorAll('*')]) {
    for (const attr of ['id', 'name', 'form', 'autofocus', 'aria-live']) assert.equal(node.getAttribute(attr), null);
  }
  assert.equal(snapshot.querySelectorAll('input')[0].getAttribute('tabindex'), '-1');
  assert.equal(ui.input.getAttribute('name'), 'manualInsertionMode');
  assert.notEqual(ui.document.activeElement, snapshot);
});

test('cancellazione idempotente elimina effetti e osservatori senza toccare il giorno accettato', async t => {
  const ui = setup(t);
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  ui.controller.cancel();
  ui.controller.cancel();
  await flush();
  ui.assertClean();
  assert.ok(ui.animations.every(animation => animation.cancelled));
  assert.equal(ui.content.textContent, 'day B');
});

test('annullare una regione non interrompe la transizione di un’altra regione', async t => {
  const ui = setup(t);
  const viewport = new Element(ui.content.environment), content = new Element(ui.content.environment);
  ui.document.body.appendChild(viewport);
  viewport.appendChild(content);
  const second = createSharedAxisTransition(content, viewport);
  t.after(() => second.cancel());
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  second.run(() => { content.textContent = 'independent'; });
  ui.controller.cancel();
  await flush();
  assert.ok(ui.animations.slice(0, 4).every(animation => animation.cancelled));
  assert.ok(ui.animations.slice(4).every(animation => !animation.cancelled));
  assert.equal(viewport.querySelectorAll('.motion-shared-axis-snapshot').length, 1);
  assert.equal(content.textContent, 'independent');
  second.cancel();
  await flush();
  ui.assertClean();
  assert.equal(viewport.querySelectorAll('.motion-shared-axis-snapshot').length, 0);
  assert.equal(content.listenerCount(), 0);
});

test('il termine del solo fade uscente non rimuove prematuramente la transizione', async t => {
  const ui = setup(t);
  ui.controller.run(() => {});
  ui.animations[2].finish();
  await flush();
  assert.equal(ui.snapshots().length, 1);
  assert.equal(ui.animations[2].options.fill, 'both');
  ui.animations.forEach(animation => animation.finish());
  await flush();
  ui.assertClean();
});

test('reduced motion iniziale applica una sola volta lo stato senza effetti', t => {
  const ui = setup(t);
  ui.preference.matches = false;
  let updates = 0;
  ui.controller.run(() => { updates++; ui.content.textContent = 'day B'; });
  assert.equal(updates, 1);
  assert.equal(ui.animations.length, 0);
  ui.assertClean();
});

test('reduced motion durante l’effetto annulla subito e non riparte disattivandolo', async t => {
  const ui = setup(t);
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  ui.preference.matches = false;
  ui.preference.dispatchEvent(new Event('change'));
  await flush();
  ui.assertClean();
  ui.preference.matches = true;
  ui.preference.dispatchEvent(new Event('change'));
  assert.equal(ui.animations.length, 4);
  assert.equal(ui.content.textContent, 'day B');
});

for (const [label, target, type] of [
  ['resize finestra', 'window', 'resize'], ['scroll finestra', 'window', 'scroll'],
  ['uscita pagina', 'window', 'pagehide'], ['visibilità pagina', 'document', 'visibilitychange'],
  ['resize tastiera/viewport', 'visualViewport', 'resize'], ['scroll viewport', 'visualViewport', 'scroll'],
  ['pressione sul campo', 'content', 'pointerdown'], ['tastiera sul campo', 'content', 'keydown'],
  ['focus nel contenuto', 'content', 'focusin'], ['rotella', 'content', 'wheel'], ['tocco', 'content', 'touchstart']
]) {
  test(`${label}: interruzione locale e pulizia completa`, async t => {
    const ui = setup(t);
    ui.controller.run(() => {});
    (target === 'visualViewport' ? ui.window.visualViewport : ui[target]).dispatchEvent(new Event(type));
    await flush();
    ui.assertClean();
  });
}

test('nascondere l’editor cancella tramite l’osservatore degli antenati', async t => {
  const ui = setup(t);
  ui.controller.run(() => {});
  ui.viewport.hidden = true;
  ui.observers[0].fire();
  await flush();
  ui.assertClean();
});

for (const fallback of ['WAAPI', 'inert', 'tokens', 'timeline', 'focus interno']) {
  test(`fallback ${fallback}: rendering immediato e nessuna risorsa residua`, async t => {
    const ui = setup(t);
    if (fallback === 'WAAPI') ui.content.animate = undefined;
    if (fallback === 'inert') delete ui.viewport.inert;
    if (fallback === 'tokens') ui.tokens.delete('--motion-duration-shared-axis');
    if (fallback === 'timeline') ui.document.timeline = undefined;
    if (fallback === 'focus interno') ui.document.activeElement = ui.input;
    let updates = 0;
    ui.controller.run(() => { updates++; ui.content.textContent = 'day B'; });
    assert.equal(updates, 1);
    assert.equal(ui.content.textContent, 'day B');
    if (fallback === 'focus interno') {
      assert.equal(ui.document.activeElement, ui.input);
      ui.document.activeElement = ui.document.body.children[1];
    }
    await flush();
    ui.assertClean();
  });
}

test('errore WAAPI dopo il primo effetto non lascia promesse rifiutate o risorse', async t => {
  const ui = setup(t);
  ui.animations.length = 0;
  // The target instances share the environment used by animate().
  ui.content.environment.throwOnAnimation = 2;
  ui.controller.run(() => { ui.content.textContent = 'day B'; });
  await flush();
  ui.assertClean();
  assert.equal(ui.content.textContent, 'day B');
  assert.equal(ui.animations.length, 1);
  assert.equal(ui.animations[0].cancelled, true);
});

test('un errore del render applicativo propaga e non avvia nuovi effetti', t => {
  const ui = setup(t);
  ui.controller.run(() => {});
  const error = new Error('render failure');
  assert.throws(() => ui.controller.run(() => { throw error; }), value => value === error);
  ui.assertClean();
  assert.equal(ui.animations.length, 4);
  assert.ok(ui.animations.every(animation => animation.cancelled));
});

function fadeSetup(t) {
  const ui = setup(t);
  const fade = createFadeThroughTransition(ui.viewport);
  t.after(() => fade.cancel());
  ui.content.setAttribute('id', 'calendarPanel');
  ui.content.classList.add('panel', 'active');
  const incoming = new Element(ui.content.environment);
  incoming.setAttribute('id', 'settingsPanel');
  incoming.classList.add('panel');
  ui.viewport.appendChild(incoming);
  const snapshots = () => ui.viewport.querySelectorAll('.motion-fade-through-snapshot');
  const start = () => {
    const ticket = fade.prepare(ui.content);
    ui.content.classList.remove('active');
    incoming.classList.add('active');
    fade.play(ticket, incoming);
    return ticket;
  };
  const clean = () => {
    assert.equal(snapshots().length, 0);
    assert.equal(ui.viewport.classList.contains('motion-fade-through-active'), false);
    assert.equal(incoming.classList.contains('motion-fade-through-incoming'), false);
    for (const events of [ui.viewport, ui.window, ui.document, ui.preference, ui.window.visualViewport]) {
      assert.equal(events.listenerCount(), 0);
    }
    assert.ok(ui.observers.every(observer => observer.disconnected));
  };
  return { ...ui, fade, incoming, snapshots, start, clean };
}

test('Fade Through: cattura separata, tre tracce 90/210 ms conformi a F-FT e pulizia finale', async t => {
  const ui = fadeSetup(t);
  const ticket = ui.fade.prepare(ui.content);
  assert.equal(ui.animations.length, 0);
  assert.equal(ui.snapshots().length, 0);
  ui.content.textContent = 'reset del controller';
  ui.fade.play(ticket, ui.incoming);
  assert.equal(ui.snapshots()[0].textContent, 'day A');
  const [exit, enter, scale] = ui.animations;
  assert.equal(ui.animations.length, 3);
  assert.ok(ui.animations.every(animation => animation.startTime === 1234));
  assert.deepEqual(exit.keyframes, [{ opacity: 1 }, { opacity: 0 }]);
  assert.deepEqual(exit.options, { duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'both' });
  assert.deepEqual(enter.keyframes, [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(scale.keyframes, [{ transform: 'scale(0.92)' }, { transform: 'scale(1)' }]);
  for (const animation of [enter, scale]) {
    assert.equal(animation.target, ui.incoming);
    assert.deepEqual(animation.options, { delay: 90, duration: 210, easing: 'cubic-bezier(0, 0, 0.2, 1)', fill: 'both' });
  }
  exit.finish();
  await flush();
  assert.equal(ui.snapshots().length, 1);
  enter.finish(); scale.finish();
  await flush();
  ui.clean();
  assert.ok(ui.incoming.classList.contains('panel'));
});

test('Fade Through: copia inerte senza identità, live region, associazioni o controlli raggiungibili', t => {
  const ui = fadeSetup(t);
  ui.input.setAttribute('onclick', 'unexpected()');
  ui.input.setAttribute('aria-controls', 'other');
  ui.start();
  const copy = ui.snapshots()[0];
  assert.equal(copy.inert, true);
  assert.equal(copy.getAttribute('aria-hidden'), 'true');
  assert.equal(copy.getAttribute('data-motion-source-id'), 'calendarPanel');
  assert.equal(copy.classList.contains('panel'), true);
  assert.equal(copy.classList.contains('active'), false);
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const attr of ['id', 'name', 'form', 'for', 'autofocus', 'aria-live', 'aria-controls', 'onclick']) {
      assert.equal(node.getAttribute(attr), null);
    }
  }
  assert.equal(copy.querySelectorAll('input')[0].getAttribute('tabindex'), '-1');
  assert.equal(ui.input.getAttribute('name'), 'manualInsertionMode');
  assert.equal(ui.input.getAttribute('onclick'), 'unexpected()');
});

test('Fade Through: focus programmato invariato e nessuna modifica allo scroll reale o annuncio', t => {
  const ui = fadeSetup(t);
  ui.content.scrollTop = 13;
  ui.input.scrollTop = 120;
  ui.input.scrollLeft = 4;
  ui.start();
  const copy = ui.snapshots()[0];
  assert.equal(copy.scrollTop, 13);
  assert.equal(copy.querySelectorAll('input')[0].scrollTop, 120);
  assert.equal(copy.querySelectorAll('input')[0].scrollLeft, 4);
  assert.equal(ui.input.scrollTop, 120);
  ui.document.activeElement = ui.incoming;
  ui.viewport.dispatchEvent(new Event('focusin'));
  assert.equal(ui.snapshots().length, 1);
  assert.equal(ui.document.activeElement, ui.incoming);
  ui.fade.cancel();
  assert.equal(ui.document.activeElement, ui.incoming);
  ui.clean();
});

test('Fade Through: bozza rifiutata, ticket scaduto o scartato non avviano effetti', t => {
  const ui = fadeSetup(t);
  const cancelled = ui.fade.prepare(ui.content);
  ui.fade.discard(cancelled);
  ui.fade.play(cancelled, ui.incoming);
  const stale = ui.fade.prepare(ui.content);
  const latest = ui.fade.prepare(ui.content);
  ui.fade.play(stale, ui.incoming);
  assert.equal(ui.animations.length, 0);
  ui.fade.discard(latest);
  ui.clean();
});

test('Fade Through: Tab dalla navigazione termina prima del focus senza impedire il tasto', t => {
  const ui = fadeSetup(t);
  ui.start();
  const event = new Event('keydown', { cancelable: true });
  Object.defineProperty(event, 'key', { value: 'Tab' });
  ui.window.dispatchEvent(event);
  assert.equal(event.defaultPrevented, false);
  ui.clean();
});

test('Fade Through: 50 navigazioni rapide mantengono una sola copia e ignorano callback precedenti', async t => {
  const ui = fadeSetup(t);
  let outgoing = ui.content, incoming = ui.incoming;
  for (let index = 0; index < 50; index++) {
    const ticket = ui.fade.prepare(outgoing);
    ui.fade.cancel(); // showPanel cancels before committing the next destination.
    ui.fade.play(ticket, incoming);
    assert.equal(ui.snapshots().length, 1);
    assert.equal(ui.snapshots()[0].querySelectorAll('.motion-fade-through-snapshot').length, 0);
    [outgoing, incoming] = [incoming, outgoing];
  }
  await flush();
  assert.equal(ui.snapshots().length, 1);
  assert.ok(ui.animations.slice(0, -3).every(animation => animation.cancelled));
  for (const animation of ui.animations.slice(-3)) animation.finish();
  await flush();
  ui.clean();
});

test('Fade Through: retarget conserva opacità uscente, poi scala/opacità entrante campionate', t => {
  const ui = fadeSetup(t);
  ui.start();
  ui.snapshots()[0].computed.opacity = '0.4';
  let ticket = ui.fade.prepare(ui.incoming);
  ui.fade.play(ticket, ui.content);
  assert.equal(ui.animations.at(-3).keyframes[0].opacity, 0.4);
  ui.snapshots()[0].computed.opacity = '0';
  ui.content.computed.opacity = '0.6';
  ui.content.computed.transform = 'matrix(0.96, 0, 0, 0.96, 0, 0)';
  ticket = ui.fade.prepare(ui.content);
  ui.fade.play(ticket, ui.incoming);
  assert.equal(ui.animations.at(-3).keyframes[0].opacity, 0.6);
  assert.equal(ui.snapshots()[0].style.transform, ui.content.computed.transform);
});

for (const [label, target, type] of [
  ['pointer', 'viewport', 'pointerdown'], ['keyboard', 'viewport', 'keydown'],
  ['wheel', 'viewport', 'wheel'], ['touch', 'viewport', 'touchstart'],
  ['resize', 'window', 'resize'], ['scroll anche annidato', 'window', 'scroll'],
  ['pagehide', 'window', 'pagehide'], ['visibility', 'document', 'visibilitychange'],
  ['visual resize', 'visualViewport', 'resize'], ['visual scroll', 'visualViewport', 'scroll']
]) {
  test(`Fade Through: ${label} termina senza bloccare input o spostare focus`, async t => {
    const ui = fadeSetup(t);
    ui.start();
    const focus = ui.document.activeElement;
    const event = new Event(type, { cancelable: true });
    (target === 'visualViewport' ? ui.window.visualViewport : ui[target]).dispatchEvent(event);
    await flush();
    ui.clean();
    assert.equal(event.defaultPrevented, false);
    assert.equal(ui.document.activeElement, focus);
  });
}

for (const fallback of ['WAAPI', 'inert', 'tokens', 'timeline', 'geometry', 'reduced', 'disconnected']) {
  test(`Fade Through: fallback ${fallback} conserva la destinazione senza residui`, async t => {
    const ui = fadeSetup(t);
    if (fallback === 'WAAPI') ui.content.animate = undefined;
    if (fallback === 'inert') delete ui.viewport.inert;
    if (fallback === 'tokens') ui.tokens.delete('--motion-duration-fade-through');
    if (fallback === 'reduced') ui.preference.matches = false;
    const ticket = ui.fade.prepare(ui.content);
    if (fallback === 'timeline') ui.document.timeline = undefined;
    if (fallback === 'geometry') ui.viewport.rect = { top: 60, left: 0, width: 600 };
    if (fallback === 'disconnected') ui.incoming.isConnected = false;
    ui.incoming.textContent = 'accepted';
    ui.fade.play(ticket, ui.incoming);
    await flush();
    ui.clean();
    assert.equal(ui.animations.length, 0);
    assert.equal(ui.incoming.textContent, 'accepted');
  });
}

test('Fade Through: reduced motion dinamico e pannello nascosto interrompono definitivamente', async t => {
  const ui = fadeSetup(t);
  ui.start();
  ui.preference.matches = false;
  ui.preference.dispatchEvent(new Event('change'));
  await flush();
  ui.clean();
  ui.preference.matches = true;
  ui.preference.dispatchEvent(new Event('change'));
  assert.equal(ui.animations.length, 3);
  ui.start();
  ui.incoming.hidden = true;
  ui.observers.at(-1).fire();
  await flush();
  ui.clean();
});

for (const failure of [1, 2, 3]) {
  test(`Fade Through: errore WAAPI alla traccia ${failure}, cancel idempotente e nessun rifiuto non gestito`, async t => {
    const ui = fadeSetup(t);
    ui.content.environment.throwOnAnimation = failure;
    ui.start();
    ui.fade.cancel(); ui.fade.cancel();
    await flush();
    ui.clean();
    assert.ok(ui.animations.every(animation => animation.cancelled));
    assert.equal(ui.animations.length, failure - 1);
  });
}

test('Fade Through e Shared Axis: cancellazioni indipendenti fra navigazione ed editor', async t => {
  const ui = fadeSetup(t);
  ui.controller.run(() => {});
  const sharedAnimations = ui.animations.slice();
  ui.start();
  ui.fade.cancel();
  await flush();
  assert.ok(sharedAnimations.every(animation => !animation.cancelled));
  assert.equal(ui.viewport.querySelectorAll('.motion-shared-axis-snapshot').length, 1);
  ui.controller.cancel();
  ui.clean();
});

function indicatorSetup(t, configure = () => {}) {
  const ui = setup(t), env = ui.content.environment;
  const group = new Element(env);
  group.style.width = '302px'; group.style.height = '50px';
  group.rect = { left: 10, top: 100, width: 302, height: 50 };
  group.clientLeft = group.clientTop = 1;
  ui.document.body.appendChild(group);
  const radios = [0, 1, 2].map(index => {
    const label = new Element(env, 'label'), radio = new Element(env, 'input'), text = new Element(env, 'span');
    radio.checked = index === 0;
    radio.setAttribute('name', 'native-options');
    radio.setAttribute('type', 'radio');
    text.rect = { left: 11 + 100 * index, top: 101, width: 100, height: 48 };
    label.appendChild(radio); label.appendChild(text); group.appendChild(label);
    return radio;
  });
  const forced = new Events(); forced.matches = false;
  ui.window.matchMedia = query => query === '(prefers-reduced-motion: no-preference)' ? ui.preference : forced;
  ui.document.createElement = tag => new Element(env, tag);
  ui.document.fonts = new Events();
  const resizeObservers = [];
  const oldResizeObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
    constructor(callback) { this.callback = callback; resizeObservers.push(this); }
    observe() {} disconnect() { this.disconnected = true; }
  } });
  configure({ ...ui, group, radios, forced });
  const controller = createSelectionIndicator(group, radios);
  const indicator = () => group.children.find(child => child.classList.contains('selection-indicator'));
  const select = index => { radios.forEach((radio, i) => { radio.checked = i === index; }); controller.sync(); };
  t.after(() => {
    controller.destroy();
    if (oldResizeObserver) Object.defineProperty(globalThis, 'ResizeObserver', oldResizeObserver);
    else delete globalThis.ResizeObserver;
  });
  const clean = () => {
    controller.destroy(); controller.destroy();
    assert.equal(indicator(), undefined);
    assert.equal(group.classList.contains('selection-indicator-ready'), false);
    for (const events of [ui.preference, forced, ui.window, ui.window.visualViewport, ui.document.fonts]) assert.equal(events.listenerCount(), 0);
    assert.ok(resizeObservers.every(observer => observer.disconnected));
  };
  return { ...ui, group, radios, forced, controller, indicator, select, resizeObservers, clean };
}

test('capsula: inizializzazione statica, geometria e traccia ufficiale W Tabs, radio/focus invariati', async t => {
  const ui = indicatorSetup(t);
  const focus = ui.document.activeElement;
  assert.equal(ui.animations.length, 0);
  assert.equal(ui.indicator().style.left, '0px');
  ui.select(1);
  const animation = ui.animations[0];
  assert.deepEqual(animation.keyframes, [
    { transform: 'translateX(-100.0000px) scaleX(1.0000)' }, { transform: 'none' }
  ]);
  assert.deepEqual(animation.options, { duration: 250, easing: 'cubic-bezier(0.3, 0, 0, 1)' });
  assert.deepEqual(ui.radios.map(radio => radio.checked), [false, true, false]);
  assert.ok(ui.radios.every(radio => radio.getAttribute('name') === 'native-options'));
  assert.equal(ui.indicator().getAttribute('aria-hidden'), 'true');
  assert.equal(ui.indicator().inert, true);
  assert.equal(ui.document.activeElement, focus);
  animation.finish(); await flush();
  assert.equal(ui.indicator().style.left, '100px');
  assert.equal(animation.cancelled, true);
  ui.clean();
});

test('capsula: retarget dalla posizione dipinta, larghezze diverse, callback obsolete e 50 cambi', async t => {
  const ui = indicatorSetup(t);
  ui.select(1);
  ui.indicator().rect = { left: 61, top: 101, width: 80, height: 48 };
  ui.radios[2].nextElementSibling.rect.width = 120;
  ui.select(2);
  assert.equal(ui.animations[0].cancelled, true);
  assert.deepEqual(ui.animations[1].keyframes[0], { transform: 'translateX(-150.0000px) scaleX(0.6667)' });
  delete ui.indicator().rect;
  for (let i = 0; i < 50; i++) ui.select(i % 3);
  await flush();
  assert.equal(ui.group.children.filter(child => child.classList.contains('selection-indicator')).length, 1);
  assert.equal(ui.indicator().hidden, false);
  assert.ok(ui.animations.slice(0, -1).every(animation => animation.cancelled));
  const count = ui.animations.length;
  ui.controller.sync();
  assert.equal(ui.animations.length, count, 'stessa opzione senza riavvio');
  ui.clean();
});

test('capsula: dimensioni locali corrette sotto la scala del Fade Through principale', t => {
  const ui = indicatorSetup(t, ({ group, radios }) => {
    group.rect = { left: 10, top: 100, width: 151, height: 25 };
    radios.forEach((radio, index) => {
      radio.nextElementSibling.rect = { left: 10.5 + 50 * index, top: 100.5, width: 50, height: 24 };
    });
  });
  ui.select(1);
  assert.equal(ui.indicator().style.width, '100px');
  assert.equal(ui.indicator().style.height, '48px');
  assert.equal(ui.indicator().style.left, '100px');
  assert.equal(ui.animations[0].keyframes[0].transform, 'translateX(-100.0000px) scaleX(1.0000)');
});

for (const trigger of ['resize', 'visualViewport', 'fonts', 'observer', 'reduced', 'forced']) {
  test(`capsula: ${trigger} interrompe e riallinea senza spostare il focus`, async t => {
    const ui = indicatorSetup(t);
    ui.select(1);
    const focus = ui.document.activeElement;
    if (trigger === 'resize') ui.window.dispatchEvent(new Event('resize'));
    if (trigger === 'visualViewport') ui.window.visualViewport.dispatchEvent(new Event('resize'));
    if (trigger === 'fonts') ui.document.fonts.dispatchEvent(new Event('loadingdone'));
    if (trigger === 'observer') ui.resizeObservers[0].callback();
    if (trigger === 'reduced') { ui.preference.matches = false; ui.preference.dispatchEvent(new Event('change')); }
    if (trigger === 'forced') { ui.forced.matches = true; ui.forced.dispatchEvent(new Event('change')); }
    await flush();
    assert.equal(ui.animations[0].cancelled, true);
    assert.equal(ui.indicator().hidden, trigger === 'forced');
    assert.equal(ui.document.activeElement, focus);
    ui.select(2);
    if (trigger === 'reduced' || trigger === 'forced') assert.equal(ui.animations.length, 1);
    ui.clean();
  });
}

for (const fallback of ['WAAPI', 'tokens', 'reduced', 'hidden', 'geometry', 'animate throws']) {
  test(`capsula: fallback ${fallback}, selezione nativa immediata e nessuna risorsa residua`, t => {
    const ui = indicatorSetup(t, ({ group, tokens, preference }) => {
      if (fallback === 'WAAPI') group.animate = undefined;
      if (fallback === 'tokens') tokens.delete('--motion-duration-selection-indicator');
      if (fallback === 'reduced') preference.matches = false;
      if (fallback === 'hidden') group.hidden = true;
      if (fallback === 'geometry') group.rect.width = 0;
    });
    if (fallback === 'animate throws') ui.content.environment.throwOnAnimation = 1;
    ui.select(1);
    assert.equal(ui.radios[1].checked, true);
    assert.equal(ui.animations.length, 0);
    if (fallback !== 'reduced') assert.equal(ui.group.classList.contains('selection-indicator-ready'), false);
    ui.clean();
  });
}

test('capsula: pannello nascosto e riaperto non riproduce animazioni precedenti', t => {
  const ui = indicatorSetup(t);
  ui.select(1);
  ui.group.hidden = true; ui.controller.sync({ animate: false });
  assert.equal(ui.indicator().hidden, true);
  ui.group.hidden = false; ui.controller.sync({ animate: false });
  assert.equal(ui.indicator().hidden, false);
  assert.equal(ui.animations.length, 1);
  ui.clean();
});

test('Fade Through locale: stesso profilo F-FT, frame finale, fill locale e nessun focus/scroll reale impostato', t => {
  const ui = setup(t);
  const fade = createFadeThroughTransition(ui.viewport, { content: true });
  t.after(() => fade.cancel());
  ui.content.classList.add('calendar');
  const ticket = fade.prepare(ui.content);
  ui.viewport.rect = { left: 0, top: 16, width: 600, height: 700 };
  ui.content.textContent = 'week';
  fade.play(ticket, ui.content);
  assert.equal(ui.animations.length, 3);
  assert.equal(ui.animations[0].options.duration, 90);
  assert.equal(ui.animations[1].options.delay, 90);
  const copy = ui.viewport.querySelectorAll('.motion-calendar-snapshot')[0];
  assert.ok(copy.classList.contains('calendar'));
  assert.equal(copy.textContent, 'day A');
  assert.equal(copy.inert, true);
  assert.equal(ui.content.textContent, 'week');
  assert.equal(ui.content.scrollTop, 0);
  assert.equal(ui.document.activeElement, ui.document.body.children[1]);
});

for (const fallback of ['scroll clamp', 'width', 'focused day']) {
  test(`Fade Through locale: ${fallback} conserva lo stato statico`, t => {
    const ui = setup(t);
    const fade = createFadeThroughTransition(ui.viewport, { content: true });
    t.after(() => fade.cancel());
    if (fallback === 'focused day') ui.document.activeElement = ui.input;
    const ticket = fade.prepare(ui.content);
    if (fallback === 'scroll clamp') ui.document.body.scrollTop = 100;
    if (fallback === 'width') ui.viewport.rect = { left: 0, top: 0, width: 500 };
    ui.content.textContent = 'accepted view';
    fade.play(ticket, ui.content);
    assert.equal(ui.animations.length, 0);
    assert.equal(ui.content.textContent, 'accepted view');
    assert.equal(ui.viewport.querySelectorAll('.motion-fade-through-snapshot').length, 0);
  });
}
