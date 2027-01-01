import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudProfile } from '../src/services/cloud-profile.js';
import { createProfileInterface } from '../src/components/profile.js';
import { createCloudAuthTransport } from '../src/services/cloud-auth-transport.js';
import { cloudPublicConfig } from '../src/services/cloud-public-config.js';
const A = '11111111-1111-4111-8111-111111111111';
test('v91 deployment: the development client enables only the already applied profile contract', () => {
  assert.equal(cloudPublicConfig.profileEnabled, true, 'Migration 016 is applied; the client gate must no longer disable registration and profile save');
});
function fixture(enabled = false) {
  let context = { userId: A, generation: 1 }, respond;
  const calls = [];
  const current = result => !!context && result?.context?.userId === context.userId && result?.context?.generation === context.generation;
  const profile = createCloudProfile({ url: 'https://test.invalid', publishableKey: 'sb_publishable_test', enabled,
    getAccess: () => context ? { userId: context.userId, accessToken: 'synthetic-access' } : null,
    getContext: () => context, isCurrent: current,
    fetch: async (url, init) => { calls.push({ path: new URL(url).pathname, body: init.body }); return respond ? respond() : new Response(JSON.stringify(enabled
      ? { user_id: context.userId, display_name: 'Nome pubblico', first_name: 'Privato', last_name: 'Persona', complete: true }
      : [{ user_id: context.userId, display_name: 'Nome pubblico' }]), { status: 200 }); } });
  return { profile, calls, setContext: next => { context = next; }, setResponse: next => { respond = next; },
    cloud: { getContext: () => context, isCurrent: current, readProfile: profile.read, saveProfile: profile.save } };
}
test('profile gate: legacy read uses only allowed columns and no new RPC; writes fail closed', async () => {
  const f = fixture(); const read = await f.profile.read();
  assert.equal(read.ok, true); assert.equal(read.configured, false);
  assert.equal(f.calls[0].path, '/rest/v1/profiles');
  assert.equal((await f.profile.save({ first_name: 'Name' })).code, 'profile-not-deployed');
  assert.equal(f.calls.length, 1);
});
test('profile deployed contract reads own private data and saves only three explicit fields', async () => {
  const f = fixture(true); assert.equal((await f.profile.read()).data.first_name, 'Privato');
  await f.profile.save({ first_name: 'Nome', last_name: 'Cognome', display_name: 'Pubblico', injectedUser: 'ignored' });
  assert.deepEqual(JSON.parse(f.calls[1].body), { p_first_name: 'Nome', p_last_name: 'Cognome', p_display_name: 'Pubblico' });
});
test('profile response after account change publishes no data', async () => {
  const f = fixture(true); let release;
  f.setResponse(() => new Promise(resolve => { release = resolve; }));
  const task = f.profile.read(); f.setContext({ userId: 'other', generation: 2 });
  release(new Response(JSON.stringify({ user_id: A, display_name: 'Old name' }), { status: 200 }));
  const result = await task; assert.equal(result.code, 'stale-request'); assert.equal(result.data, undefined);
});
function ui(cloud, available = false) {
  const nodes = new Map();
  const get = id => { if (!nodes.has(id)) nodes.set(id, { value: '', handlers: {}, textContent: '',
    setAttribute() {}, reportValidity: () => true, addEventListener(type, fn) { this.handlers[type] = fn; } }); return nodes.get(id); };
  return { get, api: createProfileInterface({ document: { getElementById: get }, cloud, available: () => available }) };
}
test('profile UI shows DB label and initials, then clears immediately on logout', async () => {
  const f = fixture(), view = ui(f.cloud);
  await view.api.refresh(); assert.equal(view.get('openAccount').textContent, 'NP · Nome pubblico');
  assert.equal(view.get('profileSave').disabled, true);
  f.setContext(null); view.api.clear(); assert.equal(view.get('openAccount').textContent, 'Account');
  assert.equal(view.get('profileFirstName').value, '');
});
test('profile UI never promotes staged registration metadata to header and preserves edits during reread', async () => {
  const f = fixture(true); f.setResponse(async () => new Response(JSON.stringify({ user_id: A, display_name: null, complete: false,
    registration: { first_name: 'Bozza privata', display_name: 'Non pubblicato' } }), { status: 200 }));
  const view = ui(f.cloud, true); await view.api.refresh();
  assert.equal(view.get('openAccount').textContent, 'Completa profilo'); assert.equal(view.get('profileFirstName').value, 'Bozza privata');
  view.get('profileFirstName').value = 'Modifica'; view.get('profileFirstName').handlers.input();
  await view.api.refresh(); assert.equal(view.get('profileFirstName').value, 'Modifica');
});

