import { formatDate, keyOf, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';
import { createSharedAxisStepTransition, createFadeThroughTransition } from '../services/motion.js';
import { findShiftConflicts, getShiftInterval } from '../services/shift-utils.js';
import { findActiveTypeCodeDuplicate, getUsableActiveTypes, isUsableTypeRecord, isValidTypeColor } from '../services/type-utils.js';
import { createCloudEditProposal } from '../services/cloud-edit-proposal.js';
import { canEditCloudShift, canManageCloudTypes, canDeleteCloudShift } from '../services/calendar-permissions.js';
import { createCloudSnapshotChangeInterface } from './cloud-snapshot-change.js';

function isTypeRecord(type) {
  return type !== null && typeof type === 'object' && !Array.isArray(type);
}

function copyTypeRecord(type) {
  return isTypeRecord(type) ? { ...type } : type;
}

function captureControlFocus(container) {
  const controls = Array.from(container.querySelectorAll('[data-focus-id]'));
  const index = controls.indexOf(document.activeElement);
  if (index < 0) return null;
  const control = controls[index];
  return {
    control,
    id: control.getAttribute('data-focus-id'),
    action: control.getAttribute('data-focus-action'),
    alternatives: [...controls.slice(index + 1), ...controls.slice(0, index).reverse()]
      .map(button => button.getAttribute('data-focus-id'))
  };
}

function canFocusControl(control) {
  return control?.isConnected && !control.disabled && control.getClientRects().length > 0;
}

function focusControl(control, previous) {
  if (document.getElementById('appDialog').open) return;
  if (document.activeElement !== previous && document.activeElement !== document.body) return;
  if (canFocusControl(control)) control.focus();
}

function restoreControlFocus(snapshot, container, fallback) {
  if (!snapshot) return;
  const controls = Array.from(container.querySelectorAll('[data-focus-id]')).filter(canFocusControl);
  const equivalent = controls.find(button => button.getAttribute('data-focus-id') === snapshot.id
    && button.getAttribute('data-focus-action') === snapshot.action);
  const nearby = [snapshot.id, ...snapshot.alternatives]
    .map(id => controls.find(button => button.getAttribute('data-focus-id') === id))
    .find(Boolean);
  focusControl(equivalent ?? nearby ?? fallback, snapshot.control);
}

function trackCalendarOperations(state) {
  // A controller reset invalidates outstanding actions even after A → B → A.
  let activation = 0;
  return {
    capture() {
      const { activeCalendarId } = state;
      const originActivation = activation;
      return () => state.activeCalendarId === activeCalendarId && activation === originActivation;
    },
    reset() { activation++; }
  };
}

export function createEditController(state, saveState, returnAfterDeletion, operationCoordinator, recoverConflict, {
  cloudBoundary = null, enableCloudEdit = false, enableCloudChanges = false, beforeSnapshotChange = async()=>true,onCloudStateChange=()=>{},
  pageTarget = globalThis.window, reloadPage = () => globalThis.location?.reload()
} = {}) {
  const calendarOperations = trackCalendarOperations(state);
  const cloudProposal = cloudBoundary ? createCloudEditProposal({ state, boundary: cloudBoundary }) : null;
  let cloudDelete=null;
  let cloudTask = null;
  let cloudUiTask = null;
  let confirmedCloudOperation = null;
  let outcomeLost = false;
  let wasUncertain = false;
  let outcomeConfirmed = false;
  let exitTask = null;
  let conflictTask = null;
  let outcomeRebased = false;
  let conflictMessage = '';
  let proposalChoiceTask = null;
  let proposalChoiceNotice = '';
  let proposalChoiceError = '';
  const outcomePanel = document.getElementById('editCloudOutcome');
  const outcomeStatus = document.getElementById('editCloudOutcomeStatus');
  const outcomeTitle = document.getElementById('editCloudOutcomeTitle');
  const verifyOutcome = document.getElementById('verifyCloudEditOutcome');
  const reloadOutcome = document.getElementById('reloadCloudEditOutcome');
  const realignOutcome = document.getElementById('realignCloudEditProposal');
  const proposalChoice = document.getElementById('editCloudProposalChoice');
  const preparedValues = document.getElementById('editCloudPreparedValues');
  const currentValues = document.getElementById('editCloudCurrentValues');
  const restorePrepared = document.getElementById('restoreCloudEditProposal');
  const revisePrepared = document.getElementById('reviseCloudEditProposal');
  function hasUncertainOutcome() {
    return cloudDelete?.hasUncertainOutcome() || cloudProposal?.getProposal()?.status === 'uncertain'
      || (!!cloudTask && wasUncertain);
  }
  function needsCloudExitConfirmation() {
    return cloudBoundary?.applicationContext.getContext()?.backend === 'supabase'
      && (cloudDelete?.needsExitConfirmation() || cloudProposal?.hasPendingChanges() || hasPendingEditFields());
  }
  function fieldsMatchProposal(proposal) {
    return !!proposal && proposal.date === editDateKey && proposal.shiftId === editEntryId
      && editSelected === proposal.proposed.typeId
      && loadedEditFields?.timed === (proposal.proposed.kind === 'timed')
      && (proposal.proposed.kind !== 'timed' || (document.getElementById('editStartTime').value === proposal.proposed.startTime
        && document.getElementById('editEndTime').value === proposal.proposed.endTime));
  }
  function candidateForPrepared(proposal) {
    const candidate = { ...proposal.proposed, typeId: editSelected };
    if (candidate.kind === 'timed') {
      candidate.startTime = document.getElementById('editStartTime').value;
      candidate.endTime = document.getElementById('editEndTime').value;
      delete candidate.endDate;
      const interval = getShiftInterval(proposal.date, candidate);
      if (interval.valid && interval.endDate !== proposal.date) candidate.endDate = interval.endDate;
    }
    return candidate;
  }
  function describeCandidateFields(candidate) {
    return describeEntry(candidate.kind === 'timed' ? { ...candidate,
      startTime: candidate.startTime || 'inizio non impostato', endTime: candidate.endTime || 'fine non impostata' } : candidate);
  }
  function fieldFingerprint() {
    return JSON.stringify([editDateKey, editEntryId, editSelected, loadedEditFields?.timed,
      document.getElementById('editStartTime').value, document.getElementById('editEndTime').value]);
  }
  function syncOutcome() {
    cloudDelete?.sync();
    const remove=document.getElementById('deleteSelectedShift');
    if(cloudUiBlocked()) {
      remove.hidden=!enableCloudChanges || !canDeleteCloudShift(state,cloudBoundary?.applicationContext.getContext()) || !editEntryId;
      remove.disabled=!cloudDelete?.canStart() || !!cloudTask || ['saving','uncertain'].includes(cloudProposal?.getProposal()?.status);
    }
    syncSaveGuard();
    if (!outcomePanel) return;
    const proposal = cloudProposal?.getProposal();
    if (proposal?.status === 'uncertain') wasUncertain = true;
    if (!proposal && wasUncertain) outcomeLost = true;
    const changedPreparedFields = proposal?.status === 'prepared' && !fieldsMatchProposal(proposal);
    if (proposalChoice) {
      proposalChoice.hidden = !changedPreparedFields || outcomeLost;
      preparedValues.textContent = changedPreparedFields && !outcomeLost
        ? `Valori del tentativo preparato: ${describeEntry(proposal.proposed)}.` : '';
      currentValues.textContent = changedPreparedFields && !outcomeLost
        ? `Modifiche successive nei campi: ${describeCandidateFields(candidateForPrepared(proposal))}. Non fanno parte del tentativo preparato.` : '';
      if (restorePrepared) restorePrepared.disabled = !!cloudTask || !!conflictTask || !!exitTask || !!proposalChoiceTask;
      if (revisePrepared) revisePrepared.disabled = !!cloudTask || !!conflictTask || !!exitTask || !!proposalChoiceTask;
    }
    const visible = !!cloudBoundary && (outcomeLost || wasUncertain || outcomeConfirmed || outcomeRebased
      || proposalChoiceError || (proposal && proposalChoiceNotice) || changedPreparedFields || proposal?.status === 'saving' || proposal?.status === 'conflict' || proposal?.status === 'rejected');
    outcomePanel.hidden = !visible;
    if (!visible) { outcomeStatus.textContent = ''; return; }
    const message = outcomeLost
      ? 'Il tentativo non è più recuperabile in questa pagina. Il salvataggio potrebbe essere avvenuto. Ricarica, accedi e riapri il calendario per leggerne lo stato; nessun nuovo invio viene eseguito.'
      : proposalChoiceTask ? 'Confronto tra proposta preparata e valori dei campi. Nessun salvataggio viene inviato.'
      : conflictTask ? 'Lettura del calendario aggiornato e confronto della proposta. Nessuna modifica viene inviata.'
      : cloudTask ? (wasUncertain ? 'Verifica dell’esito in corso. Non viene creato un nuovo salvataggio.' : 'Salvataggio in corso. Attendi la conferma; la proposta resta conservata.')
      : outcomeConfirmed ? 'Salvataggio confermato. Dati e revisione sono stati aggiornati una sola volta.'
      : proposalChoiceError ? proposalChoiceError
      : changedPreparedFields ? 'I campi differiscono dalla proposta preparata. Nessun invio è stato eseguito: occorre ripristinare o rivedere la proposta prima di salvarla. Salva cloud resta disabilitato.'
      : proposalChoiceNotice && proposal ? proposalChoiceNotice
      : outcomeRebased ? 'Proposta riallineata alla revisione letta, ma non salvata. Salva cloud resta disabilitato; nessun secondo salvataggio è stato inviato.'
      : proposal?.status === 'conflict' ? conflictMessage || 'Conflitto certo: il tentativo è stato rifiutato. La proposta è conservata. Usa Riallinea proposta per confrontarla con il calendario aggiornato.'
      : proposal?.status === 'rejected' ? 'Verifica non riuscita. La proposta è conservata. Ricarica e rileggi il calendario prima di modificare ancora.'
      : 'Esito non confermato: i dati potrebbero essere già salvati. La proposta è conservata. Usa Verifica esito per controllare lo stesso tentativo.';
    const displayedMessage = enableCloudEdit && !changedPreparedFields
      ? message.replaceAll('Salva cloud resta disabilitato', 'Usa Salva per inviare esplicitamente la proposta') : message;
    if (outcomeStatus.textContent !== displayedMessage) outcomeStatus.textContent = displayedMessage;
    verifyOutcome.disabled = !!cloudTask || outcomeLost || !hasUncertainOutcome();
    verifyOutcome.hidden = proposal?.status === 'conflict' || outcomeRebased;
    if (realignOutcome) {
      realignOutcome.hidden = proposal?.status !== 'conflict' || outcomeLost;
      realignOutcome.disabled = !!cloudTask || !!conflictTask;
    }
    reloadOutcome.disabled = !!cloudTask || !!conflictTask || !!proposalChoiceTask;
    outcomePanel.setAttribute('aria-busy', String(!!cloudTask || !!conflictTask || !!proposalChoiceTask));
  }
  function loseOutcome() {
    proposalChoiceNotice = '';
    proposalChoiceError = '';
    const lost = cloudProposal?.leave();
    outcomeLost = lost?.mayHaveCommitted === true || outcomeLost || wasUncertain;
    wasUncertain = false;
    outcomeConfirmed = false;
    syncOutcome();
  }
  function discardKnownCloudDraft() {
    proposalChoiceNotice = '';
    proposalChoiceError = '';
    cloudProposal?.leave();
    wasUncertain = false;
    outcomeConfirmed = false;
    outcomeRebased = false;
    conflictMessage = '';
    syncOutcome();
  }
  function confirmCloudExit() {
    if(cloudDelete?.needsExitConfirmation())return cloudDelete.confirmExit().then(accepted=>accepted?confirmCloudEditExitOnly():false);
    return confirmCloudEditExitOnly();
  }
  function confirmCloudEditExitOnly() {
    if (cloudUiTask || cloudTask || conflictTask || proposalChoiceTask) return Promise.resolve(false);
    if (!needsCloudExitConfirmation()) return Promise.resolve(true);
    if (exitTask) return exitTask;
    const uncertain = hasUncertainOutcome();
    const context = cloudBoundary.applicationContext.getContext();
    exitTask = dialog.confirm(uncertain ? { title: 'Uscire con esito non verificato?',
      message: 'I dati potrebbero essere già stati salvati. Uscendo perdi la possibilità di verificare questo tentativo e la proposta in memoria. Non annulli la richiesta: prima di modificare ancora ricarica e riapri il calendario per leggerne lo stato.',
      secondaryText: 'Resta e verifica', primaryText: 'Esci senza annullare il salvataggio'
    } : { title: 'Scartare la proposta cloud?',
      message: 'La proposta non salvata e gli eventuali nuovi valori nei campi andranno persi. Nessun nuovo salvataggio viene inviato. Puoi restare per conservarli.',
      secondaryText: 'Resta qui', primaryText: 'Scarta proposta e continua'
    }).then(confirmed => {
      if (!cloudBoundary.applicationContext.isCurrent(context)) return false;
      if (!confirmed) return false;
      if (uncertain) loseOutcome();
      else discardKnownCloudDraft();
      return true;
    }).finally(() => { exitTask = null; });
    return exitTask;
  }
  const cloudFailure = code => ({ ok: false, code, outcome: 'not-sent' });
  const cloudUiBlocked = () => !!cloudBoundary && cloudBoundary.applicationContext.getContext()?.backend !== 'local';
  function syncSaveGuard() {
    if (cloudBoundary) document.getElementById('saveEdit').disabled = cloudUiBlocked() && !canSaveCloudEdit();
  }
  function canSaveCloudEdit() {
    if (!enableCloudEdit || !canEditCloudShift(state, cloudBoundary?.applicationContext.getContext())
      || !loadedEditFields?.cloudContext || !cloudBoundary.applicationContext.isCurrent(loadedEditFields.cloudContext)
      || !loadedEditFields.isCurrent() || outcomeLost || cloudUiTask || cloudTask || conflictTask || exitTask || proposalChoiceTask) return false;
    const matches = getEntriesById(editEntryId);
    if (matches.length !== 1 || matches[0].date !== editDateKey
      || loadedEditFields.timed !== (matches[0].entry.kind === 'timed')) return false;
    const proposal = cloudProposal.getProposal();
    if (proposal && !['prepared', 'confirmed'].includes(proposal.status)) return false;
    return proposal?.status === 'prepared' ? fieldsMatchProposal(proposal) : hasPendingEditFields();
  }
  const stepMotion = createSharedAxisStepTransition(
    document.getElementById('editStepBody'), document.getElementById('editStepViewport')
  );
  const detailsBody = document.getElementById('editDetailsBody');
  const detailsMotion = createFadeThroughTransition(document.getElementById('editDetailsViewport'), { editor: true });
  let editDateKey = null;
  let editSelected = null;
  let editEntryId = null;
  let loadedEditFields = null;
  const pendingDeletionIds = new Set();

  function hasPendingChanges() {
    return cloudDelete?.needsExitConfirmation() || cloudProposal?.hasPendingChanges() || pendingDeletionIds.size > 0 || hasPendingEditFields();
  }

  function hasPendingEditFields() {
    if (!loadedEditFields) return false;
    if (loadedEditFields.cloudContext && cloudBoundary
      && !cloudBoundary.applicationContext.isCurrent(loadedEditFields.cloudContext)) return false;
    if (editSelected !== loadedEditFields.typeId) return true;
    return loadedEditFields.timed
      && (document.getElementById('editStartTime').value !== loadedEditFields.startTime
        || document.getElementById('editEndTime').value !== loadedEditFields.endTime);
  }

  function resetTransientState() {
    if(cloudDelete?.getProposal() && cloudDelete.needsExitConfirmation())return false;
    cloudDelete?.reset();
    // Generic same-context navigation cannot discard an unresolved cloud handle.
    if (cloudProposal?.hasPendingChanges()) return false;
    if (cloudTask || wasUncertain) outcomeLost = true;
    outcomeConfirmed = false;
    outcomeRebased = false;
    conflictMessage = '';
    cloudProposal?.leave();
    confirmedCloudOperation = null;
    proposalChoiceNotice = '';
    proposalChoiceError = '';
    calendarOperations.reset();
    editDateKey = null;
    editSelected = null;
    editEntryId = null;
    pendingDeletionIds.clear();
    populateEditFields(null);
    hideSections();
    document.getElementById('editSetup').style.display = 'block';
    document.getElementById('editDate').value = state.selectedKey;
    document.getElementById('editDateTitle').textContent = 'Modifica turno';
    document.getElementById('currentShift').textContent = '';
    renderShiftEntries([]);
    document.getElementById('editChoices').replaceChildren();
    syncSaveGuard();
    syncOutcome();
    return true;
  }

  function renderShiftEntries(currentShift) {
    const container = document.getElementById('editTimedEntries');
    const focused = captureControlFocus(container);
    container.innerHTML = '';

    if (!Array.isArray(currentShift) || currentShift.length === 0) {
      container.style.display = 'none';
      restoreControlFocus(focused, container, document.getElementById('editDateTitle'));
      return;
    }

    container.style.display = 'flex';
    const date = editDateKey;
    let activeButton;
    currentShift.forEach(entry => {
      if (entry.kind !== 'all-day' && entry.kind !== 'timed') return;
      const type = state.shiftTypes.find(shiftType => isTypeRecord(shiftType) && shiftType.id === entry.typeId);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'outline-btn';
      button.setAttribute('data-focus-id', entry.id);
      button.setAttribute('aria-pressed', String(entry.id === editEntryId));
      const code = typeof type?.code === 'string' ? type.code : entry.typeId;
      button.textContent = entry.kind === 'timed'
        ? `${code} – ${entry.startTime}-${entry.endTime}`
        : `${code} – Intera giornata`;
      if (entry.id === editEntryId) {
        button.className = 'primary-btn';
        activeButton = button;
      }
      button.addEventListener('click', () => {
        if (document.getElementById('editEntry').style.display === 'none'
          || !Array.from(container.children).includes(button)) return;
        return selectShift(date, entry.id, button);
      });
      container.appendChild(button);
    });
    restoreControlFocus(focused, container, document.getElementById('editDateTitle'));
    return activeButton;
  }

  function populateEditFields(entry) {
    const fields = document.getElementById('editTimedFields');
    const isTimed = entry?.kind === 'timed';
    fields.hidden = !isTimed;
    document.getElementById('deleteSelectedShift').hidden = !entry || (cloudUiBlocked() && (!enableCloudChanges || !canDeleteCloudShift(state,cloudBoundary?.applicationContext.getContext())));
    const startTime = document.getElementById('editStartTime');
    const endTime = document.getElementById('editEndTime');
    startTime.value = isTimed ? entry.startTime || '' : '';
    endTime.value = isTimed ? entry.endTime || '' : '';
    loadedEditFields = entry ? {
      isCurrent: calendarOperations.capture(),
      cloudContext: cloudBoundary?.applicationContext.getContext(),
      typeId: entry.typeId,
      timed: isTimed,
      startTime: startTime.value,
      endTime: endTime.value
    } : null;
  }

  async function showIntervalWarning(result) {
    await dialog.warning({
      title: 'Orario non valido',
      message: result.error || 'L’intervallo del turno non è valido.'
    });
  }

  async function showConflictWarning(result) {
    const dates = [...new Set(result.conflicts.map(conflict => conflict.date))];
    await dialog.warning({
      title: 'Conflitto tra turni',
      message: `Il nuovo intervallo si sovrappone a un altro turno${dates.length ? ` nelle giornate ${dates.join(', ')}` : ''}. Nessun dato è stato modificato.`
    });
  }

  function describeEntry(entry, types = state.shiftTypes) {
    const type = types.find(item => isTypeRecord(item) && item.id === entry?.typeId);
    const typeLabel = type
      ? `${typeof type.code === 'string' ? type.code : entry.typeId} – ${typeof type.description === 'string' ? type.description : 'descrizione non disponibile'}`
      : String(entry?.typeId ?? 'tipologia non disponibile');
    return entry?.kind === 'timed'
      ? `${typeLabel}, ${entry.startTime}–${entry.endTime}${entry.endDate ? ` (termina il ${formatDate(entry.endDate)})` : ''}`
      : `${typeLabel}, intera giornata`;
  }

  function getEntriesById(id) {
    const matches = [];
    for (const [date, entries] of Object.entries(state.shifts)) {
      if (!Array.isArray(entries)) continue;
      entries.forEach((entry, index) => {
        if (entry?.id === id) matches.push({ date, entries, entry, index });
      });
    }
    return matches;
  }

  function refreshSelectedShiftView() {
    const entries = Array.isArray(state.shifts[editDateKey]) ? state.shifts[editDateKey] : [];
    renderShiftEntries(entries);
    showChoices();
    const matches = getEntriesById(editEntryId);
    if (matches.length !== 1 || matches[0].date !== editDateKey) {
      document.getElementById('currentShift').textContent = matches.length === 0
        ? 'Il turno selezionato non è più presente nel calendario aggiornato.'
        : 'Il turno selezionato non è identificabile in modo univoco nel calendario aggiornato.';
      return matches.length === 0 ? null : undefined;
    }
    document.getElementById('currentShift').textContent = `Turno attuale: ${describeEntry(matches[0].entry)}`;
    return matches[0].entry;
  }

  async function recoverEditConflict(context) {
    if (!context.isCurrent()) return false;
    if (typeof recoverConflict !== 'function') {
      await dialog.error({
        title: 'Il calendario è stato aggiornato',
        message: 'La modifica non è stata salvata. I valori proposti restano nel pannello, ma occorre ricaricare il calendario prima di continuare.'
      });
      return false;
    }
    const reloaded = await recoverConflict(context);
    if (!context.isCurrent()) return false;
    if (reloaded) {
      for (const id of pendingDeletionIds) {
        if (getEntriesById(id).length === 0) pendingDeletionIds.delete(id);
      }
    }
    return reloaded;
  }

  async function reconcileEditAfterReload(originalEntry, proposal, isCurrent) {
    if (!await recoverEditConflict({ operation: 'edit', isCurrent }) || !isCurrent()) return;
    const latestEntry = refreshSelectedShiftView();
    if (latestEntry === null) {
      await dialog.warning({
        title: 'Turno non più presente',
        message: 'Il turno è stato eliminato o non è più identificabile dopo il riallineamento. I valori proposti restano nel pannello, ma non possono ricreare il turno.'
      });
      return;
    }
    if (latestEntry === undefined) {
      await dialog.warning({
        title: 'Turno non identificabile',
        message: 'L’ID del turno non è univoco dopo il riallineamento. I valori proposti restano nel pannello, ma non è possibile salvarli in sicurezza.'
      });
      return;
    }
    if (JSON.stringify(latestEntry) !== JSON.stringify(originalEntry)) {
      await dialog.warning({
        title: 'Turno aggiornato in un’altra sessione',
        message: `Valori ora salvati: ${describeEntry(latestEntry)}. Valori proposti da te: ${describeEntry(proposal)}. La tua proposta resta nei campi; confronta i valori e salva di nuovo soltanto con una nuova azione esplicita.`
      });
    }
  }

  async function reconcileDeleteAfterReload(originalEntry, isCurrent) {
    if (!await recoverEditConflict({ operation: 'delete', isCurrent }) || !isCurrent()) return;
    const latestEntry = refreshSelectedShiftView();
    if (latestEntry === null) {
      await dialog.info({
        title: 'Turno già eliminato',
        message: 'Il turno che intendevi eliminare non è più presente. Non è stata eseguita un’altra scrittura.'
      });
      return;
    }
    if (latestEntry === undefined) {
      await dialog.warning({
        title: 'Turno non identificabile',
        message: 'L’ID del turno non è univoco dopo il riallineamento. Nessuna eliminazione è stata eseguita.'
      });
      return;
    }
    if (JSON.stringify(latestEntry) !== JSON.stringify(originalEntry)) {
      await dialog.warning({
        title: 'Turno aggiornato in un’altra sessione',
        message: `Il turno è ora: ${describeEntry(latestEntry)}. Nessuna eliminazione è stata eseguita dopo il riallineamento. Verifica questi dati e avvia una nuova eliminazione con conferma.`
      });
    }
  }

  function hideSections() {
    detailsMotion.cancel();
    stepMotion.cancel();
    document.getElementById('editSetup').style.display = 'none';
    document.getElementById('editEntry').style.display = 'none';
    document.getElementById('editDone').style.display = 'none';
  }

  function showChoices() {
    const container = document.getElementById('editChoices');
    const focused = captureControlFocus(container);
    container.innerHTML = '';

    const selectedType = state.shiftTypes.find(type => isTypeRecord(type) && type.id === editSelected);
    const availableTypes = state.shiftTypes.filter(type => isUsableTypeRecord(type) && type.archived !== true);
    if (isUsableTypeRecord(selectedType) && selectedType.archived === true) availableTypes.unshift(selectedType);

    availableTypes.forEach(type => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'shift-choice';
      if (type.id === editSelected) button.classList.add('selected');
      button.setAttribute('data-focus-id', type.id);
      button.setAttribute('aria-pressed', String(type.id === editSelected));
      const archivedCurrent = type.archived === true && type.id === editSelected;
      button.innerHTML = `<strong>${escapeHtml(type.code)}</strong><small>${escapeHtml(type.description)}</small>${archivedCurrent ? '<small>Archiviata · tipologia attuale</small>' : ''}`;
      button.disabled = archivedCurrent;
      button.addEventListener('click', () => {
        if (document.getElementById('editEntry').style.display === 'none'
          || !Array.from(container.children).includes(button)) return;
        if (cloudProposal?.hasPendingChanges() && cloudProposal.getProposal()?.status !== 'prepared') return;
        editSelected = type.id;
        showChoices();
        if (cloudBoundary) { proposalChoiceError = ''; syncOutcome(); }
      });
      container.appendChild(button);
    });
    restoreControlFocus(focused, container, document.getElementById('editDateTitle'));
  }

  function open() {
    if (loadedEditFields?.cloudContext && cloudBoundary
      && !cloudBoundary.applicationContext.isCurrent(loadedEditFields.cloudContext)) resetTransientState();
    hideSections();
    document.getElementById('editSetup').style.display = 'block';
    document.getElementById('editDate').value = state.selectedKey;
    syncSaveGuard();
  }

  async function resolveShift(date, id) {
    if (typeof id !== 'string' || !id.trim()) {
      await dialog.warning({ title: 'Identificativo non valido', message: 'Il turno non è identificabile in modo sicuro.' });
      return null;
    }
    const matches = getEntriesById(id);
    if (matches.length > 1) {
      await dialog.warning({ title: 'Identificativo non univoco', message: 'Il turno non è identificabile in modo sicuro.' });
      return null;
    }
    const match = matches[0];
    if (!match || match.date !== date) {
      await dialog.warning({ title: 'Turno non disponibile', message: 'Il turno selezionato non è più presente in questa giornata. La proposta non è stata modificata.' });
      return null;
    }
    if (match.entry.kind !== 'all-day' && match.entry.kind !== 'timed') {
      await dialog.warning({ title: 'Turno non valido', message: 'Il turno selezionato ha un formato non compatibile.' });
      return null;
    }
    return match;
  }

  async function selectShift(date, id, trigger, direct) {
    if (loadedEditFields?.cloudContext && cloudBoundary
      && !cloudBoundary.applicationContext.isCurrent(loadedEditFields.cloudContext)) resetTransientState();
    let motionTicket;
    let detailsTicket;
    let detailsChanged = false;
    try {
      const focusOrigin = document.activeElement;
      const dateField = document.getElementById('editDate');
      const fromSetup = trigger === document.getElementById('loadEdit');
      const section = document.getElementById(fromSetup ? 'editSetup' : 'editEntry');
      let isCurrent = calendarOperations.capture();
      const canContinue = () => isCurrent() && (direct ? direct.canOpen()
        : section.style.display !== 'none' && (!fromSetup || dateField.value === date));

      if (fromSetup) motionTicket = stepMotion.prepare(1);
      const switchingDetails = !direct && !fromSetup && date === editDateKey && id !== editEntryId;
      if (switchingDetails) {
        stepMotion.cancel();
        detailsTicket = detailsMotion.prepare(detailsBody);
      }
      const operation = await operationCoordinator.run(async () => {
        if (!canContinue() || (loadedEditFields && !loadedEditFields.isCurrent())) return;
        if (!date) {
          await dialog.warning({ title: 'Data mancante', message: 'Seleziona una data.' });
          return direct ? undefined : dateField;
        }
        if (direct && (typeof date !== 'string' || keyOf(parseKey(date)) !== date)) {
          await dialog.warning({ title: 'Data non valida', message: 'La data del turno selezionato non è valida.' });
          return;
        }
        if (fromSetup) {
          if (date === editDateKey && editEntryId !== null) {
            id = editEntryId;
          } else {
            const entries = state.shifts[date];
            if (!Array.isArray(entries) || entries.length === 0) {
              await dialog.warning({ title: 'Nessun turno trovato', message: 'Per questa data non risulta inserito nessun turno.' });
              return dateField;
            }
            id = entries[0]?.id;
          }
        }

        let match = await resolveShift(date, id);
        if (!canContinue() || !match) return trigger;
        const sameShift = editDateKey === date && editEntryId === id;
        const cloudPending = cloudProposal?.hasPendingChanges();
        // No generic "discard" confirmation is sufficient for an uncertain commit.
        if (cloudPending && (!sameShift || loadedEditFields?.timed !== (match.entry.kind === 'timed'))) {
          if (fromSetup) dateField.value = editDateKey;
          if (hasUncertainOutcome()) await dialog.warning({ title: 'Esito non verificato',
            message: 'La proposta resta associata al turno attuale. Usa Verifica esito oppure ricarica la pagina e rileggi il calendario prima di cambiare turno. Il salvataggio potrebbe essere già avvenuto.' });
          return;
        }
        const pending = cloudPending || (direct ? hasPendingChanges() : hasPendingEditFields());
        const sameKind = loadedEditFields?.timed === (match.entry.kind === 'timed');
        const preserveProposal = pending && sameShift && sameKind;

        if (pending && !preserveProposal) {
          const confirmed = await dialog.confirm({
            title: 'Scartare la modifica del turno?',
            message: sameShift
              ? 'Il turno ha cambiato modalità. Caricare il turno aggiornato scarterà la proposta non salvata.'
              : 'Hai modifiche non salvate al turno selezionato. Cambiare turno scarterà la proposta.',
            secondaryText: 'Resta qui',
            primaryText: 'Scarta e continua'
          });
          if (!canContinue()) return;
          if (!confirmed) {
            if (fromSetup) dateField.value = editDateKey;
            return trigger;
          }
          match = await resolveShift(date, id);
          if (!canContinue() || !match) return trigger;
        }

        const changedRecord = switchingDetails && !sameShift;
        if (!preserveProposal) {
          calendarOperations.reset();
          isCurrent = calendarOperations.capture();
          if (direct) pendingDeletionIds.clear();
          editDateKey = date;
          editEntryId = id;
          editSelected = match.entry.typeId;
          populateEditFields(match.entry);
        }

        if (direct) dateField.value = date;
        hideSections();
        document.getElementById('editEntry').style.display = 'block';
        document.getElementById('editDateTitle').textContent = formatDate(date);
        document.getElementById('currentShift').textContent = 'Turno attuale: ' + describeEntry(match.entry);
        const activeButton = renderShiftEntries(match.entries);
        showChoices();
        syncSaveGuard();
        direct?.onOpen();
        detailsChanged = changedRecord;
        return activeButton;
      });

      if (!isCurrent() || !operation.result) return false;
      if (fromSetup && document.getElementById('editEntry').style.display !== 'none') stepMotion.play(motionTicket);
      if (detailsChanged) detailsMotion.play(detailsTicket, detailsBody);
      focusControl(operation.result, focusOrigin);
      return true;
    } finally {
      stepMotion.discard(motionTicket);
      detailsMotion.discard(detailsTicket);
    }
  }

  function openForShift(date, shiftId, { canOpen = () => true, onOpen = () => {} } = {}) {
    return selectShift(date, shiftId, undefined, { canOpen, onOpen });
  }

  const loadEdit = document.getElementById('loadEdit');
  loadEdit.addEventListener('click', () => {
    if (document.getElementById('editSetup').style.display === 'none') return;
    return selectShift(document.getElementById('editDate').value, undefined, loadEdit);
  });

  document.getElementById('backEdit').addEventListener('click', async () => {
    detailsMotion.cancel();
    let motionTicket;
    try {
      const isCurrent = calendarOperations.capture();
      if (document.getElementById('editEntry').style.display !== 'none') motionTicket = stepMotion.prepare(-1);
      const operation = await operationCoordinator.run(() => {
        if (!isCurrent() || document.getElementById('editEntry').style.display === 'none') return false;
        hideSections();
        document.getElementById('editSetup').style.display = 'block';
        return true;
      });
      if (isCurrent() && operation.result) {
        stepMotion.play(motionTicket);
        document.getElementById('editDate').focus();
      }
    } finally {
      stepMotion.discard(motionTicket);
    }
  });

  async function getSelectedEntryForDeletion() {
    if (loadedEditFields && !loadedEditFields.isCurrent()) return null;
    const entries = state.shifts[editDateKey];
    if (!editDateKey || !Array.isArray(entries) || entries.length === 0) {
      await dialog.warning({ title: 'Giornata non disponibile', message: 'Per questa data non risulta più presente alcun turno.' });
      return null;
    }

    const index = entries.findIndex(entry => entry?.id === editEntryId);
    if (index < 0) {
      await dialog.warning({ title: 'Turno non disponibile', message: 'Il turno selezionato non è più presente. Ricarica la giornata e riprova.' });
      return null;
    }
    if (typeof editEntryId !== 'string' || !editEntryId.trim()) {
      await dialog.warning({ title: 'Identificativo non valido', message: 'Non è possibile identificare il turno in modo sicuro. Nessun dato è stato modificato.' });
      return null;
    }

    const matchingIds = Object.values(state.shifts)
      .flatMap(dayEntries => Array.isArray(dayEntries) ? dayEntries : [])
      .filter(entry => entry?.id === editEntryId);
    if (matchingIds.length !== 1) {
      await dialog.warning({ title: 'Identificativo non univoco', message: 'Non è possibile identificare il turno in modo sicuro. Nessun dato è stato modificato.' });
      return null;
    }

    return { entries, index, entry: entries[index] };
  }

  document.getElementById('deleteSelectedShift').addEventListener('click', async () => {
    if (cloudUiBlocked()) return deleteCloudShift();
    const isCurrent = calendarOperations.capture();
    const operation = await operationCoordinator.run(async () => {
    if (!isCurrent()) return;
    const selected = await getSelectedEntryForDeletion();
    if (!selected || !isCurrent()) return;

    const type = state.shiftTypes.find(item => isTypeRecord(item) && item.id === selected.entry.typeId);
    const typeName = type ? `${type.code} – ${type.description}` : selected.entry.typeId;
    const shiftTime = selected.entry.kind === 'timed'
      ? `, ${selected.entry.startTime}–${selected.entry.endTime}`
      : ', intera giornata';
    const confirmed = await dialog.danger({
      title: 'Conferma eliminazione turno',
      message: `Vuoi eliminare il turno ${typeName}${shiftTime} del ${formatDate(editDateKey)}?`
    });
    if (!confirmed || !isCurrent()) return;

    const current = await getSelectedEntryForDeletion();
    if (!current || !isCurrent()) return;

    const originalShifts = { ...state.shifts };
    const selectedSnapshot = { ...current.entry };
    const nextEntries = [...current.entries];
    nextEntries.splice(current.index, 1);

    if (nextEntries.length === 0) delete state.shifts[editDateKey];
    else state.shifts[editDateKey] = nextEntries;

    let result;
    try {
      result = await saveState(state);
    } catch (error) {
      state.shifts = originalShifts;
      await dialog.error({ title: 'Eliminazione non salvata', message: `Il turno non è stato eliminato: ${error?.message || String(error)}` });
      return;
    }

    if (!result?.ok) {
      state.shifts = originalShifts;
      if (result?.status === 'calendar-not-found') {
        pendingDeletionIds.add(selectedSnapshot.id);
        return { calendarMissing: true };
      }
      if (result?.status === 'conflict' || result?.status === 'pending-realignment') {
        pendingDeletionIds.add(selectedSnapshot.id);
        return { recoverConflict: true, selectedSnapshot };
      }
      await dialog.error({
        title: 'Eliminazione non salvata',
        message: `Il turno non è stato eliminato: ${result?.error?.message || 'esito del salvataggio non valido.'}`
      });
      return;
    }

    pendingDeletionIds.delete(selectedSnapshot.id);
    loadedEditFields = null;
    const deletedDate = parseKey(editDateKey);
    state.shownYear = deletedDate.getFullYear();
    state.shownMonth = deletedDate.getMonth();
    state.selectedKey = editDateKey;

    if (result.warning) {
      await dialog.warning({ title: 'Eliminazione salvata con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });
    }
    await dialog.success({ title: 'Turno eliminato', message: 'Il turno selezionato è stato eliminato correttamente.' });
    if (isCurrent()) {
      if (hasPendingChanges()) calendarOperations.reset();
      else resetTransientState();
      returnAfterDeletion();
    }
    return { recoverConflict: false };
    });
    if (!isCurrent()) return;
    if (!operation.started) {
      await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
      return;
    }
    if (operation.result?.calendarMissing) {
      await recoverEditConflict({ operation: 'delete', calendarMissing: true, isCurrent });
    } else if (operation.result?.recoverConflict) {
      await reconcileDeleteAfterReload(operation.result.selectedSnapshot, isCurrent);
    }
  });

  document.getElementById('saveEdit').addEventListener('click', async () => {
    if (cloudUiBlocked()) return saveCloudFromUI(false);
    detailsMotion.cancel();
    const motionTicket = document.getElementById('editEntry').style.display !== 'none'
      ? stepMotion.prepare(1) : null;
    try {
      const isCurrent = calendarOperations.capture();
      const operation = await operationCoordinator.run(async () => {
      if (!isCurrent()) return;
      if (loadedEditFields && !loadedEditFields.isCurrent()) return;
      if (!editSelected) {
        await dialog.warning({ title: 'Tipologia mancante', message: 'Seleziona il nuovo turno.' });
        return;
      }

      const currentShift = state.shifts[editDateKey];
      if (!Array.isArray(currentShift) || currentShift.length === 0) {
        await dialog.warning({ title: 'Nessun turno trovato', message: 'Per questa data non risulta inserito nessun turno.' });
        return;
      }
      const selectedIndex = currentShift.findIndex(entry => entry.id === editEntryId);
      if (selectedIndex < 0) {
        await dialog.warning({ title: 'Turno non disponibile', message: 'Il turno selezionato non è più disponibile. Ricarica la giornata e riprova.' });
        return;
      }

      const matchingIds = Object.values(state.shifts)
        .flatMap(entries => Array.isArray(entries) ? entries : [])
        .filter(entry => entry?.id === editEntryId);
      if (matchingIds.length !== 1) {
        await dialog.warning({ title: 'Identificativo non univoco', message: 'Non è possibile identificare il turno in modo sicuro. Nessun dato è stato modificato.' });
        return;
      }

      const selectedEntry = currentShift[selectedIndex];
      if (selectedEntry.kind !== 'all-day' && selectedEntry.kind !== 'timed') {
        await dialog.warning({ title: 'Turno non valido', message: 'La voce selezionata non ha un formato canonico valido.' });
        return;
      }
      if (loadedEditFields && loadedEditFields.timed !== (selectedEntry.kind === 'timed')) {
        await dialog.warning({
          title: 'Modalità del turno cambiata',
          message: 'Il turno è cambiato dopo il caricamento. Torna alla scelta della data e carica il turno aggiornato prima di salvare.'
        });
        return;
      }

      const candidateType = state.shiftTypes.find(type => isTypeRecord(type) && type.id === editSelected);
      const isActiveUsableType = getUsableActiveTypes(state.shiftTypes).some(type => type.id === editSelected);
      const isUnchangedArchivedType = selectedEntry.typeId === editSelected
        && isUsableTypeRecord(candidateType)
        && candidateType.archived === true
        && state.shiftTypes.filter(type => isTypeRecord(type) && type.id === editSelected).length === 1;
      if (!isActiveUsableType && !isUnchangedArchivedType) {
        await dialog.warning({
          title: 'Tipologia non disponibile',
          message: 'La tipologia proposta non è più attiva o non è identificabile in modo univoco. Scegline una disponibile; nessun dato è stato modificato.'
        });
        return;
      }

      const candidate = { ...selectedEntry, typeId: editSelected };
      if (candidate.kind === 'timed') {
        candidate.startTime = document.getElementById('editStartTime').value;
        candidate.endTime = document.getElementById('editEndTime').value;
        delete candidate.endDate;
      }

      const interval = getShiftInterval(editDateKey, candidate);
      if (!interval.valid) {
        await showIntervalWarning(interval);
        return;
      }

      if (candidate.kind === 'timed' && interval.endDate !== editDateKey) {
        candidate.endDate = interval.endDate;
      }

      const validation = findShiftConflicts(state.shifts, editDateKey, candidate, { excludeId: editEntryId });
      if (!validation.valid) {
        if (validation.error) await showIntervalWarning(validation);
        else await showConflictWarning(validation);
        return;
      }

      const originalShifts = { ...state.shifts };
      const originalEntry = { ...selectedEntry };
      const proposal = { ...candidate };
      state.shifts[editDateKey] = currentShift.map((entry, index) => index === selectedIndex ? candidate : entry);
      let result;
      try {
        result = await saveState(state);
      } catch (error) {
        state.shifts = originalShifts;
        await dialog.error({ title: 'Modifica non salvata', message: `Modifica non salvata: ${error?.message || String(error)}` });
        return;
      }
      if (!result?.ok) {
        state.shifts = originalShifts;
        if (result?.status === 'calendar-not-found') return { calendarMissing: true };
        if (result?.status === 'conflict' || result?.status === 'pending-realignment') return { recoverConflict: true, originalEntry, proposal };
        await dialog.error({ title: 'Modifica non salvata', message: `Modifica non salvata: ${result?.error?.message || 'esito del salvataggio non valido.'}` });
        return;
      }
      loadedEditFields = null;
      if (result.warning) await dialog.warning({ title: 'Modifica salvata con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });

      const date = parseKey(editDateKey);
      state.shownYear = date.getFullYear();
      state.shownMonth = date.getMonth();
      state.selectedKey = editDateKey;

      hideSections();
      document.getElementById('editDone').style.display = 'block';
      return { recoverConflict: false, completed: true };
      });
      if (!isCurrent()) return;
      if (operation.result?.completed) {
        stepMotion.play(motionTicket);
        const target = document.getElementById('returnAfterEdit');
        if (!document.getElementById('appDialog').open && target.isConnected && !target.disabled
          && document.getElementById('editPanel').classList.contains('active')
          && target.getClientRects().length) target.focus();
      }
      if (!operation.started) {
        await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
        return;
      }
      if (operation.result?.calendarMissing) {
        await recoverEditConflict({ operation: 'edit', calendarMissing: true, isCurrent });
      } else if (operation.result?.recoverConflict) {
        await reconcileEditAfterReload(operation.result.originalEntry, operation.result.proposal, isCurrent);
      }
    } finally { stepMotion.discard(motionTicket); }
  });

  // Only this explicit UI path can start a cloud edit. Recovery replays the
  // immutable attempt; neither conflict review nor proposal choice sends it.
  function saveCloudFromUI(replay) {
    if (cloudUiTask) return cloudUiTask;
    if (!enableCloudEdit || !canEditCloudShift(state, cloudBoundary?.applicationContext.getContext())
      || !loadedEditFields?.isCurrent() || !cloudBoundary.applicationContext.isCurrent(loadedEditFields.cloudContext)
      || outcomeLost || cloudTask || conflictTask || exitTask || proposalChoiceTask
      || (replay ? !hasUncertainOutcome() : !canSaveCloudEdit())) return Promise.resolve(cloudFailure('cloud-edit-unavailable'));
    const context = loadedEditFields.cloudContext;
    const date = editDateKey, id = editEntryId;
    const originFocus = document.activeElement;
    const current = () => cloudBoundary.applicationContext.isCurrent(context)
      && loadedEditFields?.isCurrent() && editDateKey === date && editEntryId === id;
    detailsMotion.cancel();
    const ticket = stepMotion.prepare(1);
    // Defer execution until the task is installed: reentrant clicks cannot
    // allocate another operation, even while the coordinator toggles controls.
    const task = Promise.resolve().then(() => operationCoordinator.run(async () => {
      if (!current()) return cloudFailure('stale-context');
      const pending = cloudProposal.getProposal();
      if (!replay && (!pending || pending.status === 'confirmed')) {
        outcomeConfirmed = false;
        proposalChoiceError = '';
        const prepared = prepareCloudEdit();
        if (!prepared.ok) {
          proposalChoiceError = 'Proposta non valida: controlla tipologia, orari e sovrapposizioni. Nessun dato è stato inviato.';
          syncOutcome();
          outcomeTitle?.focus();
          return prepared;
        }
      }
      return sendCloudEdit(replay);
    })).then(operation => {
      const result = operation.result;
      if (!current()) return result;
      if (result?.ok && cloudBoundary.cloudSave.isCurrent(result)
        && cloudProposal.getProposal()?.status === 'confirmed' && !hasPendingEditFields()) {
        const selected = parseKey(date);
        state.selectedKey = date; state.shownYear = selected.getFullYear(); state.shownMonth = selected.getMonth();
        hideSections();
        document.getElementById('editDone').style.display = 'block';
        stepMotion.play(ticket);
        const target = document.getElementById('returnAfterEdit');
        if (!document.getElementById('appDialog').open && target.isConnected && !target.disabled
          && document.getElementById('editPanel').classList.contains('active') && target.getClientRects().length) target.focus();
      } else if (result && !result.ok && originFocus === document.getElementById('saveEdit')
        && (document.activeElement === originFocus || document.activeElement === document.body)) {
        outcomeTitle?.focus();
      }
      return result;
    }).finally(() => {
      if (cloudUiTask === task) cloudUiTask = null;
      stepMotion.discard(ticket);
      syncOutcome();
    });
    cloudUiTask = task;
    syncOutcome();
    return task;
  }
  function prepareCloudEdit() {
    if (conflictTask || exitTask || proposalChoiceTask) return cloudFailure('operation-pending');
    if (outcomeLost) return cloudFailure('cloud-edit-reload-required');
    if (!cloudProposal || !loadedEditFields?.cloudContext
      || !cloudBoundary.applicationContext.isCurrent(loadedEditFields.cloudContext)
      || !loadedEditFields.isCurrent()) return cloudFailure('cloud-edit-context-required');
    const matches = getEntriesById(editEntryId);
    if (matches.length !== 1 || matches[0].date !== editDateKey) return cloudFailure('invalid-edit-target');
    const previous = cloudProposal.getProposal();
    if (previous?.status === 'confirmed') cloudProposal.leave();
    const candidate = { ...matches[0].entry, typeId: editSelected };
    if (candidate.kind === 'timed') {
      candidate.startTime = document.getElementById('editStartTime').value;
      candidate.endTime = document.getElementById('editEndTime').value;
      delete candidate.endDate;
      const interval = getShiftInterval(editDateKey, candidate);
      if (!interval.valid) return cloudFailure('invalid-interval');
      if (interval.endDate !== editDateKey) candidate.endDate = interval.endDate;
    }
    const result = cloudProposal.prepare({ date: editDateKey, shiftId: editEntryId, entry: candidate });
    if (result.ok) { outcomeConfirmed = false; proposalChoiceNotice = ''; proposalChoiceError = ''; syncOutcome(); }
    return result;
  }
  function sendCloudEdit(replay) {
    if (conflictTask || exitTask || proposalChoiceTask) return Promise.resolve(cloudFailure('operation-pending'));
    if (outcomeLost) return Promise.resolve(cloudFailure('cloud-edit-reload-required'));
    if (!cloudProposal) return Promise.resolve(cloudFailure('cloud-edit-context-required'));
    if (cloudTask) return cloudTask;
    const proposal = cloudProposal.getProposal();
    if (!replay && proposal?.status === 'prepared' && !fieldsMatchProposal(proposal)) {
      syncOutcome();
      return Promise.resolve(cloudFailure('edit-proposal-changed'));
    }
    const task = (replay ? cloudProposal.replay() : cloudProposal.save()).then(result => {
      const proposal = cloudProposal.getProposal();
      if (result.ok && cloudBoundary.cloudSave.isCurrent(result) && proposal?.status === 'confirmed'
        && result.operationId !== confirmedCloudOperation
        && proposal.date === editDateKey && proposal.shiftId === editEntryId
        && cloudBoundary.applicationContext.isCurrent(loadedEditFields?.cloudContext)) {
        confirmedCloudOperation = result.operationId;
        outcomeConfirmed = true;
        outcomeRebased = false;
        wasUncertain = false;
        // Saved baseline is the frozen proposal, never newer unsaved field values.
        loadedEditFields = { ...loadedEditFields, typeId: proposal.proposed.typeId,
          timed: proposal.proposed.kind === 'timed', startTime: proposal.proposed.startTime ?? '',
          endTime: proposal.proposed.endTime ?? '' };
      }
      return result;
    }).finally(() => { if (cloudTask === task) cloudTask = null; syncOutcome(); });
    cloudTask = task;
    syncOutcome();
    return task;
  }
  function realignCloudEdit() {
    if (conflictTask) return conflictTask;
    if (exitTask || proposalChoiceTask) return Promise.resolve(cloudFailure('operation-pending'));
    if (!cloudProposal || cloudTask || outcomeLost || cloudProposal.getProposal()?.status !== 'conflict') {
      return Promise.resolve(cloudFailure('edit-conflict-required'));
    }
    const date = editDateKey, id = editEntryId;
    const context = loadedEditFields?.cloudContext;
    const current = () => cloudBoundary.applicationContext.isCurrent(context)
      && editDateKey === date && editEntryId === id;
    const ownedFocus = !!realignOutcome && document.activeElement === realignOutcome;
    if (ownedFocus) outcomeTitle.focus();
    conflictMessage = '';
    const task = (async () => {
      const review = await cloudProposal.readConflict();
      if (!current()) { cloudProposal.cancelConflict(review.review); return cloudFailure('stale-request'); }
      if (!review.ok) {
        conflictMessage = 'Impossibile rileggere il calendario aggiornato. La proposta è conservata; puoi riprovare il riallineamento o ricaricare la pagina.';
        return review;
      }
      const describe = (entry, type) => entry ? describeEntry(entry, type ? [type] : []) : 'Turno non più presente';
      const summary = `Turno originale: ${describe(review.original, review.originalType)}.\nOra sul server: ${describe(review.current, review.currentType)}.\nProposta conservata: ${describe(review.proposed, review.proposedType)}.`;
      if (!review.canConfirm) {
        const reason = { deleted: 'Il turno è stato eliminato altrove e non verrà ricreato.',
          moved: 'Il turno è stato spostato a un’altra data.', ambiguous: 'Il turno non è identificabile in modo univoco.',
          'kind-changed': 'Il turno ha cambiato modalità.' }[review.change]
          ?? 'La proposta non è più applicabile: controlla tipologia, intervallo e sovrapposizioni.';
        await dialog.warning({ title: 'Turno non più modificabile', message: `${reason}\n${summary}\nLa proposta resta conservata. Nessun dato è stato scritto.` });
        cloudProposal.cancelConflict(review.review);
        return cloudFailure('edit-review-not-applicable');
      }
      const accepted = await dialog.confirm({ title: 'Riallineare la proposta?',
        message: `${review.change === 'unchanged' ? 'Il turno interessato è invariato; la revisione del calendario è avanzata.' : 'Il turno è stato modificato da un’altra sessione.'}\n${summary}\nConfermare aggiorna la base letta e prepara la proposta non salvata. ${enableCloudEdit ? 'Nessuna modifica viene inviata: usa poi Salva per confermare il nuovo tentativo.' : 'Nessuna modifica viene inviata; Salva cloud resta disabilitato.'}`,
        secondaryText: 'Annulla', primaryText: 'Conferma proposta aggiornata' });
      if (!current()) { cloudProposal.cancelConflict(review.review); return cloudFailure('stale-request'); }
      if (!accepted) { cloudProposal.cancelConflict(review.review); return cloudFailure('aborted'); }
      const result = cloudProposal.confirmConflict(review.review);
      if (result.ok) {
        outcomeRebased = true;
        outcomeConfirmed = false;
        confirmedCloudOperation = null;
        wasUncertain = false;
        // Keep the user's actual fields; update only the saved/read baseline.
        loadedEditFields = { ...loadedEditFields, typeId: review.current.typeId,
          timed: review.current.kind === 'timed', startTime: review.current.startTime ?? '', endTime: review.current.endTime ?? '' };
        refreshSelectedShiftView();
      } else conflictMessage = 'Il riallineamento non è stato applicato. La proposta è conservata: rileggi e confronta di nuovo prima di continuare.';
      return result;
    })().finally(() => {
      if (conflictTask === task) conflictTask = null;
      syncOutcome();
      if (ownedFocus && document.activeElement === outcomeTitle && !realignOutcome.hidden && !realignOutcome.disabled) realignOutcome.focus();
    });
    conflictTask = task;
    syncOutcome();
    return task;
  }
  realignOutcome?.addEventListener('click', () => realignCloudEdit());
  function applyProposalFields(proposal) {
    if (!proposal || proposal.date !== editDateKey || proposal.shiftId !== editEntryId) return false;
    editSelected = proposal.proposed.typeId;
    document.getElementById('editStartTime').value = proposal.proposed.startTime ?? '';
    document.getElementById('editEndTime').value = proposal.proposed.endTime ?? '';
    showChoices();
    return true;
  }
  function choosePreparedProposal(mode) {
    if (!['prepared', 'current'].includes(mode)) return Promise.resolve(cloudFailure('invalid-proposal-choice'));
    if (proposalChoiceTask) return proposalChoiceTask;
    const proposal = cloudProposal?.getProposal();
    if (!proposal || proposal.status !== 'prepared' || fieldsMatchProposal(proposal)
      || cloudTask || conflictTask || exitTask || outcomeLost) return Promise.resolve(cloudFailure('edit-unsent-proposal-required'));
    const context = loadedEditFields?.cloudContext, fingerprint = fieldFingerprint();
    if (!cloudBoundary.applicationContext.isCurrent(context)) return Promise.resolve(cloudFailure('stale-request'));
    const candidate = candidateForPrepared(proposal);
    const button = mode === 'prepared' ? restorePrepared : revisePrepared;
    const ownedFocus = !!button && document.activeElement === button;
    if (ownedFocus) outcomeTitle.focus();
    proposalChoiceError = '';
    const summary = `Valori del tentativo preparato: ${describeEntry(proposal.proposed)}.\nModifiche successive nei campi: ${describeCandidateFields(candidate)}.`;
    const task = (async () => {
      const accepted = await dialog.confirm({
        title: mode === 'prepared' ? 'Ripristinare la proposta preparata?' : 'Rivedere la proposta con i campi?',
        message: summary + (mode === 'prepared'
          ? '\nConfermare sostituisce i campi e scarta le modifiche successive. Il tentativo preparato resta lo stesso e non viene inviato.'
          : '\nConfermare mantiene i campi e sostituisce il tentativo mai inviato con una nuova proposta preparata. Nessun salvataggio viene inviato.'),
        secondaryText: 'Annulla', primaryText: mode === 'prepared' ? 'Ripristina proposta' : 'Usa i valori dei campi'
      });
      const current = cloudProposal?.getProposal();
      if (!cloudBoundary.applicationContext.isCurrent(context) || current?.operationId !== proposal.operationId
        || current.status !== 'prepared' || editDateKey !== proposal.date || editEntryId !== proposal.shiftId) return cloudFailure('stale-request');
      if (!accepted) return cloudFailure('aborted');
      if (fieldFingerprint() !== fingerprint) {
        proposalChoiceError = 'I campi sono cambiati durante il confronto. Nessuna scelta applicata: confronta di nuovo i valori.';
        return cloudFailure('stale-request');
      }
      if (mode === 'prepared') {
        applyProposalFields(current);
        proposalChoiceNotice = 'Proposta preparata ripristinata nei campi. Il tentativo è invariato e non è stato inviato. Salva cloud resta disabilitato.';
        return { ok: true, outcome: 'proposal-restored', operationId: current.operationId };
      }
      const result = cloudProposal.revisePrepared(candidate);
      if (result.ok) {
        outcomeRebased = false;
        outcomeConfirmed = false;
        proposalChoiceNotice = 'Nuova proposta preparata con i valori dei campi, ma non salvata. Nessun invio eseguito; Salva cloud resta disabilitato.';
      } else proposalChoiceError = 'I valori non possono essere preparati: controlla tipologia, orari e sovrapposizioni. Campi e tentativo precedente sono conservati.';
      return result;
    })().finally(() => {
      if (proposalChoiceTask === task) proposalChoiceTask = null;
      syncOutcome();
      if (ownedFocus && document.activeElement === outcomeTitle && !proposalChoice?.hidden && !button.disabled) button.focus();
    });
    proposalChoiceTask = task;
    syncOutcome();
    return task;
  }
  restorePrepared?.addEventListener('click', () => choosePreparedProposal('prepared'));
  revisePrepared?.addEventListener('click', () => choosePreparedProposal('current'));
  for (const id of ['editStartTime', 'editEndTime']) {
    for (const eventName of ['input', 'change']) document.getElementById(id).addEventListener(eventName, () => {
      if (cloudBoundary?.applicationContext.getContext()?.backend === 'supabase') {
        proposalChoiceError = '';
        syncOutcome();
      }
    });
  }
  verifyOutcome?.addEventListener('click', async () => {
    if (!hasUncertainOutcome() || cloudTask || conflictTask || proposalChoiceTask || outcomeLost) return;
    const ownedFocus = document.activeElement === verifyOutcome;
    if (ownedFocus) outcomeTitle.focus();
    if (enableCloudEdit) await saveCloudFromUI(true);
    else await sendCloudEdit(true);
    if (ownedFocus && document.activeElement === outcomeTitle && !verifyOutcome.disabled && !outcomePanel.hidden) verifyOutcome.focus();
  });
  reloadOutcome?.addEventListener('click', async () => {
    if (cloudTask || conflictTask || proposalChoiceTask || outcomePanel.hidden) return;
    if (!await confirmCloudExit()) return;
    reloadPage();
  });
  if (cloudBoundary && typeof pageTarget?.addEventListener === 'function') {
    pageTarget.addEventListener('beforeunload', event => {
      if (!needsCloudExitConfirmation() && cloudProposal?.getProposal()?.status !== 'saving') return;
      event.preventDefault(); event.returnValue = '';
    });
    pageTarget.addEventListener('pagehide', event => {
      if (!event.persisted && (hasUncertainOutcome() || cloudProposal?.getProposal()?.status === 'saving')) loseOutcome();
      else if (!event.persisted && needsCloudExitConfirmation()) discardKnownCloudDraft();
    });
    pageTarget.addEventListener('pageshow', syncOutcome);
  }
  if(cloudBoundary && enableCloudChanges) cloudDelete=createCloudSnapshotChangeInterface({document,state,boundary:cloudBoundary,prefix:'deleteCloud',dialog,
    coordinator:operationCoordinator,pageTarget,reloadPage,beforeBegin:beforeSnapshotChange,fingerprint:fieldFingerprint,onStateChange:onCloudStateChange,
    onRebase:()=>{
      renderShiftEntries(state.shifts[editDateKey]??[]);
      const current=getEntriesById(editEntryId);
      document.getElementById('currentShift').textContent=current.length===1 && current[0].date===editDateKey
        ? `Turno attuale: ${describeEntry(current[0].entry)}`:'Il turno selezionato non è più disponibile nella giornata aggiornata.';
    },
    onConfirmed:({intent,preserveFields})=>{
      pendingDeletionIds.delete(intent.shiftId);
      state.selectedKey=intent.date;const date=parseKey(intent.date);state.shownYear=date.getFullYear();state.shownMonth=date.getMonth();
      if(preserveFields){syncOutcome();return;}
      loadedEditFields=null;resetTransientState();returnAfterDeletion();
    }});
  async function deleteCloudShift() {
    if(!cloudDelete?.canStart() || cloudTask || ['saving','uncertain'].includes(cloudProposal?.getProposal()?.status)
      || !canDeleteCloudShift(state,cloudBoundary?.applicationContext.getContext()))return;
    if(!await confirmCloudExit())return;
    const context=cloudBoundary.applicationContext.getContext(),isCurrent=calendarOperations.capture();
    const operation=await operationCoordinator.run(async()=>{
      const selected=await getSelectedEntryForDeletion();if(!selected || !isCurrent())return;
      const type=state.shiftTypes.find(item=>item.id===selected.entry.typeId);
      if(!await dialog.danger({title:'Conferma eliminazione turno',message:`Vuoi eliminare il turno ${type?.code??selected.entry.typeId} – ${type?.description??''}, ${selected.entry.kind==='timed'?selected.entry.startTime+'–'+selected.entry.endTime:'intera giornata'} del ${formatDate(editDateKey)}?`}))return;
      if(!isCurrent() || !cloudBoundary.applicationContext.isCurrent(context))return;
      return {domain:'shift-delete',date:editDateKey,shiftId:selected.entry.id,beforeEntry:{...selected.entry}};
    });
    if(operation.result && isCurrent() && cloudBoundary.applicationContext.isCurrent(context))await cloudDelete.begin(operation.result);
    syncOutcome();
  }
  syncOutcome();
  const cloudEdit = Object.freeze({ prepare: prepareCloudEdit,
    save: () => sendCloudEdit(false), replay: () => sendCloudEdit(true),
    getProposal: () => cloudProposal?.getProposal() ?? null,
    hasUncertainOutcome, needsExitConfirmation: needsCloudExitConfirmation, confirmExit: confirmCloudExit,
    realign: realignCloudEdit,
    choosePrepared: choosePreparedProposal,
    syncOutcome,
    canUseRecoveryControl: id => ['editCloudOutcome', 'reloadCloudEditOutcome'].includes(id) ? !outcomePanel?.hidden
      : id === 'editChoices' ? cloudProposal?.getProposal()?.status === 'prepared'
      : ['verifyCloudEditOutcome', 'backEdit', 'editStartTime', 'editEndTime'].includes(id)
        && (hasUncertainOutcome() || (id !== 'verifyCloudEditOutcome' && cloudProposal?.getProposal()?.status === 'prepared')),
    restoreProposal() {
      const proposal = cloudProposal?.getProposal();
      if (!proposal || ['uncertain', 'saving'].includes(proposal.status)
        || proposalChoiceTask || cloudTask || conflictTask || exitTask) return false;
      const restored = applyProposalFields(proposal);
      if (restored) {
        proposalChoiceError = '';
        proposalChoiceNotice = 'Valori della proposta ripristinati nei campi. Nessun nuovo invio.';
        syncOutcome();
      }
      return restored;
    }
  });
  return { open, openForShift, hasPendingChanges, resetTransientState, cloudEdit, cloudDelete };
}

export function createConfigController(state, saveState, operationCoordinator, recoverConflict, {cloudBoundary=null,beforeSnapshotChange=async()=>true,onCloudStateChange=()=>{},pageTarget=globalThis.window}={}) {
  const calendarOperations = trackCalendarOperations(state);
  let editingTypeId = null;
  let loadedTypeFields = null;
  let pendingTypeIntent = null;
  let retryingPendingTypeIntent = false;
  let cloudTypes=null;
  const cloudMode=()=>!!cloudBoundary && cloudBoundary.applicationContext.getContext()?.backend!=='local';
  const allowed=()=>!cloudMode() || (canManageCloudTypes(state,cloudBoundary.applicationContext.getContext()) && cloudTypes?.canStart());

  function readTypeFields() {
    return {
      code: document.getElementById('typeCode').value,
      description: document.getElementById('typeDescription').value,
      color: document.getElementById('typeColor').value
    };
  }

  function hasPendingChanges() {
    return cloudTypes?.needsExitConfirmation() || pendingTypeIntent !== null || hasPendingTypeFields();
  }

  function sameTypeFields(first, second) {
    return first.code === second.code && first.description === second.description && first.color === second.color;
  }

  function hasPendingTypeFields(fields = readTypeFields()) {
    return loadedTypeFields !== null && !sameTypeFields(fields, loadedTypeFields);
  }

  function resetTransientState() {
    if(cloudTypes?.getProposal() && cloudTypes.needsExitConfirmation())return false;
    cloudTypes?.reset();
    calendarOperations.reset();
    pendingTypeIntent = null;
    retryingPendingTypeIntent = false;
    resetForm();
    document.getElementById('configList').replaceChildren();
  }

  function operationLabel(kind) {
    return ({ archive: 'archiviazione', reactivate: 'riattivazione', delete: 'eliminazione' })[kind] || 'modifica';
  }

  function warnPendingTypeIntent() {
    return dialog.warning({
      title: 'Operazione sulle tipologie in sospeso',
      message: 'Prima di iniziare un’altra operazione, riprova quella in sospeso oppure annullala esplicitamente.'
    });
  }

  function renderPendingTypeIntent(container) {
    if (!pendingTypeIntent) return;

    const notice = document.createElement('div');
    notice.className = 'empty-message';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    const description = document.createElement('p');
    description.textContent = `Operazione non salvata: ${operationLabel(pendingTypeIntent.kind)} della tipologia ${pendingTypeIntent.type.code}${pendingTypeIntent.type.description ? ` — ${pendingTypeIntent.type.description}` : ''}. Verifica i dati aggiornati; l’operazione non verrà applicata senza una nuova azione.`;
    notice.appendChild(description);

    const retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.className = 'secondary-btn';
    retryButton.textContent = 'Riprova operazione';
    retryButton.setAttribute('data-focus-id', pendingTypeIntent.typeId);
    retryButton.setAttribute('data-focus-action', 'retry');
    retryButton.addEventListener('click', retryPendingTypeOperation);
    notice.appendChild(retryButton);

    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'outline-btn';
    cancelButton.textContent = 'Annulla operazione';
    cancelButton.setAttribute('data-focus-id', pendingTypeIntent.typeId);
    cancelButton.setAttribute('data-focus-action', 'cancel');
    cancelButton.addEventListener('click', cancelPendingTypeOperation);
    notice.appendChild(cancelButton);
    container.appendChild(notice);
  }

  async function cancelPendingTypeOperation() {
    if (!pendingTypeIntent) return;
    pendingTypeIntent = null;
    renderList();
  }

  async function validatePendingTypeOperation(intent) {
    const matches = state.shiftTypes.filter(type => isTypeRecord(type) && type.id === intent.typeId);
    const type = matches.length === 1 ? matches[0] : null;
    let message = '';

    if (!type) {
      message = 'La tipologia interessata non esiste più o il suo ID non è univoco. L’operazione non può essere riproposta; puoi annullarla.';
    } else if (intent.kind === 'archive') {
      if (!isUsableTypeRecord(type) || type.archived === true) {
        message = 'La tipologia non è più attiva e non può essere archiviata di nuovo.';
      } else if (!isUsed(type.id)) {
        message = 'La tipologia non risulta più utilizzata: l’archiviazione non è più disponibile. Puoi annullare questa intenzione.';
      }
    } else if (intent.kind === 'reactivate') {
      if (!isUsableTypeRecord(type) || type.archived !== true) {
        message = 'La tipologia non è più archiviata e non può essere riattivata.';
      } else if (findActiveTypeCodeDuplicate(state.shiftTypes, type.code, type.id)) {
        message = `La sigla "${type.code}" è già utilizzata da una tipologia attiva. Correggi la situazione oppure annulla l’operazione pendente.`;
      }
    } else if (intent.kind === 'delete') {
      if (!isUsableTypeRecord(type) || type.archived === true) {
        message = 'La tipologia non è più attiva e non può essere eliminata definitivamente.';
      } else if (isUsed(type.id)) {
        message = `La tipologia "${type.code}" è stata utilizzata e non può essere eliminata definitivamente. Puoi archiviarla oppure annullare l’operazione pendente.`;
      }
    }

    if (message) {
      await dialog.warning({ title: 'Operazione non più disponibile', message });
      return false;
    }
    return true;
  }

  async function retryPendingTypeOperation() {
    if (!pendingTypeIntent || retryingPendingTypeIntent) return;
    const isCurrent = calendarOperations.capture();
    const intent = pendingTypeIntent;
    if (!await validatePendingTypeOperation(intent) || !isCurrent()
      || pendingTypeIntent !== intent || retryingPendingTypeIntent) return;

    retryingPendingTypeIntent = true;
    try {
      if (intent.kind === 'archive') await archiveType(intent.typeId, isCurrent);
      else if (intent.kind === 'reactivate') await reactivateType(intent.typeId, isCurrent);
      else if (intent.kind === 'delete') await deleteUnusedType(intent.typeId, isCurrent);
    } finally {
      if (isCurrent()) retryingPendingTypeIntent = false;
    }
  }

  function resetForm() {
    editingTypeId = null;
    document.getElementById('configFormTitle').textContent = 'Aggiungi un turno';
    document.getElementById('saveType').textContent = 'Aggiungi turno';
    document.getElementById('typeCode').value = '';
    document.getElementById('typeDescription').value = '';
    document.getElementById('typeColor').value = '#f5d76e';
    loadedTypeFields = readTypeFields();
  }

  function getType(id) {
    return state.shiftTypes.find(type => isTypeRecord(type) && type.id === id);
  }

  function hasUniqueTypeId(id) {
    return typeof id === 'string' && state.shiftTypes.filter(type => isTypeRecord(type) && type.id === id).length === 1;
  }

  function isUsed(id) {
    return Object.values(state.shifts).some(entries =>
      Array.isArray(entries) && entries.some(entry => entry?.typeId === id)
    );
  }

  function createTypeId() {
    const existingIds = new Set(state.shiftTypes.filter(isTypeRecord).map(type => type.id));
    const base = `custom-${Date.now().toString(36)}`;
    let id = base;
    let suffix = 1;
    while (existingIds.has(id)) id = `${base}-${suffix++}`;
    return id;
  }

  function describeType(type) {
    if (!type) return 'tipologia non disponibile';
    return `sigla ${type.code}, descrizione ${type.description}, colore ${type.color}${type.archived === true ? ', archiviata' : ', attiva'}`;
  }

  async function explainTypeIntentAfterReload(intent) {
    if (!intent) return;
    const type = intent.typeId ? getType(intent.typeId) : null;
    let message = '';

    if (intent.kind === 'create') {
      const duplicate = findActiveTypeCodeDuplicate(state.shiftTypes, intent.proposed.code);
      if (duplicate) {
        message = `La sigla "${intent.proposed.code}" è stata aggiunta o resa attiva da un'altra sessione. I valori del modulo sono conservati, ma questa creazione non è più valida; scegli una sigla disponibile.`;
      }
    } else if (intent.kind === 'edit' || intent.kind === 'version') {
      if (!type) {
        message = 'La tipologia che stavi modificando non è più presente. I valori inseriti sono conservati nel modulo; scegli una tipologia disponibile oppure annulla.';
      } else if (type.archived === true) {
        message = `La tipologia è stata archiviata da un'altra sessione (${describeType(type)}). La modifica non è stata applicata; puoi annullare o scegliere una tipologia attiva.`;
      } else {
        const duplicate = findActiveTypeCodeDuplicate(state.shiftTypes, intent.proposed.code, intent.typeId);
        if (duplicate) {
          message = `La sigla "${intent.proposed.code}" è diventata non disponibile. I valori restano nel modulo; correggi la sigla prima di salvare.`;
        } else if (JSON.stringify(type) !== JSON.stringify(intent.beforeType)) {
          message = `La tipologia è stata modificata da un'altra sessione. Dati aggiornati: ${describeType(type)}. Valori proposti: sigla ${intent.proposed.code}, descrizione ${intent.proposed.description}, colore ${intent.proposed.color}. La proposta resta nel modulo e richiede un nuovo salvataggio esplicito.`;
        } else if (intent.kind === 'version' && !isUsed(intent.typeId)) {
          message = 'La tipologia non risulta più utilizzata. Nessuna nuova versione è stata creata; verifica i dati e salva di nuovo esplicitamente se vuoi applicare la modifica.';
        }
      }
    } else if (intent.kind === 'archive') {
      if (!type) message = "La tipologia da archiviare è stata eliminata da un'altra sessione. Non è stata eseguita alcuna archiviazione.";
      else if (type.archived === true) message = "La tipologia è già stata archiviata da un'altra sessione. Non è stata eseguita un'altra operazione.";
    } else if (intent.kind === 'reactivate') {
      if (!type) message = 'La tipologia da riattivare non è più presente. Non è stata eseguita alcuna modifica.';
      else if (type.archived !== true) message = "La tipologia è già stata riattivata da un'altra sessione. Non è stata eseguita un'altra operazione.";
      else if (findActiveTypeCodeDuplicate(state.shiftTypes, type.code, type.id)) {
        message = `La sigla "${type.code}" è ora usata da un'altra tipologia attiva. La riattivazione non è più valida.`;
      }
    } else if (intent.kind === 'delete') {
      if (!type) message = "La tipologia è già stata eliminata da un'altra sessione. Non è stata eseguita un'altra scrittura.";
      else if (isUsed(intent.typeId)) {
        message = `La tipologia "${type.code}" è stata utilizzata nel frattempo e non può più essere eliminata definitivamente. Puoi archiviarla per conservarla nello storico.`;
      } else if (type.archived === true) {
        message = "La tipologia è stata archiviata da un'altra sessione e non può essere eliminata definitivamente.";
      }
    }

    if (message) {
      await dialog.warning({ title: 'Operazione sulle tipologie da verificare', message });
    }
  }

  async function persistTypes(nextTypes, {
    isCurrent,
    errorTitle,
    successTitle,
    successMessage,
    operation = 'Modifica',
    intent
  }) {
    if (!isCurrent()) return false;
    const container = document.getElementById('configList');
    const focusOrigin = document.activeElement;
    const focused = captureControlFocus(container);
    try {
      if(cloudMode()) {
        if(!allowed())return false;
        if(intent.proposed) {
          const visible=readTypeFields();
          if(intent.proposed.code!==visible.code.trim() || intent.proposed.description!==visible.description.trim() || intent.proposed.color!==visible.color)return false;
        }
        const newType=nextTypes.find(type=>!state.shiftTypes.some(previous=>previous.id===type.id));
        const result=await cloudTypes.begin({...intent,domain:'types',newId:newType?.id});
        return result?.applied===true;
      }
      const coordinated = await operationCoordinator.run(async () => {
        if (!isCurrent()) return false;
        const previousTypes = state.shiftTypes;
        state.shiftTypes = nextTypes;

        let result;
        try {
          result = await saveState(state);
        } catch (error) {
          state.shiftTypes = previousTypes;
          await dialog.error({ title: errorTitle, message: `${operation} non salvata: ${error?.message || String(error)}` });
          return false;
        }

        if (!result?.ok) {
          state.shiftTypes = previousTypes;
          const calendarMissing = result?.status === 'calendar-not-found';
          if (calendarMissing || result?.status === 'conflict' || result?.status === 'pending-realignment') {
            if (intent && ['archive', 'reactivate', 'delete'].includes(intent.kind)) {
              const describedType = intent.beforeType || getType(intent.typeId);
              pendingTypeIntent = {
                kind: intent.kind,
                typeId: intent.typeId,
                type: {
                  code: typeof describedType?.code === 'string' ? describedType.code : intent.typeId,
                  description: typeof describedType?.description === 'string' ? describedType.description : '',
                  color: typeof describedType?.color === 'string' ? describedType.color : ''
                }
              };
            }
            return { recoverConflict: true, calendarMissing, intent };
          }
          await dialog.error({
            title: errorTitle,
            message: `${operation} non salvata: ${result?.error?.message || 'esito del salvataggio non valido.'}`
          });
          return false;
        }

        if (result.warning) {
          await dialog.warning({ title: 'Salvataggio completato con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });
        }
        if (pendingTypeIntent && intent?.typeId === pendingTypeIntent.typeId && intent?.kind === pendingTypeIntent.kind) {
          pendingTypeIntent = null;
        }
        renderList();
        const formSaved = ['create', 'edit', 'version'].includes(intent?.kind);
        if (formSaved || !hasPendingTypeFields()) resetForm();
        if (successMessage) await dialog.success({ title: successTitle, message: successMessage });
        return true;
      });
      if (!isCurrent()) return false;
      if (!coordinated.started) {
        await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
        return false;
      }
      if (coordinated.result?.recoverConflict) {
        renderList();
        let reloaded = false;
        if (typeof recoverConflict === 'function') {
          const context = { operation: 'types', intent: coordinated.result.intent?.kind, isCurrent };
          if (coordinated.result.calendarMissing) {
            await recoverConflict({ ...context, calendarMissing: true });
            return false;
          }
          reloaded = await recoverConflict(context);
        } else {
          await dialog.error({
            title: 'Il calendario è stato aggiornato',
            message: 'La modifica alle tipologie non è stata salvata. I valori del modulo restano disponibili, ma il calendario deve essere ricaricato prima di continuare.'
          });
        }
        if (reloaded && isCurrent()) {
          renderList();
          await explainTypeIntentAfterReload(coordinated.result.intent);
        }
        return false;
      }
      return coordinated.result;
    } finally {
      if (isCurrent()) {
        if (focused) restoreControlFocus(focused, container, document.getElementById('configTitle'));
        else focusControl(focusOrigin, focusOrigin);
      }
    }
  }

  function appendTypeGroup(container, title, types, archived) {
    const heading = document.createElement('h3');
    heading.textContent = title;
    container.appendChild(heading);

    if (types.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-message';
      empty.textContent = archived ? 'Nessuna tipologia archiviata.' : 'Nessuna tipologia attiva.';
      container.appendChild(empty);
      return;
    }

    types.forEach(type => {
      const item = document.createElement('div');
      item.className = archived ? 'config-item config-item--archived' : 'config-item';

      const usable = isUsableTypeRecord(type) && hasUniqueTypeId(type.id);
      const code = typeof type?.code === 'string' ? type.code : 'Record tipologia non valido';
      const description = typeof type?.description === 'string' ? type.description : 'Dati incompleti';

      const color = document.createElement('div');
      color.className = 'config-color';
      if (isValidTypeColor(type?.color)) color.style.background = type.color;

      const info = document.createElement('div');
      info.className = 'config-info';
      const codeText = document.createElement('strong');
      codeText.textContent = code;
      const descriptionText = document.createElement('small');
      descriptionText.textContent = description;
      info.append(codeText, descriptionText);

      const actions = document.createElement('div');
      actions.className = 'config-actions';

      if (!usable) {
        const status = document.createElement('small');
        status.textContent = 'Azioni non disponibili: record incompleto o identificativo non univoco.';
        actions.appendChild(status);
      } else if (archived) {
        const reactivateButton = document.createElement('button');
        reactivateButton.type = 'button';
        reactivateButton.className = 'secondary-btn';
        reactivateButton.textContent = 'Riattiva';
        reactivateButton.setAttribute('aria-label', `Riattiva ${code}, ${description}`);
        reactivateButton.setAttribute('data-focus-id', type.id);
        reactivateButton.setAttribute('data-focus-action', 'reactivate');
        reactivateButton.addEventListener('click', () => reactivateType(type.id));
        actions.appendChild(reactivateButton);
      } else {
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'secondary-btn';
        editButton.textContent = 'Modifica';
        editButton.setAttribute('aria-label', `Modifica ${code}, ${description}`);
        editButton.setAttribute('data-focus-id', type.id);
        editButton.setAttribute('data-focus-action', 'edit');
        editButton.addEventListener('click', () => {
          if (!Array.from(container.children).includes(item)) return;
          return editType(type.id, editButton);
        });

        actions.appendChild(editButton);

        if (isUsed(type.id)) {
          const archiveButton = document.createElement('button');
          archiveButton.type = 'button';
          archiveButton.className = 'outline-btn';
          archiveButton.textContent = 'Archivia';
          archiveButton.setAttribute('aria-label', `Archivia ${code}, ${description}`);
          archiveButton.setAttribute('data-focus-id', type.id);
          archiveButton.setAttribute('data-focus-action', 'archive');
          archiveButton.addEventListener('click', () => archiveType(type.id));
          actions.appendChild(archiveButton);
        } else {
          const deleteButton = document.createElement('button');
          deleteButton.type = 'button';
          deleteButton.className = 'danger-btn';
          deleteButton.textContent = 'Elimina';
          deleteButton.setAttribute('aria-label', `Elimina ${code}, ${description}`);
          deleteButton.setAttribute('data-focus-id', type.id);
          deleteButton.setAttribute('data-focus-action', 'delete');
          deleteButton.addEventListener('click', () => deleteUnusedType(type.id));
          actions.appendChild(deleteButton);
        }
      }

      item.append(color, info, actions);
      if(cloudMode())for(const button of actions.children)button.disabled=!allowed();
      container.appendChild(item);
    });
  }

  function renderList() {
    const container = document.getElementById('configList');
    const focused = captureControlFocus(container);
    container.innerHTML = '';
    renderPendingTypeIntent(container);
    const activeTypes = state.shiftTypes.filter(type => !isTypeRecord(type) || type.archived !== true);
    const archivedTypes = state.shiftTypes.filter(type => isTypeRecord(type) && type.archived === true);
    appendTypeGroup(container, 'Tipologie attive', activeTypes, false);
    appendTypeGroup(container, 'Tipologie archiviate', archivedTypes, true);
    restoreControlFocus(focused, container, document.getElementById('configTitle'));
    if(cloudMode())document.getElementById('saveType').disabled=!allowed();
  }

  async function resolveEditableType(id) {
    const type = getType(id);
    if (type && !hasUniqueTypeId(id)) {
      await dialog.warning({ title: 'Identificativo non univoco', message: 'La tipologia richiesta non è identificabile in modo sicuro. Il modulo non è stato modificato.' });
      return null;
    }
    if (!isUsableTypeRecord(type) || type.archived === true) {
      await dialog.warning({ title: 'Tipologia non disponibile', message: 'La tipologia richiesta è assente, archiviata o non valida. Il modulo non è stato modificato.' });
      return null;
    }
    return type;
  }

  async function editType(id, trigger) {
    if(!allowed())return;
    const focusOrigin = document.activeElement;
    let isCurrent = calendarOperations.capture();
    const codeField = document.getElementById('typeCode');
    const operation = await operationCoordinator.run(async () => {
      if (!isCurrent()) return;
      if (id === editingTypeId) return codeField;
      if (pendingTypeIntent) {
        await warnPendingTypeIntent();
        return trigger;
      }

      let type = await resolveEditableType(id);
      if (!isCurrent() || !type) return trigger;
      const previousId = editingTypeId;
      const previousFields = readTypeFields();
      if (hasPendingTypeFields(previousFields)) {
        const confirmed = await dialog.confirm({
          title: 'Cambiare tipologia?',
          message: 'Hai modifiche non salvate nel modulo. Se cambi tipologia, verranno scartate.',
          secondaryText: 'Resta qui',
          primaryText: 'Scarta e continua'
        });
        if (!confirmed || !isCurrent()) return trigger;

        type = await resolveEditableType(id);
        if (!isCurrent() || !type || pendingTypeIntent || editingTypeId !== previousId
          || !sameTypeFields(previousFields, readTypeFields())) return trigger;
      }

      calendarOperations.reset();
      isCurrent = calendarOperations.capture();
      editingTypeId = id;
      document.getElementById('configFormTitle').textContent = 'Modifica turno';
      document.getElementById('saveType').textContent = 'Salva modifiche';
      codeField.value = type.code;
      document.getElementById('typeDescription').value = type.description;
      document.getElementById('typeColor').value = type.color;
      loadedTypeFields = readTypeFields();
      return codeField;
    });

    if (isCurrent()) focusControl(operation.result, focusOrigin);
  }

  async function archiveType(id, isCurrent = calendarOperations.capture()) {
    if(!allowed())return;
    if (pendingTypeIntent && !retryingPendingTypeIntent) {
      await warnPendingTypeIntent();
      return;
    }
    const type = getType(id);
    if (!isUsableTypeRecord(type) || !hasUniqueTypeId(id) || type.archived === true) return;

    const confirmed = await dialog.confirm({
      title: 'Archivia tipologia',
      message: `La tipologia "${type.code}" non sarà disponibile per i nuovi inserimenti. I turni esistenti resteranno invariati. Vuoi continuare?`,
      primaryText: 'Archivia'
    });
    if (!confirmed || !isCurrent()) return;

    const nextTypes = state.shiftTypes.map(item => item?.id === id
      ? { ...item, archived: true }
      : copyTypeRecord(item)
    );
    await persistTypes(nextTypes, {
      isCurrent,
      errorTitle: 'Archiviazione non riuscita',
      successTitle: 'Tipologia archiviata',
      successMessage: `La tipologia "${type.code}" è stata archiviata. I turni storici sono rimasti invariati.`,
      intent: { kind: 'archive', typeId: id, beforeType: { ...type } }
    });
  }

  async function getUnusedActiveType(id) {
    const type = getType(id);
    if (!type || type.archived === true) {
      await dialog.warning({ title: 'Tipologia non disponibile', message: 'La tipologia attiva non è più presente. Aggiorna l’elenco e riprova.' });
      return null;
    }
    if (state.shiftTypes.filter(item => isTypeRecord(item) && item.id === id).length !== 1) {
      await dialog.warning({ title: 'Identificativo non univoco', message: 'Non è possibile identificare la tipologia in modo sicuro. Nessun dato è stato modificato.' });
      return null;
    }
    if (isUsed(id)) {
      await dialog.warning({
        title: 'Tipologia già utilizzata',
        message: `La tipologia "${type.code}" è associata ad almeno un turno e non può essere eliminata definitivamente. Puoi archiviarla per conservarla nello storico.`
      });
      return null;
    }
    return type;
  }

  async function deleteUnusedType(id, isCurrent = calendarOperations.capture()) {
    if(!allowed())return;
    if (pendingTypeIntent && !retryingPendingTypeIntent) {
      await warnPendingTypeIntent();
      return;
    }
    const type = await getUnusedActiveType(id);
    if (!type || !isCurrent()) return;

    const confirmed = await dialog.danger({
      title: 'Elimina tipologia',
      message: `La tipologia "${type.code}" non è mai stata utilizzata. Vuoi eliminarla definitivamente?`,
      primaryText: 'Elimina'
    });
    if (!confirmed || !isCurrent()) return;

    const currentType = await getUnusedActiveType(id);
    if (!currentType || !isCurrent()) return;

    const nextTypes = state.shiftTypes
      .filter(item => item?.id !== id)
      .map(copyTypeRecord);
    await persistTypes(nextTypes, {
      isCurrent,
      operation: 'Eliminazione',
      errorTitle: 'Eliminazione non salvata',
      successTitle: 'Tipologia eliminata',
      successMessage: `La tipologia "${currentType.code}" è stata eliminata definitivamente.`,
      intent: { kind: 'delete', typeId: id, beforeType: { ...currentType } }
    });
  }

  async function reactivateType(id, isCurrent = calendarOperations.capture()) {
    if(!allowed())return;
    if (pendingTypeIntent && !retryingPendingTypeIntent) {
      await warnPendingTypeIntent();
      return;
    }
    const type = getType(id);
    if (!isUsableTypeRecord(type) || !hasUniqueTypeId(id) || type.archived !== true) return;

    const duplicate = findActiveTypeCodeDuplicate(state.shiftTypes, type.code, id);
    if (duplicate) {
      await dialog.warning({
        title: 'Sigla già attiva',
        message: `Non è possibile riattivare "${type.code}" perché una tipologia attiva usa già questa sigla.`
      });
      return;
    }

    const nextTypes = state.shiftTypes.map(item => item?.id === id
      ? { ...item, archived: false }
      : copyTypeRecord(item)
    );
    await persistTypes(nextTypes, {
      isCurrent,
      errorTitle: 'Riattivazione non riuscita',
      successTitle: 'Tipologia riattivata',
      successMessage: `La tipologia "${type.code}" è di nuovo disponibile per i nuovi inserimenti.`,
      intent: { kind: 'reactivate', typeId: id, beforeType: { ...type } }
    });
  }

  function open() {
    resetForm();
    renderList();
  }

  document.getElementById('saveType').addEventListener('click', async () => {
    if(!allowed())return;
    const isCurrent = calendarOperations.capture();
    if (pendingTypeIntent) {
      await warnPendingTypeIntent();
      return;
    }
    const code = document.getElementById('typeCode').value.trim();
    const description = document.getElementById('typeDescription').value.trim();
    const color = document.getElementById('typeColor').value;

    if (!code) {
      await dialog.warning({ title: 'Sigla mancante', message: 'Inserisci la sigla del turno.' });
      if (isCurrent()) document.getElementById('typeCode').focus();
      return;
    }

    if (!description) {
      await dialog.warning({ title: 'Descrizione mancante', message: 'Inserisci una descrizione per il turno.' });
      if (isCurrent()) document.getElementById('typeDescription').focus();
      return;
    }

    const duplicate = findActiveTypeCodeDuplicate(state.shiftTypes, code, editingTypeId);

    if (duplicate) {
      await dialog.warning({ title: 'Sigla già utilizzata', message: 'Esiste già un turno con questa sigla.' });
      return;
    }

    let nextTypes;
    let intent;
    let successTitle = 'Tipologia salvata';
    let successMessage = 'Tipologia di turno salvata correttamente.';
    if (editingTypeId) {
      const type = getType(editingTypeId);
      if (!isUsableTypeRecord(type) || !hasUniqueTypeId(type.id) || type.archived === true) {
        await dialog.warning({ title: 'Tipologia non disponibile', message: 'La tipologia non è più attiva. Riattivala prima di modificarla.' });
        return;
      }

      const changed = type.code !== code || type.description !== description || type.color !== color;
      if (!changed) {
        await dialog.info({ title: 'Nessuna modifica', message: 'I dati della tipologia sono già aggiornati.' });
        return;
      }

      if (isUsed(type.id)) {
        const confirmed = await dialog.confirm({
          title: 'Crea una nuova versione',
          message: `La tipologia "${type.code}" è già utilizzata. La versione attuale verrà archiviata e i turni esistenti conserveranno i dati originali. Verrà creata una nuova versione attiva con i dati inseriti.`,
          primaryText: 'Crea versione'
        });
        if (!confirmed || !isCurrent()) return;

        nextTypes = state.shiftTypes.map(item => item?.id === type.id
          ? { ...item, archived: true }
          : copyTypeRecord(item)
        );
        nextTypes.push({ ...type, id: createTypeId(), code, description, color, archived: false });
        intent = {
          kind: 'version',
          typeId: type.id,
          beforeType: { ...type },
          proposed: { code, description, color }
        };
        successTitle = 'Nuova versione creata';
        successMessage = `La vecchia versione di "${type.code}" è stata archiviata; i turni storici non sono stati modificati.`;
      } else {
        nextTypes = state.shiftTypes.map(item => item?.id === type.id
          ? { ...item, code, description, color }
          : copyTypeRecord(item)
        );
        intent = {
          kind: 'edit',
          typeId: type.id,
          beforeType: { ...type },
          proposed: { code, description, color }
        };
      }
    } else {
      nextTypes = state.shiftTypes.map(copyTypeRecord);
      nextTypes.push({
        id: createTypeId(),
        code,
        description,
        color,
        archived: false
      });
      intent = { kind: 'create', proposed: { code, description, color } };
    }

    await persistTypes(nextTypes, { isCurrent, errorTitle: 'Tipologia non salvata', successTitle, successMessage, intent });
  });

  if(cloudBoundary)cloudTypes=createCloudSnapshotChangeInterface({document,state,boundary:cloudBoundary,prefix:'typeCloud',dialog,coordinator:operationCoordinator,
    beforeBegin:beforeSnapshotChange,pageTarget,onStateChange:onCloudStateChange,fingerprint:()=>JSON.stringify([editingTypeId,readTypeFields()]),
    onRebase:renderList,onConfirmed:({intent,preserveFields})=>{
      if(['create','edit','version'].includes(intent.kind)) {
        if(!preserveFields)resetForm();
        else {
          editingTypeId=intent.kind==='edit'?intent.typeId:intent.newId;loadedTypeFields={...intent.proposed};
          document.getElementById('configFormTitle').textContent='Modifica turno';
          document.getElementById('saveType').textContent='Salva modifiche';
        }
      } else if(!hasPendingTypeFields())resetForm();
      renderList();
    }});
  const cloudTypesApi=cloudTypes?Object.freeze({...cloudTypes,
    needsExitConfirmation:()=>cloudTypes.needsExitConfirmation() || (cloudMode() && hasPendingTypeFields()),
    async confirmExit(){
      if(cloudTypes.needsExitConfirmation())return cloudTypes.confirmExit();
      if(!cloudMode() || !hasPendingTypeFields())return true;
      const context=cloudBoundary.applicationContext.getContext();
      return await dialog.confirm({title:'Scartare le modifiche alle tipologie?',message:'I valori non salvati nel modulo andranno persi.',primaryText:'Scarta e continua',secondaryText:'Resta qui'})===true
        && cloudBoundary.applicationContext.isCurrent(context);
    },
    sync(){cloudTypes.sync();if(cloudMode()){
      document.getElementById('saveType').disabled=!allowed();
      for(const button of document.getElementById('configList').querySelectorAll('[data-focus-id]'))button.disabled=!allowed();
    }}
  }):null;
  if(cloudTypesApi)pageTarget?.addEventListener?.('beforeunload',event=>{if(cloudTypesApi.needsExitConfirmation()){event.preventDefault();event.returnValue='';}});
  return { open, hasPendingChanges, resetTransientState, cloudTypes:cloudTypesApi };
}
