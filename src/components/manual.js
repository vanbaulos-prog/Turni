import { formatDate, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';

export function createManualController(state, saveState, showCalendar) {
  let manualStart = null;
  let manualIndex = 0;
  let manualEntries = {};
  let manualSelected = null;
  let insertionMode = 'all-day';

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
    document.querySelector('.progress').style.display = 'block';
    document.getElementById('finishManual').style.display = 'block';
    document.getElementById('manualBack').style.display = '';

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
    document.getElementById('manualBack').textContent = 'Indietro';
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
    for (const date of Object.keys(manualEntries)) {
      if (Array.isArray(state.shifts[date])) {
        alert(`Il giorno ${formatDate(date)} ha già un turno con orario. Non puoi sostituirlo con un turno intera giornata.`);
        return;
      }
    }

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

  function iteratedDates(startKey, endKey) {
    const dates = [];
    const current = parseKey(startKey);
    const end = parseKey(endKey);

    while (current <= end) {
      dates.push(keyOf(current));
      current.setDate(current.getDate() + 1);
    }

    return dates;
  }

  function showTimedEntry(startKey, endKey, startTime, endTime) {
    hideSections();
    document.getElementById('manualEntry').style.display = 'block';
    document.querySelector('.progress').style.display = 'none';
    document.getElementById('finishManual').style.display = 'none';
    document.getElementById('manualBack').disabled = false;
    document.getElementById('manualBack').textContent = 'Annulla';
    document.getElementById('manualNext').textContent = 'Salva turno';

    document.getElementById('manualDateTitle').textContent = 'Inserimento turno con orario';
    document.getElementById('manualDateSubtitle').textContent =
      `${formatDate(startKey)} – ${formatDate(endKey)}, dalle ${startTime} alle ${endTime}`;

    manualSelected = null;
    showChoices(null);
  }

  function open() {
    hideSections();
    document.getElementById('calendarPanel').classList.remove('active');
    document.getElementById('manualPanel').classList.add('active');
    document.getElementById('manualSetup').style.display = 'block';
    document.getElementById('startDate').value = state.selectedKey;
    document.getElementById('endDate').value = state.selectedKey;
    document.getElementById('startTime').value ||= '08:00';
    document.getElementById('endTime').value ||= '16:00';
    document.getElementById('manualBack').textContent = 'Indietro';
    insertionMode = 'all-day';
    document.querySelector('input[name="insertionMode"][value="all-day"]').checked = true;
    document.getElementById('timedFields').style.display = 'none';
  }

  document.querySelectorAll('input[name="insertionMode"]').forEach(radio => {
    radio.addEventListener('change', event => {
      insertionMode = event.target.value;
      document.getElementById('timedFields').style.display = insertionMode === 'timed' ? 'block' : 'none';
    });
  });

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

    if (insertionMode === 'all-day') {
      manualStart = parseKey(value);
      manualIndex = 0;
      manualEntries = {};
      showDay();
      return;
    }

    const endValue = document.getElementById('endDate').value;
    const startTime = document.getElementById('startTime').value;
    const endTime = document.getElementById('endTime').value;

    if (!endValue) {
      alert('Seleziona una data di fine.');
      return;
    }

    if (!startTime || !endTime) {
      alert('Inserisci sia l’ora di inizio sia l’ora di fine.');
      return;
    }

    if (endValue < value) {
      alert('La data di fine non può precedere la data di inizio.');
      return;
    }

    if (endTime <= startTime) {
      alert('L’ora di fine deve essere successiva all’ora di inizio.');
      return;
    }

    showTimedEntry(value, endValue, startTime, endTime);
  });

  document.getElementById('manualNext').addEventListener('click', () => {
    if (insertionMode === 'timed') {
      if (!manualSelected) {
        alert('Seleziona un turno prima di salvarlo.');
        return;
      }

      const startKey = document.getElementById('startDate').value;
      const endKey = document.getElementById('endDate').value;
      const startTime = document.getElementById('startTime').value;
      const endTime = document.getElementById('endTime').value;

      const timedEntries = {};
      for (const date of iteratedDates(startKey, endKey)) {
        if (state.shifts[date]) {
          alert(`Il giorno ${formatDate(date)} ha già un turno inserito. Non puoi inserirne un altro nello stesso giorno.`);
          return;
        }

        timedEntries[date] = {
          kind: 'timed',
          typeId: manualSelected,
          startTime,
          endTime
        };
      }

      Object.entries(timedEntries).forEach(([date, entry]) => {
        state.shifts[date] = [entry];
      });

      saveState(state);
      const lastDate = Object.keys(timedEntries).pop();
      const date = parseKey(lastDate);
      state.shownYear = date.getFullYear();
      state.shownMonth = date.getMonth();
      state.selectedKey = lastDate;

      hideSections();
      document.getElementById('manualFinish').style.display = 'block';
      return;
    }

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
    if (insertionMode === 'timed') {
      hideSections();
      document.getElementById('manualSetup').style.display = 'block';
      document.getElementById('manualBack').textContent = 'Indietro';
      return;
    }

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
