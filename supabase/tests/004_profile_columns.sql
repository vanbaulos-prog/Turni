set local statement_timeout = '5s';
select pg_temp.ok(not has_table_privilege('authenticated','public.profiles','SELECT'), 'profile whole-row SELECT revoked') as check;
select pg_temp.ok(has_column_privilege('authenticated','public.profiles','user_id','SELECT')
  and has_column_privilege('authenticated','public.profiles','display_name','SELECT'), 'minimal profile columns granted') as check;
select pg_temp.ok(not has_column_privilege('authenticated','public.profiles','created_at','SELECT')
  and not has_column_privilege('authenticated','public.profiles','updated_at','SELECT'), 'profile timestamp privileges absent') as check;
select pg_temp.ok(not has_any_column_privilege('anon','public.profiles','SELECT')
  and not has_any_column_privilege('service_role','public.profiles','SELECT'), 'other API roles get no profile columns') as check;
select pg_temp.ok(not exists (
  select 1 from pg_class c cross join lateral aclexplode(c.relacl) a
  where c.oid='public.profiles'::regclass and a.grantee=0 and a.privilege_type='SELECT'
  union all
  select 1 from pg_attribute t cross join lateral aclexplode(t.attacl) a
  where t.attrelid='public.profiles'::regclass and a.grantee=0 and a.privilege_type='SELECT'
), 'PUBLIC gets no table or column SELECT') as check;
select pg_temp.ok((select relrowsecurity from pg_class where oid='public.profiles'::regclass)
  and (select count(*)=1 from pg_policies where schemaname='public' and tablename='profiles'
    and policyname='profiles_read' and cmd='SELECT' and qual='turni_private.can_read_profile(user_id)'), 'original profile RLS retained') as check;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
set local role authenticated;
select pg_temp.ok((select count(user_id)=1 and min(display_name)='Owner' from public.profiles
  where user_id='00000000-0000-4000-8000-000000000001'), 'collaborator reads owner ID and name') as check;
select pg_temp.ok((select count(user_id)=1 and min(display_name)='Editor' from public.profiles
  where user_id='00000000-0000-4000-8000-000000000002'), 'own ID and display name remain readable') as check;
select pg_temp.expect_sqlstate('select created_at from public.profiles', '42501', 'collaborator cannot read created_at') as check;
select pg_temp.expect_sqlstate('select updated_at from public.profiles', '42501', 'collaborator cannot read updated_at') as check;
select pg_temp.expect_sqlstate('select * from public.profiles', '42501', 'SELECT star cannot expose timestamps') as check;
select pg_temp.expect_sqlstate($q$select created_at from public.profiles
  where user_id='00000000-0000-4000-8000-000000000002'$q$, '42501', 'own timestamp also excluded') as check;
select pg_temp.ok((select count(user_id)=0 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000004'), 'collaborator cannot enumerate stranger profile') as check;
reset role;

-- A second active relationship keeps the shared profile readable.
insert into public.calendar_members(calendar_id,user_id,role) values
  ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','viewer');
delete from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000001'
  and user_id='00000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.ok((select count(user_id)=1 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000001'), 'second relationship preserves owner profile') as check;
select pg_temp.ok((select count(user_id)=0 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000003'), 'first relationship no longer exposes former collaborator') as check;
reset role;
delete from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000002'
  and user_id='00000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.ok((select count(user_id)=0 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000001'), 'last relationship revocation hides owner profile') as check;
select pg_temp.ok((select count(user_id)=1 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000002'), 'own profile survives relationship revocation') as check;
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004"}';
set local role authenticated;
select pg_temp.ok((select count(user_id)=0 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000001'), 'stranger cannot read shared profile') as check;
select pg_temp.ok((select count(user_id)=1 from public.profiles
  where user_id='00000000-0000-4000-8000-000000000004'), 'stranger reads own minimal profile') as check;
reset role;
set local request.jwt.claims = '{}';
set local role authenticated;
select pg_temp.ok((select count(user_id)=0 from public.profiles), 'missing subject sees no minimal profiles') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate('select user_id,display_name from public.profiles','42501','anonymous minimal profile denied') as check;
reset role;
