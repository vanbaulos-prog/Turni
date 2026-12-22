import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createMaterialDialogMotion, createMaterialMenuMotion, createMaterialFadeMotion } from '../src/services/surface-motion.js';

test('Material Fade: ingresso Flutter 150 ms, fade 45 ms e origine comune', async t => {
  const ui = setup(t);
  const preview = new ui.Element(); preview.className = 'restore-state';
  ui.document.body.appendChild(preview);
  const motion = createMaterialFadeMotion(preview);
  motion.open();
  const [fade, scale] = ui.animations;
  assert.equal(fade.options.duration, 45);
  assert.equal(fade.options.easing, 'linear');
  assert.equal(scale.options.duration, 150);
  assert.equal(scale.options.easing, 'cubic-bezier(0, 0, 0.2, 1)');
  assert.deepEqual(scale.frames, [{ transform: 'scale(0.8)' }, { transform: 'scale(1)' }]);
  assert.equal(fade.startTime, 123); assert.equal(scale.startTime, 123);
  await ui.finish();
  assert.equal(preview.classList.contains('motion-material-fade'), false);
});

test('Material Fade: uscita 75 ms su copia inerte dopo il reset immediato', async t => {
  const ui = setup(t);
  const preview = new ui.Element(); preview.className = 'restore-state';
  preview.appendChild(new ui.Element('button'));
  ui.document.body.appendChild(preview);
  const motion = createMaterialFadeMotion(preview);
  motion.open(); await ui.finish();
  motion.close(); preview.hidden = true;
  assert.equal(ui.layers().length, 1);
  assert.equal(ui.layers()[0].inert, true);
  assert.equal(ui.layers()[0].getAttribute('aria-hidden'), 'true');
  assert.equal(ui.layers()[0].children.length, 1);
  const exit = ui.animations.at(-1);
  assert.equal(exit.options.duration, 75);
  assert.deepEqual(exit.frames, [{ opacity: 1 }, { opacity: 0 }]);
  assert.equal(exit.options.pseudoElement, undefined);
  await ui.finish();
  assert.equal(ui.layers().length, 0);
});

for (const type of ['resize', 'scroll', 'pagehide', 'pointerdown', 'keydown']) {
  test(`Material Fade: interruzione ${type} elimina la copia uscente`, async t => {
    const ui = setup(t);
    const preview = new ui.Element(); ui.document.body.appendChild(preview);
    const motion = createMaterialFadeMotion(preview);
    motion.open(); await ui.finish(); motion.close();
    ui.host.dispatchEvent(new Event(type));
    assert.equal(ui.layers().length, 0);
  });
}

test('Material Fade: annullamento durante ingresso e riapertura restano immediati', async t => {
  const ui = setup(t);
  const preview = new ui.Element(); ui.document.body.appendChild(preview);
  const motion = createMaterialFadeMotion(preview);
  motion.open(); motion.close();
  assert.equal(ui.layers().length, 0);
  assert.ok(ui.animations.every(animation => animation.cancelled));
  motion.open(); await ui.finish(); motion.close(); motion.open();
  assert.equal(ui.layers().length, 0);
  motion.cancel();
  assert.equal(preview.classList.contains('motion-material-fade'), false);
});

test('Material Fade: reduced motion e API mancanti mantengono la superficie statica', t => {
  const ui = setup(t);
  const preview = new ui.Element(); ui.document.body.appendChild(preview);
  const motion = createMaterialFadeMotion(preview);
  ui.host.matchMedia('(prefers-reduced-motion: no-preference)').matches = false;
  motion.open(); motion.close();
  assert.equal(ui.animations.length, 0);
  ui.host.matchMedia('(prefers-reduced-motion: no-preference)').matches = true;
  preview.animate = undefined;
  motion.open(); motion.close();
  assert.equal(ui.layers().length, 0);
});

test('Material Fade: geometria osservata e preferenza dinamica completano subito il contenuto', t => {
  const ui = setup(t);
  let resize, disconnected = false;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { disconnected = true; }
  } });
  t.after(() => previous ? Object.defineProperty(globalThis, 'ResizeObserver', previous) : delete globalThis.ResizeObserver);
  const preview = new ui.Element(); ui.document.body.appendChild(preview);
  preview.offsetWidth = 340; preview.offsetHeight = 240;
  const motion = createMaterialFadeMotion(preview);
  motion.open(); preview.offsetHeight = 300; resize();
  assert.equal(disconnected, true);
  assert.equal(preview.classList.contains('motion-material-fade'), false);
  motion.open();
  const preference = ui.host.matchMedia('(prefers-reduced-motion: no-preference)');
  preference.matches = false; preference.dispatchEvent(new Event('change'));
  assert.ok(ui.animations.every(animation => animation.cancelled));
  assert.equal(preview.hidden, false);
});

