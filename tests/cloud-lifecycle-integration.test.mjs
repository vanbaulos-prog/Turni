import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSessionProvider } from '../src/services/cloud-session-provider.js';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';
import { createContextTransition } from '../src/services/context-transition.js';
import { createSessionScheduler } from '../src/services/session-scheduler.js';
import { createOperationCoordinator } from '../src/services/operation-coordinator.js';
import { loadContextData } from '../src/services/context-data.js';
import { clearContextData, publishContextData } from '../src/services/context-publication.js';

const user = '11111111-1111-4111-8111-111111111111';
const json = value => new Response(JSON.stringify(value));
function gate() {
  let release, entered;
  const waiting = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  return { waiting, started, release, entered };
}
function setup(intercept = async () => {}) {
  const requests = [];
  const cloud = createCloudSessionProvider({
    url: 'https://example.invalid', publishableKey: 'sb_publishable_test',
    fetch: async (url, init) => {
      requests.push(url);
      await intercept(url, init);
      if (url.includes('/token?')) return json({
        access_token: 'access-test', refresh_token: 'refresh-test',
        expires_at: Math.floor(Date.now()/1000)+3600, user: { id: user }
      });
      if (url.includes('/user')) return json({ id: user, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
      if (url.includes('/logout')) return new Response(null, { status: 204 });
      if (url.includes('read_calendar_catalog')) return json([]);
      assert.fail('Unexpected request: '+url);
    }
  });
  const calendar = { id: 'local-default', name: 'Local', revision: 0 };
  const local = {
    listCalendars: async () => [calendar],
    loadCalendarState: async () => ({ calendar, revision: 0, shifts: {}, shiftTypes: [] })
  };
  const boundary = createApplicationPersistence({ cloudProvider: cloud, local });
  const coordinator = createOperationCoordinator();
  const state = {}, catalog = [], publications = [];
  let suspended = false;
  const hooks = {
    suspend: () => { suspended = true; },
    clear: () => clearContextData(state, catalog),
    load: loadContextData,
    publish(data, context) {
      publishContextData({ state, catalog, data, context, isCurrent: boundary.applicationContext.isCurrent });
      publications.push(context.backend);
    },
    resume: () => { suspended = false; }
  };
  const transition = createContextTransition({ boundary, coordinator, ...hooks });
  const lifecycle = createAuthenticationLifecycle({ cloud, boundary, coordinator, transition, ...hooks });
  let now = Date.now();
  const scheduler = createSessionScheduler({
    getContext: cloud.getContext, refresh: lifecycle.refresh, expire: lifecycle.expire,
    now: () => now, setTimer: () => 1, clearTimer: () => {}
  });
  return { cloud, boundary, lifecycle, scheduler, state, catalog, publications, requests,
    get suspended() { return suspended; }, advance: value => { now = value; } };
}
const login = s => s.lifecycle.signIn('a@example.invalid','password');
test('real lifecycle publishes cloud, rejects writes and returns to local', async () => {
  const s = setup();
  assert.equal((await login(s)).ok, true);
  assert.deepEqual(s.publications, ['supabase']);
  assert.equal(s.suspended, false);
  assert.equal((await s.boundary.persistence.saveCalendarState('x',{},0)).error.code, 'read-only');
  assert.equal((await s.lifecycle.signOut()).ok, true);
  assert.equal(s.cloud.getContext(), null);
  assert.equal(s.state.activeCalendarId, 'local-default');
  assert.deepEqual(s.publications, ['supabase','local']);
});
test('real provider logout invalidates pending scheduled refresh', async () => {
  const g = gate();
  const s = setup(async url => {
    if (url.includes('grant_type=refresh_token')) { g.entered(); await g.waiting; }
  });
  assert.equal((await login(s)).ok, true);
  s.scheduler.start();
  s.advance(s.cloud.getContext().expiresAt-30000);
  const renewal = s.scheduler.check();
  await g.started;
  s.scheduler.stop();
  const logout = s.lifecycle.signOut();
  g.release();
  await renewal;
  assert.equal((await logout).ok, true);
  assert.equal(s.cloud.getContext(), null);
  assert.deepEqual(s.publications, ['supabase','local']);
  assert.equal(s.requests.some(url => url.includes('/logout')), true);
});
test('scheduled expiry invalidates a pending cloud catalog read', async () => {
  const g = gate();
  let hold = false;
  const s = setup(async url => {
    if (hold && url.includes('read_calendar_catalog')) { g.entered(); await g.waiting; }
  });
  assert.equal((await login(s)).ok, true);
  s.scheduler.start();
  hold = true;
  const reading = s.boundary.persistence.listCalendars();
  const rejected = assert.rejects(reading, { code: 'stale-request' });
  await g.started;
  s.advance(s.cloud.getContext().expiresAt);
  await s.scheduler.check();
  assert.equal(s.suspended, true);
  assert.equal(s.state.activeCalendarId, null);
  assert.deepEqual(s.catalog, []);
  assert.equal(s.cloud.getContext(), null);
  g.release();
  await rejected;
  assert.deepEqual(s.publications, ['supabase']);
});
