import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixtureIds, expectedFixtureCatalog, matchesFixtureCatalog, matchesBasePermissionRows,
  prepareFixtureCleanup, fixtureCleanupSql } from '../supabase/tests/support/api-fixture-scope.mjs';
import { receiptFixtureFilter, matchesReceiptFixtureScope } from '../supabase/tests/support/receipt-fixture-scope.mjs';
import { createCloudReadAdapter } from '../src/services/cloud-read-adapter.js';

const id = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const users = [id(1), id(2), id(3), id(4)], base = [id(10), id(11), id(12), id(13)];
const calendar = (n, ownerId, name = 'Synthetic', deletedAt = null) => ({ id: id(n), ownerId, name, revision: 0, deletedAt });
const member = (calendarId, userId, role) => ({ calendarId, userId, role });
const delivered = rows => rows.map(row => ({ ...row, ownerDisplayName: 'Synthetic label' }));

test('full sequence: prior-phase fixtures coexist with the base catalog, homonyms, revocation and account switch', () => {
  const calendars = [calendar(10, users[0]), calendar(11, users[0]), calendar(12, users[3]), calendar(13, users[0], 'Tombstone', 'deleted')];
  const members = [member(base[0], users[1], 'editor'), member(base[0], users[2], 'viewer')];
  assert.equal(expectedFixtureCatalog(calendars, members, users[0]).length, 2);
  // v94 type/delete phase leaves a real owned calendar until final cleanup;
  // prior creation phases may also leave independently owned/shared fixtures.
  calendars.push(calendar(20, users[0], 'Types'), calendar(21, users[1], 'Editor own'));
  members.push(member(id(20), users[2], 'viewer'));
  for (const [index, visible] of [[0, [10, 11, 20]], [1, [10, 21]], [2, [10, 20]], [3, [12]]]) {
    const expected = expectedFixtureCatalog(calendars, members, users[index]);
    assert.deepEqual(expected.map(row => row.id).sort(), visible.map(id).sort());
    assert.equal(matchesFixtureCatalog(delivered(expected).reverse(), expected), true, 'Order is not identity');
  }
  calendars[0].name = calendars[2].name = 'Same name';
  calendars.push(calendar(22, users[2], 'Same name'));
  members.push(member(base[2], users[2], 'viewer'));
  const viewerExpected = expectedFixtureCatalog(calendars, members, users[2]);
  const full = delivered(viewerExpected);
  const twins = full.filter(row => [base[0], base[2]].includes(row.id));
  assert.equal(matchesFixtureCatalog(full, viewerExpected), true);
  assert.equal(full.filter(row => row.name === 'Same name').length, 3, 'Name-only filtering would select the wrong scope');
  assert.equal(twins.length, 2);assert.equal(new Set(twins.map(row => row.ownerId)).size, 2);
  members.splice(members.findIndex(row => row.calendarId === base[0] && row.userId === users[1]), 1);
  const revoked = expectedFixtureCatalog(calendars, members, users[1]);
  assert.deepEqual(revoked.map(row => row.id), [id(21)], 'Revoking membership does not revoke a separate owned calendar');
  const stranger = expectedFixtureCatalog(calendars, members, users[3]);
  assert.equal(matchesFixtureCatalog(delivered(revoked), stranger), false, 'Previous-account data cannot satisfy the new session');
  const operation = id(80), previous = id(81);
  const receiptRows = users.map(actor_id => ({ actor_id, operation_id: operation }));
  receiptRows.push({ actor_id: users[0], operation_id: previous });
  const query = new URLSearchParams(receiptFixtureFilter(users, operation));
  assert.equal(query.get('actor_id'), `in.(${users.join(',')})`);
  const reply = receiptRows.filter(row => row.operation_id === operation && row.actor_id === users[0]);
  assert.equal(matchesReceiptFixtureScope({ status: 200, data: reply }, users[0], operation), true);
  assert.equal(receiptRows.length, 5, 'Earlier receipts are not deleted to fix a count');
});

test('catalog scope rejects equal-count substitutions, outside/preexisting rows, stale values, duplicates and tombstones', () => {
  const fixtures = [calendar(10, users[0]), calendar(11, users[0]), calendar(12, users[3]), calendar(13, users[0], 'Deleted', 'deleted')];
  const expected = expectedFixtureCatalog(fixtures, [], users[0]), good = delivered(expected);
  for (const bad of [
    [good[0]], [good[0], good[0]],
    [good[0], { ...good[1], id: base[2], ownerId: users[3] }],
    [...good, { ...good[0], id: id(999), ownerId: id(998) }],
    [...good, { ...good[0], id: base[3] }],
    [good[0], { ...good[1], role: 'editor' }], [good[0], { ...good[1], revision: 1 }],
    [good[0], { ...good[1], ownerId: users[3] }], [good[0], { ...good[1], name: 'Unexpected' }]
  ]) assert.equal(matchesFixtureCatalog(bad, expected), false);
  assert.equal(matchesFixtureCatalog([], expectedFixtureCatalog(fixtures, [], id(900))), true, 'An unrelated actor sees none');
});

