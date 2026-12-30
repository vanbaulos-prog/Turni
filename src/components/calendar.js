import { formatDate, getContrastColor, keyOf, months, escapeHtml, parseKey } from '../services/date-utils.js';
import { getShiftInterval } from '../services/shift-utils.js';
import { isUsableTypeRecord } from '../services/type-utils.js';
import { createFadeThroughTransition, createSharedAxisTransition } from '../services/motion.js';
import { createDaySheetMotion, observeModalBackdrops } from '../services/sheet-motion.js';
import { createCalendarSwipe } from '../services/calendar-swipe.js';

const daySheets = new WeakMap();
let calendarViewMotion;
let modalBackdrops;

export function initializeCalendarViewMotion({ canSwipe, navigate } = {}) {
  calendarViewMotion?.destroy();
  const viewport = document.getElementById('calendarViewViewport');
  const content = document.getElementById('calendar');
  const views = createFadeThroughTransition(viewport, { content: true });
  // Independent instance of the approved F-SA implementation. The editor's
  // instance, service code and parameters are not changed by calendar motion.
  const periods = createSharedAxisTransition(content, viewport);
  const swipe = typeof canSwipe === 'function' && typeof navigate === 'function'
    ? createCalendarSwipe(content, { canNavigate: canSwipe, navigate }) : null;
  const cancel = () => { views.cancel(); periods.cancel(); swipe?.cancel(); };
  const cancelPeriod = () => periods.cancel();
  const scrollTarget = globalThis.window;
  const scrollOptions = { capture: true, passive: true };
  // Scroll does not bubble from the card. Capture also covers scrolling from
  // controls outside the animated content and programmatic nested scrolling.
  scrollTarget?.addEventListener?.('scroll', cancelPeriod, scrollOptions);

  function layout() {
    try {
      if (typeof content?.animate !== 'function' || !viewport.getClientRects().length) return null;
      const rect = viewport.getBoundingClientRect();
      const ancestors = [];
      for (let node = viewport.parentElement; node; node = node.parentElement) {
        ancestors.push({ node, top: node.scrollTop, left: node.scrollLeft });
      }
      return { rect, ancestors };
    } catch { return null; }
  }

  calendarViewMotion = {
    cancel,
    prepare(outgoing) { periods.cancel(); return views.prepare(outgoing); },
    play: views.play,
    discard: views.discard,
    runPeriod(update, direction) {
      views.cancel();
      const before = layout();
      // run() samples the currently visible period before its own cancellation.
      // Rendering cancels old effects, but the detached prepared copy survives.
      const result = periods.run(update, { direction });
      const after = layout();
      if (!before || !after
        || ['top', 'left', 'width'].some(key => Math.abs(before.rect[key] - after.rect[key]) > 1)
        || before.ancestors.some(({ node, top, left }) => node.scrollTop !== top || node.scrollLeft !== left)) {
        periods.cancel();
      }
      return result;
    },
    destroy() {
      cancel();
      swipe?.destroy();
      scrollTarget?.removeEventListener?.('scroll', cancelPeriod, scrollOptions);
    }
  };
  return calendarViewMotion;
}

