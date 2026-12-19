import { DATABASE_NAME, suggestImportedCalendarName } from './storage.js';
import { normalizeShifts } from './shift-utils.js';

// UTF-8 bytes, before parsing; protects memory on personal mobile devices.
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
const originPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;
const idValid = value => typeof value === 'string' && value.trim().length > 0;

// Opening a nonexistent database normally creates it; abort that upgrade instead.
function readCatalog() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Catalogo calendari non disponibile.')); return; }
    let absent = false;
    const request = indexedDB.open(DATABASE_NAME);
    request.onupgradeneeded = () => { absent = true; request.transaction.abort(); };
    request.onblocked = () => reject(new Error('Catalogo calendari non disponibile.'));
    request.onerror = () => absent ? resolve([]) : reject(new Error('Lettura del catalogo non riuscita.'));
    request.onsuccess = () => {
      const database = request.result;
      let transaction;
      try {
        transaction = database.transaction(['calendars'], 'readonly');
        const get = transaction.objectStore('calendars').getAll();
        let entries;
        get.onsuccess = () => { entries = get.result; };
        get.onerror = () => { /* The failed request aborts the transaction. */ };
        transaction.oncomplete = () => { database.close(); resolve(entries); };
        transaction.onabort = () => { database.close(); reject(new Error('Lettura del catalogo non riuscita.')); };
      } catch {
        database.close();
        reject(new Error('Catalogo calendari non disponibile.'));
      }
    };
  });
}

function safeStructure(root) {
  const pending = [root];
  while (pending.length) {
    const value = pending.pop();
    if (value === null || typeof value !== 'object') continue;
    if (!Array.isArray(value) && !record(value)) throw new Error('Struttura del backup non valida.');
    for (const [key, child] of Object.entries(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Struttura del backup non valida.');
      pending.push(child);
    }
  }
}

function validTimestamp(value) {
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

/** Parses and validates a backup without accessing storage or mutating input. */
export function validateBackup(jsonText) {
  if (typeof jsonText !== 'string') throw new Error('Il backup deve essere un file JSON.');
  if (jsonText.length > MAX_BACKUP_BYTES || new TextEncoder().encode(jsonText).length > MAX_BACKUP_BYTES) {
    throw new Error('Il file supera il limite di 20 MiB.');
  }
  let backup;
  try { backup = JSON.parse(jsonText); } catch { throw new Error('Il file JSON non è valido.'); }
  safeStructure(backup);
  if (!record(backup) || backup.format !== 'turni-backup') throw new Error('Formato del backup non riconosciuto.');
  if (backup.version !== 1) throw new Error('Versione del backup non supportata.');
  if (!validTimestamp(backup.exportedAt) || !Array.isArray(backup.calendars)) throw new Error('Metadati del backup non validi.');

  const ids = new Set(), origins = new Set();
  let shiftCount = 0, typeCount = 0;
  const validated = [];
  for (const calendar of backup.calendars) {
    if (!record(calendar) || !idValid(calendar.id) || ids.has(calendar.id)
      || typeof calendar.originId !== 'string' || !originPattern.test(calendar.originId)
      || origins.has(calendar.originId.toLowerCase()) || typeof calendar.name !== 'string'
      || !calendar.name.trim() || [...calendar.name.trim()].length > 60
      || !Array.isArray(calendar.shiftTypes) || !record(calendar.shifts)) {
      throw new Error('Dati o identificativi dei calendari non validi o duplicati.');
    }
    for (const field of ['createdAt', 'updatedAt']) {
      if (Object.hasOwn(calendar, field) && !validTimestamp(calendar[field])) throw new Error('Metadati temporali del calendario non validi.');
    }
    ids.add(calendar.id);
    origins.add(calendar.originId.toLowerCase());
    const typeIds = new Set();
    for (const type of calendar.shiftTypes) {
      if (!record(type) || !idValid(type.id) || typeIds.has(type.id)
        || (Object.hasOwn(type, 'archived') && typeof type.archived !== 'boolean')
        || ['code', 'description', 'color'].some(key => Object.hasOwn(type, key) && typeof type[key] !== 'string')) {
        throw new Error('Tipologie non valide o con identificativi duplicati.');
      }
      typeIds.add(type.id);
    }
    const normalized = normalizeShifts(calendar.shifts);
    if (normalized.anomalies.length) throw new Error('Turni o date del calendario non validi.');
    let missing = 0, count = 0;
    for (const entries of Object.values(normalized.shifts)) {
      for (const shift of entries) {
        count++;
        if (!typeIds.has(shift.typeId)) missing++;
      }
    }
    typeCount += calendar.shiftTypes.length;
    shiftCount += count;
    validated.push({ calendar, count, missing });
  }

  return { backup, validated, shiftCount, typeCount };
}

/** Validates a backup and reads the local catalog without writing it. */
export async function previewBackupImport(jsonText) {
  const { backup, validated, shiftCount, typeCount } = validateBackup(jsonText);
  const catalog = await readCatalog();
  const reserved = catalog.filter(item => typeof item?.name === 'string').map(item => item.name);
  const localIds = new Set(catalog.map(item => item.id));
  const localOrigins = new Set(catalog.map(item => typeof item.originId === 'string' ? item.originId.toLowerCase() : null));
  const calendars = validated.map(({ calendar, count, missing }) => {
    const name = suggestImportedCalendarName(calendar.name, reserved);
    reserved.push(name);
    const localIdConflict = localIds.has(calendar.id);
    const originIdConflict = localOrigins.has(calendar.originId.toLowerCase());
    return {
      id: calendar.id, originId: calendar.originId, originalName: calendar.name, proposedName: name,
      nameConflict: name !== calendar.name.trim(), localIdConflict, originIdConflict,
      identityAction: originIdConflict ? 'new-origin-for-independent-copy' : 'preserve-origin',
      shiftCount: count, typeCount: calendar.shiftTypes.length,
      warnings: missing ? [{ code: 'missing-shift-types', count: missing }] : []
    };
  });
  return { valid: true, exportedAt: backup.exportedAt, calendarCount: calendars.length, shiftCount, typeCount, calendars };
}
