import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/services/shift-utils.js', import.meta.url), 'utf8');
const utilityUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const { findShiftConflicts, getShiftInterval, normalizeShiftDay, normalizeShifts } = await import(utilityUrl);

function timed(id, startTime, endTime, extra = {}) {
  return { id, kind: 'timed', typeId: 'M2', startTime, endTime, ...extra };
}

function allDay(id) {
  return { id, kind: 'all-day', typeId: 'M2' };
}

function utcTimestamp(year, monthIndex, day) {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, monthIndex, day);
  return date.getTime();
}

test('daily string becomes an all-day entry', () => {
  const result = normalizeShiftDay('2026-12-01', 'M2');
  assert.deepEqual(result.anomalies, []);
  assert.deepEqual([result.entries[0].kind, result.entries[0].typeId], ['all-day', 'M2']);
});

test('single timed entry retains type and times', () => {
  const result = normalizeShiftDay('2026-12-01', [{ kind: 'timed', typeId: 'N', startTime: '08:00', endTime: '16:00' }]);
  assert.deepEqual(result.anomalies, []);
  assert.deepEqual([result.entries[0].typeId, result.entries[0].startTime, result.entries[0].endTime], ['N', '08:00', '16:00']);
});

test('multiple entries retain order and get distinct ids', () => {
  const result = normalizeShiftDay('2026-12-01', [
    { kind: 'timed', typeId: 'M2', startTime: '08:00', endTime: '12:00' },
    { kind: 'timed', typeId: 'M4', startTime: '12:00', endTime: '16:00' }
  ]);
  assert.equal(result.entries.length, 2);
  assert.deepEqual(result.entries.map(entry => entry.typeId), ['M2', 'M4']);
  assert.notEqual(result.entries[0].id, result.entries[1].id);
});

test('duplicate ids in one day are preserved and reported', () => {
  const input = [
    { id: 'existing-1', kind: 'all-day', typeId: 'M2' },
    { id: 'existing-1', kind: 'all-day', typeId: 'RP' }
  ];
  const result = normalizeShiftDay('2026-12-01', input);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].id, 'existing-1');
  assert.deepEqual(result.entries[1], input[1]);
  assert.ok(result.anomalies.some(item => item.reason.includes('duplicato')));
});

test('duplicate ids across different days are reported calendar-wide', () => {
  const input = {
    '2026-12-01': [{ id: 'shared', kind: 'all-day', typeId: 'M2' }],
    '2026-12-02': [{ id: 'shared', kind: 'all-day', typeId: 'RP' }]
  };
  const result = normalizeShifts(input);
  assert.equal(result.shifts['2026-12-01'][0].id, 'shared');
  assert.deepEqual(result.shifts['2026-12-02'][0], input['2026-12-02'][0]);
  assert.ok(result.anomalies.some(item => item.date === '2026-12-02' && item.reason.includes('duplicato')));
});

test('valid existing ids are retained without modification', () => {
  const id = 'shift:stable:42';
  const result = normalizeShiftDay('2026-12-01', [{ id, kind: 'all-day', typeId: 'M2' }]);
  assert.equal(result.entries[0].id, id);
  assert.deepEqual(result.anomalies, []);
});

test('array of strings becomes all-day entries', () => {
  const result = normalizeShiftDay('2026-12-01', ['M2', 'RP']);
  assert.deepEqual(result.entries.map(entry => [entry.kind, entry.typeId]), [['all-day', 'M2'], ['all-day', 'RP']]);
  assert.deepEqual(result.anomalies, []);
});

test('empty array remains empty', () => {
  assert.deepEqual(normalizeShiftDay('2026-12-01', []), { entries: [], anomalies: [] });
});

