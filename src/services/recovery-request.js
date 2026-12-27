import { createRecoveryPkce } from './recovery-pkce.js';

const failure = (code, retryable = false) => ({ ok: false, code, retryable });
const validPkce = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

/**
 * One coordinator per recovery verifier store. No session or UI publication.
 * The owner must call invalidate() on account/context change or cancellation.
 */
export function createRecoveryRequest({ transport, verifierStore, createPkce = createRecoveryPkce } = {}) {
  if (typeof transport?.requestPasswordRecovery !== 'function'
    || typeof verifierStore?.save !== 'function' || typeof verifierStore?.clear !== 'function'
    || typeof createPkce !== 'function') throw new TypeError('invalid-recovery-request');

  let generation = 0;
  let activeOperation = null;

  const note = code => { try { verifierStore.noteRequest?.(code); } catch { /* Optional diagnostics. */ } };
  function clearVerifier(reason) {
    try { verifierStore.clear(reason); return { ok: true }; }
    catch { return failure('recovery-storage-failed'); }
  }

  function invalidate() {
    const operation = activeOperation;
    generation += 1;
    activeOperation = null;
    const cleared = clearVerifier();
    note('request-invalidated');
    operation?.controller.abort();
    operation?.settleAbort(cleared.ok ? failure('aborted') : cleared);
    return cleared;
  }

  async function request(email, redirectTo, signal) {
    let redirect;
    try { redirect = new URL(redirectTo); } catch { return failure('invalid-input'); }
    if (typeof email !== 'string' || !email.trim() || redirect.protocol !== 'https:'
      || redirect.username || redirect.password || redirect.search || redirect.hash) return failure('invalid-input');
    if (signal?.aborted) return failure('aborted');
    if (activeOperation) return failure('busy');
    const cleared = clearVerifier('verifier-absent');
    if (!cleared.ok) return cleared;
    note('send-pending');

    const operation = { generation: ++generation, controller: new AbortController() };
    activeOperation = operation;
    const current = () => activeOperation === operation && generation === operation.generation;
    const aborted = new Promise(resolve => { operation.settleAbort = resolve; });
    const cancel = () => { if (current()) invalidate(); };
    signal?.addEventListener('abort', cancel, { once: true });

    const failCurrent = error => {
      if (!current()) return failure('aborted');
      const cleanup = clearVerifier();
      note(error.code === 'rate-limited' ? 'send-rate-limited' : 'send-failed');
      return cleanup.ok ? error : cleanup;
    };
    const perform = async () => {
      let pair;
      try { pair = await createPkce(); }
      catch { return failCurrent(failure('pkce-unavailable')); }
      if (!current()) return failure('aborted');
      if (!validPkce(pair?.verifier) || !validPkce(pair?.challenge)) {
        return failCurrent(failure('pkce-unavailable'));
      }
      // Save before sending: even an immediately opened email needs its verifier.
      try { verifierStore.save(pair.verifier); }
      catch { return failCurrent(failure('recovery-storage-failed')); }

      let result;
      try {
        result = await transport.requestPasswordRecovery(email.trim(), pair.challenge, redirect.href,
          operation.controller.signal);
      } catch { return failCurrent(failure('network-error', true)); }
      if (!current()) return failure('aborted');
      if (result?.ok === true) { note('send-succeeded'); return { ok: true }; }
      const allowed = ['invalid-input', 'aborted', 'unauthorized', 'rate-limited',
        'request-failed', 'network-error', 'invalid-response'];
      const code = allowed.includes(result?.code) ? result.code : 'request-failed';
      return failCurrent(failure(code, allowed.includes(result?.code) && result.retryable === true));
    };
    try {
      return await Promise.race([perform(), aborted]);
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (current()) activeOperation = null;
    }
  }

  return Object.freeze({ request, invalidate });
}
