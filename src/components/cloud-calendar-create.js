/** UI owner for one in-memory cloud creation attempt. Existing dialog motion only.
 * Publication changes the catalog, never the active snapshot or editor drafts.
 */
export function createCloudCalendarInterface({ document, boundary, dialog, initialTypes, publishCatalog,
  canStart = () => true, run = async work => ({ started: true, result: await work() }), pageTarget = globalThis,
  openCreatedCalendar, hasActiveCalendar = () => true }) {
  const context = boundary.applicationContext;
  const route = boundary.cloudCreate;
  const create = document.getElementById('createCalendarFromSettings');
  const panel = document.getElementById('cloudCreateOutcome');
  const message = document.getElementById('cloudCreateMessage');
  const verify = document.getElementById('cloudCreateVerify');
  const read = document.getElementById('cloudCreateRead');
  const refresh = document.getElementById('cloudCreateRefresh');
  const openCreated = document.getElementById('cloudCreateOpen');
  const stay = document.getElementById('cloudCreateStay');
  let createdId = null, choiceDone = false, opening = false;
  let epoch = 0, attempt = null, captured = null, mode = 'idle', busy = false, name = '';
  let receipt = null;
  let catalogNotice = '';
  const cloud = () => context.getContext()?.backend === 'supabase';
  const current = ticket => ticket === epoch && captured && context.isCurrent(captured);
  const needsExit = () => busy || ['uncertain', 'unread'].includes(mode);
  const texts = {
    idle: 'Il nuovo calendario sarà privato, senza turni, con le tipologie iniziali standard. Il calendario attivo e le bozze restano invariati.',
    preparing: 'Preparazione della creazione in corso. Attendi prima di riprovare.',
    sending: 'Creazione in corso. Attendi prima di riprovare.',
    uncertain: 'Esito non confermato: il calendario potrebbe essere già stato creato. Usa Verifica esito; non inviare una nuova creazione.',
    unread: 'Calendario creato. Non è stato possibile caricarne i dati: usa Riprova caricamento, senza creare un altro calendario.',
    success: 'Calendario creato e caricato nell’elenco. Puoi aprirlo dalle Impostazioni; il calendario attivo è rimasto invariato.',
    duplicate: 'Esiste già un tuo calendario con questo nome. Scegli un nome diverso.',
    error: 'Creazione rifiutata. Nessun successo confermato: controlla il nome e riprova.',
    invalid: 'Inserisci un nome da 1 a 60 caratteri.',
    lost: 'Il contesto è cambiato e la verifica non è più disponibile. Il calendario potrebbe essere già stato creato: aggiorna l’elenco prima di iniziare un’altra creazione.',
    catalogError: 'Elenco non aggiornato. Riprova Aggiorna elenco prima di creare un altro calendario.'
  };
  function contextChanged() {
    createdId = null; choiceDone = false;
    const lost = needsExit() || mode === 'lost' || mode === 'catalogError';
    epoch++; attempt = null; receipt = null; captured = null; name = ''; catalogNotice = '';
    mode = lost ? 'lost' : 'idle';
    sync();
  }
  function sync() {
    if (captured && !context.isCurrent(captured)) {
      createdId = null; choiceDone = false;
      // Do not retain account-specific handles/fields in another context.
      const lost = needsExit();
      epoch++; attempt = null; receipt = null; captured = null; name = ''; catalogNotice = '';
      mode = lost ? 'lost' : 'idle';
    }
    const enabled = cloud();
    if (panel) { panel.hidden = !enabled; panel.setAttribute('aria-busy', String(busy)); }
    if (message) message.textContent = (texts[mode] ?? texts.error) + catalogNotice;
    if (enabled && create) create.disabled = busy || opening || ['uncertain', 'unread', 'lost', 'catalogError'].includes(mode);
    if (verify) { verify.hidden = !enabled || mode !== 'uncertain'; verify.disabled = busy; }
    if (read) { read.hidden = !enabled || mode !== 'unread'; read.disabled = busy; }
    if (refresh) refresh.disabled = busy || opening || !enabled;
    if (openCreated) { openCreated.hidden = !enabled || mode !== 'success' || !createdId || choiceDone || !openCreatedCalendar; openCreated.disabled = busy || opening; }
    if (stay) {
      stay.hidden = !enabled || mode !== 'success' || !createdId || choiceDone;
      stay.textContent = hasActiveCalendar() ? 'Resta nel calendario attuale' : 'Resta nell’elenco';
      stay.disabled = busy || opening;
    }
  }
  async function perform(work, focusControl) {
    if (busy || opening || !cloud() || !canStart()) return false;
    busy = true; sync();
    const ticket = epoch;
    try { return await run(() => work(ticket)); }
    catch {
      if (ticket === epoch) mode = receipt ? 'unread' : attempt ? 'uncertain' : 'error';
      return false;
    }
    finally {
      busy = false; sync();
      const target = focusControl && !focusControl.disabled && !focusControl.hidden ? focusControl
        : create && !create.disabled && !create.hidden ? create : panel;
      const active = document.activeElement;
      const ownedFocus = !active?.isConnected || active === document.body || [focusControl, create, panel, verify, read, refresh].includes(active);
      if (ownedFocus && ticket === epoch && cloud() && target?.isConnected && !target.hidden) target.focus();
    }
  }
  function apply(result, ticket) {
    if (!current(ticket)) { sync(); return; }
    if (result?.ok && result.outcome === 'confirmed' && route.isCurrent(result)
      && result.receipt?.ok === true && result.receipt.calendarId === result.calendarId && result.revision === 0) {
      receipt = result.receipt; mode = 'unread';
      if (result.refresh?.ok && result.data) {
        // Synchronous publication after both provenance/context checks.
        publishCatalog(result.data.catalog);
        createdId = result.calendarId; choiceDone = false;
        mode = 'success'; attempt = null;
      }
    } else if (receipt) mode = 'unread';
    else if (result?.outcome === 'uncertain') mode = 'uncertain';
    else if (result?.code === 'calendar-name-conflict') { mode = 'duplicate'; attempt = null; }
    else if (result?.code === 'invalid-create-payload') { mode = 'invalid'; attempt = null; }
    else if (['stale-request', 'invalid-create-attempt', 'session-invalid'].includes(result?.code)) {
      contextChanged(); return;
    } else { mode = 'error'; attempt = null; }
    sync();
  }
  async function send(method, ticket) {
    try { apply(await route[method](attempt), ticket); }
    catch {
      if (current(ticket)) { mode = receipt ? 'unread' : 'uncertain'; sync(); }
      else sync();
    }
  }
  function start() {
    sync();
    if (['uncertain', 'unread', 'lost', 'catalogError'].includes(mode)) return Promise.resolve(false);
    return perform(async ticket => {
      captured = context.getContext();
      const value = await dialog.prompt({ title: 'Crea calendario cloud', primaryText: 'Crea calendario',
        message: 'Calendario privato con tipologie iniziali standard e nessun turno. Il calendario attivo non cambia.',
        initialValue: name, errorMessage: ['duplicate', 'invalid'].includes(mode) ? texts[mode] : undefined });
      if (!current(ticket)) return;
      if (value === null) return;
      name = value; receipt = null; catalogNotice = ''; mode = 'preparing'; sync();
      let prepared;
      try { prepared = await route.prepareCreateAttempt({ name, shiftTypes: initialTypes() }); }
      catch { if (current(ticket)) { mode = 'error'; sync(); } return; }
      if (!current(ticket)) return;
      if (!prepared.ok) { apply(prepared, ticket); return; }
      attempt = prepared.attempt; receipt = null; mode = 'sending'; sync();
      await send('createCalendar', ticket);
    }, create);
  }
  function recover(method, expected, control) {
    sync();
    if (mode !== expected || !attempt || !captured || !context.isCurrent(captured)) { sync(); return Promise.resolve(false); }
    return perform(ticket => send(method, ticket), control);
  }
  async function refreshCatalog() {
    return perform(async ticket => {
      const origin = context.getContext();
      try {
        const catalog = await boundary.persistence.listCalendars();
        if (ticket !== epoch || !context.isCurrent(origin)) { sync(); return; }
        publishCatalog(catalog);
        catalogNotice = '';
        // Catalog presence alone cannot resolve an uncertain operation.
        if (['lost', 'catalogError'].includes(mode)) mode = 'idle';
      } catch {
        if (ticket === epoch) {
          catalogNotice = ' Impossibile aggiornare l’elenco. Riprova.';
          if (['lost', 'catalogError'].includes(mode)) mode = 'catalogError';
        }
      }
      sync();
    }, refresh);
  }
  async function confirmExit({ keep = false } = {}) {
    if (busy) return false;
    if (!['uncertain', 'unread'].includes(mode)) return true;
    const ticket = epoch, origin = context.getContext();
    const accepted = await dialog.confirm({ title: 'Lasciare la verifica della creazione?', primaryText: 'Continua', secondaryText: 'Resta qui',
      message: (mode === 'unread' ? 'Il calendario è già stato creato. ' : 'Il calendario potrebbe essere già stato creato. ') + (keep
        ? 'Puoi tornare nelle Impostazioni per recuperare lo stesso tentativo. Ricaricando o cambiando account perderai questa verifica.'
        : 'Cambiando contesto perderai la verifica in memoria. Dopo l’accesso aggiorna l’elenco prima di creare ancora. Una richiesta già inviata non viene annullata.') });
    return accepted === true && ticket === epoch && context.isCurrent(origin);
  }
  verify?.addEventListener('click', () => recover('replayCreateAttempt', 'uncertain', verify));
  read?.addEventListener('click', () => recover('readCreatedCalendar', 'unread', read));
  refresh?.addEventListener('click', refreshCatalog);
  openCreated?.addEventListener('click', async () => {
    if (busy || opening || !canStart() || mode !== 'success' || !createdId || !captured || !context.isCurrent(captured)) return;
    const id = createdId, origin = captured, owned = document.activeElement === openCreated; opening = true; sync();
    try { await openCreatedCalendar?.(id, openCreated); }
    finally {
      opening = false; sync();
      if (owned && context.isCurrent(origin) && !openCreated.hidden && !openCreated.disabled
        && (!document.activeElement?.isConnected || document.activeElement === document.body)) openCreated.focus();
    }
  });
  stay?.addEventListener('click', () => {
    if (busy || opening || mode !== 'success' || !captured || !context.isCurrent(captured)) return;
    choiceDone = true; sync(); if (create && !create.disabled) create.focus();
  });
  pageTarget?.addEventListener?.('beforeunload', event => {
    if (!needsExit()) return;
    event.preventDefault(); event.returnValue = '';
  });
  pageTarget?.addEventListener?.('pageshow', sync);
  sync();
  return Object.freeze({ start, sync, confirmExit, contextChanged, needsExit,
    verify: () => recover('replayCreateAttempt', 'uncertain', verify),
    read: () => recover('readCreatedCalendar', 'unread', read), refreshCatalog,
    getStatus: () => mode });
}
