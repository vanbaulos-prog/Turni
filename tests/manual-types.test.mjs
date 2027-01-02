import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFadeThroughTransition } from '../src/services/motion.js';
import { canInsertCloudShift } from '../src/services/calendar-permissions.js';

class FakeElement {
  constructor() {
    this.listeners = new Map();
    this.children = [];
    this.style = {};
    this.attributes = {};
    this.className = '';
    this.classList = {
      add: name => { this.className = [...new Set([...this.className.split(' ').filter(Boolean), name])].join(' '); },
      remove: name => { this.className = this.className.split(' ').filter(value => value !== name).join(' '); },
      contains: name => this.className.split(' ').includes(name)
    };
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
    if (child.parent) child.parent.children = child.parent.children.filter(item => item !== child);
    child.parent = this;
    child.isConnected = true;
    this.children.push(child);
    return child;
  }

  append(...children) {
    children.forEach(child => this.appendChild(child));
  }

  replaceChildren(...children) {
    if (this.children.some(child => child.contains(document.activeElement))) document.activeElement = document.body;
    this.children.forEach(child => { child.parent = null; child.isConnected = false; });
    this.children = [];
    this.append(...children);
  }

  set innerHTML(value) {
    this._innerHTML = value;
    this.replaceChildren();
  }

  get innerHTML() { return this._innerHTML; }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  contains(element) {
    for (let node = element; node; node = node.parent) if (node === this) return true;
    return false;
  }
  querySelectorAll(selector) {
    assert.equal(selector, '[data-focus-id]');
    const descendants = this.children.flatMap(child => [child, ...child.querySelectorAll(selector)]);
    return descendants.filter(child => child.getAttribute('data-focus-id') !== null);
  }
  getClientRects() {
    for (let node = this; node; node = node.parent) {
      if (node.hidden || node.style.display === 'none') return [];
    }
    return [{}];
  }
  focus() {
    if (!this.disabled && this.isConnected && this.getClientRects().length) document.activeElement = this;
  }
  scrollIntoView(options) { this.lastScrollOptions = options; }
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
const { createCloudSaveAdapter } = await import('../src/services/cloud-save-adapter.js');
const { createApplicationContext } = await import('../src/services/application-context.js');
const { createPersistenceRouter } = await import('../src/services/persistence-router.js');

function resetTestDom() {
  for (const [id, current] of elements) {
    if (id !== 'appDialog') current.listeners.clear();
    current.children = [];
    current.style = {};
    current.attributes = {};
    current.value = '';
    delete current.validity;
    current.textContent = '';
    current.hidden = false;
    current.disabled = false;
    current.open = false;
  }
  allDayRadio.listeners.clear();
  allDayRadio.checked = false;
  document.activeElement = document.body;
}

function setupManual({ persistCalendar, recoverConflict, date = '2026-12-01' } = {}) {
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
  const controller = createManualController(state, saveActiveCalendar, coordinator, recoverConflict);
  return { state, coordinator, controller };
}

function createApplicationStateCoordinator(getController) {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const source = app.slice(app.indexOf('function setStateOperationBusy('), app.indexOf('function guardCalendarInterface('));
  const controls = ['finishManual', 'startManual', 'manualNext', 'manualBack', 'startTime', 'endTime'].map(element);
  const controlledDocument = {
    getElementById: element,
    querySelector: () => element('testApplication'),
    querySelectorAll: selector => selector.includes('#manualPanel button') ? controls : []
  };
  return new Function('document', 'createOperationCoordinator', 'getController', `
    const calendarInterfaceBlocked = false, calendarInterfaceSuspended = false;
    const editRecoveryController = null, configRecoveryController = null, cloudCreateUi = null, backupUi = null;
    const manualRecoveryController = { cloudInsert: { syncOutcome: () => getController()?.cloudInsert.syncOutcome() } };
    const closeDayDetail = () => {};
    ${source}
    return { coordinator, stateOperationCoordinator };
  `)(controlledDocument, createOperationCoordinator, getController);
}

async function setupCloudManualController({ rpc, role = 'owner', readSnapshot, fill = true, pageTarget, reloadPage, enableCloudInsert = false, applicationCoordinator = false, enter = true } = {}) {
  resetTestDom();
  element('manualPanel').classList.remove('active');
  const user = '11111111-1111-4111-8111-111111111111', otherUser = '22222222-2222-4222-8222-222222222222';
  const calendar = '33333333-3333-4333-8333-333333333333';
  const bodies = []; let issued = 0, reads = 0;
  const reply = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
  const adapter = createCloudSaveAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '50000000-0000-4000-8000-' + String(++issued).padStart(12, '0'),
    fetch: async (url, init) => {
      if (url.endsWith('/user')) return reply({ id: init.headers.Authorization === 'Bearer b' ? otherUser : user, role: 'authenticated' });
      assert.equal(url, 'https://project.example/rest/v1/rpc/save_calendar_snapshot');
      bodies.push(init.body); return rpc ? rpc(reply, init) : reply({ ok: true, revision: 1 });
    } });
  await adapter.setSession({ accessToken: 'a', userId: user });
  const applicationContext = createApplicationContext({ cloudProvider: adapter });
  const router = createPersistenceRouter({ applicationContext, local: {}, cloudSaveAdapter: adapter,
    cloud: { loadCalendarState: async id => { reads++; return readSnapshot ? readSnapshot(id) : null; } } });
  router.transition('supabase'); applicationContext.selectCalendar(applicationContext.getContext(), calendar, role);
  const state = { activeCalendarId: calendar, calendarRevision: 0, selectedKey: '2026-12-01', shownYear: 2026, shownMonth: 11,
    shiftTypes: [{ id: 'M2', code: 'M2', description: 'Morning', color: '#123456' }],
    shifts: { '2026-12-01': [{ id: 'existing', typeId: 'M2', kind: 'timed', startTime: '08:00', endTime: '12:00' }] } };
  const boundary = { applicationContext, cloudSave: router.cloudSave, persistence: router.persistence };
  let controller;
  const appCoordinator = applicationCoordinator ? createApplicationStateCoordinator(() => controller) : null;
  const coordinator = appCoordinator?.stateOperationCoordinator ?? createOperationCoordinator(() => controller?.cloudInsert.syncOutcome());
  controller = createManualController(state, () => assert.fail('Cloud insertion must never enter the legacy local saver'),
    coordinator, undefined, { cloudBoundary: boundary, pageTarget, reloadPage, enableCloudInsert });
  if (enter) { controller.open(); await element('startManual').click(); }
  if (enter && fill) {
    await addTimedDraft('22:00', '06:00');
    await element('manualNext').click();
    await addTimedDraft('08:00', '10:00');
  }
  return { state, controller, adapter, applicationContext, router, coordinator, bodies, issued: () => issued, reads: () => reads };
}

test('v89 Insert UI: real app coordinator restores availability from entry through the first and second day', async () => {
  const f = await setupCloudManualController({ enableCloudInsert: true, applicationCoordinator: true, enter: false });
  const finish = element('finishManual');
  assert.equal(finish.disabled, true, 'Before open there is no bound insertion context');
  await f.coordinator.run(() => {
    assert.equal(f.coordinator.busy, true, 'The wrapper must expose the underlying coordinator lock');
    f.controller.open();
    assert.equal(finish.disabled, true, 'Opening while locked cannot release the app control lock');
  });
  assert.equal(f.coordinator.busy, false);
  assert.equal(finish.disabled, false, 'Release must override the disabled snapshot captured before open');
  finish.disabled = true; // Model an externally restored stale control snapshot after the latch was released.
  f.controller.cloudInsert.syncOutcome();
  assert.equal(finish.disabled, false, 'Cloud sync derives availability even without ownership of a previous disabled flag');
  await element('startManual').click();
  assert.equal(element('manualEntry').style.display, 'block'); assert.equal(finish.disabled, false);
  assert.match(element('manualDateTitle').textContent, /1 dicembre/);
  await addTimedDraft('22:00', '06:00');
  assert.equal(finish.disabled, false);
  await element('manualNext').click();
  assert.match(element('manualDateTitle').textContent, /2 dicembre/);
  assert.equal(element('manualNext').textContent, 'Avanti', 'Availability must not depend on the last day');
  assert.equal(finish.disabled, false); assert.equal(f.controller.cloudInsert.canUseInsertionControl('finishManual'), true);
  const completing = finish.click(); await waitForDialogTitle('Salvare i turni?');
  assert.equal(finish.disabled, true, 'Confirmation is part of the in-progress UI attempt');
  await element('appDialogActions').children[0].click(); await completing;
  assert.equal(finish.disabled, false); assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 0);
  assert.equal(f.controller.cloudInsert.getDraft()['2026-12-01'][0].endDate, '2026-12-02');
});

for (const outcome of ['uncertain', 'conflict']) {
  test('v89 Insert UI: real app release cannot re-enable completion after ' + outcome, async () => {
    let entered, release;
    const ready = new Promise(resolve => { entered = resolve; });
    const f = await setupCloudManualController({ enableCloudInsert: true, applicationCoordinator: true,
      rpc: reply => new Promise(resolve => {
        release = () => resolve(outcome === 'conflict'
          ? reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409)
          : reply({ ok: true, revision: 99 }));
        entered();
      }) });
    const task = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
    await element('appDialogActions').children[1].click();
    await Promise.race([ready, task.then(() => assert.ok(release, 'Expected controlled dispatch'))]);
    assert.equal(f.coordinator.busy, true); assert.equal(element('finishManual').disabled, true);
    f.controller.cloudInsert.syncOutcome(); assert.equal(element('finishManual').disabled, true);
    release(); await task;
    assert.equal(f.coordinator.busy, false); assert.equal(element('finishManual').disabled, true);
    await f.coordinator.run(() => {});
    assert.equal(element('finishManual').disabled, true, 'An unrelated control snapshot must not override the attempt guard');
    assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
  });
}

test('v89 Insert UI: divergent proposal remains blocked through a real app lock and restore', async () => {
  const f = await setupCloudManualController({ enableCloudInsert: true, applicationCoordinator: true });
  assert.equal(f.controller.cloudInsert.prepare().ok, true);
  element('endTime').value = '11:00'; f.controller.cloudInsert.syncOutcome();
  assert.equal(element('finishManual').disabled, true);
  await f.coordinator.run(() => {});
  assert.equal(element('finishManual').disabled, true); assert.equal(f.coordinator.busy, false);
  await element('finishManual').click(); assert.equal(f.bodies.length, 0);
  assert.equal(f.controller.cloudInsert.getProposal().status, 'prepared');
  assert.equal(element('endTime').value, '11:00');
});

// Exercise the real app navigation function without starting its bootstrap.
// Transport, DOM and rendering are controlled; controller/custodian/router are real.
function bindCloudCompletionReturn(f, { onRelease, startInCalendar = false } = {}) {
  const source = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const navigation = source.slice(source.indexOf('function registerPanelTransitions('), source.indexOf('function closeCalendarActions('));
  const focus = source.slice(source.indexOf('function focusCalendarOrigin('), source.indexOf('function registerPanelTransitions('));
  const day = element('confirmedCloudCalendarDay'); day.dataset = { calendarDate: f.state.selectedKey };
  const detail = Object.create(element('dayDetail')); detail.querySelectorAll = () => [];
  const calendar = Object.create(element('calendar')); calendar.querySelectorAll = () => { day.dataset.calendarDate = f.state.selectedKey; return [day]; };
  const navDocument = { getElementById: id => id === 'dayDetail' ? detail : id === 'calendar' ? calendar : element(id) };
  const add = new FakeElement(); add.dataset = { dayAction: 'add', date: f.state.selectedKey }; add.parent = detail;
  let active = startInCalendar ? 'calendarPanel' : 'manualPanel', rendered = null;
  const env = { document: navDocument, state: f.state, coordinator: f.coordinator, createFadeThroughTransition,
    stateOperationCoordinator: createOperationCoordinator(busy => { if (!busy) onRelease?.(); }),
    capturePersistenceContext: () => f.applicationContext.getContext(),
    isPersistenceContextCurrent: context => f.applicationContext.isCurrent(context),
    canMutateCalendar: () => false, canInsertActiveCloudShift: () => canInsertCloudShift(f.state, f.applicationContext.getContext()), activePanelId: () => active,
    showCalendar: () => { rendered = structuredClone(f.state); active = 'calendarPanel'; element('manualPanel').classList.remove('active'); },
    showPanel: id => { assert.equal(id, 'manualPanel'); active = id; element(id).classList.add('active'); },
    confirmDiscardChanges: () => assert.fail('A clean confirmed completion is not an unsaved draft'),
    panels: { manualPanel: { controller: f.controller, focusId: 'startDate', exitIds: ['returnCalendarBtn'] } } };
  new Function('env', `
    const { document, state, coordinator, stateOperationCoordinator, capturePersistenceContext, createFadeThroughTransition,
      isPersistenceContextCurrent, canMutateCalendar, canInsertActiveCloudShift, activePanelId, showCalendar, showPanel, confirmDiscardChanges } = env;
    const calendarInterfaceBlocked = false, restoreUi = null, calendarViewMotion = null,
      themeIndicator = null, viewIndicator = null, cloudCreateUi = null;
    let panelMotion, editingOrigin;
    ${focus}
    ${navigation}
    registerPanelTransitions(env.panels);
  `)(env);
  return { day, detail, add, get active() { return active; }, get rendered() { return rendered; } };
}

for (const role of ['owner', 'editor', 'viewer']) {
  test('v88 Insert navigation: calendar Add enters only for ' + role, async () => {
    const f = await setupCloudManualController({ enableCloudInsert: true, role, fill: false });
    const nav = bindCloudCompletionReturn(f, { startInCalendar: true });
    await nav.detail.click({ target: nav.add });
    assert.equal(nav.active, role === 'viewer' ? 'calendarPanel' : 'manualPanel');
    assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 0);
    if (role !== 'viewer') {
      await element('startManual').click(); await addTimedDraft('22:00', '06:00');
      const task = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
      await element('appDialogActions').children[1].click(); await task;
      await element('returnCalendarBtn').click(); assert.equal(nav.active, 'calendarPanel');
      assert.equal(nav.rendered.shifts['2026-12-01'].length, 2);
    }
  });
}

for (const role of ['owner', 'editor']) {
  test('v88 Insert UI: ' + role + ' confirms multi-day/night insertion once and returns through navigation', async () => {
    const f = await setupCloudManualController({ enableCloudInsert: true, role });
    element('manualPanel').classList.add('active');
    const before = structuredClone(f.state);
    assert.equal(element('finishManual').disabled, false);
    assert.equal(f.controller.cloudInsert.canUseInsertionControl('finishManual'), true);
    assert.equal(f.controller.cloudInsert.needsExitConfirmation(), true, 'Protect draft before prepare');
    element('finishManual').focus();
    const save = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
    const double = element('finishManual').click();
    assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 0);
    await element('appDialogActions').children[1].click(); await Promise.all([save, double]);
    assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1); assert.equal(f.state.calendarRevision, 1);
    assert.deepEqual(f.state.shifts['2026-12-01'][0], before.shifts['2026-12-01'][0]);
    assert.equal(f.state.shifts['2026-12-01'][1].endDate, '2026-12-02');
    assert.equal(element('manualFinish').style.display, 'block');
    const nav = bindCloudCompletionReturn(f); await element('returnCalendarBtn').click();
    assert.equal(nav.active, 'calendarPanel'); assert.equal(nav.rendered.calendarRevision, 1);
    assert.equal(document.activeElement, nav.day);
  });
}

test('v88 Insert UI: cancellation protects unprepared draft and consumes no operation ID', async () => {
  const f = await setupCloudManualController({ enableCloudInsert: true });
  const before = structuredClone(f.state), draft = f.controller.cloudInsert.getDraft();
  const task = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[0].click(); await task;
  assert.equal(f.issued(), 0); assert.equal(f.bodies.length, 0); assert.deepEqual(f.state, before);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  const leaving = f.controller.cloudInsert.confirmExit(); await waitForDialogTitle('Scartare la bozza cloud?');
  await element('appDialogActions').children[0].click(); assert.equal(await leaving, false);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
});

test('v88 Insert UI: reader remains blocked even when a click bypasses disabled presentation', async () => {
  const f = await setupCloudManualController({ enableCloudInsert: true, role: 'viewer' });
  assert.equal(element('finishManual').disabled, true);
  assert.equal(f.controller.cloudInsert.canUseInsertionControl('startManual'), false);
  await element('finishManual').click(); assert.equal(element('appDialog').open, false);
  assert.equal(f.issued(), 0); assert.equal(f.bodies.length, 0);
});

test('v88 Insert UI: uncertain outcome cannot allocate another operation and recovery uses the identical payload', async () => {
  let calls = 0;
  const f = await setupCloudManualController({ enableCloudInsert: true, rpc: reply => {
    if (++calls === 1) throw new Error('simulated response loss'); return reply({ ok: true, revision: 1 });
  } });
  element('manualPanel').classList.add('active');
  const task = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[1].click(); await task;
  assert.equal(element('finishManual').disabled, true); assert.equal(f.issued(), 1);
  await element('finishManual').click(); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
  await element('verifyCloudInsertOutcome').click();
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.state.calendarRevision, 1);
  assert.equal(element('manualFinish').style.display, 'block');
});

test('v88 Insert UI: conflict realignment prepares a new revision but still requires an explicit save', async () => {
  let latest, calls = 0;
  const f = await setupCloudManualController({ enableCloudInsert: true, readSnapshot: () => latest,
    rpc: reply => ++calls === 1 ? reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409) : reply({ ok: true, revision: 3 }) });
  latest = { calendar: { id: f.state.activeCalendarId, revision: 2 }, revision: 2,
    shiftTypes: structuredClone(f.state.shiftTypes), shifts: { ...structuredClone(f.state.shifts), '2026-12-04': [{ id: 'remote', typeId: 'M2', kind: 'all-day' }] } };
  const submit = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[1].click(); await submit;
  assert.equal(element('finishManual').disabled, true);
  const align = element('realignCloudInsertProposal').click(); await waitForDialogTitle('Riallineare la bozza di inserimento?');
  await element('appDialogActions').children[1].click(); await align;
  assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 2); assert.equal(element('finishManual').disabled, false);
  const retry = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[1].click(); await retry;
  assert.equal(JSON.parse(f.bodies[1]).p_expected_revision, 2);
  assert.notEqual(JSON.parse(f.bodies[0]).p_operation_id, JSON.parse(f.bodies[1]).p_operation_id);
  assert.equal(f.state.shifts['2026-12-04'][0].id, 'remote'); assert.equal(f.state.calendarRevision, 3);
});

test('v88 Insert UI: residual entries require a new explicit confirmation and a new operation after a confirmed commit', async () => {
  let release, entered, calls = 0;
  const ready = new Promise(resolve => { entered = resolve; });
  const f = await setupCloudManualController({ enableCloudInsert: true, rpc: (reply, init) => {
    const response = reply({ ok: true, revision: JSON.parse(init.body).p_expected_revision + 1 });
    if (++calls === 1) return new Promise(resolve => { release = () => resolve(response); entered(); });
    return response;
  } });
  element('manualPanel').classList.add('active');
  const task = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[1].click();
  await Promise.race([ready, task.then(() => assert.ok(release, 'Expected first dispatch'))]);
  await element('manualNext').click(); await addTimedDraft('12:00', '14:00');
  release(); await task;
  assert.equal(f.state.calendarRevision, 1); assert.equal(element('manualFinish').style.display, 'none');
  assert.equal(element('finishManual').disabled, false); assert.equal(f.bodies.length, 1);
  const second = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  assert.equal(f.bodies.length, 1); await element('appDialogActions').children[1].click(); await second;
  assert.equal(f.state.calendarRevision, 2); assert.equal(f.bodies.length, 2);
  assert.notEqual(JSON.parse(f.bodies[0]).p_operation_id, JSON.parse(f.bodies[1]).p_operation_id);
  assert.equal(JSON.parse(f.bodies[1]).p_expected_revision, 1);
  assert.equal(f.state.shifts['2026-12-01'].length, 2); assert.equal(f.state.shifts['2026-12-03'].length, 1);
  assert.equal(element('manualFinish').style.display, 'block');
});

test('v88 Insert UI: account change during confirmation never prepares or sends the old draft', async () => {
  const f = await setupCloudManualController({ enableCloudInsert: true });
  const task = element('finishManual').click(); await waitForDialogTitle('Salvare i turni?');
  await f.adapter.setSession(null);
  await element('appDialogActions').children[1].click(); await task;
  assert.equal(f.issued(), 0); assert.equal(f.bodies.length, 0); assert.equal(element('manualFinish').style.display, 'none');
});

test('v87 Insert completion: confirmed snapshot returns through real navigation to selected calendar day without an origin control', async () => {
  const f = await setupCloudManualController(); element('manualPanel').classList.add('active');
  f.controller.cloudInsert.prepare(); assert.equal((await f.controller.cloudInsert.save()).completed, true);
  const nav = bindCloudCompletionReturn(f), saved = structuredClone(f.state);
  await element('returnCalendarBtn').click();
  assert.equal(nav.active, 'calendarPanel'); assert.deepEqual(nav.rendered, saved);
  assert.equal(nav.rendered.selectedKey, '2026-12-02');
  assert.equal(document.activeElement, nav.day);
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 1);
  assert.equal(f.controller.hasPendingChanges(), false);
});

test('v87 Insert completion: account invalidation at navigation release cannot focus an old calendar control', async () => {
  const f = await setupCloudManualController(); element('manualPanel').classList.add('active');
  f.controller.cloudInsert.prepare(); assert.equal((await f.controller.cloudInsert.save()).completed, true);
  const nav = bindCloudCompletionReturn(f, { onRelease: () => f.applicationContext.invalidate() });
  await element('returnCalendarBtn').click();
  assert.notEqual(document.activeElement, nav.day);
  assert.equal(f.controller.cloudInsert.canReturnToCalendar(), false);
  assert.equal(f.bodies.length, 1);
});

test('cloud Insert controller: retains multi-day draft, fields and original state until confirmation, then applies once', async () => {
  let release, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const f = await setupCloudManualController({ rpc: reply => new Promise(resolve => {
    release = () => resolve(reply({ ok: true, revision: 1 })); entered();
  }) }), original = structuredClone(f.state);
  const prepared = f.controller.cloudInsert.prepare(); assert.equal(prepared.ok, true);
  const submitted = f.controller.cloudInsert.getProposal().draft;
  assert.equal(Object.keys(submitted).length, 2); assert.equal(f.bodies.length, 0);
  assert.equal(f.controller.resetTransientState(), false);
  const rows = element('manualDayEntries').children, dayTitle = element('manualDateTitle').textContent;
  f.controller.open(); assert.strictEqual(element('manualDayEntries').children, rows);
  assert.equal(element('manualDateTitle').textContent, dayTitle);
  const task = f.controller.cloudInsert.save();
  await Promise.race([ready, task.then(() => assert.ok(release, 'The controlled RPC must be reached'))]);
  element('endTime').value = '11:00'; element('endTime').focus();
  release();
  const saved = await task;
  assert.equal(saved.outcome, 'confirmed'); assert.equal(saved.applied, true); assert.equal(saved.fieldsPending, true);
  assert.equal(f.state.calendarRevision, 1); assert.deepEqual(f.state.shifts['2026-12-01'][0], original.shifts['2026-12-01'][0]);
  assert.equal(f.state.shifts['2026-12-01'][1].endDate, '2026-12-02');
  assert.equal(f.controller.cloudInsert.getDraft()['2026-12-01'], undefined);
  assert.equal(element('endTime').value, '11:00'); assert.equal(document.activeElement, element('endTime'));
  assert.equal(element('manualEntry').style.display, 'block'); assert.equal(element('manualFinish').style.display, 'none');
  const installed = f.state.shifts; await f.controller.cloudInsert.replay();
  assert.equal(f.state.shifts, installed); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
  assert.equal(f.controller.hasPendingChanges(), true, 'Keep fields typed after preparation');
});

