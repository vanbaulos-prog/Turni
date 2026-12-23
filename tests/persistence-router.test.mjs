import test from 'node:test';
import assert from 'node:assert/strict';
import { createApplicationContext } from '../src/services/application-context.js';
import { createPersistenceRouter } from '../src/services/persistence-router.js';

function fixture() {
  let session = { userId: 'A', generation: 1 };
  const provider = {
    getContext: () => session,
    isCurrent: result => !!session && result.context?.generation === session.generation && result.context?.userId === session.userId
  };
  const applicationContext = createApplicationContext({ cloudProvider: provider });
  const calls = [];
  const local = {
    listCalendars: async () => { calls.push('local-read'); return ['local']; },
    saveCalendarState: async (...args) => { calls.push(args); return { ok: true, revision: 2 }; }
  };
  const cloud = {
    listCalendars: async () => { calls.push('cloud-read'); return ['cloud']; },
    saveCalendarState: async () => { calls.push('cloud-write'); return { ok: true }; }
  };
  const router = createPersistenceRouter({ applicationContext, local, cloud });
  return { router, local, cloud, calls, applicationContext, setSession: value => { session = value; } };
}

test('local routing preserves arguments and results', async () => {
  const { router, calls } = fixture();
  assert.deepEqual(await router.persistence.listCalendars(), ['local']);
  const args = ['id', { shifts: {} }, 1];
  assert.deepEqual(await router.persistence.saveCalendarState(...args), { ok: true, revision: 2 });
  assert.deepEqual(calls, ['local-read', args]);
});

test('cloud routing never invokes local backend', async () => {
  const { router, calls } = fixture();
  router.transition('supabase');
  assert.deepEqual(await router.persistence.listCalendars(), ['cloud']);
  assert.deepEqual(calls, ['cloud-read']);
});

test('cloud mutations are blocked before reaching either backend', async () => {
  const { router, calls } = fixture();
  router.transition('supabase');
  for (const method of ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState']) {
    assert.equal((await router.persistence[method]()).error.code, 'read-only');
  }
  assert.equal((await router.persistence.initializeCalendar()).error.code, 'calendar-selection-required');
  for (const method of ['ensureCalendarOriginId', 'importCalendarSnapshots']) {
    await assert.rejects(router.persistence[method](), { code: 'read-only' });
  }
  assert.deepEqual(calls, []);
});

test('cloud failure does not fall back to local', async () => {
  const { router, cloud, calls } = fixture();
  router.transition('supabase');
  cloud.listCalendars = async () => { throw Object.assign(new Error('offline'), { code: 'network-error' }); };
  await assert.rejects(router.persistence.listCalendars(), { code: 'network-error' });
  assert.deepEqual(calls, []);
});

test('pending operation blocks backend transition until settled', async () => {
  const { router, local } = fixture();
  let resolve;
  local.saveCalendarState = () => new Promise(done => { resolve = done; });
  const pending = router.persistence.saveCalendarState();
  assert.equal(router.busy, true);
  assert.throws(() => router.transition('supabase'), { code: 'operation-pending' });
  resolve({ ok: true });
  await pending;
  assert.equal(router.busy, false);
  assert.equal(router.transition('supabase').backend, 'supabase');
});

test('late cloud response after session change is rejected', async () => {
  const { router, cloud, setSession } = fixture();
  router.transition('supabase');
  let resolve;
  cloud.listCalendars = () => new Promise(done => { resolve = done; });
  const pending = router.persistence.listCalendars();
  setSession({ userId: 'B', generation: 2 });
  resolve([]);
  await assert.rejects(pending, { code: 'stale-request' });
  assert.equal(router.busy, false);
});

test('missing cloud session never enables local fallback', async () => {
  const { router, setSession, calls } = fixture();
  setSession(null);
  assert.equal(router.transition('supabase'), null);
  await assert.rejects(router.persistence.listCalendars(), { code: 'session-required' });
  assert.deepEqual(calls, []);
});

test('invalid backend and unsupported methods fail explicitly', async () => {
  const { router } = fixture();
  assert.throws(() => router.transition('unknown'), { code: 'invalid-backend' });
  await assert.rejects(router.persistence.readAllCalendarSnapshots(), { code: 'unsupported-operation' });
});
