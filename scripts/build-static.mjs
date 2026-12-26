import { lstat, readFile, readdir, realpath, mkdir, mkdtemp, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, basename, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const origin = 'https://turni-artifact.invalid/';
const ownerRecord = JSON.stringify({ kind: 'turni-static-pages-v1', output: 'dist-pages' }) + '\n';
const routes = Object.freeze({ '/': 'index.html', '/index.html': 'index.html',
  '/recovery/': 'recovery/index.html', '/recovery/index.html': 'recovery/index.html', '/404.html': '404.html' });
const templates = new Map([['404.html', 'scripts/static/404.html'], ['_headers', 'scripts/static/_headers']]);

function publicPath(file) {
  if (!/^[A-Za-z0-9_./-]+$/.test(file) || file.split('/').some(part => !part || part.startsWith('.'))
    || /(?:^|\/)(?:tests?|__tests__|fixtures?|docs|supabase|node_modules)(?:\/|$)/i.test(file)
    || /\.(?:test|spec)\./i.test(file)) return false;
  return ['index.html', 'manifest.webmanifest', 'sw.js', '404.html', '_headers', 'recovery/index.html', 'recovery/boot.js'].includes(file)
    || /^src\/.+\.js$/.test(file) || /^styles\/.+\.css$/.test(file)
    || /^icons\/.+\.(?:png|svg|ico|webp|jpe?g|avif)$/.test(file);
}

function assertPublicText(text, file) {
  // Detect concrete private credentials, not the prefix checks in Auth validators.
  if (/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/.test(text)
    || /\b(?:sb_secret_[A-Za-z0-9_-]{20,}|sbp_[A-Za-z0-9]{20,})\b/.test(text)
    || /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/.test(text)) {
    throw new Error(`Private credential pattern in public resource: ${file}`);
  }
}

function referencePath(reference, file, navigation = false) {
  if (reference.startsWith('#')) return null;
  const url = new URL(reference, new URL(file, origin));
  if (url.protocol === 'data:') return null;
  if (url.username || url.password) throw new Error(`URL credentials not allowed in ${file}`);
  if (url.origin !== new URL(origin).origin) {
    if (navigation && ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) return null;
    throw new Error(`External static dependency not supported in ${file}`);
  }
  const target = routes[url.pathname] ?? decodeURIComponent(url.pathname.slice(1));
  if (!publicPath(target)) throw new Error(`Non-public resource reference in ${file}`);
  return target;
}

function javascriptReferences(text, file) {
  const references = [];
  for (const [, path] of text.matchAll(/^[ \t]*(?:import\s+|(?:import|export)\s+[\w$*{},\s]+?\bfrom\s+)['"]([^'"\r\n]+)['"]/gm)) {
    if (!/^(?:\.{1,2}\/|\/)/.test(path)) throw new Error(`Non-local module import in ${file}`);
    references.push(path);
  }
  const urlExpression = String.raw`new\s+URL\s*\(\s*['"]([^'"\r\n]+)['"]\s*,\s*import\.meta\.url\s*\)`;
  const named = new RegExp(String.raw`^[ \t]*const\s+([\w$]+)\s*=\s*${urlExpression}[ \t]*(?:;|$)`, 'gm');
  const urls = new Map(Array.from(text.matchAll(named), ([, name, path]) => [name, path]));
  for (const [, path] of text.matchAll(new RegExp(urlExpression, 'g'))) references.push(path);
  const inline = new RegExp(String.raw`^\s*${urlExpression}(?:\s*\.href)?\s*\)`);
  for (const start of text.matchAll(/\bimport\s*\(/g)) {
    const argument = text.slice(start.index + start[0].length);
    const literal = argument.match(/^\s*['"]([^'"\r\n]+)['"]\s*\)/);
    const variable = argument.match(/^\s*([\w$]+)(?:\s*\.href)?\s*\)/);
    const path = literal?.[1] ?? argument.match(inline)?.[1] ?? urls.get(variable?.[1]);
    if (!path) throw new Error(`Unresolved dynamic import in ${file}`);
    references.push(path);
  }
  return references;
}

async function sourceBytes(root, file) {
  // Reject symlinks/junctions at every level before reading any public bytes.
  let path = root;
  for (const part of file.split('/')) {
    if (!(await readdir(path)).includes(part)) throw new Error(`Missing or case-mismatched resource: ${file}`);
    path = join(path, part);
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) throw new Error(`Symlink/junction resource rejected: ${file}`);
  }
  if (!(await lstat(path)).isFile()) throw new Error(`Resource is not a file: ${file}`);
  return readFile(path);
}

