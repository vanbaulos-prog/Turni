import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthenticationLifecycle } from '../src/services/authentication-lifecycle.js';
import { createRecoveryRequest } from '../src/services/recovery-request.js';
import { createRecoveryVerifierStore } from '../src/services/recovery-pkce.js';
import { consumeRecoveryCallback } from '../src/services/recovery-callback.js';

const redirectTo = 'https://example.invalid/Turni/recovery/';
const email = 'person@example.invalid';
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function setup({ generate, send = async () => ({ ok: true }) } = {}) {
  const values = new Map();
  const events = [];
  const sends = [];
  let sequence = 0;
  let storageUnavailable = false;
  const store = createRecoveryVerifierStore({ now: () => 1000, storage: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => {
      if (storageUnavailable) throw new Error('private storage details');
      values.delete(key);
    }
  } });
  const recoveryRequest = createRecoveryRequest({ verifierStore: store,
    createPkce: generate ?? (async () => ({ verifier: (++sequence === 1 ? 'A' : 'B').repeat(43), challenge: 'c'.repeat(43) })),
    transport: { requestPasswordRecovery(...args) { sends.push(args); return send(...args); } }
  });
  const cloud = {
    getContext: () => ({ userId: 'ordinary-user' }),
    signIn: async () => { events.push('login'); return { ok: true }; },
    refresh: async () => { events.push('refresh'); return { ok: true }; },
    signOut: async () => { events.push('logout'); return { ok: true }; },
    invalidate: () => events.push('cloud-invalidate')
  };
  const boundary = { busy: false, transition: mode => events.push('boundary:' + mode),
    applicationContext: { invalidate: () => events.push('context-invalidate'),
      getContext: () => ({ backend: 'supabase' }) } };
  const coordinator = { busy: false };
  const transition = { busy: false, change: async mode => { events.push('publish:' + mode); return { ok: true }; } };
  const options = { cloud, boundary, coordinator, transition, recoveryRequest,
    suspend: () => events.push('suspend'), clear: () => events.push('clear') };
  return { lifecycle: createAuthenticationLifecycle(options), options, cloud, boundary, coordinator, transition,
    store, values, events, sends, blockStorage: () => { storageUnavailable = true; } };
}
function callback(store) {
  return consumeRecoveryCallback({ href: redirectTo + '?code=synthetic-code', redirectTo,
    verifierStore: store, replaceUrl: url => assert.equal(url, redirectTo) });
}

test('v79: ordinary bootstrap restore does not invalidate the independent recovery verifier', async () => {
  const s = setup();
  await s.lifecycle.requestPasswordRecovery(email, redirectTo); const before = [...s.values.entries()];
  s.cloud.restore = async () => ({ ok: true, persistence: 'persistent' });
  assert.equal((await s.lifecycle.restore()).ok, true); assert.deepEqual([...s.values.entries()], before);
});

test('lifecycle preserves verifier through successful send until one-time callback consumption', async () => {
  const s = setup();
  const context = s.cloud.getContext();
  assert.deepEqual(await s.lifecycle.requestPasswordRecovery(email, redirectTo), { ok: true });
  assert.deepEqual(s.events, []);
  assert.equal(s.lifecycle.busy, false);
  assert.equal(s.sends.length, 1);
  assert.deepEqual(s.cloud.getContext(), context);
  assert.deepEqual(callback(s.store), { ok: true, code: 'synthetic-code', verifier: 'A'.repeat(43) });
  assert.equal(callback(s.store).code, 'recovery-verifier-missing');
});

test('a new accepted send replaces the previous verifier without changing application context', async () => {
  const s = setup();
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).ok, true);
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).ok, true);
  assert.equal(callback(s.store).verifier, 'B'.repeat(43));
  assert.equal(s.sends.length, 2);
  assert.deepEqual(s.events, []);
});

test('explicit cancellation after a completed send invalidates the callback verifier', async () => {
  const s = setup();
  await s.lifecycle.requestPasswordRecovery(email, redirectTo);
  assert.deepEqual(s.lifecycle.cancelPasswordRecovery(), { ok: true });
  assert.equal(callback(s.store).code, 'recovery-verifier-missing');
  assert.deepEqual(s.events, []);
});

test('cancellation frees a pending send and a late response cannot clear the new verifier', async () => {
  for (const outcome of ['success', 'failure', 'exception']) {
    const old = deferred();
    const entered = deferred();
    const s = setup({ send: address => {
      if (address === 'old@example.invalid') { entered.resolve(); return old.promise; }
      return Promise.resolve({ ok: true });
    } });
    const first = s.lifecycle.requestPasswordRecovery('old@example.invalid', redirectTo);
    await entered.promise;
    assert.deepEqual(s.lifecycle.cancelPasswordRecovery(), { ok: true });
    assert.equal(s.sends[0][3].aborted, true);
    const next = s.lifecycle.requestPasswordRecovery(email, redirectTo);
    assert.equal((await first).code, 'aborted');
    assert.deepEqual(await next, { ok: true });
    if (outcome === 'exception') old.reject(new Error('private late failure'));
    else old.resolve(outcome === 'success' ? { ok: true } : { ok: false, code: 'network-error' });
    await old.promise.catch(() => {});
    await Promise.resolve();
    assert.equal(callback(s.store).verifier, 'B'.repeat(43));
  }
});

