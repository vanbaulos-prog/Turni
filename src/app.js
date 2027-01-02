import { createAccountInterface } from './components/account.js';
import { createCloudCalendarInterface } from './components/cloud-calendar-create.js';
import { createCloudCalendarActionsInterface } from './components/cloud-calendar-actions.js';
import { publishCalendarAction } from './services/cloud-calendar-action-publication.js';
import { applyCalendarPermissions, canEditCloudShift, canInsertCloudShift } from './services/calendar-permissions.js';
import { createDefaultShiftTypes, createInitialState } from './services/storage.js';
import { applicationPersistence, persistence, capturePersistenceContext, isPersistenceContextCurrent } from './services/persistence.js';
import {
  createActiveCalendarSaver,
  installCalendarSnapshot,
  loadActiveCalendarIntoState,
  loadValidatedCalendarSnapshot,
  normalizeActiveCalendarShifts,
  reloadActiveCalendarState,
  switchActiveCalendar
} from './services/active-calendar.js';
import { applicationCloud } from './services/application-cloud.js';
import { createSessionScheduler } from './services/session-scheduler.js';
import { createAuthenticationLifecycle } from './services/authentication-lifecycle.js';
import { createRecoveryBootstrap } from './services/recovery-bootstrap.js';
import { createContextTransition } from './services/context-transition.js';
import { loadContextData } from './services/context-data.js';
import { clearContextData, publishContextData, selectCalendarForPublication, activateCloudCalendar } from './services/context-publication.js';
import { createOperationCoordinator } from './services/operation-coordinator.js';
import { createFadeThroughTransition, createSelectionIndicator } from './services/motion.js';
import { diagnoseTypeData } from './services/type-diagnostics.js';
import { dialog } from './components/dialog.js';
import { renderCalendarView, changeMonth, initializeDayDetail, closeDayDetail, initializeCalendarViewMotion } from './components/calendar.js';
import { createManualController } from './components/manual.js';
import { createEditController, createConfigController } from './components/edit-config.js';
import { initializeShare } from './components/share.js';
import { initializeBackup } from './components/backup.js';
import { initializeRestoreBackup } from './components/restore-backup.js';
import { createMaterialMenuMotion } from './services/surface-motion.js';
import { createDaySheetMotion } from './services/sheet-motion.js';

const state = { ...createInitialState(), calendarView: 'month' };
const THEME_KEY = 'gloriaCalendarTheme';
let calendarInterfaceBlocked = false;
let calendarInterfaceSuspended = false;
let contextTransition;
let authenticationLifecycle;
let sessionScheduler;
let editRecoveryController;
let manualRecoveryController;
let configRecoveryController;
let cloudCreateUi;

let accountUi;
function initializeAccountInterface(recovery) {
  const viewport = document.getElementById('accountMotionViewport');
  accountUi = createAccountInterface({
    document, getCloudContext: applicationCloud.getContext,
    getPersistenceContext: capturePersistenceContext,
    isSuspended: () => calendarInterfaceSuspended,
    canOpen: () => !calendarInterfaceBlocked && !calendarInterfaceSuspended && !coordinator.busy && !authenticationLifecycle.busy && !applicationPersistence.busy && !contextTransition.busy && !document.querySelectorAll('dialog[open]').length,
    signIn: authenticateCloud, signOut: logoutCloud,
    register: applicationCloud.register,
    profileCloud: applicationCloud, profileAvailable: applicationCloud.profileAvailable,
    registrationProfileAvailable: applicationCloud.profileAvailable,
    recoveryAvailable: () => recovery.available,
    requestRecovery: (email, signal) => authenticationLifecycle.requestPasswordRecovery(email, recovery.redirectTo, signal),
    cancelRecovery: () => authenticationLifecycle.cancelPasswordRecovery(),
    recoveryDiagnostic: () => recovery.recoveryRequest?.getDiagnostic(),
    isPersistenceContextCurrent,
    motion: viewport ? createFadeThroughTransition(viewport) : null,
    cancelCalendarMotion: () => { panelMotion?.cancel(); calendarViewMotion?.cancel(); }
  });
}

function authenticationAvailable() {
  return authenticationLifecycle && !calendarInterfaceBlocked && !document.querySelectorAll('dialog[open]').length;
}

export async function authenticateCloud(email, password) {
  if (!authenticationAvailable() || authenticationLifecycle.busy || coordinator.busy || applicationPersistence.busy || contextTransition.busy) return { ok: false, code: 'operation-pending' };
  if(configRecoveryController?.cloudTypes && !await configRecoveryController.cloudTypes.confirmExit())return {ok:false,code:'aborted'};
  if (cloudCreateUi && !await cloudCreateUi.confirmExit()) return { ok: false, code: 'aborted' };
  if (manualRecoveryController && !await manualRecoveryController.cloudInsert.confirmExit()) return { ok: false, code: 'aborted' };
  if (editRecoveryController && !await editRecoveryController.cloudEdit.confirmExit()) return { ok: false, code: 'aborted' };
  sessionScheduler.stop();
  const result = await authenticationLifecycle.signIn(email, password);
  if (result.ok) sessionScheduler.start();
  return result;
}
export async function refreshCloudSession() {
  if(configRecoveryController?.hasPendingChanges())return {ok:false,code:'operation-pending'};
  // Background refresh must not silently discard a cloud draft or its replay context.
  if (accountUi?.hasPendingProfileChanges?.()) return { ok: false, code: 'operation-pending' };
  if (manualRecoveryController?.cloudInsert.needsExitConfirmation() || cloudCreateUi?.needsExit() || editRecoveryController?.cloudEdit.hasUncertainOutcome() || editRecoveryController?.cloudEdit.needsExitConfirmation()) return { ok: false, code: 'operation-pending' };
  return authenticationAvailable() ? authenticationLifecycle.refresh() : { ok: false, code: 'operation-pending' };
}
export async function logoutCloud() {
  if (!authenticationAvailable()) return { ok: false, code: 'operation-pending' };
  if (!authenticationLifecycle.refreshing && (authenticationLifecycle.busy || coordinator.busy || applicationPersistence.busy || contextTransition.busy)) return { ok: false, code: 'operation-pending' };
  if(configRecoveryController?.cloudTypes && !await configRecoveryController.cloudTypes.confirmExit())return {ok:false,code:'aborted'};
  if (cloudCreateUi && !await cloudCreateUi.confirmExit()) return { ok: false, code: 'aborted' };
  if (manualRecoveryController && !await manualRecoveryController.cloudInsert.confirmExit()) return { ok: false, code: 'aborted' };
  if (editRecoveryController && !await editRecoveryController.cloudEdit.confirmExit()) return { ok: false, code: 'aborted' };
  sessionScheduler.stop();
  return authenticationLifecycle.signOut();
}
export async function expireCloudSession() {
  if (!authenticationAvailable()) return { ok: false, code: 'operation-pending' };
  const uncertain = manualRecoveryController?.cloudInsert.needsExitConfirmation() || cloudCreateUi?.needsExit() || editRecoveryController?.cloudEdit.hasUncertainOutcome()
    || configRecoveryController?.cloudTypes?.needsExitConfirmation()
    || editRecoveryController?.cloudEdit.getProposal()?.status === 'saving';
  const result = await authenticationLifecycle.expire();
  if (result.code === 'session-expired') accountUi?.show(uncertain
    ? 'Sessione scaduta. Il salvataggio potrebbe essere avvenuto: ricarica, accedi e riapri il calendario per leggerne lo stato prima di modificare ancora.'
    : 'Sessione scaduta. Accedi nuovamente o continua in locale.');
  return result;
}

export async function reloadLocalContext() {
  if (!contextTransition || authenticationLifecycle?.busy || calendarInterfaceBlocked || document.querySelectorAll('dialog[open]').length) {
    return { ok: false, code: 'operation-pending' };
  }
  if (applicationCloud.getContext() || !capturePersistenceContext()) return logoutCloud();
  return contextTransition.change('local');
}

function suspendCalendarInterface() {
  if (calendarInterfaceBlocked) return false;
  calendarInterfaceSuspended = true;
  document.querySelector('.app').inert = true;
  document.querySelector('.app').setAttribute('aria-busy', 'true');
  return true;
}

function resumeCalendarInterface() {
  if (calendarInterfaceBlocked || coordinator.busy) return false;
  calendarInterfaceSuspended = false;
  document.querySelector('.app').inert = false;
  document.querySelector('.app').setAttribute('aria-busy', 'false');
  backupUi?.sync();
  return true;
}
let requestShiftEditor;
let editingOrigin;
let calendarActions;
let backupUi;
let restoreUi;
let panelMotion;
let calendarViewMotion;
let themeIndicator;
let viewIndicator;

function canMutateCalendar() {
  return capturePersistenceContext()?.canWrite === true && !calendarInterfaceBlocked && !calendarInterfaceSuspended;
}

function canInsertActiveCloudShift() {
  return !calendarInterfaceBlocked && !calendarInterfaceSuspended
    && canInsertCloudShift(state, capturePersistenceContext());
}

export async function openShiftFromCalendar(date, shiftId, control) {
  if (!canMutateCalendar() && !canEditActiveCloudShift()) return false;
  return requestShiftEditor ? requestShiftEditor(date, shiftId, control) : false;
}

function canEditActiveCloudShift() {
  return !calendarInterfaceBlocked && !calendarInterfaceSuspended
    && canEditCloudShift(state, capturePersistenceContext());
}

