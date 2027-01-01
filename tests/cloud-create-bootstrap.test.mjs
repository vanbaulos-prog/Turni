import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createApplicationCloud } from '../src/services/application-cloud.js';
import { createApplicationPersistence } from '../src/services/persistence.js';
import { applyCalendarPermissions, canEditCloudShift } from '../src/services/calendar-permissions.js';
import { createCloudCalendarInterface } from '../src/components/cloud-calendar-create.js';
import { createDefaultShiftTypes } from '../src/services/storage.js';
import { createOperationCoordinator } from '../src/services/operation-coordinator.js';
import { activateCloudCalendar } from '../src/services/context-publication.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const D = '44444444-4444-4444-8444-444444444444';
const json = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture() {
  const calls = [], writes = [], localCalls = [];
  let ids = 0, committed = false, payload;
  const controls = { create: null, catalog: null, snapshot: null, user: null };
  const cloud = createApplicationCloud();
  cloud.configure({ url: 'https://project.example', publishableKey: 'sb_publishable_test',
    createOperationId: () => '50000000-0000-4000-8000-' + String(++ids).padStart(12, '0'),
    fetch: async (url, init) => {
      calls.push(url);
      if (url.includes('/token?')) {
        const body = JSON.parse(init.body), id = body.email?.startsWith('b@') || body.refresh_token?.endsWith(B) ? B : A;
        return json({ access_token: 'access-' + id, refresh_token: 'refresh-' + id,
          expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id } });
      }
      if (url.endsWith('/user')) {
        const id = init.headers.Authorization.endsWith(B) ? B : A;
        if (controls.user) await controls.user(id);
        return json({ id, role: 'authenticated', email_confirmed_at: '2026-01-01T00:00:00Z' });
      }
      if (url.includes('/logout')) return json(null, 204);
      if (url.endsWith('/create_calendar')) {
        writes.push({ body: init.body, authorization: init.headers.Authorization });
        payload = JSON.parse(init.body);
        const success = () => { committed = true; return json({ ok: true, calendarId: C, revision: 0 }); };
        return controls.create ? controls.create(success) : success();
      }
      if (url.endsWith('/read_calendar_catalog')) {
        if (controls.catalog) return controls.catalog();
        return json(committed ? [{ id: C, name: payload.p_name, ownerId: A, ownerDisplayName: null, role: 'owner', revision: 0 }] : []);
      }
      if (url.endsWith('/read_calendar_snapshot')) return controls.snapshot ? controls.snapshot() : json(committed ? {
        calendar: { id: C, name: payload.p_name, originId: D, revision: 0 }, revision: 0,
        shiftTypes: payload.p_shift_types, shifts: {}
      } : null);
      if (url.endsWith('/save_calendar_snapshot')) return json({ ok: true, revision: 1 });
      assert.fail('Unexpected controlled endpoint');
    } });
  const local = {
    createCalendar: async input => { localCalls.push(input); return { ok: true, calendar: { id: 'local' } }; },
    saveCalendarState: async () => ({ ok: true, revision: 8 })
  };
  const boundary = createApplicationPersistence({ cloudProvider: cloud, cloudSaveAdapter: cloud, cloudCreateAdapter: cloud, local });
  const select = (id = D, role = 'owner') => boundary.applicationContext.selectCalendar(boundary.applicationContext.getContext(), id, role);
  const login = async (account = 'a') => {
    const result = await cloud.signIn(account + '@example.invalid', 'synthetic-password');
    boundary.transition('supabase'); return result;
  };
  const prepare = input => boundary.cloudCreate.prepareCreateAttempt(input ?? { name: 'Synthetic', shiftTypes: [] });
  return { cloud, boundary, controls, calls, writes, localCalls, select, login, prepare, ids: () => ids };
}

