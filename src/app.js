import { createInitialState, loadState, saveState } from './services/storage.js';
import { renderCalendar, changeMonth } from './components/calendar.js';
import { createManualController } from './components/manual.js';
import { createEditController, createConfigController } from './components/edit-config.js';

const state = createInitialState();
const THEME_KEY = 'gloriaCalendarTheme';

function initializeTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY);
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
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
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

async function initializeApp() {
  initializeTheme();
  setupThemeToggle();
  try {
    const result = await loadState(state);
    if (result.warning) {
      console.warn('Caricamento dati con avviso:', result.warning);
      alert(result.warning);
    }
  } catch (error) {
    console.error('Caricamento dati non riuscito:', error);
    alert(`Impossibile caricare i turni salvati. I dati non sono stati modificati. ${error.message}`);
    return;
  }

  createManualController(state, saveState, showCalendar);
  createEditController(state, saveState, showCalendar);
  createConfigController(state, saveState, showCalendar);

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
