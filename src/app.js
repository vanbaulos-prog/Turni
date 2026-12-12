import { createInitialState } from './services/storage.js';
import {
  createActiveCalendarSaver,
  loadActiveCalendarIntoState,
  normalizeActiveCalendarShifts,
  reloadActiveCalendarState
} from './services/active-calendar.js';
import { createOperationCoordinator } from './services/operation-coordinator.js';
import { diagnoseTypeData } from './services/type-diagnostics.js';
import { dialog } from './components/dialog.js';
import { renderCalendar, changeMonth } from './components/calendar.js';
import { createManualController } from './components/manual.js';
import { createEditController, createConfigController } from './components/edit-config.js';

const state = createInitialState();
const THEME_KEY = 'gloriaCalendarTheme';

function setStateOperationBusy(busy) {
  const app = document.querySelector('.app');
  const status = document.getElementById('stateOperationStatus');
  if (app) app.setAttribute('aria-busy', String(busy));
  if (status) status.hidden = !busy;

  const controls = document.querySelectorAll(
    '#openManual, #openEdit, #openConfig, #manualPanel button, #manualPanel input, #editPanel button, #editPanel input, #configPanel button, #configPanel input'
  );

  if (busy) {
    setStateOperationBusy.disabledControls = [...controls].map(control => [control, control.disabled]);
    setStateOperationBusy.disabledControls.forEach(([control]) => { control.disabled = true; });
    return;
  }

  setStateOperationBusy.disabledControls?.forEach(([control, wasDisabled]) => {
    control.disabled = wasDisabled;
  });
  setStateOperationBusy.disabledControls = null;
}

const stateOperationCoordinator = createOperationCoordinator(setStateOperationBusy);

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

async function recoverActiveCalendarConflict({ operation = 'manual' } = {}) {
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
  if (!shouldReload) return false;

  let reloadOperation;
  try {
    reloadOperation = await stateOperationCoordinator.run(() => reloadActiveCalendarState(state));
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

  renderCalendar(state);
  await dialog.success({
    title: 'Versione più recente caricata',
    message: context.success
  });
  return true;
}

async function blockApp(message) {
  document.querySelectorAll('.app button, .app input').forEach(control => {
    control.disabled = true;
  });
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
  try {
    await loadActiveCalendarIntoState(state);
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

  createManualController(
    state,
    saveActiveCalendarState,
    showCalendar,
    stateOperationCoordinator,
    recoverActiveCalendarConflict
  );
  createEditController(
    state,
    saveActiveCalendarState,
    showCalendar,
    stateOperationCoordinator,
    recoverActiveCalendarConflict
  );
  createConfigController(
    state,
    saveActiveCalendarState,
    showCalendar,
    stateOperationCoordinator,
    recoverActiveCalendarConflict
  );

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
