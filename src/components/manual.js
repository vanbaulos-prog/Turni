import { formatDate, getContrastColor, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';
import { findShiftConflicts, getShiftInterval } from '../services/shift-utils.js';
import { getUsableActiveTypes } from '../services/type-utils.js';
import { createSharedAxisTransition, createSharedAxisStepTransition } from '../services/motion.js';
import { createCloudInsertProposal } from '../services/cloud-insert-proposal.js';
import { canInsertCloudShift } from '../services/calendar-permissions.js';

const DEFAULT_TIMES = { startTime: '08:00', endTime: '16:00' };

export function createManualController(state, saveState, operationCoordinator, recoverConflict, {
  cloudBoundary = null, pageTarget = globalThis.window, reloadPage = () => globalThis.location?.reload(), enableCloudInsert = false
} = {}) {
  let manualStart = null;
  let manualIndex = 0;
  let manualEntries = {};
  let manualSelected = null;
  let insertionMode = 'all-day';
  let timeBaseline = null;
  let generatedIdSequence = 0;
  let calendarActivation = 0;
  const cloudProposal = cloudBoundary ? createCloudInsertProposal({ state, boundary: cloudBoundary }) : null;
  let cloudContext = null, cloudEpoch = 0, cloudTask = null, cloudReviewTask = null;
  let cloudExitTask = null, outcomeAtRisk = false, outcomeLost = false, cloudFinishHeld = false;
  let cloudRealignTask = null, realignNotice = '', cloudRebased = false;
  const outcomePanel = document.getElementById('manualCloudOutcome');
  const outcomeTitle = document.getElementById('manualCloudOutcomeTitle');
  const outcomeStatus = document.getElementById('manualCloudOutcomeStatus');
  const verifyOutcome = document.getElementById('verifyCloudInsertOutcome');
  const reloadOutcome = document.getElementById('reloadCloudInsertOutcome');
  const realignOutcome = document.getElementById('realignCloudInsertProposal');
  const restorePrepared = document.getElementById('restoreCloudInsertProposal');
  const revisePrepared = document.getElementById('reviseCloudInsertProposal');
  let choiceTask = null, choiceNotice = '';
  let cloudCompleteTask = null;
  const cloudMode = () => cloudBoundary?.applicationContext.getContext()?.backend === 'supabase';
  const cloudCurrent = () => !!cloudContext && cloudBoundary.applicationContext.isCurrent(cloudContext)
    && state.activeCalendarId === cloudContext.calendarId;
  const cloudFailure = code => ({ ok: false, code, outcome: 'not-sent' });
  const canInsertCloud = () => enableCloudInsert && !!cloudProposal
    && canInsertCloudShift(state, cloudBoundary.applicationContext.getContext());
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
    return cloudProposal?.hasPendingChanges() || Object.keys(manualEntries).length > 0 || hasPendingEntryFields();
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
    if (cloudCurrent() && (cloudTask || cloudProposal.hasPendingChanges())) return false;
    outcomeLost = outcomeLost || outcomeAtRisk; outcomeAtRisk = false;
    cloudEpoch++; cloudContext = null; cloudProposal?.leave();
    realignNotice = ''; cloudRebased = false; choiceNotice = '';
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
    syncCloudOutcome();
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
        syncCloudOutcome();
        container.children[index]?.focus();
      });
      container.appendChild(button);
    });
    updateAddButton();
  }

  function updateAddButton() {
    document.getElementById('addManualEntry').style.display = insertionMode === 'timed'
      || (cloudCurrent() && ['conflict', 'prepared'].includes(cloudProposal.getProposal()?.status))
      || hasRemainingConfirmedDraft() ? 'block' : 'none';
  }

  function hasRemainingConfirmedDraft() {
    const proposal = cloudCurrent() ? cloudProposal.getProposal() : null;
    return proposal?.status === 'confirmed' && proposal.applied
      && (Object.keys(manualEntries).length > 0 || hasPendingEntryFields());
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
        syncCloudOutcome();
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
    syncCloudOutcome();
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
    syncCloudOutcome();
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
    if (cloudMode() && enableCloudInsert) return completeCloudManual();
    // Technical cloud integration is not authorization for the UI completion path.
    if (cloudMode() || cloudContext || (cloudBoundary && !cloudBoundary.applicationContext.getContext())) return cloudFailure('cloud-insert-ui-disabled');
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
    if (cloudCurrent() && (cloudTask || cloudProposal.hasPendingChanges() || Object.keys(manualEntries).length || hasPendingEntryFields())) return;
    hideSections();
    document.getElementById('manualSetup').style.display = 'block';
    document.getElementById('startDate').value = state.selectedKey;
    resetEntryFields();
    if (canInsertCloud()) cloudContext = cloudBoundary.applicationContext.getContext();
    syncCloudOutcome();
  }

  function syncCloudOutcome() {
    if (!cloudBoundary) return;
    if (cloudContext && !cloudCurrent()) {
      const lost = cloudProposal.leave(); outcomeLost = outcomeLost || outcomeAtRisk || lost.mayHaveCommitted;
      cloudEpoch++; cloudContext = null; outcomeAtRisk = false;
      realignNotice = ''; cloudRebased = false; choiceNotice = '';
    }
    const proposal = cloudCurrent() ? cloudProposal.getProposal() : null;
    updateAddButton();
    if (proposal) outcomeAtRisk = ['saving', 'uncertain'].includes(proposal.status)
      || (proposal.status === 'confirmed' && !proposal.applied);
    const blocked = cloudMode() ? !canSubmitCloudInsert()
      : !!cloudContext || !cloudBoundary.applicationContext.getContext();
    const finish = document.getElementById('finishManual');
    if (cloudMode()) {
      // The app may just have restored a disabled snapshot taken before open().
      // Cloud availability is derived from the current guards, not that snapshot
      // or whether a previous sync still owned a temporary disabled flag.
      finish.disabled = blocked;
      cloudFinishHeld = blocked;
    } else if (blocked) { finish.disabled = true; cloudFinishHeld = true; }
    else if (cloudFinishHeld) { finish.disabled = false; cloudFinishHeld = false; }
    if (!outcomePanel) return;
    const divergent = hasDivergentCloudProposal();
    const visible = outcomeLost || !!proposal || !!choiceNotice;
    outcomePanel.hidden = !visible;
    const message = outcomeLost
      ? 'Il tentativo non è più verificabile in questa pagina. I turni potrebbero essere già stati salvati: ricarica, accedi e riapri il calendario per leggerne lo stato prima di modificare ancora.'
      : cloudRealignTask ? 'Lettura e confronto del calendario aggiornato. Nessuna modifica viene inviata.'
      : cloudTask ? 'Verifica o invio in corso. Il tentativo originale e la bozza restano conservati; non viene preparato un nuovo salvataggio.'
      : proposal?.status === 'uncertain' ? 'Esito non confermato. I turni potrebbero essere già salvati. Usa Verifica esito per controllare lo stesso tentativo. Uscire o ricaricare può perdere la verifica in memoria senza annullare il salvataggio.'
      : proposal?.status === 'confirmed' ? (proposal.applied
        ? (document.getElementById('manualFinish').style.display === 'block'
          ? 'Salvataggio confermato. Inserimento completato: puoi tornare al calendario. Dati e revisione aggiornati una sola volta.'
          : 'Salvataggio confermato. Dati e revisione aggiornati; campi e voci modificati dopo l’invio restano nella bozza. Nessun altro salvataggio è stato inviato.')
        : 'Salvataggio confermato, ma la base è cambiata. La bozza è conservata e non è stata sovrascritta: rileggi il calendario prima di continuare.')
      : proposal?.status === 'conflict' ? 'Il calendario è stato aggiornato. Usa Riallinea proposta per confrontarlo con la base e la bozza. Puoi modificare solo i turni in preparazione; nessun turno remoto viene rimosso.'
      : divergent ? 'La proposta preparata contiene la bozza precedente; le voci o i campi visibili sono cambiati dopo la preparazione. Nessun invio eseguito: scegli esplicitamente fra proposta preparata e valori correnti.'
      : proposal?.status === 'prepared' ? 'Proposta preparata, non salvata. Usa Completa inserimento per confermare esplicitamente l’invio.'
      : 'Inserimento non confermato. La bozza è conservata; nessun nuovo tentativo viene preparato automaticamente.';
    const displayed = visible ? message + (realignNotice ? ' ' + realignNotice : '') + (choiceNotice ? ' ' + choiceNotice : '') : '';
    if (outcomeStatus.textContent !== displayed) outcomeStatus.textContent = displayed;
    verifyOutcome.hidden = outcomeLost || proposal?.status !== 'uncertain';
    verifyOutcome.disabled = !!cloudTask || !!cloudExitTask || !!cloudReviewTask || !!cloudRealignTask || outcomeLost || proposal?.status !== 'uncertain';
    if (realignOutcome) {
      realignOutcome.hidden = outcomeLost || proposal?.status !== 'conflict';
      realignOutcome.disabled = !!cloudTask || !!cloudExitTask || !!cloudReviewTask || !!cloudRealignTask;
    }
    reloadOutcome.disabled = !!cloudTask || !!cloudExitTask || !!cloudReviewTask || !!cloudRealignTask;
    outcomePanel.setAttribute('aria-busy', String(!!cloudTask || !!cloudRealignTask));
    for (const button of [restorePrepared, revisePrepared]) if (button) {
      button.hidden = outcomeLost || !divergent || proposal?.sent;
      button.disabled = !!choiceTask || !!cloudTask || !!cloudExitTask || !!cloudReviewTask || !!cloudRealignTask;
    }
  }
  function needsCloudExitConfirmation() {
    return !!(cloudCurrent() && (cloudTask || cloudProposal.hasPendingChanges() || Object.keys(manualEntries).length > 0 || hasPendingEntryFields()));
  }
  function confirmCloudExit() {
    if (cloudTask || cloudReviewTask || cloudRealignTask || choiceTask || cloudCompleteTask) return Promise.resolve(false);
    if (cloudExitTask) return cloudExitTask;
    if (!needsCloudExitConfirmation()) return Promise.resolve(true);
    const context = cloudContext, ticket = cloudEpoch, risky = outcomeAtRisk;
    const task = dialog.confirm({ title: risky ? 'Uscire con esito non verificato?' : 'Scartare la bozza cloud?',
      message: risky
        ? 'I turni potrebbero essere già salvati. Uscendo perdi bozza e handle di verifica in memoria, senza annullare la richiesta. Prima di modificare ancora ricarica, accedi e riapri il calendario per leggerne lo stato.'
        : 'La bozza e i campi non salvati andranno persi. Nessun nuovo salvataggio viene inviato.',
      secondaryText: risky ? 'Resta e verifica' : 'Resta qui', primaryText: risky ? 'Esci senza annullare il salvataggio' : 'Scarta e continua'
    }).then(accepted => {
      if (!accepted || ticket !== cloudEpoch || !cloudBoundary.applicationContext.isCurrent(context)) return false;
      const lost = cloudProposal.leave(); outcomeLost = outcomeLost || risky || lost.mayHaveCommitted;
      outcomeAtRisk = false; cloudEpoch++; cloudContext = null;
      realignNotice = ''; cloudRebased = false;
      return true;
    }).finally(() => { if (cloudExitTask === task) cloudExitTask = null; syncCloudOutcome(); });
    cloudExitTask = task; syncCloudOutcome(); return task;
  }

  function canSubmitCloudInsert() {
    if (!canInsertCloud() || !cloudCurrent() || outcomeLost || operationCoordinator.busy || cloudTask || cloudCompleteTask
      || cloudExitTask || cloudReviewTask || cloudRealignTask || choiceTask) return false;
    const proposal = cloudProposal.getProposal();
    return !proposal || (proposal.status === 'prepared' && !hasDivergentCloudProposal())
      || (proposal.status === 'confirmed' && proposal.applied);
  }

  function completeCloudManual() {
    if (cloudCompleteTask) return cloudCompleteTask;
    if (!canInsertCloud() || !cloudCurrent() || outcomeLost) return Promise.resolve(cloudFailure('cloud-insert-not-allowed'));
    const previous = cloudProposal.getProposal();
    if (previous?.status === 'uncertain') return Promise.resolve(cloudFailure('insert-replay-required'));
    if (previous && !['prepared', 'confirmed'].includes(previous.status)) return Promise.resolve(cloudFailure('insert-review-required'));
    if (previous?.status === 'confirmed' && !previous.applied) return Promise.resolve(cloudFailure('insert-reload-required'));
    if (hasDivergentCloudProposal()) return Promise.resolve(cloudFailure('insert-proposal-diverged'));
    if (!canSubmitCloudInsert() || !manualStart || document.getElementById('manualEntry').style.display === 'none')
      return Promise.resolve(cloudFailure('operation-pending'));
    const context = cloudContext, ticket = cloudEpoch;
    const current = () => ticket === cloudEpoch && cloudCurrent() && cloudBoundary.applicationContext.isCurrent(context);
    const originControl = ['finishManual', 'manualNext'].map(id => document.getElementById(id)).find(control => control === document.activeElement);
    const task = (async () => {
      if (!previous || previous.applied) {
        if (manualSelected) {
          const entry = validateCurrentEntry();
          if (!entry.entry) { await warnInvalidEntry(entry); if (current()) focusEntryControl(entry.focusTarget ?? document.getElementById('manualChoices').children[0]); return cloudFailure('invalid-insert-entry'); }
          addToDraft(entry);
        } else if (hasPendingEntryFields()) { await warnPendingCompletion(); return cloudFailure('insert-entry-fields-pending'); }
      }
      if (!Object.keys(manualEntries).length) {
        await dialog.warning({ title: 'Nessun turno inserito', message: 'Non hai ancora inserito nessun turno.' });
        return cloudFailure('empty-insert-draft');
      }
      const fingerprint = cloudDraftFingerprint();
      const accepted = await dialog.confirm({ title: 'Salvare i turni?',
        message: 'Confermi il salvataggio dei turni della bozza in questo calendario cloud? I turni già presenti vengono conservati.',
        primaryText: 'Salva turni', secondaryText: 'Annulla' });
      if (!current()) return cloudFailure('stale-request');
      if (!accepted) return cloudFailure('aborted');
      if (fingerprint !== cloudDraftFingerprint()) { choiceNotice = 'Bozza o campi cambiati durante la conferma. Controlla i valori e conferma di nuovo; nessun invio eseguito.'; return cloudFailure('insert-draft-changed'); }
      if (!previous || previous.applied) {
        const prepared = previous ? cloudProposal.prepareNext({ draft: manualEntries }) : cloudProposal.prepare({ draft: manualEntries });
        if (!prepared.ok) {
          choiceNotice = 'Bozza non inviata: controlla tipologie, intervalli e sovrapposizioni con i turni già presenti. Nessuna voce è stata rimossa.';
          return prepared;
        }
        realignNotice = ''; choiceNotice = ''; cloudRebased = false;
      }
      return sendCloudInsert(false);
    })().finally(() => {
      if (cloudCompleteTask === task) cloudCompleteTask = null;
      syncCloudOutcome();
      if (current() && originControl && document.activeElement === document.body && !document.getElementById('appDialog').open) {
        if (!outcomePanel.hidden) outcomeTitle.focus();
        else if (!originControl.disabled && originControl.getClientRects().length) originControl.focus();
      }
    });
    cloudCompleteTask = task; syncCloudOutcome(); return task;
  }

  function prepareCloudInsert() {
    if (outcomeLost) return cloudFailure('insert-reload-required');
    if (!cloudProposal || !cloudMode()) return cloudFailure('cloud-insert-not-allowed');
    if (cloudTask || cloudReviewTask || cloudRealignTask) return cloudFailure('operation-pending');
    if (cloudProposal.getProposal()) return cloudFailure('insert-proposal-pending');
    if (!manualStart || document.getElementById('manualEntry').style.display === 'none') return cloudFailure('insert-day-required');
    // Do not turn unfinished visible fields into entries or erase them implicitly.
    if (hasPendingEntryFields()) return cloudFailure('insert-entry-fields-pending');
    const result = cloudProposal.prepare({ draft: manualEntries });
    if (result.ok) cloudContext = cloudBoundary.applicationContext.getContext();
    syncCloudOutcome();
    return result;
  }

  function hasDivergentCloudProposal() {
    const proposal = cloudCurrent() ? cloudProposal.getProposal() : null;
    return proposal?.status === 'prepared' && (hasPendingEntryFields()
      || JSON.stringify(proposal.draft) !== JSON.stringify(manualEntries));
  }

  function sendCloudInsert(replay) {
    if (choiceTask) return Promise.resolve(cloudFailure('operation-pending'));
    if (cloudRealignTask || cloudExitTask) return Promise.resolve(cloudFailure('operation-pending'));
    if (!cloudProposal || !cloudCurrent()) return Promise.resolve(cloudFailure('stale-request'));
    if (cloudTask) return cloudTask;
    // Never submit an old prepared draft as though it represented the visible editor.
    // Recovery of an already sent operation must retain its original payload instead.
    if (!replay && hasDivergentCloudProposal()) {
      syncCloudOutcome();
      return Promise.resolve(cloudFailure('insert-proposal-diverged'));
    }
    const ticket = cloudEpoch;
    const task = (async () => {
      const operation = await operationCoordinator.run(async () => {
        if (!replay && hasDivergentCloudProposal()) return cloudFailure('insert-proposal-diverged');
        const result = await cloudProposal[replay ? 'replay' : 'save']();
        if (ticket !== cloudEpoch || !cloudCurrent()) return { ok: false, code: 'stale-request', outcome: 'uncertain', replayRequired: true };
        if (!result.ok || result.outcome !== 'confirmed') return result;
        const proposal = cloudProposal.getProposal();
        const applied = cloudProposal.applyConfirmed();
        if (!applied.ok) return { ...result, applied: false, applicationError: applied.code };
        if (!proposal.applied) {
          // Remove only submitted entries that are still identical. Keep later edits.
          const submitted = new Map(Object.entries(proposal.draft).flatMap(([date, entries]) => entries.map(entry => [entry.id, { date, value: JSON.stringify(entry) }])));
          for (const [date, entries] of Object.entries(manualEntries)) {
            manualEntries[date] = entries.filter(entry => submitted.get(entry.id)?.date !== date || submitted.get(entry.id).value !== JSON.stringify(entry));
            if (!manualEntries[date].length) delete manualEntries[date];
          }
          if (manualStart) {
            const date = keyOf(new Date(manualStart.getFullYear(), manualStart.getMonth(), manualStart.getDate() + manualIndex));
            renderDayEntries(date); renderSavedEntries(date);
          }
        }
        return { ...result, applied: true, firstApplication: !proposal.applied,
          remainingDraft: Object.keys(manualEntries).length > 0, fieldsPending: hasPendingEntryFields() };
      });
      const result = operation.started ? operation.result : cloudFailure('operation-pending');
      if (ticket !== cloudEpoch || !cloudCurrent()) return { ok: false, code: 'stale-request', outcome: 'uncertain', replayRequired: true };
      // Presentation follows the receipt/application, outside the coordinator's
      // temporary disabled layout. Later edits must remain in the editor.
      if (result?.ok && result.outcome === 'confirmed' && result.applied
        && result.firstApplication && !result.remainingDraft && !result.fieldsPending
        && !Object.keys(manualEntries).length && !hasPendingEntryFields()
        && document.getElementById('manualPanel').classList.contains('active')
        && document.getElementById('manualEntry').style.display !== 'none') {
        const proposal = cloudProposal.getProposal();
        const lastDate = Object.keys(proposal.draft).sort().pop();
        dayMotion.cancel();
        const motionTicket = stepMotion.prepare(1);
        try {
          if (lastDate) {
            const date = parseKey(lastDate);
            state.shownYear = date.getFullYear(); state.shownMonth = date.getMonth(); state.selectedKey = lastDate;
          }
          hideSections();
          document.getElementById('manualFinish').style.display = 'block';
          stepMotion.play(motionTicket);
          const target = document.getElementById('returnCalendarBtn');
          if (!document.getElementById('appDialog').open && target.isConnected && !target.disabled
            && target.getClientRects().length) target.focus();
          return { ...result, completed: true };
        } finally { stepMotion.discard(motionTicket); }
      }
      return { ...result, completed: false };
    })().finally(() => { if (cloudTask === task) cloudTask = null; syncCloudOutcome(); });
    cloudTask = task; syncCloudOutcome();
    return task;
  }

  function readCloudConflict() {
    const proposal = cloudProposal?.getProposal(), ticket = cloudEpoch;
    if (!cloudCurrent() || proposal?.status !== 'conflict') return Promise.resolve(cloudFailure('insert-conflict-required'));
    if (cloudTask) return Promise.resolve(cloudFailure('operation-pending'));
    if (cloudReviewTask) return cloudReviewTask;
    const task = (async () => {
      let snapshot;
      try { snapshot = structuredClone(await cloudBoundary.persistence.loadCalendarState(proposal.calendarId)); }
      catch { return cloudFailure(ticket === cloudEpoch && cloudCurrent() ? 'snapshot-read-failed' : 'stale-request'); }
      if (ticket !== cloudEpoch || !cloudCurrent()) return cloudFailure('stale-request');
      if (!snapshot) return cloudFailure('calendar-unavailable');
      if (snapshot.calendar?.id !== proposal.calendarId || !Number.isSafeInteger(snapshot.revision)
        || snapshot.revision <= proposal.expectedRevision || snapshot.calendar.revision !== snapshot.revision
        || !snapshot.shifts || typeof snapshot.shifts !== 'object' || Array.isArray(snapshot.shifts)
        || !Array.isArray(snapshot.shiftTypes)) return cloudFailure('invalid-conflict-snapshot');
      // Review only: no installation, operation ID allocation, or automatic re-save.
      return { ok: true, outcome: 'review', snapshot, submittedDraft: proposal.draft, visibleDraft: structuredClone(manualEntries) };
    })().finally(() => { if (cloudReviewTask === task) cloudReviewTask = null; });
    cloudReviewTask = task;
    return task;
  }

  function cloudDraftFingerprint() {
    return JSON.stringify([manualEntries, manualStart?.getTime(), manualIndex, manualSelected, insertionMode,
      document.getElementById('startDate').value, readTimeFields()]);
  }
  function describeCloudEntry(date, entry, types) {
    if (!entry || typeof entry !== 'object') return `${date}: voce non valida`;
    const type = types.find(item => item?.id === entry.typeId);
    const label = type ? `${type.code} – ${type.description}` : `Tipologia ${entry.typeId}`;
    if (entry.kind === 'all-day') return `${date}: ${label}, intera giornata`;
    const interval = getShiftInterval(date, entry);
    return `${date}: ${label}, ${entry.startTime}–${entry.endTime}${interval.valid && interval.endDate !== date ? ` (termina ${interval.endDate})` : ''}`;
  }
  function describeCloudComparison(review) {
    const base = review.base, latest = review.latest, draft = review.draft;
    const lines = (date, shifts, types) => (shifts[date] ?? []).map(entry => describeCloudEntry(date, entry, types));
    const dates = [...new Set([...Object.keys(base.shifts), ...Object.keys(latest.shifts), ...Object.keys(draft)])].sort()
      .filter(date => draft[date]?.length || JSON.stringify(lines(date, base.shifts, base.shiftTypes)) !== JSON.stringify(lines(date, latest.shifts, latest.shiftTypes)));
    return dates.map(date => `${date}\nBase caricata: ${lines(date, base.shifts, base.shiftTypes).join('; ') || 'nessun turno'}.\n`
      + `Ora sul server: ${lines(date, latest.shifts, latest.shiftTypes).join('; ') || 'nessun turno'}.\n`
      + `Bozza proposta: ${lines(date, draft, base.shiftTypes).join('; ') || 'nessuna aggiunta'}.`).join('\n\n');
  }
  function realignCloudInsert() {
    if (choiceTask) return Promise.resolve(cloudFailure('operation-pending'));
    if (cloudRealignTask) return cloudRealignTask;
    if (!cloudCurrent() || cloudTask || cloudExitTask || cloudReviewTask || outcomeLost
      || cloudProposal.getProposal()?.status !== 'conflict') return Promise.resolve(cloudFailure('insert-conflict-required'));
    const ticket = cloudEpoch, fingerprint = cloudDraftFingerprint();
    const current = () => ticket === cloudEpoch && cloudCurrent();
    const owned = document.activeElement === realignOutcome;
    if (owned) outcomeTitle.focus();
    realignNotice = '';
    let review;
    const task = (async () => {
      const read = await readCloudConflict();
      if (!current()) return cloudFailure('stale-request');
      if (!read.ok) { realignNotice = 'Impossibile rileggere il calendario aggiornato. Bozza e campi sono conservati; puoi riprovare.'; return read; }
      if (fingerprint !== cloudDraftFingerprint()) {
        realignNotice = 'La bozza o i campi sono cambiati durante la lettura. Rileggi il confronto prima di confermare.';
        return cloudFailure('insert-draft-changed');
      }
      review = cloudProposal.reviewConflict(read.snapshot, manualEntries);
      if (!review.ok) { realignNotice = 'Il confronto non è più attuale. Nessun dato modificato; rileggi il calendario.'; return review; }
      const summary = describeCloudComparison(review);
      if (!review.canConfirm) {
        const reason = { 'shift-conflict': 'La bozza si sovrappone a un turno remoto o a un’altra voce della bozza.',
          'shift-id-conflict': 'Un identificativo della bozza è già presente sul server.',
          'type-unavailable': 'Una tipologia della bozza non è più disponibile o attiva.',
          'empty-insert-draft': 'La bozza non contiene turni da preparare.' }[review.issue] ?? 'La bozza non è applicabile alla nuova base.';
        const conflicts = (review.problem?.conflicts ?? []).map(item => describeCloudEntry(item.date, item.entry, read.snapshot.shiftTypes)).join('; ');
        await dialog.warning({ title: 'Bozza da rivedere', message: `${reason}${conflicts ? `\nTurni coinvolti: ${conflicts}.` : ''}\n\n${summary}\n\nNessun turno remoto viene rimosso. Modifica i turni in preparazione (Rimuovi e aggiungi la voce corretta), poi rileggi il confronto.` });
        if (!current()) return cloudFailure('stale-request');
        realignNotice = `${reason} Modifica solo la bozza, poi usa di nuovo Riallinea proposta. Nessun dato remoto è stato modificato.`;
        return cloudFailure(review.issue);
      }
      const accepted = await dialog.confirm({ title: 'Riallineare la bozza di inserimento?', primaryText: 'Conferma nuova proposta', secondaryText: 'Annulla',
        message: `Revisione caricata ${cloudProposal.getProposal().expectedRevision}; revisione remota ${read.snapshot.revision}.\n\n${summary}\n\nConfermare adotta la base remota e prepara un nuovo tentativo sulla sua revisione, senza inviarlo. I campi non ancora aggiunti non fanno parte della proposta. Per salvare occorre una successiva conferma esplicita con Completa inserimento.` });
      if (!current()) return cloudFailure('stale-request');
      if (!accepted) { realignNotice = 'Riallineamento annullato: base, bozza e campi restano invariati.'; return cloudFailure('aborted'); }
      if (fingerprint !== cloudDraftFingerprint()) { realignNotice = 'Bozza o campi cambiati: nessuna nuova proposta preparata. Rileggi il confronto.'; return cloudFailure('insert-draft-changed'); }
      const result = cloudProposal.confirmConflict(review.review);
      if (!result.ok) { realignNotice = 'Impossibile preparare la proposta aggiornata. Base e bozza conservate; rileggi il confronto.'; return result; }
      cloudRebased = true; realignNotice = 'Le voci della bozza e i campi sono conservati. Nessun salvataggio automatico.';
      if (manualStart) {
        const date = keyOf(new Date(manualStart.getFullYear(), manualStart.getMonth(), manualStart.getDate() + manualIndex));
        renderSavedEntries(date); renderDayEntries(date);
      }
      return result;
    })().catch(() => {
      if (current()) realignNotice = 'Confronto interrotto. Nessun salvataggio inviato: controlla il riepilogo prima di continuare.';
      return cloudFailure('insert-realignment-failed');
    }).finally(() => {
      if (review?.review) cloudProposal.cancelConflict(review.review);
      if (cloudRealignTask === task) cloudRealignTask = null;
      syncCloudOutcome();
      if (owned && document.activeElement === outcomeTitle && !realignOutcome.hidden && !realignOutcome.disabled) realignOutcome.focus();
    });
    cloudRealignTask = task; syncCloudOutcome(); return task;
  }

  function chooseCloudInsertProposal(mode) {
    if (choiceTask) return choiceTask;
    const proposal = cloudCurrent() ? cloudProposal.getProposal() : null;
    if (!['prepared', 'current'].includes(mode) || !proposal || proposal.sent || proposal.status !== 'prepared'
      || !hasDivergentCloudProposal() || cloudTask || cloudExitTask || cloudReviewTask || cloudRealignTask || outcomeLost)
      return Promise.resolve(cloudFailure('insert-unsent-proposal-required'));
    const ticket = cloudEpoch, fingerprint = cloudDraftFingerprint();
    const button = mode === 'prepared' ? restorePrepared : revisePrepared;
    const owned = document.activeElement === button;
    if (owned) outcomeTitle.focus();
    const current = () => ticket === cloudEpoch && cloudCurrent()
      && cloudProposal.getProposal()?.operationId === proposal.operationId
      && cloudProposal.getProposal()?.status === 'prepared' && !cloudProposal.getProposal()?.sent;
    const lines = draft => Object.keys(draft).sort().flatMap(date => draft[date].map(entry => describeCloudEntry(date, entry, state.shiftTypes))).join('\n') || 'nessuna voce';
    const fields = readTimeFields();
    const selected = state.shiftTypes.find(type => type.id === manualSelected);
    const date = keyOf(new Date(manualStart.getFullYear(), manualStart.getMonth(), manualStart.getDate() + manualIndex));
    const fieldEntry = { typeId: manualSelected, kind: insertionMode === 'timed' ? 'timed' : 'all-day', ...fields };
    const fieldSummary = selected ? describeCloudEntry(date, fieldEntry, state.shiftTypes)
      : `${date}: nessuna tipologia selezionata, modalità ${insertionMode === 'timed' ? 'oraria' : 'giornata intera'}, ${fields.startTime || 'inizio vuoto'}–${fields.endTime || 'fine vuota'}`;
    const summary = `Tentativo preparato:\n${lines(proposal.draft)}\n\nBozza corrente:\n${lines(manualEntries)}\n\nCampi correnti non ancora aggiunti: ${fieldSummary}.`;
    choiceNotice = '';
    const task = (async () => {
      const accepted = await dialog.confirm({ title: mode === 'prepared' ? 'Ripristinare il tentativo preparato?' : 'Rivedere la proposta di inserimento?',
        message: summary + (mode === 'prepared'
          ? '\n\nConfermare sostituisce la bozza di tutte le giornate con il tentativo preparato e azzera i campi non aggiunti: le modifiche successive vengono scartate esplicitamente. ID invariato; nessun invio.'
          : '\n\nConfermare usa la bozza corrente e aggiunge gli eventuali campi pendenti come nuova voce, se validi. Il tentativo mai inviato viene sostituito con un nuovo ID. Nessun salvataggio automatico.'),
        secondaryText: 'Annulla', primaryText: mode === 'prepared' ? 'Ripristina tentativo' : 'Prepara valori correnti' });
      if (!current()) return cloudFailure('stale-request');
      if (!accepted) return cloudFailure('aborted');
      if (fingerprint !== cloudDraftFingerprint()) {
        choiceNotice = 'Bozza o campi cambiati durante il confronto. Nessuna scelta applicata: confronta di nuovo.';
        return cloudFailure('insert-draft-changed');
      }
      if (mode === 'prepared') {
        manualEntries = structuredClone(proposal.draft);
        resetEntryFields();
        showChoices(null);
        choiceNotice = 'Tentativo preparato ripristinato dopo conferma; modifiche successive scartate. ID invariato, nessun invio. Per salvare usa Completa inserimento e conferma.';
      } else {
        const draft = structuredClone(manualEntries);
        let candidate = null;
        if (hasPendingEntryFields()) {
          candidate = validateCurrentEntry();
          if (!candidate.entry) {
            choiceNotice = 'Campi non validi o tipologia non selezionata: correggili prima di rivedere la proposta. Entrambe le versioni sono conservate.';
            return cloudFailure('insert-entry-fields-pending');
          }
          draft[candidate.key] = [...(draft[candidate.key] ?? []), { ...candidate.entry, id: createEntryId() }];
        }
        const result = cloudProposal.revisePrepared(draft);
        if (!result.ok) {
          choiceNotice = 'Proposta non applicabile: controlla tipologie, orari e sovrapposizioni. Tentativo precedente, bozza e campi conservati.';
          return result;
        }
        manualEntries = draft;
        if (candidate) { if (candidate.times) timeBaseline = candidate.times; manualSelected = null; showChoices(null); }
        choiceNotice = 'Nuova proposta preparata con i valori correnti dopo conferma. Nessun invio; per salvare usa Completa inserimento e conferma.';
      }
      if (manualStart) renderDayEntries(keyOf(new Date(manualStart.getFullYear(), manualStart.getMonth(), manualStart.getDate() + manualIndex)));
      return { ok: true, outcome: mode === 'prepared' ? 'proposal-restored' : 'proposal-revised' };
    })().catch(() => {
      if (current()) choiceNotice = 'Scelta interrotta. Nessun salvataggio inviato; rileggi le due versioni.';
      return cloudFailure('insert-choice-failed');
    }).finally(() => {
      if (choiceTask === task) choiceTask = null;
      if (ticket !== cloudEpoch || !cloudCurrent()) return;
      syncCloudOutcome();
      if (owned && document.activeElement === outcomeTitle && !button.hidden && !button.disabled) button.focus();
    });
    choiceTask = task; syncCloudOutcome(); return task;
  }
  restorePrepared?.addEventListener('click', () => chooseCloudInsertProposal('prepared'));
  revisePrepared?.addEventListener('click', () => chooseCloudInsertProposal('current'));
  for (const id of ['startTime', 'endTime']) for (const name of ['input', 'change'])
    document.getElementById(id).addEventListener(name, () => { if (cloudCurrent()) syncCloudOutcome(); });

  const cloudInsert = Object.freeze({ prepare: prepareCloudInsert,
    canUseInsertionControl: id => canInsertCloud() && cloudCurrent() && !outcomeLost
      && (id === 'finishManual' ? canSubmitCloudInsert()
        : ['exitManual', 'cancelManual', 'startTime', 'endTime'].includes(id)
          || (!cloudTask && !cloudCompleteTask && !cloudRealignTask && !choiceTask
            && (!cloudProposal.getProposal() || ['prepared', 'confirmed'].includes(cloudProposal.getProposal()?.status))
            && ['startManual', 'startDate', 'manualChoices', 'manualInsertionModes', 'manualTimedFields', 'addManualEntry', 'manualNext', 'manualBack'].includes(id))),
    save: () => sendCloudInsert(false), replay: () => sendCloudInsert(true), readConflict: readCloudConflict, realign: realignCloudInsert,
    getProposal: () => cloudCurrent() ? cloudProposal.getProposal() : null,
    getDraft: () => cloudCurrent() ? structuredClone(manualEntries) : null,
    hasUncertainOutcome: () => cloudCurrent() && cloudProposal.getProposal()?.status === 'uncertain',
    canReturnToCalendar: () => cloudCurrent() && cloudProposal.getProposal()?.status === 'confirmed'
      && cloudProposal.getProposal()?.applied && document.getElementById('manualFinish').style.display === 'block'
      && !Object.keys(manualEntries).length && !hasPendingEntryFields(),
    syncOutcome: syncCloudOutcome, needsExitConfirmation: needsCloudExitConfirmation, confirmExit: confirmCloudExit,
    canUseRecoveryControl: id => !!cloudBoundary && !outcomePanel?.hidden
      && (outcomeLost || cloudCurrent()) && ((id === 'returnCalendarBtn' && cloudInsert.canReturnToCalendar())
        || ['manualCloudOutcome', 'manualBack', 'exitManual', 'cancelManual', 'startTime', 'endTime'].includes(id)
        || (cloudCurrent() && (['conflict', 'prepared'].includes(cloudProposal.getProposal()?.status) || hasRemainingConfirmedDraft()) && !cloudRealignTask && !choiceTask
          && ['manualDayEntries', 'manualChoices', 'manualTimedFields', 'manualInsertionModes', 'addManualEntry', 'manualNext'].includes(id))),
    leave() {
      const lost = cloudProposal?.leave() ?? { ok: true, mayHaveCommitted: false };
      outcomeLost = outcomeLost || lost.mayHaveCommitted; outcomeAtRisk = false;
      cloudRebased = false; realignNotice = ''; choiceNotice = '';
      cloudEpoch++; cloudContext = null; syncCloudOutcome(); return lost;
    }
  });
  verifyOutcome?.addEventListener('click', async () => {
    if (verifyOutcome.disabled || outcomePanel.hidden || !cloudCurrent() || cloudProposal.getProposal()?.status !== 'uncertain') return;
    const owned = document.activeElement === verifyOutcome;
    if (owned) outcomeTitle.focus();
    await sendCloudInsert(true);
    if (owned && document.activeElement === outcomeTitle && !verifyOutcome.hidden && !verifyOutcome.disabled) verifyOutcome.focus();
  });
  realignOutcome?.addEventListener('click', realignCloudInsert);
  reloadOutcome?.addEventListener('click', async () => {
    if (cloudTask || cloudReviewTask || cloudRealignTask || outcomePanel.hidden) return;
    if (await confirmCloudExit()) reloadPage();
  });
  if (cloudBoundary && pageTarget?.addEventListener) {
    pageTarget.addEventListener('beforeunload', event => {
      if (!needsCloudExitConfirmation()) return;
      event.preventDefault(); event.returnValue = '';
    });
    pageTarget.addEventListener('pagehide', event => {
      if (!event.persisted && (outcomeAtRisk || cloudTask)) cloudInsert.leave();
    });
    pageTarget.addEventListener('pageshow', syncCloudOutcome);
  }
  syncCloudOutcome();

  document.querySelectorAll('input[name="manualInsertionMode"]').forEach(radio => {
    radio.addEventListener('change', event => {
      insertionMode = event.target.value;
      document.getElementById('manualTimedFields').hidden = insertionMode !== 'timed';
      updateAddButton();
    });
  });

  document.getElementById('startManual').addEventListener('click', async () => {
    if (cloudCurrent() && cloudProposal.hasPendingChanges()) return cloudFailure('insert-proposal-pending');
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
    if (hasRemainingConfirmedDraft() && manualIndex === 0) {
      await dialog.warning({ title: 'Modifiche ancora nella bozza',
        message: 'Il tentativo è stato salvato, ma restano modifiche successive non salvate. Restano accessibili fra le giornate: usa Completa inserimento per salvarle dopo una nuova conferma oppure Esci per scartarle dopo conferma.' });
      return;
    }
    if (cloudCurrent() && (cloudTask || cloudRealignTask || ['saving', 'uncertain', 'rejected'].includes(cloudProposal.getProposal()?.status)
      || (cloudProposal.getProposal()?.status === 'conflict' && manualIndex === 0))) {
      await dialog.warning({ title: 'Verifica prima l’esito', message: 'La bozza e i campi restano conservati. Usa Verifica esito prima di tornare alla preparazione; Completa inserimento cloud resta bloccato.' });
      return;
    }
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

  return { open, hasPendingChanges, resetTransientState, cloudInsert };
}
