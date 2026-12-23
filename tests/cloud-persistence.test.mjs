import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudPersistence } from '../src/services/cloud-persistence.js';
import { createApplicationContext } from '../src/services/application-context.js';

function fixture() {
  let session = { userId: 'A', generation: 1 };
  let calls = 0;
  const provider = {
    getContext: () => session,
    isCurrent: result => !!session && result.ok && result.context?.generation === session.generation && result.context?.userId === session.userId,
    listCalendars: async () => { calls++; return { ok: true, context: session, data: [] }; },
    loadCalendarState: async () => { calls++; return { ok: true, context: session, data: null }; }
  };
  const applicationContext = createApplicationContext({ cloudProvider: provider });
  applicationContext.useCloud();
  return { provider, applicationContext, adapter: createCloudPersistence({ provider, applicationContext }), calls: () => calls, setSession: value => { session = value; } };
}

test('cloud reads unwrap catalog and missing snapshot without local fallback', async () => {
  const { adapter, calls } = fixture();
  assert.deepEqual(await adapter.listCalendars(), []);
  assert.deepEqual(await adapter.readExistingCalendarCatalog(), []);
  assert.equal(await adapter.loadCalendarState('missing'), null);
  assert.equal(calls(), 3);
});

test('cloud initialization never implicitly creates a calendar', async () => {
  const { adapter, calls } = fixture();
  const result = await adapter.initializeCalendar();
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'calendar-selection-required');
  assert.equal(calls(), 0);
});

test('all cloud mutation and unsupported bulk paths fail without network access', async () => {
  const { adapter, calls } = fixture();
  for (const method of ['createCalendar', 'renameCalendar', 'deleteCalendar', 'saveCalendarState']) {
    const result = await adapter[method]();
    assert.equal(result.ok, false);
    assert.equal(result.error.code, 'read-only');
  }
  for (const method of ['ensureCalendarOriginId', 'readAllCalendarSnapshots', 'importCalendarSnapshots']) {
    await assert.rejects(adapter[method](), { code: 'unsupported-operation' });
  }
  assert.equal(calls(), 0);
});

test('local or absent cloud context prevents network reads', async () => {
  const { adapter, applicationContext, calls } = fixture();
  applicationContext.useLocal();
  await assert.rejects(adapter.listCalendars(), { code: 'session-required' });
  assert.equal(calls(), 0);
});

test('provider errors reject instead of becoming an empty catalog', async () => {
  const { adapter, provider } = fixture();
  provider.listCalendars = async () => ({ ok: false, code: 'network-error' });
  await assert.rejects(adapter.listCalendars(), { code: 'network-error' });
});

test('late response after account switch cannot be returned', async () => {
  const { adapter, provider, applicationContext, setSession } = fixture();
  let resolve;
  provider.listCalendars = () => new Promise(done => { resolve = done; });
  const pending = adapter.listCalendars();
  setSession({ userId: 'B', generation: 2 });
  applicationContext.useCloud();
  resolve({ ok: true, context: { userId: 'A', generation: 1 }, data: [] });
  await assert.rejects(pending, { code: 'stale-request' });
});

test('provider context is checked even when application capture is unchanged', async () => {
  const { adapter, provider } = fixture();
  provider.listCalendars = async () => ({ ok: true, context: { userId: 'B', generation: 1 }, data: [] });
  await assert.rejects(adapter.listCalendars(), { code: 'stale-request' });
});
