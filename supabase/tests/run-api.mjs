import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { createCloudSessionProvider } from '../../src/services/cloud-session-provider.js';
import { createCloudReadAdapter } from '../../src/services/cloud-read-adapter.js';
import { testRenameApi } from './support/rename-api-cases.mjs';
import { testSaveAttemptApi } from './support/save-attempt-api-cases.mjs';
import { testSnapshotSaveApi } from './support/snapshot-save-api-cases.mjs';
import { testCloudSaveAdapterApi } from './support/cloud-save-adapter-api-cases.mjs';
import { testCreateCalendarApi } from './support/create-api-cases.mjs';
import { testCloudCreateAdapterApi } from './support/cloud-create-adapter-api-cases.mjs';
import { testUserProfileApi } from './support/profile-api-cases.mjs';
import { testCalendarActionsApi } from './support/calendar-actions-api-cases.mjs';
import { testTypeDeleteApi } from './support/type-delete-api-cases.mjs';
import { receiptFixtureFilter, matchesReceiptFixtureScope } from './support/receipt-fixture-scope.mjs';
import { fixtureIds, expectedFixtureCatalog, matchesFixtureCatalog, matchesBasePermissionRows, prepareFixtureCleanup, fixtureCleanupSql } from './support/api-fixture-scope.mjs';

const executeFile = promisify(execFile);
const projectRef = 'duksuhxqrdbzqojnbjku';
const baseUrl = `https://${projectRef}.supabase.co`;
const cliPath = process.argv[2];
const renameOnly = process.argv[3] === '--rename-only';
const saveAttemptOnly = process.argv[3] === '--save-attempt-only';
const snapshotSaveOnly = process.argv[3] === '--snapshot-save-only';
const saveAdapterOnly = process.argv[3] === '--save-adapter-only';
const createOnly = process.argv[3] === '--create-only';
const createAdapterOnly = process.argv[3] === '--create-adapter-only';
const profileOnly = process.argv[3] === '--profile-only';
const calendarActionsOnly = process.argv[3] === '--calendar-actions-only';
const calendarActionChecks = calendarActionsOnly || !process.argv[3];
const profileChecks = profileOnly || !process.argv[3];
if (process.argv[3] && !renameOnly && !saveAttemptOnly && !snapshotSaveOnly && !saveAdapterOnly && !createOnly && !createAdapterOnly && !profileOnly && !calendarActionsOnly) throw new Error('Unsupported test selection.');
const root = new URL('../../', import.meta.url);
const runId = randomUUID();
const roles = ['owner', 'editor', 'viewer', 'stranger'];
const users = [];
const calendars = Array.from({ length: 4 }, () => randomUUID());
const extraFixtureCalendars = [];
const trackCalendar = id => { fixtureIds([id]); if (!extraFixtureCalendars.includes(id)) extraFixtureCalendars.push(id); };
const origins = Array.from({ length: 4 }, () => randomUUID());
const operationId = randomUUID();
const checks = [];
const observations = [];
let phase = 'preflight';
let publicKey;
let adminKey;
let seeded = false;
let cleanupComplete = false;
let completed = false;

function verify(condition, label) {
  if (!condition) throw new Error(label);
  checks.push(label);
}

async function cli(args) {
  try {
    const result = await executeFile(cliPath, args, {
      cwd: root.pathname.replace(/^\/(\w:)/, '$1'),
      encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: '1' }
    });
    return JSON.parse(result.stdout);
  } catch {
    // CLI stdout may contain API keys. Never include the original error or buffers.
    throw new Error('CLI operation failed; raw output withheld');
  }
}

async function sql(statement, readOnly = false) {
  const args = ['db', 'query', `--remote=${projectRef}`, '--output', 'json', '--agent', 'yes'];
  args.push(readOnly ? '--read-only' : '--yes', statement);
  const result = await cli(args);
  if (!Array.isArray(result.rows)) throw new Error('Unexpected SQL result format');
  return result.rows;
}

async function request(path, { method = 'GET', token, admin = false, body, headers = {} } = {}) {
  const key = admin ? adminKey : publicKey;
  const auth = token ?? (admin && !adminKey.startsWith('sb_secret_') ? adminKey : undefined);
  try {
    const response = await fetch(baseUrl + path, {
      method,
      headers: { apikey: key, ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000), redirect: 'error'
    });
    const data = await response.json().catch(() => null);
    return { status: response.status, data };
  } catch {
    throw new Error('HTTP request failed; credentials and raw response withheld');
  }
}

const denied = response => [401, 403].includes(response.status) && response.data?.code === '42501';
const calendarScope = `in.(${calendars.join(',')})`;
const tables = [
  { name: 'profiles', columns: 'user_id,display_name', key: 'user_id', counts: [3, 3, 3, 1] },
  { name: 'calendars', columns: 'id,name,revision', key: 'id', counts: [2, 1, 1, 1] },
  { name: 'calendar_members', columns: 'calendar_id,user_id,role', key: 'calendar_id', counts: [2, 2, 2, 0] },
  { name: 'shift_types', columns: 'calendar_id,id,code,archived', key: 'calendar_id', counts: [4, 3, 3, 1] },
  { name: 'shifts', columns: 'calendar_id,id,kind', key: 'calendar_id', counts: [4, 3, 3, 1] },
  { name: 'calendar_invitations', columns: 'id,calendar_id,email', key: 'calendar_id', counts: [2, 0, 0, 1] },
  { name: 'operation_receipts', columns: 'actor_id,operation_id,result', key: 'actor_id', counts: [1, 1, 1, 1] }
];

