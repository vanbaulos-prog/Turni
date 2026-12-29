import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';

function setup() {
  const calls = [];
  const cloud = {
    getContext: () => ({ userId: 'user' }),
    signIn: async () => { calls.push('login'); return { ok: true }; },
    refresh: async () => { calls.push('refresh'); return { ok: true }; },
    signOut: async () => { calls.push('logout'); return { ok: true }; },
    invalidate: () => calls.push('expire')
  };
  const boundary = { busy: false, transition: mode => calls.push('boundary:' + mode),
    applicationContext: { invalidate: () => calls.push('invalidate') } };
  const coordinator = { busy: false };
  const transition = { busy: false, change: async mode => { calls.push('publish:' + mode); return { ok: true }; } };
  const lifecycle = createAuthenticationLifecycle({ cloud, boundary, coordinator, transition,
    suspend: () => calls.push('suspend'), clear: () => calls.push('clear') });
  return { calls, cloud, boundary, coordinator, transition, lifecycle };
}
test('login clears presentation before authentication and publishes cloud only after success', async () => {
  const { lifecycle, calls } = setup();
  assert.equal((await lifecycle.signIn('email', 'password')).ok, true);
  assert.deepEqual(calls, ['suspend','clear','boundary:supabase','invalidate','login','publish:supabase']);
});
test('failed login does not publish or fall back to local', async () => {
  const { lifecycle, cloud, calls } = setup();
  cloud.signIn = async () => ({ ok: false, code: 'unauthorized' });
  assert.equal((await lifecycle.signIn()).code, 'unauthorized');
  assert.equal(calls.some(x => x.startsWith('publish:')), false);
});

test('v79: ordinary restore uses the lifecycle and preserves the persistence result', async () => {
  const f = setup(); f.cloud.restore = async () => { f.calls.push('restore'); return { ok: true, persistence: 'persistent' }; };
  assert.deepEqual(await f.lifecycle.restore(), { ok: true, persistence: 'persistent' });
  assert.deepEqual(f.calls, ['suspend', 'clear', 'boundary:supabase', 'invalidate', 'restore', 'publish:supabase']);
});
test('refresh clears old presentation before publishing renewed context', async () => {
  const { lifecycle, calls } = setup();
  assert.equal((await lifecycle.refresh()).ok, true);
  assert.deepEqual(calls, ['suspend','clear','boundary:supabase','invalidate','refresh','publish:supabase']);
});
test('logout returns explicitly to local even if remote revocation fails', async () => {
  const { lifecycle, cloud, calls } = setup();
  cloud.signOut = async () => ({ ok: false, localCleared: true });
  assert.deepEqual(await lifecycle.signOut(), { ok: true, remoteLogoutOk: false, sessionWarning: 'remote-logout-unconfirmed' });
  assert.equal(calls.at(-1), 'publish:local');
});

test('v79: confirmed server revocation remains distinct from failed local storage removal', async () => {
  const { lifecycle, cloud } = setup();
  cloud.signOut = async () => ({ ok: false, code: 'session-storage-clear-failed', remoteRevoked: true });
  assert.deepEqual(await lifecycle.signOut(), { ok: true, remoteLogoutOk: true, sessionWarning: 'session-storage-clear-failed' });
});
test('expiry clears presentation without fallback', async () => {
  const { lifecycle, calls } = setup();
  assert.equal((await lifecycle.expire()).code, 'session-expired');
  assert.deepEqual(calls, ['suspend','clear','boundary:supabase','invalidate','expire']);
});
test('busy local operations prevent authentication side effects', async () => {
  const { lifecycle, coordinator, calls } = setup();
  coordinator.busy = true;
  assert.equal((await lifecycle.signIn()).code, 'operation-pending');
  assert.deepEqual(calls, []);
});
test('concurrent authentication is rejected until the first settles', async () => {
  const { lifecycle, cloud } = setup();
  let resolve;
  cloud.signIn = () => new Promise(done => { resolve = done; });
  const first = lifecycle.signIn();
  assert.equal((await lifecycle.signOut()).code, 'operation-pending');
  resolve({ ok: true });
  assert.equal((await first).ok, true);
  assert.equal(lifecycle.busy, false);
});

test('logout during refresh rejects late authentication and returns to local', async () => {
  const { lifecycle, cloud, calls } = setup();
  let resolve;
  cloud.refresh = () => new Promise(done => { resolve = done; });
  const renewal = lifecycle.refresh();
  const logout = lifecycle.signOut();
  resolve({ ok: true });
  assert.equal((await renewal).code, 'stale-request');
  assert.equal((await logout).ok, true);
  assert.equal(calls.includes('publish:supabase'), false);
  assert.equal(calls.at(-1), 'publish:local');
});
test('expiry clears presentation while cloud read is pending', async () => {
  const { lifecycle, boundary, calls } = setup();
  boundary.busy = true;
  boundary.applicationContext.getContext = () => null;
  assert.equal((await lifecycle.expire()).code, 'session-expired');
  assert.deepEqual(calls, ['expire','invalidate','suspend','clear']);
});
test('expiry cannot interrupt pending local operation', async () => {
  const { lifecycle, boundary, calls } = setup();
  boundary.busy = true;
  boundary.applicationContext.getContext = () => ({ backend: 'local' });
  assert.equal((await lifecycle.expire()).code, 'operation-pending');
  assert.deepEqual(calls, []);
});
