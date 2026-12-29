import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudAuthTransport } from '../src/services/cloud-auth-transport.js';
import { createCloudAuthSession } from '../src/services/cloud-auth-session.js';

const config = { url: 'https://example.invalid', publishableKey: 'sb_publishable_test' };
const A = '11111111-1111-4111-8111-111111111111';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const tokens = () => ({ access_token: 'access-A', refresh_token: 'refresh-A', expires_at: Math.floor(Date.now()/1000)+3600, user: { id: A } });
const user = () => json({ id: A, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
const bounded = async promise => {
  let timer;
  try {
    return await Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve({ code: 'test-deadline' }), 250); })]);
  } finally { clearTimeout(timer); }
};

test('timeout settles even when fetch ignores AbortSignal', async () => {
  const auth = createCloudAuthTransport({ ...config, timeoutMs: 15, fetch: () => new Promise(() => {}) });
  assert.deepEqual(await bounded(auth.getUser('access-A')), { ok: false, code: 'network-error', retryable: true });
});

test('external cancellation settles even when fetch ignores AbortSignal', async () => {
  const auth = createCloudAuthTransport({ ...config, timeoutMs: 1000, fetch: () => new Promise(() => {}) });
  const controller = new AbortController();
  const pending = auth.getUser('access-A', controller.signal);
  controller.abort();
  assert.deepEqual(await bounded(pending), { ok: false, code: 'aborted', retryable: false });
});

test('timeout also bounds response body parsing', async () => {
  const auth = createCloudAuthTransport({ ...config, timeoutMs: 15, fetch: async () => ({ ok: true, json: () => new Promise(() => {}) }) });
  assert.deepEqual(await bounded(auth.getUser('access-A')), { ok: false, code: 'network-error', retryable: true });
});

test('logout during pending refresh attempts remote revocation and rejects late result', async () => {
  let release;
  let revocations = 0;
  let resolveLate;
  const lateRevoked = new Promise(resolve => { resolveLate = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const auth = createCloudAuthSession({ ...config, fetch: async (url, init) => {
    if (url.includes('grant_type=refresh_token')) { await gate; return json({ ...tokens(), access_token: 'access-late' }); }
    if (url.includes('/token?')) return json(tokens());
    if (url.includes('/user')) return user();
    if (url.includes('/logout')) {
      revocations++;
      assert.equal(init.headers.Authorization, revocations === 1 ? 'Bearer access-A' : 'Bearer access-late');
      if (revocations === 2) resolveLate();
      return new Response(null, { status: 204 });
    }
    assert.fail('Unexpected request');
  } });
  assert.equal((await auth.signIn('a@example.invalid','password')).ok, true);
  const pending = auth.refresh();
  let logout;
  try { logout = await auth.signOut(); } finally { release(); }
  assert.equal((await pending).code, 'stale-request');
  assert.equal(auth.getContext(), null);
  await lateRevoked;
  assert.equal(revocations, 2, 'The late rotated credential is revoked as well as the original session');
  assert.equal(logout.remoteRevoked, true);
});

test('transient refresh failure permits explicit retry without another login', async () => {
  let attempts = 0;
  const auth = createCloudAuthSession({ ...config, fetch: async url => {
    if (url.includes('grant_type=refresh_token')) {
      attempts++;
      return attempts === 1 ? json({},503) : json(tokens());
    }
    if (url.includes('/token?')) return json(tokens());
    if (url.includes('/user')) return user();
    assert.fail('Unexpected request');
  } });
  assert.equal((await auth.signIn('a@example.invalid','password')).ok, true);
  const failed = await auth.refresh();
  assert.equal(failed.ok, false);
  assert.equal(failed.retryable, true);
  assert.equal((await auth.refresh()).ok, true);
  assert.equal(attempts, 2);
});

test('expired session does not expose a current context', async () => {
  const originalNow = Date.now;
  const now = originalNow();
  try {
    Date.now = () => now;
    const auth = createCloudAuthSession({ ...config, fetch: async url => url.includes('/token?') ? json(tokens()) : user() });
    const login = await auth.signIn('a@example.invalid','password');
    assert.equal(login.ok, true);
    Date.now = () => login.context.expiresAt + 1;
    assert.equal(auth.isCurrent(login.context), false);
    assert.equal(auth.getVerifiedAccess(), null);
    assert.equal(auth.getContext(), null);
  } finally { Date.now = originalNow; }
});
