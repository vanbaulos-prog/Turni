import { formatDate, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';

export function createManualController(state, saveState, showCalendar) {
  let manualStart = null;
  let manualIndex = 0;
  let manualEntries = {};
  let manualSelected = null;
  let insertionMode = 'all-day';
  let generatedIdSequence = 0;

  function entriesForDate(shifts, key) {
    const entries = shifts[key];
    return Array.isArray(entries) ? entries : [];
  }

  function createEntryId() {
    const usedIds = new Set();
    for (const entries of [...Object.values(state.shifts), ...Object.values(manualEntries)]) {
      if (!Array.isArray(entries)) continue;
      entries.forEach(entry => {
        if (typeof entry?.id === 'string') usedIds.add(entry.id);
      });
    }

    let id;
    do {
      id = typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `shift-${Date.now().toString(36)}-${generatedIdSequence++}-${Math.random().toString(36).slice(2)}`;
    } while (usedIds.has(id));
    return id;
  }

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

    const entries = entriesForDate(manualEntries, key);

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
        manualEntries[key] = manualEntries[key].filter((_item, itemIndex) => itemIndex !== index);
        if (manualEntries[key].length === 0) delete manualEntries[key];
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
    const existingEntries = entriesForDate(manualEntries, key);

    insertionMode = 'all-day';
    manualSelected = null;
    document.getElementById('startTime').value = '08:00';
    document.getElementById('endTime').value = '16:00';
    document.querySelector('input[name="manualInsertionMode"][value="all-day"]').checked = true;
    document.getElementById('manualTimedFields').style.display = 'none';
    document.getElementById('addManualEntry').style.display = 'none';

    renderDayEntries(key);
    if (existingEntries.length > 0) document.getElementById('manualDayEntries').hidden = false;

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

  async function saveCurrentDay() {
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
        await dialog.warning({ title: 'Orari mancanti', message: 'Inserisci sia l’ora di inizio sia l’ora di fine.' });
        return false;
      }

      if (endTime <= startTime) {
        await dialog.warning({ title: 'Orario non valido', message: 'L’ora di fine deve essere successiva all’ora di inizio.' });
        return false;
      }

      const savedEntries = entriesForDate(state.shifts, key);
      const draftEntries = entriesForDate(manualEntries, key);
      if (savedEntries.some(entry => entry.kind === 'all-day')
        || draftEntries.some(entry => entry.kind === 'all-day')) {
        await dialog.warning({ title: 'Conflitto tra turni', message: 'Non puoi aggiungere un turno a orario: per questa giornata è già presente un turno intera giornata.' });
        return false;
      }

      const timedEntry = {
        kind: 'timed',
        typeId: manualSelected,
        startTime,
        endTime
      };

      const alreadyAdded = draftEntries.some(entry =>
        entry.typeId === timedEntry.typeId &&
        entry.startTime === timedEntry.startTime &&
        entry.endTime === timedEntry.endTime
      );

      if (!alreadyAdded) {
        manualEntries[key] = [...draftEntries, { ...timedEntry, id: createEntryId() }];
      }
    } else {
      const savedEntries = entriesForDate(state.shifts, key);
      const draftEntries = entriesForDate(manualEntries, key);
      if (savedEntries.some(entry => entry.kind === 'timed')
        || draftEntries.some(entry => entry.kind === 'timed')) {
        await dialog.warning({ title: 'Conflitto tra turni', message: 'Non puoi aggiungere un turno intera giornata: per questa giornata sono già presenti turni a orario.' });
        return false;
      }

      manualEntries[key] = [...draftEntries, {
        id: createEntryId(),
        kind: 'all-day',
        typeId: manualSelected
      }];
    }

    renderDayEntries(key);
    return true;
  }

  async function completeManual() {
    const existingIds = new Set(Object.values(state.shifts)
      .flatMap(entries => Array.isArray(entries) ? entries : [])
      .map(entry => entry.id));
    const pendingIds = new Set();

    for (const [date, pendingEntries] of Object.entries(manualEntries)) {
      const existingEntries = entriesForDate(state.shifts, date);
      const pendingAllDay = pendingEntries.some(entry => entry.kind === 'all-day');
      const pendingTimed = pendingEntries.some(entry => entry.kind === 'timed');
      const existingAllDay = existingEntries.some(entry => entry.kind === 'all-day');
      const existingTimed = existingEntries.some(entry => entry.kind === 'timed');

      if ((pendingAllDay && (pendingTimed || existingTimed))
        || (pendingTimed && existingAllDay)) {
        await dialog.warning({ title: 'Conflitto tra turni', message: `Conflitto nella giornata ${date}: un turno intera giornata non può convivere con altri turni. Nessun dato salvato è stato modificato.` });
        return;
      }

      for (const entry of pendingEntries) {
        if (existingIds.has(entry.id) || pendingIds.has(entry.id)) {
          await dialog.warning({ title: 'Conflitto nei dati', message: `Conflitto nell'identificativo di un turno della giornata ${date}. Nessun dato salvato è stato modificato.` });
          return;
        }
        pendingIds.add(entry.id);
      }
    }

    const previousShifts = { ...state.shifts };
    Object.entries(manualEntries).forEach(([date, entries]) => {
      const existingEntries = entriesForDate(state.shifts, date);
      state.shifts[date] = [...existingEntries, ...entries];
    });

    const result = await saveState(state);
    if (!result.ok) {
      state.shifts = previousShifts;
      await dialog.error({ title: 'Salvataggio non riuscito', message: `Turni non salvati: ${result.error.message}` });
      return;
    }
    if (result.warning) await dialog.warning({ title: 'Salvataggio completato con avviso', message: `Turni salvati in ${result.backend}, ma con un avviso: ${result.warning}` });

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

  document.getElementById('startManual').addEventListener('click', async () => {
    const value = document.getElementById('startDate').value;

    if (!value) {
      await dialog.warning({ title: 'Data mancante', message: 'Seleziona una data di inizio.' });
      return;
    }

    if (state.shiftTypes.length === 0) {
      await dialog.warning({ title: 'Tipologie mancanti', message: 'Prima devi configurare almeno un tipo di turno.' });
      return;
    }

    manualStart = parseKey(value);
    manualIndex = 0;
    manualEntries = {};
    showDay();
  });

  document.getElementById('manualNext').addEventListener('click', async () => {
    if (!await saveCurrentDay()) return;

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    if (manualIndex < totalDays - 1) {
      manualIndex++;
      showDay();
    } else {
      await completeManual();
    }
  });

  document.getElementById('addManualEntry').addEventListener('click', async () => {
    if (!manualSelected) {
      await dialog.warning({ title: 'Tipologia mancante', message: 'Seleziona un turno prima di aggiungerlo.' });
      return;
    }

    if (await saveCurrentDay()) {
      manualSelected = null;
      showChoices(null);
      await dialog.success({ title: 'Turno aggiunto', message: 'Turno aggiunto a questo giorno.' });
    }
  });

  document.getElementById('manualBack').addEventListener('click', async () => {
    if (!await saveCurrentDay()) return;

    if (manualIndex > 0) {
      manualIndex--;
      showDay();
      return;
    }

    hideSections();
    document.getElementById('manualSetup').style.display = 'block';
  });

  document.getElementById('finishManual').addEventListener('click', async () => {
    if (!await saveCurrentDay()) return;

    if (Object.keys(manualEntries).length === 0) {
      await dialog.warning({ title: 'Nessun turno inserito', message: 'Non hai ancora inserito nessun turno.' });
      return;
    }

    const confirmed = await dialog.confirm({ title: 'Salvare i turni?', message: 'Vuoi salvare i turni inseriti finora?' });
    if (confirmed) {
      await completeManual();
    }
  });

  document.getElementById('exitManual').addEventListener('click', async () => {
    const confirmed = await dialog.confirm({ title: 'Uscire senza salvare?', message: 'Uscendo dall’inserimento le modifiche non saranno salvate. Vuoi uscire comunque?' });
    if (confirmed) {
      manualEntries = {};
      showCalendar();
    }
  });

  document.getElementById('returnCalendarBtn').addEventListener('click', showCalendar);
}
