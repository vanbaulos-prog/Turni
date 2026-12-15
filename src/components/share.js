import { listCalendars, loadCalendarState } from '../services/storage.js';
import { generateIcs } from '../services/ics.js';
import { keyOf } from '../services/date-utils.js';

export function initializeShare(state, controllers, coordinator) {
  const element = id => document.getElementById(id);
  const modal = element('shareDialog');
  const calendar = element('shareCalendar');
  const period = element('sharePeriod');
  const start = element('shareStart');
  const end = element('shareEnd');
  const status = element('shareStatus');
  const prepare = element('sharePrepare');
  const share = element('shareNative');
  const download = element('shareDownload');
  let catalog = [];
  let file = null;
  let generation = 0;
  let preparing = false;

  function invalidate() {
    generation++;
    file = null;
    share.hidden = true;
    download.hidden = true;
    status.textContent = '';
  }

  function updatePeriod() {
    element('shareDates').hidden = period.value !== 'custom';
    invalidate();
  }

  function selectedDates() {
    if (period.value === 'custom') return [start.value, end.value];
    const now = new Date();
    const offset = period.value === 'next' ? 1 : 0;
    return [
      keyOf(new Date(now.getFullYear(), now.getMonth() + offset, 1)),
      keyOf(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0))
    ];
  }

  element('openShare').addEventListener('click', async () => {
    if (coordinator.busy || modal.open) return;
    const request = ++generation;
    try {
      const entries = await listCalendars();
      if (request !== generation || coordinator.busy) return;
      catalog = entries;
      calendar.replaceChildren();
      for (const item of entries) {
        const option = document.createElement('option');
        option.value = item.id;
        option.textContent = item.name;
        calendar.appendChild(option);
      }
      calendar.value = state.activeCalendarId;
      period.value = 'current';
      start.value = '';
      end.value = '';
      updatePeriod();
      element('shareDraftNotice').hidden = !controllers.some(controller => controller.hasPendingChanges());
      modal.showModal();
      calendar.focus();
    } catch (error) {
      if (request !== generation) return;
      await import('./dialog.js').then(({ dialog }) => dialog.error({
        title: 'Calendari non disponibili', message: 'Non è possibile leggere i calendari. Riprova.'
      }));
    }
  });

  for (const control of [calendar, start, end]) control.addEventListener('change', invalidate);
  for (const control of [start, end]) control.addEventListener('input', invalidate);
  period.addEventListener('change', updatePeriod);
  modal.addEventListener('close', () => {
    invalidate();
    const opener = element('calendarActionsToggle');
    if (opener.isConnected && !opener.disabled && opener.getClientRects().length) opener.focus();
  });
  element('shareClose').addEventListener('click', () => modal.close());

  prepare.addEventListener('click', async () => {
    if (preparing || coordinator.busy || !modal.open) return;
    invalidate();
    const request = generation;
    const calendarId = calendar.value;
    const [from, to] = selectedDates();
    preparing = true;
    prepare.disabled = true;
    try {
      const metadata = catalog.find(item => item.id === calendarId);
      if (!metadata) throw new Error('Il calendario selezionato non è disponibile.');
      if (!Object.hasOwn(metadata, 'originId')) {
        throw new Error('Apri prima il calendario selezionato, poi riprova a preparare il file.');
      }
      const snapshot = await loadCalendarState(calendarId);
      if (!snapshot) throw new Error('Il calendario selezionato non è più disponibile.');
      const result = await generateIcs(snapshot, from, to);
      const latest = await loadCalendarState(calendarId);
      if (!latest || latest.revision !== snapshot.revision || latest.calendar.originId !== snapshot.calendar.originId) {
        throw new Error('Il calendario è cambiato durante la preparazione. Prepara nuovamente il file.');
      }
      if (request !== generation || !modal.open || coordinator.busy) return;
      file = new File([result.content], 'turni.ics', { type: 'text/calendar' });
      download.hidden = false;
      let supported = false;
      try { supported = typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] }) === true; } catch {}
      share.hidden = !supported;
      status.textContent = result.warnings.length
        ? 'Il file contiene i turni salvati al momento della preparazione. Alcune tipologie non sono disponibili: gli eventi useranno una descrizione generica.'
        : 'Il file è pronto e contiene i turni salvati al momento della preparazione.';
    } catch (error) {
      if (request === generation && modal.open) {
        status.textContent = `Impossibile preparare il file. ${error.message}`;
      }
    } finally {
      preparing = false;
      prepare.disabled = false;
    }
  });

  share.addEventListener('click', () => {
    if (!file || !modal.open || coordinator.busy) return;
    const request = generation;
    try {
      navigator.share({ files: [file] }).catch(error => {
        if (error?.name !== 'AbortError' && modal.open && request === generation) {
          status.textContent = 'Condivisione non riuscita. Puoi scaricare il file.';
        }
      });
    } catch (error) {
      if (error?.name !== 'AbortError' && modal.open && request === generation) {
        status.textContent = 'Condivisione non riuscita. Puoi scaricare il file.';
      }
    }
  });
  download.addEventListener('click', () => {
    if (!file || !modal.open || coordinator.busy) return;
    try {
      const url = URL.createObjectURL(file);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        link.click();
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      status.textContent = 'Download non riuscito. Riprova.';
    }
  });
  element('openShare').disabled = false;
}
