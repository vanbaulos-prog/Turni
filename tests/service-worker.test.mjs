import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const scope = new URL('https://example.test/turni/');
const workerSource = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const cacheDeclaration = workerSource.match(/^const CACHE_NAME\s*=\s*['"](turni-gloria-v(\d+))['"];/m);
assert.ok(cacheDeclaration, 'Il worker deve dichiarare una cache versionata di Turni');
const [, cacheName, cacheVersion] = cacheDeclaration;
const previousCacheName = 'turni-gloria-v' + (BigInt(cacheVersion) - 1n);
const olderCacheName = 'turni-gloria-v' + (BigInt(cacheVersion) - 2n);

function appResourceUrls() {
  const documentUrl = new URL('index.html', scope).href;
  const resources = new Set([documentUrl]);

  function addLocal(reference, parent) {
    const url = new URL(reference, parent);
    if (url.href.startsWith(scope.href)) resources.add(url.href);
  }

  for (const resource of resources) {
    if (!/\.(?:html|css|js|webmanifest)$/.test(resource)) continue;
    const file = resource.slice(scope.href.length);
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    if (file.endsWith('.html')) {
      for (const match of source.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g)) {
        addLocal(match[1], resource);
      }
    } else if (file.endsWith('.css')) {
      const references = /(?:url\(\s*["']?([^"')\s]+)|@import\s+["']([^"']+)["'])/g;
      for (const match of source.matchAll(references)) addLocal(match[1] || match[2], resource);
    } else if (file.endsWith('.js')) {
      const imports = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["'](\.[^"']+)["']/g;
      for (const match of source.matchAll(imports)) addLocal(match[1], resource);
    } else {
      for (const icon of JSON.parse(source).icons) addLocal(icon.src, resource);
    }
  }

  return resources;
}

function createWorker() {
  const handlers = new Map();
  const storage = new Map();
  const networkCalls = [];
  const unavailable = new Set();
  const lifecycleCalls = [];
  let online = true;
  let networkVersion = 'installed';
  let installRequests = [];

  async function fetch(request) {
    networkCalls.push(request.url);
    if (!online) throw new TypeError('Network unavailable');
    if (unavailable.has(request.url)) return new Response('Not found', { status: 404 });
    const path = new URL(request.url).pathname;
    return new Response(networkVersion + ' ' + path);
  }

  runInNewContext(workerSource, {
    URL,
    Request,
    fetch,
    self: {
      registration: { scope: scope.href },
      addEventListener: (name, handler) => handlers.set(name, handler),
      skipWaiting() { lifecycleCalls.push('skipWaiting'); },
      clients: { claim() { lifecycleCalls.push('claim'); } }
    },
    caches: {
      async open(name) {
        if (!storage.has(name)) storage.set(name, new Map());
        const entries = storage.get(name);
        return {
          match: async url => entries.get(url)?.clone(),
          async addAll(requests) {
            installRequests = Array.from(requests);
            const responses = await Promise.all(installRequests.map(async request => {
              const response = await fetch(request);
              if (!response.ok) throw new TypeError('Precache response failed: ' + request.url);
              return response;
            }));
            installRequests.forEach((request, index) => entries.set(request.url, responses[index]));
          }
        };
      },
      keys: async () => [...storage.keys()],
      delete: async name => storage.delete(name)
    }
  }, { filename: 'sw.js' });

  function lifecycle(name) {
    let task;
    handlers.get(name)({ waitUntil: promise => { task = promise; } });
    assert.ok(task, name + ' must call waitUntil');
    return task;
  }

  function request(path, { mode = 'same-origin', method = 'GET' } = {}) {
    const request = { url: new URL(path, scope).href, mode, method };
    let response;
    handlers.get('fetch')({ request, respondWith: promise => { response = promise; } });
    return { intercepted: response !== undefined, response: response ?? fetch(request) };
  }

  return {
    install: () => lifecycle('install'),
    activate: () => lifecycle('activate'),
    request,
    storage,
    networkCalls,
    unavailable,
    lifecycleCalls,
    handlesMessages: () => handlers.has('message'),
    get installRequests() { return installRequests; },
    goOffline() { online = false; },
    deployNewNetworkVersion() { networkVersion = 'updated'; }
  };
}

test('il precache include tutte le risorse locali dichiarate e gli import transitivi', async () => {
  const worker = createWorker();
  await worker.install();

  const requests = worker.installRequests;
  assert.equal(requests.length, 19);
  assert.deepEqual(new Set(requests.map(request => request.url)), appResourceUrls());
  assert.ok(requests.every(request => request.cache === 'reload'));
  const precache = worker.storage.get(cacheName);
  assert.ok(precache, 'La cache corrente deve essere presente dopo l’installazione');
  assert.equal(precache.size, requests.length);
});

test('una risorsa indispensabile mancante fa fallire l’installazione e preserva la cache attiva', async () => {
  const worker = createWorker();
  const index = new URL('index.html', scope).href;
  const previous = new Map([[index, new Response('previous document')]]);
  worker.storage.set(previousCacheName, previous);
  worker.unavailable.add(new URL('src/services/active-calendar.js', scope).href);

  await assert.rejects(worker.install(), /active-calendar\.js/);
  assert.equal(worker.storage.get(previousCacheName), previous);
  assert.equal(await previous.get(index).text(), 'previous document');
  assert.equal(worker.storage.get(cacheName)?.size ?? 0, 0);
});

test('il worker lascia al browser la scelta di quando attivarsi e acquisire il controllo', async () => {
  const worker = createWorker();
  const previous = new Map();
  worker.storage.set(previousCacheName, previous);

  await worker.install();
  assert.equal(worker.handlesMessages(), false);
  assert.deepEqual(worker.lifecycleCalls, []);
  assert.equal(worker.storage.get(previousCacheName), previous);

  await worker.activate();
  assert.deepEqual(worker.lifecycleCalls, []);
  assert.equal(worker.storage.has(previousCacheName), false);
  assert.equal(worker.storage.get(cacheName).size, worker.installRequests.length);
});

test('l’app registra il worker ma un cambio di controller non ricarica la pagina', async () => {
  const appSource = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const [, registrationSource] = appSource.split(/^initializeApp\(\);[ \t]*\r?$/m);
  assert.ok(registrationSource, 'La registrazione deve essere verificabile dopo l’avvio dell’app');

  const registrations = [];
  let updateCalls = 0;
  let reloadCalls = 0;
  let loadHandler;
  const serviceWorker = new EventTarget();
  serviceWorker.register = async (path, options) => {
    registrations.push([path, options.updateViaCache]);
    return { async update() { updateCalls++; } };
  };

  runInNewContext(registrationSource, {
    navigator: { serviceWorker },
    window: {
      addEventListener(name, callback) {
        assert.equal(name, 'load');
        loadHandler = callback;
      },
      location: { reload() { reloadCalls++; } }
    }
  }, { filename: 'src/app.js' });

  assert.equal(typeof loadHandler, 'function');
  await loadHandler();
  serviceWorker.dispatchEvent(new Event('controllerchange'));
  assert.deepEqual(registrations, [['./sw.js', 'none']]);
  assert.equal(reloadCalls, 0);
  assert.equal(updateCalls, 0);
});

test('offline il worker serve entrambe le navigazioni e tutte le risorse precaricate', async () => {
  const worker = createWorker();
  await worker.install();
  worker.goOffline();
  worker.networkCalls.length = 0;

  for (const path of ['./', './index.html', './?view=calendar']) {
    const { intercepted, response } = worker.request(path, { mode: 'navigate' });
    assert.equal(intercepted, true);
    assert.equal(await (await response).text(), 'installed /turni/index.html');
  }

  for (const resource of appResourceUrls()) {
    if (resource.endsWith('/index.html')) continue;
    const { intercepted, response } = worker.request(resource);
    assert.equal(intercepted, true, resource);
    assert.equal(await (await response).text(), 'installed ' + new URL(resource).pathname);
  }
  assert.deepEqual(worker.networkCalls, []);
});

test('JS e CSS assenti dalla cache producono un errore di rete offline senza fallback HTML', async () => {
  const worker = createWorker();
  await worker.install();
  worker.goOffline();

  for (const path of ['./src/services/active-calendar.js', './styles/dialog.css']) {
    const url = new URL(path, scope).href;
    worker.storage.get(cacheName).delete(url);
    worker.storage.set(previousCacheName, new Map([[url, new Response('old asset')]]));
    const { intercepted, response } = worker.request(path);
    assert.equal(intercepted, true);
    await assert.rejects(response, /Network unavailable/);
    assert.equal(worker.networkCalls.at(-1), url);
  }
});

test('gli HTTP 404 di JS e CSS assenti dalla cache rimangono risposte di rete', async () => {
  const worker = createWorker();
  await worker.install();

  for (const path of ['./src/app.js', './styles/base.css']) {
    const url = new URL(path, scope).href;
    worker.storage.get(cacheName).delete(url);
    worker.unavailable.add(url);
    const response = await worker.request(path).response;
    assert.equal(response.status, 404);
    assert.equal(await response.text(), 'Not found');
  }
});

test('una risorsa assente può arrivare dalla rete senza essere aggiunta al precache', async () => {
  const worker = createWorker();
  await worker.install();
  const path = './styles/dialog.css';
  const url = new URL(path, scope).href;
  const cache = worker.storage.get(cacheName);
  cache.delete(url);
  worker.deployNewNetworkVersion();

  const response = await worker.request(path).response;
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'updated /turni/styles/dialog.css');
  assert.equal(cache.has(url), false);
});

test('una nuova versione in rete non sostituisce singole risorse del precache attivo', async () => {
  const worker = createWorker();
  await worker.install();
  worker.deployNewNetworkVersion();
  worker.networkCalls.length = 0;

  const navigation = worker.request('./', { mode: 'navigate' });
  assert.equal(await (await navigation.response).text(), 'installed /turni/index.html');
  for (const resource of appResourceUrls()) {
    if (resource.endsWith('/index.html')) continue;
    const { response } = worker.request(resource + '?source=release');
    assert.equal(await (await response).text(), 'installed ' + new URL(resource).pathname);
  }
  assert.deepEqual(worker.networkCalls, []);
});

test('richieste estranee, altre navigazioni e richieste non GET passano al browser', async () => {
  const worker = createWorker();
  await worker.install();
  for (const [path, options] of [
    ['https://other.example/turni/src/app.js'],
    ['/other-app/index.html', { mode: 'navigate' }],
    ['./pagina-inesistente', { mode: 'navigate' }],
    ['./src/non-precaricato.js'],
    ['./styles/non-precaricato.css'],
    ['./src/app.js', { method: 'POST' }]
  ]) {
    const { intercepted, response } = worker.request(path, options);
    assert.equal(intercepted, false, path);
    await response;
  }
});

test('l’attivazione elimina solo le vecchie cache versionate di Turni', async () => {
  const worker = createWorker();
  await worker.install();
  const unrelated = ['another-pwa-v9', 'turni-gloria-vendor'];
  for (const name of [previousCacheName, olderCacheName, ...unrelated]) {
    worker.storage.set(name, new Map());
  }

  await worker.activate();
  assert.deepEqual([...worker.storage.keys()].sort(), [cacheName, ...unrelated].sort());
});