for (const replay of [false, true]) {
  test('v87 Insert completion: confirmed application completes once, replay=' + replay, async () => {
    let calls = 0;
    const f = await setupCloudManualController({ rpc: reply => {
      if (replay && ++calls === 1) throw new Error('simulated response loss');
      return reply({ ok: true, revision: 1 });
    } });
    element('manualPanel').classList.add('active');
    f.controller.cloudInsert.prepare();
    const sending = f.controller.cloudInsert.save();
    assert.equal(f.controller.cloudInsert.save(), sending);
    let result = await sending;
    if (replay) {
      assert.equal(result.outcome, 'uncertain'); assert.equal(result.completed, false);
      assert.equal(element('manualFinish').style.display, 'none');
      result = await f.controller.cloudInsert.replay();
      assert.equal(f.bodies[0], f.bodies[1]);
    }
    assert.equal(result.completed, true); assert.equal(result.applied, true);
    assert.equal(element('manualEntry').style.display, 'none');
    assert.equal(element('manualFinish').style.display, 'block');
    assert.equal(f.state.calendarRevision, 1); assert.equal(f.state.selectedKey, '2026-12-02');
    assert.equal(f.state.shownYear, 2026); assert.equal(f.state.shownMonth, 11);
    assert.equal(document.activeElement, element('returnCalendarBtn'));
    assert.equal(f.controller.cloudInsert.canReturnToCalendar(), true);
    assert.equal(f.controller.cloudInsert.canUseRecoveryControl('returnCalendarBtn'), true);
    assert.equal(f.controller.cloudInsert.needsExitConfirmation(), false);
    assert.equal(element('finishManual').disabled, true);
    const installed = f.state.shifts, count = f.bodies.length;
    document.activeElement = element('manualCloudOutcomeTitle');
    const again = await f.controller.cloudInsert.replay();
    assert.equal(again.completed, false); assert.equal(f.state.shifts, installed);
    assert.equal(document.activeElement, element('manualCloudOutcomeTitle'));
    assert.equal(f.bodies.length, count); assert.equal(f.issued(), 1);
  });
}

for (const outcome of ['conflict', 'error', 'uncertain']) {
  test('v87 Insert completion: no completion for ' + outcome, async () => {
    const f = await setupCloudManualController({ rpc: reply => {
      if (outcome === 'uncertain') throw new Error('simulated response loss');
      return outcome === 'conflict' ? reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409)
        : reply({ code: '42501', message: 'forbidden' }, 403);
    } });
    element('manualPanel').classList.add('active'); f.controller.cloudInsert.prepare();
    const draft = f.controller.cloudInsert.getDraft(), before = structuredClone(f.state);
    const result = await f.controller.cloudInsert.save();
    assert.equal(result.ok, false); assert.equal(result.completed, false);
    assert.equal(element('manualFinish').style.display, 'none');
    assert.equal(element('manualEntry').style.display, 'block');
    assert.deepEqual(f.controller.cloudInsert.getDraft(), draft); assert.deepEqual(f.state, before);
    assert.equal(f.controller.cloudInsert.canReturnToCalendar(), false);
    assert.equal(f.controller.cloudInsert.canUseRecoveryControl('returnCalendarBtn'), false);
  });
}

test('v87 Insert completion: fields edited during dispatch keep the editor and exit guard', async () => {
  let release, entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const f = await setupCloudManualController({ rpc: reply => new Promise(resolve => {
    release = () => resolve(reply({ ok: true, revision: 1 })); entered();
  }) });
  element('manualPanel').classList.add('active'); f.controller.cloudInsert.prepare();
  const task = f.controller.cloudInsert.save();
  assert.equal(f.controller.cloudInsert.save(), task);
  await Promise.race([ready, task.then(() => assert.ok(release, 'Expected controlled dispatch'))]);
  element('endTime').value = '11:00'; element('endTime').focus();
  release(); const result = await task;
  assert.equal(result.applied, true); assert.equal(result.completed, false);
  assert.equal(element('manualFinish').style.display, 'none'); assert.equal(element('manualEntry').style.display, 'block');
  assert.equal(document.activeElement, element('endTime')); assert.equal(element('endTime').value, '11:00');
  assert.equal(f.controller.cloudInsert.needsExitConfirmation(), true);
  const leaving = f.controller.cloudInsert.confirmExit(); await waitForDialogTitle('Scartare la bozza cloud?');
  await element('appDialogActions').children[0].click(); assert.equal(await leaving, false);
  assert.equal(element('endTime').value, '11:00'); assert.equal(f.bodies.length, 1);
});

test('cloud Insert audit: prepared proposal cannot silently submit fields changed before sending', async () => {
  const f = await setupCloudManualController();
  assert.equal(f.controller.cloudInsert.prepare().ok, true);
  const proposal = f.controller.cloudInsert.getProposal(), draft = f.controller.cloudInsert.getDraft();
  const before = structuredClone(f.state);
  element('endTime').value = '11:00'; element('endTime').focus();
  assert.equal((await f.controller.cloudInsert.save()).code, 'insert-proposal-diverged');
  assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 1);
  assert.equal(f.controller.cloudInsert.getProposal().operationId, proposal.operationId);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft); assert.deepEqual(f.state, before);
  assert.equal(document.activeElement, element('endTime'));
  assert.equal(element('manualCloudOutcome').hidden, false);
  assert.equal(element('finishManual').disabled, true);
});

test('cloud Insert audit: additional draft entries before sending cannot reuse an older prepared payload', async () => {
  const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
  const proposal = f.controller.cloudInsert.getProposal();
  await element('manualNext').click(); await addTimedDraft('12:00', '14:00');
  const draft = f.controller.cloudInsert.getDraft();
  assert.equal((await f.controller.cloudInsert.save()).code, 'insert-proposal-diverged');
  assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 1);
  assert.equal(f.controller.cloudInsert.getProposal().operationId, proposal.operationId);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  assert.equal(f.state.calendarRevision, 0); assert.equal(element('finishManual').disabled, true);
});

for (const mode of ['prepared', 'current']) {
  test('cloud Insert choice: cancel and confirm multi-day divergence, ' + mode, async () => {
    const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
    const prepared = f.controller.cloudInsert.getProposal(), original = structuredClone(f.state);
    await element('manualNext').click(); await addTimedDraft('12:00', '14:00');
    const later = f.controller.cloudInsert.getDraft(); f.controller.cloudInsert.syncOutcome();
    const id = mode === 'prepared' ? 'restoreCloudInsertProposal' : 'reviseCloudInsertProposal';
    const title = mode === 'prepared' ? 'Ripristinare il tentativo preparato?' : 'Rivedere la proposta di inserimento?';
    assert.equal(element(id).hidden, false); element(id).focus();
    const cancel = element(id).click(); await waitForDialogTitle(title);
    assert.match(element('appDialogMessage').textContent, /Tentativo preparato:/);
    assert.match(element('appDialogMessage').textContent, /Bozza corrente:/);
    assert.match(element('appDialogMessage').textContent, /termina 2026-12-02/);
    await element('appDialogActions').children[0].click(); await cancel;
    assert.deepEqual(f.controller.cloudInsert.getDraft(), later);
    assert.equal(f.controller.cloudInsert.getProposal().operationId, prepared.operationId);
    assert.equal(document.activeElement, element(id));
    const confirm = element(id).click(); await waitForDialogTitle(title);
    await element('appDialogActions').children[1].click(); await confirm;
    assert.deepEqual(f.controller.cloudInsert.getDraft(), mode === 'prepared' ? prepared.draft : later);
    assert.equal(f.issued(), mode === 'prepared' ? 1 : 2);
    assert.equal(f.controller.cloudInsert.getProposal().operationId === prepared.operationId, mode === 'prepared');
    assert.deepEqual(f.state, original); assert.equal(f.bodies.length, 0);
    assert.equal(element('finishManual').disabled, true);
  });
}

test('cloud Insert choice: Esc preserves prepared draft and later fields', async () => {
  const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
  const proposal = f.controller.cloudInsert.getProposal(), draft = f.controller.cloudInsert.getDraft();
  element('endTime').value = '11:00'; f.controller.cloudInsert.syncOutcome();
  const task = element('restoreCloudInsertProposal').click(); await waitForDialogTitle('Ripristinare il tentativo preparato?');
  for (const listener of element('appDialog').listeners.get('cancel') || []) listener({ preventDefault() {} });
  await task;
  assert.deepEqual(f.controller.cloudInsert.getProposal(), proposal);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  assert.equal(element('endTime').value, '11:00'); assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 1);
});

test('cloud Insert choice: current pending timed fields become an explicit additional draft entry without sending', async () => {
  const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
  const original = f.controller.cloudInsert.getProposal();
  element('startTime').value = '12:00'; element('endTime').value = '14:00';
  await element('manualChoices').children[0].click();
  f.controller.cloudInsert.syncOutcome();
  const task = element('reviseCloudInsertProposal').click(); await waitForDialogTitle('Rivedere la proposta di inserimento?');
  await element('appDialogActions').children[1].click(); await task;
  const prepared = f.controller.cloudInsert.getProposal();
  assert.notEqual(prepared.operationId, original.operationId);
  assert.equal(prepared.draft['2026-12-02'].length, 2);
  assert.equal(prepared.draft['2026-12-02'][1].startTime, '12:00');
  assert.deepEqual(f.controller.cloudInsert.getDraft(), prepared.draft);
  assert.equal(f.bodies.length, 0); assert.equal(f.state.calendarRevision, 0);
  assert.equal(element('finishManual').disabled, true);
});

test('cloud Insert choice: incomplete pending fields do not silently disappear from a revised proposal', async () => {
  const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
  const proposal = f.controller.cloudInsert.getProposal(), draft = f.controller.cloudInsert.getDraft();
  element('endTime').value = '11:00'; f.controller.cloudInsert.syncOutcome();
  const task = element('reviseCloudInsertProposal').click(); await waitForDialogTitle('Rivedere la proposta di inserimento?');
  await element('appDialogActions').children[1].click(); await task;
  assert.deepEqual(f.controller.cloudInsert.getProposal(), proposal);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  assert.equal(element('endTime').value, '11:00'); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 0);
  assert.match(element('manualCloudOutcomeStatus').textContent, /Entrambe le versioni sono conservate/);
});

test('cloud Insert choice: changed fields during confirmation preserve both versions', async () => {
  const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
  const proposal = f.controller.cloudInsert.getProposal();
  element('endTime').value = '11:00'; f.controller.cloudInsert.syncOutcome();
  const task = element('restoreCloudInsertProposal').click(); await waitForDialogTitle('Ripristinare il tentativo preparato?');
  element('endTime').value = '11:30';
  await element('appDialogActions').children[1].click(); await task;
  assert.equal(element('endTime').value, '11:30'); assert.equal(f.issued(), 1);
  assert.deepEqual(f.controller.cloudInsert.getProposal(), proposal); assert.equal(f.bodies.length, 0);
});

for (const change of ['account', 'calendar']) {
  test('cloud Insert choice: ' + change + ' rejects late confirmation', async () => {
    const f = await setupCloudManualController(); f.controller.cloudInsert.prepare();
    element('endTime').value = '11:00'; f.controller.cloudInsert.syncOutcome();
    const task = element('restoreCloudInsertProposal').click(); await waitForDialogTitle('Ripristinare il tentativo preparato?');
    if (change === 'account') await f.adapter.setSession({ accessToken: 'b', userId: '22222222-2222-4222-8222-222222222222' });
    else f.state.activeCalendarId = '44444444-4444-4444-8444-444444444444';
    await element('appDialogActions').children[1].click(); await task;
    assert.equal(element('endTime').value, '11:00'); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 0);
  });
}

test('cloud Insert controller: uncertainty retains handle and visible draft; replay uses identical body and double click coalesces', async () => {
  let calls = 0;
  const f = await setupCloudManualController({ rpc: reply => { if (++calls === 1) throw new Error('simulated loss'); return reply({ ok: true, revision: 1 }); } });
  f.controller.cloudInsert.prepare(); const submitted = f.controller.cloudInsert.getDraft(), before = structuredClone(f.state);
  const task = f.controller.cloudInsert.save(); assert.equal(f.controller.cloudInsert.save(), task);
  assert.equal((await task).outcome, 'uncertain'); assert.deepEqual(f.state, before);
  assert.equal(element('restoreCloudInsertProposal').hidden, true);
  assert.equal(element('reviseCloudInsertProposal').hidden, true);
  await element('reviseCloudInsertProposal').click(); assert.equal(f.issued(), 1);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), submitted); assert.equal(f.controller.cloudInsert.hasUncertainOutcome(), true);
  assert.equal(f.controller.resetTransientState(), false); f.controller.open();
  assert.equal(element('manualEntry').style.display, 'block'); assert.equal(f.controller.cloudInsert.prepare().code, 'insert-proposal-pending');
  assert.equal((await f.controller.cloudInsert.save()).code, 'insert-replay-required');
  assert.equal((await f.controller.cloudInsert.readConflict()).code, 'insert-conflict-required'); assert.equal(f.reads(), 0);
  element('endTime').value = '11:00'; element('endTime').focus();
  const recovered = await f.controller.cloudInsert.replay();
  assert.equal(recovered.applied, true); assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.issued(), 1);
  assert.equal(element('endTime').value, '11:00'); assert.equal(recovered.fieldsPending, true);
  assert.equal(document.activeElement, element('endTime'));
});

test('cloud Insert controller: later added draft rows survive confirmation of the older payload', async () => {
  let resolve, entered;
  const ready = new Promise(done => { entered = done; });
  const f = await setupCloudManualController({ rpc: () => new Promise(done => { resolve = done; entered(); }) });
  element('manualPanel').classList.add('active');
  f.controller.cloudInsert.prepare(); const task = f.controller.cloudInsert.save();
  await Promise.race([ready, task.then(() => assert.ok(resolve, 'The controlled RPC must be reached'))]);
  await element('manualNext').click(); await addTimedDraft('12:00', '14:00');
  const later = f.controller.cloudInsert.getDraft()['2026-12-03'];
  resolve({ ok: true, status: 200, json: async () => ({ ok: true, revision: 1 }) });
  const result = await task; assert.equal(result.applied, true); assert.equal(result.remainingDraft, true);
  assert.deepEqual(f.controller.cloudInsert.getDraft(), { '2026-12-03': later });
  assert.equal(f.state.shifts['2026-12-03'], undefined); assert.equal(f.controller.hasPendingChanges(), true);
  assert.equal(result.completed, false); assert.equal(element('manualFinish').style.display, 'none');
  assert.equal(element('manualEntry').style.display, 'block'); assert.equal(f.controller.cloudInsert.needsExitConfirmation(), true);
  assert.equal(f.controller.cloudInsert.canUseRecoveryControl('manualDayEntries'), true);
  assert.equal(f.controller.cloudInsert.canUseRecoveryControl('manualNext'), true);
  assert.equal(f.controller.cloudInsert.canUseRecoveryControl('finishManual'), false);
  await element('manualBack').click(); await element('manualNext').click();
  assert.deepEqual(f.controller.cloudInsert.getDraft(), { '2026-12-03': later });
  assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
});

test('cloud Insert controller: certain conflict review reads latest snapshot without erasing draft or allocating another operation', async () => {
  let latest;
  const f = await setupCloudManualController({ rpc: reply => reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409),
    readSnapshot: () => latest });
  latest = { calendar: { id: f.state.activeCalendarId, revision: 2 }, revision: 2, shiftTypes: structuredClone(f.state.shiftTypes),
    shifts: { ...structuredClone(f.state.shifts), '2026-12-04': [{ id: 'remote-new', kind: 'all-day', typeId: 'M2' }] } };
  const original = structuredClone(f.state); f.controller.cloudInsert.prepare();
  const draft = f.controller.cloudInsert.getDraft();
  assert.equal((await f.controller.cloudInsert.save()).conflict, true);
  const review = await f.controller.cloudInsert.readConflict(); assert.equal(review.outcome, 'review');
  assert.equal(review.snapshot.revision, 2); assert.equal(review.snapshot.shifts['2026-12-04'][0].id, 'remote-new');
  assert.deepEqual(review.submittedDraft, draft); assert.deepEqual(f.state, original);
  review.snapshot.shifts = {}; assert.equal(latest.shifts['2026-12-04'][0].id, 'remote-new');
  assert.deepEqual(f.controller.cloudInsert.getDraft(), draft); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1);
  assert.equal((await f.controller.cloudInsert.replay()).code, 'insert-review-required');
});

for (const change of ['calendar', 'account', 'logout', 'leave']) {
  test('cloud Insert controller: ' + change + ' prevents late publication and disclosure', async () => {
    let resolve, entered;
    const ready = new Promise(done => { entered = done; });
    const f = await setupCloudManualController({ rpc: () => new Promise(done => { resolve = done; entered(); }) });
    element('manualPanel').classList.add('active');
    const original = structuredClone(f.state); f.controller.cloudInsert.prepare(); const task = f.controller.cloudInsert.save();
    await Promise.race([ready, task.then(() => assert.ok(resolve, 'The controlled RPC must be reached'))]);
    if (change === 'calendar') f.applicationContext.selectCalendar(f.applicationContext.getContext(), '44444444-4444-4444-8444-444444444444', 'owner');
    if (change === 'account') { await f.adapter.setSession({ accessToken: 'b' }); f.applicationContext.useCloud(); }
    if (change === 'logout') await f.adapter.setSession(null);
    if (change === 'leave') assert.equal(f.controller.cloudInsert.leave().mayHaveCommitted, true);
    assert.equal(f.controller.cloudInsert.getProposal(), null); assert.equal(f.controller.cloudInsert.getDraft(), null);
    resolve({ ok: true, status: 200, json: async () => ({ ok: true, revision: 1 }) });
    assert.equal((await task).code, 'stale-request'); assert.deepEqual(f.state, original); assert.equal(f.bodies.length, 1);
    assert.equal(element('manualFinish').style.display, 'none');
    assert.equal(f.controller.cloudInsert.canReturnToCalendar(), false);
  });
}

test('cloud Insert controller: completion remains blocked even when invoked directly, and pending fields are not consumed', async () => {
  const f = await setupCloudManualController(); const original = structuredClone(f.state);
  element('endTime').value = '11:00';
  assert.equal(f.controller.cloudInsert.prepare().code, 'insert-entry-fields-pending'); assert.equal(f.issued(), 0);
  await element('finishManual').click(); assert.equal(element('appDialog').open, false);
  assert.equal(element('endTime').value, '11:00'); assert.equal(f.bodies.length, 0); assert.deepEqual(f.state, original);
  element('endTime').value = '10:00'; assert.equal(f.controller.cloudInsert.prepare().ok, true);
  await element('manualBack').click(); await element('manualBack').click();
  const before = f.controller.cloudInsert.getDraft();
  await element('startManual').click(); assert.deepEqual(f.controller.cloudInsert.getDraft(), before);
});

test('cloud Insert controller: changed application baseline keeps confirmed receipt separate and preserves every draft row', async () => {
  let resolve, entered;
  const ready = new Promise(done => { entered = done; });
  const f = await setupCloudManualController({ rpc: () => new Promise(done => { resolve = done; entered(); }) });
  f.controller.cloudInsert.prepare(); const draft = f.controller.cloudInsert.getDraft(), task = f.controller.cloudInsert.save();
  await Promise.race([ready, task.then(() => assert.ok(resolve))]);
  f.state.shifts['2026-12-05'] = [{ id: 'remote-new', typeId: 'M2', kind: 'all-day' }]; f.state.calendarRevision = 2;
  const latest = structuredClone(f.state);
  resolve({ ok: true, status: 200, json: async () => ({ ok: true, revision: 1 }) });
  const result = await task;
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.applied, false); assert.equal(result.applicationError, 'insert-base-changed');
  assert.deepEqual(f.state, latest); assert.deepEqual(f.controller.cloudInsert.getDraft(), draft); assert.equal(f.bodies.length, 1);
});

test('cloud Insert controller: conflict review deduplicates reads and suppresses a late snapshot after logout', async () => {
  let resolve;
  const f = await setupCloudManualController({ rpc: reply => reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409),
    readSnapshot: () => new Promise(done => { resolve = done; }) });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const task = f.controller.cloudInsert.readConflict(); assert.equal(f.controller.cloudInsert.readConflict(), task);
  assert.equal(f.reads(), 1); await f.adapter.setSession(null);
  resolve({ calendar: { id: f.state.activeCalendarId, revision: 2 }, revision: 2, shifts: {}, shiftTypes: f.state.shiftTypes });
  const result = await task; assert.equal(result.code, 'stale-request'); assert.equal(result.snapshot, undefined);
  assert.equal(f.controller.cloudInsert.getProposal(), null); assert.equal(f.state.calendarRevision, 0);
});

test('cloud Insert controller: viewer cannot prepare and invalidated cloud completion cannot fall through to local save', async () => {
  const f = await setupCloudManualController({ role: 'viewer' });
  assert.equal(f.controller.cloudInsert.prepare().code, 'cloud-insert-not-allowed'); assert.equal(f.issued(), 0);
  await f.adapter.setSession(null); await element('finishManual').click();
  assert.equal(f.bodies.length, 0); assert.equal(element('appDialog').open, false);
});