function setStateOperationBusy(busy) {
  const app = document.querySelector('.app');
  const status = document.getElementById('stateOperationStatus');
  if (app) app.setAttribute('aria-busy', String(busy));
  if (status) status.hidden = !busy && !calendarInterfaceBlocked;

  if (busy) {
    const controls = document.querySelectorAll(
      '#dayDetail button, #mainNavigation button, #manualPanel button, #manualPanel input, #editPanel button, #editPanel input, #configPanel button, #configPanel input, #settingsPanel input, #settingsPanel button'
    );
    const viewControls = ['calendarViewMonth', 'calendarViewWeek', 'calendarViewList', 'calendarActionsToggle'].map(id => document.getElementById(id));
    setStateOperationBusy.disabledControls = [...new Set([...controls, ...viewControls])]
      .map(control => [control, control.disabled]);
    setStateOperationBusy.disabledControls.forEach(([control]) => { control.disabled = true; });
    return;
  }

  if (!calendarInterfaceBlocked) {
    setStateOperationBusy.disabledControls?.forEach(([control, wasDisabled]) => {
      control.disabled = wasDisabled;
    });
  }
  setStateOperationBusy.disabledControls = null;
  // A dialog/exit may have changed recovery availability while controls were held.
  editRecoveryController?.cloudEdit.syncOutcome();
  configRecoveryController?.cloudTypes?.sync();
  manualRecoveryController?.cloudInsert.syncOutcome();
  cloudCreateUi?.sync();
  if (!calendarInterfaceBlocked) backupUi?.sync();
}

const coordinator = createOperationCoordinator(setStateOperationBusy);
const stateOperationCoordinator = {
  get busy() { return coordinator.busy; },
  async run(operation) {
    if (calendarInterfaceBlocked || calendarInterfaceSuspended) return { started: false };
    return coordinator.run(() => {
      closeDayDetail();
      return operation();
    });
  }
};

function guardCalendarInterface(event) {
  if (!calendarInterfaceBlocked && !calendarInterfaceSuspended) {
    if (canMutateCalendar()) return;
    // Opening the already authorized catalog is a read action, not a calendar
    // mutation. Keep the exception on its real toggle inside the rendered list.
    const catalogToggle = event.target.closest?.('[data-calendar-menu]');
    const catalogContext = capturePersistenceContext();
    if (catalogToggle?.type === 'button' && catalogToggle.dataset.calendarAction === undefined
      && catalogContext?.backend === 'supabase' && typeof catalogContext.userId === 'string' && catalogContext.userId
      && !coordinator.busy && !catalogToggle.disabled
      && document.getElementById('calendarManagementList').contains(catalogToggle)) return;
    const creation = event.target.closest?.('#createCalendarFromSettings, #cloudCreateOutcome');
    if (creation && capturePersistenceContext()?.backend === 'supabase') return;
    const actionRecovery = event.target.closest?.('#cloudActionsOutcome');
    if (actionRecovery && capturePersistenceContext()?.backend === 'supabase') return;
    const calendarAction = event.target.closest?.('[data-cloud-calendar-action]');
    if (calendarAction?.type === 'button' && !calendarAction.disabled && !coordinator.busy
      && capturePersistenceContext()?.backend === 'supabase'
      && document.getElementById('calendarManagementList').contains(calendarAction)) return;
    if (canInsertActiveCloudShift()) {
      const add = event.target.closest?.('[data-day-action="add"], [data-empty-add]');
      if (add && (document.getElementById('dayDetail').contains(add) || document.getElementById('calendar').contains(add))) return;
      const control = event.target.closest?.('#startManual, #startDate, #finishManual, #manualChoices, #manualInsertionModes, #manualTimedFields, #addManualEntry, #manualNext, #manualBack, #startTime, #endTime, #exitManual, #cancelManual');
      if (control && manualRecoveryController?.cloudInsert.canUseInsertionControl(control.id)) return;
      if (event.type === 'keydown' && event.key === 'Tab' && event.target.closest?.('#manualPanel')) return;
    }
    if (event.type === 'keydown' && event.key === 'Tab' && event.target.closest?.('#manualPanel')
      && manualRecoveryController?.cloudInsert.canUseRecoveryControl('manualCloudOutcome')) return;
    const insertionRecovery = event.target.closest?.('#manualCloudOutcome, #manualBack, #exitManual, #cancelManual, #returnCalendarBtn, #startTime, #endTime, #manualDayEntries, #manualChoices, #manualTimedFields, #manualInsertionModes, #addManualEntry, #manualNext');
    if (insertionRecovery && manualRecoveryController?.cloudInsert.canUseRecoveryControl(insertionRecovery.id)) return;
    if (canEditActiveCloudShift()) {
      const edit = event.target.closest?.('[data-day-action="edit"]');
      if (edit && document.getElementById('dayDetail').contains(edit)) return;
      if (event.type === 'keydown' && event.key === 'Tab' && event.target.closest?.('#editPanel')) return;
      const editorControl = event.target.closest?.('#editStartTime, #editEndTime, #editChoices, #editTimedEntries, #editDate, #loadEdit, #backEdit, #cancelEdit, #returnAfterEdit, #saveEdit');
      if (editorControl && document.getElementById('editPanel').contains(editorControl)) return;
    }
    if (event.type === 'keydown' && event.key === 'Tab'
      && event.target.closest?.('#editPanel') && editRecoveryController?.cloudEdit.canUseRecoveryControl('editCloudOutcome')) return;
    const recovery = event.target.closest?.('#editCloudOutcome, #backEdit, #editStartTime, #editEndTime, #editChoices');
    if (recovery && editRecoveryController?.cloudEdit.canUseRecoveryControl(recovery.id)) return;
    const configControl=event.target.closest?.('#openConfig, #configPanel');
    if(configControl && state.canManageTypes===true)return;
    const deletionControl=event.target.closest?.('#deleteSelectedShift, #deleteCloudOutcome');
    if(deletionControl && state.canDeleteShift===true)return;
    const mutation = event.target.closest?.('[data-day-action], [data-empty-add], [data-calendar-action], [data-calendar-menu], #openConfig, #openShare, #createCalendarFromSettings, #downloadBackup, #restoreBackup, #restoreFile, #manualPanel, #editPanel, #configPanel');
    if (!mutation) return;
  }
  event.preventDefault();
  event.stopImmediatePropagation();
}

function blockInconsistentCalendarInterface() {
  calendarInterfaceBlocked = true;
  document.querySelector('.app').inert = true;
  disableAppControls();

  const status = document.getElementById('stateOperationStatus');
  status.textContent = 'Operazioni bloccate. Ricarica l’app per riprendere.';
  status.hidden = false;
}

async function offerCalendarReload(error, message = 'Il cambio di calendario è riuscito, ma l’aggiornamento dell’interfaccia non è stato completato.') {
  console.error('Aggiornamento dell’interfaccia del calendario non riuscito:', {
    calendarId: state.activeCalendarId, error
  });
  const shouldReload = await dialog.confirm({
    title: 'Ricarica l’app',
    message: `${message} Le operazioni sono bloccate. Ricarica l’app per riprendere.`,
    primaryText: 'Ricarica l’app',
    secondaryText: 'Resta qui'
  });
  if (shouldReload) window.location.reload();
}

function initializeTheme() {
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let preference = 'system';
  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') preference = savedTheme;
  } catch (error) {
    console.warn('Preferenza del tema non leggibile; verrà usato il tema di sistema.', error);
  }

  function applyTheme() {
    const isDark = preference === 'system' ? systemTheme.matches : preference === 'dark';
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').setAttribute('content', isDark ? '#15111b' : '#f6f1fa');
  }

  for (const mode of ['system', 'light', 'dark']) {
    const option = document.getElementById(`theme-${mode}`);
    option.checked = mode === preference;
    option.addEventListener('change', () => {
      if (!option.checked || calendarInterfaceBlocked || coordinator.busy) return;
      preference = mode;
      applyTheme();
      themeIndicator?.sync();
      try {
        localStorage.setItem(THEME_KEY, preference);
      } catch (error) {
        console.warn('Preferenza del tema non salvata; il tema resta applicato fino alla chiusura della pagina.', error);
      }
    });
  }
  systemTheme.addEventListener('change', () => {
    if (preference === 'system') applyTheme();
  });
  applyTheme();
  themeIndicator = createSelectionIndicator(document.getElementById('themeOptions'),
    ['system', 'light', 'dark'].map(mode => document.getElementById(`theme-${mode}`)));
}

function showPanel(panelId) {
  calendarViewMotion?.cancel();
  panelMotion?.cancel();
  if (panelId !== 'settingsPanel') backupUi?.leave();
  if (panelId !== 'settingsPanel') restoreUi?.leave();
  closeCalendarActions();
  document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
  document.getElementById(panelId).classList.add('active');
  const destination = { configPanel: 'openSettings', settingsPanel: 'openSettings' }[panelId] ?? 'openCalendar';
  for (const id of ['openCalendar', 'openSettings']) {
    document.getElementById(id).setAttribute('aria-current', id === destination ? 'page' : 'false');
  }
  themeIndicator?.sync({ animate: false });
  viewIndicator?.sync({ animate: false });
}

