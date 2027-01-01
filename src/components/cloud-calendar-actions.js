/** Existing dialogs/menu/sheet own motion; this owner only publishes confirmed data. */
export function createCloudCalendarActionsInterface({ document, boundary, dialog, canStart, run,
  approveDelete, publish, refreshCatalog, setPending = () => {}, pageTarget = globalThis }) {
  const context = boundary.applicationContext, route = boundary.cloudActions;
  const panel = document.getElementById('cloudActionsOutcome');
  const message = document.getElementById('cloudActionsMessage');
  const verify = document.getElementById('cloudActionsVerify');
  const read = document.getElementById('cloudActionsRead');
  const reload = document.getElementById('cloudActionsReload');
  let epoch = 0, captured = null, attempt = null, busy = false, mode = 'idle', receipt = null;
  const current = ticket => epoch === ticket && captured && context.isCurrent(captured);
  const needsExit = () => busy || ['uncertain','unread'].includes(mode);
  const texts = {
    idle: '', sending: 'Operazione in corso…',
    uncertain: 'Esito non confermato. Il calendario potrebbe essere già stato modificato: usa Verifica esito con il tentativo originale.',
    unread: 'Operazione confermata. Caricamento non completato: riprova solo la lettura, senza ripetere l’operazione.',
    success: 'Operazione confermata e calendario aggiornato.',
    conflict: 'Il calendario è cambiato. Aggiorna l’elenco, controlla i dati e scegli nuovamente l’azione. Le bozze sono conservate.',
    duplicate: 'Esiste già un tuo calendario con questo nome. Scegli un nome diverso.',
    error: 'Operazione rifiutata. Nessun successo confermato. Aggiorna l’elenco prima di riprovare.',
    lost: 'Verifica persa dopo il cambio di contesto. L’operazione potrebbe essere stata eseguita: aggiorna l’elenco prima di modificarlo.'
  };
  function sync() {
    if (captured && !context.isCurrent(captured)) contextChanged();
    const cloud = context.getContext()?.backend === 'supabase';
    setPending(cloud && needsExit());
    panel.hidden = !cloud || mode === 'idle'; panel.setAttribute('aria-busy',String(busy));
    message.textContent = texts[mode];
    verify.hidden = !cloud || mode !== 'uncertain'; verify.disabled = busy;
    read.hidden = !cloud || mode !== 'unread'; read.disabled = busy;
    reload.hidden = !cloud || !['conflict','error','lost','duplicate'].includes(mode); reload.disabled = busy;
  }
  function contextChanged() {
    const lost = needsExit(); epoch++; captured = null; attempt = null; receipt = null; mode = lost ? 'lost' : 'idle';
  }
  async function apply(result, ticket) {
    if (!current(ticket)) return;
    if (result?.ok && result.outcome === 'confirmed' && route.isCurrent(result)) {
      receipt = result.receipt; mode = 'unread';
      if (result.refresh?.ok && result.data) {
        // A newly edited draft during uncertainty needs another explicit decision.
        if (attempt.kind === 'delete' && !await approveDelete(attempt.calendarId,{ replacementId: result.data.snapshot?.calendar.id ?? null })) return;
        if (!current(ticket) || !route.isCurrent(result)) return;
        const handle = attempt;
        if (await publish(result) !== false) {
          route.releaseCalendarAction(handle); attempt = null; captured = null; mode = 'success';
        }
      }
    } else if (receipt) mode = 'unread';
    else if (result?.outcome === 'uncertain') mode = 'uncertain';
    else if (result?.code === 'calendar-revision-conflict') { mode = 'conflict'; attempt = null; }
    else if (result?.code === 'calendar-name-conflict') { mode = 'duplicate'; attempt = null; }
    else { mode = 'error'; attempt = null; }
  }
  async function perform(work, control) {
    if (busy || !canStart()) return false;
    busy = true; sync(); const ticket = epoch;
    try { return await run(() => work(ticket)); }
    catch { if (current(ticket)) mode = receipt ? 'unread' : attempt ? 'uncertain' : 'error'; }
    finally {
      busy = false; sync();
      const active = document.activeElement;
      if (epoch === ticket && (!active?.isConnected || active === document.body || active === control)) {
        const target = mode === 'uncertain' ? verify : mode === 'unread' ? read : reload.hidden ? panel : reload;
        if (!target.hidden && !target.disabled) target.focus();
      }
    }
  }
  async function start(kind, calendar) {
    if (needsExit() || ['lost','conflict','error'].includes(mode) || !canStart() || calendar?.role !== 'owner') return false;
    // Reserve immediately to deduplicate clicks, including while dialogs are open.
    busy = true; captured = context.getContext(); const ticket = epoch;
    try {
      if (kind === 'delete' && !await approveDelete(calendar.id)) return false;
      if (!current(ticket)) return false;
      const name = kind === 'rename' ? await dialog.prompt({ title: 'Rinomina calendario cloud', initialValue: calendar.name,
        errorMessage: mode === 'duplicate' ? texts.duplicate : undefined,
        validate: value => !value.trim() || [...value.trim()].length > 60 ? 'Inserisci un nome da 1 a 60 caratteri.' : '',
        primaryText: 'Rinomina' }) : null;
      if (kind === 'rename' && name === null) return false;
      if (kind === 'delete' && !await dialog.danger({ title: `Eliminare “${calendar.name}”?`,
        message: 'Il calendario e tutti i suoi turni, tipologie e inviti saranno eliminati definitivamente per tutti i collaboratori. Questa azione non può essere annullata.',
        primaryText: 'Elimina definitivamente', secondaryText: 'Annulla' })) return false;
      if (!current(ticket)) return false;
      busy = false;
      return await perform(async currentTicket => {
        const prepared = await route.prepareCalendarAction({ kind, calendarId: calendar.id, expectedRevision: calendar.revision, ...(kind === 'rename' ? {name} : {}) });
        if (!current(currentTicket)) return;
        if (!prepared.ok) { mode = 'error'; return; }
        attempt = prepared.attempt; receipt = null; mode = 'sending'; sync();
        await apply(await route.sendCalendarAction(attempt),currentTicket);
      });
    } finally { busy = false; sync(); }
  }
  const recover = method => perform(async ticket => {
    if (!attempt || !current(ticket)) return;
    await apply(await route[method](attempt),ticket);
  },method === 'replayCalendarAction' ? verify : read);
  verify.addEventListener('click', () => { if (mode === 'uncertain') return recover('replayCalendarAction'); });
  read.addEventListener('click', () => { if (mode === 'unread') return recover('readCalendarAction'); });
  reload.addEventListener('click', () => perform(async ticket => {
    const origin = context.getContext(); await refreshCatalog();
    if (epoch === ticket && context.isCurrent(origin)) { captured = null; mode = 'idle'; }
  },reload));
  async function confirmExit({ keep = false } = {}) {
    if (busy) return false;
    if (!needsExit()) return true;
    const origin = context.getContext(), ticket = epoch;
    return await dialog.confirm({ title: 'Lasciare la verifica?', primaryText: 'Continua', secondaryText: 'Resta qui',
      message: 'L’operazione potrebbe essere già stata eseguita. ' + (keep
        ? 'La verifica resta nelle Impostazioni finché il contesto è lo stesso. Ricaricare o cambiare account/calendario perde il tentativo in memoria e non annulla la richiesta.'
        : 'Cambiare contesto o ricaricare perde il tentativo in memoria e non annulla la richiesta. Aggiorna l’elenco prima di modificare ancora.') }) === true
      && ticket === epoch && context.isCurrent(origin);
  }
  pageTarget?.addEventListener?.('beforeunload',event => { if (needsExit()) { event.preventDefault(); event.returnValue = ''; } });
  sync();
  return Object.freeze({ start, sync, contextChanged, needsExit, confirmExit, getStatus: () => mode });
}