test('malformed entries are preserved exactly and reported', () => {
  const input = [
    { kind: 'timed', typeId: 'N', startTime: '22:00' },
    { kind: 'odd', typeId: 'M2', extra: { retained: true } },
    null
  ];
  const result = normalizeShiftDay('2026-12-01', input);
  assert.deepEqual(result.entries, input);
  assert.deepEqual(result.anomalies.map(item => item.index), [0, 1, 2]);
  assert.deepEqual(result.anomalies.map(item => item.value), input);
});

test('missing kind is inferred when the entry shape is unambiguous', () => {
  const result = normalizeShiftDay('2026-12-01', [
    { typeId: 'RP', note: 'keep me' },
    { typeId: 'M2', startTime: '08:00', endTime: '16:00' }
  ]);
  assert.deepEqual(result.anomalies, []);
  assert.equal(result.entries[0].kind, 'all-day');
  assert.equal(result.entries[0].note, 'keep me');
  assert.equal(result.entries[1].kind, 'timed');
});

test('overnight end date is inferred across year boundary', () => {
  const result = normalizeShiftDay('2026-12-31', [{ kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' }]);
  assert.equal(result.entries[0].endDate, '2027-01-01');
  assert.deepEqual(result.anomalies, []);
});

test('overnight time with the same end date is preserved and reported', () => {
  const value = { id: 'night-1', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00', endDate: '2026-12-01' };
  const result = normalizeShiftDay('2026-12-01', [value]);
  assert.deepEqual(result.entries[0], value);
  assert.ok(result.anomalies.some(item => item.reason.includes('positiva')));
});

test('duration longer than 24 hours is preserved and reported', () => {
  const value = { id: 'long-1', kind: 'timed', typeId: 'N', startTime: '08:00', endTime: '09:01', endDate: '2026-12-02' };
  const result = normalizeShiftDay('2026-12-01', [value]);
  assert.deepEqual(result.entries[0], value);
  assert.ok(result.anomalies.some(item => item.reason.includes('24 ore')));
});

test('duration exactly 24 hours is preserved and reported', () => {
  const value = { id: 'full-day-1', kind: 'timed', typeId: 'N', startTime: '08:00', endTime: '08:00', endDate: '2026-12-02' };
  const result = normalizeShiftDay('2026-12-01', [value]);
  assert.deepEqual(result.entries[0], value);
  assert.ok(result.anomalies.some(item => item.reason.includes('24 ore')));
});

test('end date before start date is preserved and reported', () => {
  const value = { id: 'backward-1', kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00', endDate: '2026-11-30' };
  const result = normalizeShiftDay('2026-12-01', [value]);
  assert.deepEqual(result.entries[0], value);
  assert.ok(result.anomalies.some(item => item.reason.includes('precede')));
});

test('normalization is idempotent and ids remain stable', () => {
  const first = normalizeShifts({
    '2026-12-01': ['M2', { kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' }]
  });
  const second = normalizeShifts(first.shifts);
  assert.deepEqual(second, first);
  assert.deepEqual(second.shifts['2026-12-01'].map(entry => entry.id), first.shifts['2026-12-01'].map(entry => entry.id));
});

test('normalization is idempotent across multiple calendar days', () => {
  const first = normalizeShifts({
    '2026-12-01': 'M2',
    '2026-12-02': [{ kind: 'timed', typeId: 'N', startTime: '22:00', endTime: '06:00' }],
    '2026-12-03': ['RP', 'M4']
  });
  const second = normalizeShifts(first.shifts);
  assert.deepEqual(second, first);
  assert.deepEqual(
    Object.entries(second.shifts).map(([date, entries]) => [date, entries.map(entry => entry.id)]),
    Object.entries(first.shifts).map(([date, entries]) => [date, entries.map(entry => entry.id)])
  );
});

test('invalid calendar date preserves input and reports anomaly', () => {
  const value = { typeId: 'N', startTime: '22:00', endTime: '06:00' };
  const result = normalizeShiftDay('2026-02-30', value);
  assert.deepEqual(result.entries, [value]);
  assert.equal(result.anomalies.length, 1);
});

test('map normalization does not mutate input and reports malformed values', () => {
  const input = { '2026-12-01': 'M2', '2026-12-02': 42 };
  const result = normalizeShifts(input);
  assert.equal(input['2026-12-01'], 'M2');
  assert.equal(result.shifts['2026-12-01'][0].typeId, 'M2');
  assert.equal(result.shifts['2026-12-02'][0], 42);
  assert.equal(result.anomalies.length, 1);
});

test('complete timed overlap is detected', () => {
  const shifts = { '2026-05-10': [timed('saved', '08:00', '18:00')] };
  const result = findShiftConflicts(shifts, '2026-05-10', timed('new', '10:00', '14:00'));
  assert.equal(result.valid, false);
  assert.deepEqual(result.conflicts.map(item => item.entry.id), ['saved']);
});

test('partial timed overlap is detected', () => {
  const shifts = { '2026-05-10': [timed('saved', '08:00', '12:00')] };
  const result = findShiftConflicts(shifts, '2026-05-10', timed('new', '11:00', '14:00'));
  assert.equal(result.valid, false);
  assert.equal(result.conflicts.length, 1);
});

test('consecutive timed shifts are allowed', () => {
  const shifts = { '2026-05-10': [timed('morning', '08:00', '14:00')] };
  const result = findShiftConflicts(shifts, '2026-05-10', timed('afternoon', '14:00', '18:00'));
  assert.equal(result.valid, true);
  assert.deepEqual(result.conflicts, []);
});

test('22:00–06:00 is represented as an overnight interval', () => {
  const interval = getShiftInterval('2026-05-10', timed('night', '22:00', '06:00'));
  assert.equal(interval.valid, true);
  assert.equal(interval.endDate, '2026-05-11');
  assert.equal(interval.end - interval.start, 8 * 60 * 60 * 1000);
});

test('overnight shift conflicts with a shift on the following date', () => {
  const shifts = { '2026-05-10': [timed('night', '22:00', '06:00')] };
  const result = findShiftConflicts(shifts, '2026-05-11', timed('early', '05:30', '08:00'));
  assert.equal(result.valid, false);
  assert.equal(result.conflicts[0].entry.id, 'night');
});

test('shift started on the previous date conflicts after midnight', () => {
  const shifts = { '2026-05-10': [timed('night', '22:00', '06:00')] };
  const result = findShiftConflicts(shifts, '2026-05-11', timed('early', '04:00', '05:00'));
  assert.equal(result.valid, false);
  assert.equal(result.conflicts[0].date, '2026-05-10');
});

test('overnight overlap is detected across a month boundary', () => {
  const shifts = { '2026-01-31': [timed('night', '22:00', '06:00')] };
  const interval = getShiftInterval('2026-01-31', shifts['2026-01-31'][0]);
  const result = findShiftConflicts(shifts, '2026-02-01', timed('early', '05:00', '07:00'));
  assert.equal(interval.endDate, '2026-02-01');
  assert.equal(result.valid, false);
});

test('overnight overlap is detected across a year boundary', () => {
  const shifts = { '2026-12-31': [timed('night', '22:00', '06:00')] };
  const interval = getShiftInterval('2026-12-31', shifts['2026-12-31'][0]);
  const result = findShiftConflicts(shifts, '2027-01-01', timed('early', '05:00', '07:00'));
  assert.equal(interval.endDate, '2027-01-01');
  assert.equal(result.valid, false);
});

test('two all-day shifts on one date conflict', () => {
  const shifts = { '2026-05-10': [allDay('saved')] };
  const result = findShiftConflicts(shifts, '2026-05-10', allDay('new'));
  assert.equal(result.valid, false);
  assert.equal(result.conflicts[0].entry.id, 'saved');
});

test('all-day and timed shifts conflict in either order', () => {
  const allDayCandidate = findShiftConflicts(
    { '2026-05-10': [timed('saved-timed', '22:00', '23:00')] },
    '2026-05-10',
    allDay('new-all-day')
  );
  const timedCandidate = findShiftConflicts(
    { '2026-05-10': [allDay('saved-all-day')] },
    '2026-05-10',
    timed('new-timed', '08:00', '09:00')
  );
  assert.equal(allDayCandidate.valid, false);
  assert.equal(timedCandidate.valid, false);
});

test('all-day shift conflicts with a night shift carried over from the previous date', () => {
  const shifts = { '2026-05-10': [timed('night', '22:00', '06:00')] };
  const result = findShiftConflicts(shifts, '2026-05-11', allDay('new-all-day'));
  assert.equal(result.valid, false);
  assert.equal(result.conflicts[0].entry.id, 'night');
});

test('equal start and end times are rejected', () => {
  const interval = getShiftInterval('2026-05-10', timed('zero', '08:00', '08:00'));
  assert.equal(interval.valid, false);
  assert.match(interval.error, /uguali/);
});

test('durations of exactly and more than 24 hours are rejected', () => {
  const exactly24 = getShiftInterval('2026-05-10', timed('24h', '08:00', '08:00', { endDate: '2026-05-11' }));
  const over24 = getShiftInterval('2026-05-10', timed('over24h', '08:00', '09:00', { endDate: '2026-05-11' }));
  assert.equal(exactly24.valid, false);
  assert.equal(over24.valid, false);
  assert.match(over24.error, /24 ore/);
});

test('an entry can be excluded by id when checking its replacement', () => {
  const shifts = { '2026-05-10': [timed('selected', '08:00', '12:00')] };
  const candidate = timed('selected', '09:00', '13:00');
  assert.equal(findShiftConflicts(shifts, '2026-05-10', candidate).valid, false);
  const result = findShiftConflicts(shifts, '2026-05-10', candidate, { excludeId: 'selected' });
  assert.equal(result.valid, true);
  assert.deepEqual(result.conflicts, []);
});

test('historical overlaps are left unchanged while a non-conflicting candidate is checked', () => {
  const shifts = {
    '2026-05-10': [timed('historic-1', '08:00', '14:00'), timed('historic-2', '12:00', '16:00')]
  };
  const snapshot = structuredClone(shifts);
  const result = findShiftConflicts(shifts, '2026-05-10', timed('new', '17:00', '20:00'));
  assert.equal(result.valid, true);
  assert.deepEqual(shifts, snapshot);
  assert.deepEqual(shifts['2026-05-10'].map(entry => entry.id), ['historic-1', 'historic-2']);
});

test('invalid end date and dates before the start are rejected', () => {
  const invalidDate = getShiftInterval('2026-05-10', timed('bad-date', '22:00', '06:00', { endDate: 'not-a-date' }));
  const previousDate = getShiftInterval('2026-05-10', timed('backward', '22:00', '06:00', { endDate: '2026-05-09' }));
  assert.equal(invalidDate.valid, false);
  assert.equal(previousDate.valid, false);
});

test('year 0000 leap day is valid and uses its actual UTC timestamp', () => {
  const interval = getShiftInterval('0000-02-29', allDay('year-zero'));
  assert.equal(interval.valid, true);
  assert.equal(interval.start, utcTimestamp(0, 1, 29));
  assert.equal(interval.endDate, '0000-03-01');
  assert.equal(getShiftInterval('0001-02-29', allDay('not-leap')).valid, false);
});

test('dates and overnight rollover from year 0099 to 0100 are correct', () => {
  const interval = getShiftInterval('0099-12-31', timed('century-night', '22:00', '06:00'));
  assert.equal(interval.valid, true);
  assert.equal(interval.start, utcTimestamp(99, 11, 31) + 22 * 60 * 60 * 1000);
  assert.equal(interval.endDate, '0100-01-01');
  assert.equal(interval.end - interval.start, 8 * 60 * 60 * 1000);
});
