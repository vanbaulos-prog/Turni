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
const { createEditController, createConfigController } = await import('../src/components/edit-config.js');
const { createOperationCoordinator } = await import('../src/services/operation-coordinator.js');
const { createActiveCalendarSaver } = await import('../src/services/active-calendar.js');

function resetTestDom() {
  for (const [id, current] of elements) {
    if (id !== 'appDialog') current.listeners.clear();
    current.children = [];
    current.style = {};
    current.attributes = {};
    current.value = '';
    current.textContent = '';
    current.hidden = false;
    current.disabled = false;
    current.open = false;
  }
  allDayRadio.listeners.clear();
  allDayRadio.checked = false;
  document.activeElement = document.body;
}

function setupManual({ persistCalendar, recoverConflict, showCalendar = () => {}, date = '2026-12-01' } = {}) {
  resetTestDom();
  const state = {
    activeCalendarId: 'calendar-active',
    calendarRevision: 4,
    calendarConflict: null,
    shiftTypes: [{ id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' }],
    shifts: { '2026-11-30': [{ id: 'existing', kind: 'all-day', typeId: 'M2' }] },
    selectedKey: date,
    shownYear: 2026,
    shownMonth: 11
  };
  const coordinator = createOperationCoordinator();
  const saveActiveCalendar = createActiveCalendarSaver(state, persistCalendar);
  const controller = createManualController(state, saveActiveCalendar, showCalendar, coordinator, recoverConflict);
  return { state, coordinator, controller };
}

async function prepareManualSelection(options) {
  const context = setupManual(options);
  await element('openManual').click();
  await element('startManual').click();
  await element('manualChoices').children[0].click();
  return context;
}

async function prepareManualConflict(options) {
  const context = await prepareManualSelection(options);
  const adding = element('addManualEntry').click();
  await Promise.resolve();
  await element('appDialogActions').children[0].click();
  await adding;
  element('startTime').value = '09:15';
  element('endTime').value = '17:45';

  return context;
}

async function waitForDialogTitle(title) {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (element('appDialogTitle').textContent === title) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error(`Dialogo non apparso: ${title}`);
}

async function beginConfirmedManualFinish() {
  const finishing = element('finishManual').click();
  await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[1].click();
  return { finishing };
}

function setupEdit({ persistCalendar, recoverConflict, showCalendar = () => {} } = {}) {
  resetTestDom();
  const date = '2026-12-01';
  const state = {
    activeCalendarId: 'calendar-active',
    calendarRevision: 4,
    calendarConflict: null,
    shiftTypes: [
      { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
      { id: 'M3', code: 'M3', description: 'Pomeriggio', color: '#8fc7f5' }
    ],
    shifts: { [date]: [{ id: 'shift-edit', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' }] },
    selectedKey: date,
    shownYear: 2026,
    shownMonth: 11
  };
  const coordinator = createOperationCoordinator();
  const saveActiveCalendar = createActiveCalendarSaver(state, persistCalendar);
  const controller = createEditController(state, saveActiveCalendar, showCalendar, coordinator, recoverConflict);
  return { state, coordinator, date, controller, saveActiveCalendar };
}

async function prepareEditConflict(options) {
  const context = setupEdit(options);
  await element('openEdit').click();
  element('editDate').value = context.date;
  await element('loadEdit').click();
  await element('editChoices').children[1].click();
  element('editStartTime').value = '10:00';
  element('editEndTime').value = '14:00';
  return context;
}

function findButton(root, text) {
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.shift();
    if (current.textContent === text && current.listeners?.has('click')) return current;
    pending.push(...(current.children || []));
  }
  return null;
}

function pendingTypeNotice() {
  return element('configList').children.find(child => child.className === 'empty-message' && child.attributes?.role === 'status') || null;
}

async function prepareTypeConflict({ persistCalendar, recoverConflict }) {
  resetTestDom();
  const state = {
    activeCalendarId: 'calendar-active',
    calendarRevision: 4,
    calendarConflict: null,
    shiftTypes: [
      { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e' },
      { id: 'M3', code: 'M3', description: 'Pomeriggio', color: '#8fc7f5' },
      { id: 'N', code: 'N', description: 'Notte', color: '#7776b5', archived: true }
    ],
    shifts: { '2026-12-01': [{ id: 'used-shift', kind: 'all-day', typeId: 'M2' }] },
    selectedKey: '2026-12-01',
    shownYear: 2026,
    shownMonth: 11
  };
  const coordinator = createOperationCoordinator();
  const saveActiveCalendar = createActiveCalendarSaver(state, persistCalendar);
  const controller = createConfigController(state, saveActiveCalendar, () => {}, coordinator, recoverConflict);
  await element('openConfig').click();
  return { state, coordinator, controller };
}

async function confirmPrimaryDialog(title) {
  await waitForDialogTitle(title);
  await element('appDialogActions').children[1].click();
}

async function confirmDangerDialog() {
  await waitForDialogTitle('Conferma eliminazione turno');
  await element('appDialogActions').children[1].click();
}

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

test('il rilevamento distingue la navigazione, la selezione e gli orari modificati senza effetti collaterali', async () => {
  const { state, controller } = setupManual();
  assert.equal(controller.hasPendingChanges(), false);
  await element('openManual').click();
  assert.equal(controller.hasPendingChanges(), false);
  await element('startManual').click();
  await element('manualNext').click();
  await element('manualBack').click();
  assert.equal(controller.hasPendingChanges(), false);

  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  assert.equal(controller.hasPendingChanges(), false);
  element('startTime').value = '09:15';
  const before = structuredClone(state);
  const choices = element('manualChoices').children;
  const entries = element('manualDayEntries').children;
  const subtitle = element('manualDateSubtitle').textContent;
  assert.equal(controller.hasPendingChanges(), true);
  assert.equal(controller.hasPendingChanges(), true);
  assert.deepEqual(state, before);
  assert.strictEqual(element('manualChoices').children, choices);
  assert.strictEqual(element('manualDayEntries').children, entries);
  assert.equal(element('manualDateSubtitle').textContent, subtitle);
  assert.equal(element('startTime').value, '09:15');
  assert.equal(element('endTime').value, '16:00');
  assert.equal(element('appDialog').open, false);

  element('startTime').value = '08:00';
  assert.equal(controller.hasPendingChanges(), false);
  await choices[0].click();
  assert.equal(controller.hasPendingChanges(), true);

  const exiting = element('exitManual').click();
  await confirmPrimaryDialog('Uscire senza salvare?');
  await exiting;
  assert.equal(controller.hasPendingChanges(), false);
});

test('gli orari raccolti in una voce rimossa non costituiscono una seconda bozza', async () => {
  const { controller } = await prepareManualSelection();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '22:00';
  element('endTime').value = '06:00';
  const adding = element('addManualEntry').click();
  await waitForDialogTitle('Turno aggiunto');
  await element('appDialogActions').children[0].click();
  await adding;
  assert.equal(controller.hasPendingChanges(), true);

  await element('manualDayEntries').children[0].children[1].click();
  assert.equal(controller.hasPendingChanges(), false);
  element('endTime').value = '07:00';
  assert.equal(controller.hasPendingChanges(), true);
  element('endTime').value = '06:00';
  assert.equal(controller.hasPendingChanges(), false);
});

test('il reset svuota una bozza multi-giorno nascosta e il controller riparte sul calendario attivo', async () => {
  const writes = [];
  let calendarShown = false;
  const { state, controller, coordinator } = await prepareManualSelection({
    showCalendar: () => { calendarShown = true; },
    persistCalendar: async (id, snapshot, revision) => {
      writes.push({ id, shifts: structuredClone(snapshot.shifts), revision });
      return { ok: true, revision: revision + 1 };
    }
  });
  await element('manualNext').click();
  assert.equal(controller.hasPendingChanges(), true);
  assert.equal(element('manualDayEntries').children.length, 0);
  await element('manualChoices').children[0].click();
  await element('manualBack').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '22:00';
  element('endTime').value = '06:00';
  await element('manualBack').click();
  await element('cancelManual').click();
  assert.equal(calendarShown, true);
  assert.equal(controller.hasPendingChanges(), true);

  let acquisitions = 0;
  const run = coordinator.run;
  coordinator.run = operation => {
    acquisitions++;
    return run(operation);
  };
  const before = structuredClone(state);
  const savedShifts = state.shifts;
  const savedTypes = state.shiftTypes;
  controller.resetTransientState();
  controller.resetTransientState();
  assert.equal(controller.hasPendingChanges(), false);
  assert.deepEqual(state, before);
  assert.strictEqual(state.shifts, savedShifts);
  assert.strictEqual(state.shiftTypes, savedTypes);
  assert.equal(writes.length, 0);
  assert.equal(acquisitions, 0);
  assert.equal(element('appDialog').open, false);
  assert.equal(element('manualChoices').children.length, 0);
  assert.equal(element('manualDayEntries').children.length, 0);
  assert.equal(element('manualProgress').style.width, '0%');
  assert.equal(element('startTime').value, '08:00');
  assert.equal(element('endTime').value, '16:00');
  assert.equal(allDayRadio.checked, true);

  state.activeCalendarId = 'calendar-b';
  state.calendarRevision = 0;
  state.shifts = {};
  state.shiftTypes = [{ id: 'B', code: 'B', description: 'Calendario B', color: '#123456' }];
  state.selectedKey = '2026-12-31';
  await element('openManual').click();
  await element('startManual').click();
  assert.equal(element('manualDateSubtitle').textContent, 'Giorno 1 di 1');
  assert.equal(element('manualNext').textContent, 'Termina');
  await element('manualChoices').children[0].click();
  await element('manualNext').click();
  assert.equal(controller.hasPendingChanges(), false);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, 'calendar-b');
  assert.equal(writes[0].revision, 0);
  assert.deepEqual(Object.keys(writes[0].shifts), ['2026-12-31']);
  assert.equal(writes[0].shifts['2026-12-31'][0].typeId, 'B');
});

test('un conflitto nel completamento ripristina lo stato, conserva la bozza e chiama il recupero dopo il rilascio del lock', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let coordinator;
  const context = await prepareManualConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      recoveryCalls++;
      assert.equal(coordinator.busy, false, 'il lock è stato rilasciato prima del recupero');
      assert.deepEqual(context.state.shifts, {
        '2026-11-30': [{ id: 'existing', kind: 'all-day', typeId: 'M2' }]
      });
      return false;
    }
  });
  coordinator = context.coordinator;

  const { finishing } = await beginConfirmedManualFinish();
  await finishing;

  assert.equal(persistCalls, 1, 'nessun retry automatico');
  assert.equal(recoveryCalls, 1);
  assert.equal(context.state.calendarRevision, 4);
  assert.equal(context.state.calendarConflict.calendarId, 'calendar-active');
  assert.equal(context.controller.hasPendingChanges(), true);
  assert.equal(element('manualEntry').style.display, 'block', 'il pannello di inserimento resta aperto');
  assert.equal(element('manualFinish').style.display, 'none', 'non viene mostrata la schermata di completamento');
  assert.equal(element('manualDayEntries').children.length, 1, 'la voce della bozza resta visibile');
  assert.match(element('manualDayEntries').children[0].children[0].textContent, /M2 – Mattina/);
  assert.equal(element('startTime').value, '09:15');
  assert.equal(element('endTime').value, '17:45');
  assert.equal(element('appDialog').open, false, 'nessun dialogo di successo resta aperto');
});

for (const { button, label, date } of [
  { button: 'finishManual', label: 'Completa inserimento', date: '2026-12-01' },
  { button: 'manualNext', label: 'Termina', date: '2026-12-31' }
]) {
  test(`${label} salva la selezione diretta una sola volta dopo conflitto e riallineamento`, { timeout: 5000 }, async () => {
    const attempts = [];
    let recoveries = 0;
    const { state, coordinator, controller } = await prepareManualSelection({
      date,
      persistCalendar: async (_id, snapshot, revision) => {
        attempts.push({ revision, entries: structuredClone(snapshot.shifts[date]) });
        if (attempts.length === 1) return { ok: false, conflict: true };
        return { ok: true, revision: revision + 1 };
      },
      recoverConflict: async () => {
        recoveries++;
        assert.equal(coordinator.busy, false);
        assert.equal(state.shifts[date], undefined);
        state.calendarRevision = 5;
        state.calendarConflict = null;
        return true;
      }
    });

    if (button === 'manualNext') assert.equal(element(button).textContent, label);
    const first = element(button).click();
    if (button === 'finishManual') await confirmPrimaryDialog('Salvare i turni?');
    await first;

    assert.equal(recoveries, 1);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].entries.length, 1);
    assert.equal(state.shifts[date], undefined);
    assert.equal(element('manualDayEntries').children.length, 1);
    assert.equal(controller.hasPendingChanges(), true);

    element('appDialogTitle').textContent = '';
    const retry = element(button).click();
    if (button === 'finishManual') await confirmPrimaryDialog('Salvare i turni?');
    await retry;

    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], { revision: 5, entries: attempts[0].entries });
    assert.deepEqual(state.shifts[date], attempts[0].entries);
    assert.equal(state.calendarRevision, 6);
    assert.equal(controller.hasPendingChanges(), false);
  });
}

