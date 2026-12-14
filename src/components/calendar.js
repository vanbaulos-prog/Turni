import { formatDate, getContrastColor, keyOf, months, escapeHtml } from '../services/date-utils.js';
import { getShiftInterval } from '../services/shift-utils.js';
import { isUsableTypeRecord } from '../services/type-utils.js';

const daySheets = new WeakMap();

export function initializeDayDetail() {
  const detail = document.getElementById('dayDetail');
  const sheet = document.getElementById('dayDetailSheet');
  const slot = document.getElementById('dayDetailSlot');
  const calendar = document.getElementById('calendar');
  const panel = document.getElementById('calendarPanel');
  const app = document.querySelector('.app');
  const appDialog = document.getElementById('appDialog');
  const mobile = window.matchMedia('(width < 600px)');
  let opener;
  let pressedBackdrop = false;

  function focusDay() {
    if (appDialog.open || app.inert || !panel.classList.contains('active')) return;
    const target = opener && calendar.contains(opener) ? opener : calendar.querySelector('[tabindex="0"]');
    target?.focus();
  }

  function close(restoreFocus = false) {
    if (!sheet.open) return;
    sheet.close();
    if (restoreFocus) focusDay();
    opener = undefined;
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
    close(true);
  });
  function isBackdrop(event) {
    if (event.target !== sheet) return false;
    const { left, right, top, bottom } = sheet.getBoundingClientRect();
    return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom;
  }

  sheet.addEventListener('pointerdown', event => { pressedBackdrop = isBackdrop(event); });
  sheet.addEventListener('click', event => {
    const dismiss = event.target.dataset?.closeDayDetail !== undefined || (pressedBackdrop && isBackdrop(event));
    pressedBackdrop = false;
    if (dismiss) close(true);
  });
  mobile.addEventListener('change', arrangeDetail);
  arrangeDetail();

  daySheets.set(detail, {
    open(button) {
      if (!mobile.matches || sheet.open || appDialog.open || app.inert || app.getAttribute('aria-busy') === 'true'
        || !panel.classList.contains('active')) return;
      opener = button;
      pressedBackdrop = false;
      sheet.showModal();
      detail.querySelector('[data-close-day-detail]').focus();
    },
    close
  });
}

export function closeDayDetail() {
  daySheets.get(document.getElementById('dayDetail'))?.close();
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
  closeDayDetail();
  document.getElementById('monthTitle').textContent = `${months[state.shownMonth]} ${state.shownYear}`;

  const calendar = document.getElementById('calendar');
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

    entries.forEach(entry => {
      if (entry.kind !== 'all-day' && entry.kind !== 'timed') return;
      const type = getType(state, entry.typeId);
      if (!type) return;

      const code = typeof type.code === 'string' && type.code.trim() ? type.code : entry.typeId;
      const shortCode = code.slice(0, 3);
      const label = document.createElement('span');
      label.className = 'shift-label';
      label.textContent = shortCode;
      label.title = entry.kind === 'timed'
        ? `${code} ${entry.startTime}-${entry.endTime}`
        : code;
      if (validColor(type.color)) {
        label.style.background = type.color;
        label.style.color = getContrastColor(type.color);
      }
      button.appendChild(label);
    });

    button.addEventListener('click', () => {
      if (selectedCell) setSelected(selectedCell, false);
      state.selectedKey = key;
      selectedCell = cell;
      setSelected(cell, true);
      setTabStop(button);
      updateDayDetail(state);
      button.focus();
      daySheets.get(document.getElementById('dayDetail'))?.open(button);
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
  const add = `<button type="button" class="primary-btn day-detail-add" data-day-action="add" data-date="${escapeHtml(date)}">Aggiungi turno</button>`;

  if (entries.length === 0) {
    detail.innerHTML = `
      ${title}
      <div class="day-detail-content">
        <p class="day-detail-description">Nessun turno inserito per questa giornata.</p>
        ${add}
      </div>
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
    const edit = id && interval.valid && isUsableTypeRecord(type)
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
      ${add}
    </div>
  `;
}

export function changeMonth(state, amount) {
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
  renderCalendar(state);
}