export function initializeDayDetail() {
  const detail = document.getElementById('dayDetail');
  const sheet = document.getElementById('dayDetailSheet');
  const slot = document.getElementById('dayDetailSlot');
  const calendar = document.getElementById('calendar');
  const panel = document.getElementById('calendarPanel');
  const app = document.querySelector('.app');
  const appDialog = document.getElementById('appDialog');
  const mobile = window.matchMedia('(width < 600px)');
  const motion = createDaySheetMotion(sheet);
  modalBackdrops?.disconnect();
  modalBackdrops = observeModalBackdrops();
  let opener;
  let pressedBackdrop = false;

  function focusDay() {
    if (appDialog.open || app.inert || !panel.classList.contains('active')) return;
    if ([...document.querySelectorAll('dialog[open]')].some(dialog => dialog !== sheet)) return;
    const target = opener && calendar.contains(opener) ? opener : calendar.querySelector('[tabindex="0"]');
    target?.focus();
  }

  function close(restoreFocus = false) {
    motion.cancel();
    if (!sheet.open) return;
    sheet.close();
    if (restoreFocus) focusDay();
    opener = undefined;
  }

  function dismiss() {
    motion.dismiss(() => close(true));
  }

  function arrangeDetail() {
    const focused = document.activeElement;
    const focusInside = detail.contains(focused);
    close();
    (mobile.matches ? sheet : slot).appendChild(detail);
    if (!focusInside || appDialog.open) return;
    if (mobile.matches || focused.dataset?.closeDayDetail !== undefined) focusDay();
    else focused.focus();
  }

  sheet.addEventListener('cancel', event => {
    event.preventDefault();
    dismiss();
  });
  function isBackdrop(event) {
    if (event.target !== sheet) return false;
    const { left, right, top, bottom } = sheet.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  }

  sheet.addEventListener('pointerdown', event => { pressedBackdrop = isBackdrop(event); });
  sheet.addEventListener('click', event => {
    const requestedDismissal = event.target.dataset?.closeDayDetail !== undefined || (pressedBackdrop && isBackdrop(event));
    pressedBackdrop = false;
    if (requestedDismissal) dismiss();
  });
  mobile.addEventListener('change', arrangeDetail);
  arrangeDetail();

  daySheets.set(detail, {
    open(button) {
      if (!mobile.matches || (sheet.open && !motion.closing) || appDialog.open || app.inert || app.getAttribute('aria-busy') === 'true'
        || !panel.classList.contains('active')) return;
      opener = button;
      pressedBackdrop = false;
      if (!sheet.open) sheet.showModal();
      detail.querySelector('[data-close-day-detail]').focus();
      motion.open();
    },
    close
  });
}

export function closeDayDetail() {
  daySheets.get(document.getElementById('dayDetail'))?.close();
}

export function renderCalendarView(state) {
  calendarViewMotion?.cancel();
  if (state.calendarView !== 'week' && state.calendarView !== 'list') {
    document.getElementById('prev').setAttribute('aria-label', 'Mese precedente');
    document.getElementById('next').setAttribute('aria-label', 'Mese successivo');
    return renderCalendar(state);
  }
  closeDayDetail();
  const calendar = document.getElementById('calendar');
  const focusedKey = document.activeElement?.dataset?.calendarDate;
  const list = state.calendarView === 'list';
  const select = (key, button) => selectDay(state, key, button);
  const title = list ? renderList(state, calendar, select) : renderWeek(state, calendar, select);
  document.getElementById('monthTitle').textContent = title;
  document.getElementById('prev').setAttribute('aria-label', list ? 'Mese precedente' : 'Settimana precedente');
  document.getElementById('next').setAttribute('aria-label', list ? 'Mese successivo' : 'Settimana successiva');
  updateDayDetail(state);
  if (focusedKey) {
    const target = [...calendar.querySelectorAll('[data-calendar-date]')].find(button => button.dataset.calendarDate === focusedKey);
    target?.focus();
  }
}

function selectDay(state, key, button) {
  state.selectedKey = key;
  const date = parseKey(key);
  state.shownYear = date.getFullYear();
  state.shownMonth = date.getMonth();
  updateDayDetail(state);
  button.focus();
  daySheets.get(document.getElementById('dayDetail'))?.open(button);
}

function getType(state, id) {
  return state.shiftTypes.find(type => type && typeof type === 'object' && !Array.isArray(type) && type.id === id);
}

function validColor(value) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}

function getShiftEntries(state, key) {
  const entries = state.shifts[key];
  return Array.isArray(entries) ? entries : [];
}

