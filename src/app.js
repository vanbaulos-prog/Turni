import { createCalendar, createDefaultShiftTypes, createInitialState, listCalendars } from './services/storage.js';
import {
  createActiveCalendarSaver,
  loadActiveCalendarIntoState,
  normalizeActiveCalendarShifts,
  reloadActiveCalendarState,
  switchActiveCalendar
} from './services/active-calendar.js';
import { createOperationCoordinator } from './services/operation-coordinator.js';
import { diagnoseTypeData } from './services/type-diagnostics.js';
import { dialog } from './components/dialog.js';
import { renderCalendar, changeMonth } from './components/calendar.js';
import { createManualController } from './components/manual.js';
import { createEditController, createConfigController } from './components/edit-config.js';

const state = createInitialState();
const THEME_KEY = 'gloriaCalendarTheme';
let calendarInterfaceBlocked = false;

function setStateOperationBusy(busy) {
  const app = document.querySelector('.app');
  const status = document.getElementById('stateOperationStatus');
  if (app) app.setAttribute('aria-busy', String(busy));
  if (status) status.hidden = !busy && !calendarInterfaceBlocked;

  if (busy) {
    const controls = document.querySelectorAll(
      '#calendarSelect, #newCalendarButton, #openManual, #openEdit, #openConfig, #manualPanel button, #manualPanel input, #editPanel button, #editPanel input, #configPanel button, #configPanel input'
    );
    setStateOperationBusy.disabledControls = [...controls].map(control => [control, control.disabled]);
    setStateOperationBusy.disabledControls.forEach(([control]) => { control.disabled = true; });
    return;
  }

  if (!calendarInterfaceBlocked) {
    setStateOperationBusy.disabledControls?.forEach(([control, wasDisabled]) => {
      control.disabled = wasDisabled;
    });
  }
  setStateOperationBusy.disabledControls = null;
}

const coordinator = createOperationCoordinator(setStateOperationBusy);
const stateOperationCoordinator = {
  async run(operation) {
    if (calendarInterfaceBlocked) return { started: false };
    return coordinator.run(operation);
  }
};

function guardCalendarInterface(event) {
  if (!calendarInterfaceBlocked) return;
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

async function offerCalendarReload(error) {
  console.error('Aggiornamento dell’interfaccia del calendario non riuscito:', {
    calendarId: state.activeCalendarId, error
  });
  const shouldReload = await dialog.confirm({
    title: 'Ricarica l’app',
    message: 'Il cambio di calendario è riuscito, ma l’aggiornamento dell’interfaccia non è stato completato. Le operazioni sono bloccate. Ricarica l’app per riprendere.',
    primaryText: 'Ricarica l’app',
    secondaryText: 'Resta qui'
  });
  if (shouldReload) window.location.reload();
}

function initializeTheme() {
  let savedTheme = null;
  try {
    savedTheme = localStorage.getItem(THEME_KEY);
  } catch (error) {
    console.warn('Preferenza del tema non leggibile; verrà usato il tema di sistema.', error);
  }

  const theme = savedTheme === 'dark' || savedTheme === 'light'
    ? savedTheme
    : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const toggle = document.getElementById('themeToggle');
  const isDark = theme === 'dark';

  toggle.textContent = isDark ? '☀' : '☾';
  toggle.setAttribute('aria-label', isDark ? 'Passa al tema chiaro' : 'Passa al tema scuro');
  toggle.setAttribute('title', isDark ? 'Tema chiaro' : 'Tema scuro');
  document.querySelector('meta[name="theme-color"]').setAttribute('content', isDark ? '#151925' : '#5267d8');
}

function setupThemeToggle() {
  document.getElementById('themeToggle').addEventListener('click', () => {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      console.warn('Preferenza del tema non salvata; il tema resta applicato fino alla chiusura della pagina.', error);
    }
  });
}

function showPanel(panelId) {
  document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
  document.getElementById(panelId).classList.add('active');
}

function showCalendar() {
  showPanel('calendarPanel');
  renderCalendar(state);
}

function calendarOption(calendar) {
  const option = document.createElement('option');
  option.value = calendar.id;
  option.textContent = calendar.name;
  return option;
}

async function confirmPendingCalendarChange(controllers, { title, primaryText }) {
  if (!controllers.some(controller => controller.hasPendingChanges())) return true;
  return dialog.confirm({
    title,
    message: 'Hai modifiche non salvate che andranno perse.',
    secondaryText: 'Resta qui',
    primaryText
  });
}

async function activateCalendar(calendarId, select, controllers, createdCalendar) {
  try {
    await switchActiveCalendar(state, calendarId);
  } catch (error) {
    return { loadError: error };
  }

  try {
    controllers.forEach(controller => controller.resetTransientState());
    if (createdCalendar) select.appendChild(calendarOption(createdCalendar));
    select.value = state.activeCalendarId;
    select.selectedOptions[0].textContent = state.activeCalendarName;
    showCalendar();
  } catch (error) {
    blockInconsistentCalendarInterface();
    return { interfaceError: error };
  }

  try {
    const { saveLastActiveCalendarId } = await loadCalendarPreferences();
    const result = saveLastActiveCalendarId(state.activeCalendarId);
    if (!result.ok) throw result.error;
  } catch (error) {
    console.warn('Ultimo calendario attivo non memorizzato:', error);
  }
  return { activated: true };
}

