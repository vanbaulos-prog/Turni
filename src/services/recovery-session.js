// Recovery session foundation. No persistence, network or application provider.
export function createRecoverySession() {
  let credentials = null;
  let generation = 0;

  function invalidate() {
    credentials = null;
    generation += 1;
  }

  function getContext() {
    if (!credentials) return null;
    return Object.freeze({ generation });
  }

  // Credential acquisition is intentionally not exposed until PKCE exchange is implemented.
  return Object.freeze({ getContext, invalidate });
}
