import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionScheduler } from '../src/services/session-scheduler.js';

function setup() {
  let time = 0, context = { expiresAt: 120000 }, delay;
  const calls = [];
  const scheduler = createSessionScheduler({
    getContext: () => context, now: () => time,
    setTimer: (_, ms) => { delay = ms; return 1; },
    clearTimer: () => { delay = undefined; },
    refresh: async () => { calls.push('refresh'); context = { expiresAt: time + 120000 }; return { ok: true }; },
    expire: async () => { calls.push('expire'); context = null; return { code: 'session-expired' }; }
  });
  return { scheduler, calls, setTime: value => { time = value; }, invalidate: () => { context = null; }, get delay() { return delay; } };
}
test('scheduler renews sixty seconds before expiry and reschedules', async () => {
  const s = setup();
  assert.equal(s.scheduler.start(), true);
  assert.equal(s.delay, 60000);
  s.setTime(60000);
  await s.scheduler.check();
  assert.deepEqual(s.calls, ['refresh']);
  assert.equal(s.delay, 60000);
});
test('expired session is cleared rather than refreshed', async () => {
  const s = setup();
  s.scheduler.start();
  s.setTime(120000);
  await s.scheduler.check();
  assert.deepEqual(s.calls, ['expire']);
});
test('invalidated session is cleared on foreground check', async () => {
  const s = setup();
  s.scheduler.start();
  s.invalidate();
  await s.scheduler.check();
  assert.deepEqual(s.calls, ['expire']);
});
test('stopping cancels scheduled work', async () => {
  const s = setup();
  s.scheduler.start();
  s.scheduler.stop();
  s.setTime(120000);
  await s.scheduler.check();
  assert.deepEqual(s.calls, []);
  assert.equal(s.delay, undefined);
});
test('no verified session means no timer', () => {
  const s = setup();
  s.invalidate();
  assert.equal(s.scheduler.start(), false);
  assert.equal(s.delay, undefined);
});