/** Textual graph inspection only: never imports/evaluates the application or SW. */
export async function planStaticArtifact({ rootDir = repositoryRoot } = {}) {
  const root = await realpath(rootDir);
  const files = new Map();
  const navigations = [];
  async function load(file) {
    if (!publicPath(file)) throw new Error('Public resource path rejected');
    if (!files.has(file)) {
      const bytes = await sourceBytes(root, templates.get(file) ?? file);
      if (/\.(?:js|css|html|webmanifest|svg)$/.test(file) || file === '_headers') assertPublicText(bytes.toString('utf8'), file);
      files.set(file, bytes);
    }
    return files.get(file).toString('utf8');
  }
  async function walk(entry) {
    const graph = new Set([entry]);
    for (const file of graph) {
      const text = await load(file);
      const add = reference => {
        const path = referencePath(reference, file);
        if (path) graph.add(path);
      };
      if (file.endsWith('.html')) {
        const html = text.replace(/<!--[\s\S]*?-->/g, '');
        for (const [, reference] of html.matchAll(/<(?:script|link|img|source|input)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/g)) add(reference);
        for (const [, reference] of html.matchAll(/<a\b[^>]*?\bhref=["']([^"']+)["']/g)) {
          const target = referencePath(reference, file, true);
          if (target) navigations.push(target);
        }
      } else if (file.endsWith('.css')) {
        for (const match of text.matchAll(/(?:url\(\s*["']?([^"')\s]+)|@import\s+["']([^"']+)["'])/g)) add(match[1] || match[2]);
      } else if (file.endsWith('.js') && file !== 'sw.js') {
        for (const reference of javascriptReferences(text, file)) add(reference);
        for (const [, reference] of text.matchAll(/serviceWorker\.register\(\s*['"]([^'"]+)['"]/g)) {
          const path = referencePath(reference, 'index.html');
          if (file !== 'src/services/app-update.js' || path !== 'sw.js') throw new Error('Unexpected Service Worker registration');
          graph.add(path);
        }
      } else if (file === 'manifest.webmanifest') {
        const manifest = JSON.parse(text);
        for (const name of ['start_url', 'scope']) {
          if (typeof manifest[name] !== 'string' || new URL(manifest[name], new URL(file, origin)).href !== origin) {
            throw new Error(`Manifest ${name} must resolve to the development origin root`);
          }
        }
        for (const icon of manifest.icons ?? []) add(icon.src);
      }
    }
    return graph;
  }
  const main = await walk('index.html');
  const callback = await walk('recovery/index.html');
  await walk('404.html');
  await load('_headers');
  if (!main.has('sw.js')) throw new Error('Missing root Service Worker registration');
  for (const target of navigations) if (!files.has(target)) throw new Error('Unresolved navigation destination');
  for (const forbidden of ['src/app.js', 'src/services/application-cloud.js', 'src/services/cloud-session-provider.js',
    'src/services/cloud-auth-session.js', 'src/services/storage.js', 'src/services/persistence.js', 'src/services/app-update.js']) {
    if (callback.has(forbidden)) throw new Error('Callback graph crosses the application boundary');
  }
  const index = files.get('index.html').toString('utf8');
  if (!/<meta\s+name="turni-recovery-redirect"\s+content="https:\/\/turni-cloud-dev\.pages\.dev\/recovery\/"\s*>/.test(index)) {
    throw new Error('Recovery email redirect must match the development callback exactly');
  }
  const worker = files.get('sw.js').toString('utf8');
  const documentReference = worker.match(/const APP_DOCUMENT\s*=\s*new URL\(\s*['"]([^'"]+)['"]\s*,\s*APP_SCOPE\s*\)/);
  // The canonical HTTP route / and its physical index.html are the same
  // artifact resource; Pages redirects the latter route to the former.
  if (!documentReference || referencePath(documentReference[1], 'index.html') !== 'index.html') {
    throw new Error('Service Worker document must resolve to the root index');
  }
  const shell = worker.match(/const APP_SHELL\s*=\s*\[([\s\S]*?)\]\s*\.map\(/);
  if (!shell || shell[1].replace(/['"][^'"\r\n]+['"]/g, '').replace(/[\s,]/g, '')) throw new Error('Unsupported precache declaration');
  const precache = Array.from(shell[1].matchAll(/['"]([^'"\r\n]+)['"]/g), ([, path]) => referencePath(path, 'index.html'));
  const mainAssets = [...main].filter(path => path !== 'sw.js').sort();
  if (new Set(precache).size !== precache.length || JSON.stringify([...precache].sort()) !== JSON.stringify(mainAssets)) {
    throw new Error('Precache does not match the main client dependency graph');
  }
  if (!files.has('recovery/boot.js') || !callback.has('src/recovery-page.js')) throw new Error('Incomplete callback route');
  return { root, files, main, callback, precache, routes,
    cacheName: worker.match(/const CACHE_NAME\s*=\s*['"]([^'"]+)['"]/)?.[1] ?? null };
}

async function optionalStat(path) {
  try { return await lstat(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function assertManagedDirectory(root, path) {
  if (dirname(path) !== root || !/^(?:dist-pages|\.dist-pages-(?:stage|backup)-[A-Za-z0-9-]+)$/.test(basename(path))) {
    throw new Error('Build directory is outside its reserved workspace');
  }
  const stat = await lstat(path);
  const resolved = await realpath(path);
  const rel = relative(root, resolved);
  if (stat.isSymbolicLink() || !stat.isDirectory() || rel.startsWith('..' + sep) || rel === '..' || resolve(root, rel) !== resolved) {
    throw new Error('Build directory must be a real directory inside the workspace');
  }
}
async function removeManaged(root, path) {
  await assertManagedDirectory(root, path);
  await rm(path, { recursive: true, force: false });
}

// Windows scanners/indexers can temporarily hold a newly written directory.
// Keep rename atomic: never replace it with a copy/delete workaround.
export async function renameWithRetry(source, target, {
  renameOperation = rename,
  wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
  platform = process.platform
} = {}) {
  const delays = [50, 100, 200, 400, 800];
  for (let attempt = 0; ; attempt++) {
    try { return await renameOperation(source, target); }
    catch (error) {
      if (platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)
        || attempt === delays.length) throw error;
      await wait(delays[attempt]);
    }
  }
}

/** Fixed output, staged replacement, and an ownership record outside public output. */
export async function buildStaticArtifact(options = {}, renameOptions = {}) {
  const move = (source, target) => renameWithRetry(source, target, renameOptions);
  const plan = await planStaticArtifact(options);
  const { root, files } = plan;
  const output = join(root, 'dist-pages');
  const owner = join(root, '.dist-pages-owner.json');
  const existing = await optionalStat(output);
  const ownership = await optionalStat(owner);
  if (ownership && (!ownership.isFile() || ownership.isSymbolicLink()
    || await readFile(owner, 'utf8') !== ownerRecord)) throw new Error('Unexpected build ownership record');
  if (existing) {
    if (!ownership) throw new Error('Existing dist-pages is not owned by this build; no output replaced');
    await assertManagedDirectory(root, output);
  }
  const stage = await mkdtemp(join(root, '.dist-pages-stage-'));
  let backup = null;
  let outputReady = false;
  try {
    for (const file of [...files.keys()].sort()) {
      const target = join(stage, ...file.split('/'));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, files.get(file), { flag: 'wx' });
    }
    if (!ownership) await writeFile(owner, ownerRecord, { flag: 'wx' });
    if (existing) {
      backup = join(root, '.dist-pages-backup-' + randomUUID());
      await move(output, backup);
    }
    await move(stage, output);
    outputReady = true;
    if (backup) { await removeManaged(root, backup); backup = null; }
    return { output: 'dist-pages', files: [...files.keys()].sort(), cacheName: plan.cacheName,
      precacheResources: plan.precache.length, callbackResources: plan.callback.size,
      pwaScope: '/', callbackPath: '/recovery/', recoveryEmailEnabled: true,
      recoveryEmailOrigin: 'https://turni-cloud-dev.pages.dev' };
  } finally {
    if (!outputReady && backup && !(await optionalStat(output))) await move(backup, output);
    if (await optionalStat(stage)) await removeManaged(root, stage);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length > 2) throw new Error('No output overrides supported; build uses dist-pages');
    const result = await buildStaticArtifact();
    console.log(JSON.stringify({ result: 'built', ...result, files: result.files.length }, null, 2));
  } catch (error) {
    // Print controlled diagnostics only, never source buffers or matched credentials.
    console.error('Static artifact build failed:', error.message);
    process.exitCode = 1;
  }
}
