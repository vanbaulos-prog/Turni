import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudAuthSession } from '../src/services/cloud-auth-session.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const tokens = (id = A) => ({ access_token: 'access-' + id, refresh_token: 'refresh-' + id, expires_at: Math.floor(Date.now()/1000)+3600, user: { id } });
const create = fetch => createCloudAuthSession({ url: 'https://example.invalid', publishableKey: 'sb_publishable_test', fetch });
const normal = async (url, init) => {
  if (url.includes('/token?')) return json(tokens());
  if (url.includes('/user')) return json({ id: A, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
  if (url.includes('/logout')) return new Response(null, { status: 204 });
  assert.fail('Unexpected request: ' + url);
};
test('login verifies identity and exposes current context without tokens', async () => {
  const auth = create(normal);
  assert.equal(auth.getContext(), null);
  const result = await auth.signIn('a@example.invalid', 'password');
  assert.equal(result.ok, true);
  assert.equal(result.context.userId, A);
  assert.equal(auth.isCurrent(result.context), true);
  assert.deepEqual(Object.keys(result.context).sort(), ['expiresAt','generation','userId']);
  assert.equal(auth.getVerifiedAccess().accessToken, 'access-' + A);
});

test('v78: a fresh page/session instance does not restore credentials or refresh the old instance', async () => {
  const first = create(normal);
  assert.equal((await first.signIn('a@example.invalid', 'password')).ok, true);
  let requests = 0;
  const afterReload = create(async () => { requests++; assert.fail('No implicit Auth request on startup'); });
  assert.equal(afterReload.getContext(), null); assert.equal(afterReload.getVerifiedAccess(), null);
  assert.equal((await afterReload.refresh()).code, 'session-required'); assert.equal(requests, 0);
  assert.notEqual(first.getContext(), null, 'Creating a fresh instance does not revoke the existing server session');
});
test('rejects mismatched identity and unauthenticated role', async () => {
  for (const user of [{ id: B, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' }, { id: A, role: 'anon' }]) {
    const auth = create(async url => url.includes('/token?') ? json(tokens()) : json(user));
    assert.equal((await auth.signIn('a@example.invalid','password')).code, 'session-invalid');
    assert.equal(auth.getVerifiedAccess(), null);
  }
});
test('rejects expired or incomplete token responses', async () => {
  for (const data of [{ ...tokens(), expires_at: 1 }, { ...tokens(), refresh_token: '' }]) {
    const auth = create(async url => { assert.ok(url.includes('/token?')); return json(data); });
    assert.equal((await auth.signIn('a@example.invalid','password')).code, 'invalid-response');
    assert.equal(auth.getContext(), null);
  }
});
test('concurrent refresh shares one request and invalidates old context', async () => {
  let count = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const auth = create(async (url, init) => {
    if (url.includes('grant_type=refresh_token')) { count++; await gate; return json(tokens()); }
    return normal(url, init);
  });
  const login = await auth.signIn('a@example.invalid','password');
  const first = auth.refresh();
  const second = auth.refresh();
  assert.equal(first, second);
  assert.equal(auth.isCurrent(login.context), false);
  assert.equal(auth.getVerifiedAccess(), null);
  release();
  const result = await first;
  assert.equal(result.ok, true);
  assert.equal(count, 1);
  assert.equal(auth.isCurrent(result.context), true);
});
test('refresh cannot change verified user', async () => {
  let refreshing = false;
  const auth = create(async (url, init) => {
    if (url.includes('grant_type=refresh_token')) { refreshing = true; return json(tokens(B)); }
    if (refreshing && url.includes('/user')) return json({ id: B, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
    return normal(url, init);
  });
  assert.equal((await auth.signIn('a@example.invalid','password')).ok, true);
  assert.equal((await auth.refresh()).code, 'session-invalid');
  assert.equal(auth.getContext(), null);
});
test('logout clears local session even when remote revocation fails', async () => {
  const auth = create(async (url, init) => url.includes('/logout') ? json({}, 503) : normal(url, init));
  const login = await auth.signIn('a@example.invalid','password');
  const result = await auth.signOut();
  assert.equal(result.ok, false);
  assert.equal(result.localCleared, true);
  assert.equal(result.remoteRevoked, false);
  assert.equal(auth.isCurrent(login.context), false);
  assert.equal(auth.getVerifiedAccess(), null);
});
test('late login cannot restore session after logout', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const auth = create(async (url, init) => { if (url.includes('/token?')) await gate; return normal(url, init); });
  const pending = auth.signIn('a@example.invalid','password');
  await auth.signOut();
  release();
  assert.equal((await pending).code, 'stale-request');
  assert.equal(auth.getContext(), null);
});
test('late account A login cannot replace account B', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const auth = create(async (url, init) => {
    if (url.includes('/token?')) {
      const { email } = JSON.parse(init.body);
      if (email.startsWith('a@')) { await gate; return json(tokens(A)); }
      return json(tokens(B));
    }
    return json({ id: init.headers.Authorization.endsWith(B) ? B : A, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
  });
  const first = auth.signIn('a@example.invalid','password');
  const second = await auth.signIn('b@example.invalid','password');
  release();
  assert.equal((await first).code, 'stale-request');
  assert.equal(second.ok, true);
  assert.equal(auth.getContext().userId, B);
  assert.equal(auth.isCurrent(second.context), true);
});
test('refresh without session is rejected', async () => {
  const auth = create(async () => assert.fail('Unexpected network request'));
  assert.equal((await auth.refresh()).code, 'session-required');
});

test('login rejects missing, null or invalid email confirmation from verified user', async () => {
  for (const confirmation of [undefined, null, '', 'invalid']) {
    const auth = create(async url => url.includes('/token?') ? json({...tokens(), user: {id:A, email_confirmed_at:'2026-01-01T00:00:00Z'}}) : json({id:A, role:'authenticated', email_confirmed_at:confirmation}));
    assert.equal((await auth.signIn('a@example.invalid','password')).code, 'email-unconfirmed');
    assert.equal(auth.getVerifiedAccess(), null);
  }
});
test('refresh rejects loss of email confirmation', async () => {
  let refreshed = false;
  const auth = create(async (url, init) => {
    if (url.includes('grant_type=refresh_token')) { refreshed = true; return json(tokens()); }
    if (refreshed && url.includes('/user')) return json({id:A, role:'authenticated', email_confirmed_at:null});
    return normal(url, init);
  });
  assert.equal((await auth.signIn('a@example.invalid','password')).ok, true);
  assert.equal((await auth.refresh()).code, 'email-unconfirmed');
  assert.equal(auth.getContext(), null);
  assert.equal((await auth.refresh()).code, 'session-required');
});