test('create bootstrap: lazy verified ordinary session; explicit route confirms reads without selecting or mutating state', async () => {
  const f = fixture();
  assert.equal(f.calls.length, 0);
  assert.equal((await f.prepare()).code, 'cloud-create-not-allowed');
  await f.login(); assert.equal(f.calls.filter(url => url.endsWith('/user')).length, 2);
  const before = f.boundary.applicationContext.getContext();
  const input = { name: ' Synthetic ', shiftTypes: [{ id: 'M', code: 'M', description: 'Morning', color: '#123456' }] };
  const prepared = await f.prepare(input);
  assert.equal(prepared.outcome, 'prepared'); assert.equal(f.calls.filter(url => url.endsWith('/user')).length, 3);
  assert.equal(f.writes.length, 0); input.name = 'Changed after prepare'; input.shiftTypes[0].description = 'Changed';
  const result = await f.boundary.cloudCreate.createCalendar(prepared.attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.revision, 0); assert.equal(result.refresh.ok, true);
  assert.equal(result.data.snapshot.calendar.name, 'Synthetic'); assert.equal(result.data.snapshot.shiftTypes[0].description, 'Morning');
  assert.equal(result.data.catalog[0].id, C); assert.equal(result.calendarId, C);
  assert.equal(f.boundary.cloudCreate.isCurrent(result), true); assert.equal(f.boundary.cloudCreate.isCurrent({ ...result }), false);
  assert.deepEqual(f.boundary.applicationContext.getContext(), before);
  assert.equal(f.writes[0].authorization, 'Bearer access-' + A); assert.equal(f.localCalls.length, 0);
});

test('create bootstrap: uncertainty preserves exact attempt, blocks replacement, double click deduplicates and replay only is explicit', async () => {
  const f = fixture(), entered = deferred(), gate = deferred(); let count = 0;
  f.controls.create = async success => {
    if (++count === 1) { success(); entered.resolve(); await gate.promise; throw new Error('simulated delivery loss'); }
    return success();
  };
  await f.login(); const { attempt } = await f.prepare();
  const pending = f.boundary.cloudCreate.createCalendar(attempt); await entered.promise;
  assert.equal(f.boundary.cloudCreate.createCalendar(attempt), pending);
  assert.equal(f.boundary.busy, true); assert.throws(() => f.boundary.transition('local'), { code: 'operation-pending' });
  gate.resolve(); const uncertain = await pending;
  assert.equal(uncertain.outcome, 'uncertain'); assert.equal(uncertain.receipt, undefined);
  assert.equal(f.boundary.cloudCreate.isCurrent(uncertain), false); assert.equal(f.boundary.busy, false);
  assert.equal((await f.prepare({ name: 'Replacement' })).code, 'create-outcome-pending'); assert.equal(f.ids(), 1);
  assert.equal((await f.boundary.cloudCreate.createCalendar(attempt)).code, 'create-replay-required');
  const result = await f.boundary.cloudCreate.replayCreateAttempt(attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.refresh.ok, true);
  assert.equal(f.writes.length, 2); assert.equal(f.writes[0].body, f.writes[1].body); assert.equal(f.ids(), 1);
});

test('create bootstrap: confirmed creation survives failed reads; read recovery never repeats RPC', async () => {
  const f = fixture(); await f.login(); const { attempt } = await f.prepare();
  f.controls.catalog = () => { throw new Error('controlled read failure'); };
  const confirmed = await f.boundary.cloudCreate.createCalendar(attempt);
  assert.equal(confirmed.outcome, 'confirmed'); assert.equal(confirmed.refresh.ok, false);
  assert.equal(confirmed.data, undefined); assert.equal(f.boundary.cloudCreate.isCurrent(confirmed), true);
  f.controls.catalog = null;
  const loaded = await f.boundary.cloudCreate.readCreatedCalendar(attempt);
  assert.equal(loaded.refresh.ok, true); assert.equal(loaded.calendarId, C);
  assert.equal(f.boundary.cloudCreate.isCurrent(loaded), true);
  assert.equal(f.boundary.cloudCreate.isCurrent(confirmed), false);
  await f.boundary.cloudCreate.replayCreateAttempt(attempt);
  assert.equal(f.writes.length, 1);
});

test('create bootstrap: snapshot delivery failure also keeps receipt, and ordinary catalog reads do not invalidate creation recovery', async () => {
  const f = fixture(); await f.login(); const { attempt } = await f.prepare();
  f.controls.snapshot = () => { throw new Error('controlled snapshot failure'); };
  const result = await f.boundary.cloudCreate.createCalendar(attempt);
  assert.equal(result.outcome, 'confirmed'); assert.equal(result.refresh.ok, false); assert.equal(result.receipt.calendarId, C);
  assert.equal(f.boundary.cloudCreate.isCurrent(result), true);
  assert.equal((await f.boundary.persistence.listCalendars())[0].id, C);
  assert.equal(f.boundary.cloudCreate.isCurrent(result), true);
  f.controls.snapshot = null;
  assert.equal((await f.boundary.cloudCreate.readCreatedCalendar(attempt)).refresh.ok, true);
  assert.equal(f.writes.length, 1);
});

