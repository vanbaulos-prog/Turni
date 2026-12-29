import test from 'node:test';
import assert from 'node:assert/strict';
import { createCreateAdapterProbeTransport } from '../supabase/tests/support/cloud-create-adapter-api-cases.mjs';
import { createSaveAdapterProbeTransport } from '../supabase/tests/support/cloud-save-adapter-api-cases.mjs';
import { createCloudCreateAdapter } from '../src/services/cloud-create-adapter.js';

const origin = 'https://project.example';
const endpoint = origin + '/rest/v1/rpc/create_calendar';
const operationId = '30000000-0000-4000-8000-000000000001';
const calendarId = '40000000-0000-4000-8000-000000000001';
const ownerId = '50000000-0000-4000-8000-000000000001';
const receipt = () => ({ ok: true, calendarId, revision: 0 });
const response = (data = receipt(), status = 200) => new Response(JSON.stringify(data), { status });
const options = () => ({ method: 'POST', headers: { Authorization: 'Bearer ordinary-synthetic-token' },
  body: JSON.stringify({ p_operation_id: operationId, p_name: 'Synthetic', p_shift_types: [] }) });

test('create probe: drop one already-received revision-zero success; forward exact body without recording headers', async () => {
  let calls = 0;
  const probe = createCreateAdapterProbeTransport({ origin, fetch: async () => { calls++; return response(); } });
  probe.loseResponseFor(operationId);
  try {
    await assert.rejects(probe.fetch(endpoint, options()), /raw details withheld/);
    assert.equal(calls, 1); assert.equal(probe.dropped(operationId), true);
    assert.deepEqual(await (await probe.fetch(endpoint, options())).json(), receipt());
    assert.equal(calls, 2);
    const bodies = probe.sentBodies(operationId);
    assert.equal(bodies.length, 2); assert.equal(bodies[0], bodies[1]);
    assert.doesNotMatch(JSON.stringify(bodies), /ordinary-synthetic-token|Authorization/);
  } finally { await probe.close(); }
  assert.deepEqual(probe.sentBodies(operationId), []);
});

test('create probe: rejected or malformed RPC responses are not fabricated as lost successful commits', async () => {
  for (const [data, status] of [[{ code: 'PT409' }, 409], [{ ...receipt(), revision: 1 }, 200],
    [{ ...receipt(), calendarId: 'invalid' }, 200], [{ ...receipt(), extra: true }, 200]]) {
    const probe = createCreateAdapterProbeTransport({ origin, fetch: async () => response(data, status) });
    probe.loseResponseFor(operationId); const gate = probe.holdResponseFor(operationId);
    try {
      assert.equal((await probe.fetch(endpoint, options())).status, status);
      assert.deepEqual(await gate.ready, { ok: false }); assert.equal(probe.dropped(operationId), false); await gate.finished;
    } finally { gate.release(); await probe.close(); }
  }
});

test('create probe: hold committed result until release and settle failed gate on transport error', async () => {
  const probe = createCreateAdapterProbeTransport({ origin, fetch: async () => response() });
  const gate = probe.holdResponseFor(operationId); let delivered = false;
  const pending = probe.fetch(endpoint, options()).then(value => { delivered = true; return value; });
  try {
    assert.deepEqual(await gate.ready, { ok: true, revision: 0 }); assert.equal(delivered, false);
    gate.release(); assert.deepEqual(await (await pending).json(), receipt()); await gate.finished;
  } finally { gate.release(); await probe.close(); }
  const failed = createCreateAdapterProbeTransport({ origin, fetch: async () => { throw new Error('private network details'); } });
  const errorGate = failed.holdResponseFor(operationId);
  try {
    await assert.rejects(failed.fetch(endpoint, options()), /raw details withheld/);
    assert.deepEqual(await errorGate.ready, { ok: false }); await errorGate.finished;
  } finally { await failed.close(); }
});

test('create probe: close releases pending delivery, erases bodies and denies unrelated origins/endpoints', async () => {
  let calls = 0;
  const probe = createCreateAdapterProbeTransport({ origin, fetch: async () => { calls++; return response(); } });
  try {
    for (const url of ['https://other.example/rest/v1/rpc/create_calendar', origin + '/auth/v1/admin/users',
      origin + '/rest/v1/rpc/save_calendar_snapshot', endpoint + '?unexpected=1', 'https://name@project.example/auth/v1/user']) {
      await assert.rejects(probe.fetch(url, options()), /Unexpected probe endpoint/);
    }
    assert.equal(calls, 0);
    const gate = probe.holdResponseFor(operationId), pending = probe.fetch(endpoint, options());
    await gate.ready; await probe.close(); assert.equal((await pending).status, 200);
    assert.deepEqual(probe.sentBodies(operationId), []);
    await assert.rejects(probe.fetch(endpoint, options()), /Unexpected probe endpoint/);
  } finally { await probe.close(); }
  assert.throws(() => createSaveAdapterProbeTransport({ origin, rpcPath: '/auth/v1/admin/users' }), /Unexpected probe operation/);
});

test('create probe: actual adapter reports simulated uncertainty, then replay confirms and rereads without new operations', async () => {
  const probe = createCreateAdapterProbeTransport({ origin, fetch: async url => {
    if (url.endsWith('/user')) return response({ id: ownerId, role: 'authenticated' });
    if (url.endsWith('/create_calendar')) return response();
    if (url.endsWith('/read_calendar_catalog')) return response([{ id: calendarId, name: 'Synthetic', ownerId,
      ownerDisplayName: null, role: 'owner', revision: 0 }]);
    if (url.endsWith('/read_calendar_snapshot')) return response({ calendar: { id: calendarId, name: 'Synthetic', originId: calendarId, revision: 0 },
      revision: 0, shiftTypes: [], shifts: {} });
    assert.fail('Unexpected local endpoint');
  } });
  let ids = 0;
  const adapter = createCloudCreateAdapter({ url: origin, publishableKey: 'sb_publishable_test', fetch: probe.fetch,
    createOperationId: () => { ids++; return operationId; } });
  try {
    assert.equal((await adapter.setSession({ accessToken: 'ordinary-synthetic-token', userId: ownerId })).ok, true);
    const { attempt } = adapter.prepareCreateAttempt({ name: 'Synthetic' }); probe.loseResponseFor(attempt.operationId);
    const first = await adapter.createCalendar(attempt); assert.equal(first.outcome, 'uncertain'); assert.equal(probe.dropped(operationId), true);
    assert.equal(adapter.prepareCreateAttempt({ name: 'Replacement' }).code, 'create-outcome-pending'); assert.equal(ids, 1);
    const replay = await adapter.replayCreateAttempt(attempt);
    assert.equal(replay.ok, true); assert.equal(replay.refresh.ok, true); assert.equal(adapter.isCurrent(replay), true);
    assert.deepEqual(replay.receipt, receipt()); assert.equal(replay.data.snapshot.revision, 0);
    await adapter.readCreatedCalendar(attempt); await adapter.replayCreateAttempt(attempt);
    const bodies = probe.sentBodies(operationId); assert.equal(bodies.length, 2); assert.equal(bodies[0], bodies[1]); assert.equal(ids, 1);
  } finally { await adapter.setSession(null); await probe.close(); }
});