function scope(table) {
  return table.key === 'user_id' || table.key === 'actor_id'
    ? `in.(${users.map(user => user.id).join(',')})` : calendarScope;
}

function permissionFixtureFilter(table) {
  return table.name === 'operation_receipts'
    ? receiptFixtureFilter(users.map(user => user.id), operationId)
    : `${table.key}=${scope(table)}`;
}

async function catalogFixtureMetadata() {
  const ids = fixtureIds([...calendars, ...extraFixtureCalendars]).map(id => `'${id}'`).join(',');
  // Only test IDs; no production catalog scan, no policy helper as an oracle.
  const rows = await sql(`select id,name,owner_id as "ownerId",revision::double precision as revision,deleted_at as "deletedAt"
    from public.calendars where id in (${ids})`, true);
  const members = await sql(`select calendar_id as "calendarId",user_id as "userId",role
    from public.calendar_members where calendar_id in (${ids})`, true);
  return { calendars: rows, members };
}

async function assertCatalogScope(data, userId, label) {
  const fixture = await catalogFixtureMetadata();
  const expected = expectedFixtureCatalog(fixture.calendars, fixture.members, userId);
  verify(matchesFixtureCatalog(data, expected), label);
}

async function snapshot(user, calendar = calendars[0]) {
  return request('/rest/v1/rpc/read_calendar_snapshot', {
    method: 'POST', token: user?.token, body: { calendar }
  });
}

function coherent(data) {
  const revision = data?.revision;
  const description = data?.shiftTypes?.find(type => type.id === 'N')?.description;
  return !!data?.calendar && data.calendar.revision === revision
    && data.calendar.id === calendars[0] && data.calendar.originId === origins[0]
    && ((revision === 7 && description === 'Notte') || description === `Notte ${revision}`);
}

async function prepare() {
  verify(Boolean(cliPath), 'CLI path supplied');
  verify((await readFile(new URL('supabase/.temp/project-ref', root), 'utf8')).trim() === projectRef,
    'Linked project matches authorized development project');
  const metadata = await sql(`select current_setting('server_version') as version,
    current_setting('server_encoding') as encoding,
    (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in ('profiles','calendars','calendar_members',
        'shift_types','shifts','calendar_invitations','operation_receipts') and c.relrowsecurity) as protected_tables,
    (select count(*)::int from supabase_migrations.schema_migrations
      where version in ('20261222000100','20261222000200','20261222000300','20261222000400','20261222000500','20261222000600',
        '20261222000700','20261222000800','20261222000900','20261222001000','20261222001100','20261222001200','20261222001300','20261222001400','20261222001500')) as migrations,
    has_table_privilege('authenticated','public.profiles','SELECT') as profile_table_select,
    has_column_privilege('authenticated','public.profiles','user_id','SELECT') as profile_id_select,
    has_column_privilege('authenticated','public.profiles','display_name','SELECT') as profile_name_select,
    has_column_privilege('authenticated','public.profiles','created_at','SELECT') as profile_created_select,
    has_column_privilege('authenticated','public.profiles','updated_at','SELECT') as profile_updated_select`, true);
  verify(metadata[0]?.protected_tables === 7, 'RLS enabled on all seven tables');
  verify(metadata[0]?.migrations === 15, 'Fifteen expected migrations recorded before creating fixtures');
  const createPrivileges = await sql(`select
    has_function_privilege('authenticated','public.create_calendar(uuid,text,jsonb)','EXECUTE') as allowed,
    has_function_privilege('anon','public.create_calendar(uuid,text,jsonb)','EXECUTE') as anonymous,
    has_function_privilege('service_role','public.create_calendar(uuid,text,jsonb)','EXECUTE') as service,
    exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
      where p.oid='public.create_calendar(uuid,text,jsonb)'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE') as public_execute`, true);
  verify(createPrivileges[0]?.allowed === true && createPrivileges[0].anonymous === false
    && createPrivileges[0].service === false && createPrivileges[0].public_execute === false,
    'Effective creation EXECUTE restricted before fixtures');
  verify(metadata[0].profile_table_select === false && metadata[0].profile_id_select === true
    && metadata[0].profile_name_select === true && metadata[0].profile_created_select === false
    && metadata[0].profile_updated_select === false, 'Effective profile privileges restricted to ID and name');
  observations.push({ databaseVersion: metadata[0].version, encoding: metadata[0].encoding });
  const savePrivileges = await sql(`select
    has_function_privilege('authenticated','turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') as authenticated,
    has_function_privilege('anon','turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') as anonymous,
    has_function_privilege('service_role','turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') as service,
    exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
      where p.oid='turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)'::regprocedure
        and a.grantee=0 and a.privilege_type='EXECUTE') as public_execute`, true);
  verify(Object.values(savePrivileges[0] ?? {}).length === 4
    && Object.values(savePrivileges[0]).every(value => value === false), 'Effective save preparation EXECUTE closed before fixtures');
  const rpcPrivileges = await sql(`select
    has_function_privilege('authenticated','public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') as allowed,
    has_function_privilege('anon','public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') as anonymous,
    has_function_privilege('service_role','public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') as service`, true);
  verify(rpcPrivileges[0]?.allowed === true && rpcPrivileges[0].anonymous === false && rpcPrivileges[0].service === false,
    'Effective snapshot save EXECUTE restricted before fixtures');
  const keys = await cli(['projects', 'api-keys', `--remote=${projectRef}`, '--reveal', '--output', 'json', '--agent', 'yes']);
  publicKey = keys.find(key => key.type === 'publishable')?.api_key ?? keys.find(key => key.name === 'anon')?.api_key;
  adminKey = keys.find(key => key.type === 'secret')?.api_key ?? keys.find(key => key.name === 'service_role')?.api_key;
  verify(Boolean(publicKey && adminKey), 'API credentials available in memory');
  const settings = await request('/auth/v1/settings');
  verify(settings.status === 200 && settings.data?.external?.email === true, 'Email Auth provider available');
  const privateSchema = await request('/rest/v1/calendars?select=id&limit=0', { headers: { 'Accept-Profile': 'turni_private' } });
  verify(privateSchema.status === 406 && privateSchema.data?.code === 'PGRST106', 'Private schema excluded from Data API');
  const authSchema = await request('/rest/v1/users?select=id&limit=0', { headers: { 'Accept-Profile': 'auth' } });
  verify(authSchema.status === 406 && authSchema.data?.code === 'PGRST106', 'Auth schema excluded from Data API');
}

