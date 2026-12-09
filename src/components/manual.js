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

  function renderDayEntries(key) {
    const container = document.getElementById('manualDayEntries');
    container.innerHTML = '';

    const entry = manualEntries[key];
    const entries = typeof entry === 'string'
      ? [{ kind: 'all-day', typeId: entry }]
      : Array.isArray(entry) ? entry : [];

    entries.forEach((item, index) => {
      const type = state.shiftTypes.find(shiftType => shiftType.id === item.typeId);
      if (!type) return;

      const row = document.createElement('div');
      row.className = 'manual-day-entry';

      const description = document.createElement('span');
      description.textContent = item.kind === 'timed'
        ? `${type.code} – ${type.description} (${item.startTime}-${item.endTime})`
        : `${type.code} – ${type.description} (intera giornata)`;

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'danger-btn';
      remove.textContent = 'Rimuovi';
      remove.addEventListener('click', () => {
        if (typeof manualEntries[key] === 'string') {
          delete manualEntries[key];
        } else {
          manualEntries[key] = manualEntries[key].filter((_item, itemIndex) => itemIndex !== index);
          if (manualEntries[key].length === 0) delete manualEntries[key];
        }
        renderDayEntries(key);
      });

      row.append(description, remove);
      container.appendChild(row);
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

    insertionMode = 'all-day';
    manualSelected = null;
    document.getElementById('startTime').value = '08:00';
    document.getElementById('endTime').value = '16:00';
    document.querySelector('input[name="manualInsertionMode"][value="all-day"]').checked = true;
    document.getElementById('manualTimedFields').style.display = 'none';
    document.getElementById('addManualEntry').style.display = 'none';

    renderDayEntries(key);
    if (existingEntry) document.getElementById('manualDayEntries').hidden = false;

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    document.getElementById('manualDateTitle').textContent = formatDate(key);
    document.getElementById('manualDateSubtitle').textContent = `Giorno ${manualIndex + 1} di ${totalDays}`;
    document.getElementById('manualProgress').style.width = `${((manualIndex + 1) / totalDays) * 100}%`;

    showChoices(manualSelected);
    document.getElementById('manualBack').disabled = false;
    document.getElementById('manualBack').textContent = 'Indietro';
    document.getElementById('manualNext').textContent = manualIndex === totalDays - 1 ? 'Termina' : 'Avanti';
  }

  function saveCurrentDay() {
    if (!manualSelected) return true;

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

      const existing = manualEntries[key];
      if (typeof existing === 'string') {
        alert('Per questo giorno è già previsto un turno intera giornata. Rimuovilo prima di aggiungere turni a orario.');
        return false;
      }

      const timedEntry = {
        kind: 'timed',
        typeId: manualSelected,
        startTime,
        endTime
      };

      const alreadyAdded = Array.isArray(existing) && existing.some(entry =>
        entry.typeId === timedEntry.typeId &&
        entry.startTime === timedEntry.startTime &&
        entry.endTime === timedEntry.endTime
      );

      if (!alreadyAdded) {
        manualEntries[key] = Array.isArray(existing) ? [...existing, timedEntry] : [timedEntry];
      }
    } else {
      manualEntries[key] = manualSelected;
    }

    renderDayEntries(key);
    return true;
  }

  async function completeManual() {
    const blockedAllDay = Object.entries(manualEntries).some(([date, entry]) =>
      typeof entry !== 'string' && typeof state.shifts[date] === 'string'
    );

    if (blockedAllDay) {
      alert('Un turno intera giornata già esistente blocca l’aggiunta di turni a orario nello stesso giorno.');
      return;
    }

    const previousShifts = { ...state.shifts };
    Object.entries(manualEntries).forEach(([date, entry]) => {
      if (typeof entry === 'string') {
        state.shifts[date] = entry;
        return;
      }

      const existing = state.shifts[date];
      state.shifts[date] = Array.isArray(existing)
        ? [...existing, ...entry]
        : entry;
    });

    const result = await saveState(state);
    if (!result.ok) {
      state.shifts = previousShifts;
      alert(`Turni non salvati: ${result.error.message}`);
      return;
    }
    if (result.warning) alert(`Turni salvati in ${result.backend}, ma con un avviso: ${result.warning}`);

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
    document.getElementById('addManualEntry').style.display = 'none';
  }

  document.querySelectorAll('input[name="manualInsertionMode"]').forEach(radio => {
    radio.addEventListener('change', event => {
      insertionMode = event.target.value;
      document.getElementById('manualTimedFields').style.display = insertionMode === 'timed' ? 'block' : 'none';
      document.getElementById('addManualEntry').style.display = insertionMode === 'timed' ? 'block' : 'none';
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

  document.getElementById('manualNext').addEventListener('click', async () => {
    if (!saveCurrentDay()) return;

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    if (manualIndex < totalDays - 1) {
      manualIndex++;
      showDay();
    } else {
      await completeManual();
    }
  });

  document.getElementById('addManualEntry').addEventListener('click', () => {
    if (!manualSelected) {
      alert('Seleziona un turno prima di aggiungerlo.');
      return;
    }

    if (saveCurrentDay()) {
      manualSelected = null;
      showChoices(null);
      alert('Turno aggiunto a questo giorno.');
    }
  });

  document.getElementById('manualBack').addEventListener('click', () => {
    if (!saveCurrentDay()) return;

    if (manualIndex > 0) {
      manualIndex--;
      showDay();
      return;
    }

    hideSections();
    document.getElementById('manualSetup').style.display = 'block';
  });

  document.getElementById('finishManual').addEventListener('click', async () => {
    if (!saveCurrentDay()) return;

    if (Object.keys(manualEntries).length === 0) {
      alert('Non hai ancora inserito nessun turno.');
      return;
    }

    if (confirm('Vuoi salvare i turni inseriti finora?')) {
      await completeManual();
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
