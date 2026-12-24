import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudReadAdapter } from '../src/services/cloud-read-adapter.js';

const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const first = '10000000-0000-4000-8000-000000000001';
const second = '10000000-0000-4000-8000-000000000002';
const calendar = (id = first, ownerId = owner, role = 'owner') => ({
  id, name: 'Lavoro', ownerId, ownerDisplayName: 'Mario', role, revision: 7
});
const snapshot = () => ({
  calendar: { id: first, name: 'Lavoro', originId: '20000000-0000-4000-8000-000000000001', revision: 7 },
  revision: 7,
  shiftTypes: [{ id: 'N', code: 'N', description: 'Notte', color: '#123456', archived: true }],
  shifts: { '2026-12-31': [{ id: 'night', typeId: 'N', kind: 'timed', startTime: '22:00', endTime: '06:00', endDate: '2027-01-01' }] }
});
const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function setup(rpc = async path => response(path.endsWith('read_calendar_catalog') ? [calendar()] : snapshot()), timeoutMs = 1000) {
  const calls = [];
  const adapter = createCloudReadAdapter({
    url: 'https://project.example', publishableKey: 'sb_publishable_test', timeoutMs,
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith('/auth/v1/user')) {
        const id = options.headers.Authorization === 'Bearer owner-token' ? owner : other;
        return response({ id, role: 'authenticated' });
      }
      return rpc(url, options);
    }
  });
  return { adapter, calls };
}
const signIn = adapter => adapter.setSession({ userId: owner, accessToken: 'owner-token' });

test('isolated adapter requires a verified session and exposes only reads and lifecycle methods', async () => {
  const { adapter, calls } = setup();
  assert.equal((await adapter.listCalendars()).code, 'session-required');
  assert.equal((await adapter.loadCalendarState(first)).code, 'session-required');
  assert.equal(calls.length, 0);
  assert.equal(adapter.saveCalendarState, undefined);
  assert.equal(adapter.createCalendar, undefined);
  assert.equal(adapter.importCalendarSnapshots, undefined);
  assert.doesNotMatch(readFileSync(new URL('../src/services/persistence.js', import.meta.url), 'utf8'), /cloud-read-adapter/);
  assert.doesNotMatch(readFileSync(new URL('../src/app.js', import.meta.url), 'utf8'), /cloud-read-adapter/);
  // The integrated provider requires the static adapter module in the offline shell.
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /['"]\.\/src\/services\/cloud-read-adapter\.js['"]/);
});

test('catalog retains distinct calendar and owner IDs for matching names and display names', async () => {
  const data = [calendar(), calendar(second, other, 'viewer')];
  const { adapter, calls } = setup(async () => response(data));
  assert.equal((await signIn(adapter)).ok, true);
  const result = await adapter.listCalendars();
  assert.deepEqual(result.data, data);
  assert.equal(result.context.userId, owner);
  assert.equal(adapter.isCurrent(result), true);
  assert.equal(new Set(result.data.map(item => item.ownerId)).size, 2);
  assert.equal(new Set(result.data.map(item => item.id)).size, 2);
  assert.equal(calls[1].options.cache, 'no-store');
  assert.equal(calls[1].options.credentials, 'omit');
  assert.equal(calls[1].options.redirect, 'error');
});

test('snapshot keeps the local snapshot shape, historical types and night rollover', async () => {
  const { adapter } = setup();
  await signIn(adapter);
  const result = await adapter.loadCalendarState(first);
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, snapshot());
  assert.equal(adapter.isCurrent(result), true);
});

test('missing or inaccessible calendar is explicit null and empty catalog is successful', async () => {
  const { adapter } = setup(async path => response(path.endsWith('read_calendar_catalog') ? [] : null));
  await signIn(adapter);
  assert.deepEqual((await adapter.listCalendars()).data, []);
  const missing = await adapter.loadCalendarState(first);
  assert.equal(missing.ok, true);
  assert.equal(missing.data, null);
});

test('a missing owner profile remains an explicit null name', async () => {
  const { adapter } = setup(async () => response([{ ...calendar(), ownerDisplayName: null }]));
  await signIn(adapter);
  assert.equal((await adapter.listCalendars()).data[0].ownerDisplayName, null);
});

