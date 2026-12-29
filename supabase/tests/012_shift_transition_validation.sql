-- Server-derived candidates. All fixtures/helpers roll back in the runner.
create function pg_temp.accept_shift_transition(ot jsonb, os jsonb, nt jsonb, ns jsonb, expected jsonb, label text)
returns text language plpgsql security invoker as $$
declare actual jsonb; field record;
begin
  actual := turni_private.validate_snapshot_shift_transition(ot,os,nt,ns);
  if not (actual ?& array['candidateIds','addedIds','modifiedIds','removedIds','orderChangedIds'])
    or actual - array['candidateIds','addedIds','modifiedIds','removedIds','orderChangedIds']::text[] <> '{}'::jsonb then
    raise exception 'FAILED: % (unexpected delta shape)', label;
  end if;
  for field in select key,value from jsonb_each(expected) loop
    if actual->field.key is distinct from field.value then raise exception 'FAILED: %', label; end if;
  end loop;
  return 'ok - ' || label;
end;
$$;
create function pg_temp.reject_shift_transition(ot jsonb, os jsonb, nt jsonb, ns jsonb, reason text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    perform turni_private.validate_snapshot_shift_transition(ot,os,nt,ns);
  exception when sqlstate '22023' then
    if sqlerrm <> reason then raise exception 'FAILED: % (unexpected validation code)', label; end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: % (accepted invalid transition)', label;
end;
$$;
create temporary table shift_transition_input(types jsonb, shifts jsonb) on commit drop;
insert into shift_transition_input values (
  '[{"id":"M","code":"M","description":"Mattina","color":"#123456"},
    {"id":"N","code":"N","description":"Altra","color":"#abcdef"}]',
  '{"2026-12-01":[{"id":"a","typeId":"M","kind":"timed","startTime":"08:00","endTime":"14:00"},
    {"id":"b","typeId":"M","kind":"timed","startTime":"12:00","endTime":"16:00"},
    {"id":"spare","typeId":"M","kind":"timed","startTime":"17:00","endTime":"18:00"}]}');

select pg_temp.ok((select not prosecdef and provolatile='i' and not proisstrict
  and proowner='postgres'::regrole and proconfig @> array['search_path=""']
  from pg_proc where oid='turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)'::regprocedure),
  'private pure shift transition with no caller candidate argument') as check;
select pg_temp.ok(not has_function_privilege(role_name,
  'turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)','EXECUTE'),
  'shift transition EXECUTE denied to ' || role_name) as check from (values ('anon'),('authenticated'),('service_role')) roles(role_name);
select pg_temp.ok(not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid='turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)'::regprocedure
    and a.grantee=0 and a.privilege_type='EXECUTE'),'PUBLIC shift transition EXECUTE denied') as check;
select pg_temp.ok(to_regprocedure('public.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)') is null,
  'no public shift transition wrapper') as check;
select pg_temp.accept_shift_transition('[]','{}','[]','{}',
  '{"candidateIds":[],"addedIds":[],"modifiedIds":[],"removedIds":[],"orderChangedIds":[]}', 'empty transition') as check;
select pg_temp.accept_shift_transition(types,shifts,types,shifts,
  '{"candidateIds":[],"addedIds":[],"modifiedIds":[],"removedIds":[],"orderChangedIds":[]}',
  'unchanged historical overlap remains admitted') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,
  shifts || '{"2026-12-03":[{"id":"new","typeId":"M","kind":"all-day"}]}'::jsonb,
  '{"candidateIds":["new"],"addedIds":["new"],"modifiedIds":[],"removedIds":[]}',
  'disjoint addition is derived, unrelated historical overlap remains') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-01}',
    '[{"id":"new","typeId":"M","kind":"timed","startTime":"00:00","endTime":"01:00"}]'::jsonb || (shifts->'2026-12-01')),
  '{"candidateIds":["new"],"addedIds":["new"],"modifiedIds":[],"orderChangedIds":["a","b","spare"]}',
  'insertion compacts indexes without promoting unchanged historical entries') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,
  jsonb_set(shifts,'{2026-12-01}',jsonb_build_array(shifts#>'{2026-12-01,2}',shifts#>'{2026-12-01,0}',shifts#>'{2026-12-01,1}')),
  types,jsonb_set(shifts,'{2026-12-01}',(shifts->'2026-12-01') - 2),
  '{"candidateIds":[],"modifiedIds":[],"removedIds":["spare"],"orderChangedIds":["a","b"]}',
  'removal of unrelated first entry preserves remaining historical overlap despite index changes') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-01}',jsonb_build_array(shifts#>'{2026-12-01,1}',shifts#>'{2026-12-01,0}',shifts#>'{2026-12-01,2}')),
  '{"candidateIds":[],"modifiedIds":[],"orderChangedIds":["b","a"]}',
  'order-only edit is tracked but not a temporal candidate') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-01}',(shifts->'2026-12-01') - 0),
  '{"candidateIds":[],"removedIds":["a"]}', 'removal can eliminate historical conflict') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,'{}',
  '{"candidateIds":[],"removedIds":["a","b","spare"]}', 'all removals without type-history destruction') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,2,typeId}','"N"'),
  '{"candidateIds":["spare"],"modifiedIds":["spare"]}', 'disjoint type reassignment is still a candidate') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,endTime}','"12:00"'),
  '{"candidateIds":["a"],"modifiedIds":["a"]}', 'historical entry modified to touch the other endpoint is accepted') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-01}',(shifts->'2026-12-01') - 2) ||
    jsonb_build_object('2026-12-03',jsonb_build_array(shifts#>'{2026-12-01,2}')),
  '{"candidateIds":["spare"],"modifiedIds":["spare"],"addedIds":[],"removedIds":[]}',
  'date move preserves ID and is a temporal candidate') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,endDate}','"2026-12-01"'),
  '{"candidateIds":[],"modifiedIds":[]}', 'explicit and inferred equal endDate are not a semantic edit') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,extra}','true'),
  '{"candidateIds":[],"modifiedIds":[]}', 'extra metadata is not an interval or identity edit') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,shifts,jsonb_set(types,'{0,archived}','true'),shifts,
  '{"candidateIds":[],"modifiedIds":[]}', 'archive-only type operation does not recheck historical pairs') as check from shift_transition_input;

