import { createInitialState, loadState, saveState } from './services/storage.js';
import { createOperationCoordinator } from './services/operation-coordinator.js';
import { normalizeShifts } from './services/shift-utils.js';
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
  return `La normalizzazione ha rilevato ${anomalies.length} anomalie. Nessun turno è stato modificato o migrato. Le operazioni sono state bloccate per proteggere i dati.\n\n${details.join('\n')}`;
}

async function normalizeLoadedShifts() {
  const originalShifts = state.shifts;
  let normalized;
  try {
    normalized = normalizeShifts(originalShifts);
  } catch (error) {
    await blockApp(`Impossibile verificare i turni per la migrazione. I dati originali sono rimasti intatti. ${error.message}`);
    return false;
  }

  if (normalized.anomalies.length > 0) {
    await blockApp(describeAnomalies(normalized.anomalies));
    return false;
  }

  // An empty array contains no shift; omit its date key from the canonical map.
  for (const [date, entries] of Object.entries(normalized.shifts)) {
    if (entries.length === 0) delete normalized.shifts[date];
  }

  let originalSnapshot;
  let normalizedSnapshot;
  try {
    originalSnapshot = JSON.stringify(originalShifts);
    normalizedSnapshot = JSON.stringify(normalized.shifts);
  } catch (error) {
    await blockApp(`Impossibile confrontare i dati originali con quelli normalizzati. Nessun dato è stato migrato. ${error.message}`);
    return false;
  }

  if (originalSnapshot === normalizedSnapshot) return true;

  state.shifts = normalized.shifts;
  let result;
  try {
    result = await saveState(state);
  } catch (error) {
    state.shifts = originalShifts;
    await blockApp(`Migrazione non salvata. I dati originali sono stati ripristinati e l'app è bloccata. ${error.message}`);
    return false;
  }

  if (!result?.ok) {
    state.shifts = originalShifts;
    await blockApp(`Migrazione non salvata. I dati originali sono stati ripristinati e l'app è bloccata. ${result?.error?.message || 'Esito del salvataggio non valido.'}`);
    return false;
  }

  if (result.warning) {
    console.warn('Turni normalizzati e salvati con un avviso:', result.warning);
    await dialog.warning({
      title: 'Migrazione completata con avviso',
      message: `Turni normalizzati e salvati in ${result.backend}, con un avviso: ${result.warning}`
    });
  }
  return true;
}

async function initializeApp() {
  initializeTheme();
  setupThemeToggle();
  try {
    const result = await loadState(state);
    if (result.warning) {
      console.warn('Caricamento dati con avviso:', result.warning);
      await dialog.warning({ title: 'Avviso durante il caricamento', message: result.warning });
    }
  } catch (error) {
    console.error('Caricamento dati non riuscito:', error);
    await blockApp(`Impossibile caricare i turni salvati. I dati non sono stati modificati. ${error.message}`);
    return;
  }

  if (!await normalizeLoadedShifts()) return;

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

  createManualController(state, saveState, showCalendar, stateOperationCoordinator);
  createEditController(state, saveState, showCalendar, stateOperationCoordinator);
  createConfigController(state, saveState, showCalendar, stateOperationCoordinator);

  document.getElementById('prev').addEventListener('click', () => changeMonth(state, -1));
  document.getElementById('next').addEventListener('click', () => changeMonth(state, 1));

  renderCalendar(state);
}

initializeApp();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', {
        updateViaCache: 'none'
      });

      registration.update();

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    } catch (error) {
      console.warn('Service Worker non registrato:', error);
    }
  });
}
