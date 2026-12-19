import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeIndexedDB } from './fake-indexeddb.mjs';
import { createCalendar } from '../src/services/storage.js';
import { exportBackup } from '../src/services/backup.js';
import { previewBackupImport, MAX_BACKUP_BYTES } from '../src/services/backup-preview.js';

const origin = '01234567-89ab-4cde-8f01-23456789abcd';
const source = () => ({ format: 'turni-backup', version: 1, exportedAt: '2026-12-15T10:00:00.000Z', calendars: [] });
const calendar = (id = 'a', name = 'Lavoro') => ({ id, name, originId: origin, shiftTypes: [], shifts: {} });
function fixture(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const db = new FakeIndexedDB();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: db });
  t.after(() => previous ? Object.defineProperty(globalThis, 'indexedDB', previous) : delete globalThis.indexedDB);
  return db;
}
const preview = data => previewBackupImport(JSON.stringify(data));

test('accetta backup vuoto e il backup effettivamente esportato senza scritture', async t => {
  const db = fixture(t);
  assert.equal((await preview(source())).calendarCount, 0);
  assert.equal(db.databasesByName.has('turni-gloria'), false);
  assert.equal((await createCalendar({ id: 'a', name: 'Lavoro' })).ok, true);
  const json = await exportBackup({ exportedAt: new Date('2026-12-15T10:00:00.000Z') });
  const before = structuredClone(db.databasesByName.get('turni-gloria').stores);
  const result = await previewBackupImport(json);
  assert.equal(result.calendarCount, 1);
  assert.equal(result.calendars[0].localIdConflict, true);
  assert.equal(result.calendars[0].originIdConflict, true);
  assert.deepEqual(db.databasesByName.get('turni-gloria').stores, before);
});

test('nomi Unicode equivalenti e nomi lunghi producono alternative nei 60 punti di codice', async t => {
  fixture(t);
  const long = 'X'.repeat(60);
  await createCalendar({ id: 'existing', name: 'Caffè' });
  await createCalendar({ id: 'long', name: long });
  const data = source();
  data.calendars = [calendar('one', 'Caffe\u0300'), { ...calendar('two', long), originId: '11234567-89ab-4cde-8f01-23456789abcd' }];
  const result = await preview(data);
  assert.match(result.calendars[0].proposedName, /\(importato\)$/);
  assert.equal([...result.calendars[1].proposedName].length, 60);
});

test('propone nomi NFC e numerati, separa conflitti ID e origine e preserva input', async t => {
  fixture(t);
  await createCalendar({ id: 'a', name: 'Lavoro' });
  await createCalendar({ id: 'other', name: 'Lavoro (importato)' });
  const data = source();
  data.calendars = [calendar('a'), { ...calendar('b'), originId: '11234567-89ab-4cde-8f01-23456789abcd' }];
  const before = structuredClone(data);
  const result = await preview(data);
  assert.deepEqual(data, before);
  assert.deepEqual(result.calendars.map(c => c.proposedName), ['Lavoro (importato 2)', 'Lavoro (importato 3)']);
  assert.equal(result.calendars[0].localIdConflict, true);
  assert.equal(result.calendars[1].localIdConflict, false);
  assert.equal(result.calendars[0].identityAction, 'preserve-origin');
  assert.equal(result.calendarCount, 2);
});

test('turni notturni e tipologie archiviate o mancanti sono rappresentati con avviso', async t => {
  fixture(t);
  const data = source(), item = calendar();
  item.shiftTypes = [{ id: 'old', code: 'N', archived: true }];
  item.shifts = { '2026-12-31': [
    { id: 'one', kind: 'timed', typeId: 'old', startTime: '22:00', endTime: '06:00' },
    { id: 'two', kind: 'all-day', typeId: 'missing' }
  ] };
  data.calendars.push(item);
  const result = await preview(data);
  assert.equal(result.shiftCount, 2);
  assert.equal(result.typeCount, 1);
  assert.deepEqual(result.calendars[0].warnings, [{ code: 'missing-shift-types', count: 1 }]);
});

test('rifiuta input non validi, identità duplicate, turni invalidi e strutture pericolose', async t => {
  fixture(t);
  await assert.rejects(previewBackupImport('{'));
  for (const change of [
    x => { x.format = 'altro'; }, x => { x.version = 2; }, x => { x.exportedAt = '2026-02-31'; },
    x => { x.calendars = [calendar(), calendar()]; },
    x => { const c = calendar(); c.shiftTypes = [{ id: 'x' }, { id: 'x' }]; x.calendars = [c]; },
    x => { const c = calendar(); c.shifts = { '2026-02-31': [{ id: 'x', typeId: 't', kind: 'all-day' }] }; x.calendars = [c]; },
    x => { const c = calendar(); c.shifts = { '2026-01-01': [{ id: 'x', typeId: 't', kind: 'timed', startTime: '44:00', endTime: '07:00' }] }; x.calendars = [c]; }
  ]) { const data = source(); change(data); await assert.rejects(preview(data)); }
  await assert.rejects(previewBackupImport('{"__proto__":{},"format":"turni-backup","version":1}'));
  await assert.rejects(previewBackupImport(' '.repeat(MAX_BACKUP_BYTES + 1)), /20 MiB/);
});