select pg_temp.reject_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,typeId}','"N"'),
  'shift-overlap','type-only edit makes the same historical interval relevant') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,endTime}','"13:00"'),
  'shift-overlap','interval edit still conflicting with history is rejected') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,id}','"replacement"'),
  'shift-overlap','identity replacement is new candidate, not an unchanged historical entry') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-01,0}','{"id":"a","typeId":"M","kind":"all-day"}'),
  'shift-overlap','kind change is a candidate') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,'{}',types,
  '{"2026-12-01":[{"id":"new1","typeId":"M","kind":"timed","startTime":"08:00","endTime":"12:00"},
    {"id":"new2","typeId":"M","kind":"timed","startTime":"11:00","endTime":"14:00"}]}',
  'shift-overlap','two added candidates are checked against each other') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,
  '{"2026-12-31":[{"id":"night","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}]}',types,
  '{"2026-12-31":[{"id":"night","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2027-01-01":[{"id":"new","typeId":"M","kind":"timed","startTime":"05:00","endTime":"08:00"}]}',
  'shift-overlap','new candidate overlaps unchanged previous-year night') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,
  '{"2026-12-31":[{"id":"night","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}]}',types,
  '{"2026-12-31":[{"id":"night","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00","endDate":"2027-01-01"}],
    "2027-01-01":[{"id":"new","typeId":"M","kind":"timed","startTime":"06:00","endTime":"08:00"}]}',
  '{"candidateIds":["new"],"addedIds":["new"],"modifiedIds":[]}',
  'adjacent addition and equivalent explicit night endDate') as check from shift_transition_input;
select pg_temp.accept_shift_transition(types,
  '{"2026-12-01":[{"id":"old","typeId":"M","kind":"all-day"}]}',types,
  '{"2026-12-01":[{"id":"new","typeId":"M","kind":"all-day"}]}',
  '{"candidateIds":["new"],"addedIds":["new"],"removedIds":["old"],"modifiedIds":[]}',
  'identity substitution without remaining conflict is added plus removed') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types || (types->0),shifts,types,shifts,'duplicate-type-id',
  'malformed old catalog not repaired even for unchanged proposed shifts') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,2,id}','"a"'),
  'duplicate-shift-id','009 identity validation precedes diff') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,2,startTime}','"24:00"'),
  'invalid-shift-time','008 rejects malformed new intervals') as check from shift_transition_input;
select pg_temp.reject_shift_transition(types,shifts,jsonb_set(types,'{0,description}','"Rewrite"'),shifts,
  'used-type-content-changed','011 type history remains protected') as check from shift_transition_input;
select pg_temp.reject_shift_transition(null,'{}','[]','{}','invalid-types-collection','SQL NULL old input rejected') as check;

do $$
declare ot jsonb; os jsonb; nt jsonb; ns jsonb; before_inputs text;
begin
  select i.types,i.shifts into ot,os from shift_transition_input i;
  nt := ot;
  ns := jsonb_set(os,'{2026-12-01,0,endDate}','"2026-12-01"');
  before_inputs := jsonb_build_array(ot,os,nt,ns)::text;
  perform turni_private.validate_snapshot_shift_transition(ot,os,nt,ns);
  if jsonb_build_array(ot,os,nt,ns)::text <> before_inputs then raise exception 'FAILED: input changed'; end if;
end;
$$;
select pg_temp.ok(true,'all snapshots and explicit/omitted endDate remain unchanged') as check;
select pg_temp.expect_sqlstate($q$do $body$
begin
  update public.calendars set revision=revision+1 where id='10000000-0000-4000-8000-000000000001';
  perform turni_private.validate_snapshot_shift_transition(
    '[{"id":"M","code":"M","description":"M","color":"#123456"}]','{}',
    '[{"id":"M","code":"M","description":"M","color":"#123456"}]',
    '{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"},{"id":"two","typeId":"M","kind":"all-day"}]}');
end;
$body$;$q$,'22023','derived conflict rolls back caller subtransaction') as check;
select pg_temp.ok((select revision=7 and name='Condiviso' from public.calendars
  where id='10000000-0000-4000-8000-000000000001') and (select count(*)=6 from public.shifts)
  and (select count(*)=4 from public.operation_receipts),'no partial write or new receipt') as check;
set local role authenticated;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_shift_transition('[]','{}','[]','{}')$q$,
  '42501','authenticated shift transition execution denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_shift_transition('[]','{}','[]','{}')$q$,
  '42501','anon shift transition execution denied') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_shift_transition('[]','{}','[]','{}')$q$,
  '42501','service_role shift transition execution denied') as check;
reset role;