test('create bootstrap: calendar change during post-commit reads suppresses receipt and does not select created calendar', async () => {
  const f = fixture(), entered = deferred(), gate = deferred(); await f.login();
  const { attempt } = await f.prepare();
  f.controls.catalog = async () => { entered.resolve(); await gate.promise; return json([]); };
  const pending = f.boundary.cloudCreate.createCalendar(attempt); await entered.promise;
  f.select(D); gate.resolve();
  const result = await pending;
  assert.equal(result.code, 'stale-request'); assert.equal(result.receipt, undefined); assert.equal(result.data, undefined);
  assert.equal(f.boundary.applicationContext.getContext().calendarId, D);
  assert.equal(f.writes.length, 1);
});

for (const change of ['logout', 'account', 'invalidate', 'calendar', 'backend', 'refresh']) {
  test('create bootstrap: prepared handle cannot cross ' + change, async () => {
    const f = fixture(); await f.login(); const { attempt } = await f.prepare();
    if (change === 'logout') await f.cloud.signOut();
    if (change === 'account') await f.login('b');
    if (change === 'invalidate') f.cloud.invalidate();
    if (change === 'calendar') f.select();
    if (change === 'backend') f.boundary.transition('local');
    if (change === 'refresh') { await f.cloud.refresh(); f.boundary.transition('supabase'); }
    assert.equal((await f.boundary.cloudCreate.createCalendar(attempt)).code, 'stale-request');
    assert.equal(f.writes.length, 0);
  });
}

for (const change of ['logout', 'account', 'calendar']) {
  test('create bootstrap: late committed response after ' + change + ' publishes no old receipt or data', async () => {
    const f = fixture(), entered = deferred(), gate = deferred();
    f.controls.create = success => ({ ok: true, status: 200, json: async () => {
      const data = await success().json(); entered.resolve(); await gate.promise; return data;
    } });
    await f.login(); const { attempt } = await f.prepare();
    const pending = f.boundary.cloudCreate.createCalendar(attempt); await entered.promise;
    if (change === 'logout') await f.cloud.signOut();
    if (change === 'account') { await f.cloud.signIn('b@example.invalid', 'synthetic-password'); }
    if (change === 'calendar') f.select();
    gate.resolve(); const result = await pending;
    assert.equal(result.code, 'stale-request'); assert.equal(result.receipt, undefined);
    assert.equal(result.calendarId, undefined); assert.equal(result.data, undefined);
    assert.equal(f.boundary.cloudCreate.isCurrent(result), false); assert.equal(f.writes.length, 1);
  });
}

test('create bootstrap: scope changes discard old uncertainty; replacement is explicit and old provider cannot adopt handle', async () => {
  const f = fixture(); await f.login();
  f.controls.create = () => { throw new Error('controlled loss'); };
  const { attempt } = await f.prepare(); await f.boundary.cloudCreate.createCalendar(attempt);
  f.select(); const fresh = await f.prepare({ name: 'Explicit new context' });
  assert.equal(fresh.ok, true); assert.notEqual(fresh.attempt.operationId, attempt.operationId);
  assert.equal((await f.boundary.cloudCreate.replayCreateAttempt(attempt)).code, 'stale-request');
  const second = fixture(); await second.login();
  assert.equal((await second.boundary.cloudCreate.createCalendar(fresh.attempt)).code, 'invalid-create-attempt');
  assert.equal(second.writes.length, 0); assert.equal(f.writes.length, 1);
});

test('create bootstrap: pending lazy identity check cannot prepare in a new account', async () => {
  const f = fixture(); await f.login(); const entered = deferred(), gate = deferred();
  f.controls.user = async id => { if (id === A) { entered.resolve(); await gate.promise; } };
  const pending = f.prepare(); await entered.promise;
  await f.login('b'); gate.resolve();
  assert.equal((await pending).code, 'stale-request'); assert.equal(f.writes.length, 0);
  assert.equal((await f.prepare()).ok, true);
});

test('create bootstrap: name conflict and malformed receipts never confirm', async () => {
  for (const [response, code, outcome] of [
    [() => json({ code: 'PT409', message: 'calendar-name-conflict' }, 409), 'calendar-name-conflict', 'rejected'],
    [() => json({ ok: true, calendarId: C, revision: 1 }), 'invalid-response', 'uncertain']
  ]) {
    const f = fixture(); await f.login(); f.controls.create = response;
    const result = await f.boundary.cloudCreate.createCalendar((await f.prepare()).attempt);
    assert.equal(result.code, code); assert.equal(result.outcome, outcome);
    assert.equal(result.receipt, undefined); assert.equal(f.boundary.cloudCreate.isCurrent(result), false);
  }
});

