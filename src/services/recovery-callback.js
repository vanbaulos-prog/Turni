// Dedicated recovery redirect only. No session publication or network calls.
export function consumeRecoveryCallback({ href, redirectTo, replaceUrl, verifierStore }) {
  const fail = code => ({ ok: false, code });
  let url, expected;
  try { url = new URL(href); expected = new URL(redirectTo); }
  catch { return fail('invalid-callback'); }
  if (expected.protocol !== 'https:' || expected.username || expected.password || expected.search || expected.hash
    || url.origin !== expected.origin || url.pathname !== expected.pathname || url.username || url.password) {
    return fail('invalid-callback');
  }
  const params = url.searchParams;
  const codes = params.getAll('code');
  const valid = !url.hash && codes.length === 1 && /^[A-Za-z0-9_-]{1,512}$/.test(codes[0])
    && [...params.keys()].every(name => name === 'code');
  try {
    // Scrub before consuming the verifier or making any subsequent request.
    replaceUrl(expected.href);
  } catch { return fail('callback-cleanup-failed'); }
  if (!valid) {
    // Rejected input does not own the pending request in this storage context.
    // In particular a reload of the scrubbed URL must not cancel that request.
    const empty = !url.search && !url.hash;
    try { verifierStore.noteCallback?.(empty ? 'callback-empty' : 'callback-invalid'); } catch { /* Optional diagnostics. */ }
    return fail(empty ? 'callback-empty' : 'invalid-callback');
  }
  try {
    const detail = verifierStore.consumeDetailed?.();
    if (detail && !detail.ok) return { ...fail('recovery-verifier-missing'), diagnostic: detail.code, storage: detail.storage };
    const verifier = detail ? detail.verifier : verifierStore.consume();
    if (typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(verifier)) return fail('recovery-verifier-missing');
    return { ok: true, code: codes[0], verifier };
  } catch { return fail('recovery-storage-failed'); }
}
