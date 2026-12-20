import { previewBackupImport, MAX_BACKUP_BYTES } from '../services/backup-preview.js';
import { importBackup } from '../services/backup-import.js';

/** Wires the additive restore flow; all catalog changes remain coordinated by the app. */
export function initializeRestoreBackup({ coordinator, dialog, refreshCatalog, blocked, preview = previewBackupImport, importData = importBackup }) {
  const el = id => document.getElementById(id);
  const panel = el('settingsPanel'), fileInput = el('restoreFile');
  const status = el('restoreStatus'), previewPanel = el('restorePreview'), resultPanel = el('restoreResult');
  let generation = 0, text = null, proposal = null, reading = false, importing = false;
  const visible = () => panel.classList.contains('active') && !blocked();
  const focus = element => {
    if (visible() && !coordinator.busy && !el('appDialog').open && element.isConnected && !element.disabled && element.getClientRects().length) element.focus();
  };
  function clear() {
    generation++;
    text = null; proposal = null; fileInput.value = '';
    previewPanel.hidden = true;
    resultPanel.hidden = true;
    status.textContent = '';
  }
  function leave() { clear(); }
  function items(container, values) {
    container.replaceChildren();
    for (const value of values) {
      const item = document.createElement('li');
      item.textContent = value;
      container.appendChild(item);
    }
  }
  el('restoreBackup').addEventListener('click', () => {
    if (reading || importing || coordinator.busy || !visible()) return;
    fileInput.value = '';
    fileInput.click();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file || importing || coordinator.busy || !visible()) return;
    const request = ++generation;
    reading = true;
    text = null; proposal = null;
    previewPanel.hidden = true; resultPanel.hidden = true;
    status.textContent = 'Lettura del backup…';
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Il file supera il limite di 20 MiB.');
      const content = await file.text();
      const result = await preview(content);
      if (request !== generation || !visible() || coordinator.busy) return;
      text = content; proposal = result;
      el('restoreSummary').textContent = `Data: ${new Date(result.exportedAt).toLocaleString()}. Calendari: ${result.calendarCount}, tipologie: ${result.typeCount}, turni: ${result.shiftCount}.`;
      items(el('restoreCalendars'), result.calendars.map(c => {
        const rename = c.nameConflict ? ` — Verrà importato come: ${c.proposedName}` : '';
        const warning = c.warnings.length ? ' — Alcuni turni hanno una tipologia non disponibile.' : '';
        const duplicate = c.originIdConflict ? ' — Sarà creata una copia indipendente.' : '';
        return `Calendario: ${c.originalName}${rename}${warning}${duplicate}`;
      }));
      previewPanel.hidden = false;
      status.textContent = '';
      focus(el('restoreImport'));
    } catch (error) {
      if (request === generation && visible()) status.textContent = `Impossibile leggere il backup. ${error?.message || 'Riprova.'}`;
    } finally { reading = false; }
  });
  el('restoreCancel').addEventListener('click', () => { if (importing || coordinator.busy) return; clear(); focus(el('restoreBackup')); });
  el('restoreImport').addEventListener('click', async () => {
    if (!text || !proposal || importing || reading || coordinator.busy || !visible()) return;
    importing = true;
    const request = generation, selectedText = text, selectedProposal = proposal;
    let committed = false;
    try {
      const operation = await coordinator.run(async () => {
        const confirmed = await dialog.confirm({ title: 'Importare questi calendari?', message: 'I calendari del backup verranno aggiunti a quelli già presenti. Nessun calendario esistente verrà sostituito o eliminato.', primaryText: 'Importa calendari', secondaryText: 'Annulla' });
        if (!confirmed || request !== generation || !visible()) return { cancelled: true };
        status.textContent = 'Importazione dei calendari in corso…';
        const result = await importData(selectedText);
        committed = true;
        let refreshFailed = false;
        try { await refreshCatalog(); } catch { refreshFailed = true; }
        return { result, refreshFailed };
      });
      if (!operation.started || operation.result?.cancelled) return;
      const { result, refreshFailed } = operation.result;
      text = null; proposal = null; fileInput.value = '';
      previewPanel.hidden = true;
      resultPanel.hidden = false;
      const changed = result.calendars.some((c, i) => c.name !== selectedProposal.calendars[i]?.proposedName);
      el('restoreResultText').textContent = `Calendari aggiunti: ${result.calendarCount}, tipologie: ${result.typeCount}, turni: ${result.shiftCount}.${changed ? ' Alcuni nomi sono cambiati rispetto all’anteprima.' : ''}${refreshFailed ? ' Impossibile aggiornare la lista: riapri le impostazioni o ricarica la pagina.' : ''}`;
      items(el('restoreResultNames'), result.calendars.map(c => c.name));
      status.textContent = '';
    } catch {
      if (request === generation && visible()) status.textContent = committed
        ? 'Calendari importati, ma non è stato possibile aggiornare la vista. Ricarica la pagina.'
        : 'Importazione non riuscita. Nessun calendario è stato aggiunto. Puoi riprovare.';
    } finally {
      importing = false;
      if (visible() && !coordinator.busy) focus(resultPanel.hidden ? el('restoreImport') : el('restoreGoCalendars'));
    }
  });
  el('restoreGoCalendars').addEventListener('click', () => {
    if (coordinator.busy || !visible()) return;
    const title = el('calendarManagementTitle');
    title.scrollIntoView({ block: 'start' });
    title.focus();
  });
  return { leave };
}