test('v83 Insert UI: uncertain outcome exposes original replay only, deduplicates clicks and applies once', async () => {
  let calls = 0, release, entered;
  const ready = new Promise(done => { entered = done; });
  const f = await setupCloudManualController({ rpc: reply => {
    if (++calls === 1) throw new Error('simulated response loss');
    return new Promise(done => { release = () => done(reply({ ok: true, revision: 1 })); entered(); });
  } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  assert.equal(element('manualCloudOutcome').hidden, false); assert.match(element('manualCloudOutcomeStatus').textContent, /Esito non confermato/);
  assert.equal(element('verifyCloudInsertOutcome').hidden, false); assert.equal(element('verifyCloudInsertOutcome').disabled, false);
  assert.equal(element('finishManual').disabled, true);
  element('endTime').value = '11:00';
  element('verifyCloudInsertOutcome').focus(); const verifying = element('verifyCloudInsertOutcome').click();
  await Promise.race([ready, verifying.then(() => assert.ok(release, 'Expected the original replay RPC'))]);
  assert.equal(document.activeElement, element('manualCloudOutcomeTitle'));
  await element('verifyCloudInsertOutcome').click(); assert.equal(f.bodies.length, 2);
  assert.equal(f.controller.cloudInsert.prepare().code, 'operation-pending');
  release(); await verifying;
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.issued(), 1); assert.equal(f.state.calendarRevision, 1);
  assert.equal(element('endTime').value, '11:00'); assert.equal(element('verifyCloudInsertOutcome').hidden, true);
  assert.match(element('manualCloudOutcomeStatus').textContent, /Salvataggio confermato/);
  assert.equal(element('finishManual').disabled, true); const shifts = f.state.shifts;
  await element('verifyCloudInsertOutcome').click(); assert.equal(f.state.shifts, shifts); assert.equal(f.bodies.length, 2);
});

test('v83 Insert UI: failed replay retains fields and restores owned focus without preparing a new attempt', async () => {
  const f = await setupCloudManualController({ rpc: () => { throw new Error('simulated loss'); } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save(); const draft = f.controller.cloudInsert.getDraft();
  element('endTime').value = '11:30'; element('verifyCloudInsertOutcome').focus();
  await element('verifyCloudInsertOutcome').click();
  assert.equal(f.controller.cloudInsert.hasUncertainOutcome(), true); assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  assert.equal(element('endTime').value, '11:30'); assert.equal(document.activeElement, element('verifyCloudInsertOutcome'));
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.issued(), 1); assert.equal(f.state.calendarRevision, 0);
});

test('v83 Insert UI: Back warns without consuming pending fields; canceled exit preserves the handle', async () => {
  const f = await setupCloudManualController({ rpc: () => { throw new Error('simulated loss'); } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save(); const proposal = f.controller.cloudInsert.getProposal();
  element('endTime').value = '11:00';
  const back = element('manualBack').click(); await waitForDialogTitle('Verifica prima l’esito');
  await element('appDialogActions').children[0].click(); await back;
  assert.equal(element('manualEntry').style.display, 'block'); assert.equal(element('endTime').value, '11:00');
  const leaving = f.controller.cloudInsert.confirmExit(); await waitForDialogTitle('Uscire con esito non verificato?');
  assert.match(element('appDialogMessage').textContent, /senza annullare/);
  await element('appDialogActions').children[0].click(); assert.equal(await leaving, false);
  assert.equal(f.controller.cloudInsert.getProposal().operationId, proposal.operationId);
  assert.equal(f.controller.resetTransientState(), false); assert.equal(f.bodies.length, 1);
});

test('v83 Insert UI: accepted exit and page close lose memory honestly, require reread and never resend', async () => {
  let reloads = 0; const handlers = new Map();
  const f = await setupCloudManualController({ rpc: () => { throw new Error('simulated loss'); }, reloadPage: () => { reloads++; },
    pageTarget: { addEventListener: (type, listener) => handlers.set(type, listener) } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const event = { preventDefault() { this.prevented = true; } }; handlers.get('beforeunload')(event);
  assert.equal(event.prevented, true);
  const leaving = f.controller.cloudInsert.confirmExit(); await waitForDialogTitle('Uscire con esito non verificato?');
  await element('appDialogActions').children[1].click(); assert.equal(await leaving, true);
  assert.equal(f.controller.cloudInsert.getProposal(), null); assert.equal(f.controller.cloudInsert.prepare().code, 'insert-reload-required');
  assert.match(element('manualCloudOutcomeStatus').textContent, /ricarica/);
  handlers.get('pagehide')({ persisted: false }); await element('reloadCloudInsertOutcome').click();
  assert.equal(reloads, 1); assert.equal(f.bodies.length, 1);
});

test('v83 Insert UI: logout during replay suppresses success and never restores focus to old fields', async () => {
  let calls = 0, release, entered; const ready = new Promise(done => { entered = done; });
  const f = await setupCloudManualController({ rpc: reply => {
    if (++calls === 1) throw new Error('simulated loss');
    return new Promise(done => { release = () => done(reply({ ok: true, revision: 1 })); entered(); });
  } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  element('verifyCloudInsertOutcome').focus(); const verifying = element('verifyCloudInsertOutcome').click();
  await Promise.race([ready, verifying.then(() => assert.ok(release))]);
  await f.adapter.setSession(null); f.controller.cloudInsert.syncOutcome(); document.activeElement = document.body;
  release(); await verifying;
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.controller.cloudInsert.getProposal(), null);
  assert.equal(document.activeElement, document.body); assert.match(element('manualCloudOutcomeStatus').textContent, /non è più verificabile/);
  assert.equal(element('verifyCloudInsertOutcome').hidden, true); assert.equal(f.bodies.length, 2);
});

test('v83 Insert UI: persisted page keeps replay; definitive pagehide loses it without claiming remote cancellation', async () => {
  const handlers = new Map();
  const f = await setupCloudManualController({ rpc: () => { throw new Error('simulated loss'); },
    pageTarget: { addEventListener: (type, listener) => handlers.set(type, listener) } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const id = f.controller.cloudInsert.getProposal().operationId;
  handlers.get('pagehide')({ persisted: true }); handlers.get('pageshow')();
  assert.equal(f.controller.cloudInsert.getProposal().operationId, id);
  handlers.get('pagehide')({ persisted: false });
  assert.equal(f.controller.cloudInsert.getProposal(), null); assert.equal(f.controller.cloudInsert.prepare().code, 'insert-reload-required');
  assert.match(element('manualCloudOutcomeStatus').textContent, /potrebbero essere già stati salvati/); assert.equal(f.bodies.length, 1);
});

const insertionConflictReply = reply => reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409);
function insertionRemoteSnapshot(f) {
  return { calendar: { id: f.state.activeCalendarId, revision: 2 }, revision: 2,
    shiftTypes: structuredClone(f.state.shiftTypes), shifts: { ...structuredClone(f.state.shifts),
      '2026-12-04': [{ id: 'remote-new', typeId: 'M2', kind: 'all-day' }] } };
}
test('v84 Insert UI: cancel preserves base and draft; confirmation prepares a fresh ID without a second send', async () => {
  let latest; const f = await setupCloudManualController({ rpc: insertionConflictReply, readSnapshot: () => latest });
  latest = insertionRemoteSnapshot(f); const original = structuredClone(f.state);
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const first = f.controller.cloudInsert.getProposal(), draft = f.controller.cloudInsert.getDraft();
  assert.equal(element('realignCloudInsertProposal').hidden, false); assert.equal(element('verifyCloudInsertOutcome').hidden, true);
  element('realignCloudInsertProposal').focus();
  const canceled = element('realignCloudInsertProposal').click(); await waitForDialogTitle('Riallineare la bozza di inserimento?');
  assert.match(element('appDialogMessage').textContent, /Base caricata:/); assert.match(element('appDialogMessage').textContent, /Ora sul server:/);
  assert.match(element('appDialogMessage').textContent, /Bozza proposta:/); assert.match(element('appDialogMessage').textContent, /termina 2026-12-02/);
  assert.match(element('appDialogMessage').textContent, /2026-12-04/);
  await element('appDialogActions').children[0].click(); await canceled;
  assert.deepEqual(f.state, original); assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  assert.equal(f.controller.cloudInsert.getProposal().operationId, first.operationId); assert.equal(f.issued(), 1);
  assert.equal(document.activeElement, element('realignCloudInsertProposal'));
  const confirmed = element('realignCloudInsertProposal').click(); await waitForDialogTitle('Riallineare la bozza di inserimento?');
  await element('appDialogActions').children[1].click(); await confirmed;
  const proposal = f.controller.cloudInsert.getProposal(); assert.equal(proposal.status, 'prepared');
  assert.notEqual(proposal.operationId, first.operationId); assert.equal(proposal.expectedRevision, 2);
  assert.equal(f.issued(), 2); assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 2);
  assert.deepEqual(f.state.shifts, latest.shifts); assert.deepEqual(f.controller.cloudInsert.getDraft(), draft);
  assert.equal(proposal.snapshot.shifts['2026-12-04'][0].id, 'remote-new');
  assert.equal(proposal.snapshot.shifts['2026-12-01'][1].kind, 'timed');
  assert.equal(element('finishManual').disabled, true); assert.equal(element('realignCloudInsertProposal').hidden, true);
  assert.match(element('manualCloudOutcomeStatus').textContent, /Nessun salvataggio/);
});

test('v84 Insert UI: remote overlap blocks confirmation; explicit draft correction preserves the remote shift', async () => {
  let latest; const f = await setupCloudManualController({ rpc: insertionConflictReply, readSnapshot: () => latest });
  latest = insertionRemoteSnapshot(f); latest.shifts['2026-12-02'] = [{ id: 'remote-overlap', typeId: 'M2', kind: 'timed', startTime: '09:00', endTime: '11:00' }];
  const before = structuredClone(f.state); f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const draft = f.controller.cloudInsert.getDraft(); const review = element('realignCloudInsertProposal').click();
  await waitForDialogTitle('Bozza da rivedere'); assert.match(element('appDialogMessage').textContent, /09:00–11:00/);
  assert.equal(element('appDialogActions').children.length, 1, 'No confirmation action for an invalid draft');
  await element('appDialogActions').children[0].click(); await review;
  assert.deepEqual(f.state, before); assert.deepEqual(f.controller.cloudInsert.getDraft(), draft); assert.equal(f.issued(), 1);
  assert.equal(f.controller.cloudInsert.canUseRecoveryControl('manualDayEntries'), true);
  await element('manualDayEntries').children[0].children[1].click();
  await addTimedDraft('12:00', '14:00');
  const corrected = f.controller.cloudInsert.getDraft();
  const confirm = element('realignCloudInsertProposal').click(); await waitForDialogTitle('Riallineare la bozza di inserimento?');
  await element('appDialogActions').children[1].click(); await confirm;
  assert.equal(f.issued(), 2); assert.equal(f.bodies.length, 1);
  assert.equal(f.state.shifts['2026-12-02'][0].id, 'remote-overlap');
  assert.deepEqual(f.controller.cloudInsert.getDraft(), corrected);
  assert.equal(f.controller.cloudInsert.getProposal().snapshot.shifts['2026-12-02'][1].startTime, '12:00');
});

test('v84 Insert UI: uncertainty cannot expose or invoke realignment', async () => {
  const f = await setupCloudManualController({ rpc: () => { throw new Error('simulated loss'); } });
  f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const id = f.controller.cloudInsert.getProposal().operationId;
  assert.equal(element('realignCloudInsertProposal').hidden, true); assert.equal(element('verifyCloudInsertOutcome').hidden, false);
  assert.equal((await f.controller.cloudInsert.realign()).code, 'insert-conflict-required');
  assert.equal(f.reads(), 0); assert.equal(f.issued(), 1); assert.equal(f.controller.cloudInsert.getProposal().operationId, id);
  assert.equal(f.controller.cloudInsert.canUseRecoveryControl('manualDayEntries'), false);
});

test('v84 Insert UI: concurrent realignment coalesces, and newer fields during confirmation invalidate review', async () => {
  let latest; const f = await setupCloudManualController({ rpc: insertionConflictReply, readSnapshot: () => latest });
  latest = insertionRemoteSnapshot(f); f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
  const before = structuredClone(f.state), first = f.controller.cloudInsert.getProposal().operationId;
  const task = f.controller.cloudInsert.realign(); assert.equal(f.controller.cloudInsert.realign(), task);
  await waitForDialogTitle('Riallineare la bozza di inserimento?');
  element('endTime').value = '11:30'; await element('appDialogActions').children[1].click();
  assert.equal((await task).code, 'insert-draft-changed'); assert.equal(f.issued(), 1); assert.equal(f.reads(), 1);
  assert.deepEqual(f.state, before); assert.equal(f.controller.cloudInsert.getProposal().operationId, first);
  assert.equal(element('endTime').value, '11:30'); assert.equal(f.bodies.length, 1);
});

test('v84 Insert UI: late read and account change during confirmation cannot adopt the wrong snapshot', async () => {
  for (const phase of ['reading', 'confirming']) {
    let latest, release;
    const f = await setupCloudManualController({ rpc: insertionConflictReply,
      readSnapshot: () => phase === 'reading' ? new Promise(done => { release = done; }) : latest });
    latest = insertionRemoteSnapshot(f); const before = structuredClone(f.state);
    f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
    const task = f.controller.cloudInsert.realign();
    if (phase === 'confirming') await waitForDialogTitle('Riallineare la bozza di inserimento?');
    await f.adapter.setSession({ accessToken: 'b' }); f.applicationContext.useCloud();
    if (phase === 'reading') release(latest);
    else await element('appDialogActions').children[1].click();
    assert.equal((await task).code, 'stale-request'); assert.deepEqual(f.state, before);
    assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1); assert.equal(f.controller.cloudInsert.getProposal(), null);
  }
});

for (const change of ['deleted', 'modified']) {
  test('v84 Insert UI: remote ' + change + ' turn is adopted without resurrecting or restoring the old baseline', async () => {
    let latest; const f = await setupCloudManualController({ rpc: insertionConflictReply, readSnapshot: () => latest });
    latest = insertionRemoteSnapshot(f);
    if (change === 'deleted') delete latest.shifts['2026-12-01'];
    else latest.shifts['2026-12-01'][0].startTime = '09:00';
    f.controller.cloudInsert.prepare(); await f.controller.cloudInsert.save();
    const task = element('realignCloudInsertProposal').click(); await waitForDialogTitle('Riallineare la bozza di inserimento?');
    await element('appDialogActions').children[1].click(); await task;
    const proposed = f.controller.cloudInsert.getProposal().snapshot.shifts['2026-12-01'];
    if (change === 'deleted') { assert.equal(proposed.some(entry => entry.id === 'existing'), false); assert.equal(f.state.shifts['2026-12-01'], undefined); }
    else assert.equal(proposed.find(entry => entry.id === 'existing').startTime, '09:00');
    assert.equal(f.state.calendarRevision, 2); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 2);
  });
}

function installManualViewport(t, width, height) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const mobile = Object.assign(new EventTarget(), { matches: width < 600 });
  const viewport = Object.assign(new EventTarget(), { height, offsetTop: 0, scale: 1 });
  const browser = Object.assign(new EventTarget(), { innerHeight: height, visualViewport: viewport, matchMedia: () => mobile });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser });
  t.after(() => previous ? Object.defineProperty(globalThis, 'window', previous) : delete globalThis.window);
  return { mobile, viewport, browser };
}

for (const [width, height] of [[320, 568], [360, 640], [393, 852]]) {
  test(`9.8.2c: editor mobile ${width}x${height}, riepilogo compatto e bozza conservata`, async t => {
    installManualViewport(t, width, height);
    const { state, controller } = setupManual();
    state.shifts['2026-12-01'] = Array.from({ length: 10 }, (_, index) => ({ id: `saved-${index}`, typeId: 'M2', kind: 'all-day' }));
    const before = structuredClone(state);
    controller.open();
    await element('startManual').click();
    assert.equal(element('manualPanel').classList.contains('editing-day'), true);
    assert.equal(element('manualEntry').style.height, `${height}px`);
    assert.equal(element('manualSavedSummary').open, false);
    assert.equal(element('manualSavedTitle').textContent, 'Turni già presenti (10)');
    assert.equal(element('manualSavedEntries').children[0].children.length, 10);
    element('manualSavedSummary').open = true;
    assert.deepEqual(state, before);
    assert.equal(controller.hasPendingChanges(), false);
    await element('manualNext').click();
    assert.equal(element('manualSavedSummary').open, false);
    await element('manualChoices').children[0].click();
    await element('manualNext').click();
    await element('manualBack').click();
    assert.equal(element('manualDayEntries').children.length, 1);
    assert.equal(controller.hasPendingChanges(), true);
    assert.deepEqual(state, before);
  });
}

test('9.8.2c: cambio giorno azzera lo scorrimento e conserva il focus sui comandi stabili', async () => {
  const { controller } = setupManual();
  controller.open();
  await element('startManual').click();
  const next = element('manualNext');
  next.focus();
  element('manualDayContent').scrollTop = 240;
  element('manualEditorLayout').scrollTop = 50;
  await next.click();
  assert.equal(document.activeElement, next);
  assert.equal(element('manualDayContent').scrollTop, 0);
  assert.equal(element('manualEditorLayout').scrollTop, 0);
  assert.match(element('manualDateAnnouncement').textContent, /2 dicembre 2026.*Giorno 2 di 31/);
  for (let count = 0; count < 4; count++) await next.click();
  assert.match(element('manualDateSubtitle').textContent, /Giorno 6 di 31/);
  assert.equal(document.activeElement, next);
  element('manualBack').focus();
  await element('manualBack').click();
  assert.equal(document.activeElement, element('manualBack'));
  assert.match(element('manualDateSubtitle').textContent, /Giorno 5 di 31/);
});

test('9.8.2c: errore orario conserva data e scorrimento e rende visibile il campo', async () => {
  const { controller } = setupManual();
  controller.open();
  await element('startManual').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  assert.equal(element('manualTimedFields').hidden, false);
  assert.equal(element('manualTimedFields').style.display, undefined);
  await element('manualChoices').children[0].click();
  element('endTime').value = '';
  element('manualDayContent').scrollTop = 160;
  const announcement = element('manualDateAnnouncement').textContent;
  const advancing = element('manualNext').click();
  await waitForDialogTitle('Orari mancanti');
  await element('appDialogActions').children[0].click();
  await advancing;
  assert.equal(element('manualDayContent').scrollTop, 160);
  assert.equal(element('manualDateAnnouncement').textContent, announcement);
  assert.equal(document.activeElement, element('endTime'));
  assert.deepEqual(element('endTime').lastScrollOptions, { block: 'nearest', inline: 'nearest' });
});

test('9.8.2c: viewport ridotto e ritorno al tablet rispettano campi e bozza', async t => {
  const { mobile, viewport } = installManualViewport(t, 393, 852);
  const { controller } = setupManual();
  controller.open();
  await element('startManual').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '22:00';
  element('endTime').value = '06:00';
  await element('manualChoices').children[0].click();
  viewport.height = 240;
  viewport.offsetTop = 20;
  viewport.dispatchEvent(new Event('resize'));
  assert.equal(element('manualEntry').style.height, '240px');
  assert.equal(element('manualEntry').style.top, '20px');
  assert.equal(element('manualEntry').classList.contains('manual-editor-short'), true);
  viewport.height = 450;
  viewport.offsetTop = 0;
  viewport.dispatchEvent(new Event('resize'));
  assert.equal(element('manualEntry').classList.contains('manual-editor-short'), false);
  const finish = element('finishManual');
  finish.focus();
  mobile.matches = false;
  mobile.dispatchEvent(new Event('change'));
  assert.equal(finish.parent, element('manualCompletionActions'));
  assert.equal(document.activeElement, finish);
  assert.equal(element('manualEntry').style.height, '');
  assert.equal(element('manualEntry').style.top, '');
  assert.equal(element('manualSavedSummary').open, true);
  assert.equal(element('startTime').value, '22:00');
  assert.equal(element('endTime').value, '06:00');
  assert.equal(controller.hasPendingChanges(), true);
  mobile.matches = true;
  mobile.dispatchEvent(new Event('change'));
  assert.equal(finish.parent, element('manualHeaderActions'));
  assert.equal(document.activeElement, finish);
  assert.equal(finish.listeners.get('click').length, 1);
  controller.resetTransientState();
  assert.equal(element('manualPanel').classList.contains('editing-day'), false);
  viewport.dispatchEvent(new Event('resize'));
  assert.equal(element('manualEntry').style.height, '');
});

test('9.8.2c: ritorno alla data iniziale rimuove la modalità editor senza perdere la bozza', async t => {
  installManualViewport(t, 320, 568);
  const { controller } = setupManual();
  controller.open();
  await element('startManual').click();
  await element('manualChoices').children[0].click();
  await element('manualBack').click();
  assert.equal(element('manualSetup').style.display, 'block');
  assert.equal(element('manualPanel').classList.contains('editing-day'), false);
  assert.equal(element('manualEntry').style.height, '');
  assert.equal(controller.hasPendingChanges(), true);
  await element('startManual').click();
  assert.equal(element('manualPanel').classList.contains('editing-day'), true);
  assert.equal(element('manualDayEntries').children.length, 1);
});

async function prepareManualSelection(options) {
  const context = setupManual(options);
  context.controller.open();
  await element('startManual').click();
  await element('manualChoices').children[0].click();
  return context;
}

async function prepareManualConflict(options) {
  const context = await prepareManualSelection(options);
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '09:15';
  element('endTime').value = '17:45';
  await addCurrentManualEntry();

  return context;
}

async function waitForDialogTitle(title) {
  for (let attempt = 0; attempt < 30; attempt++) {
    if (element('appDialog').open && element('appDialogTitle').textContent === title) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error(`Dialogo non apparso: ${title}`);
}

test('attesa dialogo: un titolo residuo a dialogo chiuso non anticipa la prossima apertura', async () => {
  resetTestDom();
  const title = 'Confronto ripetuto';
  element('appDialogTitle').textContent = title;
  assert.equal(element('appDialog').open, false);
  let resolved = false;
  const waiting = waitForDialogTitle(title).then(() => { resolved = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, false, 'Il testo residuo non rappresenta una richiesta aperta');
    element('appDialogTitle').textContent = 'Altro dialogo';
    element('appDialog').showModal();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(resolved, false, 'Anche un dialogo aperto deve avere il titolo atteso');
    element('appDialogTitle').textContent = title;
    await waiting;
    assert.equal(resolved, true);
    assert.equal(element('appDialog').open, true);
  } finally {
    element('appDialog').close();
    await waiting.catch(() => {});
  }
});

async function beginConfirmedManualFinish() {
  const finishing = element('finishManual').click();
  await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[1].click();
  return { finishing };
}

function setupEdit({ persistCalendar, recoverConflict, showCalendar = () => {}, cloudBoundaryFactory, pageTarget, reloadPage, enableCloudEdit = false, enableCloudChanges=false } = {}) {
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
  const cloudBoundary = cloudBoundaryFactory?.(state);
  const controller = createEditController(state, saveActiveCalendar, showCalendar, coordinator, recoverConflict, { cloudBoundary, pageTarget, reloadPage, enableCloudEdit, enableCloudChanges });
  return { state, coordinator, date, controller, saveActiveCalendar, cloudBoundary };
}

async function prepareEditConflict(options) {
  const context = setupEdit(options);
  context.controller.open();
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
  const controller = createConfigController(state, saveActiveCalendar, coordinator, recoverConflict);
  controller.open();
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
  resetTestDom();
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
  }, createOperationCoordinator());

  controller.open();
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
  controller.open();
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

  const start = element('startTime');
  const end = element('endTime');
  start.value = end.value = '';
  start.validity = end.validity = { valid: true, badInput: false };
  assert.equal(controller.hasPendingChanges(), false);
  start.validity = { valid: false, badInput: true };
  assert.equal(controller.hasPendingChanges(), true);
  allDayRadio.listeners.get('change')[0]({ target: { value: 'all-day' } });
  assert.equal(controller.hasPendingChanges(), false);

  await choices[0].click();
  assert.equal(controller.hasPendingChanges(), true);

  controller.resetTransientState();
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

async function addTimedDraft(startTime, endTime) {
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = startTime;
  element('endTime').value = endTime;
  await element('manualChoices').children[0].click();
  await addCurrentManualEntry();
}

async function addCurrentManualEntry() {
  const adding = element('addManualEntry').click();
  await waitForDialogTitle('Turno aggiunto');
  await element('appDialogActions').children[0].click();
  await adding;
}

function draftRows() {
  return element('manualDayEntries').children.map(row => row.children[0].textContent);
}

test('Indietro e Inizia riprendono una giornata vuota e conservano gli orari ancora senza tipologia', async () => {
  const { controller, state } = setupManual({ persistCalendar: () => assert.fail('Scrittura durante la navigazione') });
  const original = structuredClone(state);
  controller.open();
  await element('startManual').click();
  await element('manualBack').click();
  await element('startManual').click();
  assert.equal(controller.hasPendingChanges(), false);
  assert.deepEqual(draftRows(), []);
  assert.equal(element('appDialog').open, false);

  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '07:15';
  element('endTime').value = '11:45';
  await element('manualBack').click();
  await element('startManual').click();
  assert.equal(element('manualSetup').style.display, 'none');
  assert.equal(element('startDate').value, '2026-12-01');
  assert.equal(element('startTime').value, '07:15');
  assert.equal(element('endTime').value, '11:45');
  assert.equal(element('manualTimedFields').hidden, false);
  assert.deepEqual(draftRows(), []);
  assert.equal(controller.hasPendingChanges(), true);
  assert.deepEqual(state, original);
});

test('la ripresa mantiene i turni orari, notturni e multi-giorno e li salva una sola volta', async () => {
  const writes = [];
  const { controller, state } = setupManual({
    date: '2026-12-02',
    persistCalendar: async (id, snapshot, revision) => {
      writes.push({ id, snapshot: structuredClone(snapshot), revision });
      return { ok: true, revision: revision + 1 };
    }
  });
  const original = structuredClone(state);
  controller.open();
  await element('startManual').click();
  await addTimedDraft('07:15', '11:45');
  await addTimedDraft('22:00', '06:00');
  const firstDay = draftRows();
  assert.equal(firstDay.length, 2);
  assert.match(firstDay[0], /M2.*07:15-11:45/);
  assert.match(firstDay[1], /M2.*22:00-06:00/);
  await element('manualNext').click();
  await addTimedDraft('08:00', '12:00');
  await element('manualBack').click();
  await element('manualBack').click();
  await element('startManual').click();
  assert.deepEqual(draftRows(), firstDay);
  assert.equal(element('manualDateTitle').textContent, 'mercoledì 2 dicembre 2026');

  await element('manualBack').click();
  element('startDate').value = '2026-12-01';
  await element('startManual').click();
  assert.deepEqual(draftRows(), firstDay);
  assert.match(element('manualDateSubtitle').textContent, /^Giorno 2 di 31$/);
  assert.equal(element('appDialog').open, false);
  assert.equal(writes.length, 0);
  assert.deepEqual(state, original);

  const { finishing } = await beginConfirmedManualFinish();
  await finishing;
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, original.activeCalendarId);
  assert.equal(writes[0].revision, original.calendarRevision);
  assert.deepEqual(writes[0].snapshot.shifts['2026-12-02'].map(({ typeId, startTime, endTime, endDate }) => (
    { typeId, startTime, endTime, endDate }
  )), [
    { typeId: 'M2', startTime: '07:15', endTime: '11:45', endDate: undefined },
    { typeId: 'M2', startTime: '22:00', endTime: '06:00', endDate: '2026-12-03' }
  ]);
  assert.equal(writes[0].snapshot.shifts['2026-12-03'][0].startTime, '08:00');
  assert.equal(controller.hasPendingChanges(), false);
});

test('una data successiva compatibile conserva le voci a partire dal nuovo inizio', async () => {
  const { controller } = setupManual({ persistCalendar: () => assert.fail('Scrittura durante la navigazione') });
  controller.open();
  await element('startManual').click();
  await element('manualNext').click();
  await element('manualChoices').children[0].click();
  await element('manualBack').click();
  await element('manualBack').click();
  element('startDate').value = '2026-12-02';
  await element('startManual').click();
  assert.equal(element('appDialog').open, false);
  assert.match(element('manualDateSubtitle').textContent, /^Giorno 1 di 30$/);
  assert.match(draftRows()[0], /M2.*intera giornata/);
});

test('Resta qui ed Esc conservano la bozza, mentre lo scarto confermato apre la nuova data', async () => {
  const { controller, state, coordinator } = setupManual({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  const before = structuredClone(state);
  controller.open();
  await element('startManual').click();
  await addTimedDraft('07:15', '11:45');
  element('startTime').value = '13:25';
  element('endTime').value = '16:05';
  await element('manualBack').click();
  const rows = element('manualDayEntries').children;
  for (const escape of [false, true]) {
    element('startDate').value = '2026-12-02';
    const starting = element('startManual').click();
    await waitForDialogTitle('Cambiare la data di inizio?');
    assert.equal(coordinator.busy, true);
    await element('startManual').click();
    if (escape) await element('appDialog').listeners.get('cancel')[0]({ preventDefault() {} });
    else await element('appDialogActions').children[0].click();
    await starting;
    assert.equal(coordinator.busy, false);
    assert.equal(element('appDialog').open, false);
    assert.equal(element('manualSetup').style.display, 'block');
    assert.equal(element('startDate').value, '2026-12-02');
    assert.equal(element('startTime').value, '13:25');
    assert.equal(element('endTime').value, '16:05');
    assert.strictEqual(element('manualDayEntries').children, rows);
  }
  element('startDate').value = '2026-12-01';
  await element('startManual').click();
  assert.match(draftRows()[0], /M2.*07:15-11:45/);
  assert.equal(element('startTime').value, '13:25');
  await element('manualBack').click();
  element('startDate').value = '2027-01-02';
  const starting = element('startManual').click();
  await confirmPrimaryDialog('Cambiare la data di inizio?');
  await starting;
  assert.equal(element('manualSetup').style.display, 'none');
  assert.equal(element('manualDateTitle').textContent, 'sabato 2 gennaio 2027');
  assert.deepEqual(draftRows(), []);
  assert.equal(element('startTime').value, '08:00');
  assert.equal(element('manualTimedFields').hidden, true);
  assert.equal(controller.hasPendingChanges(), false);
  assert.deepEqual(state, before);
});

test('una data incompatibile protegge anche gli orari senza alcuna riga', async () => {
  const { controller } = setupManual({ persistCalendar: () => assert.fail('Scrittura durante la navigazione') });
  controller.open();
  await element('startManual').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '07:15';
  await element('manualBack').click();
  element('startDate').value = '2026-12-02';
  const starting = element('startManual').click();
  await waitForDialogTitle('Cambiare la data di inizio?');
  await element('appDialogActions').children[0].click();
  await starting;
  assert.equal(element('startTime').value, '07:15');
  assert.deepEqual(draftRows(), []);
  assert.equal(controller.hasPendingChanges(), true);
});

test('cambiare giornata con orari senza tipologia richiede conferma e conserva le righe della bozza', async () => {
  const { controller, state } = await prepareManualSelection({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  const before = structuredClone(state);
  await element('manualNext').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '09:30';
  const backing = element('manualBack').click();
  await waitForDialogTitle('Cambiare giornata?');
  await element('appDialogActions').children[0].click();
  await backing;
  assert.match(element('manualDateSubtitle').textContent, /^Giorno 2 /);
  assert.equal(element('startTime').value, '09:30');
  assert.equal(controller.hasPendingChanges(), true);

  const advancing = element('manualNext').click();
  await confirmPrimaryDialog('Cambiare giornata?');
  await advancing;
  assert.match(element('manualDateSubtitle').textContent, /^Giorno 3 /);
  assert.equal(element('startTime').value, '08:00');
  await element('manualBack').click();
  await element('manualBack').click();
  assert.match(draftRows()[0], /M2.*intera giornata/);
  assert.deepEqual(state, before);
});

test('la conferma di scarto obsoleta non riprende un inserimento già abbandonato', async () => {
  const { controller, state, coordinator } = setupManual({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  for (const nextCalendar of ['calendar-active', 'calendar-b']) {
    controller.open();
    await element('startManual').click();
    await addTimedDraft('07:15', '11:45');
    await element('manualBack').click();
    element('startDate').value = '2026-12-02';
    const stale = element('startManual').click();
    await waitForDialogTitle('Cambiare la data di inizio?');
    state.activeCalendarId = nextCalendar;
    controller.resetTransientState();
    controller.open();
    element('startDate').value = '2026-12-15';
    await confirmPrimaryDialog('Cambiare la data di inizio?');
    await stale;
    assert.equal(coordinator.busy, false);
    assert.equal(element('manualSetup').style.display, 'block');
    assert.equal(element('startDate').value, '2026-12-15');
    assert.deepEqual(draftRows(), []);
    assert.equal(controller.hasPendingChanges(), false);
  }
});

test('il reset svuota una bozza multi-giorno dalla schermata iniziale e il controller riparte sul calendario attivo', async () => {
  const writes = [];
  const { state, controller, coordinator } = await prepareManualSelection({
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
  controller.open();
  await element('startManual').click();
  assert.equal(element('manualDateSubtitle').textContent, 'Giorno 1 di 1');
  assert.equal(element('manualNext').textContent, 'Termina');
  await element('manualChoices').children[0].click();
  await addCurrentManualEntry();
  await element('manualNext').click();
  assert.equal(controller.hasPendingChanges(), false);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, 'calendar-b');
  assert.equal(writes[0].revision, 0);
  assert.deepEqual(Object.keys(writes[0].shifts), ['2026-12-31']);
  assert.equal(writes[0].shifts['2026-12-31'][0].typeId, 'B');
});

for (const { button, label, date } of [
  { button: 'finishManual', label: 'Completa inserimento anticipato', date: '2026-12-01' },
  { button: 'manualNext', label: 'Termina', date: '2026-12-31' }
]) {
  test(`${label} blocca i clic con campi pendenti non completabili`, async () => {
    const writes = [];
    const { state, controller, coordinator } = setupManual({
      date,
      persistCalendar: async (id, snapshot, revision) => {
        writes.push({ id, snapshot: structuredClone(snapshot), revision });
        return { ok: true, revision: revision + 1 };
      }
    });
    const before = structuredClone(state);
    controller.open();
    await element('startManual').click();
    if (button === 'manualNext') assert.equal(element(button).textContent, label);
    await addTimedDraft('07:15', '11:45');
    const draft = draftRows();
    element('startTime').value = '13:25';
    element('endTime').value = '16:05';

    const invalidCases = [[false, 'Tipologia mancante']];
    for (const [selectType, title] of invalidCases) {
      if (selectType) await element('manualChoices').children[0].click();
      const completing = element(button).click();
      await waitForDialogTitle(title);
      assert.equal(coordinator.busy, true);
      await element(button).click();
      assert.equal(element('appDialogTitle').textContent, title);
      await element('appDialogActions').children[0].click();
      await completing;
      assert.equal(element('appDialog').open, false);
      assert.equal(coordinator.busy, false);
      assert.equal(element('manualEntry').style.display, 'block');
      assert.deepEqual(draftRows(), draft);
      assert.equal(element('startTime').value, '13:25');
      assert.equal(element('endTime').value, '16:05');
      assert.equal(element('manualChoices').children[0].attributes['aria-pressed'], String(selectType));
      assert.equal(controller.hasPendingChanges(), true);
      assert.deepEqual(writes, []);
      assert.deepEqual(state, before);
    }

    await element('manualChoices').children[0].click();
    const saving = element(button).click();
    if (button === 'finishManual') await confirmPrimaryDialog('Salvare i turni?');
    await saving;
    assert.equal(writes.length, 1);
    assert.equal(writes[0].id, before.activeCalendarId);
    assert.equal(writes[0].revision, before.calendarRevision);
    assert.deepEqual(writes[0].snapshot.shifts[date].map(({ startTime, endTime }) => [startTime, endTime]), [
      ['07:15', '11:45'], ['13:25', '16:05']
    ]);
    assert.deepEqual(state.shifts[date], writes[0].snapshot.shifts[date]);
    assert.equal(state.calendarRevision, before.calendarRevision + 1);
    assert.equal(controller.hasPendingChanges(), false);
  });

  test(`${label} blocca gli orari parziali nativi e salva dopo la correzione`, async () => {
    const writes = [];
    const { state, controller } = setupManual({
      date,
      persistCalendar: async (_id, snapshot, revision) => {
        writes.push(structuredClone(snapshot));
        return { ok: true, revision: revision + 1 };
      }
    });
    const before = structuredClone(state);
    controller.open();
    await element('startManual').click();
    if (button === 'manualNext') assert.equal(element(button).textContent, label);
    await addTimedDraft('07:15', '11:45');
    const draft = draftRows();
    const start = element('startTime');
    const end = element('endTime');
    start.value = end.value = '';
    start.validity = end.validity = { valid: true, badInput: false };

    for (const [field, value, validity, message] of [
      [start, '', { valid: false, badInput: true }, /ora di inizio/],
      [end, '', { valid: false, badInput: true }, /ora di fine/],
      [end, '16:05', { valid: false, badInput: false, stepMismatch: true }, /ora di fine/]
    ]) {
      field.value = value;
      field.validity = validity;
      const completing = element(button).click();
      await waitForDialogTitle('Orario incompleto o non valido');
      assert.match(element('appDialogMessage').textContent, message);
      await element('appDialogActions').children[0].click();
      await completing;
      assert.deepEqual(draftRows(), draft);
      assert.deepEqual(state, before);
      assert.deepEqual(writes, []);
      assert.equal(element('manualEntry').style.display, 'block');
      assert.equal(field.value, value);
      assert.deepEqual(field.validity, validity);
      field.value = '';
      field.validity = { valid: true, badInput: false };
    }

    start.value = '13:25';
    end.value = '16:05';
    await element('manualChoices').children[0].click();
    await addCurrentManualEntry();
    const completing = element(button).click();
    if (button === 'finishManual') await confirmPrimaryDialog('Salvare i turni?');
    await completing;
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].shifts[date].map(({ startTime, endTime }) => [startTime, endTime]), [
      ['07:15', '11:45'], ['13:25', '16:05']
    ]);
    assert.equal(state.calendarRevision, before.calendarRevision + 1);
  });
}

test('Termina conserva gli orari incompleti o non validi e salva una notte valida con data finale', async () => {
  const date = '2026-12-31';
  const writes = [];
  const { state, controller } = setupManual({
    date,
    persistCalendar: async (_id, snapshot, revision) => {
      writes.push(structuredClone(snapshot));
      return { ok: true, revision: revision + 1 };
    }
  });
  const before = structuredClone(state);
  controller.open();
  await element('startManual').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '22:00';
  element('endTime').value = '';
  for (const [endTime, title, selected, messagePattern] of [
    ['', 'Tipologia mancante', false, /tipologia.*ora di fine/],
    ['', 'Orari mancanti', true, /ora di fine/],
    ['22:00', 'Turno non valido', true, /orari uguali/]
  ]) {
    element('endTime').value = endTime;
    if (selected && title === 'Orari mancanti') await element('manualChoices').children[0].click();
    const completing = element('manualNext').click();
    await waitForDialogTitle(title);
    assert.match(element('appDialogMessage').textContent, messagePattern);
    await element('appDialogActions').children[0].click();
    await completing;
    assert.deepEqual(draftRows(), []);
    assert.deepEqual(state, before);
    assert.deepEqual(writes, []);
    assert.equal(element('startTime').value, '22:00');
    assert.equal(element('endTime').value, endTime);
    assert.equal(element('manualChoices').children[0].attributes['aria-pressed'], String(selected));
  }
  element('endTime').value = '06:00';
  await element('manualNext').click();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].shifts[date], [{
    id: state.shifts[date][0].id, typeId: 'M2', kind: 'timed',
    startTime: '22:00', endTime: '06:00', endDate: '2027-01-01'
  }]);
  assert.equal(controller.hasPendingChanges(), false);
});

test('il riepilogo distingue turni salvati e bozza e segue la giornata corrente', async () => {
  const { state, controller } = setupManual({ date: '2026-12-01' });
  state.shiftTypes.push({ id: 'old', code: 'N', description: 'Notte', color: '#888888', archived: true });
  state.shifts['2026-12-01'] = [
    { id: 'night', kind: 'timed', typeId: 'old', startTime: '22:00', endTime: '06:00' },
    { id: 'missing', kind: 'timed', typeId: 'missing', startTime: '07:00', endTime: '08:00' }
  ];
  const before = structuredClone(state);
  controller.open();
  await element('startManual').click();
  const saved = element('manualSavedEntries');
  assert.equal(saved.children[0].children.length, 2);
  assert.match(saved.children[0].children[0].children[1].textContent, /archiviata/);
  assert.match(saved.children[0].children[0].children[2].textContent, /06:00.*2 dicembre/);
  assert.match(saved.children[0].children[1].children[1].textContent, /non disponibile/);
  assert.equal(element('manualDayEntries').children.length, 0);
  await element('manualNext').click();
  assert.match(saved.children[0].textContent, /Nessun turno/);
  await element('manualBack').click();
  assert.equal(saved.children[0].children.length, 2);
  assert.deepEqual(state, before);
});

test('il riallineamento aggiorna il riepilogo conservando la bozza', async () => {
  let state;
  const context = await prepareManualSelection({
    persistCalendar: async () => ({ ok: false, conflict: true }),
    recoverConflict: async () => {
      state.shifts['2026-12-01'] = [{ id: 'remote', kind: 'timed', typeId: 'M2', startTime: '07:00', endTime: '08:00' }];
      return true;
    }
  });
  state = context.state;
  const completing = element('finishManual').click();
  await confirmPrimaryDialog('Salvare i turni?');
  await completing;
  assert.equal(element('manualDayEntries').children.length, 1);
  assert.match(element('manualSavedEntries').children[0].children[0].children[2].textContent, /07:00–08:00/);
});

test('completamento diretto orario conserva la bozza dopo annullamento e salva una sola voce al retry', async () => {
  const writes = [];
  const { controller } = setupManual({
    persistCalendar: async (_id, snapshot, revision) => {
      writes.push(structuredClone(snapshot));
      return { ok: true, revision: revision + 1 };
    }
  });
  let focused = 0;
  const returnButton = element('returnCalendarBtn');
  element('manualPanel').classList.add('active');
  returnButton.getClientRects = () => [{}];
  returnButton.focus = () => { focused++; };
  controller.open();
  await element('startManual').click();
  allDayRadio.listeners.get('change')[0]({ target: { value: 'timed' } });
  element('startTime').value = '22:00';
  element('endTime').value = '06:00';
  await element('manualChoices').children[0].click();
  const first = element('finishManual').click();
  await waitForDialogTitle('Salvare i turni?');
  await element('appDialogActions').children[0].click();
  await first;
  assert.equal(focused, 0);
  assert.equal(writes.length, 0);
  assert.equal(draftRows().length, 1);
  const retry = element('finishManual').click();
  await confirmPrimaryDialog('Salvare i turni?');
  await retry;
  assert.equal(focused, 1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].shifts['2026-12-01'].length, 1);
  assert.equal(writes[0].shifts['2026-12-01'][0].endDate, '2026-12-02');
});

test('Avanti e Termina salvano tre giornate intere senza usare il pulsante Aggiungi', async () => {
  const writes = [];
  const { controller } = setupManual({
    date: '2026-12-29',
    persistCalendar: async (_id, snapshot, revision) => {
      writes.push(structuredClone(snapshot));
      return { ok: true, revision: revision + 1 };
    }
  });
  controller.open();
  await element('startManual').click();
  for (const label of ['Avanti', 'Avanti', 'Termina']) {
    assert.equal(element('manualNext').textContent, label);
    await element('manualChoices').children[0].click();
    assert.equal(element('addManualEntry').style.display, 'none');
    await element('manualNext').click();
  }
  assert.equal(writes.length, 1);
  const dates = ['2026-12-29', '2026-12-30', '2026-12-31'];
  assert.deepEqual(Object.keys(writes[0].shifts), ['2026-11-30', ...dates]);
  for (const date of dates) {
    const entries = writes[0].shifts[date];
    assert.equal(entries.length, 1);
    assert.equal(entries[0].kind, 'all-day');
  }
  assert.equal(controller.hasPendingChanges(), false);
});

test('Completa inserimento anticipato include una giornata intera selezionata', async () => {
  const writes = [];
  const { state } = await prepareManualSelection({
    persistCalendar: async (_id, snapshot, revision) => {
      writes.push(structuredClone(snapshot));
      return { ok: true, revision: revision + 1 };
    }
  });
  assert.equal(element('addManualEntry').style.display, 'none');
  const completing = element('finishManual').click();
  await confirmPrimaryDialog('Salvare i turni?');
  await completing;
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].shifts['2026-12-01'], [{
    id: state.shifts['2026-12-01'][0].id, typeId: 'M2', kind: 'all-day'
  }]);
});

test('la conferma di completamento rivalida i campi e rifiuta una bozza cambiata nel frattempo', async () => {
  const { state, controller, coordinator } = setupManual({ persistCalendar: () => assert.fail('Conferma obsoleta') });
  const before = structuredClone(state);
  const changedDraft = async change => {
    await addTimedDraft('07:15', '11:45');
    const finishing = element('finishManual').click();
    await waitForDialogTitle('Salvare i turni?');
    assert.equal(coordinator.busy, true);
    return { finishing, expectedTitle: await change() };
  };
  const dismiss = async (finishing, expectedTitle) => {
    await element('appDialogActions').children[1].click();
    await waitForDialogTitle(expectedTitle);
    await element('appDialogActions').children[0].click();
    await finishing;
    assert.deepEqual(state, before);
    assert.equal(element('manualEntry').style.display, 'block');
  };
  controller.open();
  await element('startManual').click();
  const fieldsChanged = await changedDraft(() => {
    element('startTime').value = '13:25';
    element('endTime').value = '16:05';
    return 'Tipologia mancante';
  });
  await dismiss(fieldsChanged.finishing, fieldsChanged.expectedTitle);
  assert.equal(element('startTime').value, '13:25');
  assert.equal(draftRows().length, 1);
  await element('manualDayEntries').children[0].children[1].click();
  const rowRemoved = await changedDraft(async () => {
    await element('manualDayEntries').children[0].children[1].click();
    return 'Bozza modificata';
  });
  await dismiss(rowRemoved.finishing, rowRemoved.expectedTitle);
  assert.deepEqual(draftRows(), []);

  const partialTime = await changedDraft(() => {
    element('startTime').value = element('endTime').value = '';
    element('startTime').validity = { valid: false, badInput: true };
    return 'Orario incompleto o non valido';
  });
  await dismiss(partialTime.finishing, partialTime.expectedTitle);
  assert.equal(draftRows().length, 1);
  assert.equal(element('startTime').value, '');
  assert.equal(element('startTime').validity.badInput, true);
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
  test(`${label} salva la riga aggiunta una sola volta dopo conflitto e riallineamento`, { timeout: 5000 }, async () => {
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
    await addCurrentManualEntry();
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

test('Termina rivalida la bozza contro un turno sovrapposto caricato durante il riallineamento', async () => {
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

  await addCurrentManualEntry();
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

test('Completa inserimento conserva la bozza dopo un errore ordinario e permette di salvarla', async () => {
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

  await addCurrentManualEntry();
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
    await addCurrentManualEntry();
    const { finishing: retry } = await beginConfirmedManualFinish();
    await retry;
    assert.equal(persistCalls, 2);
    assert.equal(state.shifts['2026-11-30'][0].id, 'existing');
    assert.equal(state.shifts[date].length, 1);
    assert.equal(state.shifts[date][0].typeId, replacement.id);
  });
}

test('la modifica confronta tipologia e orari caricati e conserva la proposta dopo un errore', async () => {
  const { state, controller } = setupEdit({
    persistCalendar: async () => ({ ok: false, error: new Error('Scrittura fallita.') })
  });
  assert.equal(controller.hasPendingChanges(), false);
  controller.open();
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
  assert.equal(controller.hasPendingChanges(), true);
  assert.deepEqual(state, before);
});

const discardEditTitle = 'Scartare la modifica del turno?';

function selectedEditRow() {
  return element('editTimedEntries').children.findIndex(row => row.className === 'primary-btn');
}

function selectedEditType() {
  return element('editChoices').children.find(button => button.className.includes('selected'))?.innerHTML;
}

test('l’apertura diretta carica, salva ed elimina il secondo turno per ID', async () => {
  const writes = [];
  const { controller, coordinator, date, state } = setupEdit({
    persistCalendar: async (_id, snapshot, revision) => {
      writes.push(structuredClone(snapshot.shifts));
      return { ok: true, revision: revision + 1 };
    }
  });
  const second = { id: 'night', kind: 'timed', typeId: 'M3', startTime: '22:00', endTime: '06:00', endDate: '2026-12-02' };
  state.shifts[date].push(second);
  const before = structuredClone(state);
  assert.equal(await controller.openForShift(date, second.id, {
    onOpen: () => assert.equal(coordinator.busy, true)
  }), true);
  assert.equal(coordinator.busy, false);
  assert.equal(selectedEditRow(), 1);
  assert.match(selectedEditType(), /M3/);
  assert.equal(element('editDate').value, date);
  assert.equal(element('editStartTime').value, '22:00');
  assert.equal(element('editEndTime').value, '06:00');
  assert.deepEqual(state, before);
  assert.deepEqual(writes, []);
  element('editEndTime').value = '05:30';
  await element('saveEdit').click();
  assert.deepEqual(writes[0][date], [before.shifts[date][0], { ...second, endTime: '05:30' }]);

  assert.equal(await controller.openForShift(date, second.id), true);
  const deleting = element('deleteSelectedShift').click();
  await confirmPrimaryDialog('Conferma eliminazione turno');
  await waitForDialogTitle('Turno eliminato');
  await element('appDialogActions').children[0].click();
  await deleting;
  assert.deepEqual(writes[1][date], [before.shifts[date][0]]);
  assert.equal(state.calendarRevision, before.calendarRevision + 2);
});

test('l’apertura diretta rifiuta riferimenti invalidi senza perdere la proposta', async () => {
  const { controller, coordinator, date, state } = setupEdit({ persistCalendar: () => assert.fail('Scrittura inattesa') });
  await controller.openForShift(date, 'shift-edit');
  element('editEndTime').value = '11:45';
  state.shifts['2026-12-02'] = [
    { ...state.shifts[date][0], id: 'duplicate' }, { ...state.shifts[date][0], id: 'duplicate' },
    { ...state.shifts[date][0], id: 'other-day' }
  ];
  const before = structuredClone(state);
  for (const [requestedDate, id, title] of [
    ['2026-02-30', 'shift-edit', 'Data non valida'],
    [date, '', 'Identificativo non valido'],
    [date, 'duplicate', 'Identificativo non univoco'],
    [date, 'other-day', 'Turno non disponibile'],
    [date, 'absent', 'Turno non disponibile']
  ]) {
    const opening = controller.openForShift(requestedDate, id);
    await waitForDialogTitle(title);
    assert.equal(coordinator.busy, true);
    await element('appDialogActions').children[0].click();
    assert.equal(await opening, false);
    assert.equal(element('editEndTime').value, '11:45');
    assert.equal(controller.hasPendingChanges(), true);
    assert.deepEqual(state, before);
  }
  const opening = controller.openForShift('2026-12-02', 'other-day');
  await waitForDialogTitle('Scartare la modifica del turno?');
  await element('appDialogActions').children[0].click();
  assert.equal(await opening, false);
  assert.equal(element('editEndTime').value, '11:45');
  const stale = controller.openForShift('2026-12-02', 'other-day');
  await waitForDialogTitle('Scartare la modifica del turno?');
  controller.resetTransientState();
  await element('appDialogActions').children[1].click();
  assert.equal(await stale, false);
  assert.equal(element('editEntry').style.display, 'none');
  assert.equal(coordinator.busy, false);
  assert.deepEqual(state, before);
});

test('Indietro e Continua riprendono tipologia e orari del turno notturno con ID esatto', async () => {
  const writes = [];
  const { controller, state, date } = setupEdit({
    persistCalendar: async (id, snapshot, revision) => {
      writes.push({ id, snapshot: structuredClone(snapshot), revision });
      return { ok: true, revision: revision + 1 };
    }
  });
  const night = { id: 'shift-edit-night', kind: 'timed', typeId: 'M2', startTime: '22:00', endTime: '06:00', endDate: '2026-12-02' };
  state.shifts[date].push(night);
  const before = structuredClone(state);
  controller.open();
  await element('loadEdit').click();
  await element('editTimedEntries').children[1].click();
  assert.equal(element('appDialog').open, false);
  await element('editChoices').children[1].click();
  element('editStartTime').value = '21:00';
  element('editEndTime').value = '05:30';

  await element('backEdit').click();
  assert.equal(controller.hasPendingChanges(), true);
  assert.equal(element('editDate').value, date);
  await element('loadEdit').click();
  await element('editTimedEntries').children[1].click();
  assert.equal(element('appDialog').open, false);
  assert.equal(selectedEditRow(), 1);
  assert.match(selectedEditType(), /M3/);
  assert.equal(element('editStartTime').value, '21:00');
  assert.equal(element('editEndTime').value, '05:30');
  assert.equal(writes.length, 0);
  assert.deepEqual(state, before);
  await element('saveEdit').click();
  assert.equal(controller.hasPendingChanges(), false);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, before.activeCalendarId);
  assert.equal(writes[0].revision, before.calendarRevision);
  assert.deepEqual(writes[0].snapshot.shifts[date], [
    before.shifts[date][0],
    { ...night, typeId: 'M3', startTime: '21:00', endTime: '05:30' }
  ]);
});

test('un turno intera giornata riprende la tipologia e chiede conferma prima di passare a un’altra voce', async () => {
  const { controller, coordinator, date, state } = setupEdit({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  state.shifts[date].unshift({ id: 'shift-edit-all-day', kind: 'all-day', typeId: 'M2' });
  const before = structuredClone(state);
  controller.open();
  await element('loadEdit').click();
  await element('backEdit').click();
  await element('loadEdit').click();
  assert.equal(element('appDialog').open, false);
  assert.equal(controller.hasPendingChanges(), false);
  await element('editChoices').children[1].click();
  await element('backEdit').click();
  await element('loadEdit').click();
  assert.equal(element('editTimedFields').hidden, true);
  assert.match(selectedEditType(), /M3/);

  for (const escape of [false, true]) {
    const switching = element('editTimedEntries').children[1].click();
    await waitForDialogTitle(discardEditTitle);
    assert.equal(coordinator.busy, true);
    await element('editTimedEntries').children[1].click();
    await element('backEdit').click();
    assert.equal(element('editEntry').style.display, 'block');
    if (escape) await element('appDialog').listeners.get('cancel')[0]({ preventDefault() {} });
    else await element('appDialogActions').children[0].click();
    await switching;
    assert.equal(coordinator.busy, false);
    assert.equal(selectedEditRow(), 0);
    assert.equal(element('editTimedFields').hidden, true);
    assert.match(selectedEditType(), /M3/);
  }
  const switching = element('editTimedEntries').children[1].click();
  await confirmPrimaryDialog(discardEditTitle);
  await switching;
  assert.equal(selectedEditRow(), 1);
  assert.equal(element('editTimedFields').hidden, false);
  assert.equal(element('editStartTime').value, '08:00');
  assert.equal(controller.hasPendingChanges(), false);
  assert.deepEqual(state, before);
});

test('cambiare data conserva o scarta la proposta soltanto dopo la scelta esplicita', async () => {
  const { controller, date, state } = await prepareEditConflict({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  const nextDate = '2026-12-02';
  state.shifts[nextDate] = [{ id: 'shift-edit-next-day', kind: 'all-day', typeId: 'M2' }];
  const before = structuredClone(state);
  await element('backEdit').click();
  for (const escape of [false, true]) {
    element('editDate').value = nextDate;
    const switching = element('loadEdit').click();
    await waitForDialogTitle(discardEditTitle);
    if (escape) await element('appDialog').listeners.get('cancel')[0]({ preventDefault() {} });
    else await element('appDialogActions').children[0].click();
    await switching;
    assert.equal(element('editSetup').style.display, 'block');
    assert.equal(element('editDate').value, date);
    assert.equal(element('editStartTime').value, '10:00');
    assert.equal(element('editEndTime').value, '14:00');
    assert.match(selectedEditType(), /M3/);
  }
  await element('loadEdit').click();
  assert.equal(element('appDialog').open, false);
  assert.match(selectedEditType(), /M3/);
  await element('backEdit').click();
  element('editDate').value = nextDate;
  const switching = element('loadEdit').click();
  await confirmPrimaryDialog(discardEditTitle);
  await switching;
  assert.equal(element('editEntry').style.display, 'block');
  assert.equal(element('editTimedFields').hidden, true);
  assert.equal(element('editStartTime').value, '');
  assert.match(selectedEditType(), /M2/);
  assert.equal(controller.hasPendingChanges(), false);
  await element('backEdit').click();
  element('editDate').value = date;
  await element('loadEdit').click();
  assert.equal(element('appDialog').open, false, 'Il cambio pulito non richiede conferma');
  assert.equal(element('editStartTime').value, '08:00');
  assert.deepEqual(state, before);
});

test('un turno scomparso o ambiguo non riassegna la proposta a un altro turno', async () => {
  const { controller, date, state } = await prepareEditConflict({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  const original = state.shifts[date][0];
  await element('backEdit').click();
  state.shifts[date] = [{ ...original, id: 'shift-edit-next' }];
  for (const ambiguity of [false, true]) {
    if (ambiguity) state.shifts[date].push(original, { ...original });
    const loading = element('loadEdit').click();
    await waitForDialogTitle(ambiguity ? 'Identificativo non univoco' : 'Turno non disponibile');
    await element('appDialogActions').children[0].click();
    await loading;
    assert.equal(element('editSetup').style.display, 'block');
    assert.equal(element('editStartTime').value, '10:00');
    assert.match(selectedEditType(), /M3/);
    assert.equal(controller.hasPendingChanges(), true);
  }
});

test('il turno richiesto viene ricontrollato dopo la conferma senza perdere la proposta', async () => {
  const { controller, date, state } = await prepareEditConflict({
    persistCalendar: () => assert.fail('Scrittura durante la navigazione')
  });
  const nextDate = '2026-12-02';
  state.shifts[nextDate] = [{ id: 'shift-to-reload', kind: 'all-day', typeId: 'M2' }];
  await element('backEdit').click();
  element('editDate').value = nextDate;
  const switching = element('loadEdit').click();
  await waitForDialogTitle(discardEditTitle);
  state.shifts[nextDate] = [{ id: 'shift-new', kind: 'all-day', typeId: 'M2' }];
  await confirmPrimaryDialog(discardEditTitle);
  await waitForDialogTitle('Turno non disponibile');
  await element('appDialogActions').children[0].click();
  await switching;
  assert.equal(element('editSetup').style.display, 'block');
  element('editDate').value = date;
  await element('loadEdit').click();
  assert.equal(element('editEntry').style.display, 'block');
  assert.equal(element('editStartTime').value, '10:00');
  assert.match(selectedEditType(), /M3/);
  assert.equal(controller.hasPendingChanges(), true);
});

test('dopo una variazione incompatibile del turno il salvataggio è bloccato e il caricamento richiede scarto', async () => {
  const { controller, date, state } = await prepareEditConflict({
    persistCalendar: () => assert.fail('La vecchia proposta non può essere salvata')
  });
  state.calendarRevision = 5;
  state.shifts[date] = [{ id: 'shift-edit', kind: 'all-day', typeId: 'M2' }];
  const saving = element('saveEdit').click();
  await waitForDialogTitle('Modalità del turno cambiata');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(element('editStartTime').value, '10:00');
  assert.equal(controller.hasPendingChanges(), true);
  await element('backEdit').click();
  const loading = element('loadEdit').click();
  await confirmPrimaryDialog(discardEditTitle);
  await loading;
  assert.equal(element('editTimedFields').hidden, true);
  assert.equal(element('editStartTime').value, '');
  assert.equal(controller.hasPendingChanges(), false);
  assert.equal(state.calendarRevision, 5);
});

test('il reset e il cambio A → B → A invalidano una conferma di scarto già aperta', async () => {
  for (const roundTrip of [false, true]) {
    const { controller, coordinator, state, date } = await prepareEditConflict({
      persistCalendar: () => assert.fail('Una conferma obsoleta non deve scrivere')
    });
    const nextDate = '2026-12-02';
    state.shifts[nextDate] = [{ id: 'shift-next', kind: 'all-day', typeId: 'M2' }];
    await element('backEdit').click();
    element('editDate').value = nextDate;
    const stale = element('loadEdit').click();
    await waitForDialogTitle(discardEditTitle);
    if (roundTrip) {
      state.activeCalendarId = 'calendar-b';
      controller.resetTransientState();
      state.activeCalendarId = 'calendar-active';
    }
    controller.resetTransientState();
    controller.open();
    // The setup can still show the same requested date in a new controller activation.
    element('editDate').value = nextDate;
    await element('appDialogActions').children[1].click();
    await stale;
    assert.equal(coordinator.busy, false);
    assert.equal(element('editSetup').style.display, 'block');
    assert.equal(element('editEntry').style.display, 'none');
    assert.equal(element('editTimedEntries').children.length, 0);
    element('editDate').value = date;
    await element('loadEdit').click();
    assert.equal(element('editStartTime').value, '08:00');
    assert.equal(controller.hasPendingChanges(), false);
  }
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

  await element('backEdit').click();
  await element('loadEdit').click();
  assert.equal(element('appDialog').open, false);
  assert.equal(element('editStartTime').value, '10:00');
  assert.match(selectedEditType(), /M3/);
  assert.equal(persistCalls, 1);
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
  const context = setupEdit({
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
  context.controller.open();
  await element('loadEdit').click();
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

  controller.open();
  element('typeCode').value = 'X';
  element('typeDescription').value = 'Nuova';
  assert.equal(controller.hasPendingChanges(), true);
  controller.open();
  element('typeCode').value = 'X';
  element('typeDescription').value = 'Nuova';
  const saving = element('saveType').click();
  await waitForDialogTitle('Tipologia salvata');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(controller.hasPendingChanges(), false);
  assert.ok(state.shiftTypes.some(type => type.code === 'X'));
});

function typeRow(code) {
  return element('configList').children.find(row => row.children[1]?.children[0]?.textContent === code);
}

function typeFormValues() {
  return ['typeCode', 'typeDescription', 'typeColor'].map(id => element(id).value);
}

test('9.8.2a: selezionare una tipologia in modifica conserva focus e sincronizza gli stati', async () => {
  const { controller, date } = setupEdit({ persistCalendar: () => assert.fail('Salvataggio durante la selezione') });
  await controller.openForShift(date, 'shift-edit');
  const choices = element('editChoices');
  assert.deepEqual(choices.children.map(button => button.getAttribute('aria-pressed')), ['true', 'false']);
  const oldChoice = choices.children[1];
  oldChoice.focus();
  await oldChoice.click();
  assert.notEqual(choices.children[1], oldChoice);
  assert.equal(document.activeElement, choices.children[1]);
  assert.deepEqual(choices.children.map(button => button.getAttribute('aria-pressed')), ['false', 'true']);
  assert.deepEqual(choices.children.map(button => button.classList.contains('selected')), [false, true]);
  await choices.children[1].click();
  assert.equal(document.activeElement, choices.children[1]);
  assert.equal(choices.children[1].getAttribute('aria-pressed'), 'true');
});

test('9.8.2a: cambiare turno conserva il focus sul nuovo pulsante e aggiorna aria-pressed', async () => {
  const { controller, state, date } = setupEdit();
  state.shifts[date].push({ id: 'second', kind: 'all-day', typeId: 'M3' });
  await controller.openForShift(date, 'shift-edit');
  const entries = element('editTimedEntries');
  assert.deepEqual(entries.children.map(button => button.getAttribute('aria-pressed')), ['true', 'false']);
  const oldButton = entries.children[1];
  oldButton.focus();
  await oldButton.click();
  assert.notEqual(entries.children[1], oldButton);
  assert.equal(document.activeElement, entries.children[1]);
  assert.deepEqual(entries.children.map(button => button.getAttribute('aria-pressed')), ['false', 'true']);
  assert.deepEqual(entries.children.map(button => button.className), ['outline-btn', 'primary-btn']);
  assert.deepEqual(element('editChoices').children.map(button => button.getAttribute('aria-pressed')), ['false', 'true']);
});

test('9.8.2a: un rendering o una selezione asincrona rispettano il focus su un altro campo', async () => {
  const { controller, state, date } = setupEdit();
  state.shifts[date].push({ id: 'second', kind: 'timed', typeId: 'M3', startTime: '15:00', endTime: '19:00' });
  await controller.openForShift(date, 'shift-edit');
  const field = element('editEndTime');
  field.focus();
  await element('editChoices').children[0].click();
  assert.equal(document.activeElement, field);
  const next = element('editTimedEntries').children[1];
  next.focus();
  const selecting = next.click();
  field.focus();
  await selecting;
  assert.equal(document.activeElement, field);
  assert.equal(element('editTimedEntries').children[1].getAttribute('aria-pressed'), 'true');
});

test('9.8.2a: annullare il cambio turno conserva dialogo, focus e selezione precedenti', async () => {
  const { controller, state, date } = setupEdit();
  state.shifts[date].push({ id: 'second', kind: 'all-day', typeId: 'M3' });
  await controller.openForShift(date, 'shift-edit');
  element('editEndTime').value = '13:00';
  const next = element('editTimedEntries').children[1];
  next.focus();
  const selecting = next.click();
  await waitForDialogTitle('Scartare la modifica del turno?');
  const cancel = element('appDialogActions').children[0];
  assert.equal(document.activeElement, cancel);
  await cancel.click();
  await selecting;
  assert.equal(document.activeElement, next);
  assert.deepEqual(element('editTimedEntries').children.map(button => button.getAttribute('aria-pressed')), ['true', 'false']);
  assert.equal(element('editEndTime').value, '13:00');
});

test('9.8.2a: il riallineamento ripristina il focus per identità anche con turni riordinati', async () => {
  let state;
  let date;
  const context = setupEdit({
    persistCalendar: async () => ({ ok: false, conflict: true }),
    recoverConflict: async () => {
      state.shifts[date].reverse();
      return true;
    }
  });
  ({ state, date } = context);
  state.shifts[date].push({ id: 'second', kind: 'timed', typeId: 'M3', startTime: '15:00', endTime: '19:00' });
  await context.controller.openForShift(date, 'shift-edit');
  element('editStartTime').value = '09:00';
  element('editTimedEntries').children[1].focus();
  await element('saveEdit').click();
  assert.equal(document.activeElement, element('editTimedEntries').children[0]);
  assert.equal(document.activeElement.getAttribute('data-focus-id'), 'second');
  assert.deepEqual(element('editTimedEntries').children.map(button => button.getAttribute('aria-pressed')), ['false', 'true']);
});

test('9.8.2a: un turno rimosso durante il riallineamento lascia il focus al successivo', async () => {
  let state;
  let date;
  const context = setupEdit({
    persistCalendar: async () => ({ ok: false, conflict: true }),
    recoverConflict: async () => {
      state.shifts[date] = state.shifts[date].filter(entry => entry.id !== 'removed');
      return true;
    }
  });
  ({ state, date } = context);
  state.shifts[date].push(
    { id: 'removed', kind: 'timed', typeId: 'M3', startTime: '15:00', endTime: '16:00' },
    { id: 'next', kind: 'timed', typeId: 'M3', startTime: '17:00', endTime: '18:00' }
  );
  await context.controller.openForShift(date, 'shift-edit');
  element('editStartTime').value = '09:00';
  element('editTimedEntries').children[1].focus();
  await element('saveEdit').click();
  assert.equal(document.activeElement.getAttribute('data-focus-id'), 'next');
  assert.equal(document.activeElement, element('editTimedEntries').children[1]);
});

test('9.8.2a: una tipologia archiviata selezionata espone lo stato senza ricevere il focus', async () => {
  let state;
  const context = setupEdit({
    persistCalendar: async () => ({ ok: false, conflict: true }),
    recoverConflict: async () => {
      state.shiftTypes[0].archived = true;
      return true;
    }
  });
  state = context.state;
  await context.controller.openForShift(context.date, 'shift-edit');
  element('editStartTime').value = '09:00';
  element('editChoices').children[0].focus();
  await element('saveEdit').click();
  const choices = element('editChoices');
  assert.equal(choices.children[0].disabled, true);
  assert.equal(choices.children[0].getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, choices.children[1]);
});

test('9.8.2a: ricostruire una sezione nascosta o con dialogo aperto non sposta il focus', async () => {
  const { controller } = await prepareTypeConflict({});
  const panel = element('configPanel');
  panel.append(element('configList'), element('configTitle'));
  const button = findButton(typeRow('M3'), 'Modifica');
  button.focus();
  panel.hidden = true;
  controller.open();
  assert.equal(document.activeElement, document.body);
  panel.hidden = false;
  findButton(typeRow('M3'), 'Modifica').focus();
  element('appDialog').showModal();
  controller.open();
  assert.equal(document.activeElement, document.body);
  element('appDialog').close();
});

for (const operation of ['create', 'edit', 'version', 'archive', 'reactivate', 'delete']) {
  test(`9.8.2a: focus coerente dopo ${operation} di una tipologia e chiusura del dialogo`, async () => {
    await prepareTypeConflict({ persistCalendar: async (_id, _snapshot, revision) => ({ ok: true, revision: revision + 1 }) });
    let saving;
    let expected;
    if (['create', 'edit', 'version'].includes(operation)) {
      if (operation !== 'create') await findButton(typeRow(operation === 'version' ? 'M2' : 'M3'), 'Modifica').click();
      element('typeCode').value = operation === 'create' ? 'NEW' : element('typeCode').value;
      element('typeDescription').value = 'Descrizione aggiornata';
      expected = element('saveType');
      expected.focus();
      saving = expected.click();
      if (operation === 'version') await confirmPrimaryDialog('Crea una nuova versione');
    } else {
      const code = operation === 'archive' ? 'M2' : operation === 'reactivate' ? 'N' : 'M3';
      const action = operation === 'archive' ? 'Archivia' : operation === 'reactivate' ? 'Riattiva' : 'Elimina';
      const button = findButton(typeRow(code), action);
      button.focus();
      saving = button.click();
      if (operation === 'archive') await confirmPrimaryDialog('Archivia tipologia');
      if (operation === 'delete') await confirmPrimaryDialog('Elimina tipologia');
    }
    const title = ({ create: 'Tipologia salvata', edit: 'Tipologia salvata', version: 'Nuova versione creata', archive: 'Tipologia archiviata', reactivate: 'Tipologia riattivata', delete: 'Tipologia eliminata' })[operation];
    await waitForDialogTitle(title);
    const close = element('appDialogActions').children[0];
    assert.equal(document.activeElement, close, 'Il dialogo conserva il focus fino alla chiusura');
    await close.click();
    await saving;
    if (operation === 'archive') expected = findButton(typeRow('M2'), 'Riattiva');
    if (operation === 'reactivate') expected = findButton(typeRow('N'), 'Modifica');
    if (operation === 'delete') expected = findButton(typeRow('N'), 'Riattiva');
    assert.equal(document.activeElement, expected);
    assert.notEqual(expected.disabled, true);
  });
}

test('9.8.2a: eliminare l’ultima tipologia porta il focus al titolo stabile', async () => {
  const { controller, state } = await prepareTypeConflict({ persistCalendar: async (_id, _snapshot, revision) => ({ ok: true, revision: revision + 1 }) });
  state.shiftTypes = state.shiftTypes.filter(type => type.id === 'M3');
  controller.open();
  const button = findButton(typeRow('M3'), 'Elimina');
  button.focus();
  const deleting = button.click();
  await confirmPrimaryDialog('Elimina tipologia');
  await waitForDialogTitle('Tipologia eliminata');
  await element('appDialogActions').children[0].click();
  await deleting;
  assert.equal(document.activeElement, element('configTitle'));
});

test('9.8.2a: il salvataggio delle tipologie non sottrae il focus spostato durante l’attesa', async () => {
  let resolveSave;
  await prepareTypeConflict({ persistCalendar: () => new Promise(resolve => { resolveSave = resolve; }) });
  const button = findButton(typeRow('N'), 'Riattiva');
  button.focus();
  const saving = button.click();
  const field = element('typeCode');
  field.focus();
  resolveSave({ ok: true, revision: 5 });
  await waitForDialogTitle('Tipologia riattivata');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(document.activeElement, field);
});

const switchTypeTitle = 'Cambiare tipologia?';

test('selezionare di nuovo la stessa tipologia conserva il modulo pulito o modificato', async () => {
  const { controller, state } = await prepareTypeConflict({
    persistCalendar: () => assert.fail('Scrittura durante la selezione')
  });
  const before = structuredClone(state);
  const edit = findButton(typeRow('M2'), 'Modifica');
  await edit.click();
  await edit.click();
  assert.deepEqual(typeFormValues(), ['M2', 'Mattina', '#f5d76e']);
  assert.equal(controller.hasPendingChanges(), false);
  assert.equal(element('appDialog').open, false);

  element('typeCode').value = 'M2X';
  element('typeDescription').value = 'Mattina lunga';
  element('typeColor').value = '#123456';
  await edit.click();
  assert.deepEqual(typeFormValues(), ['M2X', 'Mattina lunga', '#123456']);
  assert.equal(controller.hasPendingChanges(), true);
  assert.equal(element('appDialog').open, false);
  assert.deepEqual(state, before);
});

test('il cambio tipologia protegge ogni campo e richiede lo scarto solo a modulo modificato', async () => {
  const { controller, coordinator, state } = await prepareTypeConflict({
    persistCalendar: () => assert.fail('Scrittura durante la selezione')
  });
  const before = structuredClone(state);
  const editM2 = findButton(typeRow('M2'), 'Modifica');
  const editM3 = findButton(typeRow('M3'), 'Modifica');
  await editM2.click();
  await editM3.click();
  assert.deepEqual(typeFormValues(), ['M3', 'Pomeriggio', '#8fc7f5']);
  assert.equal(element('appDialog').open, false);
  await editM2.click();

  for (const [fieldId, changed, escape] of [
    ['typeDescription', 'Mattina lunga', false],
    ['typeCode', 'M2X', true],
    ['typeColor', '#123456', false]
  ]) {
    const field = element(fieldId);
    const initial = field.value;
    field.value = changed;
    const proposal = typeFormValues();
    const switching = editM3.click();
    await waitForDialogTitle(switchTypeTitle);
    assert.equal(coordinator.busy, true);
    assert.deepEqual(element('appDialogActions').children.map(button => button.textContent), ['Resta qui', 'Scarta e continua']);
    await editM3.click();
    if (escape) await element('appDialog').listeners.get('cancel')[0]({ preventDefault() {} });
    else await element('appDialogActions').children[0].click();
    await switching;
    assert.deepEqual(typeFormValues(), proposal);
    assert.equal(controller.hasPendingChanges(), true);
    assert.equal(coordinator.busy, false);
    field.value = initial;
  }
  element('typeColor').value = '#123456';
  const switching = editM3.click();
  await confirmPrimaryDialog(switchTypeTitle);
  await switching;
  assert.deepEqual(typeFormValues(), ['M3', 'Pomeriggio', '#8fc7f5']);
  assert.equal(controller.hasPendingChanges(), false);
  assert.deepEqual(state, before);
});

test('la creazione non salvata resta disponibile fino allo scarto e il successivo salvataggio usa l’ID selezionato', async () => {
  const writes = [];
  const { state, controller } = await prepareTypeConflict({
    persistCalendar: async (id, snapshot, revision) => {
      writes.push({ id, snapshot: structuredClone(snapshot), revision });
      return { ok: true, revision: revision + 1 };
    }
  });
  element('typeCode').value = 'NEW';
  element('typeDescription').value = 'Bozza nuova';
  element('typeColor').value = '#123456';
  const edit = findButton(typeRow('M3'), 'Modifica');
  const cancelled = edit.click();
  await waitForDialogTitle(switchTypeTitle);
  await element('appDialogActions').children[0].click();
  await cancelled;
  assert.deepEqual(typeFormValues(), ['NEW', 'Bozza nuova', '#123456']);
  assert.equal(element('saveType').textContent, 'Aggiungi turno');
  const confirmed = edit.click();
  await confirmPrimaryDialog(switchTypeTitle);
  await confirmed;
  assert.deepEqual(typeFormValues(), ['M3', 'Pomeriggio', '#8fc7f5']);
  assert.equal(writes.length, 0);
  assert.equal(state.calendarRevision, 4);

  element('typeDescription').value = 'Pomeriggio esteso';
  const saving = element('saveType').click();
  await waitForDialogTitle('Tipologia salvata');
  await element('appDialogActions').children[0].click();
  await saving;
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, 'calendar-active');
  assert.equal(writes[0].revision, 4);
  assert.deepEqual(state.shiftTypes.map(({ id, description }) => [id, description]), [
    ['M2', 'Mattina'], ['M3', 'Pomeriggio esteso'], ['N', 'Notte']
  ]);
  assert.equal(controller.hasPendingChanges(), false);
});

test('una tipologia scomparsa, ambigua o archiviata durante la conferma non sostituisce la proposta', async () => {
  for (const [change, title] of [
    [types => types.splice(1, 1), 'Tipologia non disponibile'],
    [types => types.push({ ...types[1] }), 'Identificativo non univoco'],
    [types => { types[1].archived = true; }, 'Tipologia non disponibile']
  ]) {
    const { state, controller } = await prepareTypeConflict({
      persistCalendar: () => assert.fail('Scrittura durante la selezione')
    });
    await findButton(typeRow('M2'), 'Modifica').click();
    element('typeDescription').value = 'Proposta ancora valida';
    const switching = findButton(typeRow('M3'), 'Modifica').click();
    await waitForDialogTitle(switchTypeTitle);
    change(state.shiftTypes);
    const expected = structuredClone(state);
    await confirmPrimaryDialog(switchTypeTitle);
    await waitForDialogTitle(title);
    await element('appDialogActions').children[0].click();
    await switching;
    assert.deepEqual(typeFormValues(), ['M2', 'Proposta ancora valida', '#f5d76e']);
    assert.equal(controller.hasPendingChanges(), true);
    assert.deepEqual(state, expected);
  }
});

test('una conferma obsoleta non sovrascrive una nuova modifica o il modulo dopo A → B → A', async () => {
  for (const roundTrip of [false, true]) {
    const { state, controller, coordinator } = await prepareTypeConflict({
      persistCalendar: () => assert.fail('Scrittura durante la selezione')
    });
    await findButton(typeRow('M2'), 'Modifica').click();
    element('typeDescription').value = 'Prima proposta';
    const oldButton = findButton(typeRow('M3'), 'Modifica');
    const stale = oldButton.click();
    await waitForDialogTitle(switchTypeTitle);
    if (roundTrip) {
      state.activeCalendarId = 'calendar-b';
      controller.resetTransientState();
      state.activeCalendarId = 'calendar-active';
      controller.resetTransientState();
      controller.open();
    }
    element('typeDescription').value = 'Nuova proposta';
    const draft = typeFormValues();
    await confirmPrimaryDialog(switchTypeTitle);
    await stale;
    assert.deepEqual(typeFormValues(), draft);
    assert.equal(controller.hasPendingChanges(), true);
    assert.equal(coordinator.busy, false);
    if (roundTrip) {
      await oldButton.click();
      assert.equal(element('appDialog').open, false);
      assert.deepEqual(typeFormValues(), draft);
    }
  }
});

test('un conflitto conserva sia l’intenzione di archiviazione sia il modulo di creazione', async () => {
  let persistCalls = 0;
  const { state, controller } = await prepareTypeConflict({
    persistCalendar: async (_id, _snapshot, revision) => {
      persistCalls++;
      return persistCalls === 1 ? { ok: false, conflict: true } : { ok: true, revision: revision + 1 };
    },
    recoverConflict: async () => {
      state.calendarConflict = null;
      state.calendarRevision = 5;
      return true;
    }
  });
  element('typeCode').value = 'NEW';
  element('typeDescription').value = 'Bozza da conservare';
  const proposal = typeFormValues();
  const archiving = findButton(typeRow('M2'), 'Archivia').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await archiving;
  const notice = pendingTypeNotice();
  assert.ok(notice);
  const editing = findButton(typeRow('M3'), 'Modifica').click();
  await waitForDialogTitle('Operazione sulle tipologie in sospeso');
  await element('appDialogActions').children[0].click();
  await editing;
  assert.strictEqual(pendingTypeNotice(), notice);
  assert.deepEqual(typeFormValues(), proposal);
  assert.equal(persistCalls, 1);

  const retry = findButton(notice, 'Riprova operazione').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await waitForDialogTitle('Tipologia archiviata');
  await element('appDialogActions').children[0].click();
  await retry;
  assert.equal(state.shiftTypes.find(type => type.id === 'M2').archived, true);
  assert.equal(state.shifts['2026-12-01'][0].typeId, 'M2');
  assert.equal(pendingTypeNotice(), null);
  assert.deepEqual(typeFormValues(), proposal);
  assert.equal(controller.hasPendingChanges(), true);
  assert.equal(persistCalls, 2);
});

test('una tipologia utilizzata genera una nuova versione, mentre solo la tipologia inutilizzata è eliminabile', async () => {
  const writes = [];
  const { state } = await prepareTypeConflict({
    persistCalendar: async (_id, snapshot, revision) => {
      writes.push(structuredClone(snapshot));
      return { ok: true, revision: revision + 1 };
    }
  });
  assert.equal(findButton(typeRow('N'), 'Modifica'), null);
  assert.equal(findButton(typeRow('M2'), 'Elimina'), null);
  await findButton(typeRow('M2'), 'Modifica').click();
  element('typeDescription').value = 'Mattina rinnovata';
  assert.equal(writes.length, 0);
  const versioning = element('saveType').click();
  await confirmPrimaryDialog('Crea una nuova versione');
  await waitForDialogTitle('Nuova versione creata');
  await element('appDialogActions').children[0].click();
  await versioning;
  const versions = state.shiftTypes.filter(type => type.code === 'M2');
  assert.equal(versions.length, 2);
  assert.deepEqual(versions[0], { id: 'M2', code: 'M2', description: 'Mattina', color: '#f5d76e', archived: true });
  assert.notEqual(versions[1].id, 'M2');
  assert.equal(versions[1].description, 'Mattina rinnovata');
  assert.equal(state.shifts['2026-12-01'][0].typeId, 'M2');

  const deleting = findButton(typeRow('M3'), 'Elimina').click();
  await confirmPrimaryDialog('Elimina tipologia');
  await waitForDialogTitle('Tipologia eliminata');
  await element('appDialogActions').children[0].click();
  await deleting;
  assert.equal(writes.length, 2);
  assert.equal(state.shiftTypes.some(type => type.id === 'M3'), false);
  assert.equal(state.shiftTypes.some(type => type.id === 'M2' && type.archived), true);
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
  const config = createConfigController(state, saveActiveCalendar, coordinator, recover);
  edit.open();
  await element('loadEdit').click();
  assert.equal(edit.hasPendingChanges(), false);
  const deletion = element('deleteSelectedShift').click();
  await confirmDangerDialog();
  await deletion;
  assert.equal(edit.hasPendingChanges(), true);
  await element('backEdit').click();
  assert.equal(edit.hasPendingChanges(), true);
  element('editStartTime').value = '09:00';

  config.open();
  const archive = findButton(element('configList'), 'Archivia').click();
  await confirmPrimaryDialog('Archivia tipologia');
  await archive;
  assert.ok(pendingTypeNotice());
  element('typeCode').value = 'X';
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
  edit.open();
  await element('loadEdit').click();
  assert.equal(element('editStartTime').value, '15:00');
  assert.equal(edit.hasPendingChanges(), false);
  element('editStartTime').value = '16:00';
  await element('saveEdit').click();
  assert.equal(edit.hasPendingChanges(), false);
  assert.equal(writes[1].id, 'calendar-b');
  assert.equal(writes[1].revision, 0);
  assert.equal(writes[1].snapshot.shifts[date][0].typeId, 'B');

  config.open();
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

test('le azioni delle tipologie espongono soggetto e descrizione senza cambiare il testo visibile', async () => {
  const { state, controller } = await prepareTypeConflict({});
  const before = structuredClone(state);
  for (const [action, code, description] of [
    ['Modifica', 'M2', 'Mattina'], ['Archivia', 'M2', 'Mattina'],
    ['Elimina', 'M3', 'Pomeriggio'], ['Riattiva', 'N', 'Notte']
  ]) {
    const button = findButton(element('configList'), action);
    assert.equal(button.textContent, action);
    assert.equal(button.getAttribute('aria-label'), `${action} ${code}, ${description}`);
  }
  state.shiftTypes[0].description = 'Mattina aggiornata';
  controller.open();
  assert.match(findButton(element('configList'), 'Archivia').getAttribute('aria-label'), /Mattina aggiornata/);
  state.shiftTypes[0].description = before.shiftTypes[0].description;
  assert.deepEqual(state, before);
});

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
  await addCurrentManualEntry();
  const stale = element('finishManual').click();
  await waitForDialogTitle('Salvare i turni?');

  Object.assign(state, { activeCalendarId: 'calendar-b', calendarRevision: 0, shifts: {} });
  controller.resetTransientState();
  controller.open();
  const before = structuredClone(state);
  await element('appDialogActions').children[1].click();
  await stale;
  assert.deepEqual(writes, []);
  assert.deepEqual(state, before);
  assert.equal(element('manualSetup').style.display, 'block');
  assert.equal(controller.hasPendingChanges(), false);
  assert.equal(coordinator.busy, false);

  await element('startManual').click();
  await element('manualChoices').children[0].click();
  await addCurrentManualEntry();
  const { finishing } = await beginConfirmedManualFinish();
  await finishing;
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0], 'calendar-b');
  assert.equal(state.calendarRevision, 1);
});

// v71: controller integration only; no cloud command is bound to the UI.
async function setupCloudEditController({ rpc, role = 'owner', pageTarget, reloadPage, readSnapshot, enableCloudEdit = false, enableCloudChanges=false, showCalendar } = {}) {
  const user = '11111111-1111-4111-8111-111111111111';
  const otherUser = '22222222-2222-4222-8222-222222222222';
  const calendar = '33333333-3333-4333-8333-333333333333';
  const bodies = []; let issued = 0;
  const reply = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
  const adapter = createCloudSaveAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '50000000-0000-4000-8000-' + String(++issued).padStart(12, '0'),
    fetch: async (url, init) => {
      if (url.endsWith('/user')) return reply({ id: init.headers.Authorization === 'Bearer b' ? otherUser : user, role: 'authenticated' });
      bodies.push(init.body);
      return rpc ? rpc(reply) : reply({ ok: true, revision: 1 });
    } });
  await adapter.setSession({ accessToken: 'a', userId: user });
  const context = setupEdit({ persistCalendar: () => assert.fail('Legacy/local save must not receive cloud draft'), pageTarget, reloadPage, enableCloudEdit, enableCloudChanges, showCalendar,
    cloudBoundaryFactory(state) {
      state.activeCalendarId = calendar; state.calendarRevision = 0;
      const applicationContext = createApplicationContext({ cloudProvider: adapter });
      const router = createPersistenceRouter({ applicationContext, local: {}, cloud: {}, cloudSaveAdapter: adapter });
      router.transition('supabase'); applicationContext.selectCalendar(applicationContext.getContext(), calendar, role);
      return { applicationContext, cloudSave: router.cloudSave,
        persistence: { listCalendars:async()=>[{id:calendar,role}], loadCalendarState: id => readSnapshot ? readSnapshot({ state, id }) : Promise.resolve(null) } };
    } });
  context.controller.open(); await element('loadEdit').click();
  element('editStartTime').value = '09:00';
  return { ...context, adapter, bodies, reply, otherUser, issued: () => issued };
}

test('v71: controller owns prepared cloud proposal; disabled button cannot send and technical confirmation publishes once', async () => {
  const f = await setupCloudEditController();
  const input = element('editStartTime'); input.focus(); const before = structuredClone(f.state);
  assert.equal(element('saveEdit').disabled, true);
  await element('saveEdit').click(); assert.equal(f.bodies.length, 0); assert.deepEqual(f.state, before);
  assert.equal(f.controller.cloudEdit.prepare().outcome, 'prepared');
  const result = await f.controller.cloudEdit.save();
  assert.equal(result.outcome, 'confirmed'); assert.equal(f.state.calendarRevision, 1);
  assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
  assert.equal(document.activeElement, input); assert.equal(f.controller.hasPendingChanges(), false);
  const installed = f.state.shifts; await f.controller.cloudEdit.save();
  assert.equal(f.state.shifts, installed); assert.equal(f.bodies.length, 1);
  assert.notEqual(element('editDone').style.display, 'block', 'technical result does not activate cloud completion UI');
});

test('v71: uncertain attempt survives back and generic reset; explicit replay keeps original body and focus', async () => {
  let calls = 0;
  const f = await setupCloudEditController({ rpc: reply => { if (++calls === 1) throw new Error('lost'); return reply({ ok: true, revision: 1 }); } });
  f.controller.cloudEdit.prepare();
  assert.equal((await f.controller.cloudEdit.save()).outcome, 'uncertain');
  const proposal = f.controller.cloudEdit.getProposal();
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.equal(f.controller.resetTransientState(), false);
  assert.equal(element('editStartTime').value, '09:00');
  await element('backEdit').click(); await element('loadEdit').click();
  assert.equal(f.controller.cloudEdit.getProposal().operationId, proposal.operationId);
  assert.equal(element('editStartTime').value, '09:00');
  element('editEndTime').focus(); const focused = document.activeElement;
  assert.equal((await f.controller.cloudEdit.save()).code, 'edit-replay-required');
  assert.equal((await f.controller.cloudEdit.replay()).outcome, 'confirmed');
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.issued(), 1);
  assert.equal(document.activeElement, focused); assert.equal(f.controller.hasPendingChanges(), false);
});

test('v71: conflict proposal can be restored without writing or stealing field focus', async () => {
  const f = await setupCloudEditController({ rpc: reply => reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409) });
  f.controller.cloudEdit.prepare(); const result = await f.controller.cloudEdit.save();
  assert.equal(result.conflict, true); assert.equal(f.state.calendarRevision, 0);
  assert.equal(f.controller.cloudEdit.getProposal().status, 'conflict');
  element('editStartTime').value = '10:00'; element('editStartTime').focus();
  const focus = document.activeElement;
  assert.equal(f.controller.cloudEdit.restoreProposal(), true);
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(document.activeElement, focus);
  assert.equal((await f.controller.cloudEdit.replay()).code, 'edit-review-required');
  assert.equal(f.bodies.length, 1); assert.equal(f.controller.hasPendingChanges(), true);
});

test('v71: double technical invocation and concurrent replay share one request', async () => {
  let resolve;
  const f = await setupCloudEditController({ rpc: () => new Promise(done => { resolve = done; }) });
  f.controller.cloudEdit.prepare(); const task = f.controller.cloudEdit.save();
  assert.equal(f.controller.cloudEdit.save(), task); assert.equal(f.controller.cloudEdit.replay(), task);
  resolve(f.reply({ ok: true, revision: 1 })); await task;
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 1);
});

test('v71: unresolved proposal cannot migrate to another shift or be discarded by its selection dialog', async () => {
  const f = await setupCloudEditController({ rpc: () => { throw new Error('lost'); } });
  f.state.shifts['2026-12-02'] = [{ id: 'other', kind: 'all-day', typeId: 'M2' }];
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const switching = f.controller.openForShift('2026-12-02', 'other');
  await waitForDialogTitle('Esito non verificato');
  await element('appDialogActions').children[0].click();
  assert.equal(await switching, false);
  assert.equal(f.controller.cloudEdit.getProposal().shiftId, 'shift-edit');
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(element('appDialog').open, false);
  assert.equal(f.bodies.length, 1);
});

test('v71: calendar/account/logout invalidate pending controller results and suppress disclosure', async () => {
  for (const change of ['calendar', 'account', 'logout']) {
    let resolve;
    const f = await setupCloudEditController({ rpc: () => new Promise(done => { resolve = done; }) });
    f.controller.cloudEdit.prepare(); const task = f.controller.cloudEdit.save();
    if (change === 'calendar') {
      f.cloudBoundary.applicationContext.selectCalendar(f.cloudBoundary.applicationContext.getContext(), '44444444-4444-4444-8444-444444444444', 'owner');
      f.state.activeCalendarId = '44444444-4444-4444-8444-444444444444';
    } else await f.adapter.setSession(change === 'logout' ? null : { accessToken: 'b', userId: f.otherUser });
    resolve(f.reply({ ok: true, revision: 1 })); const result = await task;
    assert.equal(result.code, 'stale-request'); assert.equal(f.state.calendarRevision, 0);
    assert.equal(f.controller.cloudEdit.getProposal(), null); assert.equal(f.bodies.length, 1);
    assert.equal(f.controller.resetTransientState(), true); assert.equal(element('editStartTime').value, '');
  }
});

test('v71: viewer never prepares an edit, while owner/editor integration keeps UI save disabled', async () => {
  for (const role of ['owner', 'editor', 'viewer']) {
    const f = await setupCloudEditController({ role });
    assert.equal(element('saveEdit').disabled, true);
    const prepared = f.controller.cloudEdit.prepare();
    assert.equal(prepared.ok, role !== 'viewer');
    await element('saveEdit').click(); assert.equal(f.bodies.length, 0);
  }
});

test('v75: changed fields cannot silently send the prepared payload; explicit restoration keeps its ID', async () => {
  const f = await setupCloudEditController(); f.controller.cloudEdit.prepare();
  const operation = f.controller.cloudEdit.getProposal().operationId;
  element('editStartTime').value = '10:00';
  assert.equal((await f.controller.cloudEdit.save()).code, 'edit-proposal-changed');
  assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.equal(element('editStartTime').value, '10:00'); assert.equal(f.state.calendarRevision, 0);
  assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 1);
  assert.equal(f.controller.cloudEdit.restoreProposal(), true);
  assert.equal(f.controller.cloudEdit.getProposal().operationId, operation);
  await f.controller.cloudEdit.save();
  assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(f.controller.hasPendingChanges(), false);
  assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
});

test('v71: injected boundary preserves local edit save, revision and completion path', async () => {
  let writes = 0;
  const f = setupEdit({
    persistCalendar: async (_id, _snapshot, revision) => { writes++; return { ok: true, backend: 'indexedDB', revision: revision + 1 }; },
    cloudBoundaryFactory() {
      const applicationContext = createApplicationContext();
      const router = createPersistenceRouter({ applicationContext, local: {}, cloud: {} });
      return { applicationContext, cloudSave: router.cloudSave };
    }
  });
  f.controller.open(); await element('loadEdit').click(); element('editStartTime').value = '09:00';
  assert.equal(element('saveEdit').disabled, false);
  assert.equal(f.controller.cloudEdit.prepare().code, 'cloud-edit-not-allowed');
  await element('saveEdit').click();
  assert.equal(writes, 1); assert.equal(f.state.calendarRevision, 5);
  assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
  assert.equal(element('editDone').style.display, 'block');
});

test('v72: uncertain UI announces status; Verifica esito replays the original body and confirms once', async () => {
  let calls = 0;
  const f = await setupCloudEditController({ rpc: reply => { if (++calls === 1) throw new Error('lost'); return reply({ ok: true, revision: 1 }); } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  assert.equal(element('editCloudOutcome').hidden, false);
  assert.match(element('editCloudOutcomeStatus').textContent, /Esito non confermato/);
  assert.equal(element('verifyCloudEditOutcome').disabled, false); assert.equal(element('saveEdit').disabled, true);
  assert.equal(f.controller.cloudEdit.canUseRecoveryControl('editCloudOutcome'), true);
  assert.equal(f.controller.cloudEdit.canUseRecoveryControl('editStartTime'), true);
  assert.equal(f.controller.cloudEdit.canUseRecoveryControl('saveEdit'), false);
  element('verifyCloudEditOutcome').focus(); await element('verifyCloudEditOutcome').click();
  assert.equal(f.bodies.length, 2); assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.issued(), 1);
  assert.match(element('editCloudOutcomeStatus').textContent, /Salvataggio confermato/);
  assert.equal(f.state.calendarRevision, 1); assert.equal(element('verifyCloudEditOutcome').disabled, true);
  assert.equal(document.activeElement, element('editCloudOutcomeTitle'));
  await element('verifyCloudEditOutcome').click(); assert.equal(f.bodies.length, 2);
});

test('v72: repeated uncertain verification preserves field focus, proposal and one request per explicit action', async () => {
  const f = await setupCloudEditController({ rpc: () => { throw new Error('lost'); } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  element('editStartTime').value = '10:00'; element('editStartTime').focus();
  const focus = document.activeElement, proposal = f.controller.cloudEdit.getProposal();
  await element('verifyCloudEditOutcome').click();
  assert.equal(document.activeElement, focus); assert.equal(element('editStartTime').value, '10:00');
  assert.equal(f.controller.cloudEdit.getProposal().operationId, proposal.operationId);
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.state.calendarRevision, 0);
  assert.match(element('editCloudOutcomeStatus').textContent, /Esito non confermato/);
  assert.equal(element('verifyCloudEditOutcome').disabled, false);
});

test('v72: double click during verification is deduplicated and moving focus during reply is respected', async () => {
  let calls = 0, release;
  const f = await setupCloudEditController({ rpc: reply => {
    if (++calls === 1) throw new Error('lost');
    return new Promise(resolve => { release = () => resolve(reply({ ok: true, revision: 1 })); });
  } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  element('verifyCloudEditOutcome').focus(); const verifying = element('verifyCloudEditOutcome').click();
  assert.equal(element('verifyCloudEditOutcome').disabled, true);
  await element('verifyCloudEditOutcome').click(); assert.equal(f.bodies.length, 2);
  element('editEndTime').focus(); const focus = document.activeElement; release(); await verifying;
  assert.equal(document.activeElement, focus); assert.equal(f.state.calendarRevision, 1); assert.equal(f.bodies.length, 2);
});

test('v72: cancelled explicit exit preserves handle; confirmed exit requires reload and never cancels remote commit', async () => {
  const f = await setupCloudEditController({ rpc: () => { throw new Error('lost'); } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const operation = f.controller.cloudEdit.getProposal().operationId;
  const cancel = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Uscire con esito non verificato?');
  assert.match(element('appDialogMessage').textContent, /Non annulli la richiesta/);
  await element('appDialogActions').children[0].click(); assert.equal(await cancel, false);
  assert.equal(f.controller.cloudEdit.getProposal().operationId, operation);
  const leaving = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Uscire con esito non verificato?');
  await element('appDialogActions').children[1].click(); assert.equal(await leaving, true);
  assert.equal(f.controller.cloudEdit.getProposal(), null);
  assert.match(element('editCloudOutcomeStatus').textContent, /non è più recuperabile/);
  assert.equal(f.controller.cloudEdit.prepare().code, 'cloud-edit-reload-required');
  assert.equal((await f.controller.cloudEdit.replay()).code, 'cloud-edit-reload-required');
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 0);
});

test('v72: reload is explicit, warns before losing handle and does not send another operation', async () => {
  let reloads = 0;
  const f = await setupCloudEditController({ rpc: () => { throw new Error('lost'); }, reloadPage: () => { reloads++; } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const action = element('reloadCloudEditOutcome').click(); await waitForDialogTitle('Uscire con esito non verificato?');
  assert.equal(reloads, 0); await element('appDialogActions').children[1].click(); await action;
  assert.equal(reloads, 1); assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 0);
});

test('v72: Back retains uncertain proposal and browser close guard does not consume it; pagehide invalidates late replay', async () => {
  const listeners = new Map();
  const pageTarget = { addEventListener: (name, callback) => listeners.set(name, callback) };
  let calls = 0, release;
  const f = await setupCloudEditController({ pageTarget, rpc: reply => {
    if (++calls === 1) throw new Error('lost');
    return new Promise(resolve => { release = () => resolve(reply({ ok: true, revision: 1 })); });
  } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const id = f.controller.cloudEdit.getProposal().operationId;
  await element('backEdit').click(); assert.equal(element('editSetup').style.display, 'block');
  assert.equal(f.controller.cloudEdit.getProposal().operationId, id); assert.equal(element('editCloudOutcome').hidden, false);
  let prevented = false; const event = { preventDefault() { prevented = true; } };
  listeners.get('beforeunload')(event); assert.equal(prevented, true);
  assert.equal(f.controller.cloudEdit.getProposal().operationId, id);
  listeners.get('pagehide')({ persisted: true }); assert.equal(f.controller.cloudEdit.getProposal().operationId, id);
  const task = element('verifyCloudEditOutcome').click();
  listeners.get('pagehide')({ persisted: false }); release(); await task;
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.controller.cloudEdit.getProposal(), null);
  assert.match(element('editCloudOutcomeStatus').textContent, /non è più recuperabile/);
  assert.equal(f.bodies[0], f.bodies[1]);
});

test('v72: global recovery exceptions do not open cloud writes or other editor controls', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /canUseRecoveryControl\(recovery.id\)/);
  assert.match(app, /event.key === 'Tab'/);
  assert.match(app, /editRecoveryController.cloudEdit.confirmExit\(\)/);
  assert.match(app, /hasUncertainOutcome\(\).*return \{ ok: false, code: 'operation-pending' \}/);
  assert.doesNotMatch(app, /\.cloudSave\./);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="editCloudOutcomeStatus" role="status" aria-live="polite" aria-atomic="true"/);
  assert.ok(html.indexOf('id="editCloudOutcome"') < html.indexOf('id="editStepViewport"'));
});

test('v73: page target without a callable event API does not break initialization or explicit replay', async () => {
  for (const pageTarget of [{}, { addEventListener: true }]) {
    let calls = 0;
    const f = await setupCloudEditController({ pageTarget, rpc: reply => {
      if (++calls === 1) throw new Error('lost');
      return reply({ ok: true, revision: 1 });
    } });
    assert.equal(element('saveEdit').disabled, true);
    f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
    assert.equal(element('verifyCloudEditOutcome').disabled, false);
    await element('verifyCloudEditOutcome').click();
    assert.equal(f.state.calendarRevision, 1);
    assert.equal(f.bodies.length, 2); assert.equal(f.bodies[0], f.bodies[1]);
  }
});

function controllerRemoteSnapshot({ state, id }, revision = 2) {
  return { calendar: { id, name: 'Cloud', revision }, revision,
    shifts: structuredClone(state.shifts), shiftTypes: structuredClone(state.shiftTypes) };
}
const controllerConflict = reply => reply({ code: 'PT409', message: 'calendar-revision-conflict' }, 409);

test('v74: modified remote shift is compared; confirmation rebases only, preserving fields and disabled save', async () => {
  let reads = 0;
  const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: input => {
    reads++; const remote = controllerRemoteSnapshot(input); remote.shifts['2026-12-01'][0].startTime = '07:00';
    remote.shifts['2026-12-02'] = [{ id: 'remote-only', kind: 'all-day', typeId: 'M2' }]; return remote;
  } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save(); const old = f.controller.cloudEdit.getProposal();
  assert.equal(element('realignCloudEditProposal').hidden, false); assert.equal(element('verifyCloudEditOutcome').hidden, true);
  element('realignCloudEditProposal').focus(); const reviewing = element('realignCloudEditProposal').click();
  await waitForDialogTitle('Riallineare la proposta?');
  assert.match(element('appDialogMessage').textContent, /08:00/); assert.match(element('appDialogMessage').textContent, /07:00/);
  assert.match(element('appDialogMessage').textContent, /09:00/); assert.equal(f.state.calendarRevision, 0);
  await element('appDialogActions').children[1].click(); await reviewing;
  const proposal = f.controller.cloudEdit.getProposal();
  assert.notEqual(proposal.operationId, old.operationId); assert.equal(proposal.expectedRevision, 2);
  assert.equal(proposal.proposed.startTime, '09:00'); assert.equal(proposal.status, 'prepared');
  assert.equal(f.state.shifts[f.date][0].startTime, '07:00'); assert.equal(f.state.calendarRevision, 2);
  assert.equal(f.state.shifts['2026-12-02'][0].id, 'remote-only'); assert.equal(element('editStartTime').value, '09:00');
  assert.match(element('currentShift').textContent, /07:00/);
  assert.match(element('editCloudOutcomeStatus').textContent, /ma non salvata/);
  assert.equal(element('saveEdit').disabled, true); assert.equal(f.bodies.length, 1); assert.equal(reads, 1);
  assert.equal(document.activeElement, element('editCloudOutcomeTitle'));
});

test('v74: cancelling comparison preserves draft, focus, old revision and old operation', async () => {
  const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: controllerRemoteSnapshot });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save(); const before = structuredClone(f.state);
  const old = f.controller.cloudEdit.getProposal(); element('realignCloudEditProposal').focus();
  const reviewing = element('realignCloudEditProposal').click(); await waitForDialogTitle('Riallineare la proposta?');
  await element('appDialogActions').children[0].click(); await reviewing;
  assert.deepEqual(f.state, before); assert.deepEqual(f.controller.cloudEdit.getProposal(), old);
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1);
  assert.equal(document.activeElement, element('realignCloudEditProposal'));
  assert.equal(element('appDialog').open, false);
  assert.equal(element('appDialogTitle').textContent, 'Riallineare la proposta?');
  const escape = f.controller.cloudEdit.realign(); await waitForDialogTitle('Riallineare la proposta?');
  assert.equal(element('appDialog').open, true, 'Esc deve raggiungere il secondo confronto effettivamente aperto');
  await element('appDialog').listeners.get('cancel')[0]({ preventDefault() {} }); await escape;
  assert.deepEqual(f.state, before); assert.deepEqual(f.controller.cloudEdit.getProposal(), old);
  assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1);
});

test('v74: deleted remote shift offers no confirmation and never recreates it', async () => {
  const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: input => {
    const remote = controllerRemoteSnapshot(input); remote.shifts = {}; return remote;
  } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const reviewing = element('realignCloudEditProposal').click(); await waitForDialogTitle('Turno non più modificabile');
  assert.match(element('appDialogMessage').textContent, /eliminato altrove/);
  assert.match(element('appDialogMessage').textContent, /non verrà ricreato/);
  await element('appDialogActions').children[0].click(); await reviewing;
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.controller.cloudEdit.getProposal().status, 'conflict');
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1);
});

test('v74: duplicate realignment clicks share one snapshot read and unchanged shift explains revision advance', async () => {
  let release, reads = 0;
  const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: input => {
    reads++; return new Promise(resolve => { release = () => resolve(controllerRemoteSnapshot(input, 3)); });
  } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const task = f.controller.cloudEdit.realign(); assert.equal(f.controller.cloudEdit.realign(), task);
  assert.equal(element('realignCloudEditProposal').disabled, true); release();
  await waitForDialogTitle('Riallineare la proposta?'); assert.match(element('appDialogMessage').textContent, /turno interessato è invariato/);
  await element('appDialogActions').children[1].click(); await task;
  assert.equal(reads, 1); assert.equal(f.state.calendarRevision, 3); assert.equal(f.bodies.length, 1);
  assert.equal(f.controller.cloudEdit.getProposal().expectedRevision, 3);
});

test('v74: uncertain outcome has no realignment path or snapshot read, only original verification', async () => {
  let reads = 0;
  const f = await setupCloudEditController({ rpc: () => { throw new Error('lost'); }, readSnapshot: () => { reads++; return null; } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  assert.equal(element('realignCloudEditProposal').hidden, true); assert.equal(element('verifyCloudEditOutcome').hidden, false);
  assert.equal((await f.controller.cloudEdit.realign()).code, 'edit-conflict-required');
  await element('realignCloudEditProposal').click(); assert.equal(reads, 0); assert.equal(f.issued(), 1);
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 0);
});

test('v74: account/calendar change during comparison cannot install snapshot or prepare a new operation', async () => {
  for (const change of ['calendar', 'account']) {
    const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: controllerRemoteSnapshot });
    f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
    const task = f.controller.cloudEdit.realign(); await waitForDialogTitle('Riallineare la proposta?');
    if (change === 'calendar') f.cloudBoundary.applicationContext.selectCalendar(f.cloudBoundary.applicationContext.getContext(), '44444444-4444-4444-8444-444444444444', 'owner');
    else await f.adapter.setSession({ accessToken: 'b', userId: f.otherUser });
    await element('appDialogActions').children[1].click(); assert.equal((await task).code, 'stale-request');
    assert.equal(f.state.calendarRevision, 0); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
    assert.equal(f.controller.cloudEdit.getProposal(), null); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1);
  }
});