test('external abort invalidates pending verifier and permits a fresh lifecycle request', async () => {
  const old = deferred();
  const entered = deferred();
  const controller = new AbortController();
  let sends = 0;
  const s = setup({ send: () => {
    if (++sends === 1) { entered.resolve(); return old.promise; }
    return Promise.resolve({ ok: true });
  } });
  const first = s.lifecycle.requestPasswordRecovery(email, redirectTo, controller.signal);
  await entered.promise;
  controller.abort();
  assert.equal((await first).code, 'aborted');
  assert.equal(s.values.size, 0);
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).ok, true);
  old.resolve({ ok: true });
  await old.promise;
  assert.equal(callback(s.store).verifier, 'B'.repeat(43));
});

test('accepted authentication transitions clear verifier before context or remote authentication changes', async () => {
  for (const action of ['signIn', 'refresh', 'signOut', 'expire']) {
    const s = setup();
    await s.lifecycle.requestPasswordRecovery(email, redirectTo);
    s.boundary.transition = mode => {
      assert.equal(s.values.size, 0);
      s.events.push('boundary:' + mode);
    };
    const result = await s.lifecycle[action]();
    if (action === 'expire') assert.equal(result.code, 'session-expired');
    else assert.equal(result.ok, true);
    assert.equal(callback(s.store).code, 'recovery-verifier-missing');
  }
});

test('context change during PKCE generation cannot send or save the old request afterward', async () => {
  const generated = deferred();
  let calls = 0;
  const s = setup({ generate: () => ++calls === 1 ? generated.promise
    : Promise.resolve({ verifier: 'B'.repeat(43), challenge: 'b'.repeat(43) }) });
  const first = s.lifecycle.requestPasswordRecovery(email, redirectTo);
  assert.equal((await s.lifecycle.signIn()).ok, true);
  assert.equal((await first).code, 'aborted');
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).ok, true);
  generated.resolve({ verifier: 'A'.repeat(43), challenge: 'a'.repeat(43) });
  await generated.promise;
  await Promise.resolve();
  assert.equal(s.sends.length, 1);
  assert.equal(callback(s.store).verifier, 'B'.repeat(43));
});

test('logout during an uncooperative send discards old result without blocking logout or the next send', async () => {
  const old = deferred();
  const entered = deferred();
  let sends = 0;
  const s = setup({ send: () => {
    if (++sends === 1) { entered.resolve(); return old.promise; }
    return Promise.resolve({ ok: true });
  } });
  const first = s.lifecycle.requestPasswordRecovery(email, redirectTo);
  await entered.promise;
  assert.deepEqual(await s.lifecycle.signOut(), { ok: true, remoteLogoutOk: true });
  assert.equal((await first).code, 'aborted');
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).ok, true);
  old.resolve({ ok: true });
  await old.promise;
  await Promise.resolve();
  assert.equal(callback(s.store).verifier, 'B'.repeat(43));
});

test('duplicate send is busy and rejected local operations do not discard an existing verifier', async () => {
  const old = deferred();
  const entered = deferred();
  const s = setup({ send: () => { entered.resolve(); return old.promise; } });
  const first = s.lifecycle.requestPasswordRecovery(email, redirectTo);
  await entered.promise;
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).code, 'busy');
  s.coordinator.busy = true;
  assert.equal((await s.lifecycle.signIn()).code, 'operation-pending');
  assert.equal(s.values.size, 1);
  s.coordinator.busy = false;
  old.resolve({ ok: true });
  await first;
  assert.equal(callback(s.store).verifier, 'A'.repeat(43));
});

test('busy authentication and data transitions reject recovery without generating another verifier', async () => {
  for (const target of ['boundary', 'coordinator', 'transition']) {
    const s = setup();
    await s.lifecycle.requestPasswordRecovery(email, redirectTo);
    s[target].busy = true;
    assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).code, 'operation-pending');
    assert.equal(s.sends.length, 1);
    assert.equal(callback(s.store).verifier, 'A'.repeat(43));
  }
  const login = deferred();
  const s = setup();
  s.cloud.signIn = () => login.promise;
  const pending = s.lifecycle.signIn();
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).code, 'operation-pending');
  assert.equal(s.sends.length, 0);
  login.resolve({ ok: true });
  await pending;
});