function initializeNavigation() {
  const nav = document.getElementById('mainNavigation');
  const toggle = document.getElementById('toggleNavigation');
  toggle.addEventListener('click', () => {
    if (calendarInterfaceBlocked || coordinator.busy || document.getElementById('appDialog').open) return;
    const expanded = nav.dataset.expanded !== 'true';
    nav.dataset.expanded = String(expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', expanded ? 'Comprimi navigazione' : 'Espandi navigazione');
  });

  const desktop = window.matchMedia('(min-width: 840px)');
  let toggleFocused = false;
  document.querySelector('.app').addEventListener('focusin', event => { toggleFocused = event.target === toggle; });
  desktop.addEventListener('change', () => {
    if (desktop.matches || !toggleFocused || calendarInterfaceBlocked || coordinator.busy
      || document.getElementById('appDialog').open) return;
    if (document.activeElement === toggle || document.activeElement === document.body) {
      nav.querySelector('[aria-current="page"]').focus();
    }
  });
  for (const id of ['toggleNavigation', 'openCalendar', 'openConfig', 'openSettings']) {
    document.getElementById(id).disabled = false;
  }
}

function syncCalendarPermissions() {
  applyCalendarPermissions(state, capturePersistenceContext(), document);
  document.getElementById('typesSettingsDescription').textContent = capturePersistenceContext()?.backend === 'supabase'
    ? 'Gestisci le tipologie del calendario cloud. Le versioni storiche restano protette.' : 'Gestisci le tipologie del calendario attivo.';
  manualRecoveryController?.cloudInsert.syncOutcome();
  editRecoveryController?.cloudEdit.syncOutcome();
  configRecoveryController?.cloudTypes?.sync();
  cloudCreateUi?.sync();
}

function showCalendar() {
  syncCalendarPermissions();
  showPanel('calendarPanel');
  renderCalendarView(state);
  const empty = capturePersistenceContext()?.backend === 'supabase' && !state.activeCalendarId;
  document.getElementById('cloudEmptyCalendar').hidden = !empty;
  document.getElementById('calendarContentCard').hidden = empty;
  document.getElementById('calendar').hidden = empty;
  document.getElementById('dayDetail').hidden = empty;
}

function activePanelId() {
  return [...document.querySelectorAll('.panel')].find(panel => panel.classList.contains('active'))?.id;
}

function initializeCalendarToolbarActions() {
  const toggle = document.getElementById('calendarActionsToggle');
  const slot = document.getElementById('calendarActionsSlot');
  const content = document.getElementById('calendarActionsContent');
  const sheet = document.getElementById('calendarActionsSheet');
  const share = document.getElementById('openShare');
  const mobile = window.matchMedia('(width < 600px)');
  const sheetMotion = createDaySheetMotion(sheet);
  let menuMotion = createMaterialMenuMotion(content);
  let opened = false;
  let pressedBackdrop = false;

  function close(restoreFocus = false, animate = true) {
    if (!opened) return;
    if (animate && !mobile.matches) menuMotion.close();
    else menuMotion.cancel();
    sheetMotion.cancel();
    opened = false;
    toggle.setAttribute('aria-expanded', 'false');
    content.hidden = true;
    if (sheet.open) sheet.close();
    if (restoreFocus && toggle.isConnected && !toggle.disabled && toggle.getClientRects().length) toggle.focus();
  }

  function arrange() {
    const shouldRestore = opened;
    close(false, false);
    menuMotion.destroy();
    menuMotion = createMaterialMenuMotion(content);
    (mobile.matches ? sheet : slot).appendChild(content);
    if (mobile.matches) toggle.setAttribute('aria-haspopup', 'dialog');
    else toggle.removeAttribute('aria-haspopup');
    if (shouldRestore && toggle.isConnected && !toggle.disabled && toggle.getClientRects().length) toggle.focus();
  }

  function dismiss() {
    if (mobile.matches) sheetMotion.dismiss(() => close(true, false));
    else close(true);
  }

  toggle.addEventListener('click', () => {
    if (calendarInterfaceBlocked || coordinator.busy || document.getElementById('appDialog').open) return;
    if (opened && !sheetMotion.closing) return dismiss();
    opened = true;
    content.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    if (mobile.matches && !sheet.open) sheet.showModal();
    if (mobile.matches) sheetMotion.open();
    else menuMotion.open();
    share.focus();
  });
  document.getElementById('calendarActionsClose').addEventListener('click', dismiss);
  share.addEventListener('click', () => close(true));
  sheet.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  sheet.addEventListener('close', () => { if (!sheet.open && opened) close(true, false); });
  function isBackdrop(event) {
    if (event.target !== sheet) return false;
    const rect = sheet.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom;
  }
  sheet.addEventListener('pointerdown', event => { pressedBackdrop = isBackdrop(event); });
  sheet.addEventListener('click', event => {
    const dismiss = pressedBackdrop && isBackdrop(event);
    pressedBackdrop = false;
    if (dismiss) sheetMotion.dismiss(() => close(true, false));
  });
  document.addEventListener('click', event => {
    if (opened && !mobile.matches && !slot.contains(event.target)) close(content.contains(document.activeElement));
  });
  document.addEventListener('keydown', event => {
    if (opened && !mobile.matches && event.key === 'Escape') {
      event.preventDefault();
      close(true);
    }
  });
  mobile.addEventListener('change', arrange);
  arrange();
  toggle.disabled = false;
}

function focusCalendarOrigin({ date, action, shiftId } = {}) {
  if (calendarInterfaceBlocked || document.getElementById('appDialog').open) return;
  const detail = document.getElementById('dayDetail');
  const commands = [...detail.querySelectorAll('[data-day-action]')].filter(button =>
    button.dataset.date === date && button.dataset.dayAction === action && button.dataset.shiftId === shiftId);
  const days = [...document.getElementById('calendar').querySelectorAll('[data-calendar-date]')];
  const day = days.find(button => button.dataset.calendarDate === date)
    ?? days.find(button => button.dataset.calendarDate === state.selectedKey);
  const target = commands.length === 1 && commands[0].getClientRects().length
    ? commands[0] : day ?? document.getElementById('openCalendar');
  target.focus();
}

function registerPanelTransitions(panels) {
  const calendarPanel = 'calendarPanel';
  panelMotion = createFadeThroughTransition(document.getElementById('panelMotionViewport'));
  const mainPanels = new Set([calendarPanel, 'configPanel', 'settingsPanel']);
  const detail = document.getElementById('dayDetail');
  let manualOrigin;

  const canStart = () => !calendarInterfaceBlocked && !coordinator.busy
    && !document.getElementById('appDialog').open;

  function bind(controlId, to, requiredFrom) {
    const control = document.getElementById(controlId);
    control.addEventListener('click', () => move(control, to, requiredFrom));
  }

  async function move(control, to, requiredFrom, origin) {
    if (to === 'manualPanel' && !canMutateCalendar() && !canInsertActiveCloudShift()) return;
    if (to==='editPanel' && !canMutateCalendar()) return;
    if (to==='configPanel' && !canMutateCalendar() && state.canManageTypes!==true)return;
    const from = activePanelId();
    const cloudReturnContext = from === 'manualPanel' && capturePersistenceContext()?.backend === 'supabase'
      ? capturePersistenceContext() : null;
    const currentOrigin = () => !origin || ((detail.contains(control)
      || (control.dataset.emptyAdd !== undefined && document.getElementById('calendar').contains(control)))
      && state.selectedKey === origin.date);
    if (!canStart() || !from || from === to || (requiredFrom && from !== requiredFrom) || !currentOrigin()) return;

    if (from === 'settingsPanel') restoreUi?.cancelMotion();
    calendarViewMotion?.cancel();
    themeIndicator?.sync({ animate: false });
    viewIndicator?.sync({ animate: false });
    const motionTicket = mainPanels.has(from) && mainPanels.has(to)
      ? panelMotion.prepare(document.getElementById(from)) : null;
    try {
      const transition = await stateOperationCoordinator.run(async () => {
        if (from === 'settingsPanel' && cloudCreateUi && !await cloudCreateUi.confirmExit({ keep: true })) return false;
        const leaving = panels[from]?.controller;
        const entering = panels[to]?.controller;
        const enteringHasDraft = entering?.hasPendingChanges();
        const cloudRecovery = leaving?.cloudInsert ?? leaving?.cloudEdit ?? leaving?.cloudTypes;
        const cloudDraftLeaving = cloudRecovery?.needsExitConfirmation();
        if (cloudDraftLeaving && !await cloudRecovery.confirmExit()) return false;
        if ((!cloudDraftLeaving && leaving?.hasPendingChanges()) || enteringHasDraft) {
          const confirmed = await confirmDiscardChanges({
            title: 'Uscire senza salvare?', primaryText: 'Scarta e continua'
          });
          if (!confirmed || calendarInterfaceBlocked || activePanelId() !== from || !currentOrigin()) return false;
        }

        if (cloudReturnContext && (!isPersistenceContextCurrent(cloudReturnContext) || activePanelId() !== from)) return false;
        // Reset also invalidates callbacks from the outgoing flow on the same calendar.
        if (leaving?.resetTransientState() === false) return false;
        if (enteringHasDraft && entering.resetTransientState() === false) return false;
        if (entering) {
          entering.open();
        }
        if (to === 'manualPanel') manualOrigin = origin;
        if (to === calendarPanel) {
          showCalendar();
        } else {
          showPanel(to);
        }
        return true;
      });

      if (!transition.started || calendarInterfaceBlocked || document.getElementById('appDialog').open) return;
      if (cloudReturnContext && !isPersistenceContextCurrent(cloudReturnContext)) return;
      if (transition.result && activePanelId() === to) {
        // The operation status/disabled controls have now been restored. Motion
        // never extends the coordinator lock or observes its temporary layout.
        panelMotion.play(motionTicket, document.getElementById(to));
        if (to === calendarPanel && from === 'editPanel') {
          focusCalendarOrigin(editingOrigin);
          editingOrigin = undefined;
          return;
        }
        if (to === calendarPanel && from === 'manualPanel') {
          focusCalendarOrigin(manualOrigin);
          manualOrigin = undefined;
          return;
        }
        if (to === 'settingsPanel' && from === 'configPanel' && control.id === 'cancelConfig') {
          const opener = document.getElementById('openConfig');
          if (!opener.hidden && !opener.disabled && opener.getClientRects().length) opener.focus();
          return;
        }
        const focusId = to === 'configPanel' ? (state.shiftTypes.length ? 'configTitle' : 'typeCode')
          : panels[to]?.focusId ?? (to === 'settingsPanel' ? 'settingsTitle'
          : requiredFrom ? panels[from].openId : 'openCalendar');
        document.getElementById(focusId).focus();
      } else if (activePanelId() === from && control.isConnected && !control.disabled) {
        control.focus();
      }
    } catch (error) {
      console.error('Cambio di pannello non completato:', error);
    } finally {
      panelMotion.discard(motionTicket);
    }
  }

  for (const [panelId, { openId, exitIds }] of Object.entries(panels)) {
    if (openId) bind(openId, panelId, panelId === 'configPanel' ? undefined : calendarPanel);
    for (const exitId of exitIds) bind(exitId, panelId === 'configPanel' ? 'settingsPanel' : calendarPanel, panelId);
  }
  bind('openCalendar', calendarPanel);
  bind('openSettings', 'settingsPanel');

  detail.addEventListener('click', event => {
    const control = event.target;
    const { dayAction, date, shiftId } = control.dataset ?? {};
    if (control.disabled || !detail.contains(control)) return;
    if (dayAction === 'add') return move(control, 'manualPanel', calendarPanel, { date, action: 'add' });
    if (dayAction === 'edit') return openShiftFromCalendar(date, shiftId, control);
  });

  document.getElementById('calendar').addEventListener('click', event => {
    const control = event.target;
    if (control.dataset?.emptyAdd !== undefined && !control.disabled) {
      return move(control, 'manualPanel', calendarPanel, { date: state.selectedKey, action: 'add' });
    }
  });

  return async (date, shiftId, control) => {
    const calendarId = state.activeCalendarId;
    const captured = capturePersistenceContext();
    const canOpen = () => !calendarInterfaceBlocked && activePanelId() === calendarPanel
      && isPersistenceContextCurrent(captured) && (canMutateCalendar() || canEditActiveCloudShift())
      && state.activeCalendarId === calendarId && state.selectedKey === date
      && (!control || detail.contains(control));
    if (!canStart() || !canOpen()) return false;
    try {
      const opened = await panels.editPanel.controller.openForShift(date, shiftId, {
        canOpen,
        onOpen: () => {
          editingOrigin = { date, action: 'edit', shiftId };
          showPanel('editPanel');
        }
      });
      if (!opened && control && canOpen() && canStart() && !control.disabled) control.focus();
      return opened;
    } catch (error) {
      console.error('Apertura del turno non completata:', error);
      return false;
    }
  };
}

function closeCalendarActions(restoreFocus = false) {
  if (!calendarActions) return;
  if (calendarActions.close) {
    const active = calendarActions; calendarActions = undefined; active.close(restoreFocus); return;
  }
  const { toggle, menu, motion } = calendarActions;
  calendarActions = undefined;
  toggle.setAttribute('aria-expanded', 'false');
  motion?.close();
  menu.hidden = true;
  if (restoreFocus) toggle.focus();
}

function renderCalendarManagement(calendars) {
  const list = document.getElementById('calendarManagementList');
  if (!list) return;
  closeCalendarActions();
  const rows = calendars.map((calendar, index) => {
    const row = document.createElement('div');
    row.className = 'calendar-management-row';
    row.dataset.calendarId = calendar.id;
    const name = document.createElement('span');
    name.className = 'calendar-management-name';
    name.textContent = calendar.name;
    if (calendar.ownerId && calendar.ownerId !== capturePersistenceContext()?.userId) {
      name.textContent += ` — ${calendar.ownerDisplayName || calendar.ownerId}`;
    }
    const calendarLabel = name.textContent;
    const action = document.createElement('span');
    let openCalendarButton;
    if (calendar.id === state.activeCalendarId) {
      action.className = 'calendar-management-current';
      action.textContent = 'Attivo';
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'outline-btn';
      button.textContent = 'Apri';
      button.dataset.calendarId = calendar.id;
      button.setAttribute('aria-label', `Apri calendario ${calendarLabel}`);
      openCalendarButton = button;
    }
    const localActions = capturePersistenceContext()?.canWrite === true;
    const ownedCloud = !localActions && calendar.role === 'owner'
      && calendar.ownerId === capturePersistenceContext()?.userId;
    const actions = document.createElement('div');
    actions.className = 'calendar-actions';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'outline-btn calendar-actions-toggle';
    toggle.textContent = '⋮';
    toggle.dataset.calendarMenu = calendar.id;
    toggle.setAttribute('aria-label', `Azioni calendario ${calendarLabel}`);
    toggle.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.id = `calendar-actions-${index}`;
    menu.className = 'calendar-actions-menu';
    const menuMotion = createMaterialMenuMotion(menu);
    const heading = document.createElement('p'); heading.className = 'calendar-actions-help'; heading.textContent = calendarLabel;
    menu.append(heading);
    if (openCalendarButton) menu.append(openCalendarButton);
    menu.hidden = true;
    toggle.setAttribute('aria-controls', menu.id);
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'outline-btn';
    rename.textContent = 'Rinomina';
    rename.dataset.calendarId = calendar.id;
    rename.dataset.calendarAction = 'rename';
    rename.disabled = (!localActions && !ownedCloud) || (ownedCloud && state.calendarActionsPending === true);
    if (ownedCloud) { rename.dataset.cloudCalendarAction = 'rename'; rename.dataset.cloudActionReady = 'true'; }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'danger-btn';
    remove.textContent = 'Elimina';
    remove.dataset.calendarId = calendar.id;
    remove.dataset.calendarAction = 'delete';
    remove.disabled = !localActions || calendars.length === 1;
    if (ownedCloud) { remove.dataset.cloudCalendarAction = 'delete'; remove.dataset.cloudActionReady = 'false'; }
    menu.append(rename, remove);
    if (remove.disabled) {
      const help = document.createElement('p');
      help.id = `calendar-delete-help-${index}`;
      help.className = 'calendar-actions-help';
      help.textContent = localActions ? 'L’ultimo calendario non può essere eliminato.'
        : ownedCloud ? 'Eliminazione disponibile solo dopo verifica della capability del server.' : 'Solo il proprietario può rinominare o eliminare il calendario.';
      remove.setAttribute('aria-describedby', help.id);
      toggle.setAttribute('aria-describedby', help.id);
      menu.append(help);
    }
    const mobile = window.matchMedia('(width < 600px)');
    const sheet = document.createElement('dialog'); sheet.className = 'calendar-toolbar-sheet catalog-actions-sheet';
    sheet.id = `calendar-action-sheet-${index}`;
    sheet.setAttribute('aria-label', `Azioni calendario ${calendarLabel}`);
    const sheetMotion = createDaySheetMotion(sheet);
    const closeMenu = document.createElement('button'); closeMenu.type = 'button'; closeMenu.className = 'secondary-btn'; closeMenu.textContent = 'Chiudi';
    menu.append(closeMenu);
    const resize = () => closeCalendarActions(true);
    const closeSurface = restore => {
      mobile.removeEventListener?.('change', resize);
      sheetMotion.cancel();
      if (sheet.open) sheet.close();
      else menuMotion.close();
      toggle.setAttribute('aria-expanded', 'false'); menu.hidden = true;
      if (restore && toggle.isConnected && !toggle.disabled && toggle.getClientRects().length) toggle.focus();
    };
    const dismiss = () => mobile.matches ? sheetMotion.dismiss(() => closeCalendarActions(true)) : closeCalendarActions(true);
    closeMenu.addEventListener('click', dismiss);
    sheet.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
    sheet.addEventListener('close', () => { if (!sheet.open && calendarActions?.toggle === toggle) closeCalendarActions(true); });
    const onBackdrop = event => {
      if (event.target !== sheet) return false;
      const rect = sheet.getBoundingClientRect();
      return event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom;
    };
    let pressedBackdrop = false;
    sheet.addEventListener('pointerdown', event => { pressedBackdrop = onBackdrop(event); });
    sheet.addEventListener('click', event => { const pressed = pressedBackdrop; pressedBackdrop = false; if (pressed && onBackdrop(event)) dismiss(); });
    menu.addEventListener('keydown', event => {
      const controls = [openCalendarButton, rename, remove, closeMenu].filter(control => control && !control.disabled);
      const index = controls.indexOf(document.activeElement);
      if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + controls.length) % controls.length;
        controls[next]?.focus();
      }
    });
    toggle.addEventListener('click', () => {
      if (calendarInterfaceBlocked || coordinator.busy || document.getElementById('appDialog').open) return;
      const alreadyOpen = calendarActions?.toggle === toggle;
      closeCalendarActions();
      if (alreadyOpen) return;
      calendarActions = { toggle, menu, motion: menuMotion, container: actions, close: closeSurface, sheet };
      toggle.setAttribute('aria-expanded', 'true');
      if (mobile.matches) toggle.setAttribute('aria-haspopup', 'dialog');
      else toggle.removeAttribute('aria-haspopup');
      toggle.setAttribute('aria-controls', mobile.matches ? sheet.id : menu.id);
      menu.hidden = false;
      mobile.addEventListener?.('change', resize);
      if (mobile.matches) { menu.classList.add('calendar-toolbar-menu'); sheet.appendChild(menu); sheet.showModal(); sheetMotion.open(); }
      else { menu.classList.remove('calendar-toolbar-menu'); actions.appendChild(menu); menuMotion.open(); }
      if (ownedCloud) {
        const origin = capturePersistenceContext();
        void applicationCloud.calendarActionCapabilities().then(capability => {
          if (!isPersistenceContextCurrent(origin) || calendarActions?.toggle !== toggle || !toggle.isConnected) return;
          rename.dataset.cloudActionReady = String(capability?.ok === true && capability.rename === true);
          rename.disabled = rename.dataset.cloudActionReady !== 'true' || state.calendarActionsPending === true;
          remove.dataset.cloudActionReady = String(capability?.ok === true && capability.delete === true);
          remove.disabled = remove.dataset.cloudActionReady !== 'true' || state.calendarActionsPending === true;
          if (!remove.disabled) helpForCapability();
          if (rename.disabled && document.activeElement === rename) (openCalendarButton ?? closeMenu).focus();
        });
      }
      (openCalendarButton ?? (!rename.disabled ? rename : closeMenu)).focus();
    });
    actions.append(toggle, menu, sheet);
    function helpForCapability() {
      const help = document.getElementById(`calendar-delete-help-${index}`);
      if (help) help.textContent = 'Eliminazione definitiva del calendario e dei suoi contenuti, anche se è l’ultimo.';
    }
    row.append(name, action, actions);
    return row;
  });
  if (!rows.length && capturePersistenceContext()?.backend === 'supabase') {
    const empty = document.createElement('p');
    empty.textContent = 'Nessun calendario disponibile per questo account.';
    list.replaceChildren(empty);
  } else list.replaceChildren(...rows);
}

