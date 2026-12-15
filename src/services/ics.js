import { getShiftInterval } from './shift-utils.js';

const ORIGIN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();

function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && !date.startsWith('0000-') && getShiftInterval(date, { kind: 'all-day' }).valid;
}

function escapeText(value) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function foldLine(line) {
  const lines = [];
  let part = '';
  let length = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (length + bytes > 75) {
      lines.push(part);
      part = ' ';
      length = 1;
    }
    part += character;
    length += bytes;
  }
  lines.push(part);
  return lines.join('\r\n');
}

async function eventUid(originId, shiftId) {
  // SHA-256 of UTF-8 JSON.stringify([originId, shiftId]), rendered in lowercase hex.
  const data = encoder.encode(JSON.stringify([originId, shiftId]));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') + '@turni.invalid';
}

/**
 * Returns { content, warnings }. Dates are inclusive; generatedAt fixes DTSTAMP.
 * The snapshot is read only and warnings identify turns with missing types.
 */
export async function generateIcs(snapshot, startDate, endDate, { generatedAt = new Date() } = {}) {
  if (!snapshot || typeof snapshot !== 'object' || !ORIGIN_ID.test(snapshot.calendar?.originId || '')) {
    throw new Error('Identificativo di origine del calendario non valido.');
  }
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    throw new Error('Intervallo di esportazione non valido.');
  }
  if (!snapshot.shifts || typeof snapshot.shifts !== 'object' || Array.isArray(snapshot.shifts)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(snapshot.shifts))
    || !Array.isArray(snapshot.shiftTypes)) {
    throw new Error('Snapshot del calendario non valido.');
  }
  if (!(generatedAt instanceof Date) || !Number.isFinite(generatedAt.getTime())
    || generatedAt.getUTCFullYear() < 1 || generatedAt.getUTCFullYear() > 9999) {
    throw new Error('Istante di generazione non valido.');
  }
  if (!globalThis.crypto?.subtle?.digest) throw new Error('SHA-256 non disponibile.');

  const entries = [];
  const ids = new Set();
  for (const [date, shifts] of Object.entries(snapshot.shifts)) {
    if (!validDate(date) || !Array.isArray(shifts)) throw new Error('Giornata del calendario non valida.');
    if (date < startDate || date > endDate) continue;
    for (const shift of shifts) {
      if (!shift || typeof shift !== 'object' || Array.isArray(shift)
        || typeof shift.id !== 'string' || !shift.id.trim() || ids.has(shift.id)
        || typeof shift.typeId !== 'string' || !shift.typeId.trim()) {
        throw new Error(`Turno non valido o identificativo duplicato nella giornata ${date}.`);
      }
      if (shift.kind === 'all-day'
        && (shift.startTime !== undefined || shift.endTime !== undefined || shift.endDate !== undefined)) {
        throw new Error(`Turno giornaliero non valido nella giornata ${date}.`);
      }
      const interval = getShiftInterval(date, shift);
      if (!interval.valid || !validDate(interval.endDate)) {
        throw new Error(`Turno non valido nella giornata ${date}: ${interval.error || 'data finale non valida'}`);
      }
      ids.add(shift.id);
      entries.push({ date, shift, interval });
    }
  }
  entries.sort((a, b) => {
    const compare = (left, right) => left < right ? -1 : left > right ? 1 : 0;
    return compare(a.date, b.date) || compare(a.shift.kind === 'all-day' ? 0 : 1, b.shift.kind === 'all-day' ? 0 : 1)
      || compare(a.shift.startTime || '', b.shift.startTime || '') || compare(a.shift.id, b.shift.id);
  });

  const timestamp = generatedAt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Turni//Turni ICS//IT', 'CALSCALE:GREGORIAN'];
  const warnings = [];
  for (const { date, shift, interval } of entries) {
    const matchingTypes = snapshot.shiftTypes.filter(type => type && typeof type === 'object'
      && !Array.isArray(type) && type.id === shift.typeId);
    if (matchingTypes.length > 1) throw new Error(`Tipologia ambigua per il turno della giornata ${date}.`);
    const type = matchingTypes[0];
    const code = typeof type?.code === 'string' ? type.code.trim() : '';
    const description = typeof type?.description === 'string' ? type.description.trim() : '';
    if (!type || (!code && !description)) warnings.push({ code: 'missing-shift-type', date, shiftId: shift.id, typeId: shift.typeId });
    const summary = [code, description].filter(Boolean).join(' — ') || 'Tipologia non disponibile';
    const start = date.replaceAll('-', '');
    const end = interval.endDate.replaceAll('-', '');
    const day = shift.kind === 'all-day';
    lines.push('BEGIN:VEVENT', 'UID:' + await eventUid(snapshot.calendar.originId, shift.id), 'DTSTAMP:' + timestamp);
    if (day) lines.push('DTSTART;VALUE=DATE:' + start, 'DTEND;VALUE=DATE:' + end);
    else lines.push('DTSTART:' + start + 'T' + shift.startTime.replace(':', '') + '00',
      'DTEND:' + end + 'T' + shift.endTime.replace(':', '') + '00');
    lines.push('SUMMARY:' + escapeText(summary), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return { content: lines.map(foldLine).join('\r\n') + '\r\n', warnings };
}