async function createUsersAndFixtures() {
  phase = 'synthetic account creation';
  console.log(JSON.stringify({ phase }));
  for (const role of roles) {
    const email = `turni-step2-${runId}-${role}@example.com`;
    const password = randomBytes(24).toString('base64url') + '-aA1!';
    const created = await request('/auth/v1/admin/users', {
      method: 'POST', admin: true,
      body: { email, password, email_confirm: true, app_metadata: { turni_step2_run: runId } }
    });
    verify([200, 201].includes(created.status) && typeof created.data?.id === 'string', `Synthetic ${role} account created`);
    const user = { id: created.data.id, role, email, password };
    users.push(user);
    const login = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    verify(login.status === 200 && login.data?.user?.id === user.id && typeof login.data?.access_token === 'string',
      `${role} authenticated using password grant`);
    user.token = login.data.access_token;
    user.refresh = login.data.refresh_token;
    const identity = await request('/auth/v1/user', { token: user.token });
    verify(identity.status === 200 && identity.data?.id === user.id, `${role} JWT accepted by Auth`);
    verify(identity.data?.role === 'authenticated', `${role} uses ordinary authenticated Auth role`);
  }
  phase = 'synthetic calendar fixtures';
  let fixture = await readFile(new URL('supabase/tests/support/fixtures.sql', root), 'utf8');
  fixture = fixture.slice(fixture.indexOf('insert into public.profiles'));
  for (let index = 0; index < 4; index++) {
    const suffix = String(index + 1).padStart(12, '0');
    fixture = fixture.replaceAll(`00000000-0000-4000-8000-${suffix}`, users[index].id);
    fixture = fixture.replaceAll(`10000000-0000-4000-8000-${suffix}`, calendars[index]);
    fixture = fixture.replaceAll(`20000000-0000-4000-8000-${suffix}`, origins[index]);
  }
  fixture = fixture.replaceAll('30000000-0000-4000-8000-000000000001', operationId);
  fixture = fixture.replace("where email like '%@test.invalid'", `where id in (${users.map(user => `'${user.id}'`).join(',')})`);
  // All interpolated identifiers are server-generated or random UUIDs, never credentials.
  verify([...users.map(user => user.id), ...calendars, ...origins].every(id => /^[0-9a-f-]{36}$/i.test(id)), 'Fixture IDs validated');
  seeded = true;
  await sql(`begin; ${fixture} commit; select true as seeded;`);
}

