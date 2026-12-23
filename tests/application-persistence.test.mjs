import test from 'node:test';
import assert from 'node:assert/strict';
import { persistence, createApplicationPersistence } from '../src/services/persistence.js';
import { localPersistence } from '../src/services/local-persistence.js';

function fixture() {
  let session = { userId: 'A', generation: 1 };
  let localCalls = 0;
  const provider = {
    getContext: () => session,
    isCurrent: result => !!session && result?.ok === true &&
      result.context?.userId === session.userId && result.context?.generation === session.generation,
    listCalendars: async () => ({ ok: true, context: session, data: [{ id: 'cloud' }] }),
    loadCalendarState: async () => ({ ok: true, context: session, data: null })
  };
  const local = {
    listCalendars: async () => { localCalls++; return [{ id: 'local' }]; },
    saveCalendarState: async () => { localCalls++; return { ok: true, revision: 1 }; }
  };
  return { app: createApplicationPersistence({ cloudProvider: provider, local }), provider,
    localCalls: () => localCalls, setSession: value => { session = value; } };
}

test('shared singleton is a stable router with the complete local contract', () => {
  assert.notEqual(persistence, localPersistence);
  assert.ok(Object.isFrozen(persistence));
  assert.deepEqual(Object.keys(persistence).sort(), Object.keys(localPersistence).sort());
});

test('composed boundary exposes the complete legacy method set', () => {
  const { app } = fixture();
  assert.deepEqual(Object.keys(app.persistence).sort(), Object.keys(localPersistence).sort());
});

test('stable method references route to the explicitly selected backend', async () => {
  const { app, localCalls } = fixture();
  const list = app.persistence.listCalendars;
  assert.deepEqual(await list(), [{ id: 'local' }]);
  app.transition('supabase');
  assert.deepEqual(await list(), [{ id: 'cloud' }]);
  assert.equal(await app.persistence.loadCalendarState('missing'), null);
  app.transition('local');
  assert.deepEqual(await list(), [{ id: 'local' }]);
  assert.equal(localCalls(), 2);
});

test('composed cloud boundary denies writes and bulk reads', async () => {
  const { app, localCalls } = fixture();
  app.transition('supabase');
  assert.equal((await app.persistence.saveCalendarState()).error.code, 'read-only');
  await assert.rejects(app.persistence.readAllCalendarSnapshots(), { code: 'unsupported-operation' });
  assert.equal(localCalls(), 0);
});

test('missing session does not fall back and explicit local transition recovers', async () => {
  const { app, setSession, localCalls } = fixture();
  setSession(null);
  assert.equal(app.transition('supabase'), null);
  await assert.rejects(app.persistence.listCalendars(), { code: 'session-required' });
  assert.equal(localCalls(), 0);
  app.transition('local');
  assert.deepEqual(await app.persistence.listCalendars(), [{ id: 'local' }]);
});

test('independent boundaries do not mutate each other or the legacy singleton', async () => {
  const first = fixture().app;
  const second = fixture().app;
  first.transition('supabase');
  assert.equal(second.applicationContext.getContext().backend, 'local');
  assert.deepEqual(await second.persistence.listCalendars(), [{ id: 'local' }]);
  assert.notEqual(persistence, localPersistence);
  assert.deepEqual(Object.keys(persistence).sort(), Object.keys(localPersistence).sort());
});

test('late response after account change is rejected by the composed boundary', async () => {
  const { app, provider, setSession } = fixture();
  app.transition('supabase');
  let resolve;
  provider.listCalendars = () => new Promise(done => { resolve = done; });
  const pending = app.persistence.listCalendars();
  assert.equal(app.busy, true);
  assert.throws(() => app.transition('local'), { code: 'operation-pending' });
  setSession({ userId: 'B', generation: 2 });
  resolve({ ok: true, context: { userId: 'A', generation: 1 }, data: [] });
  await assert.rejects(pending, { code: 'stale-request' });
  assert.equal(app.busy, false);
});