test('v74: pending conflict comparison cannot switch the selected shift or discard its draft', async () => {
  let release;
  const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: input => new Promise(resolve => {
    release = () => resolve(controllerRemoteSnapshot(input));
  }) });
  f.state.shifts['2026-12-02'] = [{ id: 'other', kind: 'all-day', typeId: 'M2' }];
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  const task = f.controller.cloudEdit.realign();
  assert.equal(await f.controller.openForShift('2026-12-02', 'other'), false);
  assert.equal(f.controller.cloudEdit.getProposal().shiftId, 'shift-edit');
  assert.equal(element('editStartTime').value, '09:00');
  release(); await waitForDialogTitle('Riallineare la proposta?');
  await element('appDialogActions').children[0].click(); await task;
  assert.equal(f.controller.cloudEdit.getProposal().status, 'conflict'); assert.equal(f.bodies.length, 1);
});

test('v75 audit: opening existing cloud shift and technical save use the guarded router; role UI stays disabled', async () => {
  for (const role of ['owner', 'editor', 'viewer']) {
    const f = await setupCloudEditController({ role });
    assert.equal(await f.controller.openForShift(f.date, 'shift-edit'), true);
    element('editStartTime').value = '09:00';
    assert.equal(element('saveEdit').disabled, true);
    const prepared = f.controller.cloudEdit.prepare();
    if (role === 'viewer') { assert.equal(prepared.ok, false); assert.equal(f.bodies.length, 0); continue; }
    assert.equal(prepared.ok, true); const operation = f.controller.cloudEdit.getProposal().operationId;
    assert.equal((await f.controller.cloudEdit.save()).outcome, 'confirmed');
    assert.equal(f.state.calendarRevision, 1); assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
    assert.equal(JSON.parse(f.bodies[0]).p_operation_id, operation); assert.equal(f.bodies.length, 1);
  }
});