async function testUserPermissions() {
  phase = 'user JWT permission matrix';
  console.log(JSON.stringify({ phase }));
  for (const [index, user] of users.entries()) {
    for (const table of tables) {
      const filter = permissionFixtureFilter(table);
      const path = `/rest/v1/${table.name}?select=${table.columns}&${filter}`;
      const response = await request(path, { token: user.token });
      verify(response.status === 200 && Array.isArray(response.data) && response.data.length === table.counts[index]
        && (table.name === 'operation_receipts' ? matchesReceiptFixtureScope(response, user.id, operationId)
          : matchesBasePermissionRows(table.name, response.data, users.map(actor => actor.id), calendars, index)),
        `${user.role} reads expected ${table.name} scope`);
      const changes = {
        profiles: { display_name: 'Unexpected write' }, calendars: { name: 'Unexpected write' },
        calendar_members: { role: 'editor' }, shift_types: { description: 'Unexpected write' },
        shifts: { position: 99 }, calendar_invitations: { role: 'editor' }, operation_receipts: { result: {} }
      };
      for (const method of ['POST', 'PATCH', 'DELETE']) {
        const result = await request(`/rest/v1/${table.name}?${filter}`, {
          method, token: user.token, body: method === 'DELETE' ? undefined : changes[table.name]
        });
        verify(denied(result), `${user.role} ${method} ${table.name} denied`);
      }
    }
    for (const [table, column] of [['calendar_invitations', 'token_hash'], ['operation_receipts', 'payload_hash']]) {
      const response = await request(`/rest/v1/${table}?select=${column}`, { token: user.token });
      verify(denied(response), `${user.role} cannot select ${column}`);
    }
    const result = await snapshot(user);
    verify(result.status === 200 && (user.role === 'stranger' ? result.data === null : coherent(result.data)),
      `${user.role} snapshot access`);
    const privateCalendar = await snapshot(user, calendars[1]);
    verify(privateCalendar.status === 200 && (index === 0 ? privateCalendar.data?.calendar?.id === calendars[1] : privateCalendar.data === null),
      `${user.role} private calendar isolation`);
    const deleted = await snapshot(user, calendars[3]);
    verify(deleted.status === 200 && deleted.data === null, `${user.role} tombstone hidden`);
  }
  const shared = (await snapshot(users[0])).data;
  verify(shared?.calendar?.originId === origins[0] && shared.shiftTypes[0].id === 'N-old'
    && shared.shifts['2026-12-31'][0].id === 'morning'
    && shared.shifts['2026-12-31'][1].endDate === '2027-01-01', 'Snapshot preserves origin, order, archived type and night');
  verify(!('endDate' in shared.shifts['2026-12-31'][0])
    && !('startTime' in shared.shifts['2026-12-30'][0]), 'Snapshot canonical field omissions');
  const helper = await request('/rest/v1/rpc/calendar_role', {
    method: 'POST', token: users[0].token, body: { calendar: calendars[0] }
  });
  verify(helper.status === 404 && helper.data?.code === 'PGRST202', 'Private policy helper is not a public RPC');
}

async function testCloudReadAdapter() {
  phase = 'isolated cloud adapter with ordinary user JWTs';
  console.log(JSON.stringify({ phase }));
  const adapters = users.map(() => createCloudReadAdapter({ url: baseUrl, publishableKey: publicKey }));
  for (const [index, adapter] of adapters.entries()) {
    const user = users[index];
    verify((await adapter.listCalendars()).code === 'session-required', `${user.role} adapter requires session`);
    const identity = await adapter.setSession({ accessToken: user.token, userId: user.id });
    verify(identity.ok && identity.data.userId === user.id, `${user.role} adapter verifies ordinary Auth identity`);
    const catalog = await adapter.listCalendars();
    verify(catalog.ok && adapter.isCurrent(catalog), `${user.role} adapter catalog is current`);
    await assertCatalogScope(catalog.data, user.id, `${user.role} adapter catalog scope`);
    const entry = catalog.data.find(item => item.id === (index === 3 ? calendars[2] : calendars[0]));
    verify(entry?.ownerId === users[index === 3 ? 3 : 0].id
      && typeof entry.ownerDisplayName === 'string'
      && entry.role === ['owner', 'editor', 'viewer', 'owner'][index]
      && entry.revision === (index === 3 ? 0 : 7), `${user.role} catalog owner, name, role and revision`);
    const state = await adapter.loadCalendarState(calendars[0]);
    verify(state.ok && (index === 3 ? state.data === null : coherent(state.data)), `${user.role} adapter snapshot scope`);
    const absent = await adapter.loadCalendarState(randomUUID());
    verify(absent.ok && absent.data === null, `${user.role} nonexistent calendar indistinguishable from inaccessible`);
  }
  const anonymousCatalog = await request('/rest/v1/rpc/read_calendar_catalog', { method: 'POST', body: {} });
  verify(denied(anonymousCatalog), 'Anonymous catalog RPC denied');

  const originalName = await sql(`select name from public.calendars where id='${calendars[2]}'`);
  // Administrative SQL only prepares synthetic fixtures; every permission assertion uses user JWTs.
  await sql(`update public.calendars set name=(select name from public.calendars where id='${calendars[0]}')
    where id='${calendars[2]}'; insert into public.calendar_members(calendar_id,user_id,role)
    values ('${calendars[2]}','${users[2].id}','viewer'); select true as homonyms_ready;`);
  const homonyms = await adapters[2].listCalendars();
  verify(homonyms.ok, 'Viewer homonym catalog read succeeds');
  await assertCatalogScope(homonyms.data, users[2].id, 'Viewer complete catalog matches all tracked relationships during homonym probe');
  const twins = homonyms.data.filter(row => [calendars[0], calendars[2]].includes(row.id));
  verify(twins.length === 2 && twins[0].name === twins[1].name
    && new Set(twins.map(item => item.id)).size === 2
    && new Set(twins.map(item => item.ownerId)).size === 2,
  'Viewer adapter preserves two equal names belonging to different owners');
  await sql(`delete from public.calendar_members where calendar_id='${calendars[2]}' and user_id='${users[2].id}';
    update public.calendars set name='${originalName[0].name.replaceAll("'", "''")}' where id='${calendars[2]}';
    select true as homonyms_restored;`);

  const previous = await adapters[1].listCalendars();
  await sql(`delete from public.calendar_members where calendar_id='${calendars[0]}' and user_id='${users[1].id}';
    select true as adapter_revocation;`);
  adapters[1].invalidate();
  verify(!adapters[1].isCurrent(previous), 'Known revocation invalidates previously delivered result context');
  const revokedCatalog = await adapters[1].listCalendars();
  const revokedState = await adapters[1].loadCalendarState(calendars[0]);
  verify(revokedCatalog.ok && revokedState.ok && revokedState.data === null
    && !revokedCatalog.data.some(row => row.id === calendars[0]),
    'Same ordinary JWT loses revoked calendar and snapshot, retaining independently authorized calendars');
  await assertCatalogScope(revokedCatalog.data, users[1].id, 'Revoked editor catalog retains only other authorized tracked fixtures');
  await sql(`insert into public.calendar_members(calendar_id,user_id,role)
    values ('${calendars[0]}','${users[1].id}','editor'); select true as adapter_membership_restored;`);

  let release;
  let buffered;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { buffered = resolve; });
  let delayCatalog = true;
  const switching = createCloudReadAdapter({ url: baseUrl, publishableKey: publicKey,
    fetch: async (url, options) => {
      const response = await fetch(url, options);
      if (delayCatalog && url.endsWith('/rpc/read_calendar_catalog')) {
        delayCatalog = false;
        const data = await response.json();
        buffered();
        await gate; // Deliberately ignore cancellation after the real Data API reply.
        return new Response(JSON.stringify(data), { status: response.status });
      }
      return response;
    } });
  await switching.setSession({ accessToken: users[0].token });
  const oldRequest = switching.listCalendars();
  try {
    await ready;
    verify((await switching.setSession({ accessToken: users[3].token })).ok, 'Account switch verifies second real Auth session');
  } finally { release(); }
  const oldResult = await oldRequest;
  verify(!oldResult.ok && oldResult.code === 'stale-request' && !('data' in oldResult),
    'Buffered real previous-account catalog cannot publish after account switch');
  const next = await switching.listCalendars();
  verify(next.ok && next.context.userId === users[3].id, 'Next catalog belongs to new real session');
  await assertCatalogScope(next.data, users[3].id, 'Next full catalog excludes previous-account and inaccessible fixtures');
  await switching.setSession(null);
  verify(!switching.isCurrent(next) && (await switching.loadCalendarState(calendars[2])).code === 'session-required',
    'Logout clears adapter context without persistent results');
  for (const adapter of adapters) await adapter.setSession(null);
}

