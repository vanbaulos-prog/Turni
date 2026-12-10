import test from 'node:test';
import assert from 'node:assert/strict';

class FakeElement {
  constructor() {
    this.listeners = new Map();
    this.children = [];
    this.style = {};
    this.attributes = {};
    this.classList = { add() {}, remove() {} };
    this.isConnected = true;
    this.open = false;
    this.value = '';
    this.hidden = false;
  }

  addEventListener(name, callback) {
    const listeners = this.listeners.get(name) || [];
    listeners.push(callback);
    this.listeners.set(name, listeners);
  }

  async click(event = { target: this }) {
    for (const listener of this.listeners.get('click') || []) await listener(event);
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
  }

  set innerHTML(value) {
    this._innerHTML = value;
    this.children = [];
  }

  get innerHTML() { return this._innerHTML; }
  setAttribute(name, value) { this.attributes[name] = value; }
  focus() {}
  showModal() { this.open = true; }

  close() {
    this.open = false;
    for (const listener of this.listeners.get('close') || []) listener();
  }

  querySelector(selector) {
    if (selector === '.dialog-btn--secondary') {
      return this.children.find(child => child.className === 'dialog-btn dialog-btn--secondary') || null;
    }
    return null;
  }
}

const elements = new Map();
const element = id => {
  if (!elements.has(id)) elements.set(id, new FakeElement());
  return elements.get(id);
};
const allDayRadio = new FakeElement();
allDayRadio.checked = false;
globalThis.document = {
  body: new FakeElement(),
  activeElement: null,
  getElementById: element,
  createElement: () => new FakeElement(),
  querySelectorAll: selector => selector === 'input[name="manualInsertionMode"]' ? [allDayRadio] : [],
  querySelector: selector => {
    if (selector === 'input[name="manualInsertionMode"][value="all-day"]') return allDayRadio;
    if (selector === '.progress') return element('progress');
    return null;
  }
};
document.activeElement = document.body;

const { createManualController } = await import('../src/components/manual.js');
const { createOperationCoordinator } = await import('../src/services/operation-coordinator.js');

test('manual insertion excludes ambiguous ids and saves a valid unambiguous type', async () => {
  const validType = {
    id: 'M3', code: 'M3', description: 'Pomeriggio', color: '#8fc7f5'
  };
  const ambiguousType = {
    id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e'
  };
  const malformedTypes = [
    null,
    'legacy',
    42,
    { id: 'broken', code: 'X' },
    ambiguousType,
    { id: 'M2', code: 4, description: 'Incompleta', color: '#f5d76e' },
    validType
  ];
  const originalTypes = structuredClone(malformedTypes);
  const state = {
    shiftTypes: malformedTypes,
    shifts: {},
    selectedKey: '2026-12-01',
    shownYear: 2026,
    shownMonth: 11
  };
  let saveCalls = 0;
  const controller = createManualController(state, async currentState => {
    saveCalls++;
    assert.deepEqual(currentState.shiftTypes, originalTypes);
    return { ok: true, backend: 'test' };
  }, () => {}, createOperationCoordinator());

  await element('openManual').click();
  await element('startManual').click();

  const choices = element('manualChoices').children;
  assert.equal(choices.length, 1);
  assert.match(choices[0].innerHTML, /M3/);
  await choices[0].click();
  const adding = element('addManualEntry').click();
  await Promise.resolve();
  await element('appDialogActions').children[0].click();
  await adding;

  assert.equal(element('manualDayEntries').children.length, 1);
  assert.match(element('manualDayEntries').children[0].children[0].textContent, /M3 – Pomeriggio/);
  assert.equal(saveCalls, 0);

  const finishing = element('finishManual').click();
  await Promise.resolve();
  await element('appDialogActions').children[1].click();
  await finishing;

  assert.equal(saveCalls, 1);
  assert.equal(state.shifts['2026-12-01'][0].typeId, 'M3');
  assert.deepEqual(state.shiftTypes, originalTypes);
});