test('v75 audit: prepared/conflicted cloud draft requires explicit discard before logout or context exit', async () => {
  for (const phase of ['prepared', 'conflict']) {
    const f = await setupCloudEditController({ rpc: controllerConflict });
    f.controller.cloudEdit.prepare(); if (phase === 'conflict') await f.controller.cloudEdit.save();
    const before = structuredClone(f.state), proposal = f.controller.cloudEdit.getProposal();
    assert.equal(f.controller.cloudEdit.needsExitConfirmation(), true);
    const cancelled = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Scartare la proposta cloud?');
    assert.equal((await f.controller.cloudEdit.save()).code, 'operation-pending');
    await element('appDialogActions').children[0].click(); assert.equal(await cancelled, false);
    assert.deepEqual(f.controller.cloudEdit.getProposal(), proposal); assert.deepEqual(f.state, before);
    const leaving = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Scartare la proposta cloud?');
    await element('appDialogActions').children[1].click(); assert.equal(await leaving, true);
    assert.equal(f.controller.cloudEdit.getProposal(), null); assert.equal(f.controller.resetTransientState(), true);
    assert.equal(element('editStartTime').value, ''); assert.deepEqual(f.state, before);
    assert.equal(f.bodies.length, phase === 'conflict' ? 1 : 0);
  }
});

