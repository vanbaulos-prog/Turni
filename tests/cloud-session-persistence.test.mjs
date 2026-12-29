import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudSessionStorage } from '../src/services/cloud-session-storage.js';
import { createCloudAuthSession } from '../src/services/cloud-auth-session.js';
import { createCloudSessionProvider } from '../src/services/cloud-session-provider.js';

const origin = 'https://turni-cloud-dev.pages.dev';
const projectUrl = 'https://duksuhxqrdbzqojnbjku.supabase.co';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const reply = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function environment() {
  const values = new Map(), listeners = new Set(), calls = [], refreshes = new Map(), access = new Map();
  let serial = 0, stamp = 0, tail = Promise.resolve(), blockWrite = false, blockAll = false, before = async () => {};
  const storage = {
    getItem: key => { if (blockAll) throw new Error('Unavailable'); return values.get(key) ?? null; },
    setItem: (key, value) => { if (blockWrite || blockAll) throw new Error('Unavailable'); values.set(key, value); },
    removeItem: key => { if (blockAll) throw new Error('Unavailable'); values.delete(key); }
  };
  const locks = { request: (_key, _options, work) => {
    const result = tail.then(work); tail = result.catch(() => {}); return result;
  } };
  const events = { addEventListener: (_name, listener) => listeners.add(listener), removeEventListener: (_name, listener) => listeners.delete(listener) };
  const store = (extra = {}) => createCloudSessionStorage({ origin, projectUrl, getStorage: () => storage,
    locks, events, nonce: () => 'stamp-' + ++stamp, ...extra });
  function tokens(id) {
    const suffix = ++serial, a = 'synthetic-access-' + suffix, r = 'synthetic-refresh-' + suffix;
    access.set(a, id); refreshes.set(r, id);
    return { access_token: a, refresh_token: r, user: { id }, expires_at: Math.floor(Date.now() / 1000) + 3600 };
  }
  const fetch = async (url, init) => {
    const path = new URL(url).pathname, body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, body }); await before(path, init);
    if (url.includes('grant_type=password')) return reply(tokens(body.email.startsWith('b@') ? B : A));
    if (url.includes('grant_type=refresh_token')) {
      const id = refreshes.get(body.refresh_token);
      if (!id) return reply({}, 401);
      refreshes.delete(body.refresh_token); return reply(tokens(id));
    }
    const token = init.headers.Authorization?.slice(7), id = access.get(token);
    if (path.endsWith('/logout')) {
      if (!id) return reply({}, 401);
      for (const [r, user] of refreshes) if (user === id) refreshes.delete(r);
      return reply(null, 204);
    }
    if (path.endsWith('/user')) return id ? reply({ id, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' }) : reply({}, 401);
    if (path.endsWith('/read_calendar_catalog')) return reply([]);
    assert.fail('Unexpected synthetic endpoint');
  };
  const auth = (sessionStore = store()) => createCloudAuthSession({ url: projectUrl, publishableKey: 'sb_publishable_test', fetch, sessionStore });
  const provider = () => createCloudSessionProvider({ url: projectUrl, publishableKey: 'sb_publishable_test', fetch, sessionStore: store() });
  return { values, storage, calls, refreshes, access, store, auth, provider,
    setBefore: hook => { before = hook; }, blockWrites: () => { blockWrite = true; }, blockAll: () => { blockAll = true; },
    unblock: () => { blockWrite = false; blockAll = false; },
    emit: () => { const key = [...values.keys()][0]; for (const listener of listeners) listener({ key }); } };
}
const login = (auth, user = 'a') => auth.signIn(user + '@example.invalid', 'synthetic-password-never-stored');

test('v79: reload restores only after server rotation and identity verification; password/operations are not stored', async () => {
  const e = environment(), first = e.auth(); assert.equal((await login(first)).persistence, 'persistent');
  const saved = e.store().read(); assert.equal(saved.session.userId, A);
  assert.deepEqual(Object.keys(saved.session).sort(), ['accessToken', 'expiresAt', 'refreshToken', 'userId']);
  assert.equal([...e.values.values()].some(value => value.includes('synthetic-password-never-stored')), false);
  const fresh = e.auth(); assert.equal(fresh.getContext(), null);
  assert.equal(fresh.hasStoredSession(), true); assert.equal((await fresh.restore()).ok, true);
  assert.equal(fresh.getContext().userId, A); assert.notEqual(e.store().read().session.refreshToken, saved.session.refreshToken);
  assert.equal(e.calls.filter(call => call.body?.refresh_token === saved.session.refreshToken).length, 1);
  assert.equal(e.calls.at(-1).path.endsWith('/user'), true);
});

test('v79: expired cached access still restores via refresh; revoked refresh is cleared without identity publication', async () => {
  const e = environment(); await login(e.auth());
  const record = e.store().read(); e.store().write(record.version, { ...record.session, expiresAt: 1 });
  const expired = e.auth(); assert.equal((await expired.restore()).ok, true);
  e.refreshes.clear(); const revoked = e.auth(); assert.equal((await revoked.restore()).ok, false);
  assert.equal(revoked.getContext(), null); assert.equal(e.store().read().session, null);
});