// Controlled DOM/WAAPI. These cases validate recipes, ownership and cleanup.
function setup(t) {
  const animations = [];
  const preferences = new Map();
  const host = new EventTarget();
  host.visualViewport = new EventTarget();
  host.matchMedia = query => {
    if (!preferences.has(query)) preferences.set(query, Object.assign(new EventTarget(), { matches: query === '(prefers-reduced-motion: no-preference)' }));
    return preferences.get(query);
  };
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super(); this.tagName = tag.toUpperCase(); this.children = []; this.attrs = new Map();
      this.style = { cssText: '' }; this.inert = false; this.isConnected = true;
      this.hidden = false; this.open = false; this.rect = { left: 20, top: 40, width: 340, height: 240 };
      this.classList = {
        add: (...names) => { this.className = [...new Set([...(this.className || '').split(' '), ...names])].join(' '); },
        remove: (...names) => { this.className = (this.className || '').split(' ').filter(name => !names.includes(name)).join(' '); },
        contains: name => (this.className || '').split(' ').includes(name)
      };
    }
    get childNodes() { return this.children; }
    get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
    setAttribute(name, value) { this.attrs.set(name, value); }
    getAttribute(name) { return this.attrs.get(name) ?? null; }
    removeAttribute(name) { this.attrs.delete(name); }
    append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
    appendChild(node) { node.remove(); node.parent = this; node.isConnected = true; this.children.push(node); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; this.isConnected = false; }
    matches(selector) {
      return selector.split(',').some(value => {
        const part = value.trim();
        return part.startsWith('.') ? this.classList.contains(part.slice(1))
          : part.startsWith('[') ? this.getAttribute(part.slice(1, -1)) !== null : this.tagName.toLowerCase() === part;
      });
    }
    querySelectorAll(selector) {
      const all = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]);
      return selector === '*' ? all : all.filter(node => node.matches(selector));
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0]; }
    getBoundingClientRect() { return this.rect; }
    getClientRects() { for (let node = this; node; node = node.parent) if (node.hidden) return []; return this.isConnected ? [this.rect] : []; }
    cloneNode() {
      const node = new Element(this.tagName);
      node.className = this.className;
      node.style = { ...this.style }; node.value = this.value; node.checked = this.checked; node.hidden = this.hidden;
      for (const [name, value] of this.attrs) node.setAttribute(name, value);
      for (const child of this.children) node.appendChild(child.cloneNode(true));
      return node;
    }
    animate(frames, options) {
      let resolve, reject, settled = false;
      const finished = new Promise((done, fail) => { resolve = done; reject = fail; });
      const animation = { target: this, frames, options, effect: { pseudoElement: options.pseudoElement }, finished,
        finish() { if (!settled) { settled = true; resolve(); } },
        cancel() { this.cancelled = true; if (!settled) { settled = true; reject(new Error('Cancelled')); } } };
      animations.push(animation);
      return animation;
    }
  }
  const document = Object.assign(new EventTarget(), { hidden: false, timeline: { currentTime: 123 }, body: new Element('body'), createElement: tag => new Element(tag) });
  const computed = () => ({ padding: '8px', gap: '4px', getPropertyValue: () => '1' });
  for (const [name, value] of Object.entries({ window: host, document, getComputedStyle: computed })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  t.after(() => host.dispatchEvent(new Event('pagehide')));
  const surface = new Element('dialog'); surface.className = 'app-dialog'; surface.open = true;
  const headline = new Element('h2'), content = new Element('p'), actions = new Element(); actions.className = 'dialog-actions';
  const button = new Element('button'); button.setAttribute('id', 'live-action'); actions.appendChild(button);
  surface.append(headline, content, actions); document.body.appendChild(surface);
  const dialog = createMaterialDialogMotion(surface);
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  const finish = async () => { [...animations].forEach(animation => animation.finish()); await flush(); };
  return { Element, surface, headline, content, actions, button, dialog, host, document, preferences, animations, flush, finish,
    layers: () => document.body.children.filter(node => node.classList.contains('motion-surface-exit')) };
}