function confirmDiscardChanges({ title, primaryText }) {
  return dialog.confirm({
    title,
    message: 'Hai modifiche non salvate che andranno perse.',
    secondaryText: 'Resta qui',
    primaryText
  });
}

async function confirmPendingCalendarChange(controllers, options) {
  if (cloudCreateUi && !await (options?.skipCalendarActions ? cloudCreateUi.confirmCreationExit() : cloudCreateUi.confirmExit())) return false;
  const approvedCloudDrafts = new Set();
  for (const controller of controllers) {
    const recovery = controller.cloudInsert ?? controller.cloudEdit ?? controller.cloudTypes;
    if (recovery?.needsExitConfirmation()) {
      if (!await recovery.confirmExit()) return false;
      approvedCloudDrafts.add(controller);
    }
  }
  if (!controllers.some(controller => !approvedCloudDrafts.has(controller) && controller.hasPendingChanges())) return true;
  return confirmDiscardChanges(options);
}

async function activateCalendar(calendarId, calendars, controllers) {
  try {
    if (capturePersistenceContext()?.backend === 'supabase') {
      await activateCloudCalendar({ state, catalog: calendars, boundary: applicationPersistence, calendarId });
    } else await switchActiveCalendar(state, calendarId);
  } catch (error) {
    return { loadError: error };
  }
  return finishCalendarActivation(calendars, controllers);
}

