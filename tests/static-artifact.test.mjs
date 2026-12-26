import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, unlink, rm, realpath, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { buildStaticArtifact, planStaticArtifact, renameWithRetry } from '../scripts/build-static.mjs';

const sourcePlan = await planStaticArtifact();
const templateSources = new Map([['404.html', 'scripts/static/404.html'], ['_headers', 'scripts/static/_headers']]);
async function fixture(t) {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, 'turni-static-'));
  t.after(async () => {
    const resolved = await realpath(root);
    assert.equal(dirname(resolved), parent);
    assert.ok(basename(resolved).startsWith('turni-static-'));
    await rm(resolved, { recursive: true });
  });
  async function put(file, content) {
    const path = join(root, ...file.split('/'));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  for (const [file, bytes] of sourcePlan.files) await put(templateSources.get(file) ?? file, bytes);
  return { root, put, build: renameOptions => buildStaticArtifact({ rootDir: root }, renameOptions),
    read: file => readFile(join(root, ...file.split('/')), 'utf8') };
}
async function inventory(root, prefix = '') {
  const files = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await inventory(join(root, entry.name), path + '/'));
    else files.push(path);
  }
  return files.sort();
}

test('artifact contains the two entry graphs, exact precache, 404 and headers, with unchanged public bytes', async t => {
  const s = await fixture(t);
  const result = await s.build();
  for (const required of ['index.html', 'sw.js', 'manifest.webmanifest', 'icons/logoIcon.png',
    'styles/base.css', 'src/app.js', 'src/services/calendar-preferences.js', 'recovery/index.html',
    'recovery/boot.js', 'src/recovery-page.js', 'src/components/recovery.js',
    'src/services/recovery-callback.js', 'src/services/recovery-session.js', '404.html', '_headers']) {
    assert.ok(result.files.includes(required), required);
  }
  assert.deepEqual(await inventory(join(s.root, 'dist-pages')), [...sourcePlan.files.keys()].sort());
  assert.equal(result.precacheResources, sourcePlan.precache.length);
  assert.equal(result.pwaScope, '/');
  assert.equal(result.callbackPath, '/recovery/');
  assert.equal(result.recoveryEmailEnabled, true);
  assert.equal(result.recoveryEmailOrigin, 'https://turni-cloud-dev.pages.dev');
  for (const [file, expected] of sourcePlan.files) {
    const bytes = await readFile(join(s.root, 'dist-pages', ...file.split('/')));
    assert.ok(bytes.equals(expected), file);
  }
});

test('private and unused files cannot enter output through a directory copy', async t => {
  const s = await fixture(t);
  for (const file of ['tests/private.test.mjs', 'docs/internal.md', 'supabase/migrations/private.sql',
    'supabase/.temp/project-ref', '.env', 'server.js', 'web-share-diagnostica.html', 'icons/unused.svg']) {
    await s.put(file, 'synthetic private or unused fixture');
  }
  const result = await s.build();
  assert.deepEqual(result.files, [...sourcePlan.files.keys()].sort());
  assert.equal(result.files.includes('.dist-pages-owner.json'), false);
});

test('repeated build replaces only owned output and removes stale generated files', async t => {
  const s = await fixture(t);
  const first = await s.build();
  await s.put('dist-pages/stale-generated.js', 'synthetic stale output');
  const second = await s.build();
  assert.deepEqual(second, first);
  assert.deepEqual(await inventory(join(s.root, 'dist-pages')), first.files);
  assert.equal((await readdir(s.root)).some(name => /^\.dist-pages-(stage|backup)-/.test(name)), false);
});

test('Windows transient rename locks retry with a bounded delay', async () => {
  for (const code of ['EPERM', 'EACCES', 'EBUSY']) {
    const waits = [];
    let calls = 0;
    await renameWithRetry('source', 'target', { platform: 'win32',
      wait: async ms => { waits.push(ms); },
      renameOperation: async (source, target) => {
        assert.equal(source, 'source'); assert.equal(target, 'target');
        if (++calls < 3) throw Object.assign(new Error('synthetic lock'), { code });
      } });
    assert.equal(calls, 3);
    assert.deepEqual(waits, [50, 100]);
  }
});

test('permanent Windows errors stop after six attempts; other errors and platforms are not retried', async () => {
  for (const [platform, code, expectedCalls] of [['win32', 'EPERM', 6], ['win32', 'ENOENT', 1], ['linux', 'EPERM', 1]]) {
    let calls = 0;
    const waits = [];
    const failure = Object.assign(new Error('synthetic rename failure'), { code });
    await assert.rejects(renameWithRetry('source', 'target', { platform,
      wait: async ms => { waits.push(ms); },
      renameOperation: async () => { calls++; throw failure; }
    }), error => error === failure);
    assert.equal(calls, expectedCalls);
    assert.equal(waits.length, expectedCalls - 1);
  }
});

test('a transient stage publication lock preserves the atomic output and cleans staging', async t => {
  const s = await fixture(t);
  await s.build();
  let blocked = false;
  await s.build({ platform: 'win32', wait: async () => {},
    renameOperation: async (source, target) => {
      if (!blocked && basename(source).startsWith('.dist-pages-stage-')) {
        blocked = true;
        throw Object.assign(new Error('synthetic scanner lock'), { code: 'EPERM' });
      }
      await rename(source, target);
    } });
  assert.equal(blocked, true);
  assert.equal(await s.read('dist-pages/index.html'), sourcePlan.files.get('index.html').toString());
  assert.equal((await readdir(s.root)).some(name => /^\.dist-pages-(stage|backup)-/.test(name)), false);
});