test('Termina rivalida la bozza diretta contro un turno sovrapposto caricato durante il riallineamento', async () => {
  const date = '2026-12-31';
  const remoteDate = '2026-12-30';
  const remote = {
    id: 'remote', kind: 'timed', typeId: 'M2',
    startTime: '22:00', endDate: date, endTime: '06:00'
  };
  let persistCalls = 0;
  const { state } = await prepareManualSelection({
    date,
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true };
    },
    recoverConflict: async () => {
      state.shifts[remoteDate] = [remote];
      state.calendarRevision = 5;
      state.calendarConflict = null;
      return true;
    }
  });

  await element('manualNext').click();
  const retry = element('manualNext').click();
  await waitForDialogTitle('Conflitto tra turni');
  assert.ok(element('appDialogMessage').textContent.endsWith(`(${remoteDate}). Nessun dato salvato è stato modificato.`));
  await element('appDialogActions').children[0].click();
  await retry;
  assert.equal(persistCalls, 1);
  assert.deepEqual(state.shifts[remoteDate], [remote]);
  assert.equal(state.shifts[date], undefined);
  assert.equal(element('manualDayEntries').children.length, 1);
});

test('Completa inserimento conserva la bozza diretta dopo un errore ordinario e permette di salvarla', async () => {
  const date = '2026-12-01';
  let persistCalls = 0;
  const { state, controller } = await prepareManualSelection({
    date,
    persistCalendar: async (_id, _snapshot, revision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, error: new Error('Scrittura fallita.') };
      return { ok: true, revision: revision + 1 };
    }
  });

  const { finishing } = await beginConfirmedManualFinish();
  await waitForDialogTitle('Salvataggio non riuscito');
  await element('appDialogActions').children[0].click();
  await finishing;
  assert.equal(state.shifts[date], undefined);
  assert.equal(element('manualDayEntries').children.length, 1);
  assert.equal(controller.hasPendingChanges(), true);

  const { finishing: retry } = await beginConfirmedManualFinish();
  await retry;
  assert.equal(persistCalls, 2);
  assert.equal(state.shifts[date].length, 1);
  assert.equal(controller.hasPendingChanges(), false);
});