test('base matrix compares fixture identities, not just counts, even with earlier phase data', () => {
  const u = users, c = base;
  const rows = {
    profiles: u.slice(0, 3).map(user_id => ({ user_id })),
    calendars: c.slice(0, 2).map(id => ({ id })),
    calendar_members: [{ calendar_id: c[0], user_id: u[1], role: 'editor' }, { calendar_id: c[0], user_id: u[2], role: 'viewer' }],
    shift_types: ['N-old', 'N', 'M'].map(id => ({ calendar_id: c[0], id })).concat({ calendar_id: c[1], id: 'N' }),
    shifts: ['morning', 'night', 'day'].map(id => ({ calendar_id: c[0], id })).concat({ calendar_id: c[1], id: 'private' }),
    calendar_invitations: [{ calendar_id: c[0], email: 'pending@test.invalid' }, { calendar_id: c[1], email: 'private@test.invalid' }]
  };
  for (const [table, data] of Object.entries(rows)) {
    assert.equal(matchesBasePermissionRows(table, data, u, c, 0), true, table);
    const leaked = structuredClone(data);leaked[0] = {};
    assert.equal(matchesBasePermissionRows(table, leaked, u, c, 0), false, 'Same count with wrong identity must fail: ' + table);
    assert.equal(matchesBasePermissionRows(table, [...data, data[0]], u, c, 0), false, table);
  }
  assert.equal(matchesBasePermissionRows('calendars', [{ id: c[2] }], u, c, 3), true);
  assert.equal(matchesBasePermissionRows('calendars', [{ id: c[0] }], u, c, 3), false);
  assert.equal(matchesBasePermissionRows('calendar_members', [], u, c, 3), true);
  assert.equal(matchesBasePermissionRows('calendars', [{ id: c[0] }], u, c, 1), true);
  assert.equal(matchesBasePermissionRows('calendars', [{ id: c[0] }], u, c, 2), true);
});

function cleanupInput() {
  const runId = id(100), roles = ['owner', 'editor', 'viewer', 'stranger'];
  const accounts = users.map((id, i) => ({ id, role: roles[i], email: `turni-step2-${runId}-${roles[i]}@example.com` }));
  return { runId, users: accounts, authUsers: accounts.map(user => ({ id: user.id, email: user.email, app_metadata: { turni_step2_run: runId } })),
    trackedCalendars: [...base, id(20), id(20)], calendars: [calendar(10, users[0]), calendar(20, users[0])] };
}

test('cleanup allows only tracked run identities, including already-removed IDs and synthetic tombstones', () => {
  const input = cleanupInput();input.calendars.push(calendar(13, users[3], 'Deleted', 'deleted'));
  const before = structuredClone(input), plan = prepareFixtureCleanup(input), sql = fixtureCleanupSql(plan);
  assert.deepEqual(plan.actorIds, users);assert.equal(new Set(plan.calendarIds).size, plan.calendarIds.length);
  assert.deepEqual(input, before);
  assert.match(sql, /for update;/);assert.match(sql, /raise exception 'Cleanup refused: calendar scope changed'/);
  assert.match(sql, /delete from public\.operation_receipts where actor_id in/);
  for (const table of ['shifts', 'shift_types', 'calendar_members', 'calendar_invitations']) {
    assert.ok(sql.includes(`delete from public.${table} where calendar_id in`));
  }
  assert.match(sql, /delete from public\.calendars where id in/);
  assert.doesNotMatch(sql, /auth\.users|truncate|cascade/i);
  assert.equal(sql.includes(id(999)), false, 'Unrelated preexisting data never enters the DELETE scope');
});

test('cleanup refuses foreign/old-run accounts, a foreign returned calendar ID or untracked owned data before any deletion', () => {
  const changes = [
    input => { input.authUsers[0].app_metadata.turni_step2_run = id(999); },
    input => { input.authUsers[0].email = 'preexisting@example.com'; },
    input => { input.authUsers.shift(); },
    input => { input.calendars[0].ownerId = id(999); },
    input => { input.calendars.push(calendar(999, users[0])); },
    input => { input.trackedCalendars.push('invalid'); }
  ];
  for (const change of changes) { const input = cleanupInput();change(input);assert.throws(() => prepareFixtureCleanup(input)); }
  assert.throws(() => fixtureCleanupSql({ actorIds: [], calendarIds: base }), /Empty fixture cleanup scope/);
  assert.throws(() => fixtureIds(['not-an-id']), /Invalid tracked fixture identity/);
});