test('create bootstrap: UI permits account-owned creation only; legacy cloud mutations, local and edit capabilities unchanged', async () => {
  const f = fixture(); await f.login();
  for (const role of ['owner', 'editor', 'viewer']) {
    f.select(D, role);
    const context = f.boundary.applicationContext.getContext(), controls = { createCalendarFromSettings: {} };
    const state = { activeCalendarId: D, calendarRevision: 0 };
    applyCalendarPermissions(state, context, { getElementById: id => controls[id] });
    assert.equal(controls.createCalendarFromSettings.hidden, false); assert.equal(state.canWrite, false);
    assert.equal(canEditCloudShift(state, context), role !== 'viewer');
    assert.equal((await f.boundary.persistence.createCalendar({ name: 'Denied UI route' })).error.code, 'read-only');
    assert.equal((await f.prepare()).ok, true, 'Account-owned creation is independent of a role in another calendar');
    if (role !== 'viewer') {
      const prepared = f.boundary.cloudSave.prepareSaveAttempt(D, { shiftTypes: [], shifts: {} }, 0);
      assert.equal(prepared.ok, true);
      const saved = await f.boundary.cloudSave.saveCalendarState(prepared.attempt);
      assert.equal(saved.revision, 1); assert.equal(f.boundary.cloudSave.isCurrent(saved), true);
    }
  }
  assert.equal(f.writes.length, 0); f.boundary.transition('local');
  assert.deepEqual(await f.boundary.persistence.createCalendar({ name: 'Local' }), { ok: true, calendar: { id: 'local' } });
  assert.deepEqual(f.localCalls, [{ name: 'Local' }]);
  assert.deepEqual(await f.boundary.persistence.saveCalendarState(D, {}, 7), { ok: true, revision: 8 });
});

test('create facade: unconfigured provider fails closed; absent optional router adapter cannot create', async () => {
  const cloud = createApplicationCloud();
  for (const method of ['prepareCreateAttempt', 'createCalendar', 'replayCreateAttempt', 'readCreatedCalendar']) {
    assert.equal((await cloud[method]({})).code, 'cloud-not-configured');
  }
  const boundary = createApplicationPersistence({ cloudProvider: cloud });
  assert.equal((await boundary.cloudCreate.prepareCreateAttempt({ name: 'No adapter' })).code, 'cloud-create-unavailable');
});

const createdQuestion = 'Calendario creato. Vuoi aprirlo adesso?';
const creationChoices = ui => ui.dialogs.filter(options => options.title === createdQuestion);
function attachCreationUI(f, { prompt = async () => 'UI synthetic', confirm = async () => false, publish, openCreatedCalendar, hasActiveCalendar, run, canStart } = {}) {
  const nodes = new Map(), events = new Map(), catalog = [];
  const document = { activeElement: null, getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { id, hidden: false, disabled: false, isConnected: true, textContent: '',
      setAttribute() {}, addEventListener(type, fn) { this[type] = fn; }, focus() { document.activeElement = this; } });
    return nodes.get(id);
  } };
  const dialogs = [], ui = createCloudCalendarInterface({ document, boundary: f.boundary,
    initialTypes: createDefaultShiftTypes,
    openCreatedCalendar, hasActiveCalendar,
    run, canStart,
    dialog: { prompt: options => { dialogs.push(options); return prompt(options); }, confirm: options => { dialogs.push(options); return confirm(options); } },
    publishCatalog: value => { if (publish) publish(value); catalog.splice(0, catalog.length, ...value); },
    pageTarget: { addEventListener: (type, fn) => events.set(type, fn) }
  });
  return { ui, nodes, document, catalog, events, dialogs, node: id => document.getElementById(id) };
}

test('create UI: real provider/router receipt and rereads publish catalog only, with standard types and revision zero', async () => {
  const f = fixture(); await f.login(); f.select(D);
  const before = f.boundary.applicationContext.getContext(), u = attachCreationUI(f);
  const draft = { pending: 'unchanged' }, draftBefore = structuredClone(draft);
  await u.ui.start();
  assert.equal(u.ui.getStatus(), 'success'); assert.equal(u.catalog[0].id, C);
  assert.equal(u.catalog[0].revision, 0); assert.deepEqual(JSON.parse(f.writes[0].body).p_shift_types, createDefaultShiftTypes());
  assert.deepEqual(f.boundary.applicationContext.getContext(), before); assert.deepEqual(draft, draftBefore);
  assert.equal(u.node('cloudCreateVerify').hidden, true); assert.equal(u.node('cloudCreateRead').hidden, true);
  assert.equal(u.document.activeElement, u.node('createCalendarFromSettings'));
  assert.match(u.node('cloudCreateMessage').textContent, /Calendario creato/);
});