export function renderCalendar(state) {
  calendarViewMotion?.cancel();
  closeDayDetail();
  document.getElementById('monthTitle').textContent = `${months[state.shownMonth]} ${state.shownYear}`;

  const calendar = document.getElementById('calendar');
  calendar.setAttribute('role', 'grid');
  calendar.setAttribute('aria-label', 'Calendario mensile');
  const focusedKey = document.activeElement?.dataset?.calendarDate;
  calendar.replaceChildren();

  function appendRow() {
    const row = document.createElement('div');
    row.className = 'calendar-row';
    row.setAttribute('role', 'row');
    calendar.appendChild(row);
    return row;
  }

  const heading = appendRow();
  for (const weekday of ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica']) {
    const label = document.createElement('div');
    label.className = 'weekday';
    label.setAttribute('role', 'columnheader');
    label.setAttribute('aria-label', weekday);
    label.textContent = weekday.slice(0, 3);
    heading.appendChild(label);
  }

  const firstDay = new Date(state.shownYear, state.shownMonth, 1);
  const daysInMonth = new Date(state.shownYear, state.shownMonth + 1, 0).getDate();

  const offset = (firstDay.getDay() + 6) % 7;
  let week = appendRow();

  for (let index = 0; index < offset; index++) {
    const empty = document.createElement('div');
    empty.className = 'day empty';
    empty.setAttribute('aria-hidden', 'true');
    week.appendChild(empty);
  }

  const todayKey = keyOf(new Date());
  const days = [];
  let selectedCell;
  let tabStop;

  function setTabStop(button) {
    if (tabStop === button) return;
    if (tabStop) tabStop.setAttribute('tabindex', '-1');
    button.setAttribute('tabindex', '0');
    tabStop = button;
  }

  function setSelected(cell, selected) {
    cell.setAttribute('aria-selected', String(selected));
    const button = cell.children[0];
    if (selected) button.classList.add('selected');
    else button.classList.remove('selected');
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(state.shownYear, state.shownMonth, day);
    const key = keyOf(date);
    const entries = getShiftEntries(state, key);

    if (day > 1 && (offset + day - 1) % 7 === 0) week = appendRow();
    const cell = document.createElement('div');
    cell.className = 'calendar-cell';
    cell.setAttribute('role', 'gridcell');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'day';
    button.dataset.calendarDate = key;
    button.setAttribute('tabindex', '-1');
    const count = entries.length === 1 ? '1 turno' : `${entries.length} turni`;
    button.setAttribute('aria-label', `${formatDate(key)}, ${count}`);
    cell.appendChild(button);
    setSelected(cell, key === state.selectedKey);
    if (key === state.selectedKey) selectedCell = cell;
    if (key === todayKey) {
      button.classList.add('today');
      button.setAttribute('aria-current', 'date');
    }


    const number = document.createElement('span');
    number.className = 'day-number';
    number.textContent = String(day);
    button.appendChild(number);

    entries.slice(0, 2).forEach(entry => {
      if (entry.kind !== 'all-day' && entry.kind !== 'timed') return;
      const type = getType(state, entry.typeId);
      const code = typeof type?.code === 'string' && type.code.trim() ? type.code : entry.typeId || 'Tipologia non disponibile';
      const shortCode = code.slice(0, 3);
      const label = document.createElement('span');
      label.className = 'shift-label';
      label.textContent = shortCode;
      label.title = entry.kind === 'timed'
        ? `${code}${!type ? ' · Tipologia non disponibile' : ''} ${entry.startTime}-${entry.endTime}`
        : `${code}${!type ? ' · Tipologia non disponibile' : ''}`;
      if (validColor(type?.color)) {
        label.style.background = type.color;
        label.style.color = getContrastColor(type.color);
      }
      button.appendChild(label);
    });

    if (entries.length > 2) {
      const more = document.createElement('span');
      more.className = 'day-more';
      more.textContent = `+${entries.length - 2}`;
      more.setAttribute('aria-hidden', 'true');
      button.appendChild(more);
    }

    button.addEventListener('click', () => {
      if (selectedCell) setSelected(selectedCell, false);
      selectedCell = cell;
      setSelected(cell, true);
      setTabStop(button);
      selectDay(state, key, button);
    });

    button.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const weekday = (offset + day - 1) % 7;
      const targets = {
        ArrowLeft: day - 1, ArrowRight: day + 1,
        ArrowUp: day - 7, ArrowDown: day + 7,
        Home: Math.max(1, day - weekday), End: Math.min(daysInMonth, day + 6 - weekday)
      };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      const target = days[targets[event.key] - 1];
      if (!target) return;
      setTabStop(target);
      target.focus();
    });
    button.addEventListener('focus', () => setTabStop(button));

    days.push(button);
    week.appendChild(cell);
  }

  const entry = days.find(button => button.dataset.calendarDate === focusedKey)
    ?? selectedCell?.children[0] ?? days[0];
  setTabStop(entry);
  updateDayDetail(state);
  if (focusedKey) entry.focus();
}

