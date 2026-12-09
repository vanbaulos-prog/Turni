const DIALOG_TYPES = new Set(['info', 'success', 'warning', 'error', 'confirm', 'danger']);
const CONFIRM_TYPES = new Set(['confirm', 'danger']);
const DEFAULTS = {
  info: { title: 'Informazione', icon: 'i', primaryText: 'Chiudi' },
  success: { title: 'Operazione completata', icon: '✓', primaryText: 'Chiudi' },
  warning: { title: 'Attenzione', icon: '!', primaryText: 'Chiudi' },
  error: { title: 'Si è verificato un errore', icon: '×', primaryText: 'Chiudi' },
  confirm: { title: 'Conferma', icon: '?', primaryText: 'Conferma', secondaryText: 'Annulla' },
  danger: { title: 'Conferma eliminazione', icon: '!', primaryText: 'Elimina', secondaryText: 'Annulla' }
};

const dialogElement = document.getElementById('appDialog');
const titleElement = document.getElementById('appDialogTitle');
const messageElement = document.getElementById('appDialogMessage');
const iconElement = document.getElementById('appDialogIcon');
const actionsElement = document.getElementById('appDialogActions');

if (!dialogElement || !titleElement || !messageElement || !iconElement || !actionsElement) {
  throw new Error('Markup del dialogo Turni mancante o incompleto.');
}

const requests = [];
let activeRequest = null;

function isConfirmation(type) {
  return CONFIRM_TYPES.has(type);
}

function restoreFocus(element) {
  if (element?.isConnected && typeof element.focus === 'function') element.focus();
}

function completeActive(value) {
  if (!activeRequest) return;

  const request = activeRequest;
  activeRequest = null;
  request.resolve(value);

  if (requests.length === 0) restoreFocus(request.opener);
  processQueue();
}

function finish(value) {
  if (!activeRequest || activeRequest.settling) return;

  // If external code has already closed the dialog, its close event owns the
  // result and must resolve this request as a cancellation.
  if (!dialogElement.open) {
    activeRequest.settling = true;
    activeRequest.closeResult = false;
    return;
  }

  activeRequest.settling = true;
  activeRequest.closeResult = value;
  try {
    dialogElement.close();
  } catch {
    // Never leave this request pending if the host environment rejects close().
    activeRequest.closeResult = false;
    completeActive(false);
  }
}

function processQueue() {
  if (activeRequest || requests.length === 0) return;

  const request = requests.shift();
  activeRequest = request;
  const { options } = request;
  const defaults = DEFAULTS[options.type];

  dialogElement.className = 'app-dialog app-dialog--' + options.type;
  titleElement.textContent = options.title ?? defaults.title;
  messageElement.textContent = options.message ?? '';
  iconElement.textContent = defaults.icon;
  actionsElement.replaceChildren();

  if (isConfirmation(options.type) || options.secondaryText !== undefined) {
    const secondary = document.createElement('button');
    secondary.type = 'button';
    secondary.className = 'dialog-btn dialog-btn--secondary';
    secondary.textContent = options.secondaryText ?? defaults.secondaryText ?? 'Annulla';
    secondary.addEventListener('click', () => finish(false), { once: true });
    actionsElement.appendChild(secondary);
  }

  const primary = document.createElement('button');
  primary.type = 'button';
  primary.className = options.type === 'danger'
    ? 'dialog-btn dialog-btn--danger'
    : 'dialog-btn dialog-btn--primary';
  primary.textContent = options.primaryText ?? defaults.primaryText;
  primary.addEventListener('click', () => finish(true), { once: true });
  actionsElement.appendChild(primary);

  try {
    dialogElement.showModal();
    // Focus the safe action first, including on destructive confirmations.
    const initialFocus = isConfirmation(options.type)
      ? actionsElement.querySelector('.dialog-btn--secondary')
      : primary;
    (initialFocus || primary).focus();
  } catch (error) {
    activeRequest = null;
    request.reject(error);
    if (requests.length === 0) restoreFocus(request.opener);
    processQueue();
  }
}

dialogElement.addEventListener('cancel', event => {
  event.preventDefault();
  finish(false);
});

dialogElement.addEventListener('close', () => {
  if (!activeRequest) return;

  // Keep the request active until its close event arrives. The queue therefore
  // cannot advance while an untagged, delayed close event is still outstanding.
  const result = activeRequest.settling ? activeRequest.closeResult : false;
  completeActive(result);
});

/**
 * Opens a queued Turni dialog.
 * @param {{type?: string, title?: string, message?: string, primaryText?: string, secondaryText?: string}} options
 * @returns {Promise<boolean>} true for the primary action, false for cancel/close.
 */
export function showDialog(options = {}) {
  if (!options || typeof options !== 'object') {
    return Promise.reject(new TypeError('Le opzioni del dialogo devono essere un oggetto.'));
  }
  const type = options.type ?? 'info';
  if (!DIALOG_TYPES.has(type)) {
    return Promise.reject(new TypeError('Tipo di dialogo non supportato: ' + type));
  }

  return new Promise((resolve, reject) => {
    const opener = activeRequest?.opener
      ?? requests[0]?.opener
      ?? (document.activeElement === document.body ? null : document.activeElement);
    requests.push({ options: { ...options, type }, resolve, reject, opener });
    processQueue();
  });
}

export const dialog = Object.freeze({
  show: showDialog,
  info: options => showDialog({ ...options, type: 'info' }),
  success: options => showDialog({ ...options, type: 'success' }),
  warning: options => showDialog({ ...options, type: 'warning' }),
  error: options => showDialog({ ...options, type: 'error' }),
  confirm: options => showDialog({ ...options, type: 'confirm' }),
  danger: options => showDialog({ ...options, type: 'danger' })
});
