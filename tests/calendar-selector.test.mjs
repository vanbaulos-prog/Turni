import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCalendar, createDefaultShiftTypes, createInitialState, deleteCalendar, listCalendars, loadCalendarState, saveCalendarState } from '../src/services/storage.js';
import { FakeIndexedDB, FakeLocalStorage } from './fake-indexeddb.mjs';
import { keyOf, parseKey } from '../src/services/date-utils.js';
import { exportBackup } from '../src/services/backup.js';

const dialogElements = new Map();
const lastActiveCalendarKey = 'turni:lastActiveCalendarId';

function calendarDayButtons(grid) {
  return grid.children.flatMap(row => row.children)
    .map(cell => cell.children[0]).filter(button => button?.dataset.calendarDate);
}

function detailEdit(element) {
  return element('dayDetail').querySelectorAll('[data-day-action]')
    .find(button => button.dataset.dayAction === 'edit');
}

function detailAdd(element) {
  return element('dayDetail').querySelectorAll('[data-day-action]')
    .find(button => button.dataset.dayAction === 'add');
}

// Read the rendered catalog and drive its real Settings actions.
function settingsCatalog(element) {
  const rows = () => element('calendarManagementList').children.filter(row => row.dataset.calendarId);
  const openAction = id => {
    const row = rows().find(row => row.dataset.calendarId === id);
    const descendants = node => node ? node.children.flatMap(child => [child, ...descendants(child)]) : [];
    return descendants(row).find(control => control.dataset.calendarId === id && !control.dataset.calendarAction);
  };
  const button = id => rows().find(row => row.dataset.calendarId === id)?.children[2]?.children[0];
  return {
    button,
    get entries() { return rows().map(row => ({ id: row.dataset.calendarId, name: row.children[0].textContent })); },
    get activeId() { return rows().find(row => row.children[1].className === 'calendar-management-current')?.dataset.calendarId; },
    get disabled() { return element('createCalendarFromSettings').disabled; },
    open(id, options) { return openAction(id)?.dispatch('click', options) ?? Promise.resolve(); }
  };
}

class Element {
  get firstElementChild() { return this.children[0] ?? null; }
  constructor() {
    this.attributes = new Map();
    this.dataset = {};
    this.children = [];
    this.listeners = new Map();
    this.captureListeners = new Map();
    this.style = {};
    this.value = '';
    this.open = false;
    this.isConnected = true;
    this.className = '';
    this.classList = {
      contains: name => this.className.split(' ').includes(name),
      add: name => { this.className = [...new Set([...this.className.split(' '), name])].join(' '); },
      remove: name => { this.className = this.className.split(' ').filter(part => part !== name).join(' '); }
    };
  }

  addEventListener(name, listener, capture = false) {
    const registry = capture === true ? this.captureListeners : this.listeners;
    const listeners = registry.get(name) || [];
    listeners.push(listener);
    registry.set(name, listeners);
  }

  removeEventListener(name, listener) {
    this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== listener));
  }

  async dispatch(name, { skipCapture = false, ...eventProperties } = {}) {
    let stopped = false;
    let prevented = false;
    const event = {
      currentTarget: this,
      target: this,
      preventDefault() { prevented = true; },
      stopImmediatePropagation() { stopped = true; },
      ...eventProperties
    };
    if (!skipCapture) {
      const ancestors = [];
      for (let parent = this.parent; parent; parent = parent.parent) ancestors.unshift(parent);
      for (const ancestor of ancestors) {
        for (const listener of ancestor.captureListeners.get(name) || []) {
          listener(event);
          if (stopped) return { stopped };
        }
      }
    }
    for (let target = this; target; target = target.parent) {
      for (const listener of target.listeners.get(name) || []) await listener(event);
      if (stopped) break;
    }
    return { stopped, prevented };
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  setCustomValidity(message) { this.customError = message; }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(item) {
    if (item.parent) item.parent.children = item.parent.children.filter(child => child !== item);
    item.parent = this;
    this.children.push(item);
  }
  append(...items) { items.forEach(item => this.appendChild(item)); }
  replaceChildren(...items) {
    this.children.forEach(child => { child.parent = null; });
    this.children = [];
    this.append(...items);
  }
  set innerHTML(value) {
    this.html = value;
    this.replaceChildren();
    if (this.id !== 'dayDetail') return;
    for (const [, attributes] of value.matchAll(/<button\b([^>]+)>/g)) {
      const button = new Element();
      button.tag = 'button';
      if (attributes.includes('data-close-day-detail')) button.dataset.closeDayDetail = '';
      for (const [, name, data] of attributes.matchAll(/\b(data-[\w-]+|aria-label)="([^"]*)"/g)) {
        if (name.startsWith('data-')) {
          const key = name.slice(5).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
          button.dataset[key] = data;
        } else button.setAttribute(name, data);
      }
      this.appendChild(button);
    }
  }
  get innerHTML() { return this.html; }
  get parentElement() { return this.parent; }
  contains(item) {
    for (let node = item; node; node = node.parent) if (node === this) return true;
    return false;
  }
  closest(selector) {
    const matches = (node, part) => {
      if (part.startsWith('#')) return node.id === part.slice(1);
      const attribute = /^(button)?\[data-([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
      if (attribute) {
        const key = attribute[2].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        return (!attribute[1] || node.type === 'button') && node.dataset[key] !== undefined
          && (attribute[3] === undefined || node.dataset[key] === attribute[3]);
      }
      assert.fail('Unexpected closest selector: ' + part);
    };
    for (let node = this; node; node = node.parent) if (selector.split(',').some(part => matches(node, part.trim()))) return node;
    return null;
  }
  querySelectorAll(selector) {
    if (selector === '[data-focus-id]') {
      return this.children.flatMap(child => [child, ...child.querySelectorAll(selector)])
        .filter(child => child.getAttribute('data-focus-id') !== null);
    }
    if (selector === '[data-calendar-menu]') return this.children.map(row => row.children[2].children[0]);
    if (selector === '[data-day-action]') return this.children.filter(item => item.dataset.dayAction);
    if (selector === '[data-calendar-date]') return calendarDayButtons(this);
    assert.fail('Unexpected element selector: ' + selector);
  }
  getClientRects() {
    for (let node = this; node; node = node.parent) {
      if (node.hidden || node.style.display === 'none' || (node.tag === 'dialog' && !node.open)) return [];
    }
    return [{}];
  }
  focus() {
    if (this.disabled || !this.isConnected || !this.getClientRects().length || this.style.visibility === 'hidden') return;
    document.activeElement = this;
    for (let target = this; target; target = target.parent) {
      for (const listener of target.listeners.get('focusin') || []) listener({ target: this });
    }
  }
  scrollIntoView(options) { this.lastScrollOptions = options; }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    return this.dispatch('close');
  }

  querySelector(selector) {
    if (selector === '[data-close-day-detail]') return this.children.find(child => child.dataset.closeDayDetail !== undefined);
    if (selector === '[tabindex="0"]') return calendarDayButtons(this).find(day => day.getAttribute('tabindex') === '0');
    assert.equal(selector, '.dialog-btn--secondary');
    return this.children.find(child => child.classList.contains('dialog-btn--secondary'));
  }
}

function installBrowser(t, indexedDB, reload = () => assert.fail('Cambio calendario con reload'), storage = new FakeLocalStorage(), systemTheme = new EventTarget(), mobile = new EventTarget()) {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const elements = new Map();
  for (const [, tag, attributes] of html.matchAll(/<([a-z][\w-]*)\b([^>]*\bid="[^"]+"[^>]*)>/g)) {
    const id = attributes.match(/\bid="([^"]+)"/)[1];
    const element = dialogElements.get(id) || new Element();
    element.id = id;
    element.tag = tag;
    element.className = attributes.match(/\bclass="([^"]+)"/)?.[1] || '';
    element.defaultValue = attributes.match(/\bvalue="([^"]+)"/)?.[1] || '';
    element.value = element.defaultValue;
    element.style.display = attributes.includes('display:none') ? 'none' : '';
    element.disabled = /\sdisabled\b/.test(attributes);
    elements.set(element.id, element);
    if (id.startsWith('appDialog')) dialogElements.set(id, element);
  }
  const element = id => {
    assert.ok(elements.has(id), 'Elemento presente nel markup: ' + id);
    return elements.get(id);
  };
  const findElement = (root, id) => {
    if (root.id === id) return root;
    for (const child of root.children) {
      const found = findElement(child, id);
      if (found) return found;
    }
  };
  element('appDialogActions').parent = element('appDialog');
  const panels = [...elements.values()].filter(item => item.classList.contains('panel'));
  const app = new Element();
  const documentEvents = new Element();
  app.parent = documentEvents;
  for (const [id, item] of elements) {
    if (!dialogElements.has(id)) item.parent = app;
  }
  const meta = new Element();
  const radio = new Element();
  const progress = new Element();
  const document = {
    addEventListener: documentEvents.addEventListener.bind(documentEvents),
    body: new Element(),
    documentElement: { dataset: {} },
    getElementById: id => elements.get(id) || findElement(element('appDialogActions'), id) || null,
    createElement: () => new Element(),
    querySelector(selector) {
      if (selector === '.app') return app;
      if (selector === 'meta[name="theme-color"]') return meta;
      if (selector === 'meta[name="turni-recovery-redirect"]') return { content: '' };
      if (selector === '.progress') return progress;
      if (selector === 'input[name="manualInsertionMode"][value="all-day"]') return radio;
      assert.fail('Unexpected selector: ' + selector);
    },
    querySelectorAll(selector) {
      const descendants = node => node.children.flatMap(child => [child, ...descendants(child)]);
      const catalogNodes = descendants(element('calendarManagementList'));
      const catalogSheets = catalogNodes.filter(node => node.classList.contains('calendar-toolbar-sheet'));
      if (selector === '[data-cloud-calendar-action]') return catalogNodes.filter(node => node.dataset.cloudCalendarAction !== undefined);
      if (selector === 'dialog[open]') return [...elements.values()].filter(item => item.tag === 'dialog' && item.open).concat(catalogSheets.filter(node => node.open));
      if (selector === '.app-dialog, .calendar-toolbar-sheet, .day-detail-sheet') {
        return ['appDialog', 'shareDialog', 'calendarActionsSheet', 'dayDetailSheet'].map(element).concat(catalogSheets);
      }
      if (selector === '.panel') return panels;
      if (selector === 'input[name="manualInsertionMode"]') return [radio];
      if (selector.startsWith('#dayDetail button, ')) {
        return ['createCalendarFromSettings', 'toggleNavigation', 'openCalendar', 'openConfig', 'openSettings', 'theme-system', 'theme-light', 'theme-dark', 'finishManual', 'saveEdit', 'saveType']
          .map(element).concat(element('dayDetail').children, catalogNodes.filter(node => node.type === 'button' || node.tag === 'button'));
      }
      if (selector === '.app button, .app input, .app select') {
        return [...elements.values()].filter(item => item.parent === app && ['button', 'input', 'select'].includes(item.tag));
      }
      assert.fail('Unexpected selector: ' + selector);
    }
  };
  document.activeElement = document.body;
  const globals = {
    document, indexedDB, navigator: {},
    getComputedStyle: item => ({ visibility: item.style.visibility || 'visible' }),
    localStorage: storage,
    window: {
      matchMedia: query => query === '(width < 600px)' ? mobile : systemTheme,
      location: { reload }
    }
  };
  for (const [name, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    });
  }
  return element;
}

async function waitFor(condition) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('La condizione attesa non si è verificata.');
}

function findButton(root, label) {
  if (root.textContent === label && root.listeners.has('click')) return root;
  for (const child of root.children) {
    const match = findButton(child, label);
    if (match) return match;
  }
}

// Opt-in DOM/WAAPI support for the navigation integration tests. This does not
// render pixels: the real app still owns guards, reset order, focus and state.
function enableNavigationMotion(t, element) {
  const animations = [];
  const captures = [];
  const tokens = new Map([...readFileSync(new URL('../styles/motion.css', import.meta.url), 'utf8')
    .matchAll(/(--motion-[\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]));
  const preference = Object.assign(new EventTarget(), { matches: true });
  const oldMedia = window.matchMedia;
  window.matchMedia = query => query === '(prefers-reduced-motion: no-preference)' ? preference : oldMedia(query);
  const computed = globalThis.getComputedStyle;
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: node => ({
    ...computed(node), opacity: '1', transform: 'none', getPropertyValue: name => tokens.get(name) || ''
  }) });
  const windowEvents = new EventTarget(), documentEvents = new EventTarget();
  window.addEventListener = windowEvents.addEventListener.bind(windowEvents);
  window.removeEventListener = windowEvents.removeEventListener.bind(windowEvents);
  document.addEventListener = documentEvents.addEventListener.bind(documentEvents);
  document.removeEventListener = documentEvents.removeEventListener.bind(documentEvents);
  document.timeline = { currentTime: 1234 };
  const descendants = root => root.children.flatMap(child => [child, ...descendants(child)]);
  const viewport = element('panelMotionViewport');
  viewport.inert = false;
  viewport.getBoundingClientRect = () => ({ top: 100, left: 0, width: 393, height: 400 });
  function support(node) {
    if (node.motionSupported) return node;
    node.motionSupported = true;
    node.classList.add = (...names) => { node.className = [...new Set([...node.className.split(' '), ...names])].join(' '); };
    node.classList.remove = (...names) => { node.className = node.className.split(' ').filter(name => !names.includes(name)).join(' '); };
    node.offsetHeight = 400;
    node.getBoundingClientRect ??= () => ({ top: 100, left: 0, width: 393, height: 400 });
    node.scrollTop = node.scrollLeft = 0;
    node.matches = selector => selector.split(',').some(value => {
      const part = value.trim();
      return part.startsWith('[') ? node.getAttribute(part.slice(1, -1)) !== null : part === node.tag;
    });
    const querySelectorAll = node.querySelectorAll.bind(node);
    node.querySelectorAll = selector => selector === '*' ? descendants(node)
      : selector === '[data-calendar-date]' ? descendants(node).filter(child => child.dataset.calendarDate)
      : selector.startsWith('.') ? descendants(node).filter(child => child.classList.contains(selector.slice(1)))
      : querySelectorAll(selector);
    node.remove = () => {
      if (node.parent) node.parent.children = node.parent.children.filter(child => child !== node);
      node.parent = null;
    };
    node.cloneNode = () => {
      if (node.id === 'configPanel') captures.push({ description: element('typeDescription').value, disabled: element('saveType').disabled });
      const copy = support(new Element());
      copy.tag = node.tag;
      copy.className = node.className;
      copy.value = node.value;
      copy.textContent = node.textContent;
      copy.dataset = { ...node.dataset };
      for (const [name, value] of node.attributes.entries()) copy.setAttribute(name, value);
      if (node.id) copy.setAttribute('id', node.id);
      copy.attributes[Symbol.iterator] = function* () {
        for (const [name, value] of this.entries()) yield { name, value };
      };
      for (const child of node.children) copy.appendChild(support(child).cloneNode(true));
      return copy;
    };
    node.animate = (frames, options) => {
      let reject;
      const finished = new Promise((resolve, fail) => { reject = fail; });
      const effect = { target: node, frames, options, finished, startTime: null,
        cancel() { this.cancelled = true; reject(new DOMException('Cancelled', 'AbortError')); } };
      animations.push(effect);
      return effect;
    };
    return node;
  }
  for (const id of ['calendarPanel', 'configPanel', 'settingsPanel']) support(element(id));
  t.after(() => {
    // Let the service release its listeners/effects before restoring globals.
    windowEvents.dispatchEvent(new Event('pagehide'));
    Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, value: computed });
  });
  return { animations, captures, viewport, preference, support, windowEvents, tokens };
}

function enableViewAndIndicatorMotion(t, element) {
  const motion = enableNavigationMotion(t, element);
  const createElement = document.createElement;
  document.createElement = tag => {
    const node = motion.support(createElement(tag)); node.tag = tag;
    node.getBoundingClientRect = () => node.classList.contains('selection-indicator')
      ? { left: parseFloat(node.style.left), top: parseFloat(node.style.top),
        width: parseFloat(node.style.width), height: parseFloat(node.style.height) }
      : { left: 0, top: 100, width: 393, height: 400 };
    return node;
  };
  const local = motion.support(element('calendarViewViewport'));
  local.inert = false;
  element('calendarPanel').appendChild(local);
  local.appendChild(motion.support(element('calendar')));
  for (const [groupId, panelId, ids] of [
    ['themeOptions', 'settingsPanel', ['theme-system', 'theme-light', 'theme-dark']],
    ['calendarViewOptions', 'calendarPanel', ['calendarViewMonth', 'calendarViewWeek', 'calendarViewList']]
  ]) {
    const group = motion.support(element(groupId));
    element(panelId).appendChild(group);
    group.offsetWidth = 300; group.offsetHeight = 48; group.clientLeft = group.clientTop = 0;
    group.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 48 });
    group.getClientRects = () => element(panelId).classList.contains('active') ? [{}] : [];
    ids.forEach((id, index) => {
      const label = motion.support(new Element()), span = motion.support(new Element());
      label.tag = 'label'; span.tag = 'span';
      const radio = element(id);
      radio.checked = index === 0;
      span.getBoundingClientRect = () => ({ left: 100 * index, top: 0, width: 100, height: 48 });
      Object.defineProperty(radio, 'nextElementSibling', { value: span });
      label.appendChild(radio); label.appendChild(span); group.appendChild(label);
    });
  }
  const select = async id => {
    const group = id.startsWith('theme-') ? ['theme-system', 'theme-light', 'theme-dark']
      : ['calendarViewMonth', 'calendarViewWeek', 'calendarViewList'];
    for (const option of group) element(option).checked = option === id;
    element(id).focus();
    await element(id).dispatch('change');
  };
  return { ...motion, local, select };
}

function enableRestoreMotion(t, element, movingCatalog = false) {
  const motion = enableNavigationMotion(t, element);
  const support = node => {
    motion.support(node);
    node.inert = false;
    Object.defineProperty(node, 'childNodes', { configurable: true, get() { return this.children; } });
    const query = node.querySelectorAll.bind(node);
    node.querySelectorAll = selector => selector === 'input, select, textarea' ? [] : query(selector);
    return node;
  };
  const create = document.createElement;
  document.createElement = tag => support(create(tag));
  support(motion.viewport);
  const viewport = support(element('restoreMotionViewport'));
  const body = support(element('restoreMotionBody'));
  element('settingsPanel').appendChild(viewport);
  viewport.appendChild(body);
  for (const id of ['restorePreview', 'restoreResult']) body.appendChild(support(element(id)));
  for (const id of ['restoreSummary', 'restoreCalendars', 'restoreCancel', 'restoreImport']) element('restorePreview').appendChild(support(element(id)));
  for (const id of ['restoreResultText', 'restoreResultNames', 'restoreGoCalendars']) element('restoreResult').appendChild(support(element(id)));
  viewport.getBoundingClientRect = () => ({ top: 100 + (movingCatalog ? element('calendarManagementList').children.length * 80 : 0),
    left: 0, width: 393, height: 400 });
  return { ...motion, restoreViewport: viewport,
    restoreCopies: () => viewport.querySelectorAll('.motion-shared-axis-snapshot'),
    exits: () => document.body.children.filter(node => node.classList.contains('motion-surface-exit')) };
}

for (const moving of [false, true]) {
  test(`Ripristino motion: commit, rinomine e risultato con geometria ${moving ? 'variata' : 'stabile'}`, async t => {
    const ui = await setupCalendarCreation(t, `restore-motion-${moving}`, { prepare: element => enableRestoreMotion(t, element, moving) });
    const motion = ui.prepared;
    await ui.element('openSettings').dispatch('click');
    motion.windowEvents.dispatchEvent(new Event('resize'));
    const backup = await exportBackup();
    ui.element('restoreFile').files = [{ size: backup.length, text: async () => backup }];
    const count = motion.animations.length;
    await ui.element('restoreFile').dispatch('change');
    assert.equal(ui.element('restorePreview').hidden, false);
    assert.equal(motion.animations.length, count + 2);
    assert.equal(document.activeElement, ui.element('restoreImport'));
    const pending = ui.element('restoreImport').dispatch('click');
    await ui.waitForDialog('Importare questi calendari?');
    const gate = ui.indexedDB.holdNextComplete();
    await ui.actions.children[1].dispatch('click'); await gate.held;
    assert.equal(ui.element('restoreResult').hidden, true);
    assert.equal(ui.element('restorePreview').hidden, false);
    gate.release(); await pending;
    assert.equal(ui.element('restoreResult').hidden, false);
    assert.equal(document.activeElement, ui.element('restoreGoCalendars'));
    assert.equal(motion.animations.length, count + 2 + (moving ? 0 : 4));
    assert.equal(motion.restoreCopies().length, moving ? 0 : 1);
    assert.equal(ui.element('restoreResultNames').children.length, 1);
    assert.notEqual(ui.element('restoreResultNames').children[0].textContent, 'Lavoro');
    assert.equal((await listCalendars()).length, 2);
    assert.equal(ui.catalog.activeId, ui.localId);
    assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
    await ui.element('restoreGoCalendars').dispatch('click');
    assert.equal(motion.restoreCopies().length, 0);
    assert.equal(document.activeElement, ui.element('calendarManagementTitle'));
  });
}

test('Ripristino motion: annullamento immediato, nuova scelta e uscita eliminano le copie', async t => {
  const ui = await setupCalendarCreation(t, 'restore-motion-cancel', { prepare: element => enableRestoreMotion(t, element) });
  const motion = ui.prepared;
  await ui.element('openSettings').dispatch('click');
  motion.windowEvents.dispatchEvent(new Event('resize'));
  const backup = await exportBackup();
  const select = async () => {
    ui.element('restoreFile').files = [{ size: backup.length, text: async () => backup }];
    await ui.element('restoreFile').dispatch('change');
  };
  await select();
  motion.windowEvents.dispatchEvent(new Event('resize'));
  await ui.element('restoreCancel').dispatch('click');
  assert.equal(ui.element('restorePreview').hidden, true);
  assert.equal(document.activeElement, ui.element('restoreBackup'));
  assert.equal(motion.exits().length, 1);
  await select();
  assert.equal(motion.exits().length, 0);
  await ui.element('openCalendar').dispatch('click');
  assert.equal(ui.element('restorePreview').hidden, true);
  assert.equal(motion.exits().length, 0);
  assert.equal(ui.element('restorePreview').classList.contains('motion-material-fade'), false);
  assert.equal(motion.viewport.querySelectorAll('.motion-material-fade').length, 0);
});