test('Avanti e Indietro conservano la bozza e Aggiungi turno mantiene una selezione non valida fino alla correzione', async () => {
  const { state } = await prepareManualSelection({
    persistCalendar: async (_id, _snapshot, revision) => ({ ok: true, revision: revision + 1 })
  });

  assert.equal(element('manualNext').textContent, 'Avanti');
  await element('manualNext').click();
  assert.equal(element('manualDayEntries').children.length, 0);
  await element('manualChoices').children[0].click();
  await element('manualBack').click();
  assert.equal(element('manualDayEntries').children.length, 1);
  await element('manualNext').click();
  assert.equal(element('manualDayEntries').children.length, 1);
  await element('manualNext').click();

  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  await element('manualChoices').children[0].click();
  element('startTime').value = '';
  const invalid = element('addManualEntry').click();
  await waitForDialogTitle('Orari mancanti');
  await element('appDialogActions').children[0].click();
  await invalid;
  assert.equal(element('manualDayEntries').children.length, 0);

  element('startTime').value = '08:00';
  const adding = element('addManualEntry').click();
  await waitForDialogTitle('Turno aggiunto');
  await element('appDialogActions').children[0].click();
  await adding;
  assert.equal(element('manualDayEntries').children.length, 1);

  const { finishing } = await beginConfirmedManualFinish();
  await finishing;
  assert.deepEqual(Object.keys(state.shifts).filter(date => date.startsWith('2026-12')), [
    '2026-12-01', '2026-12-02', '2026-12-03'
  ]);
  assert.equal(state.shifts['2026-12-03'][0].kind, 'timed');
});

