import { createMaterialDialogMotion } from '../services/surface-motion.js';

const DIALOG_TYPES = new Set(['info', 'success', 'warning', 'error', 'confirm', 'danger']);
const CONFIRM_TYPES = new Set(['confirm', 'danger']);
const DEFAULTS = {
  info: { title: 'Informazione', icon: 'i', primaryText: 'Chiudi' },
  success: { title: 'Operazione completata', icon: '✓', primaryText: 'Chiudi' },
  warning: { title: 'Attenzione', icon: '!', primaryText: 'Chiudi' },
  error: { title: 'Si è verificato un errore', icon: '×', primaryText: 'Chiudi' },
  confirm: { title: 'Conferma', icon: '?', primaryText: 'Conferma', secondaryText: 'Annulla' },
  danger: { title: 'Conferma eliminazione', icon: '!', primaryText: 'Elimina', secondaryText: 'Annulla' },
  prompt: { title: 'Nuovo calendario', icon: '', primaryText: 'Crea e apri', secondaryText: 'Annulla' }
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
const motion = createMaterialDialogMotion(dialogElement);
let activeRequest = null;
let pressedBackdropRequest = null;

function isConfirmation(type) {
  return CONFIRM_TYPES.has(type);
}

function restoreFocus(element) {
  if (element?.isConnected && typeof element.focus === 'function') element.focus();
}

function completeActive(value) {
  if (!activeRequest) return;

  const request = activeRequest;
  pressedBackdropRequest = null;
  activeRequest = null;
  request.resolve(value);

  if (requests.length === 0) restoreFocus(request.opener);
  processQueue();
}

function cancellationResult(request) {
  return request.options.type === 'prompt' ? null : false;
}

function finish(value, request = activeRequest) {
  if (!request || activeRequest !== request || request.settling) return;
  pressedBackdropRequest = null;
  const cancelled = cancellationResult(request);

  // If external code has already closed the dialog, its close event owns the
  // result and must resolve this request as a cancellation.
  if (!dialogElement.open) {
    request.settling = true;
    request.closeResult = cancelled;
    return;
  }

  request.settling = true;
  request.closeResult = value ?? cancelled;
  try {
    motion.close();
    dialogElement.close();
  } catch {
    // Never leave this request pending if the host environment rejects close().
    completeActive(cancelled);
  }
}

function preparePrompt(request, primary) {
  const form = document.createElement('form');
  form.className = 'dialog-prompt';
  form.noValidate = true;

  const label = document.createElement('label');
  label.htmlFor = 'appDialogPromptInput';
  label.textContent = 'Nome del calendario';

  const input = document.createElement('input');
  input.id = label.htmlFor;
  input.type = 'text';
  input.required = true;
  input.autofocus = true;
  input.value = request.options.initialValue ?? '';
  input.setAttribute('aria-describedby', 'appDialogPromptHelp appDialogPromptError');

  const help = document.createElement('p');
  help.id = 'appDialogPromptHelp';
  help.textContent = 'Massimo 60 caratteri';

  const error = document.createElement('p');
  error.id = 'appDialogPromptError';
  error.className = 'dialog-field-error';
  error.setAttribute('role', 'alert');
  if (request.options.errorMessage) {
    input.setAttribute('aria-invalid', 'true');
    error.textContent = request.options.errorMessage;
  }

  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  form.append(label, input, help, error, actions);
  actionsElement.appendChild(form);

  function showFieldError(message) {
    input.setAttribute('aria-invalid', 'true');
    error.textContent = message;
    input.focus();
  }

  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    error.textContent = '';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (activeRequest !== request || request.settling || !dialogElement.open || primary.disabled) return;

    const value = input.value.trim();
    if (!value) return showFieldError('Inserisci un nome');
    if ([...value].length > 60) return showFieldError('Usa al massimo 60 caratteri');

    if (request.options.validate) {
      primary.disabled = true;
      input.readOnly = true;
      let message;
      try {
        message = await request.options.validate(value);
      } catch {
        message = 'Impossibile verificare il nome. Riprova.';
      }
      if (activeRequest !== request || request.settling || !dialogElement.open) return;
      primary.disabled = false;
      input.readOnly = false;
      if (message) return showFieldError(message);
    }

    finish(value, request);
  });

  return { input, actions };
}

