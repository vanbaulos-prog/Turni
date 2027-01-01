import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSessionProvider } from '../src/services/cloud-session-provider.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const tokens = id => ({ access_token: 'access-'+id, refresh_token: 'refresh-'+id, expires_at: Math.floor(Date.now()/1000)+3600, user: { id } });
const normal = async (url, init) => {
  if (url.includes('/token?')) {
    const body = JSON.parse(init.body);
    return json(tokens(body.email?.startsWith('b@') || body.refresh_token?.endsWith(B) ? B : A));
  }
  if (url.includes('/user')) return json({ id: init.headers.Authorization.endsWith(B) ? B : A, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
  if (url.includes('/logout')) return new Response(null, { status: 204 });
  if (url.includes('read_calendar_catalog')) return json([]);
  if (url.includes('read_calendar_snapshot')) return json(null);
  assert.fail('Unexpected request: '+url);
};
const create = (fetch = normal) => createCloudSessionProvider({ url: 'https://example.invalid', publishableKey: 'sb_publishable_test', fetch });
const login = (provider, account = 'a') => provider.signIn(account+'@example.invalid','password');

test('v91: ordinary verified session reads and completes migration 016 profile without another Auth session', async () => {
  const calls = [];
  const provider = createCloudSessionProvider({ url: 'https://example.invalid', publishableKey: 'sb_publishable_test', profileEnabled: true,
    fetch: async (url, init) => {
      calls.push({ url, method: init.method });
      if (url.includes('/rest/v1/rpc/read_my_profile') || url.includes('/rest/v1/rpc/complete_my_profile')) {
        assert.equal(init.headers.Authorization, 'Bearer access-' + A);
        return json({ user_id: A, first_name: 'Synthetic', last_name: 'Private', display_name: 'Public', complete: true });
      }
      return normal(url, init);
    } });
  await login(provider); const context = provider.getContext();
  const read = await provider.readProfile(); assert.equal(read.ok, true); assert.equal(provider.isCurrent(read), true);
  const saved = await provider.saveProfile({ first_name: 'Synthetic', last_name: 'Private', display_name: 'Public' });
  assert.equal(saved.ok, true); assert.deepEqual(provider.getContext(), context);
  assert.equal(calls.filter(call => call.url.includes('grant_type=password')).length, 1);
  await provider.signOut(); assert.equal((await provider.readProfile()).code, 'session-required');
});
test('reads require a verified session', async () => {
  const provider = create(async () => assert.fail('Unexpected network request'));
  assert.equal((await provider.listCalendars()).code, 'session-required');
  assert.equal((await provider.loadCalendarState(C)).code, 'session-required');
});
test('verified login enables catalog and snapshot reads', async () => {
  const provider = create();
  const result = await login(provider);
  assert.equal(result.ok, true);
  assert.equal(result.context.userId, A);
  assert.equal(provider.isCurrent(result), true);
  const catalog = await provider.listCalendars();
  assert.equal(catalog.ok, true);
  assert.deepEqual(catalog.data, []);
  assert.equal(provider.isCurrent(catalog), true);
  const snapshot = await provider.loadCalendarState(C);
  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.data, null);
  assert.equal(provider.isCurrent(snapshot), true);
});
test('failed reader verification does not enable reads', async () => {
  let checks = 0;
  const provider = create(async (url, init) => {
    if (url.includes('/user') && ++checks === 2) return json({},401);
    return normal(url, init);
  });
  assert.equal((await login(provider)).ok, false);
  assert.equal(provider.getContext(), null);
  assert.equal((await provider.listCalendars()).code, 'session-required');
});
test('refresh is shared and invalidates previously published context', async () => {
  let count = 0;
  const provider = create(async (url, init) => {
    if (url.includes('grant_type=refresh_token')) count++;
    return normal(url, init);
  });
  assert.equal((await login(provider)).ok, true);
  const old = await provider.listCalendars();
  const first = provider.refresh();
  const second = provider.refresh();
  assert.equal(first, second);
  assert.equal(provider.isCurrent(old), false);
  assert.equal((await first).ok, true);
  assert.equal(count, 1);
  assert.equal(provider.isCurrent(await provider.listCalendars()), true);
});
test('late catalog from account A cannot be published under B', async () => {
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  const provider = create(async (url, init) => {
    if (url.includes('read_calendar_catalog') && init.headers.Authorization.endsWith(A)) { entered(); await gate; }
    return normal(url, init);
  });
  assert.equal((await login(provider)).ok, true);
  const pending = provider.listCalendars();
  await started;
  assert.equal((await login(provider,'b')).ok, true);
  release();
  assert.equal((await pending).code, 'stale-request');
  assert.equal(provider.getContext().userId, B);
  assert.equal(provider.isCurrent(await provider.listCalendars()), true);
});
test('logout invalidates published results and disables reads', async () => {
  const provider = create();
  assert.equal((await login(provider)).ok, true);
  const old = await provider.listCalendars();
  assert.equal((await provider.signOut()).ok, true);
  assert.equal(provider.isCurrent(old), false);
  assert.equal(provider.getContext(), null);
  assert.equal((await provider.listCalendars()).code, 'session-required');
});
test('explicit invalidation clears both session and reader', async () => {
  const provider = create();
  const result = await login(provider);
  assert.equal(result.ok, true);
  provider.invalidate();
  assert.equal(provider.isCurrent(result), false);
  assert.equal(provider.getContext(), null);
  assert.equal((await provider.refresh()).code, 'session-required');
});