test('v79: offline restore publishes nothing and preserves the unconsumed refresh for a later explicit retry', async () => {
  const e = environment(); await login(e.auth()); const saved = e.store().read();
  e.setBefore(async path => { if (path.endsWith('/token')) throw new Error('offline'); });
  const fresh = e.auth(); const result = await fresh.restore();
  assert.equal(result.ok, false); assert.equal(result.retryable, true); assert.equal(fresh.getContext(), null);
  assert.equal(e.store().read().version, saved.version);
  e.setBefore(async () => {}); assert.equal((await fresh.restore()).ok, true);
});

test('v79: rotation followed by failed identity verification cannot retain the already-consumed stored refresh', async () => {
  const e = environment(); await login(e.auth());
  e.setBefore(async path => { if (path.endsWith('/user')) throw new Error('identity unavailable'); });
  const fresh = e.auth(); assert.equal((await fresh.restore()).ok, false);
  assert.equal(fresh.getContext(), null); assert.equal(e.store().read().session, null);
});

test('v79: logout clears persistent credentials, fences other windows and attempts remote revocation', async () => {
  const e = environment(), first = e.auth(), other = e.auth(); await login(first); await other.restore();
  let notifications = 0; const stop = first.observeStoredSession(() => { notifications++; });
  assert.equal((await other.signOut()).remoteRevoked, true); e.emit();
  assert.equal(notifications, 1); assert.equal(first.getContext(), null); assert.equal(first.storedSessionChanged(), true);
  assert.equal(e.store().read().session, null); assert.equal(e.refreshes.size, 0);
  assert.equal((await e.auth().restore()).code, 'session-required'); stop();
});

test('v79: concurrent PWA/browser restores serialize token rotation; same-user rotation does not discard peer context', async () => {
  const e = environment(), browser = e.auth(); await login(browser);
  const pwa = e.auth(), secondTab = e.auth();
  const results = await Promise.all([pwa.restore(), secondTab.restore()]);
  assert.ok(results.every(result => result.ok)); assert.equal(browser.getContext().userId, A);
  assert.equal(browser.storedSessionChanged(), false);
  const used = e.calls.filter(call => call.body?.refresh_token).map(call => call.body.refresh_token);
  assert.equal(new Set(used).size, used.length, 'No consumed refresh is reused by another context');
  assert.equal((await browser.refresh()).ok, true);
});

test('v79: account replacement invalidates the old account without installing its data in the new context', async () => {
  const e = environment(), a = e.auth(), b = e.auth(); await login(a);
  assert.equal((await login(b, 'b')).ok, true); assert.equal(a.getContext(), null);
  assert.equal(e.store().read().session.userId, B); assert.equal((await e.auth().restore()).context.userId, B);
  a.invalidate(); assert.equal(e.store().read().session.userId, B, 'Stale invalidation cannot erase the new account');
});

test('v79: a new explicit login of the same user is not mistaken for a peer token rotation', async () => {
  const e = environment(), old = e.auth(), fresh = e.auth(); await login(old); await login(fresh);
  assert.equal(old.getContext(), null); assert.equal(old.storedSessionChanged(), true);
  assert.equal(fresh.getContext().userId, A);
});

test('v79: logout during restoration rejects late credentials and cannot recreate the cleared record', async () => {
  const e = environment(); await login(e.auth()); const fresh = e.auth();
  const entered = deferred(), release = deferred();
  e.setBefore(async path => { if (path.endsWith('/user')) { entered.resolve(); await release.promise; } });
  const restoring = fresh.restore(); await entered.promise;
  assert.equal((await fresh.signOut()).ok, true); release.resolve(); await restoring;
  assert.equal(fresh.getContext(), null); assert.equal(e.store().read().session, null);
});

test('v79: another account wins over an older restore response still waiting for identity', async () => {
  const e = environment(); await login(e.auth());
  const old = e.auth(), next = e.auth(), entered = deferred(), release = deferred(); let gate = true;
  e.setBefore(async path => { if (gate && path.endsWith('/user')) { gate = false; entered.resolve(); await release.promise; } });
  const restoring = old.restore(); await entered.promise;
  const switching = login(next, 'b'); release.resolve();
  assert.equal((await restoring).ok, false); assert.equal((await switching).ok, true);
  assert.equal(old.getContext(), null); assert.equal(next.getContext().userId, B); assert.equal(e.store().read().session.userId, B);
});

test('v79: older queued login cannot overwrite a newer account intent', async () => {
  const e = environment(), entered = deferred(), release = deferred();
  const holding = e.store().run(async () => { entered.resolve(); await release.promise; }); await entered.promise;
  const first = e.auth(), second = e.auth(); const old = login(first), next = login(second, 'b');
  release.resolve(); await holding;
  assert.equal((await old).code, 'stale-request'); assert.equal((await next).ok, true);
  assert.equal(first.getContext(), null); assert.equal(e.store().read().session.userId, B);
  assert.equal(e.calls.filter(call => call.body?.email === 'a@example.invalid').length, 0);
});

