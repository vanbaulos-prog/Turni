import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveAdapterProbeTransport } from '../supabase/tests/support/cloud-save-adapter-api-cases.mjs';

const origin = 'https://project.example';
const endpoint = origin + '/rest/v1/rpc/save_calendar_snapshot';
const operationId = '30000000-0000-4000-8000-000000000001';
const options = () => ({ method: 'POST', headers: { Authorization: 'Bearer ordinary-test-token' },
  body: JSON.stringify({ p_operation_id: operationId, p_expected_revision: 0, p_shift_types: [], p_shifts: {} }) });
const response = (data = { ok: true, revision: 1 }, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json' }
});

test('probe loses one actual successful response and preserves identical replay body without recording headers', async () => {
  let commits = 0;
  const probe = createSaveAdapterProbeTransport({ origin, fetch: async () => { commits++; return response(); } });
  probe.loseResponseFor(operationId);
  try {
    await assert.rejects(probe.fetch(endpoint, options()), /raw details withheld/);
    assert.equal(commits, 1); assert.equal(probe.dropped(operationId), true);
    const replay = await probe.fetch(endpoint, options());
    assert.deepEqual(await replay.json(), { ok: true, revision: 1 });
    const bodies = probe.sentBodies(operationId);
    assert.equal(bodies.length, 2); assert.equal(bodies[0], bodies[1]);
    assert.doesNotMatch(JSON.stringify(bodies), /ordinary-test-token/);
  } finally { await probe.close(); }
  assert.deepEqual(probe.sentBodies(operationId), []);
});

test('probe does not simulate success when RPC rejected the attempt', async () => {
  const probe = createSaveAdapterProbeTransport({ origin, fetch: async () => response({ code: 'PT409' }, 409) });
  probe.loseResponseFor(operationId);
  try {
    assert.equal((await probe.fetch(endpoint, options())).status, 409);
    assert.equal(probe.dropped(operationId), false);
  } finally { await probe.close(); }
});

test('probe holds already-received commit until explicit release', async () => {
  const probe = createSaveAdapterProbeTransport({ origin, fetch: async () => response() });
  const gate = probe.holdResponseFor(operationId);
  let delivered = false;
  const pending = probe.fetch(endpoint, options()).then(value => { delivered = true; return value; });
  try {
    assert.deepEqual(await gate.ready, { ok: true, revision: 1 });
    assert.equal(delivered, false);
    gate.release();
    assert.deepEqual(await (await pending).json(), { ok: true, revision: 1 });
    await gate.finished;
  } finally { gate.release(); await probe.close(); }
});

test('failed held request settles readiness and cleanup rather than waiting forever', async () => {
  for (const fetchRequest of [async () => response({ code: '42501' }, 403), async () => { throw new Error('private network details'); }]) {
    const probe = createSaveAdapterProbeTransport({ origin, fetch: fetchRequest });
    const gate = probe.holdResponseFor(operationId);
    const pending = probe.fetch(endpoint, options()).catch(() => null);
    try {
      assert.deepEqual(await gate.ready, { ok: false });
      await pending; await gate.finished;
    } finally { await probe.close(); }
  }
});

test('probe releases gates on close and rejects cross-origin or unexpected endpoints before fetch', async () => {
  let calls = 0;
  const probe = createSaveAdapterProbeTransport({ origin, fetch: async () => { calls++; return response(); } });
  for (const url of ['https://other.example/rest/v1/rpc/save_calendar_snapshot',
    origin + '/auth/v1/admin/users', 'https://placeholder@project.example/auth/v1/user']) {
    await assert.rejects(probe.fetch(url, options()), /Unexpected probe endpoint/);
  }
  assert.equal(calls, 0);
  const gate = probe.holdResponseFor(operationId);
  const pending = probe.fetch(endpoint, options());
  await gate.ready;
  await probe.close();
  assert.equal((await pending).status, 200);
  await assert.rejects(probe.fetch(endpoint, options()), /Unexpected probe endpoint/);
});
