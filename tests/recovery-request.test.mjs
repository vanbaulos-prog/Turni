import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecoveryVerifierStore } from '../src/services/recovery-pkce.js';
import { createRecoveryRequest } from '../src/services/recovery-request.js';

const redirectTo = 'https://example.invalid/Turni/recovery/';
const pair = letter => ({ verifier: letter.repeat(43), challenge: letter.toLowerCase().repeat(43) });
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function fixture({ generate, send = async () => ({ ok: true }) } = {}) {
  const values = new Map();
  const events = [];
  const calls = [];
  const store = createRecoveryVerifierStore({ now: () => 1000, storage: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  } });
  const request = createRecoveryRequest({
    createPkce: () => { events.push('generate'); return generate ? generate() : Promise.resolve(pair('A')); },
    verifierStore: {
      clear() { events.push('clear'); store.clear(); },
      save(verifier) { events.push('save'); store.save(verifier); }
    },
    transport: {
      requestPasswordRecovery(...args) { events.push('send'); calls.push(args); return send(...args); }
    }
  });
  return { request, store, events, calls, values };
}

test('recovery request stores verifier before sending and returns no credentials', async () => {
  const { request, store, events, calls } = fixture({ send: async () => ({
    ok: true, data: { access_token: 'synthetic-private', email: 'person@example.invalid' }
  }) });
  assert.deepEqual(Object.keys(request).sort(), ['invalidate', 'request']);
  assert.equal(Object.isFrozen(request), true);
  assert.deepEqual(await request.request(' person@example.invalid ', redirectTo), { ok: true });
  assert.deepEqual(events, ['clear', 'generate', 'save', 'send']);
  assert.deepEqual(calls[0].slice(0, 3), ['person@example.invalid', pair('A').challenge, redirectTo]);
  assert.equal(calls[0][3].aborted, false);
  assert.equal(store.consume(), pair('A').verifier);
  assert.equal(store.consume(), null);
  assert.equal(JSON.stringify(request), '{}');
});

test('invalid input and pre-cancelled requests leave existing verifier untouched', async () => {
  const { request, store, events, calls } = fixture();
  const controller = new AbortController();
  controller.abort();
  store.save(pair('B').verifier);
  for (const [email, redirect] of [['', redirectTo], ['a@example.invalid', 'http://example.invalid/'],
    ['a@example.invalid', redirectTo + '?secret=x'], ['a@example.invalid', redirectTo + '#x'],
    ['a@example.invalid', 'https://user:password@example.invalid/']]) {
    assert.deepEqual(await request.request(email, redirect), { ok: false, code: 'invalid-input', retryable: false });
  }
  assert.equal((await request.request('a@example.invalid', redirectTo, controller.signal)).code, 'aborted');
  assert.deepEqual(events, []);
  assert.equal(calls.length, 0);
  assert.equal(store.consume(), pair('B').verifier);
});

test('busy request cannot replace verifier or send another email', async () => {
  const gate = deferred();
  const entered = deferred();
  const { request, store, calls } = fixture({ send: () => { entered.resolve(); return gate.promise; } });
  const pending = request.request('a@example.invalid', redirectTo);
  await entered.promise;
  assert.equal((await request.request('b@example.invalid', redirectTo)).code, 'busy');
  assert.equal(calls.length, 1);
  gate.resolve({ ok: true });
  assert.deepEqual(await pending, { ok: true });
  assert.equal(store.consume(), pair('A').verifier);
});

test('transport errors discard verifier and sanitize server details', async () => {
  for (const [send, expected] of [
    [async () => ({ ok: false, code: 'rate-limited', retryable: true, data: { private: 'secret' } }),
      { ok: false, code: 'rate-limited', retryable: true }],
    [async () => ({ ok: false, code: 'private-error', retryable: true }),
      { ok: false, code: 'request-failed', retryable: false }],
    [async () => { throw new Error('private error'); }, { ok: false, code: 'network-error', retryable: true }],
    [async () => null, { ok: false, code: 'request-failed', retryable: false }]
  ]) {
    const { request, store } = fixture({ send });
    assert.deepEqual(await request.request('a@example.invalid', redirectTo), expected);
    assert.equal(store.consume(), null);
  }
});

test('PKCE generation failure discards old verifier and prevents network access', async () => {
  for (const generate of [async () => { throw new Error('private crypto details'); },
    async () => ({ verifier: 'short', challenge: pair('A').challenge })]) {
    const { request, store, calls } = fixture({ generate });
    store.save(pair('B').verifier);
    assert.deepEqual(await request.request('a@example.invalid', redirectTo), {
      ok: false, code: 'pkce-unavailable', retryable: false
    });
    assert.equal(calls.length, 0);
    assert.equal(store.consume(), null);
  }
});

