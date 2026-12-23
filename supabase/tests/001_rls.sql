set local statement_timeout = '5s';

select pg_temp.ok((select count(*) = 7 and bool_and(c.relrowsecurity and not c.relforcerowsecurity)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('profiles', 'calendars', 'calendar_members',
    'shift_types', 'shifts', 'calendar_invitations', 'operation_receipts')), 'RLS on every application table') as check;
select pg_temp.ok((select count(*) = 2 and bool_and(p.prosecdef and r.rolname = 'postgres'
    and (r.rolbypassrls or r.rolsuper) and p.proconfig @> array['search_path=""'])
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_roles r on r.oid = p.proowner
  where n.nspname = 'turni_private' and p.proname in ('calendar_role', 'can_read_profile')),
  'private helpers have fixed path and RLS-bypassing owner') as check;
select pg_temp.ok(not exists (select 1 from pg_policies where schemaname = 'public'
  and tablename in ('profiles', 'calendars', 'calendar_members', 'shift_types', 'shifts',
    'calendar_invitations', 'operation_receipts') and cmd <> 'SELECT'), 'no write policies installed') as check;
select pg_temp.ok(not has_schema_privilege('authenticated', 'public', 'CREATE')
  and not has_schema_privilege('anon', 'public', 'CREATE'), 'API roles cannot create public objects') as check;
select pg_temp.ok(not exists (select 1 from pg_roles where rolname in ('anon', 'authenticated')
  and (rolsuper or rolbypassrls)), 'client roles cannot bypass RLS') as check;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(turni_private.calendar_role('10000000-0000-4000-8000-000000000001') = 'owner', 'owner role from calendar') as check;
select pg_temp.ok((select count(*) = 2 from public.calendars), 'owner sees only own live calendars') as check;
select pg_temp.ok((select count(*) = 2 from public.calendar_members), 'owner reads members without recursion') as check;
select pg_temp.ok((select count(*) = 4 from public.shift_types), 'owner types isolated') as check;
select pg_temp.ok((select count(*) = 4 from public.shifts), 'owner shifts isolated') as check;
select pg_temp.ok((select count(*) = 3 from public.profiles), 'owner sees shared profiles without recursion') as check;
select pg_temp.ok((select count(email) = 2 from public.calendar_invitations), 'owner sees own invitations') as check;
select pg_temp.ok((select count(result) = 1 from public.operation_receipts), 'owner sees own receipt') as check;
select pg_temp.expect_sqlstate('select token_hash from public.calendar_invitations', '42501', 'owner cannot read invite digest') as check;
select pg_temp.expect_sqlstate('select payload_hash from public.operation_receipts', '42501', 'owner cannot read payload fingerprint') as check;
select pg_temp.expect_sqlstate('select * from auth.users', '42501', 'client cannot read Auth email catalog') as check;
select pg_temp.direct_writes_denied('owner') as check;
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(turni_private.calendar_role('10000000-0000-4000-8000-000000000001') = 'editor', 'editor role from membership') as check;
select pg_temp.ok((select count(*) = 1 from public.calendars), 'editor sees only shared live calendar') as check;
select pg_temp.ok((select count(*) = 2 from public.calendar_members), 'editor reads membership without recursion') as check;
select pg_temp.ok((select count(*) = 3 from public.profiles), 'editor shared profile scope') as check;
select pg_temp.ok((select count(*) = 3 from public.shifts), 'editor reads shared shifts') as check;
select pg_temp.ok((select count(*) = 3 from public.shift_types), 'editor reads shared types') as check;
select pg_temp.ok((select count(email) = 0 from public.calendar_invitations), 'editor cannot read invitations') as check;
select pg_temp.ok((select count(result) = 1 from public.operation_receipts), 'editor cannot read other receipts') as check;
select pg_temp.direct_writes_denied('editor') as check;
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(turni_private.calendar_role('10000000-0000-4000-8000-000000000001') = 'viewer', 'viewer role from membership') as check;
select pg_temp.ok((select count(*) = 1 from public.calendars), 'viewer shared calendar scope') as check;
select pg_temp.ok((select count(*) = 2 from public.calendar_members), 'viewer reads members without recursion') as check;
select pg_temp.ok((select count(*) = 3 from public.shifts), 'viewer shared shifts scope') as check;
select pg_temp.ok((select count(*) = 3 from public.shift_types), 'viewer shared types scope') as check;
select pg_temp.ok((select count(*) = 3 from public.profiles), 'viewer shared profile scope') as check;
select pg_temp.ok((select count(email) = 0 from public.calendar_invitations), 'viewer cannot read invitations') as check;
select pg_temp.ok((select count(result) = 1 from public.operation_receipts), 'viewer own receipt scope') as check;
select pg_temp.direct_writes_denied('viewer') as check;
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(turni_private.calendar_role('10000000-0000-4000-8000-000000000001') is null, 'stranger gets no shared role') as check;
select pg_temp.ok((select count(*) = 1 from public.calendars), 'stranger sees own separate calendar') as check;
select pg_temp.ok((select count(*) = 0 from public.calendar_members), 'stranger cannot read shared members') as check;
select pg_temp.ok((select count(*) = 1 from public.shift_types), 'stranger types isolated') as check;
select pg_temp.ok((select count(*) = 1 from public.shifts), 'stranger shifts isolated') as check;
select pg_temp.ok((select count(*) = 1 from public.profiles), 'stranger cannot enumerate shared profiles') as check;
select pg_temp.ok((select count(email) = 1 from public.calendar_invitations), 'stranger invitations isolated') as check;
select pg_temp.ok((select count(result) = 1 from public.operation_receipts), 'stranger receipts isolated') as check;
select pg_temp.direct_writes_denied('stranger') as check;
reset role;

