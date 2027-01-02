const CACHE_NAME = 'turni-gloria-v94';
const APP_SCOPE = new URL(self.registration.scope);
const APP_DOCUMENT = new URL('./', APP_SCOPE);
const APP_DOCUMENT_ALIAS = new URL('./index.html', APP_SCOPE);

const APP_SHELL = [
  './',
  './manifest.webmanifest',
  './icons/logoIcon.png',
  './styles/base.css',
  './styles/calendar.css',
  './styles/dialog.css',
  './styles/panels.css',
  './styles/motion.css',
  './src/app.js',
  './src/services/app-update.js',
  './src/components/calendar.js',
  './src/components/account.js',
  './src/components/profile.js',
  './src/components/cloud-calendar-create.js',
  './src/components/cloud-calendar-actions.js',
  './src/components/cloud-snapshot-change.js',
  './src/components/backup.js',
  './src/components/dialog.js',
  './src/components/edit-config.js',
  './src/components/manual.js',
  './src/components/share.js',
  './src/components/restore-backup.js',
  './src/services/active-calendar.js',
  './src/services/backup.js',
  './src/services/backup-preview.js',
  './src/services/backup-import.js',
  './src/services/calendar-preferences.js',
  './src/services/date-utils.js',
  './src/services/ics.js',
  './src/services/operation-coordinator.js',
  './src/services/motion.js',
  './src/services/sheet-motion.js',
  './src/services/calendar-swipe.js',
  './src/services/surface-motion.js',
  './src/services/shift-utils.js',
  './src/services/storage.js',
  './src/services/persistence.js',
  './src/services/application-context.js',
  './src/services/context-transition.js',
  './src/services/context-data.js',
  './src/services/context-publication.js',
  './src/services/calendar-permissions.js',
  './src/services/cloud-persistence.js',
  './src/services/application-cloud.js',
  './src/services/cloud-public-config.js',
  './src/services/authentication-lifecycle.js',
  './src/services/recovery-bootstrap.js',
  './src/services/recovery-request.js',
  './src/services/recovery-pkce.js',
  './src/services/password-fields.js',
  './src/services/session-scheduler.js',
  './src/services/cloud-session-provider.js',
  './src/services/cloud-profile.js',
  './src/services/cloud-auth-session.js',
  './src/services/cloud-session-storage.js',
  './src/services/cloud-auth-transport.js',
  './src/services/cloud-read-adapter.js',
  './src/services/cloud-save-adapter.js',
  './src/services/cloud-create-adapter.js',
  './src/services/cloud-calendar-actions.js',
  './src/services/cloud-calendar-actions-route.js',
  './src/services/cloud-calendar-action-publication.js',
  './src/services/cloud-edit-proposal.js',
  './src/services/cloud-insert-proposal.js',
  './src/services/cloud-snapshot-change.js',
  './src/services/persistence-router.js',
  './src/services/local-persistence.js',
  './src/services/type-diagnostics.js',
  './src/services/type-utils.js'
].map(path => new URL(path, APP_SCOPE));

const APP_RESOURCES = new Map(APP_SHELL.map(url => [url.pathname, url.href]));

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      cache.addAll(APP_SHELL.map(url => new Request(url.href, { cache: 'reload' })))
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(names => Promise.all(
      names.filter(name => /^turni-gloria-v\d+$/.test(name) && name !== CACHE_NAME)
        .map(name => caches.delete(name))
    ))
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== APP_SCOPE.origin) return;

  let cacheKey;
  if (request.mode === 'navigate') {
    if (url.pathname !== APP_DOCUMENT.pathname && url.pathname !== APP_DOCUMENT_ALIAS.pathname) return;
    cacheKey = APP_DOCUMENT.href;
  } else {
    cacheKey = APP_RESOURCES.get(url.pathname);
    if (!cacheKey || cacheKey === APP_DOCUMENT.href) return;
  }

  event.respondWith((async () => {
    try {
      // Pages redirects index.html to /. Fetch the canonical document directly,
      // including when the original navigation used the index.html alias.
      const target = request.mode === 'navigate' ? APP_DOCUMENT.href : request;
      const response = await fetch(target, { cache: 'no-cache', redirect: 'follow' });
      // A followed redirect is not usable by every navigation request mode.
      if (request.mode === 'navigate' && response.redirected) {
        return new Response(await response.arrayBuffer(), {
          status: response.status, statusText: response.statusText, headers: response.headers
        });
      }
      return response;
    } catch (error) {
      const cached = await caches.open(CACHE_NAME).then(cache => cache.match(cacheKey));
      if (cached) return cached;
      throw error;
    }
  })());
});
