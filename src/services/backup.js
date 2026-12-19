import { ensureCalendarOriginId, listCalendars, readAllCalendarSnapshots } from './storage.js';

// Reject values JSON.stringify would silently omit, alter, or serialize incompletely.
function assertJsonValue(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value !== 'object' || ancestors.has(value)) throw new Error('Dati del calendario non esportabili in JSON.');
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
    throw new Error('Dati del calendario non esportabili in JSON.');
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      if (!Object.hasOwn(value, index)) throw new Error('Dati del calendario non esportabili in JSON.');
      assertJsonValue(value[index], ancestors);
    }
  } else {
    for (const item of Object.values(value)) assertJsonValue(item, ancestors);
  }
  ancestors.delete(value);
}

/** Returns a JSON string; exportedAt may be supplied as a Date for deterministic tests. */
export async function exportBackup({ exportedAt = new Date() } = {}) {
  if (!(exportedAt instanceof Date) || !Number.isFinite(exportedAt.getTime())) {
    throw new Error('Data di esportazione non valida.');
  }
  const catalog = await listCalendars();
  for (const calendar of catalog) {
    if (!calendar || typeof calendar.id !== 'string' || !calendar.id.trim()) {
      throw new Error('Metadati calendario non validi.');
    }
    if (!Object.hasOwn(calendar, 'originId')) await ensureCalendarOriginId(calendar.id);
  }
  const snapshots = await readAllCalendarSnapshots();
  snapshots.sort((a, b) => a.calendar.id < b.calendar.id ? -1 : a.calendar.id > b.calendar.id ? 1 : 0);
  const calendars = snapshots.map(({ calendar, shiftTypes, shifts }) => {
    const entry = { id: calendar.id, originId: calendar.originId, name: calendar.name };
    for (const field of ['createdAt', 'updatedAt']) {
      if (Object.hasOwn(calendar, field)) entry[field] = calendar[field];
    }
    entry.shiftTypes = shiftTypes;
    entry.shifts = shifts;
    return entry;
  });
  const backup = { format: 'turni-backup', version: 1, exportedAt: exportedAt.toISOString(), calendars };
  assertJsonValue(backup);
  return JSON.stringify(backup, null, 2);
}
