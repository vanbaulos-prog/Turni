import { formatDate, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';
import { findShiftConflicts, getShiftInterval } from '../services/shift-utils.js';
import { findActiveTypeCodeDuplicate, isUsableTypeRecord, isValidTypeColor } from '../services/type-utils.js';

function isTypeRecord(type) {
  return type !== null && typeof type === 'object' && !Array.isArray(type);
}

function copyTypeRecord(type) {
  return isTypeRecord(type) ? { ...type } : type;
}

export function createEditController(state, saveState, showCalendar, operationCoordinator) {
  let editDateKey = null;
  let editSelected = null;
  let editEntryId = null;

  function renderShiftEntries(currentShift) {
    const container = document.getElementById('editTimedEntries');
    container.innerHTML = '';

    if (!Array.isArray(currentShift) || currentShift.length === 0) {
      container.style.display = 'none';
      return;
    }

    container.style.display = 'flex';
    currentShift.forEach(entry => {
      if (entry.kind !== 'all-day' && entry.kind !== 'timed') return;
      const type = state.shiftTypes.find(shiftType => isTypeRecord(shiftType) && shiftType.id === entry.typeId);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'outline-btn';
      const code = typeof type?.code === 'string' ? type.code : entry.typeId;
      button.textContent = entry.kind === 'timed'
        ? `${code} – ${entry.startTime}-${entry.endTime}`
        : `${code} – Intera giornata`;
      if (entry.id === editEntryId) button.className = 'primary-btn';
      button.addEventListener('click', () => {
        editEntryId = entry.id;
        editSelected = entry.typeId;
        populateEditFields(entry);
        renderShiftEntries(currentShift);
        showChoices();
      });
      container.appendChild(button);
    });
  }

  function populateEditFields(entry) {
    const fields = document.getElementById('editTimedFields');
    const isTimed = entry?.kind === 'timed';
    fields.hidden = !isTimed;
    document.getElementById('deleteSelectedShift').hidden = !entry;
    if (!isTimed) return;

    document.getElementById('editStartTime').value = entry.startTime || '';
    document.getElementById('editEndTime').value = entry.endTime || '';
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

  function hideSections() {
    document.getElementById('editSetup').style.display = 'none';
    document.getElementById('editEntry').style.display = 'none';
    document.getElementById('editDone').style.display = 'none';
  }

  function showChoices() {
    const container = document.getElementById('editChoices');
    container.innerHTML = '';

    const selectedType = state.shiftTypes.find(type => isTypeRecord(type) && type.id === editSelected);
    const availableTypes = state.shiftTypes.filter(type => isUsableTypeRecord(type) && type.archived !== true);
    if (isUsableTypeRecord(selectedType) && selectedType.archived === true) availableTypes.unshift(selectedType);

    availableTypes.forEach(type => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'shift-choice';
      if (type.id === editSelected) button.classList.add('selected');
      const archivedCurrent = type.archived === true && type.id === editSelected;
      button.innerHTML = `<strong>${escapeHtml(type.code)}</strong><small>${escapeHtml(type.description)}</small>${archivedCurrent ? '<small>Archiviata · tipologia attuale</small>' : ''}`;
      button.disabled = archivedCurrent;
      button.addEventListener('click', () => {
        editSelected = type.id;
        showChoices();
      });
      container.appendChild(button);
    });
  }

  document.getElementById('openEdit').addEventListener('click', () => {
    hideSections();
    document.getElementById('calendarPanel').classList.remove('active');
    document.getElementById('editPanel').classList.add('active');
    document.getElementById('editSetup').style.display = 'block';
    document.getElementById('editDate').value = state.selectedKey;
  });

  document.getElementById('cancelEdit').addEventListener('click', showCalendar);

  document.getElementById('loadEdit').addEventListener('click', async () => {
    const date = document.getElementById('editDate').value;

    if (!date) {
      await dialog.warning({ title: 'Data mancante', message: 'Seleziona una data.' });
      return;
    }

    const currentShift = state.shifts[date];
    if (!Array.isArray(currentShift) || currentShift.length === 0) {
      await dialog.warning({ title: 'Nessun turno trovato', message: 'Per questa data non risulta inserito nessun turno.' });
      return;
    }

    editDateKey = date;
    editEntryId = currentShift[0].id;
    editSelected = currentShift[0].typeId;
    populateEditFields(currentShift[0]);

    document.getElementById('editSetup').style.display = 'none';
    document.getElementById('editEntry').style.display = 'block';
    document.getElementById('editDateTitle').textContent = formatDate(date);

    const currentType = state.shiftTypes.find(type => isTypeRecord(type) && type.id === currentShift[0].typeId);
    document.getElementById('currentShift').textContent = currentType
      ? `Turno attuale: ${typeof currentType.code === 'string' ? currentType.code : currentShift[0].typeId} – ${typeof currentType.description === 'string' ? currentType.description : 'descrizione non valida'}`
      : 'Turno attuale non disponibile';

    renderShiftEntries(currentShift);
    showChoices();
  });

  document.getElementById('backEdit').addEventListener('click', () => {
    hideSections();
    document.getElementById('editSetup').style.display = 'block';
  });

  async function getSelectedEntryForDeletion() {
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
    const operation = await operationCoordinator.run(async () => {
    const selected = await getSelectedEntryForDeletion();
    if (!selected) return;

    const type = state.shiftTypes.find(item => isTypeRecord(item) && item.id === selected.entry.typeId);
    const typeName = type ? `${type.code} – ${type.description}` : selected.entry.typeId;
    const shiftTime = selected.entry.kind === 'timed'
      ? `, ${selected.entry.startTime}–${selected.entry.endTime}`
      : ', intera giornata';
    const confirmed = await dialog.danger({
      title: 'Conferma eliminazione turno',
      message: `Vuoi eliminare il turno ${typeName}${shiftTime} del ${formatDate(editDateKey)}?`
    });
    if (!confirmed) return;

    const current = await getSelectedEntryForDeletion();
    if (!current) return;

    const originalShifts = state.shifts;
    const hadDate = Object.prototype.hasOwnProperty.call(originalShifts, editDateKey);
    const originalEntries = current.entries;
    const nextEntries = [...current.entries];
    nextEntries.splice(current.index, 1);

    if (nextEntries.length === 0) delete state.shifts[editDateKey];
    else state.shifts[editDateKey] = nextEntries;

    let result;
    try {
      result = await saveState(state);
    } catch (error) {
      if (hadDate) state.shifts[editDateKey] = originalEntries;
      else delete state.shifts[editDateKey];
      await dialog.error({ title: 'Eliminazione non salvata', message: `Il turno non è stato eliminato: ${error?.message || String(error)}` });
      return;
    }

    if (!result?.ok) {
      if (hadDate) state.shifts[editDateKey] = originalEntries;
      else delete state.shifts[editDateKey];
      await dialog.error({
        title: 'Eliminazione non salvata',
        message: `Il turno non è stato eliminato: ${result?.error?.message || 'esito del salvataggio non valido.'}`
      });
      return;
    }

    const deletedDate = parseKey(editDateKey);
    state.shownYear = deletedDate.getFullYear();
    state.shownMonth = deletedDate.getMonth();
    state.selectedKey = editDateKey;

    if (result.warning) {
      await dialog.warning({ title: 'Eliminazione salvata con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });
    }
    await dialog.success({ title: 'Turno eliminato', message: 'Il turno selezionato è stato eliminato correttamente.' });
    showCalendar();
    });
    if (!operation.started) {
      await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
    }
  });

  document.getElementById('saveEdit').addEventListener('click', async () => {
    const operation = await operationCoordinator.run(async () => {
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

    const originalEntries = currentShift;
    state.shifts[editDateKey] = currentShift.map((entry, index) => index === selectedIndex ? candidate : entry);
    let result;
    try {
      result = await saveState(state);
    } catch (error) {
      state.shifts[editDateKey] = currentShift;
      await dialog.error({ title: 'Modifica non salvata', message: `Modifica non salvata: ${error.message}` });
      return;
    }
    if (!result?.ok) {
      state.shifts[editDateKey] = originalEntries;
      await dialog.error({ title: 'Modifica non salvata', message: `Modifica non salvata: ${result?.error?.message || 'esito del salvataggio non valido.'}` });
      return;
    }
    if (result.warning) await dialog.warning({ title: 'Modifica salvata con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });

    const date = parseKey(editDateKey);
    state.shownYear = date.getFullYear();
    state.shownMonth = date.getMonth();
    state.selectedKey = editDateKey;

    hideSections();
    document.getElementById('editDone').style.display = 'block';
    });
    if (!operation.started) {
      await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
    }
  });

  document.getElementById('returnAfterEdit').addEventListener('click', showCalendar);
}

export function createConfigController(state, saveState, showCalendar, operationCoordinator) {
  let editingTypeId = null;

  function resetForm() {
    editingTypeId = null;
    document.getElementById('configFormTitle').textContent = 'Aggiungi un turno';
    document.getElementById('saveType').textContent = 'Aggiungi turno';
    document.getElementById('typeCode').value = '';
    document.getElementById('typeDescription').value = '';
    document.getElementById('typeColor').value = '#f5d76e';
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

  async function persistTypes(nextTypes, { errorTitle, successTitle, successMessage, operation = 'Modifica' }) {
    const coordinated = await operationCoordinator.run(async () => {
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
      await dialog.error({
        title: errorTitle,
        message: `${operation} non salvata: ${result?.error?.message || 'esito del salvataggio non valido.'}`
      });
      return false;
    }

    if (result.warning) {
      await dialog.warning({ title: 'Salvataggio completato con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });
    }
    renderList();
    resetForm();
    if (successMessage) await dialog.success({ title: successTitle, message: successMessage });
    return true;
    });
    if (!coordinated.started) {
      await dialog.warning({ title: 'Operazione in corso', message: 'Attendi il completamento del salvataggio in corso prima di avviare un’altra modifica.' });
      return false;
    }
    return coordinated.result;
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
        reactivateButton.addEventListener('click', () => reactivateType(type.id));
        actions.appendChild(reactivateButton);
      } else {
        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'secondary-btn';
        editButton.textContent = 'Modifica';
        editButton.addEventListener('click', () => editType(type.id));

        actions.appendChild(editButton);

        if (isUsed(type.id)) {
          const archiveButton = document.createElement('button');
          archiveButton.type = 'button';
          archiveButton.className = 'outline-btn';
          archiveButton.textContent = 'Archivia';
          archiveButton.addEventListener('click', () => archiveType(type.id));
          actions.appendChild(archiveButton);
        } else {
          const deleteButton = document.createElement('button');
          deleteButton.type = 'button';
          deleteButton.className = 'danger-btn';
          deleteButton.textContent = 'Elimina';
          deleteButton.addEventListener('click', () => deleteUnusedType(type.id));
          actions.appendChild(deleteButton);
        }
      }

      item.append(color, info, actions);
      container.appendChild(item);
    });
  }

  function renderList() {
    const container = document.getElementById('configList');
    container.innerHTML = '';
    const activeTypes = state.shiftTypes.filter(type => !isTypeRecord(type) || type.archived !== true);
    const archivedTypes = state.shiftTypes.filter(type => isTypeRecord(type) && type.archived === true);
    appendTypeGroup(container, 'Tipologie attive', activeTypes, false);
    appendTypeGroup(container, 'Tipologie archiviate', archivedTypes, true);
  }

  function editType(id) {
    const type = getType(id);
    if (!isUsableTypeRecord(type) || !hasUniqueTypeId(id) || type.archived === true) return;

    editingTypeId = id;
    document.getElementById('configFormTitle').textContent = 'Modifica turno';
    document.getElementById('saveType').textContent = 'Salva modifiche';
    document.getElementById('typeCode').value = type.code;
    document.getElementById('typeDescription').value = type.description;
    document.getElementById('typeColor').value = type.color;
    document.getElementById('typeCode').focus();
  }

  async function archiveType(id) {
    const type = getType(id);
    if (!isUsableTypeRecord(type) || !hasUniqueTypeId(id) || type.archived === true) return;

    const confirmed = await dialog.confirm({
      title: 'Archivia tipologia',
      message: `La tipologia "${type.code}" non sarà disponibile per i nuovi inserimenti. I turni esistenti resteranno invariati. Vuoi continuare?`,
      primaryText: 'Archivia'
    });
    if (!confirmed) return;

    const nextTypes = state.shiftTypes.map(item => item?.id === id
      ? { ...item, archived: true }
      : copyTypeRecord(item)
    );
    await persistTypes(nextTypes, {
      errorTitle: 'Archiviazione non riuscita',
      successTitle: 'Tipologia archiviata',
      successMessage: `La tipologia "${type.code}" è stata archiviata. I turni storici sono rimasti invariati.`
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

  async function deleteUnusedType(id) {
    const type = await getUnusedActiveType(id);
    if (!type) return;

    const confirmed = await dialog.danger({
      title: 'Elimina tipologia',
      message: `La tipologia "${type.code}" non è mai stata utilizzata. Vuoi eliminarla definitivamente?`,
      primaryText: 'Elimina'
    });
    if (!confirmed) return;

    const currentType = await getUnusedActiveType(id);
    if (!currentType) return;

    const nextTypes = state.shiftTypes
      .filter(item => item?.id !== id)
      .map(copyTypeRecord);
    await persistTypes(nextTypes, {
      operation: 'Eliminazione',
      errorTitle: 'Eliminazione non salvata',
      successTitle: 'Tipologia eliminata',
      successMessage: `La tipologia "${currentType.code}" è stata eliminata definitivamente.`
    });
  }

  async function reactivateType(id) {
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
      errorTitle: 'Riattivazione non riuscita',
      successTitle: 'Tipologia riattivata',
      successMessage: `La tipologia "${type.code}" è di nuovo disponibile per i nuovi inserimenti.`
    });
  }

  document.getElementById('openConfig').addEventListener('click', () => {
    document.querySelectorAll('.panel').forEach(panel => panel.classList.remove('active'));
    document.getElementById('configPanel').classList.add('active');
    resetForm();
    renderList();
  });

  document.getElementById('cancelConfig').addEventListener('click', showCalendar);

  document.getElementById('saveType').addEventListener('click', async () => {
    const code = document.getElementById('typeCode').value.trim();
    const description = document.getElementById('typeDescription').value.trim();
    const color = document.getElementById('typeColor').value;

    if (!code) {
      await dialog.warning({ title: 'Sigla mancante', message: 'Inserisci la sigla del turno.' });
      document.getElementById('typeCode').focus();
      return;
    }

    if (!description) {
      await dialog.warning({ title: 'Descrizione mancante', message: 'Inserisci una descrizione per il turno.' });
      document.getElementById('typeDescription').focus();
      return;
    }

    const duplicate = findActiveTypeCodeDuplicate(state.shiftTypes, code, editingTypeId);

    if (duplicate) {
      await dialog.warning({ title: 'Sigla già utilizzata', message: 'Esiste già un turno con questa sigla.' });
      return;
    }

    let nextTypes;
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
        if (!confirmed) return;

        nextTypes = state.shiftTypes.map(item => item?.id === type.id
          ? { ...item, archived: true }
          : copyTypeRecord(item)
        );
        nextTypes.push({ ...type, id: createTypeId(), code, description, color, archived: false });
        successTitle = 'Nuova versione creata';
        successMessage = `La vecchia versione di "${type.code}" è stata archiviata; i turni storici non sono stati modificati.`;
      } else {
        nextTypes = state.shiftTypes.map(item => item?.id === type.id
          ? { ...item, code, description, color }
          : copyTypeRecord(item)
        );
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
    }

    await persistTypes(nextTypes, { errorTitle: 'Tipologia non salvata', successTitle, successMessage });
  });
}