test('dopo il riallineamento la bozza resta separata e viene rivalidata contro turni aggiornati', async () => {
  let persistCalls = 0;
  let recoverCalls = 0;
  let coordinator;
  let state;
  const context = await prepareManualConflict({
    persistCalendar: async (_id, _snapshot, expectedRevision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
      return { ok: true, backend: 'indexedDB', revision: expectedRevision + 1 };
    },
    recoverConflict: async () => {
      recoverCalls++;
      assert.equal(coordinator.busy, false);
      state.shifts = {
        '2026-12-01': [{ id: 'remote-shift', kind: 'all-day', typeId: 'M2' }]
      };
      state.calendarRevision = 10;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  coordinator = context.coordinator;

  const { finishing } = await beginConfirmedManualFinish();
  await finishing;
  assert.equal(persistCalls, 1, 'il recupero non salva automaticamente la bozza');
  assert.equal(recoverCalls, 1);
  assert.equal(state.calendarRevision, 10);
  assert.equal(state.shifts['2026-12-01'][0].id, 'remote-shift');
  assert.equal(element('manualDayEntries').children.length, 1, 'la bozza non è stata applicata né rimossa');

  const { finishing: retry } = await beginConfirmedManualFinish();
  await waitForDialogTitle('Conflitto tra turni');
  await element('appDialogActions').children[0].click();
  await retry;

  assert.equal(persistCalls, 1, 'la sovrapposizione aggiornata blocca il successivo salvataggio');
  assert.equal(state.shifts['2026-12-01'][0].id, 'remote-shift');
  assert.equal(element('manualDayEntries').children.length, 1);
});

test('dopo un riallineamento riuscito il salvataggio riparte soltanto su richiesta esplicita', async () => {
  let persistCalls = 0;
  let recoverCalls = 0;
  let coordinator;
  let state;
  const context = await prepareManualConflict({
    persistCalendar: async (_id, _snapshot, expectedRevision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
      return { ok: true, backend: 'indexedDB', revision: expectedRevision + 1 };
    },
    recoverConflict: async () => {
      recoverCalls++;
      assert.equal(coordinator.busy, false);
      state.shifts = { '2026-11-30': [{ id: 'existing', kind: 'all-day', typeId: 'M2' }] };
      state.calendarRevision = 10;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  coordinator = context.coordinator;

  const { finishing } = await beginConfirmedManualFinish();
  await finishing;
  assert.equal(persistCalls, 1, 'il caricamento non deve salvare la bozza');
  assert.equal(recoverCalls, 1);
  assert.equal(state.shifts['2026-12-01'], undefined);
  assert.equal(element('manualDayEntries').children.length, 1);

  const { finishing: explicitSave } = await beginConfirmedManualFinish();
  await explicitSave;
  assert.equal(persistCalls, 2);
  assert.equal(state.calendarRevision, 11);
  assert.equal(state.shifts['2026-12-01'].length, 1);
  assert.equal(state.shifts['2026-12-01'][0].typeId, 'M2');
  assert.equal(element('manualFinish').style.display, 'block');
});

test('un salvataggio sospeso mantiene il blocco e consente di restare con la bozza', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let coordinator;
  const context = await prepareManualConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      recoveryCalls++;
      assert.equal(coordinator.busy, false);
      return false;
    }
  });
  coordinator = context.coordinator;
  context.state.calendarConflict = { calendarId: 'calendar-active', expectedRevision: 4 };

  const { finishing } = await beginConfirmedManualFinish();
  await finishing;
  assert.equal(persistCalls, 0, 'pending-realignment deve essere respinto prima della persistenza');
  assert.equal(recoveryCalls, 1);
  assert.equal(context.state.calendarRevision, 4);
  assert.equal(context.state.calendarConflict.calendarId, 'calendar-active');
  assert.equal(context.state.shifts['2026-12-01'], undefined);
  assert.equal(element('manualEntry').style.display, 'block');
  assert.equal(element('manualDayEntries').children.length, 1);
  assert.equal(element('startTime').value, '09:15');
  assert.equal(element('endTime').value, '17:45');
});

for (const { archived, unavailableLabel } of [
  { archived: true, unavailableLabel: 'Tipologia archiviata' },
  { archived: false, unavailableLabel: 'Tipologia non disponibile' }
]) {
  test(`${unavailableLabel} dopo il riallineamento: la bozza resta correggibile con le nuove scelte`, async () => {
    const date = '2026-12-01';
    const replacement = { id: 'P', code: 'P', description: 'Pomeriggio', color: '#8fc7f5' };
    let persistCalls = 0;
    const { state } = await prepareManualConflict({
      persistCalendar: async (_id, _snapshot, revision) => {
        persistCalls++;
        if (persistCalls === 1) return { ok: false, conflict: true };
        return { ok: true, revision: revision + 1 };
      },
      recoverConflict: async () => {
        state.shiftTypes = archived ? [{ ...state.shiftTypes[0], archived: true }, replacement] : [replacement];
        state.calendarRevision = 6;
        state.calendarConflict = null;
        return true;
      }
    });

    const { finishing } = await beginConfirmedManualFinish();
    await finishing;
    const draft = element('manualDayEntries');
    const choices = element('manualChoices');
    assert.equal(persistCalls, 1);
    assert.equal(state.shifts[date], undefined);
    assert.equal(draft.children.length, 1);
    assert.ok(draft.children[0].children[0].textContent.includes(unavailableLabel));
    assert.equal(choices.children.length, 1);
    assert.match(choices.children[0].innerHTML, /Pomeriggio/);
    assert.equal(element('startTime').value, '09:15');
    assert.equal(element('endTime').value, '17:45');

    const { finishing: blocked } = await beginConfirmedManualFinish();
    await waitForDialogTitle('Tipologia non disponibile');
    await element('appDialogActions').children[0].click();
    await blocked;
    assert.equal(persistCalls, 1);
    assert.equal(draft.children.length, 1);

    await draft.children[0].children[1].click();
    const empty = element('finishManual').click();
    await waitForDialogTitle('Nessun turno inserito');
    await element('appDialogActions').children[0].click();
    await empty;
    assert.equal(persistCalls, 1);

    await choices.children[0].click();
    const { finishing: retry } = await beginConfirmedManualFinish();
    await retry;
    assert.equal(persistCalls, 2);
    assert.equal(state.shifts['2026-11-30'][0].id, 'existing');
    assert.equal(state.shifts[date].length, 1);
    assert.equal(state.shifts[date][0].typeId, replacement.id);
  });
}

test('la modifica confronta tipologia e orari caricati e resta pendente dopo un errore a pannello chiuso', async () => {
  let closed = false;
  const { state, controller } = setupEdit({
    persistCalendar: async () => ({ ok: false, error: new Error('Scrittura fallita.') }),
    showCalendar: () => { closed = true; }
  });
  assert.equal(controller.hasPendingChanges(), false);
  await element('openEdit').click();
  assert.equal(controller.hasPendingChanges(), false);
  await element('loadEdit').click();
  assert.equal(controller.hasPendingChanges(), false);

  await element('editChoices').children[1].click();
  assert.equal(controller.hasPendingChanges(), true);
  await element('editChoices').children[0].click();
  assert.equal(controller.hasPendingChanges(), false);
  element('editEndTime').value = '13:00';
  assert.equal(controller.hasPendingChanges(), true);
  element('editEndTime').value = '12:00';
  assert.equal(controller.hasPendingChanges(), false);

  element('editStartTime').value = '09:00';
  const before = structuredClone(state);
  const choices = element('editChoices').children;
  assert.equal(controller.hasPendingChanges(), true);
  assert.deepEqual(state, before);
  assert.equal(element('editStartTime').value, '09:00');
  assert.strictEqual(element('editChoices').children, choices);
  const saving = element('saveEdit').click();
  await waitForDialogTitle('Modifica non salvata');
  await element('appDialogActions').children[0].click();
  await saving;
  await element('backEdit').click();
  await element('cancelEdit').click();
  assert.equal(closed, true);
  assert.equal(controller.hasPendingChanges(), true);
  assert.deepEqual(state, before);
});

test('il conflitto in modifica ripristina i dati e conserva identità e orari proposti dopo il rilascio del lock', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let coordinator;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async options => {
      recoveryCalls++;
      assert.equal(options.operation, 'edit');
      assert.equal(coordinator.busy, false);
      assert.deepEqual(state.shifts['2026-12-01'], [
        { id: 'shift-edit', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' }
      ]);
      return false;
    }
  });
  state = context.state;
  coordinator = context.coordinator;

  await element('saveEdit').click();
  assert.equal(persistCalls, 1);
  assert.equal(recoveryCalls, 1);
  assert.equal(state.calendarRevision, 4);
  assert.equal(state.calendarConflict.calendarId, 'calendar-active');
  assert.equal(element('editEntry').style.display, 'block');
  assert.equal(context.controller.hasPendingChanges(), true);
  assert.equal(element('editDone').style.display, 'none');
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(element('editEndTime').value, '14:00');
  assert.equal(element('appDialog').open, false);
  assert.equal(state.shifts[context.date][0].typeId, 'M2');
});

test('pending-realignment in modifica non chiama la persistenza e conserva la proposta', async () => {
  let persistCalls = 0;
  let recoverCalls = 0;
  let coordinator;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Non deve essere invocato.') };
    },
    recoverConflict: async options => {
      recoverCalls++;
      assert.equal(options.operation, 'edit');
      assert.equal(coordinator.busy, false);
      return false;
    }
  });
  coordinator = context.coordinator;
  context.state.calendarConflict = { calendarId: 'calendar-active', expectedRevision: 4 };

  await element('saveEdit').click();
  assert.equal(persistCalls, 0);
  assert.equal(recoverCalls, 1);
  assert.equal(context.state.calendarRevision, 4);
  assert.deepEqual(context.state.shifts[context.date], [
    { id: 'shift-edit', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' }
  ]);
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(element('editEndTime').value, '14:00');
});

test('dopo il riallineamento la modifica mostra i valori remoti ma conserva la proposta fino a un nuovo salvataggio esplicito', async () => {
  let persistCalls = 0;
  let coordinator;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async (_id, _snapshot, expectedRevision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
      return { ok: true, backend: 'indexedDB', revision: expectedRevision + 1 };
    },
    recoverConflict: async options => {
      assert.equal(options.operation, 'edit');
      assert.equal(coordinator.busy, false);
      state.shifts[context.date] = [
        { id: 'shift-edit', kind: 'timed', typeId: 'M2', startTime: '07:00', endTime: '11:00' }
      ];
      state.calendarRevision = 9;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  coordinator = context.coordinator;

  const firstSave = element('saveEdit').click();
  await waitForDialogTitle('Turno aggiornato in un’altra sessione');
  const warning = element('appDialogMessage').textContent;
  assert.match(warning, /07:00–11:00/);
  assert.match(warning, /10:00–14:00/);
  assert.equal(persistCalls, 1, 'il riallineamento non riprova il salvataggio');
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(element('editEndTime').value, '14:00');
  assert.match(element('currentShift').textContent, /07:00–11:00/);
  await element('appDialogActions').children[0].click();
  await firstSave;

  await element('saveEdit').click();
  assert.equal(persistCalls, 2);
  assert.equal(state.calendarRevision, 10);
  assert.deepEqual(state.shifts[context.date][0], {
    id: 'shift-edit', kind: 'timed', typeId: 'M3', startTime: '10:00', endTime: '14:00'
  });
  assert.equal(element('editDone').style.display, 'block');
});

test('se il turno modificato è stato eliminato altrove non viene ricreato', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      state.shifts = {};
      state.calendarRevision = 5;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  const firstSave = element('saveEdit').click();
  await waitForDialogTitle('Turno non più presente');
  assert.match(element('appDialogMessage').textContent, /non possono ricreare il turno/);
  assert.equal(persistCalls, 1);
  assert.deepEqual(state.shifts, {});
  assert.equal(element('editStartTime').value, '10:00');
  await element('appDialogActions').children[0].click();
  await firstSave;

  const secondSave = element('saveEdit').click();
  await waitForDialogTitle('Nessun turno trovato');
  assert.equal(persistCalls, 1, 'un ID non più presente non può generare una nuova voce');
  await element('appDialogActions').children[0].click();
  await secondSave;
});