test('storage unavailable before send fails closed without leaking its error', async () => {
  for (const stage of ['clear', 'save']) {
    let sends = 0;
    const request = createRecoveryRequest({ createPkce: async () => pair('A'),
      verifierStore: {
        clear() { if (stage === 'clear') throw new Error('private storage'); },
        save() { if (stage === 'save') throw new Error('private storage'); }
      },
      transport: { async requestPasswordRecovery() { sends++; return { ok: true }; } }
    });
    assert.deepEqual(await request.request('a@example.invalid', redirectTo), {
      ok: false, code: 'recovery-storage-failed', retryable: false
    });
    assert.equal(sends, 0);
  }
});

test('invalidation during generation settles promptly and late PKCE cannot overwrite new verifier', async () => {
  const gate = deferred();
  let generations = 0;
  const { request, store, calls } = fixture({ generate: () => ++generations === 1 ? gate.promise : pair('B') });
  const pending = request.request('old@example.invalid', redirectTo);
  assert.deepEqual(request.invalidate(), { ok: true });
  assert.equal((await pending).code, 'aborted');
  assert.deepEqual(await request.request('new@example.invalid', redirectTo), { ok: true });
  gate.resolve(pair('A'));
  await gate.promise;
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'new@example.invalid');
  assert.equal(store.consume(), pair('B').verifier);
});

test('late success, failure and exception cannot erase a newer recovery request', async () => {
  for (const outcome of ['success', 'failure', 'exception']) {
    const gate = deferred();
    const entered = deferred();
    let generations = 0;
    const { request, store, calls } = fixture({ generate: async () => pair(++generations === 1 ? 'A' : 'B'),
      send: email => {
        if (email === 'old@example.invalid') { entered.resolve(); return gate.promise; }
        return Promise.resolve({ ok: true });
      } });
    const pending = request.request('old@example.invalid', redirectTo);
    await entered.promise;
    request.invalidate();
    assert.equal(calls[0][3].aborted, true);
    assert.equal((await pending).code, 'aborted');
    assert.deepEqual(await request.request('new@example.invalid', redirectTo), { ok: true });
    if (outcome === 'exception') gate.reject(new Error('private late failure'));
    else gate.resolve(outcome === 'success' ? { ok: true } : { ok: false, code: 'network-error', retryable: true });
    await gate.promise.catch(() => {});
    await Promise.resolve();
    assert.equal(store.consume(), pair('B').verifier);
  }
});

test('external cancellation clears verifier without waiting for uncooperative send', async () => {
  const gate = deferred();
  const entered = deferred();
  const controller = new AbortController();
  const { request, store, calls } = fixture({ send: () => { entered.resolve(); return gate.promise; } });
  const pending = request.request('a@example.invalid', redirectTo, controller.signal);
  await entered.promise;
  controller.abort();
  assert.equal(calls[0][3].aborted, true);
  assert.equal((await pending).code, 'aborted');
  assert.equal(store.consume(), null);
  gate.resolve({ ok: true });
  await gate.promise;
  assert.equal(store.consume(), null);
});

test('completed request detaches external signal; explicit context change still clears verifier', async () => {
  const controller = new AbortController();
  const { request, store, values } = fixture();
  assert.deepEqual(await request.request('a@example.invalid', redirectTo, controller.signal), { ok: true });
  controller.abort();
  assert.equal(values.size, 1);
  assert.deepEqual(request.invalidate(), { ok: true });
  assert.equal(store.consume(), null);
});

test('failed cleanup is reported while cancelling an outstanding request', async () => {
  const gate = deferred();
  const entered = deferred();
  let unavailable = false;
  const request = createRecoveryRequest({ createPkce: async () => pair('A'),
    verifierStore: { save() {}, clear() { if (unavailable) throw new Error('private'); } },
    transport: { requestPasswordRecovery() { entered.resolve(); return gate.promise; } }
  });
  const pending = request.request('a@example.invalid', redirectTo);
  await entered.promise;
  unavailable = true;
  const expected = { ok: false, code: 'recovery-storage-failed', retryable: false };
  assert.deepEqual(request.invalidate(), expected);
  assert.deepEqual(await pending, expected);
  gate.resolve({ ok: true });
});

test('new recovery request uses a fresh verifier after a failed attempt', async () => {
  let attempts = 0;
  const { request, store, calls } = fixture({ generate: async () => pair(attempts === 0 ? 'A' : 'B'),
    send: async () => ++attempts === 1 ? { ok: false, code: 'network-error', retryable: true } : { ok: true }
  });
  assert.equal((await request.request('a@example.invalid', redirectTo)).code, 'network-error');
  assert.equal(store.consume(), null);
  assert.deepEqual(await request.request('a@example.invalid', redirectTo), { ok: true });
  assert.notEqual(calls[0][1], calls[1][1]);
  assert.equal(store.consume(), pair('B').verifier);
});