test('Ripristino motion: conferma annullata conserva anteprima e focus senza Shared Axis', async t => {
  const ui = await setupCalendarCreation(t, 'restore-motion-confirm-cancel', { prepare: element => enableRestoreMotion(t, element) });
  const motion = ui.prepared;
  await ui.element('openSettings').dispatch('click'); motion.windowEvents.dispatchEvent(new Event('resize'));
  const backup = await exportBackup();
  ui.element('restoreFile').files = [{ size: backup.length, text: async () => backup }];
  await ui.element('restoreFile').dispatch('change');
  const count = motion.animations.length;
  const pending = ui.element('restoreImport').dispatch('click');
  await ui.waitForDialog('Importare questi calendari?');
  await ui.modal.dispatch('cancel'); await pending;
  assert.equal(motion.animations.length, count);
  assert.equal(motion.restoreCopies().length, 0);
  assert.equal(ui.element('restorePreview').hidden, false);
  assert.equal(ui.element('restoreResult').hidden, true);
  assert.equal(document.activeElement, ui.element('restoreImport'));
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

function enableManualStepMotion(t, element) {
  const motion = enableNavigationMotion(t, element);
  window.innerHeight = 640;
  window.innerWidth = 393;
  window.visualViewport = Object.assign(new EventTarget(), { height: 640, width: 393, offsetTop: 0, scale: 1 });
  const viewport = motion.support(element('manualStepViewport'));
  const body = motion.support(element('manualStepBody'));
  viewport.inert = false;
  element('manualPanel').appendChild(viewport);
  viewport.appendChild(body);
  for (const id of ['manualSetup', 'manualEntry', 'manualFinish']) body.appendChild(motion.support(element(id)));
  element('manualFinish').appendChild(element('returnCalendarBtn'));
  for (const id of ['startDate', 'startManual']) element('manualSetup').appendChild(element(id));
  element('manualEntry').appendChild(element('manualEditorLayout'));
  const content = motion.support(element('manualDayContent'));
  const day = motion.support(element('manualDayBody'));
  content.inert = false;
  content.appendChild(day);
  element('manualEditorLayout').appendChild(content);
  for (const id of ['manualChoices', 'manualTimedFields', 'manualDayEntries', 'manualSavedEntries']) day.appendChild(element(id));
  for (const id of ['startTime', 'endTime']) element('manualTimedFields').appendChild(element(id));
  for (const id of ['manualBack', 'manualNext']) element('manualEditorLayout').appendChild(element(id));
  viewport.getBoundingClientRect = () => element('manualPanel').classList.contains('editing-day')
    ? { top: 0, left: 0, width: 393, height: 640 }
    : { top: 100, left: 12, width: 369, height: 200 };
  const animate = body.animate;
  body.animate = (frames, options) => {
    assert.equal(document.querySelector('.app').getAttribute('aria-busy'), 'false');
    return animate(frames, options);
  };
  return { ...motion, body, stepViewport: viewport,
    copies: () => viewport.querySelectorAll('.motion-shared-axis-snapshot') };
}

test('Inserimento: fasi mobile, focus, bozza e ripresa conservati senza scritture', async t => {
  const ui = await setupCalendarCreation(t, 'manual-steps', {
    mobile: Object.assign(new EventTarget(), { matches: true }),
    prepare: element => enableManualStepMotion(t, element)
  });
  const motion = ui.prepared;
  await detailAdd(ui.element).dispatch('click');
  assert.equal(motion.animations.length, 0);
  ui.element('startDate').value = '2001-02-01';
  const date = ui.element('startDate').value;
  await ui.element('startManual').dispatch('click');
  assert.equal(motion.animations.length, 4);
  assert.equal(document.activeElement, ui.element('manualChoices').children[0]);
  assert.equal(ui.element('manualStepViewport').style.height, '640px');
  assert.equal(ui.element('manualEntry').style.height, '640px');
  await ui.element('manualChoices').children[0].dispatch('click');
  await ui.element('manualBack').dispatch('click');
  assert.equal(ui.element('manualSetup').style.display, 'block');
  assert.equal(document.activeElement, ui.element('startDate'));
  assert.equal(motion.copies().length, 1);
  assert.equal(motion.stepViewport.classList.contains('motion-shared-axis-backward'), true);
  assert.equal(ui.element('manualDayEntries').children.length, 1);
  await ui.element('startManual').dispatch('click');
  assert.equal(ui.element('startDate').value, date);
  assert.equal(ui.element('manualDayEntries').children.length, 1);
  assert.equal(motion.copies().length, 1);
  window.visualViewport.height = 300;
  window.visualViewport.dispatchEvent(new Event('resize'));
  assert.equal(motion.copies().length, 0);
  assert.equal(ui.element('manualStepViewport').style.height, '300px');
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('Inserimento: data mancante, scarto annullato e conferma obsoleta non animano', async t => {
  const ui = await setupCalendarCreation(t, 'manual-steps-rejected', { prepare: element => enableManualStepMotion(t, element) });
  const motion = ui.prepared;
  await detailAdd(ui.element).dispatch('click');
  const originalDate = '2001-02-01';
  ui.element('startDate').value = '';
  const invalid = ui.element('startManual').dispatch('click');
  await ui.waitForDialog('Data mancante');
  await ui.actions.children[0].dispatch('click'); await invalid;
  assert.equal(motion.animations.length, 0);
  ui.element('startDate').value = originalDate;
  await ui.element('startManual').dispatch('click');
  await ui.element('manualChoices').children[0].dispatch('click');
  await ui.element('manualBack').dispatch('click');
  motion.windowEvents.dispatchEvent(new Event('resize'));
  const count = motion.animations.length;
  ui.element('startDate').value = '2001-01-01';
  const cancelled = ui.element('startManual').dispatch('click');
  await ui.waitForDialog('Cambiare la data di inizio?');
  await ui.actions.children[0].dispatch('click'); await cancelled;
  assert.equal(motion.animations.length, count);
  assert.equal(motion.copies().length, 0);
  const obsolete = ui.element('startManual').dispatch('click');
  await ui.waitForDialog('Cambiare la data di inizio?');
  ui.element('startDate').value = originalDate;
  await ui.actions.children[1].dispatch('click'); await obsolete;
  assert.equal(motion.animations.length, count);
  assert.equal(ui.element('manualSetup').style.display, 'block');
  assert.equal(ui.element('manualDayEntries').children.length, 1);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

for (const flow of ['manual', 'edit']) {
  async function prepareCompletion(t, scenario) {
    const manual = flow === 'manual';
    const ui = await setupCalendarCreation(t, `completion-${flow}-${scenario}`, {
      entries: manual ? [] : undefined,
      mobile: Object.assign(new EventTarget(), { matches: manual }),
      prepare: element => manual ? enableManualStepMotion(t, element) : enableEditStepMotion(t, element)
    });
    await (manual ? detailAdd(ui.element) : detailEdit(ui.element)).dispatch('click');
    if (manual) {
      ui.element('startDate').value = '2001-02-01';
      await ui.element('startManual').dispatch('click');
    }
    await ui.element(manual ? 'manualChoices' : 'editChoices').children[manual ? 0 : 1].dispatch('click');
    ui.prepared.windowEvents.dispatchEvent(new Event('resize'));
    const save = () => ui.element(manual ? 'finishManual' : 'saveEdit').dispatch('click');
    const confirm = async () => {
      if (manual) {
        await ui.waitForDialog('Salvare i turni?');
        await ui.actions.children[1].dispatch('click');
      }
    };
    return { ...ui, before: await loadCalendarState(ui.localId), save, confirm, manual,
      entry: ui.element(manual ? 'manualEntry' : 'editEntry'),
      done: ui.element(manual ? 'manualFinish' : 'editDone'),
      returnId: manual ? 'returnCalendarBtn' : 'returnAfterEdit', count: ui.prepared.animations.length };
  }

  test(`Completamento ${flow}: attende la scrittura, presenta il successo e focalizza subito`, async t => {
    const ui = await prepareCompletion(t, 'success');
    const gate = ui.indexedDB.holdNextComplete();
    const saving = ui.save(); await ui.confirm(); await gate.held;
    assert.equal(ui.done.style.display, 'none');
    assert.equal(ui.entry.style.display, 'block');
    assert.equal(ui.prepared.animations.length, ui.count);
    gate.release(); await saving;
    assert.equal(ui.done.style.display, 'block');
    assert.equal(ui.entry.style.display, 'none');
    assert.equal(document.activeElement, ui.element(ui.returnId));
    assert.equal(ui.prepared.animations.length, ui.count + 4);
    assert.equal(ui.prepared.copies().length, 1);
    assert.equal((await loadCalendarState(ui.localId)).revision, ui.before.revision + 1);
    await ui.element(ui.returnId).dispatch('click');
    assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
    assert.equal(ui.prepared.copies().length, 0);
  });

  for (const fallback of ['reduced', 'geometry']) {
    test(`Completamento ${flow}: ${fallback} durante il salvataggio conserva esito e focus statici`, async t => {
      const ui = await prepareCompletion(t, fallback);
      const gate = ui.indexedDB.holdNextComplete();
      const saving = ui.save(); await ui.confirm(); await gate.held;
      if (fallback === 'reduced') ui.prepared.preference.matches = false;
      else if (ui.manual) {
        window.visualViewport.height = 300;
        window.visualViewport.dispatchEvent(new Event('resize'));
      } else ui.prepared.stepViewport.getBoundingClientRect = () => ({ top: 100, left: 0, width: 320, height: 400 });
      gate.release(); await saving;
      assert.equal(ui.done.style.display, 'block');
      assert.equal(document.activeElement, ui.element(ui.returnId));
      assert.equal(ui.prepared.animations.length, ui.count);
      assert.equal(ui.prepared.copies().length, 0);
      assert.equal((await loadCalendarState(ui.localId)).revision, ui.before.revision + 1);
    });
  }

  for (const failure of ['error', 'conflict']) {
    test(`Completamento ${flow}: ${failure} conserva la proposta senza esito animato`, async t => {
      const ui = await prepareCompletion(t, failure);
      if (failure === 'error') ui.indexedDB.failNextPut({ storeName: 'calendars', key: ui.localId });
      else assert.equal((await saveCalendarState(ui.localId, ui.before, ui.before.revision)).ok, true);
      const beforeSave = await loadCalendarState(ui.localId);
      const saving = ui.save(); await ui.confirm();
      await ui.waitForDialog(failure === 'conflict' ? 'Il calendario è stato aggiornato'
        : ui.manual ? 'Salvataggio non riuscito' : 'Modifica non salvata');
      await ui.actions.children[0].dispatch('click'); await saving;
      assert.equal(ui.done.style.display, 'none');
      assert.equal(ui.entry.style.display, 'block');
      assert.equal(ui.prepared.animations.length, ui.count);
      assert.equal(ui.prepared.copies().length, 0);
      if (ui.manual) assert.equal(ui.element('manualDayEntries').children.length, 1);
      else assert.equal(ui.element('editChoices').children[1].getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await loadCalendarState(ui.localId), beforeSave);
      if (failure === 'error') {
        const retry = ui.save(); await ui.confirm(); await retry;
        assert.equal(ui.done.style.display, 'block');
        assert.equal(ui.prepared.animations.length, ui.count + 4);
        assert.equal((await loadCalendarState(ui.localId)).revision, beforeSave.revision + 1);
      }
    });
  }
}

test('Completamento manual: annullare la conferma conserva la bozza e permette il tentativo successivo', async t => {
  const ui = await setupCalendarCreation(t, 'completion-cancel', { entries: [], prepare: element => enableManualStepMotion(t, element) });
  const before = await loadCalendarState(ui.localId);
  await detailAdd(ui.element).dispatch('click');
  await ui.element('startManual').dispatch('click');
  await ui.element('manualChoices').children[0].dispatch('click');
  ui.prepared.windowEvents.dispatchEvent(new Event('resize'));
  const count = ui.prepared.animations.length;
  const saving = ui.element('finishManual').dispatch('click');
  await ui.waitForDialog('Salvare i turni?');
  await ui.modal.dispatch('cancel'); await saving;
  assert.equal(ui.element('manualEntry').style.display, 'block');
  assert.equal(ui.element('manualFinish').style.display, 'none');
  assert.equal(ui.element('manualDayEntries').children.length, 1);
  assert.equal(ui.prepared.animations.length, count);
  assert.equal(ui.prepared.copies().length, 0);
  assert.deepEqual(await loadCalendarState(ui.localId), before);
  const retry = ui.element('finishManual').dispatch('click');
  await ui.waitForDialog('Salvare i turni?');
  await ui.actions.children[1].dispatch('click'); await retry;
  assert.equal(ui.element('manualFinish').style.display, 'block');
  assert.equal(ui.prepared.animations.length, count + 4);
  assert.equal((await loadCalendarState(ui.localId)).revision, before.revision + 1);
});

function enableEditStepMotion(t, element) {
  const motion = enableNavigationMotion(t, element);
  const viewport = motion.support(element('editStepViewport'));
  const body = motion.support(element('editStepBody'));
  viewport.inert = false;
  element('editPanel').appendChild(viewport);
  viewport.appendChild(body);
  for (const id of ['editSetup', 'editEntry', 'editDone']) body.appendChild(motion.support(element(id)));
  element('editDone').appendChild(element('returnAfterEdit'));
  for (const id of ['editDate', 'loadEdit']) element('editSetup').appendChild(element(id));
  for (const id of ['editDateTitle', 'currentShift', 'editTimedEntries', 'editTimedFields', 'editChoices', 'backEdit', 'saveEdit']) {
    element('editEntry').appendChild(element(id));
  }
  for (const id of ['editStartTime', 'editEndTime']) element('editTimedFields').appendChild(element(id));
  const details = motion.support(element('editDetailsViewport'));
  const detailsBody = motion.support(element('editDetailsBody'));
  details.inert = false;
  element('editEntry').appendChild(details);
  details.appendChild(detailsBody);
  for (const id of ['editTimedFields', 'editChoices']) detailsBody.appendChild(element(id));
  const animate = body.animate;
  body.animate = (frames, options) => {
    assert.equal(document.querySelector('.app').getAttribute('aria-busy'), 'false');
    return animate(frames, options);
  };
  const animateDetails = detailsBody.animate;
  detailsBody.animate = (frames, options) => {
    assert.equal(document.querySelector('.app').getAttribute('aria-busy'), 'false');
    return animateDetails(frames, options);
  };
  return { ...motion, body, stepViewport: viewport, details, detailsBody,
    detailCopies: () => details.querySelectorAll('.motion-fade-through-snapshot'),
    copies: () => viewport.querySelectorAll('.motion-shared-axis-snapshot') };
}

async function prepareShiftDetails(t, scenario, { allDay = false } = {}) {
  const ui = await setupCalendarCreation(t, `shift-details-${scenario}`, {
    prepare: element => enableEditStepMotion(t, element),
    entries: [
      { id: 'existing', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' },
      allDay ? { id: 'second', kind: 'all-day', typeId: 'M4' }
        : { id: 'second', kind: 'timed', typeId: 'M4', startTime: '14:00', endTime: '18:00' }
    ]
  });
  await detailEdit(ui.element).dispatch('click');
  const choose = async index => {
    const button = ui.element('editTimedEntries').children[index];
    button.focus();
    await button.dispatch('click');
  };
  return { ...ui, choose };
}

test('Dettagli turno: cambio accettato anima solo orari e tipologie con focus al selettore', async t => {
  const ui = await prepareShiftDetails(t, 'accepted');
  await ui.choose(1);
  const motion = ui.prepared;
  assert.equal(motion.animations.length, 3);
  assert.equal(motion.detailCopies().length, 1);
  assert.equal(ui.element('editStartTime').value, '14:00');
  assert.equal(ui.element('editEndTime').value, '18:00');
  assert.match(ui.element('currentShift').textContent, /14:00/);
  assert.equal(document.activeElement, ui.element('editTimedEntries').children[1]);
  assert.equal(document.activeElement.getAttribute('aria-pressed'), 'true');
  for (const id of ['editDateTitle', 'currentShift', 'editTimedEntries', 'backEdit', 'saveEdit', 'deleteSelectedShift']) {
    assert.equal(motion.details.contains(ui.element(id)), false);
  }
  await ui.choose(1);
  assert.equal(motion.animations.length, 3, 'La riselezione termina la presentazione senza avviarne altre');
  assert.equal(motion.detailCopies().length, 0);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('Dettagli turno: giornata intera e orario aggiornano subito campi e selezione', async t => {
  const ui = await prepareShiftDetails(t, 'all-day', { allDay: true });
  await ui.choose(1);
  assert.equal(ui.element('editTimedFields').hidden, true);
  assert.equal(ui.element('editStartTime').value, '');
  assert.match(ui.element('currentShift').textContent, /intera giornata/);
  await ui.choose(0);
  assert.equal(ui.element('editTimedFields').hidden, false);
  assert.equal(ui.element('editStartTime').value, '08:00');
  assert.equal(ui.prepared.animations.length, 6);
  assert.equal(ui.prepared.detailCopies().length, 1);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

for (const outcome of ['cancel', 'escape', 'accept', 'stale']) {
  test(`Dettagli turno: proposta pendente e conferma ${outcome}`, async t => {
    const ui = await prepareShiftDetails(t, outcome);
    ui.element('editEndTime').value = '13:00';
    const target = ui.element('editTimedEntries').children[1];
    target.focus();
    const changing = target.dispatch('click');
    await ui.waitForDialog('Scartare la modifica del turno?');
    assert.equal(ui.prepared.animations.length, 0);
    assert.equal(ui.element('editEndTime').value, '13:00');
    if (outcome === 'stale') {
      // Simulate a context made obsolete while the confirmation is pending.
      ui.element('editEntry').style.display = 'none';
    }
    if (outcome === 'escape') await ui.modal.dispatch('cancel');
    else await ui.actions.children[outcome === 'cancel' ? 0 : 1].dispatch('click');
    await changing;
    assert.equal(ui.prepared.animations.length, outcome === 'accept' ? 3 : 0);
    if (outcome === 'cancel' || outcome === 'escape') {
      assert.equal(ui.element('editEndTime').value, '13:00');
      assert.equal(ui.element('editTimedEntries').children[0].getAttribute('aria-pressed'), 'true');
    }
    assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  });
}

test('Dettagli turno: focus interno conserva i campi statici e non viene sottratto', async t => {
  const ui = await prepareShiftDetails(t, 'focus');
  const target = ui.element('editTimedEntries').children[1];
  target.focus();
  const changing = target.dispatch('click');
  ui.element('editEndTime').focus();
  await changing;
  assert.equal(ui.prepared.animations.length, 0);
  assert.equal(document.activeElement, ui.element('editEndTime'));
  assert.equal(ui.element('editEndTime').value, '18:00');
});

test('Dettagli turno: cambi rapidi e Shared Axis annullano copie locali prima della cattura', async t => {
  const ui = await prepareShiftDetails(t, 'rapid');
  for (let index = 0; index < 20; index++) {
    await ui.choose(index % 2 ? 0 : 1);
    assert.equal(ui.prepared.detailCopies().length, 1);
  }
  await ui.element('backEdit').dispatch('click');
  assert.equal(ui.prepared.detailCopies().length, 0);
  assert.equal(ui.prepared.copies().length, 1);
  assert.equal(ui.prepared.copies()[0].querySelectorAll('.motion-fade-through-snapshot').length, 0);
  await ui.element('loadEdit').dispatch('click');
  await ui.choose(1);
  await ui.element('saveEdit').dispatch('click');
  assert.equal(ui.prepared.detailCopies().length, 0);
  assert.equal(ui.element('editDone').style.display, 'block');
  assert.equal(ui.prepared.copies()[0].querySelectorAll('.motion-fade-through-snapshot').length, 0);
});

test('Modifica: fasi avanti/indietro mantengono focus, proposta e persistenza', async t => {
  const ui = await setupCalendarCreation(t, 'edit-steps', {
    prepare: element => enableEditStepMotion(t, element),
    entries: [{ id: 'existing', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' }]
  });
  const motion = ui.prepared;
  await detailEdit(ui.element).dispatch('click');
  assert.equal(motion.animations.length, 0, 'Ingresso diretto invariato');
  ui.element('editEndTime').value = '13:00';
  await ui.element('backEdit').dispatch('click');
  assert.equal(ui.element('editSetup').style.display, 'block');
  assert.equal(document.activeElement, ui.element('editDate'));
  assert.equal(motion.animations.length, 4);
  assert.equal(motion.stepViewport.classList.contains('motion-shared-axis-backward'), true);
  assert.equal(motion.copies().length, 1);
  await ui.element('loadEdit').dispatch('click');
  assert.equal(ui.element('editEntry').style.display, 'block');
  assert.equal(ui.element('editEndTime').value, '13:00');
  assert.equal(document.activeElement, ui.element('editTimedEntries').children[0]);
  assert.equal(motion.animations.length, 8);
  assert.equal(motion.copies().length, 1);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  motion.body.listeners.get('pointerdown').forEach(listener => listener({}));
  assert.equal(motion.copies().length, 0);
});

test('Modifica: validazione fallita e conferma annullata scartano la cattura', async t => {
  const ui = await setupCalendarCreation(t, 'edit-steps-rejected', {
    prepare: element => enableEditStepMotion(t, element),
    additionalShifts: { '2001-01-01': [{ id: 'other', kind: 'all-day', typeId: 'M2' }] }
  });
  const motion = ui.prepared;
  await detailEdit(ui.element).dispatch('click');
  await ui.element('backEdit').dispatch('click');
  motion.windowEvents.dispatchEvent(new Event('resize'));
  ui.element('editDate').value = '';
  const invalid = ui.element('loadEdit').dispatch('click');
  await ui.waitForDialog('Data mancante');
  await ui.actions.children[0].dispatch('click'); await invalid;
  assert.equal(motion.animations.length, 4);
  assert.equal(motion.copies().length, 0);
  assert.equal(document.activeElement, ui.element('editDate'));
  ui.element('editDate').value = Object.keys(ui.before.shifts).find(date => date !== '2001-01-01');
  await ui.element('loadEdit').dispatch('click');
  await ui.element('editChoices').children[1].dispatch('click');
  await ui.element('backEdit').dispatch('click');
  motion.windowEvents.dispatchEvent(new Event('resize'));
  const count = motion.animations.length;
  ui.element('editDate').value = '2001-01-01';
  const cancelled = ui.element('loadEdit').dispatch('click');
  await ui.waitForDialog('Scartare la modifica del turno?');
  await ui.actions.children[0].dispatch('click'); await cancelled;
  assert.equal(motion.animations.length, count);
  assert.equal(ui.element('editSetup').style.display, 'block');
  assert.equal(document.activeElement, ui.element('loadEdit'));
  assert.equal(motion.copies().length, 0);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('Modifica: conferma obsoleta conserva preparazione senza nuove animazioni', async t => {
  const ui = await setupCalendarCreation(t, 'edit-steps-stale', {
    prepare: element => enableEditStepMotion(t, element),
    additionalShifts: { '2001-01-01': [{ id: 'other', kind: 'all-day', typeId: 'M2' }] }
  });
  await detailEdit(ui.element).dispatch('click');
  await ui.element('editChoices').children[1].dispatch('click');
  await ui.element('backEdit').dispatch('click');
  ui.prepared.windowEvents.dispatchEvent(new Event('resize'));
  const originalDate = ui.element('editDate').value;
  ui.element('editDate').value = '2001-01-01';
  const loading = ui.element('loadEdit').dispatch('click');
  await ui.waitForDialog('Scartare la modifica del turno?');
  ui.element('editDate').value = originalDate;
  await ui.actions.children[1].dispatch('click'); await loading;
  assert.equal(ui.prepared.animations.length, 4);
  assert.equal(ui.prepared.copies().length, 0);
  assert.equal(ui.element('editSetup').style.display, 'block');
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('Apri dalle Impostazioni protegge il cambio e indirizza i salvataggi al calendario selezionato', { timeout: 5000 }, async t => {
  const indexedDB = new FakeIndexedDB();
  const element = installBrowser(t, indexedDB);
  const localId = 'local-default';
  const otherId = 'calendar-b';
  const date = createInitialState().selectedKey;
  const types = description => [{ id: 'M', code: 'M', description, color: '#123456' }];
  const shifts = id => ({ [date]: [{ id, kind: 'timed', typeId: 'M', startTime: '08:00', endTime: '12:00' }] });
  assert.equal((await createCalendar({
    id: localId, name: 'Lavoro', shifts: shifts('local-shift'), shiftTypes: types('Turno lavoro')
  })).ok, true);
  assert.equal((await createCalendar({
    id: otherId, name: 'Personale', shifts: shifts('personal-shift'), shiftTypes: types('Turno personale')
  })).ok, true);
  assert.equal((await saveCalendarState(otherId, {
    shifts: shifts('personal-shift'), shiftTypes: types('Turno personale')
  }, 0)).ok, true);

  const catalog = settingsCatalog(element);
  const change = id => {
    return catalog.open(id);
  };
  const click = id => element(id).dispatch('click');
  const dialogTitle = () => element('appDialogTitle').textContent;
  const switchTitle = 'Vuoi cambiare calendario?';
  const dismiss = async (title, action = 0) => {
    await waitFor(() => element('appDialog').open && dialogTitle() === title);
    await element('appDialogActions').children[action].dispatch('click');
  };

  await import('../src/app.js');
  await waitFor(() => !catalog.disabled);

  await t.test('l’avvio popola il catalogo e mostra il nome attivo', () => {
    assert.deepEqual(new Map(catalog.entries.map(calendar => [calendar.id, calendar.name])), new Map([
      [localId, 'Lavoro'], [otherId, 'Personale']
    ]));
    assert.equal(catalog.activeId, localId);
    assert.match(element('dayDetail').innerHTML, /Turno lavoro/);
  });

  await t.test('il cambio A → B → A aggiorna dettaglio e preferenza senza scrivere gli snapshot', async t => {
    const original = await loadCalendarState(localId);
    const otherOriginal = await loadCalendarState(otherId);
    const storage = globalThis.localStorage;
    const setItem = storage.setItem.bind(storage);
    const writes = t.mock.method(storage, 'setItem', (key, value) => {
      assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'true');
      assert.equal(element('calendarPanel').classList.contains('active'), true);
      assert.equal(catalog.activeId, value);
      assert.match(element('dayDetail').innerHTML, value === otherId ? /Turno personale/ : /Turno lavoro/);
      setItem(key, value);
    });
    await change(otherId);
    assert.equal(storage.getItem(lastActiveCalendarKey), otherId);
    assert.equal(element('activeCalendarName').textContent, 'Personale');
    assert.match(element('dayDetail').innerHTML, /Turno personale/);
    await change(localId);
    assert.equal(storage.getItem(lastActiveCalendarKey), localId);
    assert.equal(catalog.activeId, localId);
    assert.match(element('dayDetail').innerHTML, /Turno lavoro/);
    assert.deepEqual(await loadCalendarState(localId), original);
    assert.deepEqual(await loadCalendarState(otherId), otherOriginal);
    assert.deepEqual(writes.mock.calls.map(call => call.arguments), [
      [lastActiveCalendarKey, otherId], [lastActiveCalendarKey, localId]
    ]);
  });

  await t.test('i pannelli aperti e invariati consentono il cambio senza conferma', async () => {
    for (const [open, panel, prepare] of [
      [() => detailAdd(element).dispatch('click'), 'manualPanel', () => click('startManual')],
      [() => detailEdit(element).dispatch('click'), 'editPanel', () => {}],
      [() => click('openConfig'), 'configPanel', () => findButton(element('configList'), 'Modifica').dispatch('click')]
    ]) {
      await open();
      await prepare();
      assert.equal(element(panel).classList.contains('active'), true);
      await change(otherId);
      assert.equal(catalog.activeId, otherId);
      assert.ok(!element('appDialog').open);
      assert.equal(element(panel).classList.contains('active'), false);
      assert.equal(element('calendarPanel').classList.contains('active'), true);
      await change(localId);
    }
  });

  await t.test('Resta qui ed Esc conservano la bozza aperta, la conferma la azzera dopo il cambio', async () => {
    const original = await loadCalendarState(localId);
    await detailAdd(element).dispatch('click');
    element('startDate').value = '2030-12-01';
    await click('startManual');
    await element('manualChoices').children[0].dispatch('click');
    await click('manualBack');
    const rows = element('manualDayEntries').children;
    assert.equal(rows.length, 1);
    for (const escape of [false, true]) {
      catalog.button(otherId).focus();
      const switching = change(otherId);
      await waitFor(() => element('appDialog').open && dialogTitle() === switchTitle);
      assert.equal(catalog.activeId, localId);
      assert.equal(catalog.disabled, true);
      assert.equal(element('appDialogMessage').textContent, 'Hai modifiche non salvate che andranno perse.');
      assert.deepEqual(element('appDialogActions').children.map(button => button.textContent), [
        'Resta qui', 'Cambia calendario'
      ]);
      if (escape) await element('appDialog').dispatch('cancel');
      else await dismiss(switchTitle);
      await switching;
      assert.equal(catalog.activeId, localId);
      assert.equal(localStorage.getItem(lastActiveCalendarKey), localId);
      assert.equal(catalog.disabled, false);
      assert.equal(document.activeElement, catalog.button(otherId));
      assert.equal(element('manualPanel').classList.contains('active'), true);
      assert.equal(element('manualSetup').style.display, 'block');
      assert.equal(element('startDate').value, '2030-12-01');
      assert.strictEqual(element('manualDayEntries').children, rows);
    }
    const switching = change(otherId);
    await dismiss(switchTitle, 1);
    await switching;
    assert.equal(catalog.activeId, otherId);
    assert.equal(element('calendarPanel').classList.contains('active'), true);
    assert.equal(element('manualDayEntries').children.length, 0);
    assert.equal(element('manualChoices').children.length, 0);
    assert.deepEqual(await loadCalendarState(localId), original);
    await change(localId);
  });

  await t.test('una proposta di modifica resta protetta e blocca cambi e salvataggi concorrenti durante la conferma', async () => {
    const original = await loadCalendarState(localId);
    await detailEdit(element).dispatch('click');
    element('editStartTime').value = '09:00';
    const first = change(otherId);
    await waitFor(() => element('appDialog').open && dialogTitle() === switchTitle);
    assert.equal(catalog.disabled, true);
    assert.equal(element('saveEdit').disabled, true);
    assert.equal(catalog.activeId, localId);

    // Dispatch even though the controls are disabled to exercise the shared lock.
    const second = change(otherId);
    const attemptedSave = click('saveEdit');
    await dismiss(switchTitle);
    await dismiss('Operazione in corso');
    await dismiss('Operazione in corso');
    await Promise.all([first, second, attemptedSave]);
    assert.equal(catalog.activeId, localId);
    assert.equal(element('editPanel').classList.contains('active'), true);
    assert.equal(element('editStartTime').value, '09:00');
    assert.deepEqual(await loadCalendarState(localId), original);

    const confirmed = change(otherId);
    await dismiss(switchTitle, 1);
    await confirmed;
    assert.equal(catalog.activeId, otherId);
    assert.equal(element('editStartTime').value, '');
    assert.equal(element('editTimedEntries').children.length, 0);
    assert.equal(element('editChoices').children.length, 0);
    assert.equal(element('deleteSelectedShift').hidden, true);
    assert.match(element('dayDetail').innerHTML, /Turno personale/);
    await change(localId);
  });

  await t.test('un intento di eliminazione resta pendente anche dopo il riallineamento del turno', async () => {
    const snapshot = await loadCalendarState(localId);
    assert.equal((await saveCalendarState(localId, snapshot, snapshot.revision)).ok, true);
    const remote = await loadCalendarState(localId);
    await detailEdit(element).dispatch('click');
    const deletion = click('deleteSelectedShift');
    await dismiss('Conferma eliminazione turno', 1);
    await dismiss('Il calendario è stato aggiornato', 1);
    await dismiss('Versione più recente caricata');
    await deletion;
    await click('backEdit');
    const leave = click('cancelEdit');
    await dismiss('Uscire senza salvare?');
    await leave;
    assert.equal(element('editPanel').classList.contains('active'), true);

    const switching = change(otherId);
    await dismiss(switchTitle, 1);
    await switching;
    assert.equal(catalog.activeId, otherId);
    assert.equal(element('editTimedEntries').children.length, 0);
    assert.deepEqual(await loadCalendarState(localId), remote);
    await change(localId);
    assert.equal(catalog.activeId, localId);
    assert.ok(!element('appDialog').open);
  });

  await t.test('una tipologia con un’intenzione pendente a pannello chiuso richiede conferma', async () => {
    const snapshot = await loadCalendarState(localId);
    assert.equal((await saveCalendarState(localId, snapshot, snapshot.revision)).ok, true);
    const remote = await loadCalendarState(localId);
    await click('openConfig');
    const archive = findButton(element('configList'), 'Archivia').dispatch('click');
    await dismiss('Archivia tipologia', 1);
    await dismiss('Il calendario è stato aggiornato', 1);
    await dismiss('Versione più recente caricata');
    await archive;
    const leave = click('cancelConfig');
    await dismiss('Uscire senza salvare?');
    await leave;
    assert.equal(element('configPanel').classList.contains('active'), true);
    // Simulate transient data already hidden before the new guarded transitions.
    element('configPanel').classList.remove('active');
    element('calendarPanel').classList.add('active');
    assert.ok(findButton(element('configList'), 'Riprova operazione'));
    assert.equal(element('typeCode').value, '');

    const cancel = change(otherId);
    await dismiss(switchTitle);
    await cancel;
    assert.equal(catalog.activeId, localId);
    assert.ok(findButton(element('configList'), 'Riprova operazione'));

    const confirmed = change(otherId);
    await dismiss(switchTitle, 1);
    await confirmed;
    assert.equal(catalog.activeId, otherId);
    assert.equal(element('configList').children.length, 0);
    assert.deepEqual(await loadCalendarState(localId), remote);
    await change(localId);
    assert.equal(catalog.activeId, localId);
  });

  await t.test('un cambio in corso blocca un secondo cambio e mantiene l’opzione attiva durante la lettura', async () => {
    const gate = indexedDB.holdNextComplete();
    const first = change(otherId);
    await Promise.race([gate.held, first]);
    try {
      assert.equal(catalog.disabled, true);
      assert.equal(catalog.activeId, localId);
      const second = change(otherId);
      await dismiss('Operazione in corso');
      await second;
      assert.equal(catalog.activeId, localId);
    } finally {
      gate.release();
    }
    await first;
    assert.equal(catalog.activeId, otherId);
    assert.equal(catalog.disabled, false);
  });

  await t.test('una voce di catalogo rimossa conserva il nome attivo e il dettaglio precedente', async () => {
    const storedCalendars = indexedDB.databasesByName.get('turni-gloria').stores.get('calendars');
    const metadata = storedCalendars.get(localId);
    storedCalendars.delete(localId);
    try {
      const failed = change(localId);
      await dismiss('Calendario non caricato');
      await failed;
      assert.match(element('appDialogMessage').textContent, /non è disponibile/);
      assert.equal(catalog.activeId, otherId);
      assert.match(element('dayDetail').innerHTML, /Turno personale/);
    } finally {
      storedCalendars.set(localId, metadata);
    }
  });

  await t.test('un errore di lettura dopo la conferma conserva il modulo compilato e il calendario attivo', async () => {
    const original = await loadCalendarState(otherId);
    await click('openConfig');
    element('typeCode').value = 'X';
    element('typeDescription').value = 'Proposta';
    element('typeColor').value = '#abcdef';
    const rows = element('configList').children;
    const database = indexedDB.databasesByName.get('turni-gloria');
    const transaction = database.transaction;
    database.transaction = () => { throw new Error('Lettura del calendario non riuscita.'); };
    try {
      const failed = change(localId);
      await dismiss(switchTitle, 1);
      await dismiss('Calendario non caricato');
      await failed;
      assert.match(element('appDialogMessage').textContent, /Lettura del calendario non riuscita/);
      assert.equal(catalog.activeId, otherId);
      assert.match(element('dayDetail').innerHTML, /Turno personale/);
      assert.equal(element('configPanel').classList.contains('active'), true);
      assert.equal(localStorage.getItem(lastActiveCalendarKey), otherId);
      assert.equal(element('typeCode').value, 'X');
      assert.equal(element('typeDescription').value, 'Proposta');
      assert.equal(element('typeColor').value, '#abcdef');
      assert.strictEqual(element('configList').children, rows);
      assert.ok(!document.querySelector('.app').inert);
      assert.equal(catalog.disabled, false);
    } finally {
      database.transaction = transaction;
    }
    const retry = change(localId);
    await dismiss(switchTitle, 1);
    await retry;
    assert.equal(catalog.activeId, localId);
    assert.equal(element('calendarPanel').classList.contains('active'), true);
    assert.equal(element('typeCode').value, '');
    assert.equal(element('typeDescription').value, '');
    assert.equal(element('typeColor').value, '#f5d76e');
    assert.equal(element('configList').children.length, 0);
    assert.deepEqual(await loadCalendarState(otherId), original);
    await change(otherId);
  });

  await t.test('un salvataggio manuale usa la revisione e lo snapshot del calendario selezionato', async () => {
    const original = await loadCalendarState(localId);
    const draftDate = '2030-12-01';
    await detailAdd(element).dispatch('click');
    element('startDate').value = draftDate;
    await click('startManual');
    await element('manualChoices').children[0].dispatch('click');
    const add = click('addManualEntry');
    await dismiss('Turno aggiunto');
    await add;
    const gate = indexedDB.holdNextComplete();
    const save = click('finishManual');
    await dismiss('Salvare i turni?', 1);
    await Promise.race([gate.held, save]);
    try {
      const blocked = change(localId);
      await dismiss('Operazione in corso');
      await blocked;
      assert.equal(catalog.activeId, otherId);
    } finally {
      gate.release();
    }
    await save;
    await click('returnCalendarBtn');
    const result = await loadCalendarState(otherId);
    assert.equal(result.revision, 2);
    assert.equal(result.shifts[draftDate][0].typeId, 'M');
    assert.match(element('dayDetail').innerHTML, /Intera giornata/);
    const tabStops = () => calendarDayButtons(element('calendar')).filter(button => button.attributes.get('tabindex') === '0');
    assert.deepEqual(tabStops().map(button => button.dataset.calendarDate), [draftDate]);
    assert.deepEqual(await loadCalendarState(localId), original);
    await change(localId);
    assert.equal(catalog.activeId, localId);
    assert.deepEqual(tabStops().map(button => button.dataset.calendarDate), [draftDate]);
  });

  await t.test('un conflitto senza bozza non richiede conferma', async () => {
    const snapshot = await loadCalendarState(localId);
    assert.equal((await saveCalendarState(localId, snapshot, snapshot.revision)).ok, true);
    const remote = await loadCalendarState(localId);
    await click('openConfig');
    element('typeCode').value = 'X';
    element('typeDescription').value = 'Proposta';
    const saving = click('saveType');
    await dismiss('Il calendario è stato aggiornato');
    await saving;
    element('typeCode').value = '';
    element('typeDescription').value = '';
    await change(otherId);
    assert.equal(catalog.activeId, otherId);
    assert.ok(!element('appDialog').open);
    assert.deepEqual(await loadCalendarState(localId), remote);
  });
});

const postLoadFailures = [
  ['reset manuale', (element, fail) => { element('manualChoices').replaceChildren = fail; }],
  ['reset modifica turni', (element, fail) => { element('editChoices').replaceChildren = fail; }],
  ['reset tipologie', (element, fail) => { element('configList').replaceChildren = fail; }],
  ['aggiornamento del nome del calendario', (element, fail) => {
    Object.defineProperty(element('activeCalendarName'), 'textContent', { set: fail });
  }],
  ['chiusura dei pannelli', (element, fail) => { element('configPanel').classList.remove = fail; }],
  ['rendering', (element, fail) => { element('calendar').appendChild = fail; }]
];

for (const [phase, injectFailure] of postLoadFailures) {
  test(`un errore dopo l’attivazione (${phase}) blocca cambi e salvataggi`, { timeout: 5000 }, async t => {
    const indexedDB = new FakeIndexedDB();
    let reloads = 0;
    const element = installBrowser(t, indexedDB, () => { reloads++; });
    const localId = 'local-default';
    const otherId = 'calendar-b';
    assert.equal((await createCalendar({ id: localId, name: 'Lavoro' })).ok, true);
    assert.equal((await createCalendar({ id: otherId, name: 'Personale' })).ok, true);
    const beforeA = await loadCalendarState(localId);
    const beforeB = await loadCalendarState(otherId);
    const errors = t.mock.method(console, 'error', () => {});

    await import(`../src/app.js?post-load-failure=${encodeURIComponent(phase)}`);
    const catalog = settingsCatalog(element);
    await waitFor(() => !catalog.disabled);
    localStorage.setItem(lastActiveCalendarKey, localId);
    const preferenceWrites = t.mock.method(localStorage, 'setItem');
    await element('openConfig').dispatch('click');
    element('typeCode').value = 'OLD';
    element('typeDescription').value = 'Bozza preparata su A';

    const failure = new Error('Guasto simulato: ' + phase);
    injectFailure(element, () => { throw failure; });
    const db = indexedDB.databasesByName.get('turni-gloria');
    const transaction = db.transaction.bind(db);
    const modes = [];
    db.transaction = (stores, mode) => {
      modes.push(mode);
      return transaction(stores, mode);
    };

    const switching = catalog.open(otherId);
    await waitFor(() => element('appDialog').open && element('appDialogTitle').textContent === 'Vuoi cambiare calendario?');
    await element('appDialogActions').children[1].dispatch('click');
    await waitFor(() => element('appDialog').open && element('appDialogTitle').textContent === 'Ricarica l’app');
    assert.equal(errors.mock.callCount(), 1);
    assert.deepEqual(errors.mock.calls[0].arguments[1], { calendarId: otherId, error: failure });
    assert.match(element('appDialogMessage').textContent, /cambio di calendario è riuscito/);
    assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
    assert.equal(document.querySelector('.app').inert, true);
    assert.equal(catalog.disabled, true);
    assert.equal(element('saveType').disabled, true);
    assert.equal(element('stateOperationStatus').hidden, false);
    assert.equal(reloads, 0);

    const chooseReload = phase === 'rendering';
    await element('appDialogActions').children[chooseReload ? 1 : 0].dispatch('click');
    await switching;
    assert.equal(reloads, chooseReload ? 1 : 0);
    assert.equal(document.querySelector('.app').inert, true);
    assert.equal(catalog.disabled, true);
    assert.equal(element('saveType').disabled, true);

    const saveButton = element('saveType');
    element('typeCode').value = 'OLD';
    element('typeDescription').value = 'Bozza preparata su A';
    assert.equal((await saveButton.dispatch('keydown')).stopped, true);
    assert.equal((await saveButton.dispatch('click')).stopped, true);

    // Exercise the existing controller handler even without DOM event protection.
    const staleSave = saveButton.dispatch('click', { skipCapture: true });
    await waitFor(() => element('appDialog').open && element('appDialogTitle').textContent === 'Operazione in corso');
    await element('appDialogActions').children[0].dispatch('click');
    await staleSave;
    const blockedOpener = catalog.button(localId) ?? catalog.button(otherId);
    assert.equal((await blockedOpener.dispatch('click')).stopped, true);
    await blockedOpener.dispatch('click', { skipCapture: true });
    assert.equal(element('appDialog').open, false);
    assert.deepEqual(modes, ['readonly'], 'solo la lettura del cambio iniziale raggiunge IndexedDB');
    assert.deepEqual(await loadCalendarState(localId), beforeA);
    assert.deepEqual(await loadCalendarState(otherId), beforeB);
    assert.equal(localStorage.getItem(lastActiveCalendarKey), localId);
    assert.equal(preferenceWrites.mock.callCount(), 0);
  });
}

async function setupCalendarCreation(t, scenario, { secondary = false, storage, systemTheme, mobile, entries, extraCalendar, prepare, additionalShifts = {} } = {}) {
  const indexedDB = new FakeIndexedDB();
  const element = installBrowser(t, indexedDB, undefined, storage, systemTheme, mobile);
  const prepared = prepare?.(element);
  const localId = 'local-default';
  const defaultTypes = createDefaultShiftTypes();
  const date = createInitialState().selectedKey;
  const shifts = { ...additionalShifts, [date]: entries ?? [{ id: 'existing', kind: 'all-day', typeId: 'M2' }] };
  assert.equal((await createCalendar({ id: localId, name: 'Lavoro', shifts, shiftTypes: defaultTypes })).ok, true);
  assert.equal((await saveCalendarState(localId, { shifts, shiftTypes: defaultTypes }, 0)).ok, true);
  if (secondary) {
    assert.equal((await createCalendar({ id: 'calendar-b', name: 'Personale', shifts, shiftTypes: defaultTypes })).ok, true);
  }
  if (extraCalendar) assert.equal((await createCalendar(extraCalendar)).ok, true);
  const before = await loadCalendarState(localId);
  await import(`../src/app.js?create-calendar=${scenario}`);

  const button = element('createCalendarFromSettings');
  const catalog = settingsCatalog(element);
  const modal = element('appDialog');
  const actions = element('appDialogActions');
  const activeTitle = () => element('appDialogTitle').textContent;
  await waitFor(() => !button.disabled);
  localStorage.setItem(lastActiveCalendarKey, localId);

  const prompt = () => {
    const [form] = actions.children;
    const [, field, , error, row] = form.children;
    return { form, field, error, cancel: row.children[0] };
  };
  const waitForDialog = title => waitFor(() => modal.open && activeTitle() === title);
  const open = async () => {
    button.focus();
    const flow = button.dispatch('click');
    await waitForDialog('Nuovo calendario');
    return { flow, ...prompt() };
  };
  const enterName = (currentPrompt, name) => {
    currentPrompt.field.value = name;
    return currentPrompt.form.dispatch('submit');
  };
  const makeDraft = async () => {
    await element('openConfig').dispatch('click');
    element('typeCode').value = 'DRAFT';
    element('typeDescription').value = 'Descrizione da conservare';
  };
  const assertDraft = () => {
    assert.equal(element('typeCode').value, 'DRAFT');
    assert.equal(element('typeDescription').value, 'Descrizione da conservare');
    assert.equal(element('configPanel').classList.contains('active'), true);
  };
  return {
    indexedDB, element, localId, before, button, catalog, modal, actions, prepared,
    open, prompt, enterName, waitForDialog, makeDraft, assertDraft
  };
}

test('v90 catalog: an empty cloud selection shows creation and cannot enter the editors', async t => {
  const element = installBrowser(t, new FakeIndexedDB());
  const { applyCalendarPermissions, canInsertCloudShift, canEditCloudShift } = await import('../src/services/calendar-permissions.js');
  const context = { backend: 'supabase', userId: 'synthetic', calendarId: null, role: null, canWrite: false };
  const state = { activeCalendarId: null, calendarRevision: null, shifts: {}, shiftTypes: [] };
  const source = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const show = source.slice(source.indexOf('function showCalendar()'), source.indexOf('function activePanelId()'));
  let renders = 0;
  new Function('document', 'state', 'capturePersistenceContext', 'syncCalendarPermissions', 'renderCalendarView', 'showPanel',
    `${show}; showCalendar();`)(document, state, () => context,
      () => applyCalendarPermissions(state, context, document), () => { renders++; }, () => {});
  assert.equal(element('cloudEmptyCalendar').hidden, false); assert.equal(element('calendarContentCard').hidden, true);
  assert.equal(canInsertCloudShift(state, context), false); assert.equal(canEditCloudShift(state, context), false);
  assert.equal(state.activeCalendarId, null); assert.equal(state.canWrite, false); assert.equal(renders, 1);
});

for (const role of ['owner', 'editor', 'viewer']) {
test('v91 calendar: clear then publish restores day-detail visibility without widening permissions for ' + role, async t => {
  const element = installBrowser(t, new FakeIndexedDB());
  const { applyCalendarPermissions, canInsertCloudShift, canEditCloudShift } = await import('../src/services/calendar-permissions.js');
  const { updateDayDetail } = await import('../src/components/calendar.js');
  const context = { backend: 'supabase', userId: 'synthetic', calendarId: null, role: null, canWrite: false };
  const state = { ...createInitialState(), activeCalendarId: null, calendarRevision: null, selectedKey: '2026-12-01', shifts: {} };
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const show = app.slice(app.indexOf('function showCalendar()'), app.indexOf('function activePanelId()'));
  const showCalendar = new Function('document', 'state', 'capturePersistenceContext', 'syncCalendarPermissions', 'renderCalendarView', 'showPanel',
    `${show}; return showCalendar;`)(document, state, () => context,
      () => applyCalendarPermissions(state, context, document), () => updateDayDetail(state), () => {});
  showCalendar(); assert.equal(element('dayDetail').hidden, true, 'Context clear displays cloud empty state');
  context.calendarId = state.activeCalendarId = 'synthetic-calendar'; context.role = role; state.calendarRevision = 0;
  showCalendar();
  assert.equal(element('cloudEmptyCalendar').hidden, true);
  assert.equal(element('dayDetail').hidden, false, 'Publishing an active calendar must undo the previous empty-state hidden flag');
  const add = detailAdd(element);
  assert.equal(!!add, role !== 'viewer'); assert.equal(canInsertCloudShift(state, context), role !== 'viewer');
  const guard = app.slice(app.indexOf('function guardCalendarInterface('), app.indexOf('function blockInconsistentCalendarInterface('));
  const capture = new Function('document', 'capturePersistenceContext', 'canInsertActiveCloudShift', 'canEditActiveCloudShift', `
    const calendarInterfaceBlocked = false, calendarInterfaceSuspended = false, coordinator = { busy: false };
    const canMutateCalendar = () => false, manualRecoveryController = null, editRecoveryController = null;
    ${guard}; return guardCalendarInterface;
  `)(document, () => context, () => canInsertCloudShift(state, context), () => canEditCloudShift(state, context));
  document.querySelector('.app').addEventListener('click', capture, true);
  if (add) assert.equal((await add.dispatch('click')).stopped, false, 'Ordinary owner/editor Add reaches the existing navigation handler');
  assert.equal(state.canWrite, false, 'Other cloud mutations stay disabled');
});
}

for (const modal of [false, true]) {
test('v91 cloud catalog: capture guard permits ' + (modal ? 'mobile sheet' : 'desktop menu') + ' and blocks writes', async t => {
  const mobile = new EventTarget(); mobile.matches = modal;
  const element = installBrowser(t, new FakeIndexedDB(), undefined, undefined, undefined, mobile);
  const { createMaterialMenuMotion } = await import('../src/services/surface-motion.js');
  const { createDaySheetMotion } = await import('../src/services/sheet-motion.js');
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const source = app.slice(app.indexOf('function renderCalendarManagement('), app.indexOf('async function confirmPendingCalendarChange('));
  const guard = app.slice(app.indexOf('function guardCalendarInterface('), app.indexOf('function blockInconsistentCalendarInterface('));
  const render = new Function('document', 'window', 'createMaterialMenuMotion', 'createDaySheetMotion', `
    let calendarActions;
    const state = { activeCalendarId: 'other' }, coordinator = { busy: false }, calendarInterfaceBlocked = false;
    const calendarInterfaceSuspended = false, manualRecoveryController = null, editRecoveryController = null;
    const canMutateCalendar = () => false, canInsertActiveCloudShift = () => false, canEditActiveCloudShift = () => false;
    const capturePersistenceContext = () => ({ backend: 'supabase', userId: 'reader', canWrite: false });
    const closeCalendarActions = () => { calendarActions?.close(true); calendarActions = undefined; };
    ${guard}
    document.querySelector('.app').addEventListener('click', guardCalendarInterface, true);
    ${source}
    renderCalendarManagement([{ id: 'synthetic', name: 'Condiviso', ownerId: 'owner', ownerDisplayName: 'Owner', role: 'viewer' }]);
    return closeCalendarActions;
  `)(document, window, createMaterialMenuMotion, createDaySheetMotion);
  const { toggle, menu, rename, remove } = calendarMenu({ element, localId: 'synthetic' });
  await toggle.dispatch('click');
  assert.equal(menu.hidden, false); assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  if (modal) assert.equal(menu.parent.open, true);
  assert.equal(rename.disabled, true); assert.equal(remove.disabled, true);
  assert.equal((await rename.dispatch('click')).stopped, true, 'Capture guard still denies cloud writes even if disabled presentation is bypassed');
  const descendants = node => node.children.flatMap(child => [child, ...descendants(child)]);
  assert.equal(descendants(menu).some(control => control.dataset.calendarId === 'synthetic' && !control.dataset.calendarAction), true);
  render(); assert.equal(document.activeElement, toggle);
});
}

for (const modal of [false,true]) for (const deployed of [false,true]) {
test(`v92 owner actions: ${modal?'sheet':'menu'}, delete capability ${deployed}, capture and keyboard`,async t=>{
  const mobile=new EventTarget();mobile.matches=modal;
  const element=installBrowser(t,new FakeIndexedDB(),undefined,undefined,undefined,mobile);
  const {createMaterialMenuMotion}=await import('../src/services/surface-motion.js');
  const {createDaySheetMotion}=await import('../src/services/sheet-motion.js');
  const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  const source=app.slice(app.indexOf('function renderCalendarManagement('),app.indexOf('async function confirmPendingCalendarChange('));
  const guard=app.slice(app.indexOf('function guardCalendarInterface('),app.indexOf('function blockInconsistentCalendarInterface('));
  const close=new Function('document','window','createMaterialMenuMotion','createDaySheetMotion','applicationCloud',`
    let calendarActions;
    const state={activeCalendarId:'synthetic'},coordinator={busy:false},calendarInterfaceBlocked=false,calendarInterfaceSuspended=false;
    const manualRecoveryController=null,editRecoveryController=null;
    const canMutateCalendar=()=>false,canInsertActiveCloudShift=()=>false,canEditActiveCloudShift=()=>false;
    const capturePersistenceContext=()=>({backend:'supabase',userId:'owner',canWrite:false});
    const isPersistenceContextCurrent=()=>true;
    const closeCalendarActions=()=>{calendarActions?.close(true);calendarActions=undefined;};
    ${guard}
    document.querySelector('.app').addEventListener('click',guardCalendarInterface,true);
    ${source}
    renderCalendarManagement([{id:'synthetic',name:'Synthetic only',ownerId:'owner',role:'owner'}]);
    return closeCalendarActions;
  `)(document,window,createMaterialMenuMotion,createDaySheetMotion,{calendarActionCapabilities:async()=>({ok:true,rename:true,delete:deployed})});
  const {toggle,menu,rename,remove}=calendarMenu({element,localId:'synthetic'});
  assert.equal(rename.disabled,false);assert.equal(remove.disabled,true,'No optimistic delete before server capability');
  await toggle.dispatch('click');
  assert.equal(remove.disabled,!deployed,'Last cloud calendar can be deleted only after 017 gate');
  assert.equal(document.activeElement,rename,'Focus starts on the first enabled owner action');
  assert.equal((await rename.dispatch('click')).stopped,false,'Owner rename reaches UI handler');
  assert.equal((await remove.dispatch('click')).stopped,!deployed);
  await menu.dispatch('keydown',{key:'Home'});assert.equal(document.activeElement,rename);
  await menu.dispatch('keydown',{key:'End'});assert.equal(document.activeElement.textContent,'Chiudi');
  close();assert.equal(document.activeElement,toggle);
});
}

test('v90 catalog: a single command opens a mobile sheet and restores focus without changing local data', async t => {
  const mobile = new EventTarget(); mobile.matches = true;
  const ui = await setupCalendarCreation(t, 'catalog-sheet-v90', { mobile });
  await ui.element('openSettings').dispatch('click');
  const { toggle, menu, rename, remove } = calendarMenu(ui);
  const row = ui.element('calendarManagementList').children.find(item => item.dataset.calendarId === ui.localId);
  assert.equal(row.children[1].children.length, 0, 'No separate Open button competes with the action command');
  await toggle.dispatch('click');
  const sheet = menu.parent;
  assert.equal(sheet.open, true); assert.equal(toggle.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(document.activeElement, rename); assert.equal(remove.disabled, true, 'Local last-calendar guard remains');
  await sheet.dispatch('cancel');
  assert.equal(sheet.open, false); assert.equal(document.activeElement, toggle);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('v90 navigation: Types belongs to Settings and preserves the existing guarded controller', async t => {
  const ui = await setupCalendarCreation(t, 'types-settings-v90');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const navigation = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
  assert.doesNotMatch(navigation, /id="openConfig"/); assert.doesNotMatch(navigation, /Statistiche/);
  await ui.element('openSettings').dispatch('click'); await ui.element('openConfig').dispatch('click');
  assert.equal(ui.element('configPanel').classList.contains('active'), true);
  assert.equal(ui.element('openSettings').getAttribute('aria-current'), 'page');
  await ui.element('cancelConfig').dispatch('click');
  assert.equal(ui.element('settingsPanel').classList.contains('active'), true);
  assert.equal(document.activeElement, ui.element('openConfig'));
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

function calendarMenu(ui, id = ui.localId) {
  const row = ui.element('calendarManagementList').children.find(item => item.dataset.calendarId === id);
  const descendants = node => node.children.flatMap(child => [child, ...descendants(child)]);
  const toggle = row.children[2].children[0];
  const menu = descendants(row.children[2]).find(node => node.classList.contains('calendar-actions-menu'));
  return { toggle, menu, rename: descendants(menu).find(control => control.dataset.calendarAction === 'rename'),
    remove: descendants(menu).find(control => control.dataset.calendarAction === 'delete') };
}

async function openDelete(ui, id) {
  const { toggle, remove } = calendarMenu(ui, id);
  await toggle.dispatch('click');
  const flow = remove.dispatch('click');
  await ui.waitForDialog('Eliminare il calendario?');
  return { flow };
}

async function openRename(ui, id) {
  const { toggle, rename } = calendarMenu(ui, id);
  await toggle.dispatch('click');
  const flow = rename.dispatch('click');
  await ui.waitForDialog('Rinomina calendario');
  return { flow, ...ui.prompt() };
}

async function prepareDeletedCalendarDraft(t, scenario, extraCalendar) {
  const ui = await setupCalendarCreation(t, scenario, { secondary: true, extraCalendar });
  await detailAdd(ui.element).dispatch('click');
  ui.element('startDate').value = '2030-12-31';
  await ui.element('startManual').dispatch('click');
  await ui.element('manualChoices').children[0].dispatch('click');
  const adding = ui.element('addManualEntry').dispatch('click');
  await ui.waitForDialog('Turno aggiunto');
  await ui.actions.children[0].dispatch('click');
  await adding;
  assert.equal((await deleteCalendar(ui.localId, ui.before.revision)).ok, true);
  return ui;
}

test('salvare una bozza su un calendario eliminato richiede due conferme e conserva la bozza se il caricamento fallisce', async t => {
  const ui = await prepareDeletedCalendarDraft(t, 'remote-delete-manual');
  const draft = ui.element('manualDayEntries').children;
  const other = await loadCalendarState('calendar-b');
  const assertPreserved = async () => {
    assert.strictEqual(ui.element('manualDayEntries').children, draft);
    assert.equal(ui.element('manualPanel').classList.contains('active'), true);
    assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
    assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
    assert.equal(await loadCalendarState(ui.localId), null);
    assert.deepEqual(await loadCalendarState('calendar-b'), other);
  };
  for (const action of ['cancel', 'stay', 'read-error', 'recover']) {
    const saving = ui.element('manualNext').dispatch('click');
    await ui.waitForDialog('Calendario non più disponibile');
    const message = ui.element('appDialogMessage').textContent;
    assert.match(message, /eliminato da un’altra scheda.*turni.*non sono stati salvati/);
    assert.ok(!message.includes(ui.localId));
    assert.equal(ui.actions.children[1].textContent, 'Vai ai calendari');
    if (action === 'cancel') {
      await ui.modal.dispatch('cancel');
    } else {
      await ui.actions.children[1].dispatch('click');
      await ui.waitForDialog('Scartare le modifiche non salvate?');
      await assertPreserved();
      if (action === 'read-error') {
        const database = ui.indexedDB.databasesByName.get('turni-gloria');
        const original = database.transaction.bind(database);
        database.transaction = (stores, mode) => {
          if (mode === 'readonly' && stores.length === 3) {
            database.transaction = original;
            throw new Error('Lettura del sostituto fallita');
          }
          return original(stores, mode);
        };
      }
      await ui.actions.children[action === 'stay' ? 0 : 1].dispatch('click');
      if (action === 'read-error') {
        await ui.waitForDialog('Calendario non caricato');
        await ui.actions.children[0].dispatch('click');
      }
    }
    await saving;
    if (action !== 'recover') await assertPreserved();
  }
  assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
  assert.equal(ui.element('activeCalendarName').textContent, 'Personale');
  assert.equal(ui.element('manualDayEntries').children.length, 0);
  assert.deepEqual(ui.catalog.entries.map(calendar => calendar.id), ['calendar-b']);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), 'calendar-b');
  assert.equal(await loadCalendarState(ui.localId), null);
  assert.deepEqual(await loadCalendarState('calendar-b'), other);
});

test('il recupero conserva la bozza se il sostituto sparisce dopo il caricamento', async t => {
  const ui = await prepareDeletedCalendarDraft(t, 'remote-delete-replacement', { id: 'later', name: 'Ultimo' });
  const draft = ui.element('manualDayEntries').children;
  const saving = ui.element('manualNext').dispatch('click');
  await ui.waitForDialog('Calendario non più disponibile');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Scartare le modifiche non salvate?');
  const database = ui.indexedDB.databasesByName.get('turni-gloria');
  const original = database.transaction.bind(database);
  let catalogReads = 0;
  database.transaction = (stores, mode) => {
    if (mode === 'readonly' && stores.length === 1 && ++catalogReads === 2) {
      const catalog = database.stores.get('calendars');
      const candidate = [...catalog.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0];
      catalog.delete(candidate.id);
    }
    return original(stores, mode);
  };
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Calendario non caricato');
  await ui.actions.children[0].dispatch('click');
  await saving;
  assert.strictEqual(ui.element('manualDayEntries').children, draft);
  assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
});

for (const operation of ['edit', 'delete', 'types']) {
  test(`il calendario eliminato attiva il recupero comune durante ${operation}`, async t => {
    const ui = await setupCalendarCreation(t, `remote-deleted-${operation}`, { secondary: true });
    const { element, localId } = ui;
    if (operation === 'types') {
      await ui.makeDraft();
    } else {
      await detailEdit(element).dispatch('click');
      if (operation === 'edit') await element('editChoices').children[1].dispatch('click');
    }
    assert.equal((await deleteCalendar(localId, ui.before.revision)).ok, true);
    const saving = element({ edit: 'saveEdit', delete: 'deleteSelectedShift', types: 'saveType' }[operation]).dispatch('click');
    if (operation === 'delete') {
      await ui.waitForDialog('Conferma eliminazione turno');
      await ui.actions.children[1].dispatch('click');
    }
    await ui.waitForDialog('Calendario non più disponibile');
    assert.ok(!element('appDialogMessage').textContent.includes(localId));
    await ui.actions.children[0].dispatch('click');
    await saving;
    assert.equal(await loadCalendarState(localId), null);
    if (operation === 'types') ui.assertDraft();
    else assert.equal(element('editPanel').classList.contains('active'), true);
  });
}

test('Elimina rimuove un calendario inattivo, conserva le bozze e protegge l’ultimo', async t => {
  const ui = await setupCalendarCreation(t, 'delete-inactive', { secondary: true });
  await ui.makeDraft();
  ui.element('configPanel').classList.remove('active');
  ui.element('settingsPanel').classList.add('active');
  const { flow } = await openDelete(ui, 'calendar-b');
  assert.match(ui.element('appDialogMessage').textContent, /Personale.*turni.*tipologie.*definitivamente.*saranno conservate/);
  await ui.actions.children[1].dispatch('click');
  await flow;
  assert.equal(await loadCalendarState('calendar-b'), null);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  assert.equal(ui.element('typeCode').value, 'DRAFT');
  assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  assert.equal(ui.catalog.entries.length, 1);
  const { toggle, remove } = calendarMenu(ui);
  assert.equal(document.activeElement, toggle);
  await toggle.dispatch('click');
  assert.equal(remove.disabled, true);
  assert.ok(remove.getAttribute('aria-describedby'));
  await remove.dispatch('click');
  assert.equal(ui.modal.open, false);
});

test('Elimina il calendario attivo solo dopo la conferma e il commit, poi apre il sostituto', async t => {
  const ui = await setupCalendarCreation(t, 'delete-active', { secondary: true });
  const replacement = await loadCalendarState('calendar-b');
  await ui.makeDraft();
  ui.element('configPanel').classList.remove('active');
  ui.element('settingsPanel').classList.add('active');
  const cancelled = await openDelete(ui, ui.localId);
  assert.match(ui.element('appDialogMessage').textContent, /Lavoro.*non salvate andranno perse/);
  await ui.modal.dispatch('cancel');
  await cancelled.flow;
  assert.equal(ui.element('typeCode').value, 'DRAFT');
  assert.equal(document.activeElement, calendarMenu(ui).toggle);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  const confirmed = await openDelete(ui, ui.localId);
  await ui.actions.children[1].dispatch('click');
  await confirmed.flow;
  assert.equal(await loadCalendarState(ui.localId), null);
  assert.deepEqual(await loadCalendarState('calendar-b'), replacement);
  assert.equal(ui.element('typeCode').value, '');
  assert.equal(ui.catalog.activeId, 'calendar-b');
  assert.equal(ui.element('activeCalendarName').textContent, 'Personale');
  assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), 'calendar-b');
  assert.equal(document.activeElement, ui.element('activeCalendarName'));
});

for (const failure of ['delete', 'revision', 'replacement', 'invalid-snapshot']) {
  test(`un errore di eliminazione attiva (${failure}) conserva stato, catalogo e bozza`, async t => {
    const ui = await setupCalendarCreation(t, `delete-failed-${failure}`, { secondary: true });
    await ui.makeDraft();
    ui.element('configPanel').classList.remove('active');
    ui.element('settingsPanel').classList.add('active');
    const { flow } = await openDelete(ui, ui.localId);
    if (failure === 'delete') {
      ui.indexedDB.failNextDelete({ storeName: 'tipologieTurno', key: `calendar:${ui.localId}` });
    } else if (failure === 'revision') {
      assert.equal((await saveCalendarState(ui.localId, ui.before, ui.before.revision)).ok, true);
    } else if (failure === 'replacement') {
      const database = ui.indexedDB.databasesByName.get('turni-gloria');
      const originalTransaction = database.transaction.bind(database);
      database.transaction = (stores, mode) => {
        if (mode === 'readwrite' && stores.length === 3) {
          const records = database.stores.get('calendars');
          const replacement = records.get('calendar-b');
          records.set('calendar-b', { ...replacement, revision: replacement.revision + 1 });
        }
        return originalTransaction(stores, mode);
      };
    } else {
      const database = ui.indexedDB.databasesByName.get('turni-gloria');
      const replacement = await loadCalendarState('calendar-b');
      const [date] = Object.keys(replacement.shifts);
      database.stores.get('turni').set('calendar:calendar-b', { [date]: [null] });
    }
    await ui.actions.children[1].dispatch('click');
    await ui.waitForDialog('Calendario non eliminato');
    await ui.actions.children[0].dispatch('click');
    await flow;
    assert.equal(ui.element('typeCode').value, 'DRAFT');
    assert.equal(ui.catalog.activeId, ui.localId);
    assert.equal(ui.catalog.entries.length, 2);
    assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
    assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
    assert.deepEqual((await loadCalendarState(ui.localId)).shifts, ui.before.shifts);
    assert.equal(document.activeElement, calendarMenu(ui).toggle);
  });
}

test('un guasto di reset dopo l’eliminazione attiva mantiene il blocco e chiede un ricaricamento esplicito', async t => {
  const ui = await setupCalendarCreation(t, 'delete-reset-failure', { secondary: true });
  t.mock.method(console, 'error', () => {});
  await ui.element('openSettings').dispatch('click');
  const { flow } = await openDelete(ui, ui.localId);
  ui.element('manualDayEntries').replaceChildren = () => { throw new Error('Reset fallito'); };
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Ricarica l’app');
  assert.match(ui.element('appDialogMessage').textContent, /Il calendario è stato eliminato/);
  await ui.actions.children[0].dispatch('click');
  await flow;
  assert.equal(await loadCalendarState(ui.localId), null);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), 'calendar-b');
  assert.equal(document.querySelector('.app').inert, true);
  assert.equal(ui.button.disabled, true);
});

test('Menu W nelle Impostazioni: wrapper decorativo conserva scelta azione, Esc e focus', async t => {
  const ui = await setupCalendarCreation(t, 'material-menu-settings', {
    prepare: element => {
      const addDocumentListener = document.addEventListener;
      const motion = enableViewAndIndicatorMotion(t, element);
      // Keep the fixture's document in the bubbling ancestry for Escape.
      document.addEventListener = addDocumentListener;
      const create = document.createElement;
      document.createElement = tag => {
        const node = create(tag);
        node.inert = false;
        Object.defineProperty(node, 'childNodes', { get() { return this.children; } });
        const query = node.querySelectorAll.bind(node);
        node.querySelectorAll = selector => selector === 'button'
          ? node.children.flatMap(child => [child, ...child.querySelectorAll('*')]).filter(child => child.tag === 'button') : query(selector);
        return node;
      };
      return motion;
    }
  });
  await ui.element('openSettings').dispatch('click');
  const { toggle, menu, rename } = calendarMenu(ui);
  await toggle.dispatch('click');
  assert.equal(menu.children[0].className, 'motion-menu-body');
  assert.equal(menu.contains(rename), true);
  assert.notEqual(rename.parent, menu);
  const flow = rename.dispatch('click');
  await ui.waitForDialog('Rinomina calendario');
  assert.equal(menu.hidden, true);
  await ui.actions.children[0].children.at(-1).children[0].dispatch('click');
  await flow;
  assert.equal(document.activeElement, toggle);
  await toggle.dispatch('click');
  await rename.dispatch('keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, toggle);
});

test('il menu di rinomina si chiude con Esc e all’esterno, e il prompt annullato restituisce il focus', async t => {
  const ui = await setupCalendarCreation(t, 'rename-menu');
  await ui.element('openSettings').dispatch('click');
  const { toggle, menu, rename } = calendarMenu(ui);
  assert.equal(toggle.getAttribute('aria-label'), 'Azioni calendario Lavoro');
  assert.equal(menu.hidden, true);
  await toggle.dispatch('click');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  rename.focus();
  await rename.dispatch('keydown', { key: 'Escape' });
  assert.equal(menu.hidden, true);
  assert.equal(document.activeElement, toggle);
  await toggle.dispatch('click');
  await ui.element('settingsTitle').dispatch('click');
  assert.equal(menu.hidden, true);

  const prompt = await openRename(ui);
  assert.equal(prompt.field.value, 'Lavoro');
  assert.equal(menu.hidden, true);
  await ui.modal.dispatch('cancel');
  await prompt.flow;
  assert.equal(document.activeElement, toggle);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('la rinomina attiva aggiorna nome e revisione, conserva la bozza e consente il salvataggio successivo', async t => {
  const ui = await setupCalendarCreation(t, 'rename-active', { secondary: true });
  const other = await loadCalendarState('calendar-b');
  await ui.makeDraft();
  // Simulate a retained draft while Settings is visible.
  ui.element('configPanel').classList.remove('active');
  ui.element('settingsPanel').classList.add('active');
  const prompt = await openRename(ui);
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Rinomina calendario');
  const retry = ui.prompt();
  assert.equal(retry.field.value, 'Personale');
  assert.match(retry.error.textContent, /con questo nome/);
  await ui.enterName(retry, 'Lavoro nuovo');
  await prompt.flow;
  assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro nuovo');
  assert.equal(document.activeElement, calendarMenu(ui).toggle);
  assert.equal(ui.element('typeCode').value, 'DRAFT');
  const after = await loadCalendarState(ui.localId);
  assert.equal(after.revision, ui.before.revision + 1);
  assert.deepEqual(after.shifts, ui.before.shifts);
  assert.deepEqual(after.shiftTypes, ui.before.shiftTypes);
  assert.deepEqual(await loadCalendarState('calendar-b'), other);

  const unchanged = await openRename(ui);
  await ui.enterName(unchanged, ' Lavoro nuovo ');
  await unchanged.flow;
  assert.deepEqual(await loadCalendarState(ui.localId), after);
  assert.equal(document.activeElement, calendarMenu(ui).toggle);

  await ui.element('openCalendar').dispatch('click');
  await detailAdd(ui.element).dispatch('click');
  ui.element('startDate').value = '2030-12-01';
  await ui.element('startManual').dispatch('click');
  await ui.element('manualChoices').children[0].dispatch('click');
  const adding = ui.element('addManualEntry').dispatch('click');
  await ui.waitForDialog('Turno aggiunto');
  await ui.actions.children[0].dispatch('click');
  await adding;
  const saving = ui.element('finishManual').dispatch('click');
  await ui.waitForDialog('Salvare i turni?');
  await ui.actions.children[1].dispatch('click');
  await saving;
  assert.equal((await loadCalendarState(ui.localId)).revision, after.revision + 1);
});

test('la rinomina inattiva conserva l’intestazione e gestisce gli errori di scrittura', async t => {
  const ui = await setupCalendarCreation(t, 'rename-inactive', { secondary: true });
  await ui.element('openSettings').dispatch('click');
  const before = await loadCalendarState('calendar-b');
  const prompt = await openRename(ui, 'calendar-b');
  assert.equal(prompt.field.value, 'Personale');
  ui.indexedDB.failNextPut({ storeName: 'calendars', key: 'calendar-b' });
  await ui.enterName(prompt, 'Nome B');
  await ui.waitForDialog('Calendario non rinominato');
  assert.deepEqual(await loadCalendarState('calendar-b'), before);
  assert.equal(calendarMenu(ui, 'calendar-b').toggle.getAttribute('aria-label'), 'Azioni calendario Personale');
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  const retry = await openRename(ui, 'calendar-b');
  await ui.enterName(retry, 'Nome B');
  await retry.flow;
  assert.equal((await loadCalendarState('calendar-b')).calendar.name, 'Nome B');
  assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  assert.equal(document.activeElement, calendarMenu(ui, 'calendar-b').toggle);
});

test('un conflitto di rinomina adotta la revisione soltanto dopo un riallineamento confermato', async t => {
  const ui = await setupCalendarCreation(t, 'rename-conflict');
  await ui.element('openSettings').dispatch('click');
  const prompt = await openRename(ui);
  const remote = await saveCalendarState(ui.localId, ui.before, ui.before.revision);
  await ui.enterName(prompt, 'Nome in conflitto');
  await ui.waitForDialog('Il calendario è stato aggiornato');
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
  assert.equal((await loadCalendarState(ui.localId)).revision, remote.revision);
  const retry = await openRename(ui);
  await ui.enterName(retry, 'Nuovo nome');
  await ui.waitForDialog('Il calendario è stato aggiornato');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Versione più recente caricata');
  await ui.actions.children[0].dispatch('click');
  await retry.flow;
  assert.equal((await loadCalendarState(ui.localId)).revision, remote.revision);
  const afterReload = await openRename(ui);
  await ui.enterName(afterReload, 'Nuovo nome');
  await afterReload.flow;
  assert.equal((await loadCalendarState(ui.localId)).revision, remote.revision + 1);
});

test('annullare il cambio calendario evita il focus su un pulsante Apri indisponibile o dietro un altro dialogo', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'cancel-switch-focus', { secondary: true });
  await ui.makeDraft();
  const opener = ui.catalog.button('calendar-b');
  const focus = t.mock.method(opener, 'focus');
  const change = () => {
    return ui.catalog.open('calendar-b');
  };

  for (const [target, property, unavailable] of [
    [opener, 'isConnected', false],
    [opener, 'hidden', true],
    [opener.style, 'visibility', 'hidden'],
    [opener, 'disabled', true]
  ]) {
    const previous = target[property];
    target[property] = unavailable;
    document.body.focus();
    const switching = change();
    await ui.waitForDialog('Vuoi cambiare calendario?');
    await ui.modal.dispatch('cancel');
    await switching;
    target[property] = previous;
    assert.equal(focus.mock.callCount(), 0);
    assert.equal(ui.catalog.activeId, ui.localId);
    ui.assertDraft();
  }

  document.body.focus();
  const switching = change();
  await ui.waitForDialog('Vuoi cambiare calendario?');
  const concurrent = change();
  await ui.modal.dispatch('cancel');
  await switching;
  await ui.waitForDialog('Operazione in corso');
  assert.equal(document.activeElement, ui.actions.children[0]);
  assert.equal(focus.mock.callCount(), 0);
  await ui.actions.children[0].dispatch('click');
  await concurrent;
  assert.equal(ui.catalog.activeId, ui.localId);
  ui.assertDraft();
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('annullare il nuovo calendario da Annulla, Esc o Resta qui conserva dati e focus', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'cancel');
  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  const transaction = db.transaction.bind(db);
  const modes = [];
  db.transaction = (stores, mode) => { modes.push(mode); return transaction(stores, mode); };

  await ui.makeDraft();
  for (const cancel of [prompt => prompt.cancel.dispatch('click'), () => ui.modal.dispatch('cancel')]) {
    const prompt = await ui.open();
    assert.equal(document.activeElement, prompt.field);
    assert.equal(ui.button.disabled, true);
    assert.equal(ui.catalog.disabled, true);
    prompt.field.value = 'Personale';
    await cancel(prompt);
    await prompt.flow;
    assert.equal(document.activeElement, ui.button);
    assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
    ui.assertDraft();
  }

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  assert.deepEqual(ui.actions.children.map(action => action.textContent), ['Resta qui', 'Crea e apri']);
  assert.equal(ui.button.disabled, true);
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  assert.equal(document.activeElement, ui.button);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  ui.assertDraft();
  assert.equal(ui.catalog.activeId, ui.localId);
  assert.deepEqual(modes, []);
  assert.deepEqual(await listCalendars(), [ui.before.calendar]);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('un duplicato si corregge nello stesso flusso e il nuovo calendario riceve i salvataggi', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'duplicate');
  const preferenceWrites = t.mock.method(localStorage, 'setItem');
  await ui.makeDraft();
  const prompt = await ui.open();
  await ui.enterName(prompt, '  LAVORO  ');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Nuovo calendario');
  const retry = ui.prompt();
  assert.equal(retry.error.textContent, 'Esiste già un calendario con questo nome');
  assert.equal(retry.field.value, 'LAVORO');
  assert.equal(retry.field.attributes.get('aria-invalid'), 'true');
  assert.equal(document.activeElement, retry.field);
  ui.assertDraft();
  assert.deepEqual(await listCalendars(), [ui.before.calendar]);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  assert.equal(preferenceWrites.mock.callCount(), 0);

  await ui.enterName(retry, '  Personale  ');
  await prompt.flow;
  const newId = ui.catalog.activeId;
  const created = await loadCalendarState(newId);
  assert.notEqual(newId, ui.localId);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), newId);
  assert.deepEqual(preferenceWrites.mock.calls.map(call => call.arguments), [[lastActiveCalendarKey, newId]]);
  assert.equal(created.calendar.name, 'Personale');
  assert.equal(created.revision, 0);
  assert.deepEqual(created.shifts, {});
  assert.deepEqual(created.shiftTypes, createDefaultShiftTypes());
  assert.equal(created.shiftTypes.length, 5);
  assert.equal(document.activeElement, ui.element('activeCalendarName'));
  assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
  assert.equal(ui.element('typeCode').value, '');

  await ui.element('openConfig').dispatch('click');
  ui.element('typeCode').value = 'NEW';
  ui.element('typeDescription').value = 'Solo sul nuovo calendario';
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Tipologia salvata');
  await ui.actions.children[0].dispatch('click');
  await saving;
  const saved = await loadCalendarState(newId);
  assert.equal(saved.revision, 1);
  assert.equal(saved.shiftTypes.some(type => type.code === 'NEW'), true);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  await ui.catalog.open(ui.localId);
  assert.equal(ui.catalog.activeId, ui.localId);
  assert.deepEqual(await loadCalendarState(newId), saved);
});

test('un errore di scrittura conserva il nome e la bozza senza record parziali', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'create-error');
  await ui.makeDraft();
  const failPut = ui.indexedDB.takePutFailure.bind(ui.indexedDB);
  ui.indexedDB.takePutFailure = (store, key) => store === 'tipologieTurno' && key !== 'calendar:local-default'
    ? new Error('Scrittura simulata fallita') : failPut(store, key);

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Nuovo calendario');
  const retry = ui.prompt();
  assert.equal(retry.field.value, 'Personale');
  assert.match(retry.error.textContent, /Non è stato possibile creare/);
  ui.assertDraft();
  assert.equal(ui.button.disabled, true);
  assert.deepEqual(await listCalendars(), [ui.before.calendar]);
  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  assert.deepEqual([...db.stores.get('turni').keys()], ['calendar:local-default']);
  assert.deepEqual([...db.stores.get('tipologieTurno').keys()], ['calendar:local-default']);
  ui.indexedDB.takePutFailure = failPut;
  await ui.enterName(retry, retry.field.value);
  await prompt.flow;
  assert.equal(document.activeElement, ui.element('activeCalendarName'));
  assert.equal((await loadCalendarState(ui.catalog.activeId)).calendar.name, 'Personale');
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('se il nuovo calendario non si apre resta nell?elenco e la bozza rimane disponibile', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'activation-error');
  await ui.makeDraft();
  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  const transaction = db.transaction.bind(db);
  db.transaction = (stores, mode) => {
    if (mode === 'readonly' && stores.length === 3) {
      db.transaction = transaction;
      throw new Error('Lettura del calendario appena creato fallita');
    }
    return transaction(stores, mode);
  };

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Vuoi creare e aprire il nuovo calendario?');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Calendario creato. Non è stato possibile aprirlo');
  assert.equal(ui.catalog.activeId, ui.localId);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  const createdCalendar = ui.catalog.entries.find(calendar => calendar.name === 'Personale');
  assert.equal((await loadCalendarState(createdCalendar.id)).revision, 0);
  assert.equal((await listCalendars()).length, 2);
  assert.equal(document.querySelector('.app').inert, undefined);
  ui.assertDraft();
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  assert.equal(document.activeElement, ui.button);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  const switching = ui.catalog.open(createdCalendar.id);
  await ui.waitForDialog('Vuoi cambiare calendario?');
  await ui.actions.children[1].dispatch('click');
  await switching;
  assert.equal(ui.catalog.activeId, createdCalendar.id);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), createdCalendar.id);
  assert.equal(ui.element('typeCode').value, '');
  assert.equal((await listCalendars()).length, 2);
});

test('durante la creazione coordinata vengono respinti i doppi invii e gli altri cambi', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'busy', { extraCalendar: { id: 'altro', name: 'Altro' } });
  const staleOption = await loadCalendarState('altro');
  const prompt = await ui.open();
  await ui.button.dispatch('click');
  assert.equal(ui.prompt().field, prompt.field);

  const gate = ui.indexedDB.holdNextComplete();
  await ui.enterName(prompt, 'Personale');
  await gate.held;
  try {
    assert.equal(ui.button.disabled, true);
    assert.equal(ui.catalog.disabled, true);
    await ui.button.dispatch('click');
    await ui.enterName(prompt, 'Duplicato involontario');

    const change = ui.catalog.open('altro');
    await ui.waitForDialog('Operazione in corso');
    assert.equal(ui.catalog.activeId, ui.localId);
    await ui.actions.children[0].dispatch('click');
    await change;

    ui.element('typeCode').value = 'BUSY';
    ui.element('typeDescription').value = 'Tentativo durante la creazione';
    const saving = ui.element('saveType').dispatch('click', { skipCapture: true });
    await ui.waitForDialog('Operazione in corso');
    await ui.actions.children[0].dispatch('click');
    await saving;
  } finally {
    gate.release();
  }
  await prompt.flow;
  const created = await loadCalendarState(ui.catalog.activeId);
  assert.equal(created.calendar.name, 'Personale');
  assert.deepEqual(created.shiftTypes, createDefaultShiftTypes());
  assert.equal((await listCalendars()).length, 3);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  assert.deepEqual(await loadCalendarState('altro'), staleOption);
});

test('un guasto dopo avere attivato il calendario creato mantiene il blocco e protegge gli snapshot', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'post-activation-error');
  const failure = new Error('Reset simulato fallito');
  const errors = t.mock.method(console, 'error', () => {});
  ui.element('manualChoices').replaceChildren = () => { throw failure; };

  const prompt = await ui.open();
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Ricarica l’app');
  assert.equal(localStorage.getItem(lastActiveCalendarKey), ui.localId);
  const catalog = await listCalendars();
  const created = catalog.find(calendar => calendar.name === 'Personale');
  assert.deepEqual(errors.mock.calls[0].arguments[1], { calendarId: created.id, error: failure });
  const before = await loadCalendarState(created.id);
  assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
  assert.equal(document.querySelector('.app').inert, true);
  assert.equal(ui.button.disabled, true);
  await ui.actions.children[0].dispatch('click');
  await prompt.flow;
  await ui.button.dispatch('click', { skipCapture: true });
  assert.equal(ui.modal.open, false);
  for (const id of ['openConfig']) {
    await ui.element(id).dispatch('click', { skipCapture: true });
  }
  const contextualAdd = ui.element('dayDetail').querySelectorAll('[data-day-action]')
    .find(control => control.dataset.dayAction === 'add');
  await contextualAdd.dispatch('click', { skipCapture: true });
  assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
  assert.equal(ui.element('configList').children.length, 0);

  ui.element('typeCode').value = 'OLD';
  ui.element('typeDescription').value = 'Non salvare';
  const saving = ui.element('saveType').dispatch('click', { skipCapture: true });
  await ui.waitForDialog('Operazione in corso');
  await ui.actions.children[0].dispatch('click');
  await saving;
  assert.deepEqual(await listCalendars(), catalog);
  assert.deepEqual(await loadCalendarState(created.id), before);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('una conferma di archiviazione accodata su A non scrive sul nuovo calendario con lo stesso ID di tipologia', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'stale-archive');
  await ui.element('openConfig').dispatch('click');
  const archive = findButton(ui.element('configList'), 'Archivia');
  const prompt = await ui.open();
  const archiving = archive.dispatch('click', { skipCapture: true });
  await ui.enterName(prompt, 'Personale');
  await ui.waitForDialog('Archivia tipologia');
  await prompt.flow;

  const newId = ui.catalog.activeId;
  const before = await loadCalendarState(newId);
  const preferenceWrites = t.mock.method(localStorage, 'setItem');
  assert.notEqual(newId, ui.localId);
  assert.equal(before.revision, 0);
  assert.ok(before.shiftTypes.some(type => type.id === 'M2' && !type.archived));
  await ui.actions.children[1].dispatch('click');
  await archiving;
  assert.equal(ui.modal.open, false);
  assert.equal(localStorage.getItem(lastActiveCalendarKey), newId);
  assert.equal(preferenceWrites.mock.callCount(), 0);
  assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
  assert.deepEqual(await loadCalendarState(newId), before);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  await ui.element('openConfig').dispatch('click');
  ui.element('typeCode').value = 'NEW';
  ui.element('typeDescription').value = 'Salvataggio sul nuovo calendario';
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Tipologia salvata');
  await ui.actions.children[0].dispatch('click');
  await saving;
  assert.equal((await loadCalendarState(newId)).revision, 1);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
});

test('ritornare da B ad A non riattiva una conferma di archiviazione precedente', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'stale-archive-roundtrip', { secondary: true });
  const beforeB = await loadCalendarState('calendar-b');
  await ui.element('openConfig').dispatch('click');
  const archiving = findButton(ui.element('configList'), 'Archivia').dispatch('click');
  await ui.waitForDialog('Archivia tipologia');

  for (const id of ['calendar-b', ui.localId]) {
    await ui.catalog.open(id, { skipCapture: true });
    assert.equal(ui.catalog.activeId, id);
  }
  await ui.actions.children[1].dispatch('click');
  await archiving;
  assert.equal(ui.modal.open, false);
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
  assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);

  await ui.element('openConfig').dispatch('click');
  const canceled = findButton(ui.element('configList'), 'Archivia').dispatch('click');
  await ui.waitForDialog('Archivia tipologia');
  await ui.actions.children[0].dispatch('click');
  await canceled;
  assert.deepEqual(await loadCalendarState(ui.localId), ui.before);

  const fresh = findButton(ui.element('configList'), 'Archivia').dispatch('click');
  await ui.waitForDialog('Archivia tipologia');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Tipologia archiviata');
  await ui.actions.children[0].dispatch('click');
  await fresh;
  const after = await loadCalendarState(ui.localId);
  assert.equal(after.revision, ui.before.revision + 1);
  assert.equal(after.shiftTypes.find(type => type.id === 'M2').archived, true);
  assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);
});

test('la conferma di un riallineamento avviato su A non ricarica B', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'stale-conflict-recovery', { secondary: true });
  assert.equal((await saveCalendarState(ui.localId, ui.before, ui.before.revision)).ok, true);
  await ui.makeDraft();
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Il calendario è stato aggiornato');

  ui.element('typeCode').value = '';
  ui.element('typeDescription').value = '';
  await ui.catalog.open('calendar-b', { skipCapture: true });
  assert.equal(ui.catalog.activeId, 'calendar-b');
  assert.equal(localStorage.getItem(lastActiveCalendarKey), 'calendar-b');
  const preferenceWrites = t.mock.method(localStorage, 'setItem');

  const db = ui.indexedDB.databasesByName.get('turni-gloria');
  const transaction = db.transaction.bind(db);
  const modes = [];
  db.transaction = (stores, mode) => { modes.push(mode); return transaction(stores, mode); };
  await ui.actions.children[1].dispatch('click');
  await saving;
  assert.equal(ui.modal.open, false);
  assert.deepEqual(modes, []);
  assert.equal(preferenceWrites.mock.callCount(), 0);
  assert.equal(document.querySelector('.app').attributes.get('aria-busy'), 'false');
  assert.equal((await loadCalendarState('calendar-b')).revision, 0);
});