test('v75 audit: rebase followed by changed fields cannot send an invisible proposal or allocate another ID', async () => {
  let calls = 0;
  const f = await setupCloudEditController({ rpc: reply => ++calls === 1 ? controllerConflict(reply) : reply({ ok: true, revision: 3 }),
    readSnapshot: controllerRemoteSnapshot });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  element('editStartTime').value = '10:00';
  const task = f.controller.cloudEdit.realign(); await waitForDialogTitle('Riallineare la proposta?');
  await element('appDialogActions').children[1].click(); await task;
  const proposal = f.controller.cloudEdit.getProposal();
  assert.equal(proposal.proposed.startTime, '09:00'); assert.equal(element('editStartTime').value, '10:00');
  assert.equal((await f.controller.cloudEdit.save()).code, 'edit-proposal-changed');
  assert.equal(f.state.calendarRevision, 2); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 2);
  assert.equal(f.controller.cloudEdit.prepare().code, 'edit-proposal-pending'); assert.equal(f.issued(), 2);
  f.controller.cloudEdit.restoreProposal();
  assert.equal((await f.controller.cloudEdit.save()).outcome, 'confirmed');
  assert.equal(f.state.calendarRevision, 3); assert.equal(f.bodies.length, 2);
  assert.equal(JSON.parse(f.bodies[1]).p_operation_id, proposal.operationId);
  assert.equal(JSON.parse(f.bodies[1]).p_expected_revision, 2);
});

