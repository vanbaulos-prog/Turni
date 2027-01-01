import { cloudPublicConfig } from './cloud-public-config.js';
import { createCloudAuthTransport } from './cloud-auth-transport.js';
import { createCloudSessionProvider } from './cloud-session-provider.js';
import { createCloudSessionStorage } from './cloud-session-storage.js';

// Configuration performs no Auth requests; the application bootstrap owns restore.
export function createApplicationCloud(factory = createCloudSessionProvider) {
  let provider;
  let registration;
  let profilesEnabled = false;
  const unavailable = () => ({ ok: false, backend: 'supabase', code: 'cloud-not-configured', retryable: false });
  function configure(options) {
    if (provider) throw new Error('Cloud già configurato.');
    provider = factory(options);
    profilesEnabled = options?.profileEnabled === true;
    if (options?.url && options?.publishableKey) registration = createCloudAuthTransport(options);
  }
  return Object.freeze({
    configure,
    getContext: () => provider?.getContext() ?? null,
    isCurrent: result => provider?.isCurrent(result) === true,
    // Per-project deployment gate: turni-dev enables the already applied 016.
    profileAvailable: () => profilesEnabled,
    readProfile: async () => provider?.readProfile ? provider.readProfile() : unavailable(),
    saveProfile: async values => profilesEnabled && provider?.saveProfile ? provider.saveProfile(values) : { ok: false, code: 'profile-not-deployed' },
    register: async (...args) => args[3] && !profilesEnabled ? { ok: false, code: 'profile-not-deployed' }
      : registration ? registration.register(...args) : unavailable(),
    requestPasswordRecovery: async (...args) => registration ? registration.requestPasswordRecovery(...args) : unavailable(),
    signIn: async (...args) => provider ? provider.signIn(...args) : unavailable(),
    restore: async () => provider?.restore ? provider.restore() : unavailable(),
    hasStoredSession: () => provider?.hasStoredSession?.() === true,
    storedSessionChanged: () => provider?.storedSessionChanged?.() === true,
    observeStoredSession: callback => provider?.observeStoredSession?.(callback) ?? (() => {}),
    refresh: async () => provider ? provider.refresh() : unavailable(),
    signOut: async () => provider ? provider.signOut() : unavailable(),
    invalidate: options => provider?.invalidate(options),
    prepareSaveAttempt: (...args) => provider?.prepareSaveAttempt ? provider.prepareSaveAttempt(...args) : unavailable(),
    saveCalendarState: async attempt => provider?.saveCalendarState ? provider.saveCalendarState(attempt) : unavailable(),
    replaySaveAttempt: async attempt => provider?.replaySaveAttempt ? provider.replaySaveAttempt(attempt) : unavailable(),
    prepareCreateAttempt: async input => provider?.prepareCreateAttempt ? provider.prepareCreateAttempt(input) : unavailable(),
    createCalendar: async attempt => provider?.createCalendar ? provider.createCalendar(attempt) : unavailable(),
    replayCreateAttempt: async attempt => provider?.replayCreateAttempt ? provider.replayCreateAttempt(attempt) : unavailable(),
    readCreatedCalendar: async attempt => provider?.readCreatedCalendar ? provider.readCreatedCalendar(attempt) : unavailable(),
    invalidateCreateAttempts: () => provider?.invalidateCreateAttempts?.(),
    calendarActionCapabilities: async () => provider?.calendarActionCapabilities ? provider.calendarActionCapabilities() : unavailable(),
    prepareCalendarAction: input => provider?.prepareCalendarAction ? provider.prepareCalendarAction(input) : unavailable(),
    sendCalendarAction: async attempt => provider?.sendCalendarAction ? provider.sendCalendarAction(attempt) : unavailable(),
    replayCalendarAction: async attempt => provider?.replayCalendarAction ? provider.replayCalendarAction(attempt) : unavailable(),
    readCalendarAction: async attempt => provider?.readCalendarAction ? provider.readCalendarAction(attempt) : unavailable(),
    releaseCalendarAction: attempt => provider?.releaseCalendarAction?.(attempt),
    invalidateCalendarActions: () => provider?.invalidateCalendarActions?.(),
    listCalendars: async () => provider ? provider.listCalendars() : unavailable(),
    loadCalendarState: async id => provider ? provider.loadCalendarState(id) : unavailable()
  });
}

export const applicationCloud = createApplicationCloud();

// Public frontend configuration for the development project. RLS enforces access.
applicationCloud.configure({ ...cloudPublicConfig,
  sessionStore: createCloudSessionStorage({ projectUrl: cloudPublicConfig.url }) });