test('runner/helper wiring audits complete catalogs without importing or executing the remote runner', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const source = read('supabase/tests/run-api.mjs');
  assert.doesNotMatch(source, /catalog\.data\.length === \[2, 1, 1, 1\]|homonyms\.data\.length === 2|revokedCatalog\.data\.length === 0|next\.data\.length === 1/);
  assert.match(source, /await assertCatalogScope\(catalog\.data, user\.id/);
  assert.match(source, /matchesBasePermissionRows\(table\.name, response\.data/);
  assert.match(source, /fixtureCleanupSql\(cleanupPlan\)/);
  assert.ok(source.indexOf('prepareFixtureCleanup({ runId') < source.indexOf('await sql(fixtureCleanupSql(cleanupPlan))'));
  for (const file of ['create-api-cases.mjs', 'cloud-create-adapter-api-cases.mjs', 'calendar-actions-api-cases.mjs']) {
    assert.match(read('supabase/tests/support/' + file), /await assertCatalog\(/, file);
  }
});

test('real runner read-adapter phase handles prior fixtures, homonyms, revocation and account switch using a controlled transport', { timeout: 5000 }, async () => {
  const actors = users.map((id, i) => ({ id, token: `synthetic-${i}`, role: ['owner', 'editor', 'viewer', 'stranger'][i] }));
  const fixtures = [calendar(10, users[0]), calendar(11, users[0]), calendar(12, users[3], 'Foreign'),
    calendar(13, users[0], 'Tombstone', 'deleted'), calendar(20, users[0], 'Types'), calendar(21, users[1], 'Editor own')];
  fixtures[0].revision = 7;
  const members = [member(base[0], users[1], 'editor'), member(base[0], users[2], 'viewer'), member(id(20), users[2], 'viewer')];
  const adapters = [], checks = [];
  const verify = (condition, label) => { assert.ok(condition, label);checks.push(label); };
  const transport = async (url, options) => {
    const actor = actors.find(user => options.headers.Authorization === `Bearer ${user.token}`);
    assert.ok(actor, 'Every non-anonymous transport call carries a synthetic user identity');
    let data;
    if (url.endsWith('/auth/v1/user')) data = { id: actor.id, role: 'authenticated' };
    else if (url.endsWith('/read_calendar_catalog')) data = delivered(expectedFixtureCatalog(fixtures, members, actor.id));
    else if (url.endsWith('/read_calendar_snapshot')) {
      const { calendar: target } = JSON.parse(options.body), source = fixtures.find(row => row.id === target);
      const visible = expectedFixtureCatalog(fixtures, members, actor.id).some(row => row.id === target);
      data = !source || !visible ? null : { calendar: { id: target, name: source.name, originId: id(90), revision: source.revision },
        revision: source.revision, shiftTypes: [{ id: 'N', code: 'N', description: 'Notte', color: '#123456', archived: false }], shifts: {} };
    } else assert.fail('Unexpected transport path');
    return new Response(JSON.stringify(data), { status: 200 });
  };
  const sql = async statement => {
    if (statement.startsWith('select name')) return [{ name: 'Foreign' }];
    if (statement.includes('homonyms_ready')) { fixtures[2].name = fixtures[0].name;members.push(member(base[2], users[2], 'viewer')); }
    else if (statement.includes('homonyms_restored')) {
      fixtures[2].name = 'Foreign';members.splice(members.findIndex(row => row.calendarId === base[2] && row.userId === users[2]), 1);
    } else if (statement.includes('adapter_revocation')) members.splice(members.findIndex(row => row.calendarId === base[0] && row.userId === users[1]), 1);
    else if (statement.includes('adapter_membership_restored')) members.push(member(base[0], users[1], 'editor'));
    else assert.fail('Unexpected fixture SQL');
    return [];
  };
  const source = readFileSync(new URL('../supabase/tests/run-api.mjs', import.meta.url), 'utf8');
  const begin = source.indexOf('async function testCloudReadAdapter()'), end = source.indexOf('async function testUnicodeCompatibility()', begin);
  assert.ok(begin >= 0 && end > begin);
  const run = new Function('users', 'calendars', 'createCloudReadAdapter', 'sql', 'verify', 'randomUUID',
    'assertCatalogScope', 'fetch', 'request', 'denied', 'coherent', 'console', `
      let phase; const baseUrl='https://project.example',publicKey='sb_publishable_test';
      ${source.slice(begin, end)}; return testCloudReadAdapter();
    `);
  try {
    await run(actors, base, options => {
      const adapter = createCloudReadAdapter({ ...options, fetch: options.fetch ?? transport, timeoutMs: 1000 });adapters.push(adapter);return adapter;
    }, sql, verify, () => id(999), async (actual, actor, label) => verify(matchesFixtureCatalog(actual,
      expectedFixtureCatalog(fixtures, members, actor)), label), transport,
    async () => ({ status: 403, data: { code: '42501' } }), response => response.status === 403,
    snapshot => snapshot?.calendar.id === base[0] && snapshot.revision === 7, { log() {} });
    assert.ok(checks.includes('owner adapter catalog scope'));
    assert.ok(checks.includes('Viewer adapter preserves two equal names belonging to different owners'));
    assert.ok(checks.includes('Next full catalog excludes previous-account and inaccessible fixtures'));
    assert.equal(fixtures.length, 6, 'The phase does not delete earlier fixtures to meet a count');
  } finally { await Promise.all(adapters.map(adapter => adapter.setSession(null))); }
});