test('Dialog W: tracce e timeline di apertura complete, con scrim normalizzato e fondo 35–100%', async t => {
  const ui = setup(t);
  ui.dialog.open();
  const [translation, scrim, growth, background, headline, content, actions] = ui.animations;
  assert.deepEqual(translation.frames, [{ transform: 'translateY(-50px)' }, { transform: 'translateY(0)' }]);
  assert.equal(translation.options.duration, 500);
  assert.equal(translation.options.easing, 'cubic-bezier(0.3, 0, 0, 1)');
  assert.equal(scrim.options.pseudoElement, '::backdrop');
  assert.deepEqual(scrim.frames, [{ opacity: 0 }, { opacity: 1 }]);
  assert.deepEqual(growth.frames, [{ height: '35%' }, { height: '100%' }]);
  assert.equal(growth.options.pseudoElement, '::before');
  assert.equal(background.options.duration, 50);
  assert.equal(headline.options.duration, 250);
  assert.equal(headline.frames[1].offset, 0.2);
  assert.equal(content.options.duration, 250);
  assert.equal(actions.options.duration, 300);
  assert.equal(actions.frames[1].offset, 0.5);
  assert.ok(ui.animations.every(animation => animation.startTime === 123));
  await ui.finish();
  assert.equal(ui.surface.classList.contains('motion-material-dialog'), false);
});

test('Dialog W: uscita inerte e non modale, chiusura nativa e focus immediati', async t => {
  const ui = setup(t);
  ui.document.activeElement = ui.button;
  ui.dialog.open(); await ui.finish();
  const count = ui.animations.length;
  ui.dialog.close();
  ui.surface.open = false;
  ui.surface.dispatchEvent(new Event('close'));
  const [layer] = ui.layers();
  assert.equal(layer.inert, true);
  assert.equal(layer.getAttribute('aria-hidden'), 'true');
  assert.equal(layer.querySelectorAll('[id]').length, 0);
  assert.equal(layer.children[1].tagName, 'DIV');
  assert.equal(ui.surface.open, false);
  assert.equal(ui.document.activeElement, ui.button);
  const [translation, scrim, shrink, background] = ui.animations.slice(count);
  assert.equal(translation.options.duration, 150);
  assert.equal(translation.options.easing, 'cubic-bezier(0.3, 0, 0.8, 0.15)');
  assert.deepEqual(shrink.frames, [{ height: '100%' }, { height: '35%' }]);
  assert.equal(background.options.delay, 100);
  assert.equal(background.options.duration, 50);
  assert.equal(scrim.options.pseudoElement, undefined);
  await ui.finish();
  assert.equal(ui.layers().length, 0);
});

test('Dialog W: chiusura durante ingresso usa fallback immediato senza lampi o copie', t => {
  const ui = setup(t);
  ui.dialog.open();
  ui.dialog.close();
  assert.equal(ui.layers().length, 0);
  assert.ok(ui.animations.every(animation => animation.cancelled));
});

test('Dialog W: riapertura e close accodato del dialogo precedente preservano la nuova richiesta', async t => {
  const ui = setup(t);
  ui.dialog.open(); await ui.finish();
  ui.dialog.close();
  assert.equal(ui.layers().length, 1);
  ui.dialog.open();
  ui.surface.dispatchEvent(new Event('close'));
  assert.equal(ui.layers().length, 0);
  assert.equal(ui.surface.classList.contains('motion-material-dialog'), true);
  await ui.finish();
});

for (const query of ['(prefers-reduced-motion: no-preference)', '(forced-colors: active)', '(prefers-reduced-transparency: reduce)']) {
  test(`fallback accessibile ${query}: UI statica e nessuna copia`, t => {
    const ui = setup(t);
    ui.host.matchMedia(query).matches = query !== '(prefers-reduced-motion: no-preference)';
    ui.dialog.open(); ui.dialog.close();
    assert.equal(ui.animations.length, 0);
    assert.equal(ui.layers().length, 0);
    assert.equal(ui.surface.open, true);
  });
}

for (const type of ['resize', 'scroll', 'pagehide', 'preference', 'hidden']) {
  test(`Dialog W: interruzione ${type} elimina fill e strati`, async t => {
    const ui = setup(t);
    ui.dialog.open(); await ui.finish(); ui.dialog.close();
    if (type === 'preference') ui.host.matchMedia('(prefers-reduced-motion: no-preference)').dispatchEvent(new Event('change'));
    else if (type === 'hidden') ui.document.dispatchEvent(new Event('visibilitychange'));
    else ui.host.dispatchEvent(new Event(type));
    assert.equal(ui.layers().length, 0);
  });
}

test('Dialog W: API pseudo-elemento mancante ripristina la superficie statica', t => {
  const ui = setup(t);
  const animate = ui.surface.animate.bind(ui.surface);
  ui.surface.animate = (frames, options) => { const effect = animate(frames, options); effect.effect.pseudoElement = null; return effect; };
  ui.dialog.open();
  assert.equal(ui.surface.classList.contains('motion-material-dialog'), false);
  assert.ok(ui.animations.every(animation => animation.cancelled));
});

