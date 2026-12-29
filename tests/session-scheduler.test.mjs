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

for (const succeeds of [true, false]) test(`v79: foreground after PWA suspension attempts expired-token refresh (${succeeds})`, async () => {
  let time = 0, context = { expiresAt: 120000 };
  const calls = [];
  const scheduler = createSessionScheduler({ recoverExpired: true, now: () => time,
    getContext: () => context, setTimer: () => 1, clearTimer: () => {},
    refresh: async () => { calls.push('refresh'); if (succeeds) context = { expiresAt: time + 120000 }; return { ok: succeeds }; },
    expire: async () => { calls.push('expire'); context = null; return { code: 'session-expired' }; }
  });
  scheduler.start(); time = 130000; context = null;
  await scheduler.check(); assert.deepEqual(calls, succeeds ? ['refresh'] : ['refresh', 'expire']); scheduler.stop();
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

test('transient refresh failure retries without a verified context until recovery', async () => {
  let time = 0, context = { expiresAt: 120000 }, attempts = 0, delay;
  const scheduler = createSessionScheduler({
    getContext: () => context, now: () => time,
    setTimer: (_, ms) => { delay = ms; return 1; }, clearTimer: () => {},
    refresh: async () => {
      attempts++;
      if (attempts === 1) { context = null; return { ok: false, retryable: true }; }
      context = { expiresAt: time + 120000 }; return { ok: true };
    },
    expire: async () => assert.fail('must not expire before deadline')
  });
  scheduler.start(); time = 60000; await scheduler.check();
  assert.equal(delay, 1000);
  time += 1000; await scheduler.check();
  assert.equal(attempts, 2);
  assert.equal(delay, 60000);
});
test('recovery cannot extend the original session deadline', async () => {
  let time = 0, context = { expiresAt: 120000 }, expired = 0;
  const scheduler = createSessionScheduler({
    getContext: () => context, now: () => time,
    setTimer: () => 1, clearTimer: () => {},
    refresh: async () => { context = null; return { ok: false, retryable: true }; },
    expire: async () => { expired++; return { code: 'session-expired' }; }
  });
  scheduler.start(); time = 60000; await scheduler.check();
  time = 120000; await scheduler.check();
  assert.equal(expired, 1);
});
test('late refresh completion after stop cannot restart timer', async () => {
  let time = 0, resolve, scheduled = 0;
  const scheduler = createSessionScheduler({
    getContext: () => ({ expiresAt: 120000 }), now: () => time,
    setTimer: () => ++scheduled, clearTimer: () => {},
    refresh: () => new Promise(done => { resolve = done; }),
    expire: async () => assert.fail('unexpected expiry')
  });
  scheduler.start(); time = 60000;
  const pending = scheduler.check();
  scheduler.stop(); resolve({ ok: true }); await pending;
  assert.equal(scheduled, 1);
});
