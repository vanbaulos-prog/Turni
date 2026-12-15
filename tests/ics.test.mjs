import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generateIcs } from '../src/services/ics.js';

const originId = '01234567-89ab-4cde-8f01-23456789abcd';
const generatedAt = new Date('2026-03-29T01:02:03.456Z');
const options = { generatedAt };
const type = { id: 'M', code: 'M', description: 'Mattina', archived: true };
const snapshot = shifts => ({ calendar: { originId }, shifts, shiftTypes: [type] });
const generate = data => generateIcs(data, '2026-12-01', '2026-12-31', options);
const unfold = text => text.replace(/\r\n[ \t]/g, '');
const events = text => unfold(text).match(/BEGIN:VEVENT\r\n[\s\S]*?END:VEVENT/g) || [];
const uid = event => event.match(/UID:([^\r]+)/)[1];

test('calendario vuoto, CRLF e timestamp UTC', async () => {
  const { content, warnings } = await generate(snapshot({}));
  assert.deepEqual(warnings, []);
  assert.equal(content, 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Turni//Turni ICS//IT\r\nCALSCALE:GREGORIAN\r\nEND:VCALENDAR\r\n');
  assert.doesNotMatch(content, /(?<!\r)\n|\r(?!\n)/);
});

test('giornata intera, orario floating e notti attraversano mese e anno', async () => {
  const data = snapshot({
    '2026-12-31': [
      { id: 'day', typeId: 'M', kind: 'all-day' },
      { id: 'night', typeId: 'M', kind: 'timed', startTime: '22:00', endTime: '06:00' }
    ],
    '2026-12-01': [
      { id: 'timed', typeId: 'M', kind: 'timed', startTime: '06:00', endTime: '14:00', endDate: '2026-12-01' }
    ],
    '2027-01-01': [{ id: 'outside', typeId: 'M', kind: 'all-day' }]
  });
  const before = structuredClone(data);
  const result = await generate(data);
  const records = events(result.content);
  assert.equal(records.length, 3);
  assert.match(records[0], /DTSTART:20261201T060000\r\nDTEND:20261201T140000/);
  assert.match(records[1], /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  assert.match(records[2], /DTSTART:20261231T220000\r\nDTEND:20270101T060000/);
  assert.match(records[0], /DTSTAMP:20260329T010203Z/);
  assert.match(records[0], /SUMMARY:M — Mattina/);
  assert.deepEqual(data, before);
});

test('UID deterministici SHA-256 indipendenti da data, ora e DTSTAMP', async () => {
  const entry = { id: 'turno😀', typeId: 'M', kind: 'timed', startTime: '07:00', endTime: '09:00' };
  const first = events((await generate(snapshot({ '2026-12-01': [entry] }))).content)[0];
  const expected = createHash('sha256').update(JSON.stringify([originId, entry.id]), 'utf8').digest('hex') + '@turni.invalid';
  assert.equal(uid(first), expected);
  const changed = snapshot({ '2026-12-02': [{ ...entry, startTime: '08:00', endTime: '10:00' }] });
  const second = events((await generateIcs(changed, '2026-12-01', '2026-12-31', { generatedAt: new Date('2027-01-01Z') })).content)[0];
  assert.equal(uid(first), uid(second));
  changed.calendar.originId = '11234567-89ab-4cde-8f01-23456789abcd';
  assert.notEqual(uid(second), uid(events((await generate(changed)).content)[0]));
  changed.shifts['2026-12-02'][0].id = 'altro';
  assert.notEqual(uid(second), uid(events((await generate(changed)).content)[0]));
});

test('ordinamento deterministico e turni storici sovrapposti', async () => {
  const day = '2026-12-15';
  const data = snapshot({ [day]: [
    { id: 'c', typeId: 'M', kind: 'timed', startTime: '08:00', endTime: '12:00' },
    { id: 'b', typeId: 'M', kind: 'timed', startTime: '08:00', endTime: '10:00' },
    { id: 'z', typeId: 'M', kind: 'all-day' },
    { id: 'a', typeId: 'M', kind: 'timed', startTime: '07:00', endTime: '09:00' }
  ] });
  const records = events((await generate(data)).content);
  const expected = ['z', 'a', 'b', 'c'].map(id =>
    createHash('sha256').update(JSON.stringify([originId, id])).digest('hex') + '@turni.invalid');
  assert.deepEqual(records.map(uid), expected);
  assert.deepEqual(data.shifts[day].map(entry => entry.id), ['c', 'b', 'z', 'a']);
});

test('tipologia mancante genera avviso e testo riconoscibile', async () => {
  const result = await generate(snapshot({ '2026-12-02': [{ id: 'x', typeId: 'missing', kind: 'all-day' }] }));
  assert.match(result.content, /SUMMARY:Tipologia non disponibile/);
  assert.deepEqual(result.warnings, [{ code: 'missing-shift-type', date: '2026-12-02', shiftId: 'x', typeId: 'missing' }]);
});

test('escape e folding UTF-8 proteggono righe, accenti ed emoji', async () => {
  const data = snapshot({ '2026-12-01': [{ id: 'x', typeId: 'M', kind: 'all-day' }] });
  data.shiftTypes = [{ ...type, code: 'A,B;C\\D', description: 'Caffè 😀'.repeat(30) + '\r\nATTACK:yes' }];
  const { content } = await generate(data);
  for (const line of content.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75);
  const result = unfold(content);
  assert.ok(result.includes('SUMMARY:A\\,B\\;C\\\\D — '));
  assert.ok(result.includes('Caffè 😀'));
  assert.ok(result.includes('\\nATTACK:yes'));
  assert.doesNotMatch(content, /\r\nATTACK:/);
});

test('input invalidi vengono rifiutati senza esportazioni parziali', async () => {
  const valid = { id: 'x', typeId: 'M', kind: 'timed', startTime: '08:00', endTime: '09:00' };
  const invalid = [
    { ...valid, id: '' }, { ...valid, typeId: '' }, { ...valid, kind: 'unknown' },
    { ...valid, startTime: '25:00' }, { ...valid, endDate: '2026-12-10' },
    { ...valid, kind: 'all-day' }, null
  ];
  for (const shift of invalid) await assert.rejects(generate(snapshot({ '2026-12-15': [shift] })));
  await assert.rejects(generate(snapshot({ '2026-02-30': [] })));
  await assert.rejects(generate(snapshot({ '2026-12-01': 'invalid' })));
  await assert.rejects(generate(snapshot({ '2026-12-01': [valid, valid] })));
  await assert.rejects(generate({ ...snapshot({}), calendar: { originId: 'invalid' } }));
  await assert.rejects(generateIcs(snapshot({}), '2026-12-31', '2026-12-01', options));
  await assert.rejects(generateIcs(snapshot({}), '2026-02-30', '2026-12-01', options));
});
