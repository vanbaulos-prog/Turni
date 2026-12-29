import test from 'node:test';
import assert from 'node:assert/strict';
import { createContextTransition } from '../src/services/context-transition.js';

function fixture() {
  let context = { backend: 'local', generation: 1 };
  let session = true;
  let visible = 'old';
  let suspended = false;
  const calls = [];
  const boundary = {
    busy: false, persistence: {},
    transition(mode) {
      calls.push('transition:' + mode);
      context = mode === 'supabase' && !session ? null : { backend: mode, generation: (context?.generation ?? 0) + 1 };
      return context;
    },
    applicationContext: { isCurrent: captured => captured === context }
  };
  const coordinator = { busy: false };
  const hooks = {
    boundary, coordinator,
    suspend() { calls.push('suspend'); suspended = true; },
    clear() { calls.push('clear'); visible = null; },
    load: async captured => { calls.push('load'); return captured.backend; },
    publish(data) { calls.push('publish'); visible = data; },
    resume() { calls.push('resume'); suspended = false; }
  };
  return { hooks, boundary, coordinator, calls, visible: () => visible,
    suspended: () => suspended, invalidate: () => { context = null; },
    disableSession: () => { session = false; } };
}

test('transition suspends clears loads publishes and resumes in order', async () => {
  const f = fixture();
  const service = createContextTransition(f.hooks);
  assert.equal((await service.change('supabase')).ok, true);
  assert.deepEqual(f.calls, ['suspend', 'transition:supabase', 'clear', 'load', 'publish', 'resume']);
  assert.equal(f.visible(), 'supabase');
  assert.equal(f.suspended(), false);
});

test('pending local operations prevent context changes', async () => {
  const f = fixture();
  const service = createContextTransition(f.hooks);
  f.coordinator.busy = true;
  assert.equal((await service.change('supabase')).code, 'operation-pending');
  f.coordinator.busy = false;
  f.boundary.busy = true;
  assert.equal((await service.change('supabase')).code, 'operation-pending');
  assert.deepEqual(f.calls, []);
});

test('missing session clears old presentation without loading or fallback', async () => {
  const f = fixture();
  f.disableSession();
  const result = await createContextTransition(f.hooks).change('supabase');
  assert.equal(result.code, 'session-required');
  assert.equal(f.visible(), null);
  assert.equal(f.suspended(), true);
  assert.deepEqual(f.calls, ['suspend', 'transition:supabase', 'clear']);
});

test('late response is discarded and concurrent transition rejected', async () => {
  const f = fixture();
  let resolve;
  f.hooks.load = () => new Promise(done => { resolve = done; });
  const service = createContextTransition(f.hooks);
  const pending = service.change('supabase');
  assert.equal(service.busy, true);
  assert.equal((await service.change('local')).code, 'operation-pending');
  f.invalidate();
  resolve('obsolete');
  assert.equal((await pending).code, 'stale-request');
  assert.equal(f.visible(), null);
  assert.equal(f.suspended(), true);
  assert.equal(service.busy, false);
});

test('load failure stays suspended and explicit local recovery works', async () => {
  const f = fixture();
  f.hooks.load = async captured => {
    if (captured.backend === 'supabase') throw Object.assign(new Error('offline'), { code: 'network-error' });
    return 'local';
  };
  const service = createContextTransition(f.hooks);
  assert.equal((await service.change('supabase')).code, 'network-error');
  assert.equal(f.visible(), null);
  assert.equal(f.suspended(), true);
  assert.equal((await service.change('local')).ok, true);
  assert.equal(f.visible(), 'local');
  assert.equal(f.suspended(), false);
});

test('publication failure clears partially installed data', async () => {
  const f = fixture();
  const publish = f.hooks.publish;
  f.hooks.publish = data => { publish(data); throw new Error('render failed'); };
  assert.equal((await createContextTransition(f.hooks).change('supabase')).code, 'transition-failed');
  assert.equal(f.visible(), null);
  assert.equal(f.suspended(), true);
});

test('invalid backend has no side effects', async () => {
  const f = fixture();
  assert.equal((await createContextTransition(f.hooks).change('unknown')).code, 'invalid-backend');
  assert.deepEqual(f.calls, []);
});

test('v78: publish and resume receive the selected generation, not the pre-selection context', async () => {
  const f = fixture();
  const selected = { backend: 'supabase', calendarId: 'calendar', role: 'owner', generation: 99 };
  const wasCurrent = f.boundary.applicationContext.isCurrent;
  let selectedCurrent = false;
  f.boundary.applicationContext.isCurrent = captured => selectedCurrent ? captured === selected : wasCurrent(captured);
  f.hooks.select = (captured, data) => {
    assert.equal(wasCurrent(captured), true); assert.equal(data, 'supabase'); selectedCurrent = true; return selected;
  };
  f.hooks.publish = (data, context) => { assert.equal(context, selected); assert.equal(data, 'supabase'); };
  f.hooks.resume = context => assert.equal(context, selected);
  const result = await createContextTransition(f.hooks).change('supabase');
  assert.equal(result.ok, true); assert.equal(result.context, selected);
});

test('v78: failed selection never publishes or resumes', async () => {
  const f = fixture();
  f.hooks.select = () => { throw Object.assign(new Error('Invalid role'), { code: 'invalid-selection' }); };
  const result = await createContextTransition(f.hooks).change('supabase');
  assert.equal(result.code, 'invalid-selection'); assert.equal(f.suspended(), true);
  assert.equal(f.calls.includes('publish'), false); assert.equal(f.calls.includes('resume'), false);
});