test('la conferma di eliminazione di un turno mantiene il lock sul calendario di origine', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'delete-shift-lock', { secondary: true });
  const beforeB = await loadCalendarState('calendar-b');
  await detailEdit(ui.element).dispatch('click');
  const deletion = ui.element('deleteSelectedShift').dispatch('click');
  await ui.waitForDialog('Conferma eliminazione turno');
  await ui.element('cancelEdit').dispatch('click');
  assert.equal(ui.element('editPanel').classList.contains('active'), true);

  await ui.button.dispatch('click', { skipCapture: true });
  const change = ui.catalog.open('calendar-b', { skipCapture: true });
  assert.equal(ui.catalog.activeId, ui.localId);
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Operazione in corso');
  await ui.actions.children[0].dispatch('click');
  await change;
  await ui.waitForDialog('Turno eliminato');
  await ui.actions.children[0].dispatch('click');
  await deletion;
  assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
  const [day, ...otherDays] = calendarDayButtons(ui.element('calendar'))
    .filter(button => button.attributes.get('tabindex') === '0');
  assert.equal(document.activeElement, day);
  assert.equal(day.parent.attributes.get('aria-selected'), 'true');
  assert.equal(otherDays.length, 0);
  assert.equal(ui.element('editTimedEntries').children.length, 0);
  const after = await loadCalendarState(ui.localId);
  assert.deepEqual(after.shifts, {});
  assert.match(ui.element('dayDetail').innerHTML, /Nessun turno inserito per questa giornata/);
  assert.equal(after.revision, ui.before.revision + 1);
  assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);
  assert.equal((await listCalendars()).length, 2);
});

