select pg_temp.ok((select not prosecdef and proconfig @> array['search_path=""']
  from pg_proc where oid='public.read_calendar_catalog()'::regprocedure), 'catalog uses invoker and fixed path') as check;
select pg_temp.ok(has_function_privilege('authenticated','public.read_calendar_catalog()','EXECUTE')
  and not has_function_privilege('anon','public.read_calendar_catalog()','EXECUTE')
  and not has_function_privilege('service_role','public.read_calendar_catalog()','EXECUTE'), 'catalog execution restricted to authenticated') as check;
update public.calendars set name='Condiviso' where id='10000000-0000-4000-8000-000000000003';
insert into public.calendar_members(calendar_id,user_id,role) values
  ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000003','viewer');

set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001"}';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.read_calendar_catalog())=2, 'owner catalog scope') as check;
select pg_temp.ok((select bool_and(item->>'role'='owner') from jsonb_array_elements(public.read_calendar_catalog()) item), 'owner role derived on server') as check;
select pg_temp.ok((select count(*)=1 from jsonb_array_elements(public.read_calendar_catalog()) item
  where item->>'id'='10000000-0000-4000-8000-000000000001' and item->>'revision'='7'
    and item->>'ownerDisplayName'='Owner'), 'catalog includes revision and owner display name') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002"}';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.read_calendar_catalog())=1
  and public.read_calendar_catalog()->0->>'role'='editor', 'editor catalog scope and role') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000003"}';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.read_calendar_catalog())=2, 'viewer reads both shared homonyms') as check;
select pg_temp.ok((select count(distinct item->>'ownerId')=2 and bool_and(item->>'name'='Condiviso')
  and bool_and(item->>'role'='viewer') from jsonb_array_elements(public.read_calendar_catalog()) item), 'homonyms retain distinct owners') as check;
reset role;
delete from public.profiles where user_id='00000000-0000-4000-8000-000000000004';
set local role authenticated;
select pg_temp.ok((select count(*)=1 from jsonb_array_elements(public.read_calendar_catalog()) item
  where item->>'ownerId'='00000000-0000-4000-8000-000000000004' and item->'ownerDisplayName'='null'::jsonb),
  'missing owner profile preserves calendar with explicit null display name') as check;
reset role;
delete from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000001'
  and user_id='00000000-0000-4000-8000-000000000003';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.read_calendar_catalog())=1
  and public.read_calendar_catalog()->0->>'ownerId'='00000000-0000-4000-8000-000000000004', 'revoked calendar removed from catalog') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000004"}';
set local role authenticated;
select pg_temp.ok(jsonb_array_length(public.read_calendar_catalog())=1
  and public.read_calendar_catalog()->0->>'role'='owner', 'stranger sees only own calendar') as check;
reset role;
set local request.jwt.claims='{}';
set local role authenticated;
select pg_temp.ok(public.read_calendar_catalog()='[]'::jsonb, 'missing subject yields empty catalog') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate('select public.read_calendar_catalog()','42501','anonymous catalog denied') as check;
reset role;