test('create UI: confirmed reread opens a one-shot dialog; Open immediately invokes safe switching without another creation', async () => {
  const f = fixture(); await f.login(); f.select(D); const opened = [];
  const u = attachCreationUI(f, { confirm: async () => true,
    openCreatedCalendar: async id => { opened.push(id); }, hasActiveCalendar: () => true });
  await u.ui.start();
  assert.deepEqual(opened, [C]);
  assert.equal(creationChoices(u).length, 1);
  assert.equal(creationChoices(u)[0].primaryText, 'Apri nuovo calendario');
  assert.equal(creationChoices(u)[0].secondaryText, 'Resta nel calendario attuale');
  const count = f.writes.length;
  await u.ui.read(); await u.ui.verify(); await u.ui.refreshCatalog(); u.ui.sync();
  assert.equal(creationChoices(u).length, 1); assert.equal(f.writes.length, count);
  assert.equal(u.nodes.has('cloudCreateOpen'), false); assert.equal(u.nodes.has('cloudCreateStay'), false);
});

test('create UI: first calendar Stay in list dismisses the dialog and never selects automatically', async () => {
  const f = fixture(); await f.login();
  let opens = 0;
  const u = attachCreationUI(f, { openCreatedCalendar: async () => { opens++; }, hasActiveCalendar: () => false });
  const before = f.boundary.applicationContext.getContext(); await u.ui.start();
  assert.equal(creationChoices(u).length, 1); assert.equal(creationChoices(u)[0].secondaryText, 'Resta nell’elenco');
  assert.deepEqual(f.boundary.applicationContext.getContext(), before);
  assert.equal(opens, 0); assert.equal(u.node('createCalendarFromSettings').disabled, false);
});

test('create UI: each confirmed creation, including the second, asks once; markup has no permanent choice', async () => {
  const f = fixture(); await f.login(); f.select(D); let opens = 0;
  const u = attachCreationUI(f, { openCreatedCalendar: async () => { opens++; } });
  const before = f.boundary.applicationContext.getContext();
  await u.ui.start(); await u.ui.refreshCatalog(); await u.ui.start(); await u.ui.refreshCatalog();
  assert.equal(creationChoices(u).length, 2); assert.equal(f.writes.length, 2); assert.equal(opens, 0);
  assert.deepEqual(f.boundary.applicationContext.getContext(), before);
  assert.doesNotMatch(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /id="cloudCreate(?:Open|Stay)"/);
});

test('create UI: Open releases the creation coordinator before the actual guarded activation', async () => {
  const f = fixture(); await f.login(); f.select(D);
  const coordinator = createOperationCoordinator(), state = { activeCalendarId: D, shifts: {}, shiftTypes: [] }, catalog = [];
  let u, switches = 0;
  u = attachCreationUI(f, { run: work => coordinator.run(work), canStart: () => !coordinator.busy,
    confirm: async options => { assert.equal(options.title, createdQuestion); assert.equal(coordinator.busy, false); return true; },
    openCreatedCalendar: async id => {
      assert.equal(coordinator.busy, false);
      const operation = await coordinator.run(async () => {
        assert.equal(await u.ui.confirmExit(), true, 'Opening must not veto its own draft/context guards');
        await activateCloudCalendar({state,catalog,boundary:f.boundary,calendarId:id}); switches++;
      });
      assert.equal(operation.started, true);
      u.document.activeElement = {isConnected:true,id:'activeCalendarName'};
    } });
  await u.ui.start();
  assert.equal(state.activeCalendarId, C); assert.equal(state.calendarRevision, 0); assert.equal(switches, 1);
  assert.equal(f.writes.length, 1); assert.equal(u.document.activeElement.id, 'activeCalendarName');
});