test('il tema ripristina le preferenze esistenti e segue il sistema soltanto in modalità Sistema', async t => {
  const key = 'gloriaCalendarTheme';
  for (const [saved, expected] of [[null, 'system'], ['light', 'light'], ['dark', 'dark'], ['system', 'system'], ['legacy', 'system']]) {
    await t.test(String(saved), async t => {
      const storage = new FakeLocalStorage();
      if (saved !== null) storage.setItem(key, saved);
      const systemTheme = new EventTarget();
      systemTheme.matches = true;
      const { element } = await setupCalendarCreation(t, `theme-${saved}`, { storage, systemTheme });
      assert.equal(element(`theme-${expected}`).checked, true);
      assert.equal(document.documentElement.dataset.theme, expected === 'light' ? 'light' : 'dark');
      assert.equal(storage.getItem(key), saved);
      for (const choice of ['dark', 'light', 'system']) {
        const radio = element(`theme-${choice}`);
        radio.checked = true;
        await radio.dispatch('change');
        assert.equal(storage.getItem(key), choice);
        for (const matches of [false, true]) {
          systemTheme.matches = matches;
          systemTheme.dispatchEvent(new Event('change'));
          assert.equal(document.documentElement.dataset.theme, choice === 'system' ? (matches ? 'dark' : 'light') : choice);
        }
      }
    });
  }
});

