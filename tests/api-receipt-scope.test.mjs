import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { receiptFixtureFilter, matchesReceiptFixtureScope } from '../supabase/tests/support/receipt-fixture-scope.mjs';

const actors = [1, 2, 3, 4].map(n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const operation = '30000000-0000-4000-8000-000000000001';
const earlierOperation = '30000000-0000-4000-8000-000000000002';
const row = (actor, op = operation) => ({ actor_id: actor, operation_id: op, result: { ok: true } });

function matrixResponse(rows, actor, enforceRls = true) {
  const query = new URLSearchParams(receiptFixtureFilter(actors, operation));
  const ids = query.get('actor_id').slice(4, -1).split(',');
  const op = query.get('operation_id').slice(3);
  return { status: 200, data: rows.filter(r => ids.includes(r.actor_id) && r.operation_id === op
    && (!enforceRls || r.actor_id === actor)) };
}

test('receipt matrix: earlier same-run operations do not change the fixture count or get removed', () => {
  const rows = [...actors.map(actor => row(actor)), row(actors[0], earlierOperation), row(actors[1], earlierOperation)];
  const before = structuredClone(rows);
  for (const actor of actors) {
    assert.equal(matchesReceiptFixtureScope(matrixResponse(rows, actor), actor, operation), true);
    // The old actor-only scope counted both the reserved fixture and prior RPC receipts.
    if (actor === actors[0]) assert.equal(rows.filter(r => r.actor_id === actor).length, 2);
  }
  assert.deepEqual(rows, before, 'Scoping the read must not delete unrelated receipts');
});

test('receipt matrix: all actors stay in the filter so an RLS leak still fails', () => {
  const query = new URLSearchParams(receiptFixtureFilter(actors, operation));
  assert.equal(query.get('actor_id'), `in.(${actors.join(',')})`);
  assert.equal(query.get('operation_id'), `eq.${operation}`);
  const leaked = matrixResponse(actors.map(actor => row(actor)), actors[0], false);
  assert.equal(leaked.data.length, 4);
  assert.equal(matchesReceiptFixtureScope(leaked, actors[0], operation), false);
  assert.equal(matchesReceiptFixtureScope({ status: 200, data: [row(actors[1])] }, actors[0], operation), false);
});

test('receipt matrix: missing, wrong, duplicate or unscoped rows cannot satisfy the assertion', () => {
  for (const response of [
    { status: 403, data: [] }, { status: 200, data: null }, { status: 200, data: [] },
    { status: 200, data: [row(actors[0], earlierOperation)] },
    { status: 200, data: [row(actors[0]), row(actors[0])] },
    { status: 200, data: [row(actors[0]), row(actors[0], earlierOperation)] }
  ]) assert.equal(matchesReceiptFixtureScope(response, actors[0], operation), false);
  assert.equal(matchesReceiptFixtureScope({ status: 200, data: [row(actors[0])] }, actors[0], operation), true);
});

test('receipt matrix: invalid fixture IDs cannot produce a broader query', () => {
  for (const ids of [[], [''], ['invalid'], [actors[0] + '&operation_id=neq.x']]) {
    assert.throws(() => receiptFixtureFilter(ids, operation), /Invalid receipt fixture identity/);
  }
  assert.throws(() => receiptFixtureFilter(actors, ''), /Invalid receipt fixture identity/);
});

test('Data API runner uses the scoped read and unfiltered ownership assertion without changing RLS checks', () => {
  const source = readFileSync(new URL('../supabase/tests/run-api.mjs', import.meta.url), 'utf8');
  assert.match(source, /receiptFixtureFilter\(users\.map\(user => user\.id\), operationId\)/);
  assert.match(source, /const filter = permissionFixtureFilter\(table\)/);
  assert.match(source, /select=\$\{table\.columns\}&\$\{filter\}/);
  assert.match(source, /matchesReceiptFixtureScope\(response, user\.id, operationId\)/);
  assert.match(source, /verify\(denied\(result\),/);
  assert.match(source, /verify\(denied\(response\), `\$\{user\.role\} cannot select \$\{column\}`\)/);
});