test('Dialog W: CSS motion mancante lascia disponibile il dialogo statico', t => {
  const ui = setup(t);
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true,
    value: () => ({ getPropertyValue: () => '' }) });
  ui.dialog.open(); ui.dialog.close();
  assert.equal(ui.animations.length, 0);
  assert.equal(ui.surface.open, true);
  assert.equal(ui.layers().length, 0);
});

test('Dialog W: chiusura nativa esterna durante apertura elimina tutti gli effetti', t => {
  const ui = setup(t);
  ui.dialog.open();
  ui.surface.open = false;
  ui.surface.dispatchEvent(new Event('close'));
  assert.ok(ui.animations.every(animation => animation.cancelled));
  assert.equal(ui.surface.classList.contains('motion-material-dialog'), false);
  assert.equal(ui.layers().length, 0);
});

test('Dialog W: nuova superficie interrompe la copia uscente precedente', async t => {
  const ui = setup(t);
  ui.dialog.open(); await ui.finish(); ui.dialog.close();
  assert.equal(ui.layers().length, 1);
  const menu = new ui.Element(); ui.document.body.appendChild(menu);
  const motion = createMaterialMenuMotion(menu);
  motion.open();
  assert.equal(ui.layers().length, 0);
  motion.destroy();
});

test('Dialog W: altra modale nativa aperta esclude la copia e il doppio backdrop', async t => {
  const ui = setup(t);
  ui.dialog.open(); await ui.finish();
  ui.document.querySelectorAll = () => [ui.surface, new ui.Element('dialog')];
  ui.dialog.close();
  assert.equal(ui.layers().length, 0);
  assert.equal(ui.surface.classList.contains('motion-material-dialog'), false);
});

test('Menu W: altezze, ordine e ritardi delle voci in apertura e chiusura', async t => {
  const ui = setup(t);
  const menu = new ui.Element(); menu.className = 'calendar-actions-menu';
  const first = new ui.Element('button'), second = new ui.Element('button');
  menu.append(first, second); ui.document.body.appendChild(menu);
  const motion = createMaterialMenuMotion(menu);
  motion.open();
  const [growth, opacity, item1, item2] = ui.animations;
  assert.deepEqual(growth.frames, [{ height: '0px' }, { height: '240px' }]);
  assert.equal(growth.options.duration, 500);
  assert.equal(opacity.options.duration, 50);
  assert.equal(item1.target, first); assert.equal(item2.target, second);
  assert.equal(item2.options.delay, 125);
  assert.equal(first.parent.className, 'motion-menu-body');
  await ui.finish();
  const count = ui.animations.length;
  motion.close(); menu.hidden = true;
  const [shrink, fade, last, earliest] = ui.animations.slice(count);
  assert.deepEqual(shrink.frames, [{ height: '240px' }, { height: '84px' }]);
  assert.equal(shrink.options.duration, 150);
  assert.equal(fade.options.delay, 100);
  assert.equal(last.options.delay, 50);
  assert.equal(earliest.options.delay, 75);
  assert.equal(ui.layers()[0].children.length, 1, 'Il menu desktop non crea backdrop');
  await ui.finish(); motion.destroy();
  assert.equal(first.parent, menu);
  assert.equal(ui.layers().length, 0);
});

test('Menu W: nessuna divisione con zero voci e chiusura interrotta libera subito i comandi', t => {
  const ui = setup(t);
  const menu = new ui.Element(); menu.className = 'calendar-toolbar-menu'; ui.document.body.appendChild(menu);
  const motion = createMaterialMenuMotion(menu);
  motion.open(); motion.close();
  assert.equal(ui.layers().length, 0);
  assert.ok(ui.animations.every(animation => Number.isFinite(animation.options.duration)));
  motion.destroy();
});

test('CSS: blur approvato condiviso con la copia modale e rimozione della vecchia entrata 160 ms', () => {
  const css = readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8');
  assert.match(css, /\.motion-modal-backdrop \{ background: var\(--scrim\)/);
  assert.match(css, /\.motion-modal-backdrop\s*\{\s*background: var\(--modal-blur-scrim\)/);
  assert.match(css, /\.motion-surface-exit[^}]*pointer-events: none/);
  assert.doesNotMatch(css, /--motion-duration-short: 160ms|@keyframes motion-surface-enter/);
  assert.match(css, /\.calendar-toolbar-sheet::backdrop \{ opacity: var\(--day-sheet-scrim-opacity/);
});
