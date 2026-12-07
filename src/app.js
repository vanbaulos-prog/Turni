import { createInitialState, loadState, saveState } from './services/storage.js';
import { renderCalendar, changeMonth } from './components/calendar.js';
import { createManualController } from './components/manual.js';
import { createEditController, createConfigController } from './components/edit-config.js';

const state = createInitialState();

function showPanel(panelId) {
  document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
  document.getElementById(panelId).classList.add('active');
}

function showCalendar() {
  showPanel('calendarPanel');
  renderCalendar(state);
}

async function initializeApp() {
  await loadState(state);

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