test('invalid calendar ID makes no snapshot request', async () => {
  const { adapter, calls } = setup();
  await signIn(adapter);
  assert.equal((await adapter.loadCalendarState('../calendars')).code, 'invalid-calendar-id');
  assert.equal(calls.length, 1);
});

for (const data of [[calendar(), calendar()], [{ ...calendar(), revision: -1 }],
  [{ ...calendar(), role: 'admin' }], [{ ...calendar(), role: 'viewer' }], [{ ...calendar(), ownerDisplayName: undefined }]]) {
  test('malformed catalog rejects the entire response', async () => {
    const { adapter } = setup(async () => response(data));
    await signIn(adapter);
    const result = await adapter.listCalendars();
    assert.equal(result.code, 'invalid-response');
    assert.equal('data' in result, false);
  });
}

for (const change of [data => { data.calendar.id = second; }, data => { data.revision = 8; },
  data => { data.shifts['2026-12-31'][0].typeId = 'missing'; },
  data => { data.shifts['2026-12-31'].push({ ...data.shifts['2026-12-31'][0] }); }]) {
  test('malformed snapshot rejects without publishing data', async () => {
    const data = snapshot();
    change(data);
    const { adapter } = setup(async () => response(data));
    await signIn(adapter);
    assert.equal((await adapter.loadCalendarState(first)).code, 'invalid-response');
  });
}

for (const [status, code, retryable] of [[401, 'session-invalid', false], [403, 'forbidden', false],
  [400, 'request-failed', false], [429, 'request-failed', true], [503, 'request-failed', true]]) {
  test(`HTTP ${status} maps to a safe contract error`, async () => {
    const { adapter } = setup(async () => response({ details: 'must not escape' }, status));
    await signIn(adapter);
    const result = await adapter.listCalendars();
    assert.deepEqual(result, { ok: false, backend: 'supabase', code, retryable });
    assert.equal(adapter.getContext() === null, status === 401);
  });
}

test('network failures and invalid JSON do not expose raw errors or response bodies', async () => {
  for (const rpc of [async () => { throw new Error('private transport details'); },
    async () => ({ status: 200, ok: true, json: async () => { throw new Error('private response'); } })]) {
    const { adapter } = setup(rpc);
    await signIn(adapter);
    const result = await adapter.listCalendars();
    assert.equal(result.ok, false);
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});

test('timeout aborts transport and returns a retryable network failure', async () => {
  const { adapter } = setup(async (_path, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }), 10);
  await signIn(adapter);
  assert.deepEqual(await adapter.listCalendars(), { ok: false, backend: 'supabase', code: 'network-error', retryable: true });
});

test('account switch discards an old response even if transport ignores abort', async () => {
  const started = deferred();
  const held = deferred();
  const { adapter } = setup(async () => { started.resolve(); return held.promise; });
  await signIn(adapter);
  const reading = adapter.listCalendars();
  await started.promise;
  await adapter.setSession({ userId: other, accessToken: 'other-token' });
  held.resolve(response([calendar()]));
  const result = await reading;
  assert.deepEqual(result, { ok: false, backend: 'supabase', code: 'stale-request', retryable: false });
  assert.equal(adapter.getContext().userId, other);
});

test('timeout cannot accept a delayed body even if transport ignores cancellation', async () => {
  const { adapter } = setup(async () => ({ status: 200, ok: true, json: async () => {
    await new Promise(resolve => setTimeout(resolve, 25));
    return [calendar()];
  } }), 10);
  await signIn(adapter);
  assert.equal((await adapter.listCalendars()).code, 'network-error');
});

test('a body transport failure is retryable and does not invalidate the session', async () => {
  const { adapter } = setup(async () => ({ status: 200, ok: true,
    json: async () => { throw new TypeError('private body transport details'); } }));
  await signIn(adapter);
  assert.deepEqual(await adapter.listCalendars(), {
    ok: false, backend: 'supabase', code: 'network-error', retryable: true
  });
  assert.equal(adapter.getContext().userId, owner);
});

test('account switch while response JSON is pending discards old body data', async () => {
  const started = deferred();
  const held = deferred();
  const { adapter } = setup(async () => ({ status: 200, ok: true, json: () => { started.resolve(); return held.promise; } }));
  await signIn(adapter);
  const reading = adapter.loadCalendarState(first);
  await started.promise;
  await adapter.setSession({ accessToken: 'other-token' });
  held.resolve(snapshot());
  assert.equal((await reading).code, 'stale-request');
});