-- No subject remains denied even with an authenticated database role.
set local request.jwt.claims = '{}';
set local role authenticated;
select pg_temp.ok((select count(*) = 0 from public.calendars), 'missing subject sees no calendars') as check;
select pg_temp.ok((select count(*) = 0 from public.calendar_members), 'missing subject sees no members') as check;
select pg_temp.ok((select count(*) = 0 from public.profiles), 'missing subject sees no profiles') as check;
select pg_temp.ok((select count(*) = 0 from public.shift_types), 'missing subject sees no types') as check;
select pg_temp.ok((select count(*) = 0 from public.shifts), 'missing subject sees no shifts') as check;
select pg_temp.ok((select count(email) = 0 from public.calendar_invitations), 'missing subject sees no invitations') as check;
select pg_temp.ok((select count(result) = 0 from public.operation_receipts), 'missing subject sees no receipts') as check;
select pg_temp.direct_writes_denied('missing subject') as check;
reset role;

set local role anon;
select pg_temp.expect_sqlstate('select * from public.calendars', '42501', 'anonymous cannot read calendars') as check;
select pg_temp.expect_sqlstate('select * from public.calendar_members', '42501', 'anonymous cannot read members') as check;
select pg_temp.expect_sqlstate('select * from public.profiles', '42501', 'anonymous cannot read profiles') as check;
select pg_temp.expect_sqlstate('select * from public.shift_types', '42501', 'anonymous cannot read types') as check;
select pg_temp.expect_sqlstate('select * from public.shifts', '42501', 'anonymous cannot read shifts') as check;
select pg_temp.expect_sqlstate('select email from public.calendar_invitations', '42501', 'anonymous cannot read invitations') as check;
select pg_temp.expect_sqlstate('select result from public.operation_receipts', '42501', 'anonymous cannot read receipts') as check;
select pg_temp.expect_sqlstate($q$select turni_private.calendar_role('10000000-0000-4000-8000-000000000001')$q$,
  '42501', 'anonymous cannot call private helper') as check;
select pg_temp.direct_writes_denied('anonymous') as check;
reset role;

-- BYPASSRLS alone does not grant table writes in this foundation.
set local role service_role;
select pg_temp.direct_writes_denied('service role without table grants') as check;
reset role;

-- Verify RLS independently of GRANT: temporary DML privileges are rolled back.
grant insert, update, delete on public.calendars to authenticated;
grant execute on function turni_private.trim_js(text) to authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name)
  values ('00000000-0000-4000-8000-000000000001', 'Attempt')$q$, '42501', 'RLS denies insert despite temporary grant') as check;
with changed as (update public.calendars set name = 'Attempt' returning id)
select pg_temp.ok((select count(*) = 0 from changed), 'RLS blocks all updates despite temporary grant') as check;
with removed as (delete from public.calendars returning id)
select pg_temp.ok((select count(*) = 0 from removed), 'RLS blocks all deletes despite temporary grant') as check;
reset role;
revoke insert, update, delete on public.calendars from authenticated;
revoke execute on function turni_private.trim_js(text) from authenticated;

-- Revocation and soft deletion affect all read paths in the next statement.
delete from public.calendar_members where calendar_id = '10000000-0000-4000-8000-000000000001'
  and user_id = '00000000-0000-4000-8000-000000000002';
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
set local role authenticated;
select pg_temp.ok((select count(*) = 0 from public.calendars), 'revoked editor loses calendar') as check;
select pg_temp.ok((select count(*) = 0 from public.shifts), 'revoked editor loses shifts') as check;
select pg_temp.ok((select count(*) = 1 from public.profiles), 'revoked editor loses shared profiles') as check;
reset role;
