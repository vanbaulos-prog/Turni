import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSessionProvider } from '../src/services/cloud-session-provider.js';

const A = '11111111-1111-4111-8111-111111111111';
const config = { url: 'https://example.invalid', publishableKey: 'sb_publishable_test' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const tokens = () => ({ access_token: 'access-A', refresh_token: 'refresh-A', expires_at: Math.floor(Date.now()/1000)+3600, user: { id: A } });

test('refresh during login does not invalidate the pending login', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const provider = createCloudSessionProvider({ ...config, fetch: async url => {
    if (url.includes('grant_type=password')) { await gate; return json(tokens()); }
    if (url.includes('/user')) return json({ id: A, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
    if (url.includes('read_calendar_catalog')) return json([]);
    assert.fail('Unexpected request');
  } });
  const login = provider.signIn('a@example.invalid', 'password');
  try {
    assert.deepEqual(await provider.refresh(), { ok: false, backend: 'supabase', code: 'session-pending', retryable: false });
  } finally { release(); }
  assert.equal((await login).ok, true);
  assert.equal((await provider.listCalendars()).ok, true);
});

test('provider normalizes login and refresh errors', async () => {
  const provider = createCloudSessionProvider({ ...config, fetch: async () => json({}, 401) });
  assert.deepEqual(await provider.signIn('a@example.invalid','password'), { ok: false, backend: 'supabase', code: 'unauthorized', retryable: false });
  assert.deepEqual(await provider.refresh(), { ok: false, backend: 'supabase', code: 'session-required', retryable: false });
});