async function finishCalendarActivation(calendars, controllers) {
  try {
    controllers.forEach(controller => controller.resetTransientState());
    editingOrigin = undefined;
    const active = calendars.find(calendar => calendar.id === state.activeCalendarId);
    if (active) active.name = state.activeCalendarName;
    else if (calendars.length !== 0 || state.activeCalendarId) throw new Error('Calendario attivo assente dal catalogo.');
    document.getElementById('activeCalendarName').textContent = state.activeCalendarName || 'Nessun calendario';
    renderCalendarManagement(calendars);
    showCalendar();
  } catch (error) {
    blockInconsistentCalendarInterface();
    return { interfaceError: error };
  }

  await rememberActiveCalendar();
  return { activated: true };
}

async function rememberActiveCalendar() {
  const captured = capturePersistenceContext();
  const calendarId = state.activeCalendarId;
  if (captured?.backend !== 'local' || !calendarId) return;
  try {
    const { saveLastActiveCalendarId } = await loadCalendarPreferences();
    if (!isPersistenceContextCurrent(captured) || state.activeCalendarId !== calendarId) return;
    const result = saveLastActiveCalendarId(calendarId);
    if (!result.ok) throw result.error;
  } catch (error) {
    console.warn('Ultimo calendario attivo non memorizzato:', error);
  }
}

async function recoverDeletedCalendar({ operation = 'manual', isCurrent }, calendars, controllers) {
  if (!isCurrent()) return;
  const deletedId = state.activeCalendarId;
  const current = () => isCurrent() && state.activeCalendarId === deletedId;
  const unsavedMessage = {
    manual: 'I turni che stavi inserendo non sono stati salvati.',
    edit: 'La modifica del turno non è stata salvata.',
    delete: 'La richiesta di eliminazione del turno non è stata applicata.',
    types: 'La modifica alle tipologie non è stata salvata.'
  }[operation];

  const recovery = await stateOperationCoordinator.run(async () => {
    if (!current()) return;
    const proceed = await dialog.confirm({
      title: 'Calendario non più disponibile',
      message: `Questo calendario è stato eliminato da un’altra scheda. ${unsavedMessage}`,
      primaryText: 'Vai ai calendari', secondaryText: 'Resta qui'
    });
    if (!proceed || !current()) return;
    const discard = await confirmDiscardChanges({ title: 'Scartare le modifiche non salvate?', primaryText: 'Scarta e apri un calendario' });
    if (!discard || !current()) return;

    let snapshot;
    let catalog;
    try {
      const available = await persistence.listCalendars();
      const candidate = available.find(calendar => calendar.id !== deletedId);
      if (!candidate) throw new Error('Nessun altro calendario disponibile.');
      snapshot = await loadValidatedCalendarSnapshot(candidate.id);
      catalog = await persistence.listCalendars();
      const latest = catalog.find(calendar => calendar.id === candidate.id);
      if (!latest || latest.revision !== snapshot.revision) {
        throw new Error('Il calendario da aprire è cambiato o non è più disponibile.');
      }
    } catch (error) {
      return { loadError: error };
    }
    if (!current()) return;

    installCalendarSnapshot(state, snapshot);
    calendars.splice(0, calendars.length, ...catalog);
    return finishCalendarActivation(calendars, controllers);
  });

  const result = recovery.result;
  if (result?.loadError && current()) {
    await dialog.error({
      title: 'Calendario non caricato',
      message: 'Impossibile aprire un altro calendario. Le modifiche non salvate sono ancora disponibili; puoi riprovare.'
    });
  } else if (result?.interfaceError) {
    await offerCalendarReload(result.interfaceError);
  } else if (result?.activated) {
    document.getElementById('createCalendarFromSettings').disabled = false;
    if (!document.getElementById('appDialog').open) document.getElementById('activeCalendarName').focus();
  }
}

async function deleteCalendarFromSettings(calendarId, calendars, controllers, list) {
  if (!canMutateCalendar()) return;
  const isActive = state.activeCalendarId === calendarId;
  const operation = await stateOperationCoordinator.run(async () => {
    const catalog = await persistence.listCalendars();
    const target = catalog.find(calendar => calendar.id === calendarId);
    if (!target) return { error: new Error('Il calendario non è più disponibile.') };
    const next = catalog.find(calendar => calendar.id !== calendarId);
    if (!next) return { error: new Error('L’ultimo calendario non può essere eliminato.') };
    const revision = isActive ? state.calendarRevision : target.revision;
    const pending = controllers.some(controller => controller.hasPendingChanges());
    const draftWarning = pending ? (isActive ? ' Le modifiche non salvate andranno perse.'
      : ' Le modifiche non salvate al calendario attivo saranno conservate.') : '';
    const confirmed = await dialog.danger({
      title: 'Eliminare il calendario?', primaryText: 'Elimina calendario',
      message: `«${target.name}» e tutti i turni e le tipologie associati verranno eliminati definitivamente.${draftWarning}`
    });
    if (!confirmed) return;

    let snapshot;
    if (isActive) {
      try {
        snapshot = await loadValidatedCalendarSnapshot(next.id);
      } catch (error) {
        return { error: new Error(`Impossibile caricare il calendario sostitutivo. ${error.message}`) };
      }
    }
    const options = snapshot ? { replacement: { id: snapshot.calendar.id, expectedRevision: snapshot.revision } } : {};
    const result = await persistence.deleteCalendar(calendarId, revision, options);
    if (!result.ok) return result;

    try {
      if (snapshot) {
        installCalendarSnapshot(state, snapshot);
        const remaining = catalog.filter(calendar => calendar.id !== calendarId)
          .map(calendar => calendar.id === snapshot.calendar.id ? snapshot.calendar : calendar);
        calendars.splice(0, calendars.length, ...remaining);
        const activation = await finishCalendarActivation(calendars, controllers);
        if (activation.interfaceError) await rememberActiveCalendar();
        return activation;
      }
      calendars.splice(calendars.findIndex(calendar => calendar.id === calendarId), 1);
      renderCalendarManagement(calendars);
      return result;
    } catch (error) {
      blockInconsistentCalendarInterface();
      return { interfaceError: error };
    }
  });

  const result = operation.result;
  if (result?.interfaceError) {
    await offerCalendarReload(result.interfaceError, 'Il calendario è stato eliminato, ma l’aggiornamento dell’interfaccia non è stato completato.');
    return;
  }
  if (result?.error) await dialog.error({ title: 'Calendario non eliminato', message: result.error.message });
  if (!operation.started || calendarInterfaceBlocked || coordinator.busy || document.getElementById('appDialog').open) return;
  if (result?.activated) {
    document.getElementById('activeCalendarName').focus();
  } else if (activePanelId() === 'settingsPanel') {
    const buttons = [...list.querySelectorAll('[data-calendar-menu]')];
    const target = buttons.find(button => button.dataset.calendarMenu === (result?.ok ? state.activeCalendarId : calendarId));
    (target ?? document.getElementById('createCalendarFromSettings')).focus();
  }
}

async function changeActiveCalendar(calendarId, button, calendars, controllers) {
  if (calendarInterfaceBlocked) return;
  const originalCalendarId = state.activeCalendarId;
  if (calendarId === originalCalendarId) return;

  if (!calendarId) {
    await dialog.warning({ title: 'Calendario non disponibile', message: 'Seleziona un calendario dall’elenco.' });
    return;
  }

  const operation = await stateOperationCoordinator.run(async () => {
    const confirmed = await confirmPendingCalendarChange(controllers, {
      title: 'Vuoi cambiare calendario?', primaryText: 'Cambia calendario'
    });
    if (!confirmed) return { cancelled: true };
    return activateCalendar(calendarId, calendars, controllers);
  });

  if (!operation.started) {
    await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento dell’operazione prima di cambiare calendario.' });
  } else if (operation.result?.cancelled) {
    // The dialog closes before the coordinator re-enables its opener.
    if (!calendarInterfaceBlocked && !coordinator.busy && state.activeCalendarId === originalCalendarId
      && !document.getElementById('appDialog').open && button.isConnected && !button.disabled
      && button.getClientRects().length > 0 && getComputedStyle(button).visibility === 'visible') {
      button.focus();
    }
  } else if (operation.result && 'interfaceError' in operation.result) {
    await offerCalendarReload(operation.result.interfaceError);
  } else if (operation.result && 'loadError' in operation.result) {
    const { loadError } = operation.result;
    await dialog.error({
      title: 'Calendario non caricato',
      message: `Il calendario attivo è rimasto invariato. ${loadError?.message || String(loadError)}`
    });
  } else if (operation.result?.activated) {
    document.getElementById('activeCalendarName').focus();
  }
}

function promptCalendarName(feedback, options) {
  return dialog.prompt({ ...options, initialValue: feedback?.name ?? options?.initialValue, errorMessage: feedback?.message });
}

function updateRenamedCalendar(calendar, calendars) {
  Object.assign(calendars.find(record => record.id === calendar.id), calendar);
  if (state.activeCalendarId === calendar.id) {
    state.activeCalendarName = calendar.name;
    state.calendarRevision = calendar.revision;
    document.getElementById('activeCalendarName').textContent = calendar.name;
  }
  renderCalendarManagement(calendars);
}

