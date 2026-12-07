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
    const existingEntry = manualEntries[key];

    if (Array.isArray(existingEntry)) {
      insertionMode = 'timed';
      manualSelected = existingEntry[0].typeId;
      document.getElementById('startTime').value = existingEntry[0].startTime;
      document.getElementById('endTime').value = existingEntry[0].endTime;
      document.querySelector('input[name="manualInsertionMode"][value="timed"]').checked = true;
      document.getElementById('manualTimedFields').style.display = 'block';
    } else {
      insertionMode = 'all-day';
      manualSelected = existingEntry || null;
      document.getElementById('startTime').value = '08:00';
      document.getElementById('endTime').value = '16:00';
      document.querySelector('input[name="manualInsertionMode"][value="all-day"]').checked = true;
      document.getElementById('manualTimedFields').style.display = 'none';
    }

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
    if (!manualSelected) return false;

    const currentDate = new Date(
      manualStart.getFullYear(),
      manualStart.getMonth(),
      manualStart.getDate() + manualIndex
    );
    const key = keyOf(currentDate);

    if (insertionMode === 'timed') {
      const startTime = document.getElementById('startTime').value;
      const endTime = document.getElementById('endTime').value;

      if (!startTime || !endTime) {
        alert('Inserisci sia l’ora di inizio sia l’ora di fine.');
        return false;
      }

      if (endTime <= startTime) {
        alert('L’ora di fine deve essere successiva all’ora di inizio.');
        return false;
      }

      manualEntries[key] = [{
        kind: 'timed',
        typeId: manualSelected,
        startTime,
        endTime
      }];
    } else {
      manualEntries[key] = manualSelected;
    }

    return true;
  }

  function completeManual() {
    for (const date of Object.keys(manualEntries)) {
      if (state.shifts[date]) {
        alert(`Il giorno ${formatDate(date)} ha già un turno inserito. Non puoi inserirne un altro nello stesso giorno.`);
        return;
      }
    }

    Object.entries(manualEntries).forEach(([date, entry]) => {
      state.shifts[date] = entry;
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
    document.getElementById('startTime').value = '08:00';
    document.getElementById('endTime').value = '16:00';
    insertionMode = 'all-day';
    document.querySelector('input[name="manualInsertionMode"][value="all-day"]').checked = true;
    document.getElementById('manualTimedFields').style.display = 'none';
  }

  document.querySelectorAll('input[name="manualInsertionMode"]').forEach(radio => {
    radio.addEventListener('change', event => {
      insertionMode = event.target.value;
      document.getElementById('manualTimedFields').style.display = insertionMode === 'timed' ? 'block' : 'none';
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

    if (!saveCurrentDay()) return;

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
    if (!saveCurrentDay()) return;

    if (manualIndex > 0) {
      manualIndex--;
      showDay();
    }
  });

  document.getElementById('finishManual').addEventListener('click', () => {
    if (!saveCurrentDay()) return;

    if (Object.keys(manualEntries).length === 0) {
      alert('Non hai ancora inserito nessun turno.');
      return;
    }

    if (confirm('Vuoi salvare i turni inseriti finora?')) {
      completeManual();
    }
  });

  document.getElementById('exitManual').addEventListener('click', () => {
    if (confirm('Uscendo dall’inserimento le modifiche non saranno salvate. Vuoi uscire comunque?')) {
      manualEntries = {};
      showCalendar();
    }
  });

  document.getElementById('returnCalendarBtn').addEventListener('click', showCalendar);
}