test('create UI: an explicit Open may be canceled by the draft guard without losing the draft or repeating the choice', async () => {
  const f = fixture(); await f.login(); f.select(D); const draft = { '2026-12-01': ['pending'] }, before = structuredClone(draft);
  const original = f.boundary.applicationContext.getContext(); let attempts = 0, discarded = 0, guard, u;
  u = attachCreationUI(f, {confirm:async()=>true,openCreatedCalendar:async()=>{
    attempts++;
    if (await guard([{hasPendingChanges:()=>draft['2026-12-01'].length>0}],{})) f.select(C);
  }});
  const app = readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  const source = app.slice(app.indexOf('async function confirmPendingCalendarChange('),app.indexOf('async function activateCalendar('));
  guard = new Function('cloudCreateUi','confirmDiscardChanges',`${source}; return confirmPendingCalendarChange;`)
    (u.ui,async()=>{discarded++;return false;});
  await u.ui.start(); await u.ui.refreshCatalog();
  assert.equal(attempts,1);assert.equal(discarded,1);assert.equal(creationChoices(u).length,1);assert.deepEqual(draft,before);
  assert.deepEqual(f.boundary.applicationContext.getContext(),original);assert.equal(f.writes.length,1);
});

for (const change of ['account','calendar','provider','logout']) {
  test('create UI: '+change+' while the choice is open cannot activate the old calendar', async()=>{
    const f=fixture();await f.login();f.select(D);const entered=deferred(),decision=deferred();let opens=0;
    const u=attachCreationUI(f,{confirm:async()=>{entered.resolve();return decision.promise;},openCreatedCalendar:async()=>{opens++;}});
    const pending=u.ui.start();await entered.promise;
    if(change==='account')await f.login('b');
    if(change==='calendar')f.select(D);
    if(change==='provider')f.boundary.applicationContext.useLocal();
    if(change==='logout')await f.cloud.signOut();
    u.ui.contextChanged();const nextFocus={isConnected:true,id:'new-context'};u.document.activeElement=nextFocus;
    decision.resolve(true);await pending;
    assert.equal(opens,0);assert.equal(f.writes.length,1);assert.equal(creationChoices(u).length,1);
    assert.equal(u.document.activeElement,nextFocus,'Late choice must not restore focus into the previous account');
  });
}

test('create UI: pending choice deduplicates clicks and keeps Stay focus while preserving the original session',async()=>{
  const f=fixture();await f.login();f.select(D);const entered=deferred(),decision=deferred();let opens=0;
  const u=attachCreationUI(f,{confirm:async()=>{entered.resolve();return decision.promise;},openCreatedCalendar:async()=>{opens++;}});
  const original=f.boundary.applicationContext.getContext(),pending=u.ui.start();await entered.promise;
  assert.equal(u.node('createCalendarFromSettings').disabled,true);
  await u.ui.start();await u.ui.read();await u.ui.verify();await u.ui.refreshCatalog();
  assert.equal(f.writes.length,1);assert.equal(creationChoices(u).length,1);
  decision.resolve(false);await pending;
  assert.equal(opens,0);assert.deepEqual(f.boundary.applicationContext.getContext(),original);
  assert.equal(u.document.activeElement,u.node('createCalendarFromSettings'));assert.equal(u.node('createCalendarFromSettings').disabled,false);
});

test('create UI: a dialog presentation failure keeps confirmed creation and never repeats RPC or choice',async()=>{
  const f=fixture();await f.login();let opens=0;
  const u=attachCreationUI(f,{confirm:async()=>{throw new Error('controlled dialog failure');},openCreatedCalendar:async()=>{opens++;}});
  await u.ui.start();assert.equal(u.ui.getStatus(),'success');assert.equal(opens,0);
  assert.match(u.node('cloudCreateMessage').textContent,/dall’elenco/);
  await u.ui.refreshCatalog();await u.ui.read();assert.equal(f.writes.length,1);assert.equal(creationChoices(u).length,1);
});

test('create UI: unread receipt and changed account cannot open a stale new calendar', async () => {
  const f = fixture(); await f.login(); f.select(D); let opens = 0;
  f.controls.catalog = () => { throw new Error('simulated read failure'); };
  const u = attachCreationUI(f, { openCreatedCalendar: async () => { opens++; } });
  await u.ui.start(); assert.equal(u.ui.getStatus(), 'unread'); assert.equal(creationChoices(u).length, 0);
  const count = f.writes.length; f.controls.catalog = null; await u.ui.read();
  assert.equal(creationChoices(u).length, 1); assert.equal(f.writes.length, count);
  await f.login('b'); u.ui.contextChanged(); await u.ui.read();
  assert.equal(opens, 0); assert.equal(creationChoices(u).length, 1); assert.equal(f.writes.length, count);
});

