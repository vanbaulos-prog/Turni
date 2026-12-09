import { formatDate, parseKey, escapeHtml } from '../services/date-utils.js';
import { dialog } from './dialog.js';
import { findShiftConflicts, getShiftInterval } from '../services/shift-utils.js';

export function createEditController(state, saveState, showCalendar) {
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
      const type = state.shiftTypes.find(shiftType => shiftType.id === entry.typeId);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'outline-btn';
      const code = type ? type.code : entry.typeId;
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

    state.shiftTypes.forEach(type => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'shift-choice';
      if (type.id === editSelected) button.classList.add('selected');
      button.innerHTML = `<strong>${escapeHtml(type.code)}</strong><small>${escapeHtml(type.description)}</small>`;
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

    const currentType = state.shiftTypes.find(type => type.id === currentShift[0].typeId);
    document.getElementById('currentShift').textContent = currentType
      ? `Turno attuale: ${currentType.code} – ${currentType.description}`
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
    const selected = await getSelectedEntryForDeletion();
    if (!selected) return;

    const type = state.shiftTypes.find(item => item.id === selected.entry.typeId);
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

  document.getElementById('saveEdit').addEventListener('click', async () => {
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

  document.getElementById('returnAfterEdit').addEventListener('click', showCalendar);
}

export function createConfigController(state, saveState, showCalendar) {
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
    return state.shiftTypes.find(type => type.id === id);
  }

  function renderList() {
    const container = document.getElementById('configList');
    container.innerHTML = '';

    if (state.shiftTypes.length === 0) {
      container.innerHTML = '<div class="empty-message">Non hai ancora configurato nessun turno.</div>';
      return;
    }

    state.shiftTypes.forEach(type => {
      const item = document.createElement('div');
      item.className = 'config-item';

      const color = document.createElement('div');
      color.className = 'config-color';
      color.style.background = type.color;

      const info = document.createElement('div');
      info.className = 'config-info';
      info.innerHTML = `<strong>${escapeHtml(type.code)}</strong><small>${escapeHtml(type.description)}</small>`;

      const actions = document.createElement('div');
      actions.className = 'config-actions';

      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.className = 'secondary-btn';
      editButton.textContent = 'Modifica';
      editButton.addEventListener('click', () => editType(type.id));

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'danger-btn';
      deleteButton.textContent = 'Elimina';
      deleteButton.addEventListener('click', async () => await deleteType(type.id));

      actions.append(editButton, deleteButton);
      item.append(color, info, actions);
      container.appendChild(item);
    });
  }

  function editType(id) {
    const type = getType(id);
    if (!type) return;

    editingTypeId = id;
    document.getElementById('configFormTitle').textContent = 'Modifica turno';
    document.getElementById('saveType').textContent = 'Salva modifiche';
    document.getElementById('typeCode').value = type.code;
    document.getElementById('typeDescription').value = type.description;
    document.getElementById('typeColor').value = type.color;
    document.getElementById('typeCode').focus();
  }

  async function deleteType(id) {
    const type = getType(id);
    if (!type) return;

    const typeIsUsed = Object.values(state.shifts).some(entries =>
      Array.isArray(entries) && entries.some(entry => entry.typeId === id)
    );

    if (typeIsUsed) {
      await dialog.warning({ title: 'Tipologia in uso', message: `Il turno "${type.code}" è già utilizzato nel calendario. Non puoi eliminarlo finché è presente in almeno una giornata.` });
      return;
    }

    const confirmed = await dialog.danger({
      title: 'Conferma eliminazione',
      message: `Vuoi eliminare il turno "${type.code}"?`
    });
    if (!confirmed) return;

    const previousTypes = state.shiftTypes;
    state.shiftTypes = state.shiftTypes.filter(item => item.id !== id);
    const result = await saveState(state);
    if (!result.ok) {
      state.shiftTypes = previousTypes;
      await dialog.error({ title: 'Eliminazione non salvata', message: `Eliminazione non salvata: ${result.error.message}` });
      return;
    }
    if (result.warning) await dialog.warning({ title: 'Eliminazione salvata con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });
    renderList();
    resetForm();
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

    const duplicate = state.shiftTypes.find(type =>
      type.code.toLowerCase() === code.toLowerCase() && type.id !== editingTypeId
    );

    if (duplicate) {
      await dialog.warning({ title: 'Sigla già utilizzata', message: 'Esiste già un turno con questa sigla.' });
      return;
    }

    const previousTypes = state.shiftTypes.map(type => ({ ...type }));
    if (editingTypeId) {
      const type = getType(editingTypeId);
      if (!type) return;
      type.code = code;
      type.description = description;
      type.color = color;
    } else {
      state.shiftTypes.push({
        id: `custom-${Date.now()}`,
        code,
        description,
        color
      });
    }

    const result = await saveState(state);
    if (!result.ok) {
      state.shiftTypes = previousTypes;
      renderList();
      await dialog.error({ title: 'Tipologia non salvata', message: `Tipologia non salvata: ${result.error.message}` });
      return;
    }
    if (result.warning) await dialog.warning({ title: 'Tipologia salvata con avviso', message: `Dati salvati in ${result.backend}, ma con un avviso: ${result.warning}` });
    renderList();
    resetForm();
    await dialog.success({ title: 'Tipologia salvata', message: 'Tipologia di turno salvata correttamente.' });
  });
}
