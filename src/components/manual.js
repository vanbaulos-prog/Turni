import { formatDate, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';
import { findShiftConflicts, getShiftInterval } from '../services/shift-utils.js';
import { getUsableActiveTypes } from '../services/type-utils.js';

const DEFAULT_TIMES = { startTime: '08:00', endTime: '16:00' };

export function createManualController(state, saveState, showCalendar, operationCoordinator, recoverConflict) {
  let manualStart = null;
  let manualIndex = 0;
  let manualEntries = {};
  let manualSelected = null;
  let insertionMode = 'all-day';
  let timeBaseline = null;
  let generatedIdSequence = 0;
  let calendarActivation = 0;

  function captureCalendarOrigin() {
    const { activeCalendarId } = state;
    const originActivation = calendarActivation;
    return () => state.activeCalendarId === activeCalendarId && calendarActivation === originActivation;
  }

  function entriesForDate(shifts, key) {
    const entries = shifts[key];
    return Array.isArray(entries) ? entries : [];
  }

  function activeShiftTypes() {
    return getUsableActiveTypes(state.shiftTypes);
  }

  function shiftsIncludingDraft() {
    const shifts = { ...state.shifts };
    for (const [date, entries] of Object.entries(manualEntries)) {
      shifts[date] = [...entriesForDate(shifts, date), ...entries];
    }
    return shifts;
  }

  async function showShiftValidationWarning(result, date) {
    if (result.error) {
      await dialog.warning({
        title: 'Turno non valido',
        message: `Il turno della giornata ${date} non è valido: ${result.error}`
      });
      return;
    }

    const conflictingDates = [...new Set(result.conflicts.map(conflict => conflict.date))];
    const locations = conflictingDates.length > 0 ? conflictingDates.join(', ') : date;
    await dialog.warning({
      title: 'Conflitto tra turni',
      message: `Il turno della giornata ${date} si sovrappone a un turno già salvato o presente nella bozza (${locations}). Nessun dato salvato è stato modificato.`
    });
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

  function readTimeFields() {
    return {
      startTime: document.getElementById('startTime').value,
      endTime: document.getElementById('endTime').value
    };
  }

  function hasPendingChanges() {
    if (manualSelected !== null || Object.keys(manualEntries).length > 0) return true;
    if (!timeBaseline) return false;

    const { startTime, endTime } = readTimeFields();
    return (startTime !== timeBaseline.startTime || endTime !== timeBaseline.endTime)
      && (startTime !== DEFAULT_TIMES.startTime || endTime !== DEFAULT_TIMES.endTime);
  }

  function resetEntryFields() {
    insertionMode = 'all-day';
    manualSelected = null;
    document.getElementById('startTime').value = DEFAULT_TIMES.startTime;
    document.getElementById('endTime').value = DEFAULT_TIMES.endTime;
    timeBaseline = DEFAULT_TIMES;
    document.querySelector('input[name="manualInsertionMode"][value="all-day"]').checked = true;
    document.getElementById('manualTimedFields').style.display = 'none';
    document.getElementById('addManualEntry').style.display = 'none';
  }

  function resetTransientState() {
    calendarActivation++;
    manualStart = null;
    manualIndex = 0;
    manualEntries = {};
    resetEntryFields();
    hideSections();
    document.getElementById('manualSetup').style.display = 'block';
    document.getElementById('startDate').value = state.selectedKey;
    document.getElementById('manualDateTitle').textContent = 'Inserimento turno';
    document.getElementById('manualDateSubtitle').textContent = '';
    document.getElementById('manualProgress').style.width = '0%';
    document.getElementById('manualNext').textContent = 'Avanti';
    document.getElementById('manualChoices').replaceChildren();
    document.getElementById('manualDayEntries').replaceChildren();
  }

  function showChoices(selectedId) {
    const container = document.getElementById('manualChoices');
    container.innerHTML = '';

    activeShiftTypes().forEach(type => {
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
      const type = state.shiftTypes.find(shiftType =>
        shiftType !== null && typeof shiftType === 'object' && !Array.isArray(shiftType)
        && shiftType.id === item.typeId
      );
      const row = document.createElement('div');
      row.className = 'manual-day-entry';

      const description = document.createElement('span');
      const code = typeof type?.code === 'string' && type.code.trim() ? type.code : item.typeId;
      const typeDescription = typeof type?.description === 'string'
        ? type.description
        : 'Tipologia non disponibile';
      description.textContent = item.kind === 'timed'
        ? `${code} – ${typeDescription} (${item.startTime}-${item.endTime})`
        : `${code} – ${typeDescription} (intera giornata)`;
      if (type?.archived === true) description.textContent += ' · Tipologia archiviata';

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

    resetEntryFields();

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

    if (!activeShiftTypes().some(type => type.id === manualSelected)) {
      await dialog.warning({
        title: 'Tipologia non disponibile',
        message: 'La tipologia selezionata non è più valida o attiva. Scegline un’altra; i dati salvati non sono stati modificati.'
      });
      return false;
    }

    const currentDate = new Date(
      manualStart.getFullYear(),
      manualStart.getMonth(),
      manualStart.getDate() + manualIndex
    );
    const key = keyOf(currentDate);

    if (insertionMode === 'timed') {
      const times = readTimeFields();
      const { startTime, endTime } = times;

      if (!startTime || !endTime) {
        await dialog.warning({ title: 'Orari mancanti', message: 'Inserisci sia l’ora di inizio sia l’ora di fine.' });
        return false;
      }

      const timedEntry = {
        kind: 'timed',
        typeId: manualSelected,
        startTime,
        endTime
      };
      const interval = getShiftInterval(key, timedEntry);
      if (!interval.valid) {
        await showShiftValidationWarning({ error: interval.error }, key);
        return false;
      }

      const validation = findShiftConflicts(shiftsIncludingDraft(), key, timedEntry);
      if (!validation.valid) {
        await showShiftValidationWarning(validation, key);
        return false;
      }

      const entry = { ...timedEntry, id: createEntryId() };
      if (interval.endDate !== key) entry.endDate = interval.endDate;
      manualEntries[key] = [...entriesForDate(manualEntries, key), entry];
      timeBaseline = times;
    } else {
      const allDayEntry = {
        kind: 'all-day',
        typeId: manualSelected
      };
      const validation = findShiftConflicts(shiftsIncludingDraft(), key, allDayEntry);
      if (!validation.valid) {
        await showShiftValidationWarning(validation, key);
        return false;
      }

      manualEntries[key] = [...entriesForDate(manualEntries, key), {
        ...allDayEntry,
        id: createEntryId()
      }];
    }

    manualSelected = null;
    showChoices(null);
    renderDayEntries(key);
    return true;
  }

  async function completeManual(isCurrent) {
    if (!isCurrent()) return;
    const operation = await operationCoordinator.run(async () => {
    if (!isCurrent()) return;
    const activeTypeIds = new Set(activeShiftTypes().map(type => type.id));
    for (const [date, pendingEntries] of Object.entries(manualEntries)) {
      if (pendingEntries.some(entry => !activeTypeIds.has(entry.typeId))) {
        await dialog.warning({
          title: 'Tipologia non disponibile',
          message: `Una tipologia della bozza per ${date} non è più valida o attiva. Rimuovi la voce e aggiungila di nuovo con una tipologia disponibile. La bozza non è stata salvata.`
        });
        return;
      }
    }

    const existingIds = new Set(Object.values(state.shifts)
      .flatMap(entries => Array.isArray(entries) ? entries : [])
      .map(entry => entry.id));
    const pendingIds = new Set();

    for (const [date, pendingEntries] of Object.entries(manualEntries)) {
      for (const entry of pendingEntries) {
        if (existingIds.has(entry.id) || pendingIds.has(entry.id)) {
          await dialog.warning({ title: 'Conflitto nei dati', message: `Conflitto nell'identificativo di un turno della giornata ${date}. Nessun dato salvato è stato modificato.` });
          return;
        }
        pendingIds.add(entry.id);
      }
    }

    const combinedShifts = shiftsIncludingDraft();
    for (const [date, pendingEntries] of Object.entries(manualEntries)) {
      for (const entry of pendingEntries) {
        const validation = findShiftConflicts(combinedShifts, date, entry, { excludeId: entry.id });
        if (!validation.valid) {
          await showShiftValidationWarning(validation, date);
          return;
        }
      }
    }

    const previousShifts = { ...state.shifts };
    Object.entries(manualEntries).forEach(([date, entries]) => {
      const existingEntries = entriesForDate(state.shifts, date);
      state.shifts[date] = [...existingEntries, ...entries];
    });

    let result;
    try {
      result = await saveState(state);
    } catch (error) {
      state.shifts = previousShifts;
      await dialog.error({
        title: 'Salvataggio non riuscito',
        message: `Turni non salvati: ${error?.message || String(error)}`
      });
      return;
    }

    if (!result?.ok) {
      state.shifts = previousShifts;
      if (result?.status === 'conflict' || result?.status === 'pending-realignment') {
        return { recoverConflict: true };
      }
      await dialog.error({
        title: 'Salvataggio non riuscito',
        message: `Turni non salvati: ${result?.error?.message || 'esito del salvataggio non valido.'}`
      });
      return { recoverConflict: false };
    }
    const lastDate = Object.keys(manualEntries).sort().pop();
    manualEntries = {};
    timeBaseline = readTimeFields();
    document.getElementById('manualDayEntries').replaceChildren();
    if (result.warning) await dialog.warning({ title: 'Salvataggio completato con avviso', message: `Turni salvati in ${result.backend}, ma con un avviso: ${result.warning}` });

    if (lastDate) {
      const date = parseKey(lastDate);
      state.shownYear = date.getFullYear();
      state.shownMonth = date.getMonth();
      state.selectedKey = lastDate;
    }

    hideSections();
    document.getElementById('manualFinish').style.display = 'block';
    return { recoverConflict: false };
    });

    if (!isCurrent()) return;
    if (!operation.started) {
      await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
      return;
    }

    if (operation.result?.recoverConflict) {
      let reloaded = false;
      if (typeof recoverConflict === 'function') {
        reloaded = await recoverConflict({ isCurrent });
      } else {
        await dialog.error({
          title: 'Il calendario è stato aggiornato',
          message: 'I turni inseriti non sono stati salvati. La bozza è ancora disponibile, ma il calendario deve essere ricaricato prima di poter salvare.'
        });
      }

      if (!isCurrent()) return;
      const selectionUnavailable = reloaded && manualSelected
        && !activeShiftTypes().some(type => type.id === manualSelected);
      if (reloaded) {
        if (selectionUnavailable) manualSelected = null;
        showChoices(manualSelected);
      }

      if (manualStart) {
        const currentDate = new Date(
          manualStart.getFullYear(),
          manualStart.getMonth(),
          manualStart.getDate() + manualIndex
        );
        renderDayEntries(keyOf(currentDate));
      }
      if (selectionUnavailable) {
        await dialog.warning({
          title: 'Tipologia non disponibile',
          message: 'La tipologia selezionata non è più disponibile. Scegline un’altra per questo turno. I campi compilati sono ancora disponibili.'
        });
      }
    }
  }

  function open() {
    hideSections();
    document.getElementById('calendarPanel').classList.remove('active');
    document.getElementById('manualPanel').classList.add('active');
    document.getElementById('manualSetup').style.display = 'block';
    document.getElementById('startDate').value = state.selectedKey;
    resetEntryFields();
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

    if (activeShiftTypes().length === 0) {
      await dialog.warning({ title: 'Tipologie attive mancanti', message: 'Non ci sono tipologie attive da assegnare. Riattiva una tipologia archiviata o configurane una nuova.' });
      return;
    }

    manualStart = parseKey(value);
    manualIndex = 0;
    manualEntries = {};
    showDay();
  });

  document.getElementById('manualNext').addEventListener('click', async () => {
    const isCurrent = captureCalendarOrigin();
    if (!await saveCurrentDay() || !isCurrent()) return;

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    if (manualIndex < totalDays - 1) {
      manualIndex++;
      showDay();
    } else {
      await completeManual(isCurrent);
    }
  });

  document.getElementById('addManualEntry').addEventListener('click', async () => {
    const isCurrent = captureCalendarOrigin();
    if (!manualSelected) {
      await dialog.warning({ title: 'Tipologia mancante', message: 'Seleziona un turno prima di aggiungerlo.' });
      return;
    }

    if (await saveCurrentDay() && isCurrent()) {
      await dialog.success({ title: 'Turno aggiunto', message: 'Turno aggiunto a questo giorno.' });
    }
  });

  document.getElementById('manualBack').addEventListener('click', async () => {
    const isCurrent = captureCalendarOrigin();
    if (!await saveCurrentDay() || !isCurrent()) return;

    if (manualIndex > 0) {
      manualIndex--;
      showDay();
      return;
    }

    hideSections();
    document.getElementById('manualSetup').style.display = 'block';
  });

  document.getElementById('finishManual').addEventListener('click', async () => {
    const isCurrent = captureCalendarOrigin();
    if (!await saveCurrentDay() || !isCurrent()) return;

    if (Object.keys(manualEntries).length === 0) {
      await dialog.warning({ title: 'Nessun turno inserito', message: 'Non hai ancora inserito nessun turno.' });
      return;
    }

    const confirmed = await dialog.confirm({ title: 'Salvare i turni?', message: 'Vuoi salvare i turni inseriti finora?' });
    if (confirmed && isCurrent()) {
      await completeManual(isCurrent);
    }
  });

  document.getElementById('exitManual').addEventListener('click', async () => {
    const isCurrent = captureCalendarOrigin();
    const confirmed = await dialog.confirm({ title: 'Uscire senza salvare?', message: 'Uscendo dall’inserimento le modifiche non saranno salvate. Vuoi uscire comunque?' });
    if (confirmed && isCurrent()) {
      resetTransientState();
      showCalendar();
    }
  });

  document.getElementById('returnCalendarBtn').addEventListener('click', showCalendar);

  return { hasPendingChanges, resetTransientState };
}