async function testUnicodeCompatibility() {
  phase = 'hosted ICU compatibility';
  const pairs = JSON.parse(await readFile(new URL('supabase/tests/support/name-pairs.json', root), 'utf8'));
  const literal = value => "'" + value.replaceAll("'", "''") + "'";
  const values = pairs.map(([left, right], index) => `(${index},${literal(left)},${literal(right)})`).join(',');
  const results = await sql(`with pairs(idx, left_text, right_text) as (values ${values})
    select idx, normalize(turni_private.trim_js(left_text), NFC) collate turni_private.calendar_names
      = normalize(turni_private.trim_js(right_text), NFC) as names_equal,
      lower(turni_private.trim_js(left_text) collate turni_private.unicode_case)
      = lower(turni_private.trim_js(right_text) collate turni_private.unicode_case) as codes_equal
    from pairs order by idx`);
  const collator = new Intl.Collator('en', { usage: 'search', sensitivity: 'accent', ignorePunctuation: false });
  verify(results.length === pairs.length, 'All hosted Unicode fixtures evaluated');
  for (const [index, [left, right]] of pairs.entries()) {
    verify(results[index].names_equal === (collator.compare(left.trim().normalize('NFC'), right.trim().normalize('NFC')) === 0),
      `Hosted calendar-name comparison ${index + 1}`);
    verify(results[index].codes_equal === (left.trim().toLowerCase() === right.trim().toLowerCase()),
      `Hosted type-code comparison ${index + 1}`);
  }
  observations.push({ hostedUnicodeComparisons: pairs.length * 2 });
}

