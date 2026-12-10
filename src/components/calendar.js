import { formatDate, getContrastColor, keyOf, months, escapeHtml } from '../services/date-utils.js';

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
  document.getElementById('monthTitle').textContent = `${months[state.shownMonth]} ${state.shownYear}`;

  const calendar = document.getElementById('calendar');
  calendar.innerHTML = `
    <div class="weekday">Lun</div>
    <div class="weekday">Mar</div>
    <div class="weekday">Mer</div>
    <div class="weekday">Gio</div>
    <div class="weekday">Ven</div>
    <div class="weekday">Sab</div>
    <div class="weekday">Dom</div>
  `;

  const firstDay = new Date(state.shownYear, state.shownMonth, 1);
  const daysInMonth = new Date(state.shownYear, state.shownMonth + 1, 0).getDate();

  let offset = firstDay.getDay() - 1;
  if (offset < 0) offset = 6;

  for (let index = 0; index < offset; index++) {
    const empty = document.createElement('div');
    empty.className = 'day empty';
    calendar.appendChild(empty);
  }

  const todayKey = keyOf(new Date());

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(state.shownYear, state.shownMonth, day);
    const key = keyOf(date);
    const entries = getShiftEntries(state, key);

    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'day';
    cell.setAttribute('role', 'gridcell');

    if (key === state.selectedKey) cell.classList.add('selected');
    if (key === todayKey) cell.classList.add('today');

    const number = document.createElement('span');
    number.className = 'day-number';
    number.textContent = String(day);
    cell.appendChild(number);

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
      cell.appendChild(label);
    });

    cell.addEventListener('click', () => {
      state.selectedKey = key;
      renderCalendar(state);
    });

    calendar.appendChild(cell);
  }

  updateDayDetail(state);
}

export function updateDayDetail(state) {
  const detail = document.getElementById('dayDetail');
  const entries = getShiftEntries(state, state.selectedKey);

  if (entries.length === 0) {
    detail.innerHTML = `
      <strong>${formatDate(state.selectedKey)}</strong>
      <span class="day-detail-description">Nessun turno inserito.</span>
    `;
    return;
  }

  const details = entries.map(entry => {
    if (entry.kind !== 'all-day' && entry.kind !== 'timed') return '';
    const type = getType(state, entry.typeId);
    if (!type) return '';

    const code = typeof type.code === 'string' && type.code.trim() ? type.code : entry.typeId;
    const description = typeof type.description === 'string' ? type.description : 'Descrizione non disponibile.';

    const time = entry.kind === 'timed'
      ? `<div class="day-detail-description">${escapeHtml(entry.startTime)} – ${escapeHtml(entry.endTime)}</div>`
      : '';

    return `
      <span class="shift-label"${validColor(type.color) ? ` style="background:${type.color};color:${getContrastColor(type.color)}"` : ''}>
        ${escapeHtml(code)}
      </span>
      <div class="day-detail-description">${escapeHtml(description)}</div>
      ${time}
    `;
  }).join('');

  detail.innerHTML = `
    <strong>${formatDate(state.selectedKey)}</strong>
    ${details}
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