async function renameCalendarFromSettings(calendarId, calendars, list) {
  if (!canMutateCalendar()) return;
  const isActive = state.activeCalendarId === calendarId;
  const transaction = await stateOperationCoordinator.run(async () => {
    const catalogEntry = (await persistence.listCalendars()).find(calendar => calendar.id === calendarId);
    if (!catalogEntry) return { error: new Error('Il calendario non è più disponibile.') };
    const revision = isActive ? state.calendarRevision : catalogEntry.revision;
    const options = { title: 'Rinomina calendario', primaryText: 'Salva nome', initialValue: catalogEntry.name };
    let feedback;
    while (true) {
      const name = await promptCalendarName(feedback, options);
      if (name === null) return;
      if (isActive && state.calendarConflict?.calendarId === calendarId) return { conflict: true };
      const result = await persistence.renameCalendar(calendarId, name, revision);
      const code = result.error?.code;
      if (code === 'duplicate-calendar-name' || code === 'invalid-calendar-name') {
        feedback = { name, message: result.error.message };
        continue;
      }
      if (isActive && result.conflict) state.calendarConflict = { calendarId, expectedRevision: revision };
      if (result.ok) updateRenamedCalendar(result.calendar, calendars);
      return result;
    }
  });

  const result = transaction.result;
  if (result?.conflict && isActive) {
    await recoverActiveCalendarConflict({
      operation: 'rename',
      isCurrent: () => !calendarInterfaceBlocked && state.activeCalendarId === calendarId && activePanelId() === 'settingsPanel',
      onReload: snapshot => updateRenamedCalendar(snapshot.calendar, calendars)
    });
  } else if (result?.conflict || result?.error) {
    await dialog.error({
      title: 'Calendario non rinominato',
      message: result.conflict ? 'Il calendario è stato aggiornato da un’altra sessione. Riapri Rinomina per riprovare.' : result.error.message
    });
  }
  if (!calendarInterfaceBlocked && activePanelId() === 'settingsPanel' && !document.getElementById('appDialog').open) {
    [...list.querySelectorAll('[data-calendar-menu]')].find(button => button.dataset.calendarMenu === calendarId)?.focus();
  }
}

async function createAndActivateCalendar(calendars, controllers) {
  let feedback;
  let confirmed = false;
  while (true) {
    const name = await promptCalendarName(feedback);
    if (name === null) return;

    if (!confirmed) {
      confirmed = await confirmPendingCalendarChange(controllers, {
        title: 'Vuoi creare e aprire il nuovo calendario?', primaryText: 'Crea e apri'
      });
      if (!confirmed) return;
    }

    // The prompt is closed before writing. Esc cannot cancel a transaction already in progress.
    const result = await persistence.createCalendar({ name, shifts: {}, shiftTypes: createDefaultShiftTypes() });
    if (result.ok) {
      const { calendar } = result;
      calendars.push(calendar);
      const activation = await activateCalendar(calendar.id, calendars, controllers);
      if ('loadError' in activation) renderCalendarManagement(calendars);
      return activation;
    }

    feedback = {
      name,
      message: result.error?.code === 'duplicate-calendar-name'
        ? 'Esiste già un calendario con questo nome'
        : 'Non è stato possibile creare il calendario. Riprova.'
    };
  }
}

async function createNewCalendar(button, calendars, controllers) {
  if (!canMutateCalendar()) return;
  if (calendarInterfaceBlocked || coordinator.busy) return;

  let focusTarget = button;
  try {
    const operation = await stateOperationCoordinator.run(() => createAndActivateCalendar(calendars, controllers));
    if (!operation.started) return;
    const { result } = operation;
    if (result?.activated) {
      focusTarget = document.getElementById('activeCalendarName');
    } else if (result && 'interfaceError' in result) {
      await offerCalendarReload(result.interfaceError);
    } else if (result && 'loadError' in result) {
      await dialog.error({
        title: 'Calendario creato. Non è stato possibile aprirlo',
      message: 'Il calendario precedente è ancora attivo. Puoi aprire il nuovo calendario dalle Impostazioni.'
      });
    }
  } finally {
    if (!calendarInterfaceBlocked && !focusTarget.disabled) focusTarget.focus();
  }
}

async function loadCalendarCatalog() {
  try {
    const calendars = await persistence.listCalendars();
    const selected = calendars.find(calendar => calendar.id === state.activeCalendarId);
    if (!selected && calendars.length === 0 && capturePersistenceContext()?.backend === 'supabase' && !state.activeCalendarId) {
      state.activeCalendarName = '';
      document.getElementById('activeCalendarName').textContent = 'Nessun calendario';
      renderCalendarManagement(calendars);
      return calendars;
    }
    if (!selected) {
      await dialog.warning({ title: 'Calendario non disponibile', message: 'Il calendario attivo non compare più nel catalogo. Il cambio è sospeso.' });
      return;
    }
    state.activeCalendarName = selected.name;
    document.getElementById('activeCalendarName').textContent = selected.name;
    renderCalendarManagement(calendars);
    return calendars;
  } catch (error) {
    await dialog.error({
      title: 'Elenco calendari non caricato',
      message: `Il calendario attivo resta disponibile. ${error?.message || String(error)}`
    });
    return;
  }

}

async function recoverActiveCalendarConflict({ operation = 'manual', isCurrent, onReload, onMissing }) {
  if (calendarInterfaceBlocked || !isCurrent()) return false;
  const context = operation === 'rename'
    ? {
      message: 'Il calendario è stato aggiornato da un’altra sessione. Il nome non è stato modificato. Vuoi caricare la versione più recente?',
      success: 'Il calendario è aggiornato. Riapri Rinomina se vuoi cambiare il nome.',
      failure: 'Il nome precedente resta visibile. Puoi riprovare.'
    }
    : operation === 'edit'
    ? {
      message: 'Il calendario è stato modificato da un\'altra sessione. La modifica del turno non è stata salvata, ma i valori proposti restano nel pannello. Carica la versione più recente per confrontarli e decidere come continuare.',
      success: 'La versione aggiornata è stata caricata. La modifica proposta non è stata applicata: controlla il turno e salva di nuovo soltanto se lo desideri.',
      failure: 'Non è stato possibile caricare la versione più recente. I valori proposti per la modifica sono ancora nel pannello; puoi riprovare.'
    }
    : operation === 'delete'
      ? {
        message: 'Il calendario è stato modificato da un\'altra sessione. Il turno non è stato eliminato. Carica la versione più recente per verificare il turno e decidere se eliminarlo ancora.',
        success: 'La versione aggiornata è stata caricata. Nessun turno è stato eliminato: verifica la voce e avvia una nuova eliminazione se necessario.',
        failure: 'Non è stato possibile caricare la versione più recente. Il turno che intendevi eliminare non è stato modificato; puoi riprovare.'
      }
      : operation === 'types'
        ? {
          message: 'Il calendario è stato modificato da un\'altra sessione. L’operazione sulle tipologie non è stata salvata. I valori del modulo e la tua intenzione restano disponibili. Carica la versione più recente per verificarli e decidere come continuare.',
          success: 'La versione aggiornata è stata caricata. L’operazione sulle tipologie non è stata applicata: verifica lo stato aggiornato e riprova soltanto con una nuova azione esplicita.',
          failure: 'Non è stato possibile caricare la versione più recente. I valori inseriti nel modulo e l’operazione sulle tipologie restano disponibili; puoi riprovare.'
        }
      : {
        message: 'Il calendario è stato modificato da un\'altra sessione. I turni che stai inserendo non sono stati salvati, ma le tue modifiche sono ancora disponibili. Carica la versione più recente del calendario per verificare i tuoi turni e continuare.',
        success: 'La versione aggiornata del calendario è stata caricata. I turni che stai inserendo non sono stati applicati: riesaminali prima di salvarli.',
        failure: 'Non è stato possibile caricare la versione più recente. I turni inseriti sono ancora disponibili; puoi riprovare.'
      };
  const shouldReload = await dialog.confirm({
    title: 'Il calendario è stato aggiornato',
    message: context.message,
    primaryText: 'Carica la versione più recente',
    secondaryText: 'Resta qui'
  });
  if (!shouldReload || !isCurrent()) return false;

  let reloadOperation;
  try {
    reloadOperation = await stateOperationCoordinator.run(async () => {
      if (!isCurrent()) return false;
      const snapshot = await reloadActiveCalendarState(state);
      onReload?.(snapshot);
      return true;
    });
  } catch (error) {
    if (error?.code === 'calendar-not-found' && onMissing) return onMissing();
    await dialog.error({
      title: 'Calendario non ricaricato',
      message: `${context.failure} ${error?.message || String(error)}`
    });
    return false;
  }

  if (!reloadOperation.started) {
    await dialog.warning({
      title: 'Operazione in corso',
      message: 'Attendi il completamento dell’altra operazione prima di ricaricare il calendario.'
    });
    return false;
  }

  if (!reloadOperation.result || !isCurrent()) return false;
  renderCalendarView(state);
  await dialog.success({
    title: 'Versione più recente caricata',
    message: context.success
  });
  return isCurrent();
}

function disableAppControls() {
  document.querySelectorAll('.app button, .app input, .app select').forEach(control => {
    control.disabled = true;
  });
}

async function blockApp(message) {
  disableAppControls();
  const detail = document.getElementById('dayDetail');
  if (detail) detail.textContent = message;
  await dialog.error({ title: 'Operazioni bloccate', message });
}

function describeAnomalies(anomalies) {
  const details = anomalies.slice(0, 10).map(item => {
    const location = item.date
      ? `${item.date}${item.index === null ? '' : `, voce ${item.index + 1}`}`
      : 'Mappa turni';
    return `• ${location}: ${item.reason}`;
  });
  const remaining = anomalies.length - details.length;
  if (remaining > 0) details.push(`… e altre ${remaining} anomalie.`);
  return `La verifica dei turni del calendario attivo ha rilevato ${anomalies.length} anomalie. Nessun turno è stato modificato. Le operazioni sono state bloccate per proteggere i dati.\n\n${details.join('\n')}`;
}

function loadCalendarPreferences() {
  // The preference module is outside the current PWA precache.
  const moduleUrl = new URL('./services/calendar-preferences.js', import.meta.url);
  return import(moduleUrl.href);
}

