import { formatDate, getContrastColor, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';
import { findShiftConflicts, getShiftInterval } from '../services/shift-utils.js';
import { getUsableActiveTypes } from '../services/type-utils.js';
import { createSharedAxisTransition, createSharedAxisStepTransition } from '../services/motion.js';

const DEFAULT_TIMES = { startTime: '08:00', endTime: '16:00' };

export function createManualController(state, saveState, operationCoordinator, recoverConflict) {
  let manualStart = null;
  let manualIndex = 0;
  let manualEntries = {};
  let manualSelected = null;
  let insertionMode = 'all-day';
  let timeBaseline = null;
  let generatedIdSequence = 0;
  let calendarActivation = 0;
  const mobile = globalThis.window?.matchMedia?.('(width < 600px)');
  const viewport = globalThis.window?.visualViewport;
  const dayMotion = createSharedAxisTransition(
    document.getElementById('manualDayBody'), document.getElementById('manualDayContent')
  );
  const stepFrame = document.getElementById('manualStepViewport');
  const stepMotion = createSharedAxisStepTransition(
    document.getElementById('manualStepBody'), stepFrame, { frameChange: true }
  );

  function arrangeEditorActions() {
    const finish = document.getElementById('finishManual');
    const exit = document.getElementById('exitManual');
    const focused = document.activeElement;
    document.getElementById(mobile?.matches ? 'manualHeaderActions' : 'manualCompletionActions').append(finish, exit);
    if ((focused === finish || focused === exit) && !document.getElementById('appDialog').open
      && !focused.disabled && focused.getClientRects().length
      && (document.activeElement === document.body || document.activeElement === focused)) {
      focused.focus({ preventScroll: true });
    }
  }

  function updateEditorViewport() {
    const entry = document.getElementById('manualEntry');
    if (!mobile?.matches || !document.getElementById('manualPanel').classList.contains('editing-day')) {
      entry.style.height = '';
      entry.style.top = '';
      stepFrame.style.height = '';
      stepFrame.style.top = '';
      entry.classList.remove('manual-editor-short');
      return;
    }
    const visible = viewport && viewport.scale === 1 ? viewport : null;
    const height = visible?.height ?? globalThis.window.innerHeight;
    entry.style.height = Number.isFinite(height) && height > 0 ? `${height}px` : '';
    entry.style.top = visible ? `${visible.offsetTop}px` : '';
    stepFrame.style.height = entry.style.height;
    stepFrame.style.top = entry.style.top;
    // At very low heights, let the whole editor scroll so fields remain reachable.
    if (height < 280) entry.classList.add('manual-editor-short');
    else entry.classList.remove('manual-editor-short');
  }

  mobile?.addEventListener('change', () => {
    arrangeEditorActions();
    document.getElementById('manualSavedSummary').open = !mobile.matches;
    updateEditorViewport();
  });
  viewport?.addEventListener('resize', updateEditorViewport);
  viewport?.addEventListener('scroll', updateEditorViewport);
  globalThis.window?.addEventListener?.('resize', updateEditorViewport);
  arrangeEditorActions();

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
    stepMotion.cancel();
    dayMotion.cancel();
    document.getElementById('manualSetup').style.display = 'none';
    document.getElementById('manualEntry').style.display = 'none';
    document.getElementById('manualFinish').style.display = 'none';
    document.getElementById('manualPanel').classList.remove('editing-day');
    updateEditorViewport();
  }

  function readTimeFields() {
    return {
      startTime: document.getElementById('startTime').value,
      endTime: document.getElementById('endTime').value
    };
  }

  function missingTimeFields({ startTime, endTime }) {
    if (!startTime && !endTime) return 'l’ora di inizio e l’ora di fine';
    if (!startTime) return 'l’ora di inizio';
    if (!endTime) return 'l’ora di fine';
    return null;
  }

  function invalidTimeField() {
    if (insertionMode !== 'timed') return null;

    for (const id of ['startTime', 'endTime']) {
      const input = document.getElementById(id);
      // Busy controls are temporarily disabled, so use validity rather than willValidate.
      if (input.validity?.badInput || (input.value && input.validity?.valid === false)) {
        return {
          warning: {
            title: 'Orario incompleto o non valido',
            message: `Controlla ${id === 'startTime' ? 'l’ora di inizio' : 'l’ora di fine'} prima di continuare.`
          },
          focusTarget: input
        };
      }
    }
    return null;
  }

  function hasPendingChanges() {
    return Object.keys(manualEntries).length > 0 || hasPendingEntryFields();
  }

  function hasPendingEntryFields() {
    if (manualSelected !== null || invalidTimeField()) return true;
    if (!timeBaseline) return false;

    const { startTime, endTime } = readTimeFields();
    return Boolean(startTime || endTime)
      && (startTime !== timeBaseline.startTime || endTime !== timeBaseline.endTime);
  }

  function resetEntryFields() {
    insertionMode = 'all-day';
    manualSelected = null;
    document.getElementById('startTime').value = DEFAULT_TIMES.startTime;
    document.getElementById('endTime').value = DEFAULT_TIMES.endTime;
    timeBaseline = DEFAULT_TIMES;
    document.querySelector('input[name="manualInsertionMode"][value="all-day"]').checked = true;
    document.getElementById('manualTimedFields').hidden = true;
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
    document.getElementById('manualSavedEntries').replaceChildren();
  }

  function showChoices(selectedId) {
    const container = document.getElementById('manualChoices');
    container.innerHTML = '';

    activeShiftTypes().forEach((type, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'shift-choice';
      if (type.id === selectedId) button.classList.add('selected');
      button.setAttribute('aria-pressed', String(type.id === selectedId));
      button.innerHTML = `<strong>${escapeHtml(type.code)}</strong><small>${escapeHtml(type.description)}</small>`;
      button.addEventListener('click', () => {
        manualSelected = manualSelected === type.id ? null : type.id;
        showChoices(manualSelected);
        container.children[index]?.focus();
      });
      container.appendChild(button);
    });
    updateAddButton();
  }

  function updateAddButton() {
    document.getElementById('addManualEntry').style.display = insertionMode === 'timed' ? 'block' : 'none';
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

  function renderSavedEntries(key) {
    const container = document.getElementById('manualSavedEntries');
    container.replaceChildren();
    const entries = entriesForDate(state.shifts, key);
    document.getElementById('manualSavedTitle').textContent = `Turni già presenti (${entries.length})`;
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'manual-summary-empty';
      empty.textContent = 'Nessun turno presente in questa giornata.';
      container.appendChild(empty);
      return;
    }

    const list = document.createElement('ul');
    list.className = 'manual-saved-list';
    for (const entry of entries) {
      const type = state.shiftTypes.find(item => item && typeof item === 'object' && item.id === entry?.typeId);
      const row = document.createElement('li');
      const code = document.createElement('span');
      code.className = 'shift-label';
      code.textContent = type?.code || entry?.typeId || 'Tipologia non disponibile';
      if (typeof type?.color === 'string' && /^#[0-9a-f]{6}$/i.test(type.color)) {
        code.style.background = type.color;
        code.style.color = getContrastColor(type.color);
      }
      const description = document.createElement('span');
      description.textContent = type?.description || 'Tipologia non disponibile';
      if (type?.archived === true) description.textContent += ' · Tipologia archiviata';
      const time = document.createElement('span');
      const interval = getShiftInterval(key, entry);
      time.textContent = interval.kind === 'all-day' ? 'Intera giornata'
        : interval.kind === 'timed' ? `${entry.startTime}–${entry.endTime}` : 'Orario non disponibile';
      if (interval.kind === 'timed' && interval.endDate !== key) {
        time.textContent += ` · Termina il ${formatDate(interval.endDate)}`;
      }
      row.append(code, description, time);
      list.appendChild(row);
    }
    container.appendChild(list);
  }

  function showDay({ preserveFields = false } = {}) {
    document.getElementById('manualSetup').style.display = 'none';
    document.getElementById('manualFinish').style.display = 'none';
    document.getElementById('manualEntry').style.display = 'block';
    document.getElementById('manualPanel').classList.add('editing-day');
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

    if (!preserveFields) resetEntryFields();

    renderDayEntries(key);
    renderSavedEntries(key);
    if (existingEntries.length > 0) document.getElementById('manualDayEntries').hidden = false;

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    document.getElementById('manualDateTitle').textContent = formatDate(key);
    document.getElementById('manualDateSubtitle').textContent = `Giorno ${manualIndex + 1} di ${totalDays}`;
    document.getElementById('manualDateAnnouncement').textContent = `${formatDate(key)}. Giorno ${manualIndex + 1} di ${totalDays}.`;
    document.getElementById('manualProgress').style.width = `${((manualIndex + 1) / totalDays) * 100}%`;

    showChoices(manualSelected);
    document.getElementById('manualBack').disabled = false;
    document.getElementById('manualBack').textContent = 'Indietro';
    document.getElementById('manualNext').textContent = manualIndex === totalDays - 1 ? 'Termina' : 'Avanti';
    document.getElementById('manualSavedSummary').open = !mobile?.matches;
    document.getElementById('manualDayContent').scrollTop = 0;
    document.getElementById('manualEditorLayout').scrollTop = 0;
    updateEditorViewport();
  }

  function validateCurrentEntry() {
    const invalidTime = invalidTimeField();
    if (invalidTime) return invalidTime;

    if (!activeShiftTypes().some(type => type.id === manualSelected)) {
      return { warning: {
        title: 'Tipologia non disponibile',
        message: 'La tipologia selezionata non è più valida o attiva. Scegline un’altra; i dati salvati non sono stati modificati.'
      } };
    }

    const currentDate = new Date(
      manualStart.getFullYear(),
      manualStart.getMonth(),
      manualStart.getDate() + manualIndex
    );
    const key = keyOf(currentDate);

    const timed = insertionMode === 'timed';
    const times = timed ? readTimeFields() : null;
    const missing = times && missingTimeFields(times);
    if (missing) {
      return {
        warning: { title: 'Orari mancanti', message: `Inserisci ${missing} prima di aggiungere il turno alla bozza.` },
        focusTarget: document.getElementById(times.startTime ? 'endTime' : 'startTime')
      };
    }

    const entry = { kind: timed ? 'timed' : 'all-day', typeId: manualSelected, ...times };
    const validation = findShiftConflicts(shiftsIncludingDraft(), key, entry);
    if (!validation.valid) return { validation, key };
    if (timed && validation.interval.endDate !== key) entry.endDate = validation.interval.endDate;
    return { entry, key, times };
  }

  function warnInvalidEntry(result) {
    return result.warning ? dialog.warning(result.warning) : showShiftValidationWarning(result.validation, result.key);
  }

  function focusEntryControl(control) {
    if (!control || document.getElementById('manualEntry').style.display === 'none'
      || document.getElementById('appDialog').open || control.disabled) return;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  async function saveCurrentDay() {
    if (!manualSelected) return true;
    const result = validateCurrentEntry();
    if (!result.entry) {
      await warnInvalidEntry(result);
      focusEntryControl(result.focusTarget ?? document.getElementById('manualChoices').children[0]);
      return false;
    }

    addToDraft(result);
    return true;
  }

  function addToDraft({ entry, key, times }) {
    manualEntries[key] = [...entriesForDate(manualEntries, key), { ...entry, id: createEntryId() }];
    if (times) timeBaseline = times;
    manualSelected = null;
    showChoices(null);
    renderDayEntries(key);
  }

  async function moveDay(step, isCurrent, controlId) {
    function showAdjacentDay() {
      stepMotion.cancel();
      dayMotion.run(() => {
        manualIndex += step;
        showDay();
      }, { direction: step });
    }

    if (!hasPendingEntryFields()) {
      showAdjacentDay();
      return;
    }

    const operation = await operationCoordinator.run(async () => {
      if (!isCurrent()) return;
      const confirmed = await dialog.confirm({
        title: 'Cambiare giornata?',
        message: 'Gli orari che non hai aggiunto alla bozza andranno persi.',
        secondaryText: 'Resta qui',
        primaryText: 'Scarta e continua'
      });
      if (!isCurrent()) return;
      if (confirmed) {
        calendarActivation++;
        isCurrent = captureCalendarOrigin();
        showAdjacentDay();
      }
      return document.getElementById(controlId);
    });
    if (isCurrent()) operation.result?.focus();
  }

  async function warnPendingCompletion() {
    const invalidTime = invalidTimeField();
    if (invalidTime) {
      await warnInvalidEntry(invalidTime);
      return { focusTarget: invalidTime.focusTarget };
    }

    const firstChoice = document.getElementById('manualChoices').children[0];
    if (!manualSelected) {
      const missing = missingTimeFields(readTimeFields());
      await dialog.warning({
        title: 'Tipologia mancante',
        message: missing
          ? `Per aggiungere il turno, seleziona una tipologia e inserisci ${missing}. Puoi anche svuotare gli orari prima di completare.`
          : 'Per aggiungere il turno, seleziona una tipologia. Puoi anche svuotare gli orari prima di completare.'
      });
      return { focusTarget: firstChoice };
    }

    const result = validateCurrentEntry();
    if (!result.entry) {
      await warnInvalidEntry(result);
      return { focusTarget: result.focusTarget ?? firstChoice };
    }

    await dialog.warning({
      title: 'Turno non aggiunto',
      message: 'Aggiungi il turno a questo giorno oppure deseleziona la tipologia e svuota gli eventuali orari prima di completare.'
    });
    return { focusTarget: document.getElementById('addManualEntry') };
  }

  async function completeManual(isCurrent, { confirmSave = false } = {}) {
    const entryPanel = document.getElementById('manualEntry');
    const canComplete = () => isCurrent() && entryPanel.style.display !== 'none';
    if (!canComplete()) return;
    dayMotion.cancel();
    const motionTicket = stepMotion.prepare(1);
    try {
      const operation = await operationCoordinator.run(async () => {
      if (!canComplete()) return;
      if (manualSelected) {
        const result = validateCurrentEntry();
        if (!result.entry) {
          await warnInvalidEntry(result);
          return { focusTarget: result.focusTarget ?? document.getElementById('manualChoices').children[0] };
        }
        addToDraft(result);
      } else if (hasPendingEntryFields()) {
        return warnPendingCompletion();
      }
      if (Object.keys(manualEntries).length === 0) {
        await dialog.warning({ title: 'Nessun turno inserito', message: 'Non hai ancora inserito nessun turno.' });
        return { focusTarget: document.getElementById('manualChoices').children[0] };
      }

      if (confirmSave) {
        const draftBeforeConfirm = JSON.stringify(manualEntries);
        const dateBeforeConfirm = manualStart;
        const dayBeforeConfirm = manualIndex;
        const confirmed = await dialog.confirm({ title: 'Salvare i turni?', message: 'Vuoi salvare i turni inseriti finora?' });
        if (!confirmed || !canComplete()) return;
        if (hasPendingEntryFields()) return warnPendingCompletion();
        if (manualStart !== dateBeforeConfirm || manualIndex !== dayBeforeConfirm
          || JSON.stringify(manualEntries) !== draftBeforeConfirm) {
          await dialog.warning({ title: 'Bozza modificata', message: 'Controlla la bozza aggiornata prima di completare di nuovo l’inserimento.' });
          return { focusTarget: document.getElementById('finishManual') };
        }
      }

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
        if (result?.status === 'calendar-not-found') return { calendarMissing: true };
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
      return { recoverConflict: false, completed: true };
      });

      if (!isCurrent()) return;
      if (operation.result?.completed) {
        stepMotion.play(motionTicket);
        const target = document.getElementById('returnCalendarBtn');
        if (!document.getElementById('appDialog').open && target.isConnected && !target.disabled
          && document.getElementById('manualPanel').classList.contains('active')
          && target.getClientRects().length) target.focus();
      }
      if (operation.result?.focusTarget) focusEntryControl(operation.result.focusTarget);

      if (operation.result?.calendarMissing && recoverConflict) {
        await recoverConflict({ calendarMissing: true, isCurrent });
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
          if (reloaded) renderSavedEntries(keyOf(currentDate));
        }
        if (selectionUnavailable) {
          await dialog.warning({
            title: 'Tipologia non disponibile',
            message: 'La tipologia selezionata non è più disponibile. Scegline un’altra per questo turno. I campi compilati sono ancora disponibili.'
          });
        }
      }
    } finally { stepMotion.discard(motionTicket); }
  }

  function open() {
    hideSections();
    document.getElementById('manualSetup').style.display = 'block';
    document.getElementById('startDate').value = state.selectedKey;
    resetEntryFields();
  }

  document.querySelectorAll('input[name="manualInsertionMode"]').forEach(radio => {
    radio.addEventListener('change', event => {
      insertionMode = event.target.value;
      document.getElementById('manualTimedFields').hidden = insertionMode !== 'timed';
      updateAddButton();
    });
  });

  document.getElementById('startManual').addEventListener('click', async () => {
    const setup = document.getElementById('manualSetup');
    if (setup.style.display === 'none') return;

    const motionTicket = stepMotion.prepare(1);
    let entered = false;
    try {
      let isCurrent = captureCalendarOrigin();
      const operation = await operationCoordinator.run(async () => {
        if (!isCurrent()) return;
        const dateField = document.getElementById('startDate');
        const value = dateField.value;

        if (!value) {
          await dialog.warning({ title: 'Data mancante', message: 'Seleziona una data di inizio.' });
          return dateField;
        }

        if (activeShiftTypes().length === 0) {
          await dialog.warning({ title: 'Tipologie attive mancanti', message: 'Non ci sono tipologie attive da assegnare. Riattiva una tipologia archiviata o configurane una nuova.' });
          return document.getElementById('startManual');
        }

        const nextStart = parseKey(value);
        const endKey = keyOf(new Date(nextStart.getFullYear(), nextStart.getMonth() + 1, 0));
        const includesDay = key => key >= value && key <= endKey;
        const previousDay = manualStart && keyOf(manualStart);
        const canResumeDay = previousDay !== null && includesDay(previousDay);
        const discardRequired = Object.keys(manualEntries).some(key => !includesDay(key))
          || (hasPendingEntryFields() && !canResumeDay);

        if (discardRequired) {
          const confirmed = await dialog.confirm({
            title: 'Cambiare la data di inizio?',
            message: 'Il nuovo periodo non comprende tutte le modifiche della bozza. Proseguendo, scarterai la bozza e gli orari non ancora aggiunti.',
            secondaryText: 'Resta qui',
            primaryText: 'Scarta e continua'
          });
          if (!isCurrent() || setup.style.display === 'none' || dateField.value !== value) return;
          if (!confirmed) return document.getElementById('startManual');
          manualEntries = {};
          calendarActivation++;
          isCurrent = captureCalendarOrigin();
        }

        const preserveFields = !discardRequired && canResumeDay && (previousDay === value || hasPendingChanges());
        manualIndex = preserveFields ? manualStart.getDate() - nextStart.getDate() : 0;
        manualStart = nextStart;
        dayMotion.cancel();
        showDay({ preserveFields });
        entered = true;
        return document.getElementById('manualChoices').children[0];
      });

      if (isCurrent()) {
        if (entered) stepMotion.play(motionTicket);
        operation.result?.focus();
      }
    } finally { stepMotion.discard(motionTicket); }
  });

  document.getElementById('manualNext').addEventListener('click', async () => {
    if (document.getElementById('manualEntry').style.display === 'none' || !manualStart) return;
    const isCurrent = captureCalendarOrigin();

    const endDay = new Date(manualStart.getFullYear(), manualStart.getMonth() + 1, 0).getDate();
    const totalDays = endDay - manualStart.getDate() + 1;

    if (manualIndex < totalDays - 1) {
      if (await saveCurrentDay() && isCurrent()) await moveDay(1, isCurrent, 'manualNext');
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
    if (manualIndex === 0) dayMotion.cancel();
    const motionTicket = manualIndex === 0 ? stepMotion.prepare(-1) : null;
    try {
      const isCurrent = captureCalendarOrigin();
      if (!await saveCurrentDay() || !isCurrent()) return;

      if (manualIndex > 0) {
        await moveDay(-1, isCurrent, 'manualBack');
        return;
      }

      hideSections();
      document.getElementById('manualSetup').style.display = 'block';
      stepMotion.play(motionTicket);
      document.getElementById('startDate').focus();
    } finally { stepMotion.discard(motionTicket); }
  });

  document.getElementById('finishManual').addEventListener('click', () => {
    return completeManual(captureCalendarOrigin(), { confirmSave: true });
  });

  return { open, hasPendingChanges, resetTransientState };
}