test('create UI: canceled prompt never allocates or sends; certain duplicate offers explicit corrected name', async () => {
  const f = fixture(); await f.login(); let value = null;
  const u = attachCreationUI(f, { prompt: async () => value });
  await u.ui.start(); assert.equal(f.writes.length, 0); assert.equal(f.ids(), 0);
  value = 'UI synthetic'; f.controls.create = () => json({ code: 'PT409', message: 'calendar-name-conflict' }, 409);
  await u.ui.start(); assert.equal(u.ui.getStatus(), 'duplicate');
  assert.equal(u.node('createCalendarFromSettings').disabled, false); assert.equal(u.node('cloudCreateVerify').hidden, true);
  f.controls.create = null; value = 'Corrected name'; await u.ui.start();
  assert.equal(u.ui.getStatus(), 'success'); assert.equal(f.writes.length, 2);
  const [first, second] = f.writes.map(row => JSON.parse(row.body));
  assert.notEqual(first.p_operation_id, second.p_operation_id); assert.equal(second.p_name, 'Corrected name');
  assert.match(u.dialogs[2].errorMessage, /Esiste già/);
});

test('create UI: uncertain outcome has only original replay; catalog refresh and duplicate clicks cannot replace attempt', async () => {
  const f = fixture(); await f.login(); let count = 0;
  const entered = deferred(), gate = deferred();
  f.controls.create = async success => {
    if (++count === 1) { success(); entered.resolve(); await gate.promise; throw new Error('simulated delivered response loss'); }
    return success();
  };
  const u = attachCreationUI(f), pending = u.ui.start(); await entered.promise;
  await u.ui.start(); assert.equal(f.writes.length, 1);
  gate.resolve(); await pending;
  assert.equal(u.ui.getStatus(), 'uncertain'); assert.equal(u.catalog.length, 0);
  assert.equal(creationChoices(u).length, 0);
  assert.equal(u.node('createCalendarFromSettings').disabled, true); assert.equal(u.node('cloudCreateVerify').hidden, false);
  const unload = { preventDefault() { this.prevented = true; } }; u.events.get('beforeunload')(unload);
  assert.equal(unload.prevented, true);
  await u.ui.refreshCatalog(); assert.equal(u.catalog[0].id, C);
  assert.equal(creationChoices(u).length, 0, 'Catalog presence alone must not trigger the success question');
  assert.equal(u.ui.getStatus(), 'uncertain'); await u.ui.start(); assert.equal(f.writes.length, 1);
  await u.ui.verify(); assert.equal(u.ui.getStatus(), 'success');
  assert.equal(f.writes.length, 2); assert.equal(f.writes[0].body, f.writes[1].body); assert.equal(f.ids(), 1);
  assert.equal(creationChoices(u).length, 1);
  assert.equal(u.document.activeElement, u.node('createCalendarFromSettings'));
});

test('create UI: confirmed but unread permits only read recovery, never a second RPC', async () => {
  const f = fixture(); await f.login(); const u = attachCreationUI(f);
  f.controls.catalog = () => { throw new Error('controlled read failure'); };
  await u.ui.start(); assert.equal(u.ui.getStatus(), 'unread');
  assert.equal(creationChoices(u).length, 0);
  assert.match(u.node('cloudCreateMessage').textContent, /Calendario creato/);
  assert.equal(u.node('cloudCreateVerify').hidden, true); assert.equal(u.node('cloudCreateRead').hidden, false);
  assert.equal(u.node('createCalendarFromSettings').disabled, true);
  await u.ui.start(); await u.ui.read(); assert.equal(f.writes.length, 1); assert.equal(u.ui.getStatus(), 'unread');
  assert.equal(creationChoices(u).length, 0);
  f.controls.catalog = null; await u.ui.read();
  assert.equal(u.ui.getStatus(), 'success'); assert.equal(f.writes.length, 1); assert.equal(u.catalog[0].id, C);
  assert.equal(creationChoices(u).length, 1);
  await u.ui.read(); await u.ui.refreshCatalog(); assert.equal(creationChoices(u).length, 1);
});

test('create UI: exit explains possible remote commit, cancel preserves replay and panel navigation retains it', async () => {
  const f = fixture(); await f.login(); let accepted = false;
  const u = attachCreationUI(f, { confirm: async () => accepted });
  f.controls.create = () => { throw new Error('controlled loss'); };
  await u.ui.start(); assert.equal(await u.ui.confirmExit(), false);
  assert.match(u.dialogs.at(-1).message, /non viene annullata/);
  assert.equal(u.ui.getStatus(), 'uncertain');
  accepted = true; assert.equal(await u.ui.confirmExit({ keep: true }), true);
  assert.match(u.dialogs.at(-1).message, /tornare nelle Impostazioni/);
  f.controls.create = null; await u.ui.verify(); assert.equal(u.ui.getStatus(), 'success');
  assert.equal(f.writes[0].body, f.writes[1].body);
});

