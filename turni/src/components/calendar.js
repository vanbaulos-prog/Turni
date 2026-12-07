import { formatDate, getContrastColor, keyOf, months, escapeHtml } from '../services/date-utils.js';

function getType(state, id) {
  return state.shiftTypes.find(type => type.id === id);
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
    const type = getType(state, state.shifts[key]);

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

    if (type) {
      const label = document.createElement('span');
      label.className = 'shift-label';
      label.textContent = type.code;
      label.style.background = type.color;
      label.style.color = getContrastColor(type.color);
      cell.appendChild(label);
    }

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
  const type = getType(state, state.shifts[state.selectedKey]);

  if (!type) {
    detail.innerHTML = `
      <strong>${formatDate(state.selectedKey)}</strong>
      <span class="day-detail-description">Nessun turno inserito.</span>
    `;
    return;
  }

  detail.innerHTML = `
    <strong>${formatDate(state.selectedKey)}</strong>
    <span class="shift-label" style="background:${type.color};color:${getContrastColor(type.color)}">
      ${escapeHtml(type.code)}
    </span>
    <div class="day-detail-description">${escapeHtml(type.description)}</div>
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

  state.selectedKey = keyOf(new Date(state.shownYear, state.shownMonth, 1));
  renderCalendar(state);
}