async function loadStartupCalendar() {
  const calendars = await persistence.listCalendars();
  let preferredId;
  try {
    const { readLastActiveCalendarId } = await loadCalendarPreferences();
    preferredId = readLastActiveCalendarId();
    if (preferredId && calendars.some(calendar => calendar.id === preferredId)) {
      return await switchActiveCalendar(state, preferredId);
    }
  } catch (error) {
    const fallback = calendars.find(calendar => calendar.id === 'local-default') ?? calendars[0];
    // The usual fallback cannot retry or normalize the very snapshot just rejected above.
    if (preferredId && fallback?.id === preferredId) throw error;
    console.warn('Ultimo calendario non ripristinato. Verrà usato il calendario iniziale.', error);
  }

  return loadActiveCalendarIntoState(state);
}

async function normalizeLoadedShifts(saveActiveCalendarState) {
  const result = await normalizeActiveCalendarShifts(state, saveActiveCalendarState);
  if (!result.ok) {
    if (result.stage === 'anomalies') {
      await blockApp(describeAnomalies(result.anomalies));
    } else if (result.stage === 'normalize') {
      await blockApp(`Impossibile verificare i turni del calendario attivo. I dati originali sono rimasti intatti. ${result.error.message}`);
    } else if (result.stage === 'compare') {
      await blockApp(`Impossibile confrontare i turni del calendario attivo con quelli normalizzati. Nessun turno è stato modificato. ${result.error.message}`);
    } else {
      await blockApp(`Impossibile salvare i turni normalizzati del calendario attivo. I dati originali sono stati ripristinati e l'app è bloccata. ${result.error?.message || String(result.error)}`);
    }
    return false;
  }

  if (result.saveResult?.warning) {
    console.warn('Turni normalizzati e salvati con un avviso:', result.saveResult.warning);
    await dialog.warning({
      title: 'Normalizzazione completata con avviso',
      message: `I turni del calendario attivo sono stati normalizzati e salvati in ${result.saveResult.backend}. Avviso: ${result.saveResult.warning}`
    });
  }
  return true;
}

async function loadInitialApplicationData() {
  let saveActiveCalendarState;
  let activeCalendar;
  try {
    ({ calendar: activeCalendar } = await loadStartupCalendar());
    state.activeCalendarName = activeCalendar.name;
    saveActiveCalendarState = createActiveCalendarSaver(state);
  } catch (error) {
    console.error('Caricamento dati non riuscito:', error);
    await blockApp(`Impossibile caricare i turni salvati. I dati non sono stati modificati. ${error.message}`);
    return;
  }

  if (!await normalizeLoadedShifts(saveActiveCalendarState)) return;

  try {
    const anomalies = diagnoseTypeData(state.shiftTypes, state.shifts);
    if (anomalies.length > 0) {
      const categories = new Map();
      const categoryLabels = {
        'invalid-types-collection': 'Elenco tipologie non valido',
        'invalid-type-record': 'Record tipologia non valido',
        'invalid-type-id': 'ID mancanti o non validi',
        'duplicate-type-id': 'ID duplicati',
        'invalid-type-code': 'Sigle mancanti o non valide',
        'duplicate-active-type-code': 'Sigle attive duplicate',
        'invalid-type-description': 'Descrizioni mancanti o non valide',
        'invalid-type-color': 'Colori non validi',
        'invalid-type-archived': 'Stati archivio non validi',
        'invalid-shifts-map': 'Mappa turni non valida',
        'invalid-type-reference': 'Riferimenti typeId non validi',
        'orphan-type-reference': 'Riferimenti typeId senza tipologia',
        'ambiguous-type-reference': 'Riferimenti typeId ambigui'
      };
      anomalies.forEach(anomaly => categories.set(
        anomaly.code,
        (categories.get(anomaly.code) || 0) + 1
      ));
      const summary = [...categories]
        .map(([category, count]) => `${categoryLabels[category] || category}: ${count}`)
        .join('\n');
      await dialog.warning({
        title: 'Anomalie nelle tipologie',
        message: `Sono state rilevate ${anomalies.length} anomalie nelle tipologie o nei riferimenti dei turni. I dati non sono stati modificati; lo storico resta consultabile.\n\n${summary}`
      });
    }
  } catch (error) {
    // Diagnostics are best-effort: they must never prevent access to loaded data.
    console.warn('Diagnostica delle tipologie non completata:', error);
  }

  return { saveActiveCalendarState };
}