test('exhausted publication retries restore the previous output and remove the failed stage', async t => {
  const s = await fixture(t);
  await s.build();
  await s.put('dist-pages/previous-marker.txt', 'synthetic previous output');
  let failures = 0;
  await assert.rejects(s.build({ platform: 'win32', wait: async () => {},
    renameOperation: async (source, target) => {
      if (basename(source).startsWith('.dist-pages-stage-')) {
        failures++;
        throw Object.assign(new Error('synthetic persistent lock'), { code: 'EPERM' });
      }
      await rename(source, target);
    } }), /synthetic persistent lock/);
  assert.equal(failures, 6);
  assert.equal(await s.read('dist-pages/previous-marker.txt'), 'synthetic previous output');
  assert.equal((await readdir(s.root)).some(name => /^\.dist-pages-(stage|backup)-/.test(name)), false);
});

test('an existing directory without ownership is preserved', async t => {
  const s = await fixture(t);
  await s.put('dist-pages/preserve.txt', 'synthetic user content');
  await assert.rejects(s.build(), /not owned/);
  assert.equal(await s.read('dist-pages/preserve.txt'), 'synthetic user content');
});

test('unexpected ownership metadata stops replacement', async t => {
  const s = await fixture(t);
  await s.put('dist-pages/preserve.txt', 'synthetic user content');
  await s.put('.dist-pages-owner.json', '{"kind":"unrelated"}');
  await assert.rejects(s.build(), /Unexpected build ownership/);
  assert.equal(await s.read('dist-pages/preserve.txt'), 'synthetic user content');
});

test('missing callback dependency preserves the last completed output', async t => {
  const s = await fixture(t);
  await s.build();
  const old = await s.read('dist-pages/index.html');
  await unlink(join(s.root, 'src', 'recovery-page.js'));
  await assert.rejects(s.build(), /Missing or case-mismatched resource/);
  assert.equal(await s.read('dist-pages/index.html'), old);
});

test('unresolved dynamic imports fail instead of silently omitting resources', async t => {
  const s = await fixture(t);
  await s.put('src/recovery-page.js', 'export const page = () => import(unknownPath);');
  await assert.rejects(s.build(), /Unresolved dynamic import/);
});

test('a reference to a private path fails instead of publishing the referenced file', async t => {
  const s = await fixture(t);
  await s.put('src/recovery-page.js', "import '../supabase/config.jsonc';");
  await assert.rejects(s.build(), /Non-public resource reference/);
});

test('concrete private credential patterns stop the build without printing their values', async t => {
  const s = await fixture(t);
  const syntheticCredential = 'sb_secret_' + 'A'.repeat(32);
  await s.put('src/recovery-page.js', `export const accidentalCredential = '${syntheticCredential}';`);
  await assert.rejects(s.build(), error => /Private credential pattern/.test(error.message)
    && !error.message.includes(syntheticCredential));
});

test('manifest root scope and start URL are checked without rewriting the manifest', async t => {
  const s = await fixture(t);
  const manifest = JSON.parse(await s.read('manifest.webmanifest'));
  manifest.scope = '/Turni/';
  await s.put('manifest.webmanifest', JSON.stringify(manifest));
  await assert.rejects(s.build(), /Manifest scope/);
});

test('precache drift is rejected before output replacement', async t => {
  const s = await fixture(t);
  const worker = await s.read('sw.js');
  await s.put('sw.js', worker.replace("  './styles/base.css',", ''));
  await assert.rejects(s.build(), /Precache does not match/);
});

test('Service Worker root document cannot point at a different route', async t => {
  const s = await fixture(t);
  const worker = await s.read('sw.js');
  await s.put('sw.js', worker.replace("new URL('./', APP_SCOPE)", "new URL('./recovery/index.html', APP_SCOPE)"));
  await assert.rejects(s.build(), /Service Worker document must resolve/);
});

test('the main recovery email redirect cannot target another deployment', async t => {
  const s = await fixture(t);
  const html = await s.read('index.html');
  await s.put('index.html', html.replace('name="turni-recovery-redirect" content="https://turni-cloud-dev.pages.dev/recovery/"',
    'name="turni-recovery-redirect" content="https://example.invalid/recovery/"'));
  await assert.rejects(s.build(), /Recovery email redirect must match/);
});

test('callback graph cannot initialize the ordinary application', async t => {
  const s = await fixture(t);
  const entry = await s.read('src/recovery-page.js');
  await s.put('src/recovery-page.js', "import './app.js';\n" + entry);
  await assert.rejects(s.build(), /Callback graph crosses/);
});

test('case-sensitive paths are checked even on Windows', async t => {
  const s = await fixture(t);
  const entry = await s.read('src/recovery-page.js');
  await s.put('src/recovery-page.js', entry.replace("'./components/recovery.js'", "'./components/Recovery.js'"));
  await assert.rejects(s.build(), /Missing or case-mismatched resource/);
});

test('root and recovery routes use real documents; 404 never boots Auth or rewrites navigation', () => {
  assert.equal(sourcePlan.routes['/'], 'index.html');
  assert.equal(sourcePlan.routes['/recovery/'], 'recovery/index.html');
  assert.equal(sourcePlan.routes['/recovery/index.html'], 'recovery/index.html');
  assert.ok(sourcePlan.callback.has('recovery/boot.js'));
  const missing = sourcePlan.files.get('404.html').toString('utf8');
  assert.match(missing, /href="\/styles\/base.css"/);
  assert.match(missing, /href="\/"/);
  assert.doesNotMatch(missing, /<script|http-equiv="refresh"/i);
  assert.equal(sourcePlan.files.has('_redirects'), false);
  assert.match(sourcePlan.files.get('_headers').toString('utf8'), /\/recovery\/\*\s+Cache-Control: no-store\s+Referrer-Policy: no-referrer/);
});