export function updateDayDetail(state) {
  const detail = document.getElementById('dayDetail');
  const date = state.selectedKey;
  const entries = getShiftEntries(state, date);
  const title = `<div class="day-detail-heading">
      <h2 id="dayDetailTitle"><time datetime="${escapeHtml(date)}">${formatDate(date)}</time></h2>
      <button type="button" class="outline-btn day-detail-close" data-close-day-detail aria-label="Chiudi dettaglio">×</button>
    </div>`;
  const add = state.canWrite === false && state.canInsertShifts !== true ? '' : `<button type="button" class="primary-btn day-detail-add" data-day-action="add" data-date="${escapeHtml(date)}">Aggiungi turno</button>`;

  if (entries.length === 0) {
    detail.innerHTML = `
      ${title}
      <div class="day-detail-content">
        <p class="day-detail-description">Nessun turno inserito per questa giornata.</p>
      </div>
      ${add ? `<div class="day-detail-actions">${add}</div>` : ''}
    `;
    return;
  }

  const details = entries.map(entry => {
    const type = typeof entry?.typeId === 'string' && entry.typeId.trim() ? getType(state, entry.typeId) : null;
    const code = typeof type?.code === 'string' ? type.code.trim() : '';
    const description = typeof type?.description === 'string' ? type.description.trim() : '';
    const color = validColor(type?.color) ? ` style="background:${type.color};color:${getContrastColor(type.color)}"` : '';
    const id = typeof entry?.id === 'string' && entry.id.trim() ? ` data-shift-id="${escapeHtml(entry.id)}"` : '';
    const interval = getShiftInterval(date, entry);
    let time = 'Orario non disponibile';
    let timeLabel = time;
    if (interval.kind === 'all-day') {
      time = 'Intera giornata';
      timeLabel = time;
    } else if (interval.kind === 'timed') {
      time = `${escapeHtml(entry.startTime)}–${escapeHtml(entry.endTime)}`;
      timeLabel = `${entry.startTime}–${entry.endTime}`;
      if (interval.endDate !== date) {
        time += ` · Termina il <time datetime="${interval.endDate}">${formatDate(interval.endDate)}</time>`;
        timeLabel += `, termina il ${formatDate(interval.endDate)}`;
      }
    }
    const edit = state.canWrite === false && state.canEditExistingShifts !== true ? '' : id && interval.valid && isUsableTypeRecord(type)
      ? `<button type="button" class="outline-btn" data-day-action="edit" data-date="${escapeHtml(date)}"${id} aria-label="${escapeHtml(`Modifica ${code}, ${timeLabel}`)}">Modifica</button>`
      : '<span class="day-detail-description">Modifica non disponibile</span>';

    return `
      <li class="day-detail-shift"${id}>
        <div class="day-detail-type">
          ${code ? `<span class="shift-label"${color}>${escapeHtml(code)}</span>` : ''}
          ${description ? `<span class="day-detail-description">${escapeHtml(description)}</span>` : ''}
          ${!type || (!code && !description) ? '<span class="day-detail-description">Tipologia non disponibile</span>' : ''}
        </div>
        <p class="day-detail-time">${time}</p>
        ${edit}
      </li>
    `;
  }).join('');

  detail.innerHTML = `
    ${title}
    <div class="day-detail-content">
      <p class="day-detail-description">${entries.length === 1 ? '1 turno' : `${entries.length} turni`}</p>
      <ul class="day-detail-list" role="list">${details}</ul>
    </div>
    ${add ? `<div class="day-detail-actions">${add}</div>` : ''}
  `;
}

export function changeMonth(state, amount) {
  const update = () => updatePeriod(state, amount);
  return calendarViewMotion ? calendarViewMotion.runPeriod(update, amount) : update();
}

// Existing date rules and rendering remain synchronous and independent of WAAPI.
function updatePeriod(state, amount) {
  if (state.calendarView === 'week') {
    const date = parseKey(state.selectedKey);
    date.setDate(date.getDate() + amount * 7);
    state.selectedKey = keyOf(date);
    state.shownYear = date.getFullYear();
    state.shownMonth = date.getMonth();
    renderCalendarView(state);
    return;
  }
  state.shownMonth += amount;

  if (state.shownMonth < 0) {
    state.shownMonth = 11;
    state.shownYear--;
  } else if (state.shownMonth > 11) {
    state.shownMonth = 0;
    state.shownYear++;
  }

  const today = new Date();
  const targetIsTodayMonth = state.shownYear === today.getFullYear()
    && state.shownMonth === today.getMonth();
  const selectedDay = targetIsTodayMonth ? today.getDate() : 1;
  state.selectedKey = keyOf(new Date(state.shownYear, state.shownMonth, selectedDay));
  renderCalendarView(state);
}

export function weekDates(key) {
  const monday = parseKey(key);
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index);
    return keyOf(date);
  });
}