test('una tipologia proposta archiviata dopo il conflitto deve essere sostituita prima del nuovo salvataggio', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      state.shiftTypes[1] = { ...state.shiftTypes[1], archived: true };
      state.calendarRevision = 6;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  await element('saveEdit').click();
  const save = element('saveEdit').click();
  await waitForDialogTitle('Tipologia non disponibile');
  assert.equal(persistCalls, 1, 'la seconda azione non deve raggiungere la persistenza');
  assert.equal(state.shifts[context.date][0].typeId, 'M2');
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(element('editEndTime').value, '14:00');
  await element('appDialogActions').children[0].click();
  await save;
});

test('una tipologia proposta rimossa dopo il conflitto non può essere salvata ma i campi restano correggibili', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      state.shiftTypes = [state.shiftTypes[0]];
      state.calendarRevision = 6;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  await element('saveEdit').click();
  const save = element('saveEdit').click();
  await waitForDialogTitle('Tipologia non disponibile');
  assert.equal(persistCalls, 1);
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(element('editEndTime').value, '14:00');
  assert.equal(state.shifts[context.date][0].typeId, 'M2');
  await element('appDialogActions').children[0].click();
  await save;
});

test('un conflitto in eliminazione non elimina dopo il riallineamento e richiede una nuova conferma', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let coordinator;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async (_id, _snapshot, expectedRevision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
      return { ok: true, backend: 'indexedDB', revision: expectedRevision + 1 };
    },
    recoverConflict: async options => {
      recoveryCalls++;
      assert.equal(options.operation, 'delete');
      assert.equal(coordinator.busy, false);
      state.shifts[context.date] = [
        { id: 'shift-edit', kind: 'timed', typeId: 'M3', startTime: '09:00', endTime: '13:00' }
      ];
      state.calendarRevision = 8;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  coordinator = context.coordinator;

  const deletion = element('deleteSelectedShift').click();
  await confirmDangerDialog();
  await waitForDialogTitle('Turno aggiornato in un’altra sessione');
  assert.match(element('appDialogMessage').textContent, /M3 – Pomeriggio, 09:00–13:00/);
  assert.equal(persistCalls, 1, 'il riallineamento non ripete la cancellazione');
  assert.equal(recoveryCalls, 1);
  await element('appDialogActions').children[0].click();
  await deletion;
  assert.equal(state.shifts[context.date][0].id, 'shift-edit');
  assert.equal(element('editEntry').style.display, 'block');
  assert.equal(context.controller.hasPendingChanges(), true);

  const explicitDeletion = element('deleteSelectedShift').click();
  await waitForDialogTitle('Conferma eliminazione turno');
  assert.match(element('appDialogMessage').textContent, /M3 – Pomeriggio, 09:00–13:00/);
  await element('appDialogActions').children[1].click();
  await waitForDialogTitle('Turno eliminato');
  await element('appDialogActions').children[0].click();
  await explicitDeletion;
  assert.equal(persistCalls, 2);
  assert.equal(state.shifts[context.date], undefined);
  assert.equal(state.calendarRevision, 9);
  assert.equal(context.controller.hasPendingChanges(), false);
});

test('se il turno da eliminare è già scomparso dopo il riallineamento non avvengono altre scritture', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      state.shifts = {};
      state.calendarRevision = 7;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  await element('editTimedEntries').children[0].click();
  assert.equal(context.controller.hasPendingChanges(), false);

  const deletion = element('deleteSelectedShift').click();
  await confirmDangerDialog();
  await waitForDialogTitle('Turno già eliminato');
  assert.equal(persistCalls, 1);
  assert.deepEqual(state.shifts, {});
  await element('appDialogActions').children[0].click();
  await deletion;
  assert.equal(context.controller.hasPendingChanges(), false);

  const secondDeletion = element('deleteSelectedShift').click();
  await waitForDialogTitle('Giornata non disponibile');
  assert.equal(persistCalls, 1);
  await element('appDialogActions').children[0].click();
  await secondDeletion;
});

test('errore di ricarica durante una modifica conserva snapshot, revisione e proposta', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareEditConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => false
  });
  state = context.state;

  await element('saveEdit').click();
  assert.equal(persistCalls, 1);
  assert.equal(state.calendarRevision, 4);
  assert.equal(state.calendarConflict.calendarId, 'calendar-active');
  assert.deepEqual(state.shifts[context.date], [
    { id: 'shift-edit', kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' }
  ]);
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(element('editEndTime').value, '14:00');
  assert.equal(element('editEntry').style.display, 'block');
});

test('la configurazione distingue un modulo nuovo o precompilato dalle modifiche e si pulisce dopo il salvataggio', async () => {
  const { controller, state } = await prepareTypeConflict({
    persistCalendar: async (_id, _snapshot, revision) => ({ ok: true, revision: revision + 1 })
  });
  assert.equal(controller.hasPendingChanges(), false);
  element('typeCode').value = 'X';
  assert.equal(controller.hasPendingChanges(), true);
  element('typeCode').value = '';
  assert.equal(controller.hasPendingChanges(), false);

  await findButton(element('configList'), 'Modifica').click();
  assert.equal(controller.hasPendingChanges(), false);
  for (const [id, value] of [['typeCode', 'XM'], ['typeDescription', 'Nuova'], ['typeColor', '#123456']]) {
    const field = element(id);
    const loadedValue = field.value;
    field.value = value;
    assert.equal(controller.hasPendingChanges(), true);
    field.value = loadedValue;
    assert.equal(controller.hasPendingChanges(), false);
  }

  await element('openConfig').click();
  element('typeCode').value = 'X';
  element('typeDescription').value = 'Nuova';
  await element('cancelConfig').click();
  assert.equal(controller.hasPendingChanges(), true);
  await element('openConfig').click();
  element('typeCode').value = 'X';
  element('typeDescription').value = 'Nuova';
  const saving = element('saveType').click();
  await waitForDialogTitle('Tipologia salvata');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(controller.hasPendingChanges(), false);
  assert.ok(state.shiftTypes.some(type => type.code === 'X'));
});