test('v75 audit: uncertainty blocks replacement IDs even if fields change; replay confirms original and preserves newer draft', async () => {
  let count = 0;
  const f = await setupCloudEditController({ rpc: reply => { if (++count === 1) throw new Error('lost'); return reply({ ok: true, revision: 1 }); } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save(); const operation = f.controller.cloudEdit.getProposal().operationId;
  element('editStartTime').value = '10:00';
  assert.equal(f.controller.cloudEdit.prepare().code, 'edit-proposal-pending');
  assert.equal((await f.controller.cloudEdit.save()).code, 'edit-replay-required');
  assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 1);
  await element('verifyCloudEditOutcome').click();
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.controller.cloudEdit.getProposal().operationId, operation);
  assert.equal(f.state.calendarRevision, 1); assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
  assert.equal(element('editStartTime').value, '10:00'); assert.equal(f.controller.hasPendingChanges(), true);
  const leaving = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Scartare la proposta cloud?');
  await element('appDialogActions').children[0].click(); await leaving;
  assert.equal(element('editStartTime').value, '10:00'); assert.equal(f.bodies.length, 2);
});

test('v75 audit: native page guard includes unsent cloud proposal; no storage or remote operation on exit', async () => {
  const listeners = new Map();
  const f = await setupCloudEditController({ pageTarget: { addEventListener: (name, callback) => listeners.set(name, callback) } });
  f.controller.cloudEdit.prepare();
  let prevented = false; listeners.get('beforeunload')({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(f.controller.cloudEdit.getProposal().status, 'prepared');
  listeners.get('pagehide')({ persisted: false });
  assert.equal(f.controller.cloudEdit.getProposal(), null); assert.equal(f.state.calendarRevision, 0);
  assert.equal(f.bodies.length, 0);
});

test('v75 audit: ordinary Auth and navigation use cloud draft guard without opening global write permissions', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const navigation = app.slice(app.indexOf('function registerPanelTransitions('), app.indexOf('function closeCalendarActions('));
  const calendarChange = app.slice(app.indexOf('async function confirmPendingCalendarChange('), app.indexOf('async function activateCalendar('));
  assert.match(app, /cloudEdit.hasUncertainOutcome\(\) \|\| editRecoveryController\?\.cloudEdit.needsExitConfirmation\(\)/);
  assert.match(navigation, /const cloudRecovery = leaving\?\.cloudInsert \?\? leaving\?\.cloudEdit/);
  assert.match(navigation, /const cloudDraftLeaving = cloudRecovery\?\.needsExitConfirmation\(\)/);
  assert.match(navigation, /if \(cloudDraftLeaving && !await cloudRecovery.confirmExit\(\)\) return false/);
  assert.match(calendarChange, /const recovery = controller.cloudInsert \?\? controller.cloudEdit/);
  assert.match(calendarChange, /if \(recovery\?\.needsExitConfirmation\(\)\)/);
  assert.match(calendarChange, /if \(!await recovery.confirmExit\(\)\) return false/);
  assert.match(app, /editRecoveryController.cloudEdit.confirmExit\(\)/);
  assert.match(app, /manualRecoveryController.cloudInsert.confirmExit\(\)/);
  assert.match(app, /capturePersistenceContext\(\)\?\.canWrite === true/);
  assert.doesNotMatch(app, /\.cloudSave\./);
});

function fireEditInput(id = 'editStartTime') {
  const target = element(id);
  for (const listener of target.listeners.get('input') || []) listener({ target });
}

// v77: actual UI -> controller -> router -> JWT adapter. No legacy write fallback.
for (const role of ['owner', 'editor']) test(`v77: ${role} can save one existing cloud shift and complete after receipt`, async () => {
  const f = await setupCloudEditController({ role, enableCloudEdit: true });
  element('editPanel').classList.add('active'); fireEditInput();
  assert.equal(element('saveEdit').disabled, false);
  assert.equal(element('deleteSelectedShift').hidden, true);
  await element('saveEdit').click();
  assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
  assert.equal(f.state.calendarRevision, 1); assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
  assert.equal(element('editDone').style.display, 'block');
  assert.equal(document.activeElement, element('returnAfterEdit'));
  assert.equal(f.controller.hasPendingChanges(), false);
});

test('v77: viewer and missing target cannot dispatch even a synthetic disabled click', async () => {
  const viewer = await setupCloudEditController({ role: 'viewer', enableCloudEdit: true }); fireEditInput();
  assert.equal(element('saveEdit').disabled, true); await element('saveEdit').click();
  assert.equal(viewer.bodies.length, 0); assert.equal(viewer.issued(), 0);
  const missing = await setupCloudEditController({ enableCloudEdit: true });
  missing.state.shifts[missing.date] = []; fireEditInput();
  assert.equal(element('saveEdit').disabled, true); await element('saveEdit').click();
  assert.equal(missing.bodies.length, 0);
});

test('v77: pending UI double click shares one attempt and receipt; newer fields remain a draft', async () => {
  let release;
  const f = await setupCloudEditController({ enableCloudEdit: true, rpc: reply => new Promise(resolve => {
    release = () => resolve(reply({ ok: true, revision: 1 }));
  }) }); fireEditInput();
  const first = element('saveEdit').click(), second = element('saveEdit').click();
  for (let i = 0; i < 100 && !release; i++) await Promise.resolve();
  assert.equal(typeof release, 'function'); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
  assert.equal(f.state.calendarRevision, 0);
  element('editStartTime').value = '10:00'; fireEditInput(); release(); await Promise.all([first, second]);
  assert.equal(f.state.calendarRevision, 1); assert.equal(f.state.shifts[f.date][0].startTime, '09:00');
  assert.equal(element('editStartTime').value, '10:00'); assert.equal(f.controller.hasPendingChanges(), true);
  assert.notEqual(element('editDone').style.display, 'block'); assert.equal(element('saveEdit').disabled, false);
});

test('v77: uncertain UI save permits only original replay, then completes once', async () => {
  let calls = 0;
  const f = await setupCloudEditController({ enableCloudEdit: true, rpc: reply => {
    if (++calls === 1) throw new Error('lost response'); return reply({ ok: true, revision: 1 });
  } }); fireEditInput(); await element('saveEdit').click();
  assert.equal(f.state.calendarRevision, 0); assert.equal(element('saveEdit').disabled, true);
  assert.equal(element('verifyCloudEditOutcome').disabled, false);
  await element('saveEdit').click(); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
  await element('verifyCloudEditOutcome').click();
  assert.equal(f.bodies[0], f.bodies[1]); assert.equal(f.issued(), 1);
  assert.equal(f.state.calendarRevision, 1); assert.equal(element('editDone').style.display, 'block');
  await element('verifyCloudEditOutcome').click(); assert.equal(f.bodies.length, 2);
});

test('v77: UI conflict preserves draft; explicit rebase prepares new ID but sends nothing', async () => {
  let calls = 0;
  const f = await setupCloudEditController({ enableCloudEdit: true, readSnapshot: controllerRemoteSnapshot,
    rpc: reply => ++calls === 1 ? controllerConflict(reply) : reply({ ok: true, revision: 3 }) });
  fireEditInput(); await element('saveEdit').click();
  assert.equal(element('saveEdit').disabled, true); assert.equal(f.state.calendarRevision, 0);
  assert.equal(element('editStartTime').value, '09:00');
  const review = f.controller.cloudEdit.realign(); await waitForDialogTitle('Riallineare la proposta?');
  await element('appDialogActions').children[1].click(); await review;
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 2);
  assert.equal(element('saveEdit').disabled, false); await element('saveEdit').click();
  assert.equal(f.state.calendarRevision, 3); assert.equal(f.bodies.length, 2);
  assert.notEqual(JSON.parse(f.bodies[0]).p_operation_id, JSON.parse(f.bodies[1]).p_operation_id);
  assert.equal(JSON.parse(f.bodies[1]).p_expected_revision, 2);
});