test('il tema resta utilizzabile quando LocalStorage rifiuta lettura e scrittura', async t => {
  const storage = new FakeLocalStorage();
  const { getItem, setItem } = storage;
  storage.getItem = key => {
    if (key === 'gloriaCalendarTheme') throw new Error('Lettura negata');
    return getItem.call(storage, key);
  };
  storage.setItem = (key, value) => {
    if (key === 'gloriaCalendarTheme') throw new Error('Scrittura negata');
    setItem.call(storage, key, value);
  };
  t.mock.method(console, 'warn', () => {});
  const { element } = await setupCalendarCreation(t, 'theme-unavailable', { storage });
  assert.equal(element('theme-system').checked, true);
  const dark = element('theme-dark');
  dark.checked = true;
  await dark.dispatch('change');
  assert.equal(document.documentElement.dataset.theme, 'dark');
});

test('il dettaglio mobile si apre solo con una selezione e restituisce il focus alla giornata', async t => {
  const mobile = new EventTarget();
  mobile.matches = true;
  const { element, localId, before, catalog } = await setupCalendarCreation(t, 'mobile-day-sheet', { mobile, secondary: true });
  const sheet = element('dayDetailSheet');
  sheet.getBoundingClientRect = () => ({ left: 0, right: 320, top: 400, bottom: 700 });
  const detail = element('dayDetail');
  const [date] = Object.keys(before.shifts);
  const today = calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate === date);
  assert.equal(detail.parent, sheet);
  assert.equal(sheet.open, false);
  today.focus();
  await today.dispatch('keydown', { key: 'Home' });
  assert.equal(sheet.open, false);
  await today.dispatch('click');
  assert.equal(sheet.open, true);
  assert.equal(document.activeElement, detail.querySelector('[data-close-day-detail]'));
  assert.equal(document.activeElement.getAttribute('aria-label'), 'Chiudi dettaglio');
  await detail.querySelector('[data-close-day-detail]').dispatch('click');
  assert.equal(sheet.open, false);
  assert.equal(document.activeElement, today);
  await today.dispatch('click');
  const inside = { clientX: 160, clientY: 450 };
  const outside = { clientX: 160, clientY: 300 };
  await sheet.dispatch('pointerdown', inside);
  await sheet.dispatch('click', inside);
  assert.equal(sheet.open, true);
  await sheet.dispatch('click', outside);
  assert.equal(sheet.open, true);
  await sheet.dispatch('pointerdown', outside);
  await sheet.dispatch('click', outside);
  assert.equal(sheet.open, false);
  assert.equal(document.activeElement, today);
  await today.dispatch('click');
  await sheet.dispatch('cancel');
  assert.equal(sheet.open, false);
  assert.equal(document.activeElement, today);

  await today.dispatch('click');
  const edit = detailEdit(element);
  edit.focus();
  mobile.matches = false;
  mobile.dispatchEvent(new Event('change'));
  assert.equal(sheet.open, false);
  assert.equal(detail.parent, element('dayDetailSlot'));
  assert.equal(document.activeElement, edit);
  await today.dispatch('click');
  assert.equal(sheet.open, false);
  mobile.matches = true;
  mobile.dispatchEvent(new Event('change'));
  assert.equal(sheet.open, false);
  await today.dispatch('click');
  await detailEdit(element).dispatch('click');
  assert.equal(sheet.open, false);
  assert.equal(element('editPanel').classList.contains('active'), true);
  await element('backEdit').dispatch('click');
  await element('cancelEdit').dispatch('click');
  assert.equal(document.activeElement.dataset.calendarDate, date);

  await document.activeElement.dispatch('click');
  const add = detail.querySelectorAll('[data-day-action]').find(control => control.dataset.dayAction === 'add');
  await add.dispatch('click');
  assert.equal(sheet.open, false);
  assert.equal(element('startDate').value, date);
  assert.equal(document.activeElement, element('startDate'));
  await element('cancelManual').dispatch('click');
  await document.activeElement.dispatch('click');
  await element('openConfig').dispatch('click');
  assert.equal(sheet.open, false);
  await element('openCalendar').dispatch('click');
  for (const id of ['calendar-b', localId]) {
    await catalog.open(id);
    assert.equal(sheet.open, false);
  }
  assert.deepEqual(await loadCalendarState(localId), before);
});

function enableDaySheetFrames(t, element, sheetId = 'dayDetailSheet') {
  const preference = new EventTarget();
  preference.matches = true;
  const hostEvents = new EventTarget();
  const matchMedia = window.matchMedia;
  window.matchMedia = query => query === '(prefers-reduced-motion: no-preference)' ? preference : matchMedia(query);
  window.addEventListener = hostEvents.addEventListener.bind(hostEvents);
  window.removeEventListener = hostEvents.removeEventListener.bind(hostEvents);
  let time = 0, id = 0;
  const frames = new Map();
  window.performance = { now: () => time };
  window.innerHeight = 800;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = id => frames.delete(id);
  const sheet = element(sheetId);
  sheet.getBoundingClientRect = () => ({ left: 0, right: 393, top: 350, bottom: 727, height: 377 });
  sheet.style.setProperty = (name, value) => { sheet.style[name] = value; };
  sheet.style.removeProperty = name => { delete sheet.style[name]; };
  t.after(() => hostEvents.dispatchEvent(new Event('pagehide')));
  return { frames, preference, tick(value) { time = value; const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time)); } };
}

test('sheet animata: X, Esc e backdrop completano la chiusura con focus sulla giornata', async t => {
  const mobile = new EventTarget();
  mobile.matches = true;
  const { element, prepared, localId, before } = await setupCalendarCreation(t, 'animated-day-dismiss', {
    mobile, prepare: element => enableDaySheetFrames(t, element)
  });
  const sheet = element('dayDetailSheet');
  const day = calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate === Object.keys(before.shifts)[0]);
  for (const [index, action] of ['button', 'escape', 'backdrop'].entries()) {
    await day.dispatch('click');
    assert.equal(sheet.open, true);
    assert.equal(prepared.frames.size, 1);
    assert.equal(document.activeElement, element('dayDetail').querySelector('[data-close-day-detail]'));
    prepared.tick(index * 2000 + 80);
    if (action === 'button') await element('dayDetail').querySelector('[data-close-day-detail]').dispatch('click');
    if (action === 'escape') await sheet.dispatch('cancel');
    if (action === 'backdrop') {
      await sheet.dispatch('pointerdown', { clientX: 100, clientY: 200 });
      await sheet.dispatch('click', { clientX: 100, clientY: 200 });
    }
    assert.equal(sheet.open, true);
    prepared.tick((index + 1) * 2000);
    assert.equal(sheet.open, false);
    assert.equal(document.activeElement, day);
    assert.equal(prepared.frames.size, 0);
    assert.equal(sheet.style.transform, undefined);
  }
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('azioni calendario mobile: profilo sheet, Esc/backdrop animati e azione ICS immediata', async t => {
  const mobile = new EventTarget(); mobile.matches = true;
  const { element, prepared } = await setupCalendarCreation(t, 'toolbar-sheet-motion', {
    mobile, prepare: element => enableDaySheetFrames(t, element, 'calendarActionsSheet')
  });
  const toggle = element('calendarActionsToggle'), sheet = element('calendarActionsSheet');
  await toggle.dispatch('click');
  assert.equal(sheet.open, true);
  assert.equal(prepared.frames.size, 1);
  await sheet.dispatch('cancel');
  assert.equal(sheet.open, true);
  prepared.tick(2000);
  assert.equal(sheet.open, false);
  assert.equal(document.activeElement, toggle);
  await toggle.dispatch('click');
  await sheet.dispatch('pointerdown', { clientX: 100, clientY: 200 });
  await sheet.dispatch('click', { clientX: 100, clientY: 200 });
  prepared.tick(4000);
  assert.equal(sheet.open, false);
  await toggle.dispatch('click');
  await element('openShare').dispatch('click');
  assert.equal(sheet.open, false);
  assert.equal(prepared.frames.size, 0);
  assert.equal(element('shareDialog').open, true);
});

test('sheet animata: riapertura, Aggiungi e Modifica interrompono il ciclo senza attendere la molla', async t => {
  const mobile = new EventTarget();
  mobile.matches = true;
  const { element, prepared, localId, before } = await setupCalendarCreation(t, 'animated-day-editor', {
    mobile, prepare: element => enableDaySheetFrames(t, element)
  });
  const sheet = element('dayDetailSheet');
  const day = () => calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate === Object.keys(before.shifts)[0]);
  await day().dispatch('click');
  prepared.tick(80);
  await sheet.dispatch('cancel');
  prepared.tick(100);
  await day().dispatch('click');
  prepared.tick(1500);
  assert.equal(sheet.open, true);
  assert.equal(prepared.frames.size, 0);
  await detailEdit(element).dispatch('click');
  assert.equal(sheet.open, false);
  assert.equal(element('editPanel').classList.contains('active'), true);
  await element('backEdit').dispatch('click');
  await element('cancelEdit').dispatch('click');
  await day().dispatch('click');
  assert.equal(prepared.frames.size, 1);
  await element('dayDetail').querySelectorAll('[data-day-action]').find(button => button.dataset.dayAction === 'add').dispatch('click');
  assert.equal(sheet.open, false);
  assert.equal(prepared.frames.size, 0);
  assert.equal(document.activeElement, element('startDate'));
  assert.deepEqual(await loadCalendarState(localId), before);
});

for (const action of ['add', 'edit']) {
  test(`sheet animata: ${action} durante l’uscita apre subito l’editor e invalida la vecchia chiusura`, async t => {
    const mobile = new EventTarget();
    mobile.matches = true;
    const { element, prepared, localId, before } = await setupCalendarCreation(t, `day-exit-${action}`, {
      mobile, prepare: element => enableDaySheetFrames(t, element)
    });
    const date = Object.keys(before.shifts)[0];
    const day = calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate === date);
    const sheet = element('dayDetailSheet');
    await day.dispatch('click');
    prepared.tick(80);
    await sheet.dispatch('cancel');
    prepared.tick(100);
    assert.equal(sheet.open, true);
    const control = element('dayDetail').querySelectorAll('[data-day-action]').find(button => button.dataset.dayAction === action);
    await control.dispatch('click');
    assert.equal(sheet.open, false);
    assert.equal(prepared.frames.size, 0);
    assert.equal(sheet.style.transform, undefined);
    const expectedPanel = action === 'add' ? 'manualPanel' : 'editPanel';
    assert.equal(element(expectedPanel).classList.contains('active'), true);
    const focus = document.activeElement;
    prepared.tick(2000);
    assert.equal(element(expectedPanel).classList.contains('active'), true);
    assert.equal(document.activeElement, focus);
    assert.deepEqual(await loadCalendarState(localId), before);
  });
}

test('sheet animata: breakpoint, movimento ridotto e altra modale preservano destinazione del focus', async t => {
  const mobile = new EventTarget();
  mobile.matches = true;
  const { element, prepared } = await setupCalendarCreation(t, 'animated-day-accessibility', {
    mobile, prepare: element => enableDaySheetFrames(t, element)
  });
  const sheet = element('dayDetailSheet');
  const day = () => calendarDayButtons(element('calendar')).find(day => day.getAttribute('tabindex') === '0');
  await day().dispatch('click');
  const edit = detailEdit(element);
  edit.focus();
  mobile.matches = false;
  mobile.dispatchEvent(new Event('change'));
  assert.equal(sheet.open, false);
  assert.equal(prepared.frames.size, 0);
  assert.equal(element('dayDetail').parent, element('dayDetailSlot'));
  assert.equal(document.activeElement, edit);
  mobile.matches = true;
  mobile.dispatchEvent(new Event('change'));
  await day().dispatch('click');
  await sheet.dispatch('cancel');
  element('shareDialog').showModal();
  const priorityFocus = element('shareDialog');
  priorityFocus.focus();
  prepared.tick(2000);
  assert.equal(sheet.open, false);
  assert.equal(document.activeElement, priorityFocus);
  await element('shareDialog').close();
  prepared.preference.matches = false;
  prepared.preference.dispatchEvent(new Event('change'));
  await day().dispatch('click');
  assert.equal(prepared.frames.size, 0);
  await sheet.dispatch('cancel');
  assert.equal(sheet.open, false);
  assert.equal(document.activeElement, day());
});