test('v79: logout intent interleaved at the storage write cannot resurrect credentials', async () => {
  const e = environment(), set = e.storage.setItem;
  e.storage.setItem = (key, value) => {
    if (key.endsWith(':v1') && JSON.parse(value).session !== null) set(key + ':intent', 'interleaved-logout');
    set(key, value);
  };
  const auth = e.auth(); assert.equal((await login(auth)).code, 'stale-request');
  assert.equal(auth.getContext(), null); assert.equal(e.store().read().session, null);
});

test('v79: offline logout is locally final but does not claim remote revocation', async () => {
  const e = environment(), auth = e.auth(); await login(auth);
  e.setBefore(async path => { if (path.endsWith('/logout')) throw new Error('offline'); });
  const result = await auth.signOut(); assert.equal(result.remoteRevoked, false); assert.equal(result.localCleared, true);
  assert.equal(auth.getContext(), null); assert.equal(e.store().read().session, null);
  assert.equal((await e.auth().restore()).code, 'session-required');
});

test('v79: expired access at logout rotates solely for remote revocation and never restores the user', async () => {
  const e = environment(), auth = e.auth(); await login(auth);
  e.access.delete(e.store().read().session.accessToken);
  assert.equal((await auth.signOut()).remoteRevoked, true);
  assert.equal(auth.getContext(), null); assert.equal(e.store().read().session, null); assert.equal(e.refreshes.size, 0);
  assert.equal(e.calls.filter(call => call.body?.refresh_token).length, 1);
});

test('v79: a mismatching verified identity cannot be installed from persisted credentials', async () => {
  const e = environment(); await login(e.auth());
  e.setBefore(async (path, init) => { if (path.endsWith('/user')) e.access.set(init.headers.Authorization.slice(7), B); });
  const fresh = e.auth(); assert.equal((await fresh.restore()).code, 'session-invalid');
  assert.equal(fresh.getContext(), null); assert.equal(e.store().read().session, null);
});

test('v79: blocked removal is reported even if remote logout succeeds; old credentials cannot restore after revocation', async () => {
  const e = environment(), auth = e.auth(); await login(auth); e.blockAll();
  const result = await auth.signOut(); assert.equal(result.code, 'session-storage-clear-failed'); assert.equal(result.remoteRevoked, true);
  assert.equal(auth.getContext(), null); e.unblock();
  assert.equal((await e.auth().restore()).ok, false); assert.equal(e.store().read().session, null);
});

test('v79: storage quota falls back to memory only after removing the old credential; fully inaccessible storage fails closed', async () => {
  const e = environment(); e.blockWrites(); const auth = e.auth();
  assert.equal((await login(auth)).persistence, 'memory'); assert.equal(auth.getContext().userId, A);
  assert.equal(e.values.size, 0); assert.equal((await auth.refresh()).ok, true);
  assert.equal((await e.auth().restore()).code, 'session-required');
  const denied = environment(); denied.blockAll(); const blocked = denied.auth();
  assert.equal((await login(blocked)).code, 'session-storage-clear-failed'); assert.equal(blocked.getContext(), null);
  assert.equal(denied.calls.length, 0);
});

test('v79: unsupported locks and other origins never persist credentials', async () => {
  for (const options of [{ locks: null }, { origin: 'http://localhost:3000' }, { origin: 'https://example.github.io' }]) {
    const e = environment(), auth = e.auth(e.store(options));
    assert.equal((await login(auth)).persistence, 'memory');
    assert.equal([...e.values.values()].some(value => value.includes('synthetic-access')), false);
  }
});

test('v79: malformed store and missing PWA storage partition cannot authenticate a fresh instance', async () => {
  const e = environment(); await login(e.auth());
  const key = [...e.values.keys()].find(value => value.endsWith(':v1')); e.values.set(key, '{malformed');
  assert.equal(e.auth().hasStoredSession(), false); assert.equal((await e.auth().restore()).ok, false);
  const isolated = environment(); assert.equal((await isolated.auth().restore()).code, 'session-required');
  assert.equal(isolated.calls.length, 0);
});

test('v79: real provider composes restored Auth with the reader/writer, without reviving old save handles', async () => {
  const e = environment(), first = e.provider(); assert.equal((await login(first)).ok, true);
  const fresh = e.provider(); assert.equal(fresh.getContext(), null);
  assert.equal((await fresh.restore()).ok, true); assert.equal(fresh.getContext().userId, A);
  assert.equal((await fresh.listCalendars()).ok, true);
  assert.equal((await fresh.replaySaveAttempt({})).code, 'invalid-save-attempt');
});

test('v79: bootstrap explicitly restores only ordinary Auth; recovery entry does not import persistence', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /applicationCloud.hasStoredSession\(\)/); assert.match(app, /await authenticationLifecycle.restore\(\)/);
  assert.match(app, /recoverExpired: true/); assert.match(app, /preserveStored: true/);
  const recovery = readFileSync(new URL('../src/recovery-page.js', import.meta.url), 'utf8');
  assert.doesNotMatch(recovery, /cloud-session-storage|application-cloud|cloud-auth-session/);
});