test('il reset di modifica e configurazione elimina le intenzioni senza scritture e consente di usare il nuovo calendario', async () => {
  const writes = [];
  const recover = async () => false;
  const { state, coordinator, date, controller: edit, saveActiveCalendar } = setupEdit({
    persistCalendar: async (id, snapshot, revision) => {
      writes.push({ id, snapshot: structuredClone(snapshot), revision });
      if (writes.length === 1) return { ok: false, conflict: true };
      return { ok: true, revision: revision + 1 };
    },
    recoverConflict: recover
  });
  const config = createConfigController(state, saveActiveCalendar, () => {}, coordinator, recover);
  await element('openEdit').click();
  await element('loadEdit').click();
  assert.equal(edit.hasPendingChanges(), false);
  const deletion = element('deleteSelectedShift').click();
  await confirmDangerDialog();
  await deletion;
  assert.equal(edit.hasPendingChanges(), true);
  await element('backEdit').click();
  await element('cancelEdit').click();
  assert.equal(edit.hasPendingChanges(), true);
  element('editStartTime').value = '09:00';

  await element('openConfig').click();
  const archive = findButton(element('configList'), 'Archivia').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await archive;
  assert.ok(pendingTypeNotice());
  element('typeCode').value = 'X';
  await element('cancelConfig').click();
  assert.equal(config.hasPendingChanges(), true);
  assert.equal(writes.length, 1, 'il conflitto sospende la seconda operazione');

  const before = structuredClone(state);
  const { shifts, shiftTypes } = state;
  let acquisitions = 0;
  const run = coordinator.run;
  coordinator.run = operation => {
    acquisitions++;
    return run(operation);
  };
  edit.resetTransientState();
  config.resetTransientState();
  edit.resetTransientState();
  config.resetTransientState();
  assert.equal(edit.hasPendingChanges(), false);
  assert.equal(config.hasPendingChanges(), false);
  assert.deepEqual(state, before);
  assert.strictEqual(state.shifts, shifts);
  assert.strictEqual(state.shiftTypes, shiftTypes);
  assert.equal(writes.length, 1);
  assert.equal(acquisitions, 0);
  assert.equal(element('appDialog').open, false);
  assert.equal(element('editStartTime').value, '');
  assert.equal(element('editEndTime').value, '');
  assert.equal(element('deleteSelectedShift').hidden, true);
  assert.equal(element('editTimedEntries').children.length, 0);
  assert.equal(element('editChoices').children.length, 0);
  assert.equal(element('configList').children.length, 0);
  assert.equal(element('typeCode').value, '');
  assert.equal(element('typeDescription').value, '');
  assert.equal(element('typeColor').value, '#f5d76e');

  state.activeCalendarId = 'calendar-b';
  state.calendarRevision = 0;
  state.calendarConflict = null;
  state.shifts = {
    [date]: [{ id: 'shift-edit', kind: 'timed', typeId: 'B', startTime: '15:00', endTime: '18:00' }]
  };
  state.shiftTypes = [{ id: 'B', code: 'B', description: 'Calendario B', color: '#123456' }];
  await element('openEdit').click();
  await element('loadEdit').click();
  assert.equal(element('editStartTime').value, '15:00');
  assert.equal(edit.hasPendingChanges(), false);
  element('editStartTime').value = '16:00';
  await element('saveEdit').click();
  assert.equal(edit.hasPendingChanges(), false);
  assert.equal(writes[1].id, 'calendar-b');
  assert.equal(writes[1].revision, 0);
  assert.equal(writes[1].snapshot.shifts[date][0].typeId, 'B');

  await element('openConfig').click();
  element('typeCode').value = 'X';
  element('typeDescription').value = 'Nuova tipologia';
  const saving = element('saveType').click();
  await waitForDialogTitle('Tipologia salvata');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(config.hasPendingChanges(), false);
  assert.equal(writes[2].id, 'calendar-b');
  assert.equal(writes[2].revision, 1);
  assert.deepEqual(writes[2].snapshot.shiftTypes.map(type => type.code), ['B', 'X']);
});

test('conflitto in creazione ripristina lo snapshot e il retry esplicito rivalida la sigla', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let coordinator;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async options => {
      recoveryCalls++;
      assert.equal(options.operation, 'types');
      assert.equal(options.intent, 'create');
      assert.equal(coordinator.busy, false);
      assert.equal(state.shiftTypes.some(type => type.code === 'R2'), false, 'la creazione tentata è stata annullata');
      state.shiftTypes.push({ id: 'remote-R2', code: 'R2', description: 'Remoto', color: '#7776b5' });
      state.calendarRevision = 5;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  coordinator = context.coordinator;
  element('typeCode').value = 'R2';
  element('typeDescription').value = 'Riposo breve';
  element('typeColor').value = '#c5a5ed';

  const firstSave = element('saveType').click();
  await waitForDialogTitle('Operazione sulle tipologie da verificare');
  assert.equal(persistCalls, 1, 'il recupero non ripete la scrittura');
  assert.equal(element('typeCode').value, 'R2');
  assert.equal(element('typeDescription').value, 'Riposo breve');
  assert.equal(state.shiftTypes.filter(type => type.code === 'R2').length, 1);
  await element('appDialogActions').children[0].click();
  await firstSave;

  const retry = element('saveType').click();
  await waitForDialogTitle('Sigla già utilizzata');
  assert.equal(persistCalls, 1, 'la rivalidazione blocca la sigla diventata duplicata');
  assert.equal(element('typeDescription').value, 'Riposo breve');
  await element('appDialogActions').children[0].click();
  await retry;
});

test('conflitto nella modifica/versionamento non duplica lo storico e rileva la versione archiviata altrove', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async options => {
      assert.equal(options.intent, 'version');
      const current = state.shiftTypes.find(type => type.id === 'M2');
      Object.assign(current, { description: 'Mattina aggiornata altrove', archived: true });
      state.calendarRevision = 6;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  await findButton(element('configList'), 'Modifica').click();
  element('typeCode').value = 'M2X';
  element('typeDescription').value = 'Mattina estesa';
  element('typeColor').value = '#c5a5ed';

  const saving = element('saveType').click();
  await confirmPrimaryDialog('Crea una nuova versione');
  await waitForDialogTitle('Operazione sulle tipologie da verificare');
  assert.equal(persistCalls, 1);
  assert.equal(state.shiftTypes.filter(type => type.id === 'M2').length, 1, 'nessuna versione pendente è stata duplicata');
  assert.equal(state.shiftTypes.some(type => type.code === 'M2X'), false);
  assert.equal(element('typeDescription').value, 'Mattina estesa');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(context.controller.hasPendingChanges(), true);

  const retry = element('saveType').click();
  await waitForDialogTitle('Tipologia non disponibile');
  assert.equal(persistCalls, 1, 'una tipologia archiviata non viene modificata/versionata di nuovo');
  assert.equal(element('typeDescription').value, 'Mattina estesa');
  await element('appDialogActions').children[0].click();
  await retry;
});

test('conflitto in archiviazione non archivia automaticamente e consente una nuova azione esplicita', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let coordinator;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async (_id, _snapshot, expectedRevision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
      return { ok: true, backend: 'indexedDB', revision: expectedRevision + 1 };
    },
    recoverConflict: async options => {
      recoveryCalls++;
      assert.equal(options.intent, 'archive');
      assert.equal(coordinator.busy, false);
      assert.equal(state.shiftTypes.find(type => type.id === 'M2').archived, undefined, 'il primo tentativo è stato ripristinato');
      state.calendarRevision = 7;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;
  coordinator = context.coordinator;

  const archive = findButton(element('configList'), 'Archivia').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await archive;
  assert.equal(persistCalls, 1);
  assert.equal(recoveryCalls, 1);
  assert.equal(state.shiftTypes.find(type => type.id === 'M2').archived, undefined);

  const retry = findButton(pendingTypeNotice(), 'Riprova operazione').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await waitForDialogTitle('Tipologia archiviata');
  await element('appDialogActions').children[0].click();
  await retry;
  assert.equal(persistCalls, 2);
  assert.equal(state.shiftTypes.find(type => type.id === 'M2').archived, true);
});

