import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const scope = new URL('https://example.test/turni/');
const preferencesPath = 'src/services/calendar-preferences.js';
const preferencesUrl = new URL(preferencesPath, scope);
const preferencesSource = readFileSync(new URL('../' + preferencesPath, import.meta.url), 'utf8');
const workerSource = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const cacheDeclaration = workerSource.match(/^const CACHE_NAME\s*=\s*['"](turni-gloria-v(\d+))['"];/m);
assert.ok(cacheDeclaration, 'Il worker deve dichiarare una cache versionata di Turni');
const [, cacheName, cacheVersion] = cacheDeclaration;
const previousCacheName = 'turni-gloria-v' + (BigInt(cacheVersion) - 1n);
const olderCacheName = 'turni-gloria-v' + (BigInt(cacheVersion) - 2n);

function javascriptDependencies(source, file) {
  // Match the repository's literal imports and const URL references, not arbitrary JS expressions.
  const dependencies = [];
  const addModuleSpecifier = path => {
    if (/^(?:\.{1,2}\/|\/)/.test(path)) dependencies.push(path);
  };
  const staticImports = /^[ \t]*(?:import\s+|(?:import|export)\s+[\w$*{},\s]+?\bfrom\s+)['"]([^'"\r\n]+)['"]/gm;
  for (const [, path] of source.matchAll(staticImports)) addModuleSpecifier(path);

  const relativeUrl = String.raw`new\s+URL\s*\(\s*['"]([^'"\r\n]+)['"]\s*,\s*import\.meta\.url\s*\)`;
  const declarations = new RegExp(String.raw`^[ \t]*const\s+([\w$]+)\s*=\s*${relativeUrl}[ \t]*(?:;|$)`, 'gm');
  const urlsByName = new Map(Array.from(source.matchAll(declarations), ([, name, path]) => [name, path]));
  const inlineUrl = new RegExp(String.raw`^\s*${relativeUrl}(?:\s*\.href)?\s*\)`);

  for (const start of source.matchAll(/\bimport\s*\(/g)) {
    const argument = source.slice(start.index + start[0].length);
    const literal = argument.match(/^\s*['"]([^'"\r\n]+)['"]\s*\)/);
    if (literal) {
      addModuleSpecifier(literal[1]);
      continue;
    }
    const variable = argument.match(/^\s*([\w$]+)(?:\s*\.href)?\s*\)/);
    const path = argument.match(inlineUrl)?.[1] ?? urlsByName.get(variable?.[1]);
    assert.ok(path, `${file}: import dinamico non risolvibile staticamente: ${argument.split(/\r?\n/, 1)[0].trim()}`);
    dependencies.push(path);
  }
  return dependencies;
}

function appResourceUrls() {
  const documentUrl = new URL('index.html', scope).href;
  const resources = new Set([documentUrl]);

  function addLocal(reference, parent) {
    const url = new URL(reference, parent);
    if (url.href.startsWith(scope.href)) resources.add(url.href);
  }

  for (const resource of resources) {
    if (!/\.(?:html|css|m?js|webmanifest)$/.test(resource)) continue;
    const file = resource.slice(scope.href.length);
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    if (file.endsWith('.html')) {
      for (const match of source.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g)) {
        addLocal(match[1], resource);
      }
    } else if (file.endsWith('.css')) {
      const references = /(?:url\(\s*["']?([^"')\s]+)|@import\s+["']([^"']+)["'])/g;
      for (const match of source.matchAll(references)) addLocal(match[1] || match[2], resource);
    } else if (/\.m?js$/.test(file)) {
      for (const path of javascriptDependencies(source, file)) addLocal(path, resource);
    } else {
      for (const icon of JSON.parse(source).icons) addLocal(icon.src, resource);
    }
  }

  return resources;
}

function installedBody(resource) {
  return resource === preferencesUrl.href ? preferencesSource : 'installed ' + new URL(resource).pathname;
}

function createWorker(workerScope = scope) {
  const handlers = new Map();
  const storage = new Map();
  const networkCalls = [];
  const unavailable = new Set();
  const lifecycleCalls = [];
  const networkOptions = [];
  let redirectDocument = false;
  let online = true;
  let networkVersion = 'installed';
  let installRequests = [];

  async function fetch(request, options) {
    if (typeof request === 'string') request = { url: request };
    networkCalls.push(request.url);
    networkOptions.push(options);
    if (!online) throw new TypeError('Network unavailable');
    if (unavailable.has(request.url)) return new Response('Not found', { status: 404 });
    const path = new URL(request.url).pathname;
    const body = networkVersion === 'installed' ? installedBody(request.url) : networkVersion + ' ' + path;
    const headers = request.url === preferencesUrl.href ? { 'Content-Type': 'text/javascript; charset=utf-8' } : undefined;
    const response = new Response(body, { headers });
    if (redirectDocument && path === workerScope.pathname) Object.defineProperty(response, 'redirected', { value: true });
    return response;
  }

  runInNewContext(workerSource, {
    URL,
    Request,
    Response,
    fetch,
    self: {
      registration: { scope: workerScope.href },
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
    const request = { url: new URL(path, workerScope).href, mode, method };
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
    networkOptions,
    unavailable,
    lifecycleCalls,
    handlesMessages: () => handlers.has('message'),
    get installRequests() { return installRequests; },
    goOffline() { online = false; },
    redirectDocument() { redirectDocument = true; },
    deployNewNetworkVersion() { networkVersion = 'updated'; }
  };
}

test('il rilevatore segue gli import statici, dinamici letterali e tramite URL', () => {
  const source = [
    "import {",
    "  value",
    "} from './static.js';",
    "import '../side-effect.js';",
    "import('./literal.js');",
    "const moduleUrl = new URL('via-url.js', import.meta.url)",
    "import(moduleUrl.href);",
    "import(new URL('./inline.js', import.meta.url).href);",
    "const unusedUrl = new URL('./unused.js', import.meta.url);"
  ].join('\n');

  assert.deepEqual(javascriptDependencies(source, 'fixture.js'), [
    './static.js', '../side-effect.js', './literal.js', 'via-url.js', './inline.js'
  ]);
  assert.throws(
    () => javascriptDependencies('import(getModulePath());', 'fixture.js'),
    /fixture\.js: import dinamico non risolvibile staticamente/
  );
});

test('il precache include tutte le risorse locali dichiarate e gli import transitivi', async () => {
  const worker = createWorker();
  await worker.install();

  const requests = worker.installRequests;
  const urls = new Set(requests.map(request => request.url));
  const expected = appResourceUrls();
  assert.equal(cacheName, 'turni-gloria-v66');
  assert.equal(requests.length, 55);
  assert.equal(urls.size, requests.length, 'Ogni risorsa deve comparire una sola volta');
  assert.ok(expected.has(preferencesUrl.href), 'Il grafo degli import deve scoprire il modulo delle preferenze');
  assert.ok(urls.has(preferencesUrl.href), 'Il precache deve includere il modulo delle preferenze');
  expected.delete(new URL('index.html', scope).href);
  expected.add(scope.href);
  assert.deepEqual(urls, expected);
  for (const url of urls) {
    const file = url.slice(scope.href.length) || 'index.html';
    assert.ok(statSync(new URL('../' + file, import.meta.url)).isFile(), file);
  }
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
  worker.unavailable.add(preferencesUrl.href);

  await assert.rejects(worker.install(), /calendar-preferences\.js/);
  assert.equal(worker.storage.get(previousCacheName), previous);
  assert.deepEqual([...previous.keys()], [index]);
  assert.equal(await previous.get(index).text(), 'previous document');
  assert.equal(worker.storage.get(cacheName)?.size ?? 0, 0);
});

test('il worker lascia al browser la scelta di quando attivarsi e acquisire il controllo', async () => {
  const worker = createWorker();
  const appUrl = new URL('src/app.js', scope).href;
  const previous = new Map([[appUrl, new Response('previous app')]]);
  worker.storage.set(previousCacheName, previous);

  await worker.install();
  assert.equal(worker.handlesMessages(), false);
  assert.deepEqual(worker.lifecycleCalls, []);
  assert.equal(worker.storage.get(previousCacheName), previous);
  assert.deepEqual([...previous.keys()], [appUrl]);
  assert.equal(await previous.get(appUrl).text(), 'previous app');

  // Installation alone (the waiting phase) must not purge the active cache
  // or trigger activation, even when a newer network resource is readable.
  worker.deployNewNetworkVersion();
  assert.equal(await (await worker.request('./src/app.js').response).text(), 'updated /turni/src/app.js');
  assert.equal(worker.storage.get(previousCacheName), previous);
  assert.deepEqual(worker.lifecycleCalls, []);

  await worker.activate();
  assert.deepEqual(worker.lifecycleCalls, []);
  assert.equal(worker.storage.has(previousCacheName), false);
  assert.equal(worker.storage.get(cacheName).size, worker.installRequests.length);
});

test('il bootstrap autonomo registra il worker ma un cambio di controller non ricarica la pagina', async () => {
  const appSource = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const registrationSource = readFileSync(new URL('../src/services/app-update.js', import.meta.url), 'utf8');
  assert.doesNotMatch(appSource, /serviceWorker\.register\s*\(/);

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
    document: { readyState: 'loading', addEventListener() {} },
    window: {
      addEventListener(name, callback) {
        assert.equal(name, 'load');
        loadHandler = callback;
      },
      location: { reload() { reloadCalls++; } }
    }
  }, { filename: 'src/services/app-update.js' });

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
    assert.equal(await (await response).text(), 'installed /turni/');
  }

  for (const resource of appResourceUrls()) {
    if (resource.endsWith('/index.html')) continue;
    const { intercepted, response } = worker.request(resource);
    assert.equal(intercepted, true, resource);
    assert.equal(await (await response).text(), installedBody(resource));
  }
  assert.equal(worker.networkCalls.length, 3 + appResourceUrls().size - 1);
});

test('il modulo delle preferenze rimane JavaScript dopo il tentativo di rete offline', async () => {
  const worker = createWorker();
  await worker.install();
  worker.goOffline();
  worker.networkCalls.length = 0;

  assert.ok(worker.storage.get(cacheName).has(preferencesUrl.href));
  const { intercepted, response } = worker.request(preferencesUrl.href);
  assert.equal(intercepted, true);
  const cached = await response;
  assert.equal(cached.status, 200);
  assert.match(cached.headers.get('Content-Type'), /^text\/javascript\b/);
  assert.equal(await cached.text(), preferencesSource);
  assert.deepEqual(worker.networkCalls, [preferencesUrl.href]);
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

test('online HTML e asset nuovi prevalgono senza modificare la shell offline installata', async () => {
  const worker = createWorker();
  await worker.install();
  worker.deployNewNetworkVersion();
  worker.networkCalls.length = 0;
  worker.networkOptions.length = 0;

  const navigation = worker.request('./', { mode: 'navigate' });
  assert.equal(await (await navigation.response).text(), 'updated /turni/');
  for (const resource of appResourceUrls()) {
    if (resource.endsWith('/index.html')) continue;
    const { response } = worker.request(resource + '?source=release');
    assert.equal(await (await response).text(), 'updated ' + new URL(resource).pathname);
    assert.equal(await worker.storage.get(cacheName).get(resource).clone().text(), installedBody(resource));
  }
  assert.ok(worker.networkOptions.every(options => options.cache === 'no-cache'));
  worker.goOffline();
  assert.equal(await (await worker.request('./', { mode: 'navigate' }).response).text(), 'installed /turni/');
});

test('Pages alla radice: alias index e query usano /, con redirect seguito reso navigabile', async () => {
  const worker = createWorker(new URL('https://example.test/'));
  await worker.install();
  worker.deployNewNetworkVersion();
  worker.redirectDocument();
  worker.networkCalls.length = 0;
  for (const path of ['/', '/index.html', '/index.html?view=calendar']) {
    const response = await worker.request(path, { mode: 'navigate' }).response;
    assert.equal(response.redirected, false);
    assert.equal(await response.text(), 'updated /');
  }
  assert.deepEqual(worker.networkCalls, Array(3).fill('https://example.test/'));
  worker.goOffline();
  assert.equal(await (await worker.request('/index.html', { mode: 'navigate' }).response).text(), 'installed /');
});

test('un errore HTTP non viene nascosto dalla copia installata', async () => {
  const worker = createWorker();
  await worker.install();
  worker.unavailable.add(preferencesUrl.href);
  assert.equal((await worker.request(preferencesUrl.href).response).status, 404);
  assert.equal(await worker.storage.get(cacheName).get(preferencesUrl.href).clone().text(), preferencesSource);
});

test('richieste estranee, altre navigazioni e richieste non GET passano al browser', async () => {
  const worker = createWorker();
  await worker.install();
  for (const [path, options] of [
    ['https://other.example/turni/src/app.js'],
    ['/other-app/index.html', { mode: 'navigate' }],
    ['./pagina-inesistente', { mode: 'navigate' }],
    ['./recovery/?code=synthetic-code', { mode: 'navigate' }],
    ['./recovery/index.html?code=synthetic-code', { mode: 'navigate' }],
    ['./recovery/boot.js'],
    ['./auth/v1/user'],
    ['./rest/v1/calendars'],
    ['./rest/v1/rpc/read_calendar_snapshot'],
    ['https://project.example/auth/v1/token?grant_type=pkce', { method: 'POST' }],
    ['./src/non-precaricato.js'],
    ['./styles/non-precaricato.css'],
    ['./src/app.js', { method: 'POST' }]
  ]) {
    const { intercepted, response } = worker.request(path, options);
    assert.equal(intercepted, false, path);
    await response;
  }
});

test('offline le risorse sconosciute e fuori scope falliscono senza fallback HTML', async () => {
  const worker = createWorker();
  await worker.install();
  worker.goOffline();
  worker.networkCalls.length = 0;

  const paths = [
    './src/non-precaricato.js',
    './styles/non-precaricato.css',
    '/other-app/index.html',
    'https://other.example/turni/src/app.js'
  ];
  for (const path of paths) {
    const options = path.endsWith('.html') ? { mode: 'navigate' } : undefined;
    const { intercepted, response } = worker.request(path, options);
    assert.equal(intercepted, false, path);
    await assert.rejects(response, /Network unavailable/);
  }
  assert.deepEqual(worker.networkCalls, paths.map(path => new URL(path, scope).href));
});

test('l’attivazione elimina solo le vecchie cache versionate di Turni', async () => {
  const worker = createWorker();
  const unrelated = ['another-pwa-v9', 'turni-gloria-vendor'];
  for (const name of [previousCacheName, olderCacheName, ...unrelated]) {
    worker.storage.set(name, new Map());
  }

  await worker.install();
  assert.deepEqual([...worker.storage.keys()].sort(), [cacheName, previousCacheName, olderCacheName, ...unrelated].sort());
  await worker.activate();
  assert.deepEqual([...worker.storage.keys()].sort(), [cacheName, ...unrelated].sort());
});
