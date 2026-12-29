import { cloudPublicConfig } from './cloud-public-config.js';
import { createCloudAuthTransport } from './cloud-auth-transport.js';
import { createCloudSessionProvider } from './cloud-session-provider.js';

// Configuration is explicit; startup remains local and makes no network requests.
export function createApplicationCloud(factory = createCloudSessionProvider) {
  let provider;
  let registration;
  const unavailable = () => ({ ok: false, backend: 'supabase', code: 'cloud-not-configured', retryable: false });
  function configure(options) {
    if (provider) throw new Error('Cloud già configurato.');
    provider = factory(options);
    if (options?.url && options?.publishableKey) registration = createCloudAuthTransport(options);
  }
  return Object.freeze({
    configure,
    getContext: () => provider?.getContext() ?? null,
    isCurrent: result => provider?.isCurrent(result) === true,
    register: async (...args) => registration ? registration.register(...args) : unavailable(),
    requestPasswordRecovery: async (...args) => registration ? registration.requestPasswordRecovery(...args) : unavailable(),
    signIn: async (...args) => provider ? provider.signIn(...args) : unavailable(),
    refresh: async () => provider ? provider.refresh() : unavailable(),
    signOut: async () => provider ? provider.signOut() : unavailable(),
    invalidate: () => provider?.invalidate(),
    prepareSaveAttempt: (...args) => provider?.prepareSaveAttempt ? provider.prepareSaveAttempt(...args) : unavailable(),
    saveCalendarState: async attempt => provider?.saveCalendarState ? provider.saveCalendarState(attempt) : unavailable(),
    replaySaveAttempt: async attempt => provider?.replaySaveAttempt ? provider.replaySaveAttempt(attempt) : unavailable(),
    listCalendars: async () => provider ? provider.listCalendars() : unavailable(),
    loadCalendarState: async id => provider ? provider.loadCalendarState(id) : unavailable()
  });
}

export const applicationCloud = createApplicationCloud();

// Public frontend configuration for the development project. RLS enforces access.
applicationCloud.configure(cloudPublicConfig);