test('A to B to A never revives a previous request or previously settled result', async () => {
  const held = deferred();
  let pending = false;
  const { adapter } = setup(async () => pending ? held.promise : response([calendar()]));
  await signIn(adapter);
  const old = await adapter.listCalendars();
  pending = true;
  const reading = adapter.listCalendars();
  await adapter.setSession({ accessToken: 'other-token' });
  await signIn(adapter);
  held.resolve(response([calendar()]));
  assert.equal((await reading).code, 'stale-request');
  assert.equal(adapter.isCurrent(old), false);
});

test('latest catalog request wins while snapshot and catalog remain independent', async () => {
  const held = deferred();
  let catalogCalls = 0;
  const { adapter } = setup(async path => {
    if (path.endsWith('read_calendar_snapshot')) return response(snapshot());
    return ++catalogCalls === 1 ? held.promise : response([calendar()]);
  });
  await signIn(adapter);
  const firstRead = adapter.listCalendars();
  const latest = await adapter.listCalendars();
  const state = await adapter.loadCalendarState(first);
  held.resolve(response([calendar()]));
  assert.equal((await firstRead).code, 'stale-request');
  assert.equal(latest.ok, true);
  assert.equal(state.ok, true);
});

test('logout and explicit revocation invalidation cancel pending work', async () => {
  for (const logout of [true, false]) {
    const held = deferred();
    const { adapter } = setup(async () => held.promise);
    await signIn(adapter);
    const reading = adapter.loadCalendarState(first);
    if (logout) await adapter.setSession(null);
    else adapter.invalidate();
    held.resolve(response(snapshot()));
    assert.equal((await reading).code, 'stale-request');
    assert.equal(adapter.getContext() === null, logout);
  }
});

test('racing session verification cannot restore an older identity', async () => {
  const held = deferred();
  const adapter = createCloudReadAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    fetch: async (_url, options) => options.headers.Authorization === 'Bearer old-token'
      ? held.promise : response({ id: other, role: 'authenticated' }) });
  const old = adapter.setSession({ accessToken: 'old-token' });
  const latest = await adapter.setSession({ accessToken: 'new-token' });
  held.resolve(response({ id: owner, role: 'authenticated' }));
  assert.equal((await old).code, 'stale-request');
  assert.equal(adapter.isCurrent(latest), true);
  assert.equal(adapter.getContext().userId, other);
});

test('session input is captured before asynchronous verification', async () => {
  const held = deferred();
  const calls = [];
  const adapter = createCloudReadAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    fetch: async (url, options) => { calls.push(options.headers.Authorization);
      return url.endsWith('/user') ? held.promise : response([calendar()]); } });
  const supplied = { accessToken: 'owner-token', userId: owner };
  const signingIn = adapter.setSession(supplied);
  supplied.accessToken = 'changed-token';
  supplied.userId = other;
  assert.equal((await adapter.listCalendars()).code, 'session-pending');
  held.resolve(response({ id: owner, role: 'authenticated' }));
  await signingIn;
  assert.equal((await adapter.listCalendars()).ok, true);
  assert.equal(calls[1], 'Bearer owner-token');
});

test('a mismatched identity or privileged Auth role cannot activate a session', async () => {
  const { adapter } = setup();
  assert.equal((await adapter.setSession({ accessToken: 'owner-token', userId: other })).code, 'session-invalid');
  const privileged = createCloudReadAdapter({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    fetch: async () => response({ id: owner, role: 'service_role' }) });
  assert.equal((await privileged.setSession({ accessToken: 'test-token' })).code, 'session-invalid');
  assert.equal(privileged.getContext(), null);
});

test('secret keys and insecure endpoint configuration are rejected', () => {
  assert.throws(() => createCloudReadAdapter({ url: 'https://project.example', publishableKey: 'sb_secret_placeholder' }), TypeError);
  assert.throws(() => createCloudReadAdapter({ url: 'http://project.example', publishableKey: 'sb_publishable_test' }), TypeError);
  assert.throws(() => createCloudReadAdapter({ url: 'https://project.example/path', publishableKey: 'sb_publishable_test' }), TypeError);
});