test('intenzione di archiviazione resta visibile dopo Resta qui ed è annullabile', async () => {
  let persistCalls = 0;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => false
  });

  const archive = findButton(element('configList'), 'Archivia').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await archive;
  const notice = pendingTypeNotice();
  assert.ok(notice);
  assert.match(notice.children[0].textContent, /archiviazione della tipologia M2 — Mattina/);
  assert.equal(persistCalls, 1);

  await findButton(notice, 'Annulla operazione').click();
  assert.equal(pendingTypeNotice(), null);
  assert.equal(context.state.shiftTypes.find(type => type.id === 'M2').archived, undefined);
});

test('conflitto in riattivazione rivalida una sigla divenuta duplicata', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async options => {
      assert.equal(options.intent, 'reactivate');
      state.shiftTypes.push({ id: 'remote-N', code: 'N', description: 'Notte attiva', color: '#7776b5' });
      state.calendarRevision = 8;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  const reactivate = findButton(element('configList'), 'Riattiva').click();
  await waitForDialogTitle('Operazione sulle tipologie da verificare');
  assert.equal(persistCalls, 1);
  assert.equal(state.shiftTypes.find(type => type.id === 'N').archived, true);
  await element('appDialogActions').children[0].click();
  await reactivate;

  const retry = findButton(pendingTypeNotice(), 'Riprova operazione').click();
  await waitForDialogTitle('Operazione non più disponibile');
  assert.equal(persistCalls, 1);
  await element('appDialogActions').children[0].click();
  await retry;
});

test('conflitto in eliminazione rileva che la tipologia è stata usata e rimuove l’azione Elimina', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async options => {
      assert.equal(options.intent, 'delete');
      state.shifts['2026-12-02'] = [{ id: 'new-use', kind: 'all-day', typeId: 'M3' }];
      state.calendarRevision = 9;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  const deletion = findButton(element('configList'), 'Elimina').click();
  await confirmPrimaryDialog('Elimina tipologia');
  await waitForDialogTitle('Operazione sulle tipologie da verificare');
  assert.equal(persistCalls, 1);
  assert.equal(state.shiftTypes.some(type => type.id === 'M3'), true);
  assert.equal(findButton(element('configList'), 'Elimina'), null);
  assert.ok(findButton(element('configList'), 'Archivia'));
  assert.match(element('appDialogMessage').textContent, /utilizzata nel frattempo/);
  await element('appDialogActions').children[0].click();
  await deletion;
});

test('intenzione di eliminazione resta dopo il refresh riuscito e retry controlla ancora l’utilizzo', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      state.shifts['2026-12-02'] = [{ id: 'remote-use', kind: 'all-day', typeId: 'M3' }];
      state.calendarRevision = 10;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  const deletion = findButton(element('configList'), 'Elimina').click();
  await confirmPrimaryDialog('Elimina tipologia');
  await waitForDialogTitle('Operazione sulle tipologie da verificare');
  assert.equal(persistCalls, 1);
  await element('appDialogActions').children[0].click();
  await deletion;

  const notice = pendingTypeNotice();
  assert.ok(notice);
  assert.match(notice.children[0].textContent, /eliminazione della tipologia M3 — Pomeriggio/);
  assert.equal(state.shiftTypes.some(type => type.id === 'M3'), true, 'il refresh non elimina automaticamente');

  const retry = findButton(notice, 'Riprova operazione').click();
  await waitForDialogTitle('Operazione non più disponibile');
  assert.equal(persistCalls, 1);
  assert.equal(state.shiftTypes.some(type => type.id === 'M3'), true);
  await element('appDialogActions').children[0].click();
  await retry;
  assert.ok(pendingTypeNotice(), 'l’intenzione resta disponibile finché non viene annullata');
});

test('una tipologia eliminata altrove non viene ricreata dal retry pendente', async () => {
  let persistCalls = 0;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => {
      state.shiftTypes = state.shiftTypes.filter(type => type.id !== 'M3');
      state.calendarRevision = 11;
      state.calendarConflict = null;
      return true;
    }
  });
  state = context.state;

  element('appDialogTitle').textContent = 'Dialogo chiuso';
  const deletion = findButton(element('configList'), 'Elimina').click();
  await confirmPrimaryDialog('Elimina tipologia');
  await waitForDialogTitle('Operazione sulle tipologie da verificare');
  assert.match(element('appDialogMessage').textContent, /già stata eliminata da un'altra sessione/);
  await element('appDialogActions').children[0].click();
  await deletion;
  assert.ok(pendingTypeNotice());
  assert.equal(state.shiftTypes.some(type => type.id === 'M3'), false);

  element('appDialogTitle').textContent = 'Dialogo chiuso';
  const retry = findButton(pendingTypeNotice(), 'Riprova operazione').click();
  await waitForDialogTitle('Operazione non più disponibile');
  assert.match(element('appDialogMessage').textContent, /non esiste più/);
  assert.equal(persistCalls, 1);
  assert.equal(state.shiftTypes.some(type => type.id === 'M3'), false);
  await element('appDialogActions').children[0].click();
  await retry;
  assert.ok(pendingTypeNotice(), 'l’intenzione non valida resta annullabile');
});

test('intenzione di riattivazione resta dopo refresh fallito e un’altra operazione non la sostituisce', async () => {
  let persistCalls = 0;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => false
  });

  const reactivate = findButton(element('configList'), 'Riattiva').click();
  await reactivate;
  const notice = pendingTypeNotice();
  assert.ok(notice);
  assert.match(notice.children[0].textContent, /riattivazione della tipologia N — Notte/);

  const edit = findButton(element('configList'), 'Modifica').click();
  await waitForDialogTitle('Operazione sulle tipologie in sospeso');
  assert.equal(element('typeCode').value, '', 'l’intenzione di riattivazione non viene sostituita da un edit');
  await element('appDialogActions').children[0].click();
  await edit;
  assert.ok(pendingTypeNotice());
  assert.equal(persistCalls, 1);
  assert.equal(context.state.shiftTypes.find(type => type.id === 'N').archived, true);
});