async function initializeApplicationInterface({ saveActiveCalendarState }) {
  const recoverCalendar = context => {
    const onMissing = async () => {
      await recoverDeletedCalendar(context, calendars, controllers);
      return false;
    };
    return context.calendarMissing ? onMissing() : recoverActiveCalendarConflict({ ...context, onMissing });
  };
  const manualController = createManualController(
    state,
    saveActiveCalendarState,
    stateOperationCoordinator,
    recoverCalendar,
    { cloudBoundary: applicationPersistence, enableCloudInsert: true }
  );
  manualRecoveryController = manualController;
  const editController = createEditController(
    state,
    saveActiveCalendarState,
    () => {
      if (calendarInterfaceBlocked || activePanelId() !== 'editPanel') return;
      showCalendar();
      focusCalendarOrigin(editingOrigin);
      editingOrigin = undefined;
    },
    stateOperationCoordinator,
    recoverCalendar,
    { cloudBoundary: applicationPersistence, enableCloudEdit: true, enableCloudChanges:true,
      beforeSnapshotChange:()=>allowSnapshotChange(editController),onCloudStateChange:syncCalendarPermissions }
  );
  editRecoveryController = editController;
  const configController = createConfigController(
    state,
    saveActiveCalendarState,
    stateOperationCoordinator,
    recoverCalendar,
    {cloudBoundary:applicationPersistence,beforeSnapshotChange:()=>allowSnapshotChange(configController),onCloudStateChange:syncCalendarPermissions}
  );
  configRecoveryController=configController;
  document.getElementById('activeCalendarName').textContent = state.activeCalendarName;
  const calendars = await loadCalendarCatalog() ?? [];
  const controllers = [manualController, editController, configController];
  async function allowSnapshotChange(owner) {
    if(controllers.some(controller=>controller!==owner && controller.hasPendingChanges()) || cloudCreateUi?.needsExit()) {
      await dialog.warning({title:'Altra proposta ancora aperta',message:'Conserva questa proposta e completa o scarta esplicitamente quella dell’altro editor prima di iniziare. Nessun dato viene modificato.'});return false;
    }
    return true;
  }
  initializeCalendarToolbarActions();
  initializeShare(state, controllers, { get busy() { return coordinator.busy || !canMutateCalendar(); } });
  backupUi = initializeBackup({ get busy() { return coordinator.busy || !canMutateCalendar(); } });
  restoreUi = initializeRestoreBackup({
    coordinator, dialog, blocked: () => !canMutateCalendar(),
    refreshCatalog: async () => {
      const entries = await persistence.listCalendars();
      calendars.splice(0, calendars.length, ...entries);
      renderCalendarManagement(calendars);
    }
  });
  const app = document.querySelector('.app');
  for (const eventName of ['click', 'change', 'keydown', 'input']) {
    app.addEventListener(eventName, guardCalendarInterface, true);
  }
  requestShiftEditor = registerPanelTransitions({
    manualPanel: {
      controller: manualController, focusId: 'startDate',
      exitIds: ['cancelManual', 'exitManual', 'returnCalendarBtn']
    },
    editPanel: {
      controller: editController,
      exitIds: ['cancelEdit', 'returnAfterEdit']
    },
    configPanel: {
      controller: configController, openId: 'openConfig',
      exitIds: ['cancelConfig']
    }
  });
  initializeNavigation();
  initializeDayDetail();
  {
    const calendarManagementList = document.getElementById('calendarManagementList');
    const createFromSettings = document.getElementById('createCalendarFromSettings');
    let actionsUi;
    const creationUi = createCloudCalendarInterface({
      document, boundary: applicationPersistence, dialog, initialTypes: createDefaultShiftTypes,
      pageTarget: window,
      canStart: () => !calendarInterfaceBlocked && !calendarInterfaceSuspended && !coordinator.busy
        && !actionsUi?.needsExit() && !authenticationLifecycle?.busy && !contextTransition?.busy && !document.querySelectorAll('dialog[open]').length,
      run: work => stateOperationCoordinator.run(work),
      openCreatedCalendar: (id, button) => changeActiveCalendar(id, button, calendars, controllers),
      hasActiveCalendar: () => !!state.activeCalendarId,
      publishCatalog(catalog) {
        calendars.splice(0, calendars.length, ...catalog);
        renderCalendarManagement(calendars);
      }
    });
    actionsUi = createCloudCalendarActionsInterface({ document, boundary: applicationPersistence, dialog, pageTarget: window,
      canStart: () => !calendarInterfaceBlocked && !calendarInterfaceSuspended && !coordinator.busy
        && !creationUi.needsExit() && !authenticationLifecycle?.busy && !contextTransition?.busy
        && !manualRecoveryController?.cloudInsert.hasUncertainOutcome?.() && !editRecoveryController?.cloudEdit.hasUncertainOutcome()
        && !configRecoveryController?.cloudTypes?.needsExitConfirmation()
        && !document.querySelectorAll('dialog[open]').length,
      run: work => stateOperationCoordinator.run(work),
      approveDelete: (id, { replacementId } = {}) => id === state.activeCalendarId
        || (replacementId !== undefined && replacementId !== state.activeCalendarId)
        ? confirmPendingCalendarChange(controllers, { title: 'Eliminare il calendario e lasciare le modifiche?', primaryText: 'Continua', skipCalendarActions: true })
        : Promise.resolve(true),
      setPending: pending => {
        const changed = typeof state.calendarActionsPending === 'boolean' && state.calendarActionsPending !== pending;
        state.calendarActionsPending = pending;
        for (const control of document.querySelectorAll('[data-cloud-calendar-action]'))
          control.disabled = pending || control.dataset.cloudActionReady !== 'true';
        if (changed && !coordinator.busy) {
          applyCalendarPermissions(state,capturePersistenceContext(),document);
          manualRecoveryController?.cloudInsert.syncOutcome();
          editRecoveryController?.cloudEdit.syncOutcome();
          if (state.activeCalendarId) renderCalendarView(state);
        }
      },
      refreshCatalog: async () => {
        const catalog = await persistence.listCalendars(); calendars.splice(0,calendars.length,...catalog); renderCalendarManagement(calendars);
      },
      publish: result => {
        const installed = publishCalendarAction({ result, route: applicationPersistence.cloudActions,
          applicationContext: applicationPersistence.applicationContext, state, catalog: calendars,
          preserveBase: controllers.some(controller => controller.hasPendingChanges())
            || manualRecoveryController?.cloudInsert.needsExitConfirmation() || editRecoveryController?.cloudEdit.needsExitConfirmation() });
        if (!installed) return false;
        if (installed.switchSelection) { controllers.forEach(controller => controller.resetTransientState()); editingOrigin = undefined; }
        document.getElementById('activeCalendarName').textContent = state.activeCalendarName || 'Nessun calendario';
        renderCalendarManagement(calendars);
        if (installed.switchSelection) {
          showCalendar();
          if (!document.getElementById('appDialog').open)
            document.getElementById(state.activeCalendarId ? 'activeCalendarName' : 'createFirstCloudCalendar').focus();
        }
        return true;
      }
    });
    // One lifecycle owner: all existing exit/session/calendar guards cover both.
    cloudCreateUi = { ...creationUi,
      confirmCreationExit: creationUi.confirmExit,
      needsExit: () => creationUi.needsExit() || actionsUi.needsExit(),
      confirmExit: async options => await actionsUi.confirmExit(options) && await creationUi.confirmExit(options),
      contextChanged() { actionsUi.contextChanged(); creationUi.contextChanged(); },
      sync() { actionsUi.sync(); creationUi.sync(); }
    };
    document.getElementById('createFirstCloudCalendar').addEventListener('click', async () => {
      if (calendarInterfaceBlocked || coordinator.busy || capturePersistenceContext()?.backend !== 'supabase' || state.activeCalendarId) return;
      showPanel('settingsPanel');
      await cloudCreateUi.start();
    });
    document.addEventListener('click', event => {
      if (calendarActions && !calendarActions.container.contains(event.target)) closeCalendarActions();
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !calendarActions || document.getElementById('appDialog').open) return;
      if (calendarActions.sheet?.open) return; // Native cancel owns the modal sheet choreography.
      event.preventDefault();
      closeCalendarActions(true);
    });
    calendarManagementList.addEventListener('click', async event => {
      const button = event.target.closest('button[data-calendar-id]');
      if (!button || !calendarManagementList.contains(button) || calendarInterfaceBlocked) return;
      const calendarId = button.dataset.calendarId;
      if (!calendars.some(calendar => calendar.id === calendarId)) return;
      const action = button.dataset.calendarAction;
      try {
        if (action) {
          if (coordinator.busy || button.disabled || !calendarActions?.menu.contains(button)) return;
          closeCalendarActions(true);
          if (capturePersistenceContext()?.backend === 'supabase') {
            await actionsUi.start(action,calendars.find(calendar => calendar.id === calendarId));
          } else if (action === 'delete') await deleteCalendarFromSettings(calendarId, calendars, controllers, calendarManagementList);
          else if (action === 'rename') await renameCalendarFromSettings(calendarId, calendars, calendarManagementList);
        } else {
          const opener = calendarActions?.toggle ?? [...calendarManagementList.querySelectorAll('[data-calendar-menu]')]
            .find(control => control.dataset.calendarMenu === calendarId) ?? button;
          closeCalendarActions(true);
          await changeActiveCalendar(calendarId, opener, calendars, controllers);
        }
      } catch (error) {
        if (action) await dialog.error({ title: action === 'delete' ? 'Calendario non eliminato' : 'Calendario non rinominato', message: error.message });
        else console.error('Apertura calendario dalle impostazioni non completata:', error);
      }
    });
    createFromSettings.addEventListener('click', async () => {
      try {
        if (capturePersistenceContext()?.backend === 'supabase') { await cloudCreateUi.start(); return; }
        await createNewCalendar(createFromSettings, calendars, controllers);
      } catch (error) {
        console.error('Creazione calendario dalle impostazioni non completata:', error);
      }
    });
    createFromSettings.disabled = calendars.length === 0;
  }

  const changePeriod = amount => {
    panelMotion?.cancel();
    changeMonth(state, amount);
  };
  document.getElementById('prev').addEventListener('click', () => changePeriod(-1));
  document.getElementById('next').addEventListener('click', () => changePeriod(1));

  calendarViewMotion = initializeCalendarViewMotion({
    canSwipe: () => state.calendarView === 'month' && !calendarInterfaceBlocked && !coordinator.busy
      && document.getElementById('calendarPanel').classList.contains('active')
      && !document.querySelector('.app').inert
      && document.querySelector('.app').getAttribute('aria-busy') !== 'true'
      && document.querySelectorAll('dialog[open]').length === 0,
    navigate: changePeriod
  });
  viewIndicator = createSelectionIndicator(document.getElementById('calendarViewOptions'),
    ['calendarViewMonth', 'calendarViewWeek', 'calendarViewList'].map(id => document.getElementById(id)));
  for (const [id, view] of [['calendarViewMonth', 'month'], ['calendarViewWeek', 'week'], ['calendarViewList', 'list']]) {
    document.getElementById(id).addEventListener('change', event => {
      if (!event.target.checked || calendarInterfaceBlocked || coordinator.busy) return;
      if (state.calendarView === view) return;
      panelMotion?.cancel();
      const ticket = calendarViewMotion.prepare(document.getElementById('calendar'));
      try {
        state.calendarView = view;
        const date = new Date(...state.selectedKey.split('-').map((part, index) => Number(part) - (index === 1 ? 1 : 0)));
        state.shownYear = date.getFullYear();
        state.shownMonth = date.getMonth();
        renderCalendarView(state);
        calendarViewMotion.play(ticket, document.getElementById('calendar'));
        viewIndicator.sync();
      } finally {
        calendarViewMotion.discard(ticket);
      }
    });
  }

  syncCalendarPermissions();
  const contextHooks = {
    select(context, data) {
      return selectCalendarForPublication(applicationPersistence.applicationContext, context, data);
    },
    suspend() {
      accountUi?.contextChanged();
      if (!suspendCalendarInterface()) throw new Error('Interfaccia non disponibile.');
      closeDayDetail();
      closeCalendarActions();
      calendarViewMotion?.cancel();
      panelMotion?.cancel();
      backupUi?.leave();
      restoreUi?.leave();
    },
    clear() {
      cloudCreateUi?.contextChanged();
      clearContextData(state, calendars);
      editingOrigin = undefined;
      controllers.forEach(controller => controller.resetTransientState());
      document.getElementById('activeCalendarName').textContent = 'Nessun calendario';
      renderCalendarManagement(calendars);
      showCalendar();
    },
    async load(context, boundaryPersistence) {
      let preferredId;
      if (context.backend === 'local') {
        const { readLastActiveCalendarId } = await loadCalendarPreferences();
        preferredId = readLastActiveCalendarId();
      }
      return loadContextData(context, boundaryPersistence, { preferredId });
    },
    publish(data, context) {
      publishContextData({ state, catalog: calendars, data, context, isCurrent: isPersistenceContextCurrent });
      document.getElementById('activeCalendarName').textContent = state.activeCalendarName || 'Nessun calendario';
      renderCalendarManagement(calendars);
      document.getElementById('createCalendarFromSettings').disabled = context.backend === 'local' && calendars.length === 0;
      cloudCreateUi?.sync();
      showCalendar();
    },
    resume() {
      if (!resumeCalendarInterface()) throw new Error('Interfaccia non riattivata.');
      void accountUi?.refreshProfile();
    }
  };
  contextTransition = createContextTransition({
    boundary: applicationPersistence, coordinator, ...contextHooks
  });
  const recovery = createRecoveryBootstrap({
    transport: applicationCloud, origin: globalThis.location?.origin,
    redirectTo: document.querySelector('meta[name="turni-recovery-redirect"]')?.content
  });
  authenticationLifecycle = createAuthenticationLifecycle({
    cloud: applicationCloud, boundary: applicationPersistence, coordinator,
    transition: contextTransition, suspend: contextHooks.suspend, clear: contextHooks.clear,
    recoveryRequest: recovery.recoveryRequest
  });

  initializeAccountInterface(recovery);
  sessionScheduler = createSessionScheduler({
    getContext: applicationCloud.getContext,
    refresh: refreshCloudSession,
    expire: expireCloudSession,
    recoverExpired: true
  });
  applicationCloud.observeStoredSession(() => {
    if (!applicationCloud.storedSessionChanged()) return;
    if (capturePersistenceContext()?.backend === 'local' && !authenticationLifecycle.busy) return;
    sessionScheduler.stop();
    applicationCloud.invalidate({ preserveStored: true });
    applicationPersistence.applicationContext.invalidate();
    dialog.cancelContext();
    contextHooks.suspend();
    contextHooks.clear();
    accountUi?.show('Accesso terminato o account cambiato in un’altra finestra. Accedi di nuovo o continua in locale. Un salvataggio già inviato potrebbe essere avvenuto: rileggi il calendario prima di modificarlo.');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sessionScheduler.check();
  });

  renderCalendarView(state);
  if (applicationCloud.hasStoredSession()) {
    const restored = await authenticationLifecycle.restore();
    if (restored.ok) {
      sessionScheduler.start();
      if (restored.persistence === 'memory') accountUi?.show('Accesso ripristinato solo per questa pagina: il browser non consente di conservarlo. Dopo una ricarica dovrai accedere di nuovo.');
    }
    else accountUi?.show(restored.retryable
      ? 'Impossibile verificare l’accesso salvato senza connessione. Riprova l’accesso oppure continua in locale.'
      : 'L’accesso salvato non è più valido. Accedi di nuovo oppure continua in locale.');
  }
}

let initializationPromise;
function initializeApp() {
  if (!initializationPromise) {
    initializationPromise = (async () => {
      initializeTheme();
      const initialData = await loadInitialApplicationData();
      if (!initialData) return;
      await initializeApplicationInterface(initialData);
    })();
  }
  return initializationPromise;
}

initializeApp();
