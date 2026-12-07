import { formatDate, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';

export function createManualController(state, saveState, showCalendar) {
  let manualStart = null;
  let manualIndex = 0;
  let manualEntries = {};
  let manualSelected = null;

  function hideSections() {
    document.getElementById('manualSetup').style.display = 'none';
    document.getElementById('manualEntry').style.display = 'none';
    document.getElementById('manualFinish').style.display = 'none';
  }

  function showChoices(selectedId) {
    const container = document.getElementById('manualChoices');
    container.innerHTML = '';

    state.shiftTypes.forEach(type => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'shift-choice';
      if (type.id === selectedId) button.classList.add('selected');
      button.innerHTML = `<strong>${escapeHtml(type.code)}</strong><small>${escapeHtml(type.description)}</small>`;
      button.addEventListener('click', () => {
        manualSelected = type.id;
        showChoices(type.id);
      });
      container.appendChild(button);
    });
  }

  function showDay() {
    hideSections();
    document.getElementById('manualEntry').style.display = 'block';

    const currentDate = new Date(
      manualStart.getFullYear(),
      manualStart.getMonth(),
      manualStart.getDate() + manualIndex
    );
    const key = keyOf(currentDate);
    manualSelected = manualEntries[key] || null;

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    document.getElementById('manualDateTitle').textContent = formatDate(key);
    document.getElementById('manualDateSubtitle').textContent = `Giorno ${manualIndex + 1} di ${totalDays}`;
    document.getElementById('manualProgress').style.width = `${((manualIndex + 1) / totalDays) * 100}%`;

    showChoices(manualSelected);
    document.getElementById('manualBack').disabled = manualIndex === 0;
    document.getElementById('manualNext').textContent = manualIndex === totalDays - 1 ? 'Termina' : 'Avanti';
  }

  function saveCurrentDay() {
    if (!manualSelected) return;

    const currentDate = new Date(
      manualStart.getFullYear(),
      manualStart.getMonth(),
      manualStart.getDate() + manualIndex
    );
    manualEntries[keyOf(currentDate)] = manualSelected;
  }

  function completeManual() {
    Object.entries(manualEntries).forEach(([date, typeId]) => {
      state.shifts[date] = typeId;
    });

    saveState(state);

    const lastDate = Object.keys(manualEntries).sort().pop();
    if (lastDate) {
      const date = parseKey(lastDate);
      state.shownYear = date.getFullYear();
      state.shownMonth = date.getMonth();
      state.selectedKey = lastDate;
    }

    hideSections();
    document.getElementById('manualFinish').style.display = 'block';
  }

  function open() {
    hideSections();
    document.getElementById('calendarPanel').classList.remove('active');
    document.getElementById('manualPanel').classList.add('active');
    document.getElementById('manualSetup').style.display = 'block';
    document.getElementById('startDate').value = state.selectedKey;
  }

  document.getElementById('openManual').addEventListener('click', open);
  document.getElementById('cancelManual').addEventListener('click', showCalendar);

  document.getElementById('startManual').addEventListener('click', () => {
    const value = document.getElementById('startDate').value;

    if (!value) {
      alert('Seleziona una data di inizio.');
      return;
    }

    if (state.shiftTypes.length === 0) {
      alert('Prima devi configurare almeno un tipo di turno.');
      return;
    }

    manualStart = parseKey(value);
    manualIndex = 0;
    manualEntries = {};
    showDay();
  });

  document.getElementById('manualNext').addEventListener('click', () => {
    if (!manualSelected) {
      alert('Seleziona un turno prima di proseguire.');
      return;
    }

    saveCurrentDay();
    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    if (manualIndex < totalDays - 1) {
      manualIndex++;
      showDay();
    } else {
      completeManual();
    }
  });

  document.getElementById('manualBack').addEventListener('click', () => {
    saveCurrentDay();
    if (manualIndex > 0) {
      manualIndex--;
      showDay();
    }
  });

  document.getElementById('finishManual').addEventListener('click', () => {
    saveCurrentDay();

    if (Object.keys(manualEntries).length === 0) {
      alert('Non hai ancora inserito nessun turno.');
      return;
    }

    if (confirm('Vuoi salvare i turni inseriti finora?')) {
      completeManual();
    }
  });

  document.getElementById('returnCalendarBtn').addEventListener('click', showCalendar);
}
