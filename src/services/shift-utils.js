const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function utcDate(year, monthIndex, day) {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, monthIndex, day);
  return date;
}

function validDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = utcDate(year, month - 1, day);
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function nextDate(value) {
  if (!validDate(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = utcDate(year, month - 1, day + 1);
  return [
    String(date.getUTCFullYear()).padStart(4, '0'),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0')
  ].join('-');
}

function dateStart(value) {
  if (!validDate(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return utcDate(year, month - 1, day).getTime();
}

function timeInMinutes(value) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

/**
 * Returns a validated half-open UTC interval for a canonical shift entry.
 * A timed entry without endDate rolls into the next day only when endTime is
 * earlier than startTime. The input entry is never changed.
 */
export function getShiftInterval(date, entry) {
  const startOfDate = dateStart(date);
  if (startOfDate === null) return { valid: false, error: 'Data iniziale non valida.' };
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return { valid: false, error: 'Turno non valido.' };
  }

  if (entry.kind === 'all-day') {
    return {
      valid: true,
      kind: 'all-day',
      start: startOfDate,
      end: startOfDate + 86400000,
      endDate: nextDate(date)
    };
  }

  if (entry.kind !== 'timed') return { valid: false, error: 'Tipo di turno non riconosciuto.' };
  if (!TIME_RE.test(entry.startTime || '') || !TIME_RE.test(entry.endTime || '')) {
    return { valid: false, error: 'Orari assenti o non validi.' };
  }

  const startMinutes = timeInMinutes(entry.startTime);
  const endMinutes = timeInMinutes(entry.endTime);
  if (startMinutes === endMinutes) {
    return { valid: false, error: 'Gli orari uguali non definiscono un intervallo valido.' };
  }

  const inferredEndDate = entry.endTime < entry.startTime ? nextDate(date) : date;
  const endDate = entry.endDate === undefined ? inferredEndDate : entry.endDate;
  const endOfDate = dateStart(endDate);
  if (endOfDate === null) return { valid: false, error: 'Data finale non valida.' };
  if (endDate < date) return { valid: false, error: 'La data finale precede quella iniziale.' };
  if (entry.endDate !== undefined && entry.endTime < entry.startTime && endDate !== inferredEndDate) {
    return { valid: false, error: 'Un orario finale precedente deve terminare il giorno successivo.' };
  }

  const start = startOfDate + startMinutes * 60000;
  const end = endOfDate + endMinutes * 60000;
  const duration = end - start;
  if (duration <= 0) return { valid: false, error: 'La durata del turno deve essere maggiore di zero.' };
  if (duration >= 86400000) return { valid: false, error: 'La durata del turno deve essere inferiore a 24 ore.' };

  return { valid: true, kind: 'timed', start, end, endDate };
}

function intervalsOverlap(first, second) {
  return first.start < second.end && second.start < first.end;
}

/**
 * Finds existing entries that overlap a candidate shift. Existing entries are
 * only read; historical overlaps are neither changed nor reported unless they
 * also conflict with the candidate. Pass excludeId when editing an existing
 * entry so it is not compared with itself.
 */
export function findShiftConflicts(shifts, date, candidate, { excludeId } = {}) {
  const candidateInterval = getShiftInterval(date, candidate);
  if (!candidateInterval.valid) {
    return { valid: false, error: candidateInterval.error, interval: null, conflicts: [] };
  }

  const conflicts = [];
  if (!shifts || typeof shifts !== 'object' || Array.isArray(shifts)) {
    return { valid: false, error: 'Mappa turni non valida.', interval: candidateInterval, conflicts };
  }

  for (const [existingDate, value] of Object.entries(shifts)) {
    const entries = Array.isArray(value) ? value : [];
    entries.forEach((entry, index) => {
      if (!entry || (excludeId !== undefined && entry.id === excludeId)) return;
      if (entry.kind !== 'all-day' && entry.kind !== 'timed') return;

      const interval = getShiftInterval(existingDate, entry);
      if (interval.valid && intervalsOverlap(candidateInterval, interval)) {
        conflicts.push({ date: existingDate, index, entry });
      }
    });
  }

  return { valid: conflicts.length === 0, error: null, interval: candidateInterval, conflicts };
}

function anomaly(date, index, reason, value) {
  return { date, index, reason, value };
}

function normalizeEntry(date, index, value, makeId) {
  if (typeof value === 'string') {
    if (!value.trim()) return { entry: value, issue: anomaly(date, index, 'Sigla turno vuota.', value) };
    return { entry: { id: makeId(date, index), kind: 'all-day', typeId: value }, issue: null };
  }

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { entry: value, issue: anomaly(date, index, 'Voce non interpretabile come stringa o oggetto.', value) };
  }
  if (value.id !== undefined && (typeof value.id !== 'string' || !value.id.trim())) {
    return { entry: value, issue: anomaly(date, index, 'Identificativo esistente non valido.', value) };
  }
  if (typeof value.typeId !== 'string' || !value.typeId.trim()) {
    return { entry: value, issue: anomaly(date, index, 'Manca una sigla typeId valida.', value) };
  }

  let kind = value.kind;
  if (kind === undefined || kind === null || kind === '') {
    const hasStart = value.startTime !== undefined;
    const hasEnd = value.endTime !== undefined;
    if (hasStart !== hasEnd) return { entry: value, issue: anomaly(date, index, 'Manca uno dei due orari.', value) };
    kind = hasStart ? 'timed' : 'all-day';
  }

  if (kind === 'all-day') {
    return { entry: { ...value, id: value.id || makeId(date, index), kind, typeId: value.typeId }, issue: null };
  }
  if (kind !== 'timed') return { entry: value, issue: anomaly(date, index, 'Valore kind non riconosciuto.', value) };
  if (!TIME_RE.test(value.startTime || '') || !TIME_RE.test(value.endTime || '')) {
    return { entry: value, issue: anomaly(date, index, 'Orari assenti o non validi.', value) };
  }

  let endDate = value.endDate;
  if (endDate !== undefined && !validDate(endDate)) {
    return { entry: value, issue: anomaly(date, index, 'endDate non valida.', value) };
  }
  if (endDate === undefined && value.endTime < value.startTime) {
    endDate = nextDate(date);
    if (!endDate) return { entry: value, issue: anomaly(date, index, 'Data iniziale non valida per il rollover.', value) };
  }
  if (endDate !== undefined && endDate < date) {
    return { entry: value, issue: anomaly(date, index, 'endDate precede la giornata iniziale.', value) };
  }

  const startMinutes = Number(value.startTime.slice(0, 2)) * 60 + Number(value.startTime.slice(3));
  const endMinutes = Number(value.endTime.slice(0, 2)) * 60 + Number(value.endTime.slice(3));
  const startDay = Date.UTC(...date.split('-').map(Number).map((part, index) => index === 1 ? part - 1 : part));
  const endDay = endDate === undefined
    ? startDay
    : Date.UTC(...endDate.split('-').map(Number).map((part, index) => index === 1 ? part - 1 : part));
  const dayDifference = (endDay - startDay) / 86400000;
  const durationMinutes = dayDifference * 1440 + endMinutes - startMinutes;
  if (durationMinutes <= 0) {
    return { entry: value, issue: anomaly(date, index, 'Durata del turno non positiva.', value) };
  }
  if (durationMinutes >= 1440) {
    return { entry: value, issue: anomaly(date, index, 'La durata del turno deve essere inferiore a 24 ore.', value) };
  }

  const entry = { ...value, id: value.id || makeId(date, index), kind, typeId: value.typeId };
  if (endDate === date) delete entry.endDate;
  else if (endDate !== undefined) entry.endDate = endDate;
  return { entry, issue: null };
}

/**
 * Normalizes one date value. Uninterpretable values remain unchanged in entries
 * and are also returned in anomalies with their original date and array index.
 */
export function normalizeShiftDay(date, value) {
  if (!validDate(date)) {
    return {
      entries: typeof value === 'string' ? [value] : Array.isArray(value) ? [...value] : [value],
      anomalies: [anomaly(date, null, 'Chiave giornata non valida.', value)]
    };
  }

  const source = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [value];
  const entries = [];
  const anomalies = [];
  const reservedIds = new Set(source
    .filter(item => item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim())
    .map(item => item.id));
  const usedIds = new Set();
  const makeId = (entryDate, index) => {
    const base = `legacy:${entryDate}:${index}`;
    let candidate = base;
    let suffix = 1;
    while (reservedIds.has(candidate) || usedIds.has(candidate)) candidate = `${base}:${suffix++}`;
    usedIds.add(candidate);
    return candidate;
  };

  source.forEach((value, index) => {
    const existingId = value && typeof value === 'object' && typeof value.id === 'string' && value.id.trim()
      ? value.id
      : null;
    const duplicateId = existingId !== null && usedIds.has(existingId);
    const result = normalizeEntry(date, index, value, makeId);
    if (existingId !== null && !duplicateId) usedIds.add(existingId);
    if (duplicateId) {
      entries.push(value);
      anomalies.push(anomaly(date, index, 'Identificativo duplicato nella giornata.', value));
      if (result.issue) anomalies.push(result.issue);
      return;
    }
    if (result.issue) {
      entries.push(result.entry);
      anomalies.push(result.issue);
      return;
    }
    entries.push(result.entry);
  });
  return { entries, anomalies };
}

/** Normalizes a date-keyed shifts map without mutating its input. */
export function normalizeShifts(shifts) {
  if (!shifts || typeof shifts !== 'object' || Array.isArray(shifts)) {
    return { shifts, anomalies: [anomaly(null, null, 'Mappa turni non valida.', shifts)] };
  }

  const normalized = {};
  const anomalies = [];
  const reservedIds = new Set();
  for (const value of Object.values(shifts)) {
    const entries = Array.isArray(value) ? value : [value];
    for (const entry of entries) {
      if (entry && typeof entry === 'object' && typeof entry.id === 'string' && entry.id.trim()) {
        reservedIds.add(entry.id);
      }
    }
  }
  const usedIds = new Set();
  const makeId = (date, index) => {
    const base = `legacy:${date}:${index}`;
    let candidate = base;
    let suffix = 1;
    while (reservedIds.has(candidate) || usedIds.has(candidate)) candidate = `${base}:${suffix++}`;
    usedIds.add(candidate);
    return candidate;
  };

  for (const [date, value] of Object.entries(shifts)) {
    if (!validDate(date)) {
      const entries = typeof value === 'string' ? [value] : Array.isArray(value) ? [...value] : [value];
      normalized[date] = entries;
      anomalies.push(anomaly(date, null, 'Chiave giornata non valida.', value));
      entries.forEach((entry, index) => {
        const id = entry && typeof entry === 'object' && typeof entry.id === 'string' && entry.id.trim()
          ? entry.id
          : null;
        if (id && usedIds.has(id)) anomalies.push(anomaly(date, index, 'Identificativo duplicato nel calendario.', entry));
        else if (id) usedIds.add(id);
      });
      continue;
    }

    const source = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [value];
    const entries = [];
    source.forEach((entry, index) => {
      const existingId = entry && typeof entry === 'object' && typeof entry.id === 'string' && entry.id.trim()
        ? entry.id
        : null;
      const duplicateId = existingId !== null && usedIds.has(existingId);
      const result = normalizeEntry(date, index, entry, makeId);
      if (existingId !== null && !duplicateId) usedIds.add(existingId);
      if (duplicateId) {
        entries.push(entry);
        anomalies.push(anomaly(date, index, 'Identificativo duplicato nel calendario.', entry));
        if (result.issue) anomalies.push(result.issue);
      } else if (result.issue) {
        entries.push(result.entry);
        anomalies.push(result.issue);
      } else {
        entries.push(result.entry);
      }
    });
    normalized[date] = entries;
  }
  return { shifts: normalized, anomalies };
}
