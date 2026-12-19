import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeBackup } from '../src/components/backup.js';

function setup(t, exportData) {
  const saved = new Map(['document', 'URL'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  t.after(() => { for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
  } });
  let handler;
  const button = { disabled: false, isConnected: true, addEventListener(_name, fn) { handler = fn; }, getClientRects: () => [{}], focus() {} };
  const status = { textContent: '' };
  const panel = { active: true, classList: { contains: () => panel.active } };
  const links = [];
  const body = {};
  const doc = { body, activeElement: body, getElementById(id) { return ({ downloadBackup: button, backupStatus: status, settingsPanel: panel })[id]; }, createElement() { const link = { click() { this.clicked = true; } }; links.push(link); return link; } };
  const blobs = [], revoked = [];
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'URL', { configurable: true, value: { createObjectURL(blob) { blobs.push(blob); return 'blob:backup'; }, revokeObjectURL(url) { revoked.push(url); } } });
  const coordinator = { busy: false };
  const ui = initializeBackup(coordinator, exportData);
  return { button, status, panel, links, blobs, revoked, coordinator, ui, click: () => handler() };
}

test('download JSON usa data locale, MIME, contenuto e rilascia URL', async t => {
  const ui = setup(t, async () => '{"format":"turni-backup"}');
  await ui.click();
  const now = new Date();
  const date = [now.getFullYear(), String(now.getMonth()+1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  assert.equal(ui.links[0].download, `turni-backup-${date}.json`);
  assert.equal(ui.links[0].clicked, true);
  assert.equal(ui.blobs[0].type, 'application/json;charset=utf-8');
  assert.equal(await ui.blobs[0].text(), '{"format":"turni-backup"}');
  assert.deepEqual(ui.revoked, ['blob:backup']);
  assert.equal(ui.button.disabled, false);
  assert.match(ui.status.textContent, /avviato/);
});

test('impedisce clic ripetuti e annulla il download se si lascia la sezione', async t => {
  let resolve, calls = 0;
  const ui = setup(t, () => { calls++; return new Promise(r => { resolve = r; }); });
  const pending = ui.click();
  assert.equal(ui.button.disabled, true);
  assert.match(ui.status.textContent, /Preparazione/);
  await ui.click();
  assert.equal(calls, 1);
  ui.ui.leave();
  ui.panel.active = false;
  resolve('{}');
  await pending;
  assert.equal(ui.links.length, 0);
  assert.equal(ui.button.disabled, false);
  assert.equal(ui.status.textContent, '');
});

test('errori di esportazione e API mancanti consentono di riprovare', async t => {
  let fails = true;
  const ui = setup(t, async () => { if (fails) throw new Error('dettagli interni'); return '{}'; });
  await ui.click();
  assert.match(ui.status.textContent, /Impossibile scaricare/);
  assert.doesNotMatch(ui.status.textContent, /dettagli interni/);
  assert.equal(ui.button.disabled, false);
  fails = false;
  const create = URL.createObjectURL;
  delete URL.createObjectURL;
  await ui.click();
  assert.equal(ui.links.length, 0);
  assert.equal(ui.button.disabled, false);
  URL.createObjectURL = create;
  await ui.click();
  assert.equal(ui.links.length, 1);
});