test('v77: denied server write never completes or changes state; draft stays recoverable', async () => {
  const f = await setupCloudEditController({ enableCloudEdit: true,
    rpc: reply => reply({ code: '42501', message: 'permission denied' }, 403) });
  fireEditInput(); await element('saveEdit').click();
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(f.controller.hasPendingChanges(), true);
  assert.notEqual(element('editDone').style.display, 'block'); assert.equal(element('saveEdit').disabled, true);
  assert.equal(element('editCloudOutcome').hidden, false);
});

for (const change of ['account', 'calendar']) test(`v77: ${change} change suppresses late UI receipt`, async () => {
  let release;
  const f = await setupCloudEditController({ enableCloudEdit: true, rpc: reply => new Promise(resolve => {
    release = () => resolve(reply({ ok: true, revision: 1 }));
  }) }); fireEditInput(); const saving = element('saveEdit').click();
  for (let i = 0; i < 100 && !release; i++) await Promise.resolve();
  assert.equal(typeof release, 'function');
  if (change === 'account') await f.adapter.setSession({ accessToken: 'b', userId: f.otherUser });
  else f.cloudBoundary.applicationContext.selectCalendar(f.cloudBoundary.applicationContext.getContext(), '44444444-4444-4444-8444-444444444444', 'owner');
  release(); await saving;
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.notEqual(element('editDone').style.display, 'block'); assert.equal(element('saveEdit').disabled, true);
});

test('v77: divergence blocks UI send; cancelling explicit exit preserves original attempt', async () => {
  const f = await setupCloudEditController({ enableCloudEdit: true });
  f.controller.cloudEdit.prepare(); const original = f.controller.cloudEdit.getProposal();
  element('editStartTime').value = '10:00'; fireEditInput();
  assert.equal(element('saveEdit').disabled, true); await element('saveEdit').click(); assert.equal(f.bodies.length, 0);
  const leaving = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Scartare la proposta cloud?');
  await element('appDialogActions').children[0].click(); assert.equal(await leaving, false);
  assert.equal(f.controller.cloudEdit.getProposal().operationId, original.operationId);
  assert.equal(element('editStartTime').value, '10:00');
});

test('v77: invalid visible interval is not sent and has an accessible recoverable outcome', async () => {
  const f = await setupCloudEditController({ enableCloudEdit: true });
  element('editStartTime').value = ''; fireEditInput(); await element('saveEdit').click();
  assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 0); assert.equal(f.state.calendarRevision, 0);
  assert.equal(element('editStartTime').value, ''); assert.equal(element('editCloudOutcome').hidden, false);
  assert.match(element('editCloudOutcomeStatus').textContent, /Proposta non valida/);
  assert.equal(document.activeElement, element('editCloudOutcomeTitle'));
  element('editStartTime').value = '09:00'; fireEditInput(); await element('saveEdit').click();
  assert.equal(f.bodies.length, 1); assert.equal(f.state.calendarRevision, 1);
});

test('v77: uncertain UI attempt survives cancelled exit; explicit leaving loses only memory, not a remote commit', async () => {
  const f = await setupCloudEditController({ enableCloudEdit: true, rpc: () => { throw new Error('lost'); } });
  fireEditInput(); await element('saveEdit').click(); const original = f.controller.cloudEdit.getProposal();
  const staying = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Uscire con esito non verificato?');
  await element('appDialogActions').children[0].click(); assert.equal(await staying, false);
  assert.equal(f.controller.cloudEdit.getProposal().operationId, original.operationId);
  const leaving = f.controller.cloudEdit.confirmExit(); await waitForDialogTitle('Uscire con esito non verificato?');
  await element('appDialogActions').children[1].click(); assert.equal(await leaving, true);
  assert.equal(f.controller.cloudEdit.getProposal(), null); assert.equal(f.bodies.length, 1);
  assert.match(element('editCloudOutcomeStatus').textContent, /potrebbe essere avvenuto/);
  await element('saveEdit').click(); assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 1);
});

test('v77: enabling cloud feature leaves local IndexedDB save path intact', async () => {
  let writes = 0;
  const f = setupEdit({ enableCloudEdit: true, persistCalendar: async () => { writes++; return { ok: true, revision: 5 }; } });
  f.controller.open(); await element('loadEdit').click(); element('editStartTime').value = '09:00';
  await element('saveEdit').click(); assert.equal(writes, 1);
  assert.equal(f.state.shifts[f.date][0].startTime, '09:00'); assert.equal(element('editDone').style.display, 'block');
});
async function divergentCloudProposal(options) {
  const f = await setupCloudEditController(options);
  f.controller.cloudEdit.prepare(); element('editStartTime').value = '10:00'; fireEditInput();
  return f;
}

test('v76: prepared/current values are distinct; cancel preserves both and restore requires confirmation', async () => {
  const f = await divergentCloudProposal(); const old = f.controller.cloudEdit.getProposal();
  assert.equal(element('editCloudProposalChoice').hidden, false);
  assert.match(element('editCloudPreparedValues').textContent, /09:00/);
  assert.match(element('editCloudCurrentValues').textContent, /10:00/);
  assert.equal(f.bodies.length, 0); assert.equal(element('saveEdit').disabled, true);
  element('restoreCloudEditProposal').focus();
  const cancelled = element('restoreCloudEditProposal').click(); await waitForDialogTitle('Ripristinare la proposta preparata?');
  assert.match(element('appDialogMessage').textContent, /09:00/); assert.match(element('appDialogMessage').textContent, /10:00/);
  assert.equal(element('editStartTime').value, '10:00');
  await element('appDialogActions').children[0].click(); await cancelled;
  assert.deepEqual(f.controller.cloudEdit.getProposal(), old); assert.equal(element('editStartTime').value, '10:00');
  assert.equal(document.activeElement, element('restoreCloudEditProposal'));
  const escaped = f.controller.cloudEdit.choosePrepared('prepared'); await waitForDialogTitle('Ripristinare la proposta preparata?');
  await element('appDialog').listeners.get('cancel')[0]({ preventDefault() {} }); await escaped;
  assert.deepEqual(f.controller.cloudEdit.getProposal(), old); assert.equal(element('editStartTime').value, '10:00');
  const restored = element('restoreCloudEditProposal').click(); await waitForDialogTitle('Ripristinare la proposta preparata?');
  await element('appDialogActions').children[1].click(); await restored;
  assert.equal(element('editStartTime').value, '09:00'); assert.equal(f.controller.cloudEdit.getProposal().operationId, old.operationId);
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 1); assert.equal(element('editCloudProposalChoice').hidden, true);
  assert.equal(document.activeElement, element('editCloudOutcomeTitle')); assert.equal(element('saveEdit').disabled, true);
});

test('v76: reviewing current fields can be cancelled; acceptance prepares one new ID without saving', async () => {
  const f = await divergentCloudProposal(); const old = f.controller.cloudEdit.getProposal();
  element('reviseCloudEditProposal').focus();
  const cancelled = element('reviseCloudEditProposal').click(); await waitForDialogTitle('Rivedere la proposta con i campi?');
  await element('appDialogActions').children[0].click(); await cancelled;
  assert.deepEqual(f.controller.cloudEdit.getProposal(), old); assert.equal(element('editStartTime').value, '10:00');
  assert.equal(f.issued(), 1); assert.equal(document.activeElement, element('reviseCloudEditProposal'));
  const first = element('reviseCloudEditProposal').click(); await waitForDialogTitle('Rivedere la proposta con i campi?');
  const duplicate = element('reviseCloudEditProposal').click();
  assert.equal((await f.controller.cloudEdit.save()).code, 'operation-pending');
  assert.equal(await f.controller.cloudEdit.confirmExit(), false);
  await element('appDialogActions').children[1].click(); await Promise.all([first, duplicate]);
  const proposal = f.controller.cloudEdit.getProposal();
  assert.notEqual(proposal.operationId, old.operationId); assert.equal(proposal.proposed.startTime, '10:00');
  assert.equal(proposal.expectedRevision, old.expectedRevision); assert.equal(proposal.status, 'prepared');
  assert.equal(element('editStartTime').value, '10:00'); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.equal(f.state.calendarRevision, 0); assert.equal(f.issued(), 2); assert.equal(f.bodies.length, 0);
  assert.match(element('editCloudOutcomeStatus').textContent, /Nuova proposta preparata/);
  assert.equal(element('saveEdit').disabled, true); assert.equal(document.activeElement, element('editCloudOutcomeTitle'));
});

test('v76: invalid revised fields keep the old prepared attempt and show recoverable error', async () => {
  const f = await divergentCloudProposal(); const old = f.controller.cloudEdit.getProposal();
  element('editStartTime').value = '12:00'; fireEditInput();
  const task = element('reviseCloudEditProposal').click(); await waitForDialogTitle('Rivedere la proposta con i campi?');
  await element('appDialogActions').children[1].click(); await task;
  assert.deepEqual(f.controller.cloudEdit.getProposal(), old); assert.equal(element('editStartTime').value, '12:00');
  assert.match(element('editCloudOutcomeStatus').textContent, /valori non possono essere preparati/i);
  assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 0); assert.equal(f.state.calendarRevision, 0);
});

test('v76: uncertainty exposes no proposal choice and all replacement actions preserve the original replay', async () => {
  let count = 0;
  const f = await setupCloudEditController({ rpc: reply => { if (++count === 1) throw new Error('lost'); return reply({ ok: true, revision: 1 }); } });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save(); const old = f.controller.cloudEdit.getProposal();
  element('editStartTime').value = '10:00'; fireEditInput();
  assert.equal(element('editCloudProposalChoice').hidden, true); assert.equal(element('editCloudPreparedValues').textContent, '');
  assert.equal((await f.controller.cloudEdit.choosePrepared('current')).code, 'edit-unsent-proposal-required');
  assert.equal((await f.controller.cloudEdit.choosePrepared('prepared')).code, 'edit-unsent-proposal-required');
  assert.equal(f.controller.cloudEdit.restoreProposal(), false);
  await element('reviseCloudEditProposal').click(); assert.equal(element('appDialog').open, false);
  assert.equal(f.controller.cloudEdit.getProposal().operationId, old.operationId); assert.equal(f.issued(), 1);
  await element('verifyCloudEditOutcome').click(); assert.equal(f.bodies[0], f.bodies[1]);
  assert.equal(f.state.shifts[f.date][0].startTime, '09:00'); assert.equal(element('editStartTime').value, '10:00');
  assert.equal(f.controller.hasPendingChanges(), true); assert.equal(f.issued(), 1);
});

test('v76: account/calendar change invalidates both choices and clears comparison data before a late answer', async () => {
  for (const mode of ['prepared', 'current']) for (const change of ['account', 'calendar']) {
    const f = await divergentCloudProposal();
    const task = f.controller.cloudEdit.choosePrepared(mode);
    await waitForDialogTitle(mode === 'prepared' ? 'Ripristinare la proposta preparata?' : 'Rivedere la proposta con i campi?');
    if (change === 'account') await f.adapter.setSession({ accessToken: 'b', userId: f.otherUser });
    else f.cloudBoundary.applicationContext.selectCalendar(f.cloudBoundary.applicationContext.getContext(), '44444444-4444-4444-8444-444444444444', 'owner');
    assert.equal(f.controller.resetTransientState(), true); element('editStartTime').value = '17:00';
    assert.equal(element('editCloudPreparedValues').textContent, ''); assert.equal(element('editCloudCurrentValues').textContent, '');
    await element('appDialogActions').children[1].click(); assert.equal((await task).code, 'stale-request');
    assert.equal(element('editStartTime').value, '17:00'); assert.equal(f.controller.cloudEdit.getProposal(), null);
    assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 0); assert.equal(f.state.calendarRevision, 0);
  }
});

test('v76: values changed during comparison are not overwritten or prepared by a late confirmation', async () => {
  for (const mode of ['prepared', 'current']) {
    const f = await divergentCloudProposal(); const old = f.controller.cloudEdit.getProposal();
    const task = f.controller.cloudEdit.choosePrepared(mode);
    await waitForDialogTitle(mode === 'prepared' ? 'Ripristinare la proposta preparata?' : 'Rivedere la proposta con i campi?');
    element('editStartTime').value = '11:00'; fireEditInput();
    await element('appDialogActions').children[1].click(); assert.equal((await task).code, 'stale-request');
    assert.deepEqual(f.controller.cloudEdit.getProposal(), old); assert.equal(element('editStartTime').value, '11:00');
    assert.equal(f.bodies.length, 0); assert.equal(f.issued(), 1);
  }
});

test('v76: prepared type selection updates comparison but does not mutate the frozen attempt', async () => {
  const f = await setupCloudEditController(); f.controller.cloudEdit.prepare(); const old = f.controller.cloudEdit.getProposal();
  assert.equal(f.controller.cloudEdit.canUseRecoveryControl('editChoices'), true);
  await element('editChoices').children[1].click();
  assert.match(element('editCloudPreparedValues').textContent, /M2/); assert.match(element('editCloudCurrentValues').textContent, /M3/);
  assert.deepEqual(f.controller.cloudEdit.getProposal(), old); assert.equal(f.issued(), 1); assert.equal(f.bodies.length, 0);
});

test('v76: choice after conflict realignment preserves the newly read baseline and never sends again', async () => {
  const f = await setupCloudEditController({ rpc: controllerConflict, readSnapshot: controllerRemoteSnapshot });
  f.controller.cloudEdit.prepare(); await f.controller.cloudEdit.save();
  element('editStartTime').value = '10:00'; fireEditInput();
  const realigning = f.controller.cloudEdit.realign(); await waitForDialogTitle('Riallineare la proposta?');
  await element('appDialogActions').children[1].click(); await realigning;
  const afterRebase = f.controller.cloudEdit.getProposal();
  assert.equal(afterRebase.expectedRevision, 2); assert.equal(afterRebase.proposed.startTime, '09:00');
  assert.equal(element('editCloudProposalChoice').hidden, false);
  const reviewing = element('reviseCloudEditProposal').click(); await waitForDialogTitle('Rivedere la proposta con i campi?');
  await element('appDialogActions').children[1].click(); await reviewing;
  const prepared = f.controller.cloudEdit.getProposal();
  assert.notEqual(prepared.operationId, afterRebase.operationId); assert.equal(prepared.expectedRevision, 2);
  assert.equal(prepared.proposed.startTime, '10:00'); assert.equal(element('editStartTime').value, '10:00');
  assert.equal(f.state.calendarRevision, 2); assert.equal(f.state.shifts[f.date][0].startTime, '08:00');
  assert.equal(f.bodies.length, 1); assert.equal(f.issued(), 3); assert.equal(element('saveEdit').disabled, true);
});

for(const role of ['owner','editor'])test('v94 delete controller: '+role+' confirms stable identity and returns only after receipt',async()=>{
  let returned=0;const f=await setupCloudEditController({role,enableCloudEdit:true,enableCloudChanges:true,showCalendar:()=>{returned++;}});
  element('editStartTime').value='08:00';f.controller.cloudEdit.syncOutcome();
  assert.equal(element('deleteSelectedShift').hidden,false);
  const pending=element('deleteSelectedShift').click();await confirmDangerDialog();await pending;
  assert.equal(f.bodies.length,1);assert.deepEqual(JSON.parse(f.bodies[0]).p_shifts,{});
  assert.equal(f.state.calendarRevision,1);assert.equal(f.state.shiftTypes.length,2);assert.equal(returned,1);
});

test('v94 delete controller: uncertainty retains selection and fields; replay deduplicates and never uses local saver',async()=>{
  let calls=0,returned=0;
  const f=await setupCloudEditController({enableCloudChanges:true,showCalendar:()=>{returned++;},rpc:reply=>{
    if(++calls===1)throw new Error('simulated delivered response loss');return reply({ok:true,revision:1});
  }});
  element('editStartTime').value='08:00';f.controller.cloudEdit.syncOutcome();
  const pending=element('deleteSelectedShift').click();await confirmDangerDialog();await pending;
  assert.equal(f.controller.cloudDelete.getProposal().status,'uncertain');assert.equal(f.state.shifts[f.date][0].id,'shift-edit');
  assert.equal(f.controller.resetTransientState(),false);assert.equal(element('deleteCloudVerify').hidden,false);
  await Promise.all([element('deleteCloudVerify').click(),element('deleteCloudVerify').click()]);
  assert.equal(f.bodies[0],f.bodies[1]);assert.equal(f.bodies.length,2);assert.equal(returned,1);
});

test('v94 delete controller: viewer and missing selection cannot invoke mutation',async()=>{
  const f=await setupCloudEditController({role:'viewer',enableCloudChanges:true});
  assert.equal(element('deleteSelectedShift').hidden,true);await element('deleteSelectedShift').click();assert.equal(f.bodies.length,0);
});

async function setupCloudTypes(options={}){
  let f;f=await setupCloudEditController({...options,rpc:options.rpc??(reply=>reply({ok:true,revision:JSON.parse(f.bodies.at(-1)).p_expected_revision+1}))});
  element('editStartTime').value='08:00';
  const controller=createConfigController(f.state,()=>assert.fail('IndexedDB/local saver must not receive cloud types'),f.coordinator,undefined,{cloudBoundary:f.cloudBoundary});
  controller.open();return {...f,config:controller};
}
test('v94 types controller: create/version/remove preserve referenced historical records',async()=>{
  const f=await setupCloudTypes();
  element('typeCode').value='X';element('typeDescription').value='Nuovo';element('typeColor').value='#abcdef';
  await element('saveType').click();assert.equal(f.state.calendarRevision,1);assert.equal(f.state.shiftTypes.at(-1).code,'X');
  const original=structuredClone(f.state.shiftTypes.find(t=>t.id==='M2'));
  const edit=findButton(element('configList'),'Modifica');await edit.click();element('typeDescription').value='Nuova versione';
  const version=element('saveType').click();await confirmPrimaryDialog('Crea una nuova versione');await version;
  assert.deepEqual(f.state.shiftTypes.find(t=>t.id==='M2'),{...original,archived:true});
  assert.equal(f.state.shifts[f.date][0].typeId,'M2');assert.equal(f.state.calendarRevision,2);
  const unused=f.state.shiftTypes.find(t=>t.id==='M3');
  const before=f.state.shiftTypes.length;
  // Find by contextual accessible name, not the first action in the list.
  const buttons=()=>element('configList').querySelectorAll('[data-focus-id]');
  const remove=buttons().find(b=>b.getAttribute('data-focus-id')===unused.id && b.getAttribute('data-focus-action')==='delete');
  const deletion=remove.click();await confirmPrimaryDialog('Elimina tipologia');await deletion;
  assert.equal(f.state.shiftTypes.length,before-1);assert.equal(f.state.calendarRevision,3);
  assert.equal(f.bodies.length,3);assert.equal(element('typeCloudVerify').hidden,true);
});
test('v94 types controller: replay preserves subsequent fields and blocks another save',async()=>{
  let count=0;const f=await setupCloudTypes({rpc:reply=>{if(++count===1)throw new Error('controlled uncertainty');return reply({ok:true,revision:1});}});
  element('typeCode').value='X';element('typeDescription').value='Tentativo';element('typeColor').value='#abcdef';
  await element('saveType').click();assert.equal(f.config.cloudTypes.getProposal().status,'uncertain');
  element('typeDescription').value='Modifica successiva';await element('saveType').click();assert.equal(f.bodies.length,1);
  await element('typeCloudVerify').click();assert.equal(f.state.calendarRevision,1);assert.equal(element('typeDescription').value,'Modifica successiva');
  assert.equal(f.config.hasPendingChanges(),true);assert.equal(f.bodies[0],f.bodies[1]);
});

test('v94 types controller/router: conflict cancel preserves fields; explicit rebase keeps remote shifts without automatic send',async()=>{
  let calls=0;
  const f=await setupCloudTypes({rpc:reply=>++calls===1?controllerConflict(reply):reply({ok:true,revision:3}),
    readSnapshot:input=>{
      const snapshot=controllerRemoteSnapshot(input);
      snapshot.shifts['2026-12-03']=[{id:'remote-only',kind:'all-day',typeId:'M3'}];return snapshot;
    }});
  element('typeCode').value='X';element('typeDescription').value='Proposta';element('typeColor').value='#abcdef';
  await element('saveType').click();assert.equal(f.config.cloudTypes.getProposal().status,'conflict');
  const before=structuredClone(f.state),old=f.config.cloudTypes.getProposal().operationId;
  const cancelled=f.config.cloudTypes.realign();await waitForDialogTitle('Riallinea proposta');
  await element('appDialogActions').children[0].click();await cancelled;
  assert.deepEqual(f.state,before);assert.equal(element('typeDescription').value,'Proposta');
  const rebase=f.config.cloudTypes.realign();await confirmPrimaryDialog('Riallinea proposta');await rebase;
  assert.notEqual(f.config.cloudTypes.getProposal().operationId,old);assert.equal(f.bodies.length,1);
  assert.equal(f.state.calendarRevision,2);assert.equal(f.state.shifts['2026-12-03'][0].id,'remote-only');
  await element('typeCloudSend').click();assert.equal(f.state.calendarRevision,3);
  assert.equal(f.state.shifts['2026-12-03'][0].id,'remote-only');assert.equal(f.state.shiftTypes.at(-1).code,'X');
});

test('v94 types controller/router: late receipt after account change cannot publish types or revision',async()=>{
  let release;
  const f=await setupCloudTypes({rpc:reply=>new Promise(resolve=>{release=()=>resolve(reply({ok:true,revision:1}));})});
  element('typeCode').value='X';element('typeDescription').value='Old account';element('typeColor').value='#abcdef';
  const before=structuredClone(f.state.shiftTypes),saving=element('saveType').click();
  await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof release,'function');
  await f.adapter.setSession({accessToken:'b',userId:f.otherUser});
  release();await saving;
  assert.deepEqual(f.state.shiftTypes,before);assert.equal(f.state.calendarRevision,0);
  assert.equal(f.config.cloudTypes.getProposal(),null);
});