async function changeActiveCalendar(event, controllers) {
  if (calendarInterfaceBlocked) return;
  const select = event.currentTarget;
  const calendarId = select.value;
  select.value = state.activeCalendarId;
  if (calendarId === state.activeCalendarId) return;

  if (!calendarId) {
    await dialog.warning({ title: 'Calendario non disponibile', message: 'Seleziona un calendario dall’elenco.' });
    return;
  }

  const operation = await stateOperationCoordinator.run(async () => {
    const confirmed = await confirmPendingCalendarChange(controllers, {
      title: 'Vuoi cambiare calendario?', primaryText: 'Cambia calendario'
    });
    if (confirmed) return activateCalendar(calendarId, select, controllers);
  });

  if (!operation.started) {
    await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento dell’operazione prima di cambiare calendario.' });
  } else if (operation.result && 'interfaceError' in operation.result) {
    await offerCalendarReload(operation.result.interfaceError);
  } else if (operation.result && 'loadError' in operation.result) {
    const { loadError } = operation.result;
    await dialog.error({
      title: 'Calendario non caricato',
      message: `Il calendario attivo è rimasto invariato. ${loadError?.message || String(loadError)}`
    });
  }
}

async function promptCalendarName(feedback) {
  if (!feedback) return dialog.prompt();

  // The prompt owns the form. Restore the attempted name when the queued prompt receives focus.
  const modal = document.getElementById('appDialog');
  function restoreName(event) {
    const field = event.target;
    if (field.id !== 'appDialogPromptInput') return;
    modal.removeEventListener('focusin', restoreName);
    field.value = feedback.name;
    field.setAttribute('aria-invalid', 'true');
    document.getElementById('appDialogPromptError').textContent = feedback.message;
  }

  modal.addEventListener('focusin', restoreName);
  try {
    return await dialog.prompt();
  } finally {
    modal.removeEventListener('focusin', restoreName);
  }
}

async function createAndActivateCalendar(select, controllers) {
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
    const result = await createCalendar({ name, shifts: {}, shiftTypes: createDefaultShiftTypes() });
    if (result.ok) {
      const { calendar } = result;
      const activation = await activateCalendar(calendar.id, select, controllers, calendar);
      if ('loadError' in activation) select.appendChild(calendarOption(calendar));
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

async function createNewCalendar(button, select, controllers) {
  if (calendarInterfaceBlocked || coordinator.busy) return;

  let focusTarget = button;
  try {
    const operation = await stateOperationCoordinator.run(() => createAndActivateCalendar(select, controllers));
    if (!operation.started) return;
    const { result } = operation;
    if (result?.activated) {
      focusTarget = select;
    } else if (result && 'interfaceError' in result) {
      await offerCalendarReload(result.interfaceError);
    } else if (result && 'loadError' in result) {
      await dialog.error({
        title: 'Calendario creato. Non è stato possibile aprirlo',
        message: 'Il calendario precedente è ancora attivo. Puoi aprire il nuovo calendario dal selettore.'
      });
    }
  } finally {
    if (!calendarInterfaceBlocked && !focusTarget.disabled) focusTarget.focus();
  }
}

async function loadCalendarSelector(activeCalendar) {
  const select = document.getElementById('calendarSelect');
  const populate = calendars => {
    select.replaceChildren(...calendars.map(calendarOption));
    select.value = state.activeCalendarId;
  };
  populate([activeCalendar]);

  try {
    const calendars = await listCalendars();
    const selected = calendars.find(calendar => calendar.id === state.activeCalendarId);
    if (!selected) {
      await dialog.warning({ title: 'Calendario non disponibile', message: 'Il calendario attivo non compare più nel catalogo. Il cambio è sospeso.' });
      return;
    }
    state.activeCalendarName = selected.name;
    populate(calendars);
  } catch (error) {
    await dialog.error({
      title: 'Elenco calendari non caricato',
      message: `Il calendario attivo resta disponibile. ${error?.message || String(error)}`
    });
    return;
  }

  return select;
}

async function recoverActiveCalendarConflict({ operation = 'manual', isCurrent }) {
  if (calendarInterfaceBlocked || !isCurrent()) return false;
  const context = operation === 'edit'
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
      await reloadActiveCalendarState(state);
      return true;
    });
  } catch (error) {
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
  renderCalendar(state);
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
  const calendars = await listCalendars();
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

async function initializeApp() {
  initializeTheme();
  setupThemeToggle();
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

  const manualController = createManualController(
    state,
    saveActiveCalendarState,
    showCalendar,
    stateOperationCoordinator,
    recoverActiveCalendarConflict
  );
  const editController = createEditController(
    state,
    saveActiveCalendarState,
    showCalendar,
    stateOperationCoordinator,
    recoverActiveCalendarConflict
  );
  const configController = createConfigController(
    state,
    saveActiveCalendarState,
    showCalendar,
    stateOperationCoordinator,
    recoverActiveCalendarConflict
  );
  const select = await loadCalendarSelector(activeCalendar);
  if (select) {
    const controllers = [manualController, editController, configController];
    const app = document.querySelector('.app');
    for (const eventName of ['click', 'change', 'keydown', 'input']) {
      app.addEventListener(eventName, guardCalendarInterface, true);
    }
    select.addEventListener('change', event => changeActiveCalendar(event, controllers).catch(error => {
      console.error('Operazione di cambio calendario non completata:', error);
    }));
    const newCalendarButton = document.getElementById('newCalendarButton');
    newCalendarButton.addEventListener('click', () => createNewCalendar(newCalendarButton, select, controllers).catch(error => {
      console.error('Operazione di creazione calendario non completata:', error);
    }));
    select.disabled = false;
    newCalendarButton.disabled = false;
  }

  document.getElementById('prev').addEventListener('click', () => changeMonth(state, -1));
  document.getElementById('next').addEventListener('click', () => changeMonth(state, 1));

  renderCalendar(state);
}

initializeApp();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      await navigator.serviceWorker.register('./sw.js', {
        updateViaCache: 'none'
      });
    } catch (error) {
      console.warn('Service Worker non registrato:', error);
    }
  });
}