test('i comandi del dettaglio aprono i tre turni per ID e condividono l’inserimento con il FAB', async t => {
  const nextDay = parseKey(createInitialState().selectedKey);
  nextDay.setDate(nextDay.getDate() + 1);
  const entries = [
    { id: 'first', typeId: 'M2', kind: 'timed', startTime: '06:00', endTime: '10:00' },
    { id: 'second', typeId: 'M2', kind: 'timed', startTime: '12:00', endTime: '16:00' },
    { id: 'third', typeId: 'M2', kind: 'timed', startTime: '22:00', endTime: '02:00', endDate: keyOf(nextDay) }
  ];
  const { element, catalog, localId, before } = await setupCalendarCreation(t, 'detail-actions', { secondary: true, entries });
  const [date] = Object.keys(before.shifts);
  const buttons = () => element('dayDetail').querySelectorAll('[data-day-action]');
  const edit = id => buttons().find(button => button.dataset.shiftId === id);
  const add = () => buttons().find(button => button.dataset.dayAction === 'add');
  const stale = edit('second');
  for (const id of ['calendar-b', localId]) {
    await catalog.open(id);
  }
  await stale.dispatch('click');
  assert.equal(element('calendarPanel').classList.contains('active'), true);
  assert.equal(buttons().filter(button => button.dataset.dayAction === 'edit').length, 3);
  for (const entry of entries) {
    const command = edit(entry.id);
    assert.match(command.attributes.get('aria-label'), new RegExp(entry.startTime));
    await command.dispatch('click');
    assert.equal(element('editPanel').classList.contains('active'), true);
    assert.equal(element('editStartTime').value, entry.startTime);
    assert.equal(element('editEndTime').value, entry.endTime);
    await element('backEdit').dispatch('click');
    await element('cancelEdit').dispatch('click');
    assert.notEqual(edit(entry.id), command);
    assert.equal(document.activeElement, edit(entry.id));
  }
  for (const action of [add]) {
    await action().dispatch('click');
    assert.equal(element('startDate').value, date);
    assert.equal(document.activeElement, element('startDate'));
    await element('cancelManual').dispatch('click');
    assert.equal(document.activeElement, action());
  }
  const empty = calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate !== date);
  await empty.dispatch('click');
  assert.equal(buttons().length, 1);
  await add().dispatch('click');
  assert.equal(element('startDate').value, empty.dataset.calendarDate);
  assert.doesNotMatch(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /id="openEdit"/);
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('l’ingresso contestuale apre il pannello esistente soltanto dal giorno selezionato', async t => {
  const scenario = 'open-shift-from-calendar';
  const { element, localId, before, modal, actions, waitForDialog } = await setupCalendarCreation(t, scenario);
  const { openShiftFromCalendar } = await import(`../src/app.js?create-calendar=${scenario}`);
  const [date] = Object.keys(before.shifts);
  assert.equal(await openShiftFromCalendar('2030-01-01', 'existing'), false);
  const invalid = openShiftFromCalendar(date, 'unknown');
  await waitForDialog('Turno non disponibile');
  assert.equal(await openShiftFromCalendar(date, 'existing'), false);
  await actions.children[0].dispatch('click');
  assert.equal(await invalid, false);
  assert.equal(element('calendarPanel').classList.contains('active'), true);
  assert.equal(await openShiftFromCalendar(date, 'existing'), true);
  assert.equal(element('editPanel').classList.contains('active'), true);
  assert.equal(document.activeElement, element('editTimedEntries').children[0]);
  assert.equal(await openShiftFromCalendar(date, 'existing'), false);
  assert.equal(modal.open, false);
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('il selettore delle viste offre mese, settimana ed elenco', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /name="calendarView" value="month" checked/);
  assert.match(html, /name="calendarView" value="week"><span>Settimana/);
  assert.match(html, /name="calendarView" value="list"><span>Elenco/);
});

for (const mobileMode of [false, true]) {
  test(`azioni calendario aprono la condivisione senza sovrapposizioni (${mobileMode ? 'mobile' : 'desktop'})`, async t => {
    const mobile = new EventTarget();
    mobile.matches = mobileMode;
    const ui = await setupCalendarCreation(t, `toolbar-${mobileMode}`, { mobile });
    const toggle = ui.element('calendarActionsToggle');
    toggle.parent = ui.element('calendarActionsSlot');
    const content = ui.element('calendarActionsContent');
    const sheet = ui.element('calendarActionsSheet');
    const share = ui.element('shareDialog');
    const snapshot = await loadCalendarState(ui.localId);
    await toggle.dispatch('click');
    assert.equal(toggle.attributes.get('aria-expanded'), 'true');
    assert.equal(content.hidden, false);
    assert.equal(sheet.open, mobileMode);
    assert.equal(document.activeElement, ui.element('openShare'));
    if (mobileMode) await ui.element('calendarActionsClose').dispatch('click');
    else await toggle.dispatch('click');
    assert.equal(toggle.attributes.get('aria-expanded'), 'false');
    assert.equal(content.hidden, true);
    assert.equal(document.activeElement, toggle);
    await toggle.dispatch('click');
    await ui.element('openShare').dispatch('click');
    assert.equal(content.hidden, true);
    assert.equal(sheet.open, false);
    assert.equal(share.open, true);
    assert.equal(toggle.attributes.get('aria-expanded'), 'false');
    await ui.element('shareClose').dispatch('click');
    assert.equal(share.open, false);
    assert.equal(document.activeElement, toggle);
    assert.deepEqual(await loadCalendarState(ui.localId), snapshot);
  });
}

test('la settimana va da lunedì a domenica anche attraverso mesi, anni e giorni bisestili', async () => {
  const { weekDates } = await import('../src/components/calendar.js');
  assert.deepEqual(weekDates('2026-12-15'), [
    '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'
  ]);
  assert.deepEqual([weekDates('2027-01-01')[0], weekDates('2027-01-01')[6]], ['2026-12-28', '2027-01-03']);
  assert.deepEqual([weekDates('2024-02-29')[0], weekDates('2024-02-29')[6]], ['2024-02-26', '2024-03-03']);
});

for (const [view, control] of [['month', 'calendarViewMonth'], ['week', 'calendarViewWeek'], ['list', 'calendarViewList']]) {
  test(`inserimento, modifica ed eliminazione conservano la vista ${view}`, { timeout: 5000 }, async t => {
    const ui = await setupCalendarCreation(t, `integrated-${view}`, { entries: [] });
    const selected = createInitialState().selectedKey;
    const snapshot = await loadCalendarState(ui.localId);
    const radio = ui.element(control);
    radio.checked = true;
    await radio.dispatch('change');
    assert.deepEqual(await loadCalendarState(ui.localId), snapshot);

    if (view === 'list') await ui.element('calendar').children[1].dispatch('click');
    else await detailAdd(ui.element).dispatch('click');
    assert.equal(ui.element('manualPanel').classList.contains('active'), true);
    assert.equal(ui.element('startDate').value, selected);
    await ui.element('startManual').dispatch('click');
    await ui.element('manualChoices').children[0].dispatch('click');
    const saving = ui.element('finishManual').dispatch('click');
    await ui.waitForDialog('Salvare i turni?');
    await ui.actions.children[1].dispatch('click');
    await saving;
    await ui.element('returnCalendarBtn').dispatch('click');
    assert.match(ui.element('dayDetail').innerHTML, /Intera giornata/);
    assert.equal((await loadCalendarState(ui.localId)).shifts[selected].length, 1);
    assert.equal(ui.element('calendar').attributes.get('role'), view === 'month' ? 'grid' : 'list');

    await detailEdit(ui.element).dispatch('click');
    await ui.element('editChoices').children[1].dispatch('click');
    await ui.element('saveEdit').dispatch('click');
    await ui.element('returnAfterEdit').dispatch('click');
    assert.equal((await loadCalendarState(ui.localId)).shifts[selected][0].typeId, 'M4');
    assert.equal(ui.element('calendar').attributes.get('role'), view === 'month' ? 'grid' : 'list');

    await detailEdit(ui.element).dispatch('click');
    const deleting = ui.element('deleteSelectedShift').dispatch('click');
    await ui.waitForDialog('Conferma eliminazione turno');
    await ui.actions.children[1].dispatch('click');
    await ui.waitForDialog('Turno eliminato');
    await ui.actions.children[0].dispatch('click');
    await deleting;
    assert.equal((await loadCalendarState(ui.localId)).shifts[selected], undefined);
    assert.match(ui.element('dayDetail').innerHTML, /Nessun turno/);
    if (view === 'list') assert.equal(ui.element('calendar').children[1].dataset.emptyAdd, '');
    else assert.equal(ui.element('calendar').attributes.get('role'), view === 'month' ? 'grid' : 'list');
  });
}

test('il cambio calendario aggiorna le tre viste conservando la data e i dati indipendenti', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'integrated-calendar-views', { secondary: true });
  const date = createInitialState().selectedKey;
  const old = await loadCalendarState(ui.localId);
  const other = await loadCalendarState('calendar-b');
  const types = other.shiftTypes.map(type => type.id === 'M2' ? { ...type, description: 'Turno calendario B' } : type);
  assert.equal((await saveCalendarState('calendar-b', { shifts: other.shifts, shiftTypes: types }, other.revision)).ok, true);
  const updated = await loadCalendarState('calendar-b');
  for (const [view, control] of [['month', 'calendarViewMonth'], ['week', 'calendarViewWeek'], ['list', 'calendarViewList']]) {
    const radio = ui.element(control);
    radio.checked = true;
    await radio.dispatch('change');
    assert.deepEqual(await loadCalendarState(ui.localId), old);
    await ui.catalog.open('calendar-b');
    assert.match(ui.element('dayDetail').innerHTML, /Turno calendario B/);
    assert.equal(ui.element('calendar').attributes.get('role'), view === 'month' ? 'grid' : 'list');
    const days = view === 'month' ? calendarDayButtons(ui.element('calendar'))
      : ui.element('calendar').children.map(item => item.children[0]);
    assert.ok(days.some(day => day.dataset.calendarDate === date));
    await ui.catalog.open(ui.localId);
    assert.doesNotMatch(ui.element('dayDetail').innerHTML, /Turno calendario B/);
    assert.deepEqual(await loadCalendarState('calendar-b'), updated);
  }
});

for (const [view, control] of [['month', 'calendarViewMonth'], ['week', 'calendarViewWeek'], ['list', 'calendarViewList']]) {
  test(`il riallineamento conserva vista e bozza in modalità ${view}`, { timeout: 5000 }, async t => {
    const ui = await setupCalendarCreation(t, `integrated-conflict-${view}`, { entries: [] });
    const radio = ui.element(control);
    radio.checked = true;
    await radio.dispatch('change');
    const latest = await loadCalendarState(ui.localId);
    assert.equal((await saveCalendarState(ui.localId, latest, latest.revision)).ok, true);
    if (view === 'list') await ui.element('calendar').children[1].dispatch('click');
    else await detailAdd(ui.element).dispatch('click');
    await ui.element('startManual').dispatch('click');
    await ui.element('manualChoices').children[0].dispatch('click');
    const saving = ui.element('finishManual').dispatch('click');
    await ui.waitForDialog('Salvare i turni?');
    await ui.actions.children[1].dispatch('click');
    await ui.waitForDialog('Il calendario è stato aggiornato');
    await ui.actions.children[1].dispatch('click');
    await ui.waitForDialog('Versione più recente caricata');
    await ui.actions.children[0].dispatch('click');
    await saving;
    assert.equal(ui.element('manualDayEntries').children.length, 1);
    assert.equal(ui.element('manualPanel').classList.contains('active'), true);
    assert.equal(ui.element('calendar').attributes.get('role'), view === 'month' ? 'grid' : view === 'week' ? 'list' : 'group');
    assert.deepEqual((await loadCalendarState(ui.localId)).shifts, {});
  });
}

for (const view of ['week', 'list']) {
  test(`${view}: il nome nativo include data, turni e orari senza etichetta sostitutiva`, async t => {
    const { element } = await setupCalendarCreation(t, `accessible-${view}`);
    const { renderCalendarView } = await import('../src/components/calendar.js');
    const state = {
      calendarView: view, selectedKey: '2026-12-15', shownYear: 2026, shownMonth: 11,
      shiftTypes: [{ id: 'N', code: 'N', description: 'Notte', color: '#888888' }],
      shifts: { '2026-12-15': [
        { kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' },
        { kind: 'all-day', typeId: 'missing' }
      ] }
    };
    const before = structuredClone(state);
    renderCalendarView(state);
    const button = element('calendar').children.map(row => row.children[0]).find(day => day.dataset.calendarDate === state.selectedKey);
    assert.equal(button.getAttribute('aria-label'), null);
    const text = node => [node.textContent || '', ...node.children.map(text)].join(' ');
    const name = text(button);
    for (const info of [/15 dicembre/, /Notte/, /22:00–06:00/, /16 dicembre/, /Tipologia non disponibile/, /Intera giornata/]) assert.match(name, info);
    assert.equal((name.match(/15 dicembre/g) || []).length, 1);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(state, before);
  });
}

test('mese: il turno con tipologia assente conserva badge, orario e dati', async t => {
  const { element } = await setupCalendarCreation(t, 'missing-month-type');
  const { renderCalendarView } = await import('../src/components/calendar.js');
  const state = {
    calendarView: 'month', selectedKey: '2026-12-15', shownYear: 2026, shownMonth: 11, shiftTypes: [],
    shifts: { '2026-12-15': [
      { kind: 'all-day', typeId: 'missing' },
      { kind: 'timed', typeId: 'old', startTime: '22:00', endTime: '06:00' }
    ] }
  };
  const before = structuredClone(state);
  renderCalendarView(state);
  const button = calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate === state.selectedKey);
  const badges = button.children.filter(child => child.className === 'shift-label');
  assert.deepEqual(badges.map(badge => badge.textContent), ['mis', 'old']);
  assert.match(badges[0].title, /missing.*Tipologia non disponibile/);
  assert.match(badges[1].title, /Tipologia non disponibile.*22:00-06:00/);
  assert.ok(badges.every(badge => !badge.style.background));
  assert.match(button.getAttribute('aria-label'), /2 turni/);
  assert.deepEqual(state, before);
});

for (const mode of ['light', 'dark', 'system']) {
  test(`tema ${mode}: metadati coerenti con preferenza e cambi del sistema`, async t => {
    const system = new EventTarget();
    system.matches = true;
    const storage = new FakeLocalStorage(mode === 'system' ? {} : { gloriaCalendarTheme: mode });
    const element = installBrowser(t, new FakeIndexedDB(), undefined, storage, system);
    await import(`../src/app.js?theme-993=${mode}`);
    await waitFor(() => !element('openSettings').disabled);
    const meta = document.querySelector('meta[name="theme-color"]');
    const assertTheme = dark => {
      assert.equal(document.documentElement.dataset.theme, dark ? 'dark' : 'light');
      assert.equal(meta.getAttribute('content'), dark ? '#15111b' : '#f6f1fa');
    };
    assertTheme(mode !== 'light');
    system.matches = false;
    system.dispatchEvent(new Event('change'));
    assertTheme(mode === 'dark');
    element('theme-light').checked = true;
    await element('theme-light').dispatch('change');
    assertTheme(false);
    element('theme-dark').checked = true;
    await element('theme-dark').dispatch('change');
    assertTheme(true);
    element('theme-system').checked = true;
    await element('theme-system').dispatch('change');
    assertTheme(false);
    system.matches = true;
    system.dispatchEvent(new Event('change'));
    assertTheme(true);
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
    assert.match(html, /name="theme-color" content="#f6f1fa"/);
    assert.equal(manifest.theme_color, '#f6f1fa');
    assert.equal(manifest.background_color, '#f6f1fa');
  });
}

test('elenco ordina i turni senza modificare lo snapshot e offre inserimento nel mese vuoto', async t => {
  // January 2027 must be a non-current month for this first-day assertion.
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 15, 12).getTime() });
  const { element } = await setupCalendarCreation(t, 'monthly-list');
  const { renderCalendarView, changeMonth } = await import('../src/components/calendar.js');
  const state = {
    calendarView: 'list', selectedKey: '2026-12-15', shownYear: 2026, shownMonth: 11,
    shifts: {
      '2026-12-20': [{ id: 'later', kind: 'all-day', typeId: 'old' }],
      '2026-12-15': [
        { id: 'late', kind: 'timed', typeId: 'old', startTime: '22:00', endTime: '06:00' },
        { id: 'first', kind: 'timed', typeId: 'missing', startTime: '07:00', endTime: '08:00' },
        { id: 'second', kind: 'timed', typeId: 'old', startTime: '07:00', endTime: '09:00' },
        { id: 'whole', kind: 'all-day', typeId: 'old' }
      ],
      '2027-01-02': []
    },
    shiftTypes: [{ id: 'old', code: 'N', description: 'Notte', color: '#888888', archived: true }]
  };
  const before = structuredClone(state.shifts);
  renderCalendarView(state);
  assert.equal(element('monthTitle').textContent, 'Dicembre 2026');
  const days = element('calendar').children.map(item => item.children[0]);
  assert.deepEqual(days.map(day => day.dataset.calendarDate), ['2026-12-15', '2026-12-20']);
  const rows = days[0].children.slice(1);
  assert.deepEqual(rows.map(row => row.children[2].textContent.split(' · ')[0]), [
    'Intera giornata', '07:00–08:00', '07:00–09:00', '22:00–06:00'
  ]);
  assert.match(rows[1].children[1].textContent, /non disponibile/);
  assert.match(rows[2].children[1].textContent, /archiviata/);
  assert.match(rows[3].children[2].textContent, /16 dicembre/);
  changeMonth(state, 1);
  assert.equal(state.selectedKey, '2027-01-01');
  assert.equal(element('calendar').children[1].dataset.emptyAdd, '');
  assert.deepEqual(state.shifts, before);
});

for (const view of ['month', 'list']) {
test(`periodi: ${view} entrando nel mese corrente seleziona oggi, non il primo giorno`, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 2, 12).getTime() });
  const { element } = await setupCalendarCreation(t, `current-month-${view}`);
  const { renderCalendarView, changeMonth } = await import('../src/components/calendar.js');
  const state = {
    calendarView: view, selectedKey: '2026-12-15', shownYear: 2026, shownMonth: 11,
    shifts: {}, shiftTypes: createDefaultShiftTypes()
  };
  renderCalendarView(state);
  if (view === 'month') calendarDayButtons(element('calendar')).find(day => day.dataset.calendarDate === state.selectedKey).focus();
  else element('next').focus();
  changeMonth(state, 1);
  assert.equal(state.selectedKey, '2027-01-02');
  assert.equal(state.shownYear, 2027); assert.equal(state.shownMonth, 0);
  if (view === 'month') assert.equal(document.activeElement.dataset.calendarDate, '2027-01-02');
  else {
    assert.equal(element('calendar').children[1].dataset.calendarDate, '2027-01-02');
    assert.equal(document.activeElement, element('next'));
  }
  assert.deepEqual(state.shifts, {});
});
}

test('la vista settimanale mostra i turni e naviga senza modificare lo snapshot', async t => {
  const { element } = await setupCalendarCreation(t, 'weekly-render');
  const { renderCalendarView, changeMonth } = await import('../src/components/calendar.js');
  const state = {
    calendarView: 'week', selectedKey: '2026-12-15', shownYear: 2026, shownMonth: 11,
    shifts: { '2026-12-15': [
      { id: 'one', kind: 'timed', typeId: 'old', startTime: '22:00', endTime: '06:00' },
      { id: 'two', kind: 'all-day', typeId: 'missing' }
    ] },
    shiftTypes: [{ id: 'old', code: 'N', description: 'Notte', color: '#888888', archived: true }]
  };
  const snapshot = structuredClone(state.shifts);
  renderCalendarView(state);
  assert.equal(element('calendar').children.length, 7);
  assert.equal(element('monthTitle').textContent, '14–20 dicembre 2026');
  const day = element('calendar').children[1].children[0];
  assert.equal(day.dataset.calendarDate, '2026-12-15');
  assert.equal(day.attributes.get('aria-pressed'), 'true');
  assert.match(day.children[1].children[1].textContent, /archiviata/);
  assert.match(day.children[1].children[2].textContent, /06:00.*16 dicembre/);
  assert.match(day.children[2].children[1].textContent, /non disponibile/);
  changeMonth(state, 1);
  assert.equal(state.selectedKey, '2026-12-22');
  changeMonth(state, -1);
  assert.equal(state.selectedKey, '2026-12-15');
  assert.deepEqual(state.shifts, snapshot);
});

