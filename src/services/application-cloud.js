import { createCloudSessionProvider } from './cloud-session-provider.js';

// Configuration is explicit; startup remains local and makes no network requests.
export function createApplicationCloud(factory = createCloudSessionProvider) {
  let provider;
  const unavailable = () => ({ ok: false, backend: 'supabase', code: 'cloud-not-configured', retryable: false });
  function configure(options) {
    if (provider) throw new Error('Cloud già configurato.');
    provider = factory(options);
  }
  return Object.freeze({
    configure,
    getContext: () => provider?.getContext() ?? null,
    isCurrent: result => provider?.isCurrent(result) === true,
    signIn: async (...args) => provider ? provider.signIn(...args) : unavailable(),
    refresh: async () => provider ? provider.refresh() : unavailable(),
    signOut: async () => provider ? provider.signOut() : unavailable(),
    invalidate: () => provider?.invalidate(),
    listCalendars: async () => provider ? provider.listCalendars() : unavailable(),
    loadCalendarState: async id => provider ? provider.loadCalendarState(id) : unavailable()
  });
}

export const applicationCloud = createApplicationCloud();