test('retry esplicito di eliminazione richiede una nuova conferma e annullare la conferma conserva l’intenzione', async () => {
  let persistCalls = 0;
  const context = await prepareTypeConflict({
    persistCalendar: async (_id, _snapshot, expectedRevision) => {
      persistCalls++;
      if (persistCalls === 1) return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
      return { ok: true, backend: 'indexedDB', revision: expectedRevision + 1 };
    },
    recoverConflict: async () => {
      context.state.calendarRevision = 12;
      context.state.calendarConflict = null;
      return true;
    }
  });

  const deletion = findButton(element('configList'), 'Elimina').click();
  await confirmPrimaryDialog('Elimina tipologia');
  await deletion;
  assert.ok(pendingTypeNotice());
  assert.equal(context.state.shiftTypes.some(type => type.id === 'M3'), true);

  element('appDialogTitle').textContent = 'Dialogo chiuso';
  const canceledRetry = findButton(pendingTypeNotice(), 'Riprova operazione').click();
  await waitForDialogTitle('Elimina tipologia');
  assert.equal(persistCalls, 1, 'nessuna scrittura prima della nuova conferma');
  await element('appDialogActions').children[0].click();
  await canceledRetry;
  assert.ok(pendingTypeNotice(), 'annullare la conferma lascia recuperabile l’intenzione');
  assert.equal(context.state.shiftTypes.some(type => type.id === 'M3'), true);

  element('appDialogTitle').textContent = 'Dialogo chiuso';
  const confirmedRetry = findButton(pendingTypeNotice(), 'Riprova operazione').click();
  await waitForDialogTitle('Elimina tipologia');
  await element('appDialogActions').children[1].click();
  await waitForDialogTitle('Tipologia eliminata');
  await element('appDialogActions').children[0].click();
  await confirmedRetry;
  assert.equal(persistCalls, 2);
  assert.equal(context.state.shiftTypes.some(type => type.id === 'M3'), false);
  assert.equal(pendingTypeNotice(), null);
});

test('Resta qui e ricarica fallita conservano form, snapshot e blocco dei salvataggi delle tipologie', async () => {
  let persistCalls = 0;
  let recoveryCalls = 0;
  let state;
  const context = await prepareTypeConflict({
    persistCalendar: async () => {
      persistCalls++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async options => {
      recoveryCalls++;
      assert.equal(options.operation, 'types');
      return false;
    }
  });
  state = context.state;
  const previousTypes = state.shiftTypes;
  element('typeCode').value = 'R2';
  element('typeDescription').value = 'Riposo breve';
  element('typeColor').value = '#c5a5ed';

  await element('saveType').click();
  assert.equal(persistCalls, 1);
  assert.equal(recoveryCalls, 1);
  assert.equal(state.shiftTypes, previousTypes);
  assert.equal(state.calendarRevision, 4);
  assert.equal(state.calendarConflict.calendarId, 'calendar-active');
  assert.equal(element('typeCode').value, 'R2');
  assert.equal(element('typeDescription').value, 'Riposo breve');
  assert.equal(element('configFormTitle').textContent, 'Aggiungi un turno');

  await element('saveType').click();
  assert.equal(persistCalls, 1, 'il blocco pending-realignment impedisce altre scritture');
  assert.equal(recoveryCalls, 2, 'l’utente può richiamare esplicitamente il recupero');
  assert.equal(state.shiftTypes, previousTypes);
  assert.equal(element('typeCode').value, 'R2');
});

for (const [title, start, differentIds] of [
  ['Archivia tipologia', () => findButton(element('configList'), 'Archivia').click(), true],
  ['Elimina tipologia', () => findButton(element('configList'), 'Elimina').click()],
  ['Crea una nuova versione', async () => {
    await findButton(element('configList'), 'Modifica').click();
    element('typeDescription').value = 'Versione del calendario A';
    await element('saveType').click();
  }]
]) {
  test(`la conferma obsoleta «${title}» non modifica le tipologie del calendario B`, async () => {
    const writes = [];
    const { state, coordinator, controller } = await prepareTypeConflict({
      persistCalendar: async (...args) => { writes.push(args); return { ok: true, revision: 1 }; }
    });
    const pending = start();
    await waitForDialogTitle(title);
    const shiftTypes = structuredClone(state.shiftTypes);
    if (differentIds) shiftTypes.forEach(type => { type.id = `b-${type.id}`; });
    Object.assign(state, {
      activeCalendarId: 'calendar-b', calendarRevision: 0,
      shifts: differentIds ? {} : structuredClone(state.shifts), shiftTypes
    });
    controller.resetTransientState();
    const before = structuredClone(state);
    await confirmPrimaryDialog(title);
    await pending;
    assert.deepEqual(state, before);
    assert.deepEqual(writes, []);
    assert.equal(coordinator.busy, false);
    assert.equal(element('appDialog').open, false);
  });
}

test('una riattivazione ricontrolla il calendario dopo aver acquisito il coordinatore', async () => {
  const writes = [];
  const { state, coordinator, controller } = await prepareTypeConflict({
    persistCalendar: async (...args) => { writes.push(args); return { ok: true, revision: 1 }; }
  });
  const run = coordinator.run.bind(coordinator);
  let before;
  coordinator.run = operation => run(() => {
    Object.assign(state, {
      activeCalendarId: 'calendar-b', calendarRevision: 0,
      shiftTypes: structuredClone(state.shiftTypes)
    });
    controller.resetTransientState();
    before = structuredClone(state);
    return operation();
  });
  await findButton(element('configList'), 'Riattiva').click();
  assert.ok(before);
  assert.deepEqual(state, before);
  assert.deepEqual(writes, []);
  assert.equal(coordinator.busy, false);
});

test('il retry di una tipologia si ferma se il calendario cambia durante la rivalidazione', async () => {
  let writes = 0;
  const { state, coordinator, controller } = await prepareTypeConflict({
    persistCalendar: async () => {
      writes++;
      return { ok: false, conflict: true, error: new Error('Revisione obsoleta.') };
    },
    recoverConflict: async () => false
  });
  const archiving = findButton(element('configList'), 'Archivia').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await archiving;
  assert.equal(writes, 1);

  const retry = findButton(element('configList'), 'Riprova operazione').click();
  Object.assign(state, {
    activeCalendarId: 'calendar-b', calendarRevision: 0, calendarConflict: null,
    shifts: structuredClone(state.shifts), shiftTypes: structuredClone(state.shiftTypes)
  });
  controller.resetTransientState();
  const before = structuredClone(state);
  await retry;
  assert.deepEqual(state, before);
  assert.equal(writes, 1);
  assert.equal(coordinator.busy, false);
  assert.equal(element('appDialog').open, false);
});

test('una conferma di inserimento manuale di A non salva la nuova bozza di B', async () => {
  const writes = [];
  const { state, coordinator, controller } = await prepareManualSelection({
    persistCalendar: async (...args) => { writes.push(args); return { ok: true, revision: 1 }; }
  });
  const stale = element('finishManual').click();
  await waitForDialogTitle('Salvare i turni?');

  Object.assign(state, { activeCalendarId: 'calendar-b', calendarRevision: 0, shifts: {} });
  controller.resetTransientState();
  await element('openManual').click();
  await element('startManual').click();
  await element('manualChoices').children[0].click();
  const fresh = element('finishManual').click();
  await Promise.resolve();
  const before = structuredClone(state);
  await element('appDialogActions').children[1].click();
  await stale;
  assert.deepEqual(writes, []);
  assert.deepEqual(state, before);
  assert.equal(controller.hasPendingChanges(), true);
  assert.equal(coordinator.busy, false);

  await element('appDialogActions').children[1].click();
  await fresh;
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'calendar-b');
  assert.equal(state.calendarRevision, 1);
});
