import { validateBackup } from './backup-preview.js';
import { importCalendarSnapshots } from './storage.js';

/** Validates the supplied JSON again, then atomically adds all calendars. */
export async function importBackup(jsonText) {
  const { validated, shiftCount, typeCount } = validateBackup(jsonText);
  try {
    const calendars = await importCalendarSnapshots(validated);
    return { ok: true, calendarCount: calendars.length, shiftCount, typeCount, calendars };
  } catch {
    throw new Error('Importazione del backup non riuscita. Nessun calendario è stato importato.');
  }
}