test('expiry during cloud read clears recovery; a busy local write remains protected', async () => {
  for (const backend of ['supabase', 'local']) {
    const s = setup();
    await s.lifecycle.requestPasswordRecovery(email, redirectTo);
    s.boundary.busy = true;
    s.boundary.applicationContext.getContext = () => ({ backend });
    const result = await s.lifecycle.expire();
    assert.equal(result.code, backend === 'local' ? 'operation-pending' : 'session-expired');
    assert.equal(s.values.size, backend === 'local' ? 1 : 0);
    if (backend === 'local') assert.deepEqual(s.events, []);
  }
});

test('logout during refresh invalidates recovery before returning to local', async () => {
  const renewal = deferred();
  const s = setup();
  s.cloud.refresh = () => renewal.promise;
  const refresh = s.lifecycle.refresh();
  // Simulate recovery state left by an earlier page sharing this injected store.
  s.store.save('A'.repeat(43));
  const logout = s.lifecycle.signOut();
  assert.equal(s.values.size, 0);
  renewal.resolve({ ok: true });
  assert.equal((await refresh).code, 'stale-request');
  assert.deepEqual(await logout, { ok: true, remoteLogoutOk: true });
  assert.equal(s.events.includes('publish:supabase'), false);
});

test('storage cleanup failure is explicit and never blocks logout or expiration', async () => {
  for (const action of ['signOut', 'expire']) {
    const s = setup();
    await s.lifecycle.requestPasswordRecovery(email, redirectTo);
    s.blockStorage();
    const result = await s.lifecycle[action]();
    assert.deepEqual(result.recoveryCleanup, { ok: false, code: 'recovery-storage-failed' });
    assert.equal(action === 'signOut' ? result.ok : result.code === 'session-expired', true);
    assert.doesNotMatch(JSON.stringify(result), /private/);
    assert.deepEqual(s.lifecycle.cancelPasswordRecovery(), { ok: false, code: 'recovery-storage-failed' });
  }
});

test('lifecycle without an injected recovery coordinator keeps existing authentication contract', async () => {
  const s = setup();
  const { recoveryRequest, ...options } = s.options;
  const lifecycle = createAuthenticationLifecycle(options);
  assert.deepEqual(await lifecycle.requestPasswordRecovery(email, redirectTo), { ok: false, code: 'recovery-not-configured' });
  assert.deepEqual(lifecycle.cancelPasswordRecovery(), { ok: false, code: 'recovery-not-configured' });
  assert.deepEqual(await lifecycle.signIn(), { ok: true });
  assert.deepEqual(s.events, ['suspend', 'clear', 'boundary:supabase', 'context-invalidate', 'login', 'publish:supabase']);
});

test('callback can consume verifier before send response without it being restored afterward', async () => {
  const send = deferred();
  const entered = deferred();
  const s = setup({ send: () => { entered.resolve(); return send.promise; } });
  const pending = s.lifecycle.requestPasswordRecovery(email, redirectTo);
  await entered.promise;
  assert.equal(callback(s.store).verifier, 'A'.repeat(43));
  send.resolve({ ok: true });
  assert.deepEqual(await pending, { ok: true });
  assert.equal(callback(s.store).code, 'recovery-verifier-missing');
});

test('old completion cannot release the lifecycle lock of a newer pending send', async () => {
  const old = deferred();
  const next = deferred();
  const oldEntered = deferred();
  const nextEntered = deferred();
  let sends = 0;
  const s = setup({ send: () => {
    if (++sends === 1) { oldEntered.resolve(); return old.promise; }
    nextEntered.resolve();
    return next.promise;
  } });
  const first = s.lifecycle.requestPasswordRecovery(email, redirectTo);
  await oldEntered.promise;
  s.lifecycle.cancelPasswordRecovery();
  const second = s.lifecycle.requestPasswordRecovery(email, redirectTo);
  await nextEntered.promise;
  old.resolve({ ok: true });
  await old.promise;
  assert.equal((await first).code, 'aborted');
  assert.equal((await s.lifecycle.requestPasswordRecovery(email, redirectTo)).code, 'busy');
  next.resolve({ ok: true });
  assert.deepEqual(await second, { ok: true });
  assert.equal(callback(s.store).verifier, 'B'.repeat(43));
});

test('unexpected coordinator exception is sanitized and clears its recovery state', async () => {
  const s = setup();
  let cleared = 0;
  const lifecycle = createAuthenticationLifecycle({ ...s.options, recoveryRequest: {
    async request() { throw new Error('private credential details'); },
    invalidate() { cleared++; return { ok: true }; }
  } });
  assert.deepEqual(await lifecycle.requestPasswordRecovery(email, redirectTo), { ok: false, code: 'recovery-request-failed' });
  assert.equal(cleared, 1);
});