for (const change of ['logout', 'account', 'calendar', 'provider']) {
  test('create UI: ' + change + ' hides stale result; lost attempt requires catalog read before new creation', async () => {
    const f = fixture(); await f.login(); const u = attachCreationUI(f), entered = deferred(), gate = deferred();
    f.controls.create = success => ({ ok: true, status: 200, json: async () => {
      const data = await success().json(); entered.resolve(); await gate.promise; return data;
    } });
    const pending = u.ui.start(); await entered.promise;
    if (change === 'logout') await f.cloud.signOut();
    if (change === 'account') await f.cloud.signIn('b@example.invalid', 'synthetic-password');
    if (change === 'calendar') f.select(D);
    if (change === 'provider') f.boundary.applicationContext.useLocal();
    u.ui.contextChanged(); gate.resolve(); await pending;
    assert.equal(u.catalog.length, 0); assert.equal(u.ui.getStatus(), 'lost'); assert.equal(f.writes.length, 1);
    if (change !== 'calendar') { await f.login(); }
    u.ui.sync(); assert.equal(u.node('createCalendarFromSettings').disabled, true);
    await u.ui.start(); assert.equal(f.writes.length, 1);
    await u.ui.refreshCatalog(); assert.equal(u.ui.getStatus(), 'idle');
    assert.equal(u.node('createCalendarFromSettings').disabled, false); assert.equal(f.writes.length, 1);
  });
}

test('create UI: stale prompt and uncertain malformed response never publish success', async () => {
  const f = fixture(); await f.login(); const gate = deferred(), entered = deferred();
  const u = attachCreationUI(f, { prompt: async () => { entered.resolve(); return gate.promise; } });
  const pending = u.ui.start(); await entered.promise; f.select(); u.ui.contextChanged(); gate.resolve('Late name'); await pending;
  assert.equal(f.writes.length, 0); assert.equal(u.catalog.length, 0);
  await u.ui.refreshCatalog();
  const next = attachCreationUI(f); f.controls.create = () => json({ ok: true, calendarId: C, revision: 3 });
  await next.ui.start(); assert.equal(next.ui.getStatus(), 'uncertain'); assert.equal(next.catalog.length, 0);
});

test('create UI: certain permission error stays distinct from uncertainty and does not retry', async () => {
  const f = fixture(); await f.login(); const u = attachCreationUI(f);
  f.controls.create = () => json({ code: '42501' }, 403);
  await u.ui.start(); assert.equal(u.ui.getStatus(), 'error');
  assert.equal(u.node('cloudCreateVerify').hidden, true); assert.equal(u.node('createCalendarFromSettings').disabled, false);
  assert.equal(f.writes.length, 1); assert.equal(u.catalog.length, 0);
});

test('create UI: catalog presentation error after receipt preserves read-only recovery', async () => {
  const f = fixture(); await f.login(); let fail = true;
  const u = attachCreationUI(f, { publish: () => { if (fail) throw new Error('controlled presentation failure'); } });
  await u.ui.start(); assert.equal(u.ui.getStatus(), 'unread'); assert.equal(f.writes.length, 1);
  fail = false; await u.ui.read(); assert.equal(u.ui.getStatus(), 'success'); assert.equal(f.writes.length, 1);
});

test('create UI: failed recovery catalog read remains blocked, then reads only; never steals unrelated focus', async () => {
  const f = fixture(); await f.login(); const u = attachCreationUI(f), entered = deferred(), gate = deferred();
  f.controls.create = async success => { success(); entered.resolve(); await gate.promise; throw new Error('controlled loss'); };
  const pending = u.ui.start(); await entered.promise;
  const otherControl = { isConnected: true, id: 'prev' }; u.document.activeElement = otherControl;
  gate.resolve(); await pending;
  assert.equal(u.document.activeElement, otherControl); assert.equal(u.ui.getStatus(), 'uncertain');
  f.select(D); u.ui.sync(); assert.equal(u.ui.getStatus(), 'lost');
  f.controls.catalog = () => { throw new Error('controlled read failure'); };
  await u.ui.refreshCatalog(); assert.equal(u.ui.getStatus(), 'catalogError');
  assert.equal(u.node('createCalendarFromSettings').disabled, true); assert.equal(f.writes.length, 1);
  f.controls.catalog = null; await u.ui.refreshCatalog(); assert.equal(u.ui.getStatus(), 'idle'); assert.equal(f.writes.length, 1);
});