async function testProfileColumnsAndRelationships() {
  phase = 'profile columns and shared relationships';
  console.log(JSON.stringify({ phase }));
  const profile = (user, target) => request(`/rest/v1/profiles?select=user_id,display_name&user_id=eq.${target}`, { token: user.token });
  for (const user of users) {
    const own = await profile(user, user.id);
    verify(own.status === 200 && own.data?.length === 1 && own.data[0].user_id === user.id
      && typeof own.data[0].display_name === 'string'
      && Object.keys(own.data[0]).sort().join(',') === 'display_name,user_id', `${user.role} own minimal profile works`);
    for (const columns of ['created_at', 'updated_at', '*']) {
      const result = await request(`/rest/v1/profiles?select=${columns}&user_id=eq.${user.id}`, { token: user.token });
      verify(denied(result), `${user.role} cannot select own ${columns}`);
    }
    const ownerProfile = await profile(user, users[0].id);
    verify(ownerProfile.status === 200 && ownerProfile.data?.length === (user.role === 'stranger' ? 0 : 1),
      `${user.role} owner-profile row scope unchanged`);
    const timestamp = await request(`/rest/v1/profiles?select=created_at,updated_at&user_id=eq.${users[0].id}`, { token: user.token });
    verify(denied(timestamp), `${user.role} cannot select shared timestamps`);
  }
  const anonymous = await request(`/rest/v1/profiles?select=user_id,display_name&user_id=eq.${users[0].id}`);
  verify(denied(anonymous), 'Anonymous cannot read minimal profile');

  await sql(`insert into public.calendar_members(calendar_id,user_id,role)
    values ('${calendars[1]}','${users[1].id}','viewer'); select true as second_relation;`);
  await sql(`delete from public.calendar_members where calendar_id='${calendars[0]}' and user_id='${users[1].id}';
    select true as first_relation_removed;`);
  const throughSecond = await profile(users[1], users[0].id);
  verify(throughSecond.status === 200 && throughSecond.data?.length === 1, 'Same editor JWT keeps owner profile through second active relationship');
  const formerCollaborator = await profile(users[1], users[2].id);
  verify(formerCollaborator.status === 200 && formerCollaborator.data?.length === 0, 'Removed first relationship hides former collaborator');
  await sql(`delete from public.calendar_members where calendar_id='${calendars[1]}' and user_id='${users[1].id}';
    select true as final_relation_removed;`);
  const revoked = await profile(users[1], users[0].id);
  verify(revoked.status === 200 && revoked.data?.length === 0, 'Same editor JWT loses owner profile after final relationship revocation');
  const ownAfter = await profile(users[1], users[1].id);
  verify(ownAfter.status === 200 && ownAfter.data?.length === 1, 'Own minimal profile survives final relationship revocation');
  await sql(`insert into public.calendar_members(calendar_id,user_id,role)
    values ('${calendars[0]}','${users[1].id}','editor'); select true as original_relation_restored;`);
  const restored = await profile(users[1], users[0].id);
  verify(restored.status === 200 && restored.data?.length === 1, 'Profile becomes readable again after explicit membership restoration');
}

async function testAnonymousAndSessions() {
  phase = 'anonymous requests and sessions';
  for (const table of tables) {
    const filter = permissionFixtureFilter(table);
    const response = await request(`/rest/v1/${table.name}?select=${table.columns}&${filter}`);
    verify(denied(response), `anonymous ${table.name} read denied`);
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const result = await request(`/rest/v1/${table.name}?${filter}`, {
        method, body: method === 'DELETE' ? undefined : {}
      });
      verify(denied(result), `anonymous ${method} ${table.name} denied`);
    }
  }
  verify(denied(await snapshot()), 'Anonymous snapshot denied');
  const invalid = await request('/rest/v1/calendars?select=id', { token: 'invalid-test-token' });
  verify(invalid.status === 401, 'Invalid bearer token rejected');
  const logout = await request('/auth/v1/logout?scope=local', { method: 'POST', token: users[3].token });
  verify(logout.status === 204, 'Synthetic stranger session logged out');
  const refresh = await request('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST', body: { refresh_token: users[3].refresh }
  });
  verify([400, 401, 403].includes(refresh.status), 'Logged-out refresh token rejected');
  const stillValid = await request(`/rest/v1/calendars?select=id&id=${calendarScope}`, { token: users[3].token });
  observations.push({ accessTokenAfterLogoutStatus: stillValid.status });
}

