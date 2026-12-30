// No Auth session is created here. Access comes only from the ordinary verified provider.
export function createCloudProfile({ url, publishableKey, fetch: fetchRequest = globalThis.fetch, enabled = false,
  getAccess, getContext, isCurrent }) {
  async function request(values) {
    if (values && !enabled) return { ok: false, code: 'profile-not-deployed' };
    const context = getContext(), access = getAccess();
    if (!context || !access || access.userId !== context.userId) return { ok: false, code: 'session-required' };
    const current = () => isCurrent({ ok: true, context });
    const path = enabled ? 'rpc/' + (values ? 'complete_my_profile' : 'read_my_profile')
      : 'profiles?select=user_id,display_name&user_id=eq.' + encodeURIComponent(context.userId);
    try {
      const response = await fetchRequest(new URL('/rest/v1/' + path, url).href, {
        method: enabled ? 'POST' : 'GET', cache: 'no-store', credentials: 'omit', redirect: 'error',
        headers: { apikey: publishableKey, Authorization: 'Bearer ' + access.accessToken, 'Content-Type': 'application/json' },
        ...(enabled ? { body: JSON.stringify(values ? { p_first_name: values.first_name, p_last_name: values.last_name, p_display_name: values.display_name } : {}) } : {})
      });
      if (!current()) return { ok: false, code: 'stale-request' };
      if (!response.ok) return { ok: false, code: response.status === 401 || response.status === 403 ? 'profile-access-denied' : 'profile-unavailable' };
      const raw = await response.json();
      if (!current()) return { ok: false, code: 'stale-request' };
      if (!enabled && !Array.isArray(raw)) return { ok: false, code: 'invalid-profile' };
      const data = enabled ? raw : { ...(raw?.[0] ?? { user_id: context.userId, display_name: null }), complete: false };
      if (!data || data.user_id !== context.userId || (data.display_name != null && typeof data.display_name !== 'string')) return { ok: false, code: 'invalid-profile' };
      return { ok: true, context, data, configured: enabled };
    } catch { return { ok: false, code: current() ? 'profile-unavailable' : 'stale-request' }; }
  }
  return Object.freeze({ read: () => request(), save: values => {
    if (!enabled) return Promise.resolve({ ok: false, code: 'profile-not-deployed' });
    if (!values || !['first_name','last_name','display_name'].every(key => typeof values[key] === 'string' && values[key].trim())
      || [...values.display_name].length > 100) return Promise.resolve({ ok: false, code: 'invalid-profile' });
    return request(values);
  } });
}