test('il dettaglio conserva identità, orari e tipologie storiche dei singoli turni', async t => {
  const { element, localId, before } = await setupCalendarCreation(t, 'day-detail');
  const { renderCalendarView } = await import('../src/components/calendar.js');
  const oldType = { id: 'old', code: 'N', description: 'Descrizione storica', color: '#888888', archived: true };
  const longDescription = 'Descrizione estesa '.repeat(16).trim();
  const state = {
    shownYear: 2026, shownMonth: 11, selectedKey: '2026-12-14',
    shiftTypes: [oldType, { id: 'current', code: 'N', description: longDescription, color: '#222222' }],
    shifts: {
      '2026-12-14': [
        { id: 'storico', kind: 'all-day', typeId: 'old' },
        { id: 'orario', kind: 'timed', typeId: 'current', startTime: '07:00', endTime: '13:00' },
        { id: 'notte', kind: 'timed', typeId: 'old', startTime: '22:00', endTime: '06:00' },
        { id: 'mancante"', kind: 'timed', typeId: 'missing', startTime: '23:30', endTime: '01:15', endDate: '2026-12-15' }
      ],
      '2026-12-16': [{ id: 'giorno', kind: 'all-day', typeId: 'current' }]
    }
  };
  const snapshot = structuredClone(state.shifts);
  const readDetail = () => element('dayDetail').innerHTML;
  state.calendarView = 'month';
  renderCalendarView(state);
  assert.equal(state.selectedKey, '2026-12-14');
  assert.match(readDetail(), /<time datetime="2026-12-14">lunedì 14 dicembre 2026/);
  assert.match(readDetail(), /4 turni/);
  assert.equal((readDetail().match(/<li\b/g) ?? []).length, 4);
  assert.equal((readDetail().match(/data-day-action="add"/g) ?? []).length, 1);
  assert.match(readDetail(), /class="day-detail-actions"><button[^>]*data-day-action="add"/);
  assert.match(readDetail(), /data-shift-id="storico"[\s\S]*?background:#888888[\s\S]*?Descrizione storica[\s\S]*?Intera giornata/);
  assert.ok(readDetail().includes(longDescription));
  assert.match(readDetail(), /07:00–13:00<\/p>/);
  assert.match(readDetail(), /22:00–06:00 · Termina il <time datetime="2026-12-15">/);
  assert.match(readDetail(), /data-shift-id="mancante&quot;"[\s\S]*?Tipologia non disponibile[\s\S]*?23:30–01:15 · Termina il/);
  assert.equal(element('dayDetail').children.filter(button => button.dataset.dayAction === 'edit').length, 3);
  assert.match(readDetail(), /Modifica non disponibile/);

  const days = calendarDayButtons(element('calendar'));
  const busyDay = days[13];
  assert.deepEqual(
    busyDay.children.filter(child => child.className === 'shift-label').map(child => child.title),
    ['N', 'N 07:00-13:00']
  );
  assert.equal(busyDay.children.find(child => child.className === 'day-more').textContent, '+2');
  assert.match(busyDay.attributes.get('aria-label'), /4 turni/);
  assert.equal(days[15].children.some(child => child.className === 'day-more'), false);
  await days[14].dispatch('click');
  assert.equal(document.activeElement, days[14]);
  assert.match(readDetail(), /Nessun turno inserito per questa giornata/);
  assert.equal((readDetail().match(/data-day-action="add"/g) ?? []).length, 1);
  assert.doesNotMatch(readDetail(), /<ul\b/);
  await days[15].dispatch('click');
  assert.match(readDetail(), /1 turno/);
  assert.match(readDetail(), /data-shift-id="giorno"[\s\S]*?background:#222222/);
  assert.deepEqual(state.shifts, snapshot);
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('la griglia mantiene selezione e focus distinti e aggiorna solo il dettaglio', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 15, 12).getTime() });
  const { element, localId, before } = await setupCalendarCreation(t, 'grid-keyboard');
  const { renderCalendar, changeMonth } = await import('../src/components/calendar.js');
  const state = {
    shownYear: 2026, shownMonth: 11, selectedKey: '2026-12-01',
    shiftTypes: createDefaultShiftTypes(),
    shifts: { '2026-12-12': [{ id: 'shift', kind: 'all-day', typeId: 'M2' }] }
  };
  const grid = element('calendar');
  renderCalendar(state);
  const rows = [...grid.children];
  const buttons = () => calendarDayButtons(grid);
  const days = buttons();
  const stop = () => buttons().filter(button => button.attributes.get('tabindex') === '0');
  assert.ok(rows.every(row => row.attributes.get('role') === 'row'));
  assert.ok(rows[0].children.every(cell => cell.attributes.get('role') === 'columnheader'));
  assert.equal(days[0].parent.attributes.get('role'), 'gridcell');
  assert.deepEqual(stop(), [days[0]]);
  days[0].focus();
  for (const [key, index] of [['ArrowLeft', 0], ['Home', 0], ['ArrowRight', 1], ['ArrowDown', 8],
    ['ArrowUp', 1], ['End', 5], ['ArrowLeft', 4]]) {
    assert.equal((await document.activeElement.dispatch('keydown', { key })).prevented, true);
    assert.equal(document.activeElement, days[index]);
    assert.deepEqual(stop(), [days[index]]);
    assert.equal(state.selectedKey, '2026-12-01');
  }
  assert.equal((await document.activeElement.dispatch('keydown', { key: 'Tab' })).prevented, false);
  assert.equal((await document.activeElement.dispatch('keydown', { key: 'ArrowDown', ctrlKey: true })).prevented, false);
  await days[11].dispatch('click');
  assert.equal(state.selectedKey, '2026-12-12');
  assert.equal(document.activeElement, days[11]);
  assert.deepEqual(stop(), [days[11]]);
  assert.equal(days[11].parent.attributes.get('aria-selected'), 'true');
  assert.equal(days[0].parent.attributes.get('aria-selected'), 'false');
  assert.match(days[11].attributes.get('aria-label'), /sabato 12 dicembre 2026, 1 turno/);
  assert.match(element('dayDetail').innerHTML, /12 dicembre 2026/);
  assert.ok(rows.every((row, index) => grid.children[index] === row));

  await days[30].dispatch('click');
  for (const key of ['ArrowRight', 'ArrowDown', 'End']) await days[30].dispatch('keydown', { key });
  assert.equal(document.activeElement, days[30]);
  await days[30].dispatch('keydown', { key: 'ArrowLeft' });
  renderCalendar(state);
  assert.equal(document.activeElement.dataset.calendarDate, '2026-12-30');
  assert.deepEqual(stop(), [document.activeElement]);
  changeMonth(state, 1);
  assert.equal(document.activeElement.dataset.calendarDate, '2027-01-01');
  const external = element('prev');
  external.focus();
  changeMonth(state, -1);
  assert.equal(document.activeElement, external);
  assert.equal(stop().length, 1);
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('Apri dalle Impostazioni aggiorna il nome nell’intestazione e torna al calendario', async t => {
  const { element, catalog, localId, before } = await setupCalendarCreation(t, 'settings-open', { secondary: true });
  assert.equal(element('activeCalendarName').textContent, 'Lavoro');
  await element('openSettings').dispatch('click');
  assert.equal(element('settingsPanel').classList.contains('active'), true);
  await catalog.open('calendar-b');
  assert.equal(element('activeCalendarName').textContent, 'Personale');
  assert.equal(element('calendarPanel').classList.contains('active'), true);
  assert.equal(catalog.activeId, 'calendar-b');
  assert.equal(document.activeElement, element('activeCalendarName'));
  await element('openConfig').dispatch('click');
  assert.equal(document.activeElement, element('configTitle'));
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('Tipologie apre il modulo quando il calendario non contiene tipologie', async t => {
  const { element, catalog } = await setupCalendarCreation(t, 'empty-types', {
    extraCalendar: { id: 'empty-types', name: 'Senza tipologie' }
  });
  await element('openSettings').dispatch('click');
  await catalog.open('empty-types');
  await element('openConfig').dispatch('click');
  assert.equal(document.activeElement, element('typeCode'));
});

test('il dettaglio apre il flusso esistente sulla data selezionata senza scrivere dati', async t => {
  const { element, before, localId, modal } = await setupCalendarCreation(t, 'calendar-detail-add');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="(?:openManual|calendarSelect|newCalendarButton)"/);
  const writes = t.mock.method(localStorage, 'setItem');
  const day = calendarDayButtons(element('calendar')).find(button => button.dataset.calendarDate.endsWith('-12'));
  await day.dispatch('click');
  const addButton = detailAdd(element);
  await addButton.dispatch('click');
  assert.equal(element('manualPanel').classList.contains('active'), true);
  assert.equal(element('startDate').value.slice(-2), '12');
  assert.equal(document.activeElement, element('startDate'));
  await element('cancelManual').dispatch('click');
  assert.equal(document.activeElement, detailAdd(element));
  for (const [control, panel] of [['openConfig', 'configPanel'], ['openSettings', 'settingsPanel']]) {
    await element(control).dispatch('click');
    await addButton.dispatch('click');
    assert.equal(element(panel).classList.contains('active'), true);
    assert.equal(modal.open, false);
    await element('openCalendar').dispatch('click');
  }
  assert.equal(element('dayDetail').listeners.get('click').length, 1);
  assert.equal(writes.mock.callCount(), 0);
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('espandere la navigazione conserva la bozza, i listener e lo snapshot', async t => {
  const { element, before, localId, modal, actions, waitForDialog } = await setupCalendarCreation(t, 'adaptive-navigation');
  const toggle = element('toggleNavigation');
  const nav = element('mainNavigation');
  const writes = t.mock.method(localStorage, 'setItem');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/<nav\b/g) ?? []).length, 1);
  assert.match(html, /id="toggleNavigation"[^>]+aria-expanded="false"/);
  assert.equal(nav.dataset.expanded, undefined);
  await element('openConfig').dispatch('click');
  element('typeDescription').value = 'Bozza';
  const listeners = element('saveType').listeners.get('click');
  for (const expanded of ['true', 'false']) {
    await toggle.dispatch('click');
    assert.equal(nav.dataset.expanded, expanded);
    assert.equal(toggle.attributes.get('aria-expanded'), expanded);
    assert.equal(element('openSettings').attributes.get('aria-current'), 'page');
    assert.equal(element('typeDescription').value, 'Bozza');
    assert.strictEqual(element('saveType').listeners.get('click'), listeners);
  }
  const leaving = element('openCalendar').dispatch('click');
  await waitForDialog('Uscire senza salvare?');
  assert.equal(toggle.disabled, true);
  await toggle.dispatch('click', { skipCapture: true });
  assert.equal(nav.dataset.expanded, 'false');
  await modal.dispatch('cancel');
  await leaving;
  assert.equal(element('typeDescription').value, 'Bozza');
  const discard = element('openCalendar').dispatch('click');
  await waitForDialog('Uscire senza salvare?');
  await actions.children[1].dispatch('click');
  await discard;
  assert.equal(element('openCalendar').attributes.get('aria-current'), 'page');
  assert.equal(writes.mock.callCount(), 0);
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('le destinazioni proteggono la bozza delle tipologie e riutilizzano la preferenza del tema', { timeout: 5000 }, async t => {
  const { element, modal, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'main-destinations');
  const click = id => element(id).dispatch('click');
  const active = id => assert.equal(element(id).classList.contains('active'), true);
  const writes = t.mock.method(localStorage, 'setItem');

  await click('openConfig');
  active('configPanel');
  element('typeDescription').value = 'Bozza da conservare';
  const cancelled = click('openSettings');
  await waitForDialog('Uscire senza salvare?');
  assert.equal(element('openSettings').disabled, true);
  await modal.dispatch('cancel');
  await cancelled;
  active('configPanel');
  assert.equal(element('typeDescription').value, 'Bozza da conservare');
  assert.equal(document.activeElement, element('openSettings'));

  const confirmed = click('openSettings');
  await waitForDialog('Uscire senza salvare?');
  await actions.children[1].dispatch('click');
  await confirmed;
  active('settingsPanel');
  assert.equal(element('openSettings').attributes.get('aria-current'), 'page');
  assert.equal(document.activeElement, element('settingsTitle'));
  assert.equal(writes.mock.callCount(), 0);
  element('theme-dark').checked = true;
  await element('theme-dark').dispatch('change');
  assert.equal(localStorage.getItem('gloriaCalendarTheme'), document.documentElement.dataset.theme);
  assert.equal(writes.mock.callCount(), 1);

  await click('openCalendar');
  active('calendarPanel');
  assert.equal(element('openCalendar').attributes.get('aria-current'), 'page');
  await detailAdd(element).dispatch('click');
  active('manualPanel');
  assert.equal(element('openCalendar').attributes.get('aria-current'), 'page');
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('9.9.6: tutte le coppie principali animano dopo il commit con focus, aria-current e dati invariati', async t => {
  const { element, localId, before } = await setupCalendarCreation(t, 'fade-main-pairs');
  const motion = enableNavigationMotion(t, element);
  const destinations = [
    ['openConfig', 'configPanel', 'configTitle'], ['openSettings', 'settingsPanel', 'settingsTitle'],
    ['openCalendar', 'calendarPanel', 'openCalendar'], ['openSettings', 'settingsPanel', 'settingsTitle'],
    ['openConfig', 'configPanel', 'configTitle'], ['openCalendar', 'calendarPanel', 'openCalendar']
  ];
  for (const [control, panel, focus] of destinations) {
    const count = motion.animations.length;
    await element(control).dispatch('click');
    assert.equal(motion.animations.length, count + 3);
    assert.equal(element(panel).classList.contains('active'), true);
    assert.equal(element(control === 'openConfig' ? 'openSettings' : control).getAttribute('aria-current'), 'page');
    assert.equal(document.activeElement, element(focus));
    assert.equal(element(control).disabled, false);
    assert.equal(motion.viewport.children.length, 1);
    assert.ok(motion.viewport.children[0].inert);
    await element(control).dispatch('click');
    assert.equal(motion.animations.length, count + 3, 'stessa destinazione senza nuovo effetto');
  }
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('9.9.6: copia prima del reset e del lock; rifiuto, doppi comandi e percorsi contestuali protetti', async t => {
  const { element, modal, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'fade-draft-guards');
  const motion = enableNavigationMotion(t, element);
  await element('openConfig').dispatch('click');
  // User input finishes the previous visual effect before editing.
  await motion.viewport.dispatch('keydown');
  element('typeDescription').value = 'Bozza da conservare';
  const count = motion.animations.length;
  const cancelled = element('openSettings').dispatch('click');
  await waitForDialog('Uscire senza salvare?');
  await element('openCalendar').dispatch('click', { skipCapture: true });
  assert.equal(element('configPanel').classList.contains('active'), true);
  assert.equal(motion.animations.length, count);
  await modal.dispatch('cancel');
  await cancelled;
  assert.equal(element('typeDescription').value, 'Bozza da conservare');
  assert.equal(document.activeElement, element('openSettings'));
  const confirmed = element('openSettings').dispatch('click');
  await waitForDialog('Uscire senza salvare?');
  await actions.children[1].dispatch('click');
  await confirmed;
  assert.equal(motion.animations.length, count + 3);
  assert.deepEqual(motion.captures, [
    { description: 'Bozza da conservare', disabled: false },
    { description: 'Bozza da conservare', disabled: false }
  ]);
  assert.equal(element('typeDescription').value, '');
  await element('openCalendar').dispatch('click');
  const contextualCount = motion.animations.length;
  await detailAdd(element).dispatch('click');
  assert.equal(element('manualPanel').classList.contains('active'), true);
  assert.equal(motion.animations.length, contextualCount);
  assert.equal(motion.viewport.children.length, 0, 'copia rimossa entrando nel percorso contestuale');
  await element('cancelManual').dispatch('click');
  assert.equal(motion.animations.length, contextualCount);
  assert.equal(document.activeElement, detailAdd(element));
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('viste e capsule: sei direzioni, stato/focus immediati e data/scroll/dati conservati', async t => {
  const { element, prepared: motion, localId, before } = await setupCalendarCreation(t, 'views-motion-pairs', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  const date = before.shifts && Object.keys(before.shifts)[0];
  const initialTitle = element('monthTitle').textContent;
  motion.local.scrollTop = 27;
  for (const [id, role] of [
    ['calendarViewWeek', 'list'], ['calendarViewList', 'list'], ['calendarViewMonth', 'grid'],
    ['calendarViewList', 'list'], ['calendarViewWeek', 'list'], ['calendarViewMonth', 'grid']
  ]) {
    const count = motion.animations.length;
    await motion.select(id);
    assert.equal(motion.animations.length, count + 4, 'tre tracce F-FT e una capsula');
    assert.equal(element('calendar').getAttribute('role'), role);
    assert.equal(document.activeElement, element(id));
    assert.equal(element(id).checked, true);
    assert.equal(motion.local.children.filter(node => node.classList.contains('motion-calendar-snapshot')).length, 1);
    assert.equal(element('calendarViewOptions').children.filter(node => node.classList.contains('selection-indicator')).length, 1);
    assert.equal(motion.local.scrollTop, 27);
    if (role === 'grid') assert.equal(element('monthTitle').textContent, initialTitle);
    else {
      const selected = element('calendar').querySelectorAll('[data-calendar-date]').find(day => day.getAttribute('aria-pressed') === 'true');
      assert.equal(selected?.dataset.calendarDate, date);
    }
    await motion.select(id);
    assert.equal(motion.animations.length, count + 4, 'stessa vista senza ripetere gli effetti');
  }
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('viste e capsule: cambio sezione e periodo eliminano la copia locale prima delle nuove acquisizioni', async t => {
  const { element, prepared: motion } = await setupCalendarCreation(t, 'views-motion-exit', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  await motion.select('calendarViewWeek');
  await element('openSettings').dispatch('click');
  assert.equal(motion.local.children.filter(node => node.classList.contains('motion-calendar-snapshot')).length, 0);
  const mainCopy = motion.viewport.children.find(node => node.classList.contains('motion-fade-through-snapshot'));
  assert.ok(mainCopy);
  assert.equal(mainCopy.querySelectorAll('.motion-calendar-snapshot').length, 0);
  await element('openCalendar').dispatch('click');
  await motion.select('calendarViewList');
  const count = motion.animations.length;
  await element('next').dispatch('click');
  assert.equal(motion.animations.length, count + 4, 'Shared Axis temporale senza Fade Through residuo');
  assert.equal(motion.local.children.filter(node => node.classList.contains('motion-calendar-snapshot')).length, 0);
});

test('viste e capsule: tema immediato, radio persistenti, reduced motion e nessuna estensione alle tipologie', async t => {
  const { element, prepared: motion } = await setupCalendarCreation(t, 'views-motion-theme', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  const light = element('theme-light');
  await element('openSettings').dispatch('click');
  const count = motion.animations.length;
  await motion.select('theme-light');
  assert.equal(motion.animations.length, count + 1);
  await motion.select('theme-dark');
  assert.equal(document.documentElement.dataset.theme, 'dark');
  assert.equal(document.querySelector('meta[name="theme-color"]').getAttribute('content'), '#15111b');
  assert.equal(document.activeElement, element('theme-dark'));
  assert.equal(localStorage.getItem('gloriaCalendarTheme'), 'dark');
  assert.equal(element('theme-light'), light);
  motion.preference.matches = false;
  motion.preference.dispatchEvent(new Event('change'));
  const reducedCount = motion.animations.length;
  await motion.select('theme-system');
  await element('openCalendar').dispatch('click');
  await motion.select('calendarViewWeek');
  assert.equal(motion.animations.length, reducedCount);
  assert.equal(element('calendar').getAttribute('role'), 'list');
  assert.equal(document.activeElement, element('calendarViewWeek'));
  assert.equal(element('manualChoices').children.length, 0);
  assert.equal(element('editChoices').children.length, 0);
});

function selectedCalendarDate(element) {
  const days = element('calendar').querySelectorAll('[data-calendar-date]');
  return days.find(day => day.classList.contains('selected') || day.getAttribute('aria-pressed') === 'true')?.dataset.calendarDate
    ?? days.find(day => day.dataset.emptyAdd !== undefined)?.dataset.calendarDate;
}

function enableMonthSwipe(t, element) {
  const motion = enableViewAndIndicatorMotion(t, element);
  window.PointerEvent = function PointerEvent() {};
  const grid = element('calendar');
  const captures = new Set();
  grid.setPointerCapture = id => captures.add(id);
  grid.releasePointerCapture = id => captures.delete(id);
  grid.hasPointerCapture = id => captures.has(id);
  const pointer = (type, x, y = 100) => {
    const event = new Event(type, { cancelable: true });
    for (const [key, value] of Object.entries({ pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 })) {
      Object.defineProperty(event, key, { value });
    }
    motion.windowEvents.dispatchEvent(event);
  };
  const down = async day => day.dispatch('pointerdown', {
    pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1, clientX: 300, clientY: 100
  });
  const swipe = async (direction = 1) => {
    await down(grid.querySelectorAll('[data-calendar-date]')[0]);
    pointer('pointermove', direction > 0 ? 50 : 550);
    pointer('pointerup', direction > 0 ? 50 : 550);
  };
  return { ...motion, down, pointer, swipe };
}

test('swipe Mese: stessa data e Shared Axis delle frecce, al massimo un mese e nessun click residuo', async t => {
  const { element, prepared: motion, localId, before } = await setupCalendarCreation(t, 'month-swipe-directions', {
    prepare: element => enableMonthSwipe(t, element)
  });
  const initial = parseKey(selectedCalendarDate(element));
  element('next').focus();
  const focused = document.activeElement;
  const count = motion.animations.length;
  await motion.swipe();
  assert.equal(selectedCalendarDate(element), keyOf(new Date(initial.getFullYear(), initial.getMonth() + 1, 1)));
  assert.equal(motion.animations.length, count + 4);
  assert.deepEqual(motion.animations[count].frames.at(-1), { transform: 'translateX(-30px)' });
  assert.equal(document.activeElement, focused);
  const grid = element('calendar');
  const click = await grid.querySelectorAll('[data-calendar-date]')[0].dispatch('click', { detail: 1 });
  assert.equal(click.stopped, true);
  assert.equal(element('dayDetailSheet').open, false);
  const after = selectedCalendarDate(element);
  motion.pointer('pointerup', 0);
  assert.equal(selectedCalendarDate(element), after);
  await motion.swipe(-1);
  assert.equal(selectedCalendarDate(element), keyOf(initial));
  grid.querySelectorAll('[data-calendar-date]')[0].focus();
  const beforeFocusedSwipe = motion.animations.length;
  await motion.swipe();
  assert.equal(document.activeElement.dataset.calendarDate, selectedCalendarDate(element));
  assert.equal(motion.animations.length, beforeFocusedSwipe, 'Il fallback esistente conserva il focus dentro la griglia');
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('swipe Mese: gesto breve, verticale e annullamento conservano il mese; tap apre il dettaglio', async t => {
  const mobile = new EventTarget();
  mobile.matches = true;
  const { element, prepared: motion } = await setupCalendarCreation(t, 'month-swipe-tap', {
    mobile, prepare: element => enableMonthSwipe(t, element)
  });
  const title = element('monthTitle').textContent;
  const day = element('calendar').querySelectorAll('[data-calendar-date]')[0];
  for (const [x, y, cancelled] of [[250, 100, false], [280, 180, false], [50, 100, true]]) {
    await motion.down(day);
    motion.pointer('pointermove', x, y);
    if (cancelled) motion.pointer('pointercancel', x, y);
    motion.pointer('pointerup', x, y);
    assert.equal(element('monthTitle').textContent, title);
  }
  await motion.down(day);
  motion.pointer('pointerup', 300);
  await day.dispatch('click', { detail: 1 });
  assert.equal(element('dayDetailSheet').open, true);
  assert.equal(document.activeElement, element('dayDetail').querySelector('[data-close-day-detail]'));
  await motion.swipe();
  assert.equal(element('monthTitle').textContent, title);
  await element('dayDetailSheet').dispatch('cancel');
});

test('swipe Mese: escluso da Settimana/Elenco, interrotto dai cambi vista e supporta reduced motion', async t => {
  const { element, prepared: motion } = await setupCalendarCreation(t, 'month-swipe-views', {
    prepare: element => enableMonthSwipe(t, element)
  });
  for (const option of ['calendarViewWeek', 'calendarViewList']) {
    await motion.select(option);
    const title = element('monthTitle').textContent;
    // The list can be empty, so begin on the live grid container itself.
    const grid = element('calendar');
    for (const handler of grid.captureListeners.get('pointerdown') || []) handler({
      pointerId: 1, pointerType: 'touch', button: 0, clientX: 300, clientY: 100
    });
    motion.pointer('pointermove', 30);
    motion.pointer('pointerup', 30);
    assert.equal(element('monthTitle').textContent, title);
  }
  await motion.select('calendarViewMonth');
  await motion.down(element('calendar').querySelectorAll('[data-calendar-date]')[0]);
  motion.pointer('pointermove', 30);
  await motion.select('calendarViewWeek');
  const title = element('monthTitle').textContent;
  motion.pointer('pointerup', 30);
  assert.equal(element('monthTitle').textContent, title);
  await motion.select('calendarViewMonth');
  motion.preference.matches = false;
  motion.preference.dispatchEvent(new Event('change'));
  const count = motion.animations.length;
  const before = element('monthTitle').textContent;
  await motion.swipe();
  assert.notEqual(element('monthTitle').textContent, before);
  assert.equal(motion.animations.length, count);
});

for (const view of ['month', 'week', 'list']) {
  test(`periodi ${view}: avanti/indietro F-SA, regole della data, focus e persistenza invariati`, async t => {
    const { element, prepared: motion, localId, before } = await setupCalendarCreation(t, `period-directions-${view}`, {
      prepare: element => enableViewAndIndicatorMotion(t, element)
    });
    if (view !== 'month') await motion.select(view === 'week' ? 'calendarViewWeek' : 'calendarViewList');
    const originalDate = selectedCalendarDate(element);
    const initialTitle = element('monthTitle').textContent;
    motion.local.scrollTop = 13;
    const day = parseKey(originalDate);
    const expected = view === 'week'
      ? new Date(day.getFullYear(), day.getMonth(), day.getDate() + 7)
      : new Date(day.getFullYear(), day.getMonth() + 1, 1);
    for (const [control, sign] of [['next', 1], ['prev', -1]]) {
      const count = motion.animations.length;
      element(control).focus();
      await element(control).dispatch('click');
      const [exitX, enterX, exitFade, enterFade] = motion.animations.slice(count);
      assert.equal(motion.animations.length, count + 4);
      assert.deepEqual(exitX.frames.at(-1), { transform: `translateX(${-sign * 30}px)` });
      assert.deepEqual(enterX.frames, [{ transform: `translateX(${sign * 30}px)` }, { transform: 'translateX(0)' }]);
      assert.deepEqual(exitX.options, { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'both' });
      assert.equal(exitFade.options.duration, 90);
      assert.equal(exitFade.options.easing, 'cubic-bezier(0.4, 0, 1, 1)');
      assert.equal(enterFade.options.delay, 90);
      assert.equal(enterFade.options.duration, 210);
      assert.equal(enterFade.options.easing, 'cubic-bezier(0, 0, 0.2, 1)');
      assert.ok(motion.animations.slice(count).every(animation => animation.startTime === 1234));
      assert.equal(motion.local.classList.contains('motion-shared-axis-backward'), sign < 0);
      assert.equal(document.activeElement, element(control));
      assert.equal(element(control).disabled, false);
      assert.equal(motion.local.scrollTop, 13);
      assert.equal(selectedCalendarDate(element), sign > 0 ? keyOf(expected) : originalDate);
      assert.equal(motion.local.children.filter(node => node.classList.contains('motion-shared-axis-snapshot')).length, 1);
      const copy = motion.local.children[1];
      assert.equal(copy.inert, true);
      assert.equal(copy.getAttribute('aria-hidden'), 'true');
      assert.equal(copy.getAttribute('id'), null);
      assert.equal(copy.firstElementChild.getAttribute('id'), null);
      assert.equal(copy.querySelectorAll('.motion-shared-axis-snapshot').length, 0);
    }
    assert.equal(element('monthTitle').textContent, initialTitle);
    assert.deepEqual(await loadCalendarState(localId), before);
  });
}

test('periodi: confini anno, febbraio bisestile e ritorno al mese corrente conservano le regole esistenti', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 15, 12).getTime() });
  const { element, prepared: motion } = await setupCalendarCreation(t, 'period-date-boundaries', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  const { changeMonth, renderCalendarView } = await import('../src/components/calendar.js');
  const today = new Date();
  const cases = [
    ['month', '2023-12-31', 1, '2024-01-01'],
    ['month', '2024-03-31', -1, '2024-02-01'],
    ['list', '2024-01-31', -1, '2023-12-01'],
    ['week', '2024-02-26', 1, '2024-03-04'],
    ['week', '2024-03-04', -1, '2024-02-26'],
    ['week', '2024-12-30', 1, '2025-01-06'],
    ['month', keyOf(new Date(today.getFullYear(), today.getMonth() - 1, 5)), 1, keyOf(today)]
  ];
  for (const [view, initial, amount, expected] of cases) {
    const date = parseKey(initial);
    const state = { calendarView: view, selectedKey: initial, shownYear: date.getFullYear(),
      shownMonth: date.getMonth(), shifts: {}, shiftTypes: [] };
    renderCalendarView(state);
    element(amount > 0 ? 'next' : 'prev').focus();
    const count = motion.animations.length;
    changeMonth(state, amount);
    assert.equal(motion.animations.length, count + 4);
    assert.equal(state.selectedKey, expected);
    assert.equal(state.shownYear, parseKey(expected).getFullYear());
    assert.equal(state.shownMonth, parseKey(expected).getMonth());
    assert.equal(selectedCalendarDate(element), expected);
    assert.deepEqual(state.shifts, {});
  }
});

test('periodi: 50 pressioni alternate mantengono ultima data e una sola copia senza callback obsolete', async t => {
  const { element, prepared: motion } = await setupCalendarCreation(t, 'period-rapid', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  const original = selectedCalendarDate(element);
  for (let index = 0; index < 50; index++) {
    const control = element(index % 2 ? 'prev' : 'next');
    control.focus();
    await control.dispatch('click');
    assert.equal(motion.local.children.filter(node => node.classList.contains('motion-shared-axis-snapshot')).length, 1);
  }
  await Promise.resolve(); await Promise.resolve();
  assert.equal(selectedCalendarDate(element), original);
  assert.equal(motion.animations.length, 200);
  assert.ok(motion.animations.slice(0, -4).every(animation => animation.cancelled));
  assert.ok(motion.animations.slice(-4).every(animation => !animation.cancelled));
  assert.equal(motion.local.children.length, 2);
});

test('periodi: alternare vista e sezione cancella l’effetto precedente prima di acquisire altre copie', async t => {
  const { element, prepared: motion } = await setupCalendarCreation(t, 'period-mixed', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  await element('next').dispatch('click');
  await motion.select('calendarViewWeek');
  assert.equal(motion.local.classList.contains('motion-shared-axis-active'), false);
  assert.equal(motion.local.children.filter(node => node.classList.contains('motion-calendar-snapshot')).length, 1);
  await element('prev').dispatch('click');
  assert.equal(motion.local.children.filter(node => node.classList.contains('motion-calendar-snapshot')).length, 0);
  await element('openSettings').dispatch('click');
  const mainCopy = motion.viewport.children.find(node => node.classList.contains('motion-fade-through-snapshot'));
  assert.ok(mainCopy);
  assert.equal(mainCopy.querySelectorAll('.motion-shared-axis-snapshot').length, 0);
  assert.equal(mainCopy.querySelectorAll('.motion-calendar-snapshot').length, 0);
  await element('openCalendar').dispatch('click');
  await element('next').dispatch('click');
  assert.equal(motion.viewport.children.length, 0, 'Fade Through principale terminato anche per click programmatico');
  assert.equal(motion.local.classList.contains('motion-shared-axis-active'), true);
  const { renderCalendarView } = await import('../src/components/calendar.js');
  renderCalendarView({ ...createInitialState(), calendarView: 'month' });
  assert.equal(motion.local.children.length, 1, 'refresh senza copie obsolete');
});

for (const type of ['pointerdown', 'keydown', 'focusin', 'wheel', 'touchstart', 'scroll']) {
  test(`periodi: interruzione ${type}, anche scroll annidato, senza modifica di data/focus`, async t => {
    const { element, prepared: motion } = await setupCalendarCreation(t, `period-interrupt-${type}`, {
      prepare: element => enableViewAndIndicatorMotion(t, element)
    });
    element('next').focus();
    await element('next').dispatch('click');
    const date = selectedCalendarDate(element), focus = document.activeElement;
    if (type === 'scroll') motion.windowEvents.dispatchEvent(new Event('scroll'));
    else await element('calendar').dispatch(type);
    assert.equal(motion.local.classList.contains('motion-shared-axis-active'), false);
    assert.equal(motion.local.children.length, 1);
    assert.ok(motion.animations.every(animation => animation.cancelled));
    assert.equal(selectedCalendarDate(element), date);
    assert.equal(document.activeElement, focus);
  });
}

for (const fallback of ['WAAPI', 'inert', 'tokens', 'focused day', 'scroll clamp', 'geometry']) {
  test(`periodi: fallback ${fallback} applica una volta la navigazione e non lascia copie`, async t => {
    const { element, prepared: motion } = await setupCalendarCreation(t, `period-fallback-${fallback}`, {
      prepare: element => enableViewAndIndicatorMotion(t, element)
    });
    const initial = parseKey(selectedCalendarDate(element));
    if (fallback === 'WAAPI') element('calendar').animate = undefined;
    if (fallback === 'inert') delete motion.local.inert;
    if (fallback === 'tokens') motion.tokens.delete('--motion-duration-shared-axis');
    if (fallback === 'focused day') {
      element('calendar').querySelectorAll('[data-calendar-date]').find(day => day.classList.contains('selected')).focus();
    } else element('next').focus();
    if (fallback === 'scroll clamp' || fallback === 'geometry') {
      let reads = 0;
      t.mock.method(motion.local, 'getBoundingClientRect', () => {
        reads++;
        if (reads > 1 && fallback === 'scroll clamp') element('calendarPanel').scrollTop = 100;
        return { top: 100, left: 0, width: reads > 1 && fallback === 'geometry' ? 350 : 393, height: 400 };
      });
    }
    await element('next').dispatch('click');
    const expected = keyOf(new Date(initial.getFullYear(), initial.getMonth() + 1, 1));
    assert.equal(selectedCalendarDate(element), expected);
    assert.equal(motion.local.children.length, 1);
    assert.equal(motion.local.classList.contains('motion-shared-axis-active'), false);
    assert.ok(motion.animations.every(animation => animation.cancelled));
    if (fallback === 'focused day') assert.equal(document.activeElement.dataset.calendarDate, expected);
  });
}

test('periodi: movimento ridotto iniziale e dinamico, senza ripartenza spontanea', async t => {
  const { element, prepared: motion } = await setupCalendarCreation(t, 'period-reduced', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  motion.preference.matches = false;
  await element('next').dispatch('click');
  assert.equal(motion.animations.length, 0);
  motion.preference.matches = true;
  await element('prev').dispatch('click');
  assert.equal(motion.animations.length, 4);
  const date = selectedCalendarDate(element);
  motion.preference.matches = false;
  motion.preference.dispatchEvent(new Event('change'));
  assert.equal(motion.local.children.length, 1);
  motion.preference.matches = true;
  motion.preference.dispatchEvent(new Event('change'));
  assert.equal(motion.animations.length, 4);
  assert.equal(selectedCalendarDate(element), date);
});

test('periodi: reinizializzazione rimuove il listener di scroll precedente e destroy libera quello corrente', async t => {
  await setupCalendarCreation(t, 'period-lifecycle', {
    prepare: element => enableViewAndIndicatorMotion(t, element)
  });
  const { initializeCalendarViewMotion } = await import('../src/components/calendar.js');
  const added = t.mock.method(window, 'addEventListener');
  const removed = t.mock.method(window, 'removeEventListener');
  initializeCalendarViewMotion();
  const current = initializeCalendarViewMotion();
  const captureCalls = mock => mock.mock.calls.filter(({ arguments: args }) => args[0] === 'scroll' && args[2]?.capture);
  const additions = captureCalls(added), removals = captureCalls(removed);
  assert.equal(additions.length, 2);
  assert.equal(removals.length, 2, 'istanza iniziale e prima reinizializzazione rimosse');
  assert.equal(removals[1].arguments[1], additions[0].arguments[1]);
  current.destroy();
  assert.equal(captureCalls(removed).at(-1).arguments[1], additions[1].arguments[1]);
});

test('9.8.2c: uscita protetta dall’editor mobile e riapertura della modifica esistente', async t => {
  const mobile = Object.assign(new EventTarget(), { matches: true });
  const { element, modal, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'mobile-editor-exit', { mobile });
  await detailAdd(element).dispatch('click');
  // Two advances must leave a draft, not reach the end-of-month save path.
  // Use January of the year after the fixture, also avoiding its existing shift.
  const fixtureYear = parseKey(Object.keys(before.shifts)[0]).getFullYear();
  element('startDate').value = keyOf(new Date(fixtureYear + 1, 0, 1));
  await element('startManual').dispatch('click');
  assert.equal(element('manualPanel').classList.contains('editing-day'), true);
  assert.equal(element('finishManual').parent, element('manualHeaderActions'));
  await element('manualNext').dispatch('click');
  await element('manualChoices').children[0].dispatch('click');
  assert.equal(element('manualNext').textContent, 'Avanti', 'La giornata scelta non deve completare il mese');
  await element('manualNext').dispatch('click');
  assert.equal(element('manualEntry').style.display, 'block', 'La bozza deve restare nell’editor');
  assert.deepEqual(await loadCalendarState(localId), before, 'La bozza non deve essere già stata salvata');
  const announcement = element('manualDateAnnouncement').textContent;
  let leaving = element('exitManual').dispatch('click');
  await waitForDialog('Uscire senza salvare?');
  await modal.dispatch('cancel');
  await leaving;
  assert.equal(element('manualPanel').classList.contains('editing-day'), true);
  assert.equal(element('manualDateAnnouncement').textContent, announcement);
  leaving = element('exitManual').dispatch('click');
  await waitForDialog('Uscire senza salvare?');
  await actions.children[1].dispatch('click');
  await leaving;
  assert.equal(element('manualPanel').classList.contains('editing-day'), false);
  assert.equal(element('calendarPanel').classList.contains('active'), true);
  const edit = detailEdit(element);
  await edit.dispatch('click');
  assert.equal(element('editPanel').classList.contains('active'), true);
  assert.equal(element('editTimedEntries').children[0].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('la navigazione protegge la bozza manuale anche dalla schermata iniziale e ripristina il focus', { timeout: 5000 }, async t => {
  const { element, modal, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'panel-manual');
  const preferenceWrites = t.mock.method(localStorage, 'setItem');
  const click = id => element(id).dispatch('click');
  await detailAdd(element).dispatch('click');
  assert.equal(document.activeElement, element('startDate'));
  await click('cancelManual');
  assert.equal(modal.open, false);
  assert.equal(document.activeElement, detailAdd(element));

  await detailAdd(element).dispatch('click');
  element('startDate').value = '2030-12-01';
  await click('startManual');
  await element('manualChoices').children[0].dispatch('click');
  await click('manualBack');
  const draft = element('manualDayEntries').children;
  assert.equal(draft.length, 1);
  for (const answer of ['stay', 'escape', 'discard']) {
    const leaving = click('cancelManual');
    await waitForDialog('Uscire senza salvare?');
    assert.deepEqual(actions.children.map(button => button.textContent), ['Resta qui', 'Scarta e continua']);
    await click('cancelManual');
    await click('openConfig');
    assert.equal(element('manualPanel').classList.contains('active'), true);
    if (answer === 'escape') await modal.dispatch('cancel');
    else await actions.children[answer === 'discard' ? 1 : 0].dispatch('click');
    await leaving;
    assert.equal(modal.open, false);
    if (answer !== 'discard') {
      assert.equal(document.activeElement, element('cancelManual'));
      assert.equal(element('startDate').value, '2030-12-01');
      assert.strictEqual(element('manualDayEntries').children, draft);
    }
  }
  assert.equal(element('calendarPanel').classList.contains('active'), true);
  assert.equal(document.activeElement, detailAdd(element));
  assert.equal(element('manualDayEntries').children.length, 0);
  assert.deepEqual(await loadCalendarState(localId), before);
  assert.equal(preferenceWrites.mock.callCount(), 0);
  await detailAdd(element).dispatch('click');
  await detailAdd(element).dispatch('click');
  assert.equal(element('dayDetail').listeners.get('click').length, 1);
  assert.equal(element('startManual').listeners.get('click').length, 1);
});

test('la proposta di modifica resta intatta se annullata e il salvataggio torna al calendario', { timeout: 5000 }, async t => {
  const { element, indexedDB, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'panel-edit', { secondary: true });
  const click = id => element(id).dispatch('click');
  const other = await loadCalendarState('calendar-b');
  await detailEdit(element).dispatch('click');
  assert.equal(document.activeElement, element('editTimedEntries').children[0]);
  const replacement = element('editChoices').children[1];
  await replacement.dispatch('click');
  await click('backEdit');
  for (const discard of [false, true]) {
    const leaving = click('cancelEdit');
    await waitForDialog('Uscire senza salvare?');
    await actions.children[Number(discard)].dispatch('click');
    await leaving;
    assert.equal(document.activeElement, discard ? detailEdit(element) : element('cancelEdit'));
    assert.equal(element('editPanel').classList.contains('active'), !discard);
    if (!discard) assert.match(element('editChoices').children[1].className, /selected/);
  }
  assert.equal(element('editChoices').children.length, 0);
  assert.deepEqual(await loadCalendarState(localId), before);

  await detailEdit(element).dispatch('click');
  await element('editChoices').children[1].dispatch('click');
  const gate = indexedDB.holdNextComplete();
  const saving = click('saveEdit');
  try {
    await Promise.race([gate.held, saving]);
    await click('cancelEdit');
    await click('openConfig');
    assert.equal(element('editPanel').classList.contains('active'), true);
  } finally {
    gate.release();
  }
  await saving;
  assert.equal(element('editDone').style.display, 'block');
  await click('returnAfterEdit');
  assert.equal(element('calendarPanel').classList.contains('active'), true);
  assert.equal(document.activeElement, detailEdit(element));
  assert.equal((await loadCalendarState(localId)).revision, before.revision + 1);
  assert.deepEqual(await loadCalendarState('calendar-b'), other);
});

test('Tipologie protegge un modulo visibile e una bozza già nascosta', { timeout: 5000 }, async t => {
  const { element, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'panel-types');
  const click = id => element(id).dispatch('click');
  await click('openConfig');
  assert.equal(document.activeElement, element('configTitle'));
  await findButton(element('configList'), 'Modifica').dispatch('click');
  element('typeDescription').value = 'Modifica da conservare';
  await click('openConfig');
  const leave = click('cancelConfig');
  await waitForDialog('Uscire senza salvare?');
  await actions.children[0].dispatch('click');
  await leave;
  assert.equal(document.activeElement, element('cancelConfig'));
  assert.equal(element('typeDescription').value, 'Modifica da conservare');

  // An older path can have left the form hidden with its data intact.
  element('configPanel').classList.remove('active');
  element('calendarPanel').classList.add('active');
  for (const discard of [false, true]) {
    const opening = click('openConfig');
    await waitForDialog('Uscire senza salvare?');
    await actions.children[Number(discard)].dispatch('click');
    await opening;
    assert.equal(element('configPanel').classList.contains('active'), discard);
    assert.equal(element('typeDescription').value, discard ? '' : 'Modifica da conservare');
  }
  assert.deepEqual(await loadCalendarState(localId), before);
});

test('una conferma di Tipologie in ritardo non scrive dopo essere usciti e rientrati sullo stesso calendario', { timeout: 5000 }, async t => {
  const { element, modal, actions, waitForDialog, localId, before } = await setupCalendarCreation(t, 'panel-stale');
  const click = id => element(id).dispatch('click');
  await click('openConfig');
  const archiving = findButton(element('configList'), 'Archivia').dispatch('click');
  await waitForDialog('Archivia tipologia');
  await click('cancelConfig');
  assert.equal(element('configPanel').classList.contains('active'), true);

  // A native dialog becomes closed before its asynchronous close event is delivered.
  const delayedClose = t.mock.method(modal, 'close', () => { modal.open = false; });
  await actions.children[1].dispatch('click');
  await click('cancelConfig');
  assert.equal(element('settingsPanel').classList.contains('active'), true);
  await click('openConfig');
  element('typeCode').value = 'NUOVA';
  await modal.dispatch('close');
  await archiving;
  delayedClose.mock.restore();
  assert.equal(element('configPanel').classList.contains('active'), true);
  assert.equal(element('typeCode').value, 'NUOVA');
  assert.deepEqual(await loadCalendarState(localId), before);
});

function prepareStartup(t, preferredId) {
  const indexedDB = new FakeIndexedDB();
  const element = installBrowser(t, indexedDB);
  const storage = globalThis.localStorage;
  if (preferredId !== undefined) storage.setItem(lastActiveCalendarKey, preferredId);
  const writes = t.mock.method(storage, 'setItem');
  t.after(() => {
    assert.equal(writes.mock.callCount(), 0, 'Il bootstrap non deve scrivere la preferenza');
    assert.equal(storage.values.get(lastActiveCalendarKey), preferredId);
  });
  return { indexedDB, element, catalog: settingsCatalog(element) };
}

async function seedStartupCalendars(date, { defaultShifts, preferredShifts } = {}) {
  const local = {
    id: 'local-default', name: 'Lavoro',
    shifts: defaultShifts ?? { [date]: [{ id: 'local', kind: 'all-day', typeId: 'L' }] },
    shiftTypes: [{ id: 'L', code: 'L', description: 'Turno del calendario locale', color: '#123456' }]
  };
  const preferred = {
    id: 'calendar-b', name: 'Personale',
    shifts: preferredShifts ?? { [date]: [{ id: 'preferred', kind: 'all-day', typeId: 'P' }] },
    shiftTypes: [{ id: 'P', code: 'P', description: 'Turno del calendario preferito', color: '#654321' }]
  };
  for (const calendar of [local, preferred]) {
    assert.equal((await createCalendar(calendar)).ok, true);
  }
  assert.equal((await saveCalendarState(preferred.id, preferred, 0)).ok, true);
  return {
    local: await loadCalendarState(local.id),
    preferred: await loadCalendarState(preferred.id)
  };
}

function trackStartupTransactions(indexedDB) {
  const db = indexedDB.databasesByName.get('turni-gloria');
  const modes = [];
  const transaction = db.transaction.bind(db);
  db.transaction = (stores, mode) => { modes.push(mode); return transaction(stores, mode); };
  return modes;
}

test('il primo avvio inizializza il catalogo prima di leggere la preferenza assente', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t);
  const getItem = localStorage.getItem.bind(localStorage);
  const catalogReady = [];
  t.mock.method(localStorage, 'getItem', key => {
    if (key === lastActiveCalendarKey) catalogReady.push(ui.indexedDB.databasesByName.has('turni-gloria'));
    return getItem(key);
  });

  await import('../src/app.js?startup=first');
  await waitFor(() => !ui.catalog.disabled);
  assert.deepEqual(catalogReady, [true]);
  assert.equal(ui.catalog.activeId, 'local-default');
  assert.equal(ui.element('activeCalendarName').textContent, 'Calendario locale');
  assert.equal(ui.element('appDialog').open, false);

  const first = await loadCalendarState('local-default');
  assert.deepEqual(await listCalendars(), [first.calendar]);
  assert.deepEqual(first.shifts, {});
  assert.deepEqual(first.shiftTypes, createDefaultShiftTypes());
  assert.equal(first.revision, 0);
});

test('ripristina B, normalizza solo B e salva con la revisione aggiornata di B', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t, 'calendar-b');
  const date = createInitialState().selectedKey;
  const before = await seedStartupCalendars(date, {
    defaultShifts: { [date]: 'L' },
    preferredShifts: { [date]: [{ id: 'preferred', kind: 'timed', typeId: 'P', startTime: '08:00', endTime: '12:00', endDate: date }] }
  });
  const modes = trackStartupTransactions(ui.indexedDB);

  await import('../src/app.js?startup=preferred');
  await waitFor(() => !ui.catalog.disabled);
  assert.equal(ui.catalog.activeId, 'calendar-b');
  assert.equal(ui.element('activeCalendarName').textContent, 'Personale');
  assert.match(ui.element('dayDetail').innerHTML, /Turno del calendario preferito/);
  assert.equal(ui.element('appDialog').open, false);
  assert.equal(modes.filter(mode => mode === 'readwrite').length, 1);
  assert.deepEqual(await loadCalendarState('local-default'), before.local);
  const normalized = await loadCalendarState('calendar-b');
  assert.equal(normalized.revision, before.preferred.revision + 1);
  assert.deepEqual(normalized.shifts[date], [{ id: 'preferred', kind: 'timed', typeId: 'P', startTime: '08:00', endTime: '12:00' }]);
  assert.deepEqual(normalized.shiftTypes, before.preferred.shiftTypes);

  await ui.element('openConfig').dispatch('click');
  assert.ok(findButton(ui.element('configList'), 'Archivia'));
  ui.element('typeCode').value = 'NEW';
  ui.element('typeDescription').value = 'Salvata sul calendario ripristinato';
  const saving = ui.element('saveType').dispatch('click');
  await waitFor(() => ui.element('appDialog').open && ui.element('appDialogTitle').textContent === 'Tipologia salvata');
  await ui.element('appDialogActions').children[0].dispatch('click');
  await saving;
  const saved = await loadCalendarState('calendar-b');
  assert.equal(saved.revision, normalized.revision + 1);
  assert.deepEqual(saved.shifts, normalized.shifts);
  assert.equal(saved.shiftTypes.some(type => type.code === 'NEW'), true);
  assert.deepEqual(await loadCalendarState('local-default'), before.local);
});

for (const [scenario, preferredId] of [
  ['fuori-catalogo', 'non-esiste'],
  ['preferenza-malformata', ' \t '],
  ['lettura-rifiutata', 'calendar-b'],
  ['snapshot-mancante', 'calendar-b'],
  ['snapshot-non-valido', 'calendar-b']
]) {
  test(`fallback silenzioso e senza scritture con ${scenario}`, { timeout: 5000 }, async t => {
    const ui = prepareStartup(t, preferredId);
    const date = createInitialState().selectedKey;
    const before = await seedStartupCalendars(date, {
      preferredShifts: scenario === 'snapshot-non-valido' ? { [date]: 'P' } : undefined
    });
    const db = ui.indexedDB.databasesByName.get('turni-gloria');
    if (scenario === 'snapshot-mancante') db.stores.get('turni').delete('calendar:calendar-b');
    if (scenario === 'lettura-rifiutata') {
      const getItem = localStorage.getItem.bind(localStorage);
      t.mock.method(localStorage, 'getItem', key => {
        if (key === lastActiveCalendarKey) throw new Error('Lettura della preferenza non consentita');
        return getItem(key);
      });
    }
    const modes = trackStartupTransactions(ui.indexedDB);
    t.mock.method(console, 'warn', () => {});

    await import(`../src/app.js?startup=${scenario}`);
    await waitFor(() => !ui.catalog.disabled);
    assert.equal(ui.catalog.activeId, 'local-default');
    assert.equal(ui.element('activeCalendarName').textContent, 'Lavoro');
    assert.match(ui.element('dayDetail').innerHTML, /Turno del calendario locale/);
    assert.equal(ui.element('appDialog').open, false);
    assert.equal(modes.includes('readwrite'), false);
    assert.deepEqual(await loadCalendarState('local-default'), before.local);
    if (scenario === 'snapshot-mancante') {
      assert.equal(ui.indexedDB.read('turni-gloria', 'turni', 'calendar:calendar-b'), undefined);
      assert.deepEqual(ui.indexedDB.read('turni-gloria', 'tipologieTurno', 'calendar:calendar-b'), before.preferred.shiftTypes);
      assert.deepEqual(ui.indexedDB.read('turni-gloria', 'calendars', 'calendar-b'), before.preferred.calendar);
    } else {
      assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
    }
  });
}

test('dopo il rifiuto della preferenza la normalizzazione resta attiva sul solo fallback', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t, 'calendar-b');
  const date = createInitialState().selectedKey;
  const before = await seedStartupCalendars(date, { defaultShifts: { [date]: 'L' }, preferredShifts: { [date]: 'P' } });
  const modes = trackStartupTransactions(ui.indexedDB);
  t.mock.method(console, 'warn', () => {});

  await import('../src/app.js?startup=normalize-fallback');
  await waitFor(() => !ui.catalog.disabled);
  assert.equal(ui.catalog.activeId, 'local-default');
  assert.equal(modes.filter(mode => mode === 'readwrite').length, 1);
  const fallback = await loadCalendarState('local-default');
  assert.deepEqual(fallback.shifts, { [date]: [{ id: `legacy:${date}:0`, kind: 'all-day', typeId: 'L' }] });
  assert.equal(fallback.revision, before.local.revision + 1);
  assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
});

for (const failure of ['snapshot del fallback mancante', 'anomalie nel fallback']) {
  test(`blocca l’avvio se la preferenza e il fallback falliscono: ${failure}`, { timeout: 5000 }, async t => {
    const ui = prepareStartup(t, 'calendar-b');
    const date = createInitialState().selectedKey;
    const before = await seedStartupCalendars(date, {
      defaultShifts: { [date]: [null] }, preferredShifts: { [date]: [null] }
    });
    if (failure === 'snapshot del fallback mancante') {
      ui.indexedDB.databasesByName.get('turni-gloria').stores.get('turni').delete('calendar:local-default');
    }
    const modes = trackStartupTransactions(ui.indexedDB);
    t.mock.method(console, 'warn', () => {});
    t.mock.method(console, 'error', () => {});

    await import(`../src/app.js?startup=${encodeURIComponent(failure)}`);
    await waitFor(() => ui.element('appDialog').open);
    assert.equal(ui.element('appDialogTitle').textContent, 'Operazioni bloccate');
    assert.equal(ui.catalog.disabled, true);
    assert.equal(ui.element('dayDetail').listeners.has('click'), false);
    assert.equal(ui.element('createCalendarFromSettings').disabled, true);
    assert.equal(modes.includes('readwrite'), false);
    assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
    await ui.element('appDialogActions').children[0].dispatch('click');
  });
}

test('non ritenta né normalizza uno snapshot rifiutato quando il preferito è anche il fallback', { timeout: 5000 }, async t => {
  const ui = prepareStartup(t, 'local-default');
  const date = createInitialState().selectedKey;
  const before = await seedStartupCalendars(date, { defaultShifts: { [date]: 'L' } });
  const modes = trackStartupTransactions(ui.indexedDB);
  t.mock.method(console, 'error', () => {});

  await import('../src/app.js?startup=same-fallback');
  await waitFor(() => ui.element('appDialog').open);
  assert.equal(ui.element('appDialogTitle').textContent, 'Operazioni bloccate');
  assert.equal(ui.catalog.disabled, true);
  assert.deepEqual(modes, ['readonly', 'readonly'], 'Una sola lettura del catalogo e una dello snapshot');
  assert.deepEqual(await loadCalendarState('local-default'), before.local);
  assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
  await ui.element('appDialogActions').children[0].dispatch('click');
});

for (const failure of ['setItem rifiutato', 'eccezione imprevista del servizio']) {
  test(`il cambio resta operativo con ${failure}`, { timeout: 5000 }, async t => {
    const ui = await setupCalendarCreation(t, failure, { secondary: true });
    const beforeB = await loadCalendarState('calendar-b');
    const error = new Error(failure);
    const warnings = t.mock.method(console, 'warn', () => {});
    const storage = globalThis.localStorage;
    const writes = failure === 'setItem rifiutato'
      ? t.mock.method(storage, 'setItem', () => { throw error; })
      : t.mock.method(storage, 'setItem');
    let trimMock;
    if (failure === 'eccezione imprevista del servizio') {
      // Inject an exception before the preference service reaches its own LocalStorage try/catch.
      const detail = ui.element('dayDetail');
      const { get, set } = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      let rendered = false;
      Object.defineProperty(detail, 'innerHTML', {
        get,
        set(value) { set.call(this, value); rendered = true; }
      });
      const originalTrim = String.prototype.trim;
      trimMock = t.mock.method(String.prototype, 'trim', function () {
        if (rendered && this === 'calendar-b') throw error;
        return originalTrim.call(this);
      });
    }

    try {
      await ui.catalog.open('calendar-b');
    } finally {
      trimMock?.mock.restore();
    }

    assert.equal(warnings.mock.callCount(), 1);
    assert.equal(warnings.mock.calls[0].arguments[1], error);
    assert.equal(writes.mock.callCount(), trimMock ? 0 : 1);
    assert.equal(storage.getItem(lastActiveCalendarKey), ui.localId);
    assert.equal(ui.catalog.activeId, 'calendar-b');
    assert.equal(ui.catalog.disabled, false);
    assert.equal(ui.modal.open, false);
    assert.ok(!document.querySelector('.app').inert);
    assert.equal(ui.element('calendarPanel').classList.contains('active'), true);
    assert.deepEqual(await loadCalendarState(ui.localId), ui.before);
    assert.deepEqual(await loadCalendarState('calendar-b'), beforeB);

    await ui.element('openConfig').dispatch('click');
    ui.element('typeCode').value = 'NEW';
    ui.element('typeDescription').value = 'Salvata dopo il cambio';
    const saving = ui.element('saveType').dispatch('click');
    await ui.waitForDialog('Tipologia salvata');
    await ui.actions.children[0].dispatch('click');
    await saving;
    const saved = await loadCalendarState('calendar-b');
    assert.equal(saved.revision, beforeB.revision + 1);
    assert.deepEqual(saved.shifts, beforeB.shifts);
    assert.equal(saved.shiftTypes.some(type => type.code === 'NEW'), true);
    assert.equal(storage.getItem(lastActiveCalendarKey), ui.localId);
    assert.equal(writes.mock.callCount(), trimMock ? 0 : 1);
  });
}

test('il riallineamento riuscito non sovrascrive una preferenza scritta da un’altra scheda', { timeout: 5000 }, async t => {
  const ui = await setupCalendarCreation(t, 'preference-realignment', { secondary: true });
  assert.equal((await saveCalendarState(ui.localId, ui.before, ui.before.revision)).ok, true);
  const remote = await loadCalendarState(ui.localId);
  const storage = globalThis.localStorage;
  storage.setItem(lastActiveCalendarKey, 'calendar-b');
  const writes = t.mock.method(storage, 'setItem');

  await ui.makeDraft();
  const saving = ui.element('saveType').dispatch('click');
  await ui.waitForDialog('Il calendario è stato aggiornato');
  await ui.actions.children[1].dispatch('click');
  await ui.waitForDialog('Versione più recente caricata');
  await ui.actions.children[0].dispatch('click');
  await saving;

  assert.equal(ui.catalog.activeId, ui.localId);
  assert.equal(storage.getItem(lastActiveCalendarKey), 'calendar-b');
  assert.equal(writes.mock.callCount(), 0);
  assert.deepEqual(await loadCalendarState(ui.localId), remote);
  ui.assertDraft();
});

test('una nuova istanza ripristina la preferenza salvata dal cambio', { timeout: 5000 }, async t => {
  const indexedDB = new FakeIndexedDB();
  const storage = new FakeLocalStorage();
  let before;

  await t.test('prima istanza', async t => {
    const element = installBrowser(t, indexedDB, undefined, storage);
    before = await seedStartupCalendars(createInitialState().selectedKey);
    await import('../src/app.js?preference=first-launch');
    const catalog = settingsCatalog(element);
    await waitFor(() => !catalog.disabled);
    assert.equal(catalog.activeId, 'local-default');
    assert.equal(storage.getItem(lastActiveCalendarKey), null);
    await catalog.open('calendar-b');
    assert.equal(storage.getItem(lastActiveCalendarKey), 'calendar-b');
  });

  await t.test('avvio successivo', async t => {
    const element = installBrowser(t, indexedDB, undefined, storage);
    const writes = t.mock.method(storage, 'setItem');
    await import('../src/app.js?preference=second-launch');
    const catalog = settingsCatalog(element);
    await waitFor(() => !catalog.disabled);
    assert.equal(catalog.activeId, 'calendar-b');
    assert.equal(element('activeCalendarName').textContent, 'Personale');
    assert.match(element('dayDetail').innerHTML, /Turno del calendario preferito/);
    assert.equal(storage.getItem(lastActiveCalendarKey), 'calendar-b');
    assert.equal(writes.mock.callCount(), 0);
    assert.deepEqual(await loadCalendarState('local-default'), before.local);
    assert.deepEqual(await loadCalendarState('calendar-b'), before.preferred);
  });
});


test('v88: cloud insertion capability exposes day and empty-list Add without enabling unrelated writes', async t => {
  const element = installBrowser(t, new FakeIndexedDB());
  const { updateDayDetail, renderWeek } = await import('../src/components/calendar.js');
  const state = { ...createInitialState(), selectedKey: '2026-12-24', shifts: {}, canWrite: false, canInsertShifts: true };
  updateDayDetail(state); assert.ok(detailAdd(element));
  const container = element('calendar'); renderWeek(state, container, () => {}, [], true);
  assert.equal(container.children[1].dataset.emptyAdd, '');
  assert.equal(state.canWrite, false);
  state.canInsertShifts = false; updateDayDetail(state); assert.equal(detailAdd(element), undefined);
  renderWeek(state, container, () => {}, [], true); assert.equal(container.children.length, 1);
});

// Read-only rendering uses the real calendar component, independently of login.
test('Permessi: dettaglio vuoto nasconde inserimento e lo ripristina in locale', async t => {
  const element = installBrowser(t, new FakeIndexedDB());
  const { updateDayDetail } = await import('../src/components/calendar.js');
  const state = { ...createInitialState(), selectedKey: '2026-12-24', shifts: {}, canWrite: false };
  updateDayDetail(state);
  assert.match(element('dayDetail').innerHTML, /Nessun turno/);
  assert.equal(detailAdd(element), undefined);
  state.canWrite = true;
  updateDayDetail(state);
  assert.ok(detailAdd(element));
});

test('Permessi: dettaglio con turno conserva informazioni e nasconde modifica', async t => {
  const element = installBrowser(t, new FakeIndexedDB());
  const { updateDayDetail } = await import('../src/components/calendar.js');
  const shiftTypes = createDefaultShiftTypes();
  const state = { ...createInitialState(), selectedKey: '2026-12-24', shiftTypes,
    shifts: { '2026-12-24': [{ id: 'permission-test', kind: 'all-day', typeId: shiftTypes[0].id }] }, canWrite: false };
  updateDayDetail(state);
  assert.match(element('dayDetail').innerHTML, /Intera giornata/);
  assert.equal(detailEdit(element), undefined);
  assert.equal(detailAdd(element), undefined);
  state.canEditExistingShifts = true;
  updateDayDetail(state);
  assert.ok(detailEdit(element), 'v77: capacità specifica espone solo Modifica di un turno esistente');
  assert.equal(detailAdd(element), undefined);
  state.canEditExistingShifts = false;
  updateDayDetail(state);
  assert.equal(detailEdit(element), undefined);
  state.canWrite = true;
  updateDayDetail(state);
  assert.ok(detailEdit(element));
  assert.ok(detailAdd(element));
});

test('Permessi: elenco vuoto non propone inserimento in sola lettura', async t => {
  const element = installBrowser(t, new FakeIndexedDB());
  const { renderWeek } = await import('../src/components/calendar.js');
  const state = { ...createInitialState(), selectedKey: '2026-12-24', canWrite: false };
  const container = element('calendar');
  renderWeek(state, container, () => {}, [], true);
  assert.equal(container.children.length, 1);
  assert.match(container.children[0].textContent, /Nessun turno/);
  state.canWrite = true;
  renderWeek(state, container, () => {}, [], true);
  assert.equal(container.children.length, 2);
  assert.equal(container.children[1].dataset.emptyAdd, '');
});