async function testConsistencyAndRevocation() {
  phase = 'snapshot consistency with fixture-only writer';
  console.log(JSON.stringify({ phase }));
  let readingCount = 0;
  for (const revision of [8, 9]) {
    let writing = true;
    const writer = sql(`begin; update public.calendars set revision=${revision} where id='${calendars[0]}';
      select pg_sleep(0.5); update public.shift_types set description='Notte ${revision}'
      where calendar_id='${calendars[0]}' and id='N'; commit; select true as updated;`)
      .finally(() => { writing = false; });
    const reads = (async () => {
      for (let attempt = 0; attempt < 30 && writing; attempt++) {
        const result = await snapshot(users[2]);
        verify(result.status === 200 && coherent(result.data), 'Viewer snapshot coherent during fixture update');
        readingCount++;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    })();
    await Promise.all([writer, reads]);
    const after = await snapshot(users[2]);
    verify(after.status === 200 && after.data?.revision === revision && coherent(after.data), 'Viewer sees committed fixture revision');
  }
  observations.push({ snapshotReadsWhileWriterPending: readingCount });
  phase = 'membership revocation';
  await sql(`delete from public.calendar_members where calendar_id='${calendars[0]}' and user_id='${users[1].id}';
    select true as revoked;`);
  const revoked = await snapshot(users[1]);
  verify(revoked.status === 200 && revoked.data === null, 'Same editor JWT loses access after membership revocation');
  const rows = await request(`/rest/v1/shifts?select=id&calendar_id=${calendarScope}`, { token: users[1].token });
  verify(rows.status === 200 && rows.data?.length === 0, 'Revoked editor loses direct shift reads');
}


async function testCloudSessionProvider() {
  phase = 'real cloud Auth provider';
  verify(publicKey.startsWith('sb_publishable_'), 'Provider uses publishable key');
  let refreshToken;
  const provider = createCloudSessionProvider({
    url: baseUrl, publishableKey: publicKey,
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      if (url.includes('/auth/v1/token?') && response.ok) {
        const data = await response.clone().json();
        refreshToken = data.refresh_token;
      }
      return response;
    }
  });
  const owner = users[0], stranger = users[3];
  try {
    const login = await provider.signIn(owner.email, owner.password);
    verify(login.ok && login.context.userId === owner.id, 'Provider verified owner login');
    const catalog = await provider.listCalendars();
    verify(catalog.ok && catalog.data.some(row => row.id === calendars[0]), 'Provider owner catalog');
    await assertCatalogScope(catalog.data, owner.id, 'Provider full owner catalog matches tracked fixture access');
    const state = await provider.loadCalendarState(calendars[0]);
    verify(state.ok && coherent(state.data), 'Provider owner snapshot');
    const refreshed = await provider.refresh();
    verify(refreshed.ok && refreshed.context.userId === owner.id && !provider.isCurrent(catalog), 'Real refresh invalidates old context');
    const refreshedCatalog = await provider.listCalendars();
    verify(provider.isCurrent(refreshedCatalog), 'Refreshed session reads catalog');
    await assertCatalogScope(refreshedCatalog.data, owner.id, 'Refreshed catalog excludes unauthorized fixture identities');
    const ownerLogout = await provider.signOut();
    verify(ownerLogout.ok && ownerLogout.remoteRevoked, 'Provider owner logout');
    const switched = await provider.signIn(stranger.email, stranger.password);
    verify(switched.ok && switched.context.userId === stranger.id, 'Provider switches to stranger');
    const deniedSnapshot = await provider.loadCalendarState(calendars[0]);
    verify(deniedSnapshot.ok && deniedSnapshot.data === null, 'Stranger cannot read owner snapshot');
    const revokedToken = refreshToken;
    verify(typeof revokedToken === 'string' && revokedToken.length > 0, 'Refresh credential captured in test memory');
    const logout = await provider.signOut();
    verify(logout.ok && logout.remoteRevoked && provider.getContext() === null, 'Provider logout clears local context');
    verify((await provider.listCalendars()).code === 'session-required', 'Provider reads blocked after logout');
    const revoked = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: revokedToken } });
    verify([400,401,403].includes(revoked.status), 'Provider logged-out refresh credential rejected');
  } finally {
    provider.invalidate();
    refreshToken = undefined;
  }
}

async function cleanup() {
  phase = 'synthetic fixture cleanup';
  // Verify origin before any DELETE, including Auth's cascading deletion.
  const authUsers = [];
  for (const user of users) {
    const response = await request(`/auth/v1/admin/users/${user.id}`, { admin: true });
    if (response.status !== 200) throw new Error('Cleanup refused: synthetic account identity unavailable');
    authUsers.push(response.data?.user ?? response.data);
  }
  const tracked = fixtureIds([...calendars, ...extraFixtureCalendars]);
  const fixtureCalendars = users.length ? await sql(`select id,owner_id as "ownerId" from public.calendars
    where id in (${tracked.map(id => `'${id}'`).join(',')})
      or owner_id in (${fixtureIds(users.map(user => user.id)).map(id => `'${id}'`).join(',')})`, true) : [];
  const cleanupPlan = prepareFixtureCleanup({ runId, users, authUsers, trackedCalendars: tracked, calendars: fixtureCalendars });
  if (!seeded && fixtureCalendars.length) throw new Error('Cleanup refused: unexpected calendars before fixture seed');
  if (seeded) {
    await sql(fixtureCleanupSql(cleanupPlan));
  }
  for (const user of users) {
    const removed = await request(`/auth/v1/admin/users/${user.id}`, { method: 'DELETE', admin: true });
    if (![200, 204, 404].includes(removed.status)) throw new Error('Synthetic account cleanup failed');
    const absent = await request(`/auth/v1/admin/users/${user.id}`, { admin: true });
    verify(absent.status === 404, 'Synthetic Auth account absent after cleanup');
  }
  if (seeded) {
    const actorList = users.map(user => `'${user.id}'`).join(',');
    const calendarList = [...calendars, ...extraFixtureCalendars].map(id => `'${id}'`).join(',');
    const remaining = await sql(`select (
      (select count(*) from public.profiles where user_id in (${actorList})) +
      (select count(*) from public.calendars where id in (${calendarList})) +
      (select count(*) from public.calendar_members where calendar_id in (${calendarList})) +
      (select count(*) from public.shifts where calendar_id in (${calendarList})) +
      (select count(*) from public.shift_types where calendar_id in (${calendarList})) +
      (select count(*) from public.calendar_invitations where calendar_id in (${calendarList})) +
      (select count(*) from public.operation_receipts where actor_id in (${actorList})))::int as remaining`);
    verify(remaining[0]?.remaining === 0, 'All seven tables cleared of this run fixtures');
  }
  if (profileChecks && users.length) {
    const remaining = await sql(`select count(*)::int as remaining from turni_private.profile_details
      where user_id in (${users.map(user => `'${user.id}'`).join(',')})`, true);
    verify(remaining[0]?.remaining === 0, 'Private synthetic profiles removed by account cleanup');
  }
  cleanupComplete = true;
}

