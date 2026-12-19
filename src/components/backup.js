import { exportBackup } from '../services/backup.js';

export function initializeBackup(coordinator, exportData = exportBackup) {
  const button = document.getElementById('downloadBackup');
  const status = document.getElementById('backupStatus');
  const panel = document.getElementById('settingsPanel');
  let preparing = false;
  let generation = 0;

  const sync = () => { button.disabled = preparing || coordinator.busy; };
  const leave = () => { generation++; status.textContent = ''; };
  const current = request => request === generation && !coordinator.busy && panel.classList.contains('active');

  button.addEventListener('click', async () => {
    if (preparing || coordinator.busy || !panel.classList.contains('active')) return;
    const request = ++generation;
    preparing = true;
    sync();
    status.textContent = 'Preparazione backup…';
    try {
      const content = await exportData();
      if (!current(request)) {
        if (request === generation && panel.classList.contains('active')) status.textContent = 'Preparazione interrotta. Riprova.';
        return;
      }
      if (typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function'
        || typeof URL?.revokeObjectURL !== 'function') throw new Error('Download non disponibile');
      const now = new Date();
      const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
      const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `turni-backup-${date}.json`;
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
      status.textContent = 'Download del backup avviato.';
    } catch {
      if (current(request)) status.textContent = 'Impossibile scaricare il backup. Riprova.';
    } finally {
      preparing = false;
      sync();
      if (current(request) && !button.disabled && button.isConnected && button.getClientRects().length
        && document.activeElement === document.body && !document.getElementById('appDialog')?.open) button.focus();
    }
  });
  return { leave, sync };
}