export function renderWeek(state, container, selectDay, dates = weekDates(state.selectedKey), listMode = false) {
  if (listMode && !dates.length) {
    container.replaceChildren();
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', 'Turni del mese');
    const message = document.createElement('p');
    message.textContent = 'Nessun turno in questo mese. Non hai ancora inserito turni per il periodo selezionato.';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'primary-btn';
    add.dataset.emptyAdd = '';
    add.dataset.calendarDate = state.selectedKey;
    add.textContent = 'Aggiungi turno';
    if (state.canWrite === false && state.canInsertShifts !== true) {
      message.textContent = 'Nessun turno nel periodo selezionato.';
      container.append(message);
    } else container.append(message, add);
    return '';
  }
  const first = parseKey(dates[0]);
  const last = parseKey(dates[dates.length - 1]);
  const month = date => months[date.getMonth()].toLocaleLowerCase('it-IT');
  const title = first.getFullYear() === last.getFullYear() && first.getMonth() === last.getMonth()
    ? `${first.getDate()}–${last.getDate()} ${month(last)} ${last.getFullYear()}`
    : `${first.getDate()} ${month(first)} ${first.getFullYear()} – ${last.getDate()} ${month(last)} ${last.getFullYear()}`;
  container.replaceChildren();
  container.setAttribute('role', 'list');
  container.setAttribute('aria-label', listMode ? 'Turni del mese' : 'Calendario settimanale');
  const buttons = [];
  for (const date of dates) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'week-day';
    button.dataset.calendarDate = date;
    button.setAttribute('aria-pressed', String(date === state.selectedKey));
    if (date === state.selectedKey) button.classList.add('selected');
    if (date === keyOf(new Date())) button.setAttribute('aria-current', 'date');
    const heading = document.createElement('strong');
    heading.textContent = formatDate(date) + (date === keyOf(new Date()) ? ' · Oggi' : '');
    button.appendChild(heading);
    const entries = Array.isArray(state.shifts[date]) ? [...state.shifts[date]] : [];
    if (listMode) {
      entries.sort((a, b) => {
        const dayOrder = Number(a?.kind !== 'all-day') - Number(b?.kind !== 'all-day');
        if (dayOrder) return dayOrder;
        if (a?.kind !== 'timed' || b?.kind !== 'timed') return 0;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });
    }
    if (!entries.length) {
      const empty = document.createElement('span');
      empty.className = 'week-empty';
      empty.textContent = 'Nessun turno';
      button.appendChild(empty);
    }
    for (const entry of entries) {
      const row = document.createElement('span');
      row.className = 'week-shift';
      const type = state.shiftTypes.find(item => item && typeof item === 'object' && item.id === entry?.typeId);
      const code = document.createElement('span');
      code.className = 'shift-label';
      code.textContent = type?.code || entry?.typeId || 'Tipologia non disponibile';
      if (typeof type?.color === 'string' && /^#[0-9a-f]{6}$/i.test(type.color)) {
        code.style.background = type.color;
        code.style.color = getContrastColor(type.color);
      }
      const description = document.createElement('span');
      description.textContent = type?.description || 'Tipologia non disponibile';
      if (type?.archived === true) description.textContent += ' · Tipologia archiviata';
      const time = document.createElement('span');
      const interval = getShiftInterval(date, entry);
      time.textContent = interval.kind === 'all-day' ? 'Intera giornata'
        : interval.kind === 'timed' ? `${entry.startTime}–${entry.endTime}` : 'Orario non disponibile';
      if (interval.kind === 'timed' && interval.endDate !== date) {
        time.textContent += ` · Termina il ${formatDate(interval.endDate)}`;
      }
      row.append(code, description, time);
      button.appendChild(row);
    }
    button.addEventListener('click', () => {
      for (const other of buttons) {
        const selected = other === button;
        other.classList[selected ? 'add' : 'remove']('selected');
        other.setAttribute('aria-pressed', String(selected));
      }
      selectDay(date, button);
    });
    const item = document.createElement('div');
    item.setAttribute('role', 'listitem');
    item.appendChild(button);
    container.appendChild(item);
    buttons.push(button);
  }
  return title;
}

export function renderList(state, container, selectDay) {
  const month = state.selectedKey.slice(0, 7);
  const dates = Object.keys(state.shifts)
    .filter(date => date.startsWith(month + '-') && Array.isArray(state.shifts[date]) && state.shifts[date].length)
    .sort();
  renderWeek(state, container, selectDay, dates, true);
  const date = parseKey(state.selectedKey);
  return `${months[date.getMonth()]} ${date.getFullYear()}`;
}