try {
  await prepare();
  if (calendarActionChecks) {
    const installed = await sql("select exists(select 1 from supabase_migrations.schema_migrations where version='20261222001700') as ready",true);
    verify(installed[0]?.ready===true,'Calendar deletion migration 017 must be applied before action fixtures');
  }
  if (profileChecks) {
    const installed = await sql("select exists(select 1 from supabase_migrations.schema_migrations where version='20261222001600') as ready", true);
    verify(installed[0]?.ready === true, 'Profile migration 016 must be applied before profile fixtures');
  }
  await testUnicodeCompatibility();
  await createUsersAndFixtures();
  if (profileOnly) {
    await testUserProfileApi({ request, sql, users, calendars, verify });
  } else if (calendarActionsOnly) {
    phase = 'ordinary JWT calendar action adapters and deletion';
    await testCalendarActionsApi({ request, sql, users, verify, trackCalendar, assertCatalog: assertCatalogScope, adapterOptions: { url: baseUrl, publishableKey: publicKey } });
  } else {
  if (!renameOnly && !saveAttemptOnly && !snapshotSaveOnly && !saveAdapterOnly && !createOnly) {
    phase = 'isolated create adapter with ordinary JWTs';
    console.log(JSON.stringify({ phase }));
    await testCloudCreateAdapterApi({ request, sql, users, verify, trackCalendar, assertCatalog: assertCatalogScope,
      adapterOptions: { url: baseUrl, publishableKey: publicKey } });
  }
  if (!renameOnly && !saveAttemptOnly && !snapshotSaveOnly && !saveAdapterOnly && !createAdapterOnly) {
    phase = 'ordinary JWT atomic calendar creation';
    console.log(JSON.stringify({ phase }));
    await testCreateCalendarApi({ request, sql, users, verify, trackCalendar, assertCatalog: assertCatalogScope, reservedOperationId: operationId });
  }
  if (!renameOnly && !saveAttemptOnly && !snapshotSaveOnly && !createOnly && !createAdapterOnly) {
    phase = 'isolated save adapter with ordinary JWTs';
    console.log(JSON.stringify({ phase }));
    await testCloudSaveAdapterApi({ request, sql, users, verify, trackCalendar,
      adapterOptions: { url: baseUrl, publishableKey: publicKey } });
  }
  if (!renameOnly && !saveAttemptOnly && !saveAdapterOnly && !createOnly && !createAdapterOnly) {
    phase = 'ordinary JWT atomic snapshot save';
    console.log(JSON.stringify({ phase }));
    await testSnapshotSaveApi({ request, sql, users, verify, trackCalendar });
    phase = 'ordinary JWT type/version/shift deletion flows';
    await testTypeDeleteApi({ request, sql, users, verify, trackCalendar });
  }
  if (!renameOnly && !snapshotSaveOnly && !saveAdapterOnly && !createOnly && !createAdapterOnly) {
    phase = 'ordinary JWT save preparation isolation';
    console.log(JSON.stringify({ phase }));
    await testSaveAttemptApi({ request, sql, users, calendars, verify });
  }
  if (!saveAttemptOnly && !snapshotSaveOnly && !saveAdapterOnly && !createOnly && !createAdapterOnly) {
    phase = 'ordinary JWT atomic rename';
    console.log(JSON.stringify({ phase }));
    await testRenameApi({ request, sql, users, verify,
      trackCalendar, reservedOperationId: operationId });
  }
  if (!renameOnly && !saveAttemptOnly && !snapshotSaveOnly && !saveAdapterOnly && !createOnly && !createAdapterOnly) {
    await testUserPermissions();
    await testCloudReadAdapter();
    await testProfileColumnsAndRelationships();
    phase = 'ordinary JWT calendar action adapters and deletion';
    await testCalendarActionsApi({ request, sql, users, verify, trackCalendar, assertCatalog: assertCatalogScope, adapterOptions: { url: baseUrl, publishableKey: publicKey } });
    phase = 'ordinary JWT private/public profile';
    await testUserProfileApi({ request, sql, users, calendars, verify });
    await testAnonymousAndSessions();
    await testCloudSessionProvider();
    await testConsistencyAndRevocation();
  }
  }
  completed = true;
} catch (error) {
  console.error(JSON.stringify({ result: 'failed', phase, check: error.message, passedChecks: checks.length }));
  process.exitCode = 1;
} finally {
  try {
    await cleanup();
    console.log(JSON.stringify({ cleanupComplete, syntheticAccounts: users.length }));
  } catch {
    console.error(JSON.stringify({ cleanupComplete: false, testRunId: runId,
      note: 'Inspect only this test run before retrying cleanup' }));
    process.exitCode = 1;
  }
}
if (completed && cleanupComplete) {
  console.log(JSON.stringify({ result: 'passed', projectRef, checks: checks.length, observations }));
}