function processQueue() {
  if (activeRequest || requests.length === 0) return;

  const request = requests.shift();
  activeRequest = request;
  const { options } = request;
  const defaults = DEFAULTS[options.type];

  try {
    dialogElement.className = 'app-dialog app-dialog--' + options.type;
    titleElement.textContent = options.title ?? defaults.title;
    messageElement.textContent = options.message ?? '';
    iconElement.textContent = defaults.icon;
    actionsElement.replaceChildren();

    const primary = document.createElement('button');
    primary.type = options.type === 'prompt' ? 'submit' : 'button';
    primary.className = options.type === 'danger'
      ? 'dialog-btn dialog-btn--danger'
      : 'dialog-btn dialog-btn--primary';
    primary.textContent = options.primaryText ?? defaults.primaryText;
    const prompt = options.type === 'prompt' ? preparePrompt(request, primary) : null;
    const actions = prompt?.actions ?? actionsElement;

    if (prompt || isConfirmation(options.type) || options.secondaryText !== undefined) {
      const secondary = document.createElement('button');
      secondary.type = 'button';
      secondary.className = 'dialog-btn dialog-btn--secondary';
      secondary.textContent = options.secondaryText ?? defaults.secondaryText ?? 'Annulla';
      secondary.addEventListener('click', () => finish(undefined, request), { once: true });
      actions.appendChild(secondary);
    }

    if (!prompt) primary.addEventListener('click', () => finish(true, request), { once: true });
    actions.appendChild(primary);

    dialogElement.showModal();
    // Focus the safe action first, including on destructive confirmations.
    const initialFocus = prompt?.input ?? (isConfirmation(options.type)
      ? actionsElement.querySelector('.dialog-btn--secondary')
      : primary);
    (initialFocus || primary).focus();
    motion.open();
  } catch (error) {
    activeRequest = null;
    request.reject(error);
    if (requests.length === 0) restoreFocus(request.opener);
    processQueue();
  }
}

function isRequestedBackdrop(event, request = activeRequest) {
  if (!request || request.options.dismissOnBackdrop !== true || !dialogElement.open || event.target !== dialogElement
    || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return false;
  const rect = dialogElement.getBoundingClientRect?.();
  return !!rect && (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom);
}
dialogElement.addEventListener('pointerdown', event => {
  pressedBackdropRequest = isRequestedBackdrop(event) ? activeRequest : null;
});
dialogElement.addEventListener('pointercancel', () => { pressedBackdropRequest = null; });
dialogElement.addEventListener('click', event => {
  const request = pressedBackdropRequest; pressedBackdropRequest = null;
  if (request && request === activeRequest && isRequestedBackdrop(event, request)) finish(undefined, request);
});

dialogElement.addEventListener('cancel', event => {
  event.preventDefault();
  finish();
});

dialogElement.addEventListener('close', () => {
  if (!activeRequest) return;

  // Keep the request active until its close event arrives. The queue therefore
  // cannot advance while an untagged, delayed close event is still outstanding.
  const result = activeRequest.settling ? activeRequest.closeResult : cancellationResult(activeRequest);
  completeActive(result);
});

/**
 * Opens a queued Turni dialog.
 * @param {{type?: string, title?: string, message?: string, primaryText?: string, secondaryText?: string, dismissOnBackdrop?: boolean}} options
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

  return enqueueDialog({ ...options, type });
}

function enqueueDialog(options) {
  return new Promise((resolve, reject) => {
    const opener = activeRequest?.opener
      ?? requests[0]?.opener
      ?? (document.activeElement === document.body ? null : document.activeElement);
    requests.push({ options, resolve, reject, opener });
    processQueue();
  });
}

/** Returns the trimmed name or null on cancel. An optional validator returns a field error message. */
function promptDialog({ validate, title, primaryText, initialValue, errorMessage } = {}) {
  return enqueueDialog({ type: 'prompt', validate, title, primaryText, initialValue, errorMessage });
}

export const dialog = Object.freeze({
  cancelContext() {
    // Security boundary: no outgoing copy or queued dialog from the old account.
    for (const request of requests.splice(0)) request.resolve(cancellationResult(request));
    titleElement.textContent = 'Accesso terminato';
    messageElement.textContent = '';
    actionsElement.replaceChildren();
    if (activeRequest) {
      activeRequest.opener = null;
      activeRequest.closeResult = cancellationResult(activeRequest);
      finish(cancellationResult(activeRequest));
    }
    motion.cancel();
  },
  show: showDialog,
  info: options => showDialog({ ...options, type: 'info' }),
  success: options => showDialog({ ...options, type: 'success' }),
  warning: options => showDialog({ ...options, type: 'warning' }),
  error: options => showDialog({ ...options, type: 'error' }),
  confirm: options => showDialog({ ...options, type: 'confirm' }),
  danger: options => showDialog({ ...options, type: 'danger' }),
  prompt: promptDialog
});