test('registration transport stages only three profile fields and never returns an ordinary session', async () => {
  let sent;
  const transport = createCloudAuthTransport({ url: 'https://test.invalid', publishableKey: 'sb_publishable_test',
    fetch: async (_url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ access_token: 'synthetic-ignored' }), { status: 200 }); } });
  const result = await transport.register('synthetic@example.invalid', 'synthetic long password', undefined,
    { first_name: 'Privato', last_name: 'Nome', display_name: 'Pubblico' });
  assert.deepEqual(sent.data, { turni_profile: { first_name: 'Privato', last_name: 'Nome', display_name: 'Pubblico' } });
  assert.deepEqual(result, { ok: true });
});

test('incomplete profile keeps the chosen registration label in fields while header uses only the existing public label', async () => {
  const f = fixture(true); f.setResponse(async () => new Response(JSON.stringify({ user_id: A, display_name: 'Nome pubblico', complete: false,
    registration: { first_name: 'Nome scelto', last_name: 'Privato', display_name: 'Bozza scelta' } }), { status: 200 }));
  const view = ui(f.cloud, true); await view.api.refresh();
  assert.equal(view.get('openAccount').textContent, 'NP · Nome pubblico');
  assert.equal(view.get('profileDisplayName').value, 'Bozza scelta');
});

test('profile UI clears account data before a late read can republish it', async () => {
  const f = fixture(true); let release;
  f.setResponse(() => new Promise(resolve => { release = resolve; }));
  const view = ui(f.cloud, true), pending = view.api.refresh();
  f.setContext(null); view.api.clear();
  release(new Response(JSON.stringify({ user_id: A, display_name: 'Old name', complete: true }), { status: 200 }));
  await pending; assert.equal(view.get('openAccount').textContent, 'Account');
  assert.equal(view.get('profileFirstName').value, '');
});

test('v91 profile UI: an existing verified account saves names and updates its public header', async () => {
  const f = fixture(true);
  let stored = { user_id: A, display_name: 'Nome pubblico', first_name: 'Privato', last_name: 'Persona', complete: true };
  f.setResponse(async () => {
    const request = f.calls.at(-1);
    if (request.path.endsWith('complete_my_profile')) {
      const body = JSON.parse(request.body);
      stored = { ...stored, first_name: body.p_first_name, last_name: body.p_last_name, display_name: body.p_display_name };
    }
    return new Response(JSON.stringify(stored), { status: 200 });
  });
  const view = ui(f.cloud, true); await view.api.refresh();
  assert.equal(view.get('profileSave').disabled, false);
  view.get('profileDisplayName').value = 'Nuovo nome'; view.get('profileDisplayName').handlers.input();
  assert.equal(view.api.hasPendingChanges(), true);
  await view.get('accountProfileForm').handlers.submit({ preventDefault() {} });
  assert.equal(view.get('openAccount').textContent, 'NN · Nuovo nome');
  assert.equal(view.get('profileFirstName').value, 'Privato');
  assert.equal(view.get('profileSave').disabled, false);
  assert.equal(view.api.hasPendingChanges(), false);
  assert.equal(f.calls.filter(call => call.path.endsWith('complete_my_profile')).length, 1);
});

test('v91 profile: late write after logout cannot publish private data', async () => {
  const f = fixture(true); let release;
  f.setResponse(() => new Promise(resolve => { release = resolve; }));
  const task = f.profile.save({ first_name: 'Nome', last_name: 'Privato', display_name: 'Label' });
  f.setContext(null);
  release(new Response(JSON.stringify({ user_id: A, display_name: 'Label', complete: true }), { status: 200 }));
  const result = await task; assert.equal(result.code, 'stale-request'); assert.equal(result.data, undefined);
});

test('v91 profile UI: a rejected save preserves private edits and permits an explicit retry', async () => {
  const f = fixture(true), view = ui(f.cloud, true);
  await view.api.refresh();
  view.get('profileFirstName').value = 'Modifica privata';
  view.get('profileFirstName').handlers.input();
  f.setResponse(async () => new Response('{}', { status: 403 }));
  await view.get('accountProfileForm').handlers.submit({ preventDefault() {} });
  assert.equal(view.get('profileFirstName').value, 'Modifica privata');
  assert.equal(view.get('profileSave').disabled, false);
  assert.equal(view.api.hasPendingChanges(), true);
  assert.match(view.get('profileNotice').textContent, /Esito non confermato/);
  assert.equal(view.get('openAccount').textContent, 'NP · Nome pubblico');
  f.setContext(null); view.api.clear();
  assert.equal(view.api.hasPendingChanges(), false);
  assert.equal(view.get('profileFirstName').value, '');
});
