-- Private layout tests, rolled back with the synthetic fixtures by the runner.
set local datestyle = 'ISO, MDY';
create function pg_temp.accept_shift_layout(types jsonb, shifts jsonb, expected jsonb, label text)
returns text language plpgsql security invoker as $$
declare actual jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'day',r.day::text,
    'typeId',r.type_id,'position',r."position") order by r.day,r."position"),'[]'::jsonb)
    into actual from turni_private.validated_snapshot_shift_layout(types,shifts) r;
  if actual is distinct from expected then raise exception 'FAILED: %', label; end if;
  return 'ok - ' || label;
end;
$$;
create function pg_temp.reject_shift_layout(types jsonb, shifts jsonb, reason text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    perform * from turni_private.validated_snapshot_shift_layout(types,shifts);
  exception when sqlstate '22023' then
    if sqlerrm <> reason then raise exception 'FAILED: % (unexpected validation code)', label; end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: % (accepted invalid layout)', label;
end;
$$;
create temporary table layout_test_input(types jsonb, shifts jsonb) on commit drop;
insert into layout_test_input values (
  '[{"id":"M","code":"M","description":"Mattina","color":"#123456"},
    {"id":"old","code":"N","description":"Storica","color":"#abcdef","archived":true}]',
  '{"2026-12-02":[{"id":"next","kind":"all-day","typeId":"M"}],
    "2026-12-01":[{"id":"z","kind":"timed","typeId":"old","startTime":"16:00","endTime":"18:00"},
      {"id":"a","kind":"timed","typeId":"M","startTime":"08:00","endTime":"12:00"}]}');

select pg_temp.ok((select not prosecdef and provolatile='i' and not proisstrict and proretset
  and proowner='postgres'::regrole and proconfig @> array['search_path=""']
  from pg_proc where oid='turni_private.validated_snapshot_shift_layout(jsonb,jsonb)'::regprocedure),
  'private pure invoker typed row projection with explicit NULL checks') as check;
select pg_temp.ok(not has_function_privilege(role_name,
  'turni_private.validated_snapshot_shift_layout(jsonb,jsonb)','EXECUTE'),'layout EXECUTE denied to ' || role_name) as check
  from (values ('anon'),('authenticated'),('service_role')) roles(role_name);
select pg_temp.ok(not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid='turni_private.validated_snapshot_shift_layout(jsonb,jsonb)'::regprocedure
    and a.grantee=0 and a.privilege_type='EXECUTE'),'PUBLIC layout EXECUTE denied') as check;
select pg_temp.ok(to_regprocedure('public.validated_snapshot_shift_layout(jsonb,jsonb)') is null,
  'no public layout wrapper') as check;
select pg_temp.accept_shift_layout('[]','{}','[]','empty snapshot yields zero rows') as check;
select pg_temp.accept_shift_layout('[]','{"2026-12-01":[]}','[]','valid empty day yields zero rows') as check;
select pg_temp.accept_shift_layout(types,shifts,
  '[{"id":"z","day":"2026-12-01","typeId":"old","position":0},
    {"id":"a","day":"2026-12-01","typeId":"M","position":1},
    {"id":"next","day":"2026-12-02","typeId":"M","position":0}]',
  'date from key, archived reference, array order beats ID and clock order, positions restart each day') as check
  from layout_test_input;
select pg_temp.accept_shift_layout(types,jsonb_set(shifts,'{2026-12-01}',
  jsonb_build_array(shifts#>'{2026-12-01,1}',shifts#>'{2026-12-01,0}')),
  '[{"id":"a","day":"2026-12-01","typeId":"M","position":0},
    {"id":"z","day":"2026-12-01","typeId":"old","position":1},
    {"id":"next","day":"2026-12-02","typeId":"M","position":0}]',
  'reversing a day array changes only its explicit positions') as check from layout_test_input;
select pg_temp.accept_shift_layout(types,'{"2026-12-02":[{"id":"legacy:2026-12-01:0","typeId":"M"}]}',
  '[{"id":"legacy:2026-12-01:0","day":"2026-12-02","typeId":"M","position":0}]',
  'legacy ID is opaque, not a second date source') as check from layout_test_input;
select pg_temp.accept_shift_layout(types,
  '{"2026-12-01":[{"id":" A ","typeId":"M"},{"id":"A","typeId":"M"},{"id":"a","typeId":"M"}]}',
  '[{"id":" A ","day":"2026-12-01","typeId":"M","position":0},
    {"id":"A","day":"2026-12-01","typeId":"M","position":1},
    {"id":"a","day":"2026-12-01","typeId":"M","position":2}]',
  'IDs preserve whitespace and case; repeated type references allowed') as check from layout_test_input;
select pg_temp.accept_shift_layout(types,
  '{"0001-01-01":[{"id":"early","typeId":"M"}],"9999-12-31":[{"id":"late","typeId":"old"}]}',
  '[{"id":"early","day":"0001-01-01","typeId":"M","position":0},
    {"id":"late","day":"9999-12-31","typeId":"old","position":0}]',
  'date boundaries reuse the 008 parser') as check from layout_test_input;

-- IDs are calendar-scoped, not globally reserved by other calls or database rows.
select pg_temp.accept_shift_layout(types,'{"2026-12-01":[{"id":"night","typeId":"M"}]}',
  '[{"id":"night","day":"2026-12-01","typeId":"M","position":0}]',
  'existing database ID is not a conflict without old snapshot comparison') as check from layout_test_input;
select pg_temp.accept_shift_layout(types,'{"2026-12-02":[{"id":"night","typeId":"M"}]}',
  '[{"id":"night","day":"2026-12-02","typeId":"M","position":0}]',
  'separate proposed snapshots have independent ID sets') as check from layout_test_input;

select pg_temp.reject_shift_layout(types,jsonb_build_object('2026-12-01',jsonb_build_array(
  jsonb_build_object('id',value,'typeId','M'))),'invalid-shift-id',label) as check
  from layout_test_input cross join (values
    ('null'::jsonb,'null ID'),('1'::jsonb,'numeric ID'),('true'::jsonb,'boolean ID'),
    ('[]'::jsonb,'array ID'),('{}'::jsonb,'object ID'),('""'::jsonb,'empty ID'),
    ('" \t\n"'::jsonb,'blank ID'),('"\u00a0\ufeff"'::jsonb,'Unicode whitespace ID')
  ) bad(value,label);
select pg_temp.reject_shift_layout(types,'{"2026-12-01":[{"typeId":"M"}]}','invalid-shift-id',
  'missing ID is rejected, never generated') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,
  '{"2026-12-01":[{"id":"same","typeId":"M"},{"id":"same","typeId":"old"}]}',
  'duplicate-shift-id','duplicate ID in one day despite different types') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,
  '{"2026-12-01":[{"id":"same","typeId":"M"}],"2026-12-02":[{"id":"same","typeId":"M"}]}',
  'duplicate-shift-id','duplicate ID across days') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,jsonb_build_object('2026-12-01',jsonb_build_array(
  jsonb_build_object('id','one','typeId','M',field,value))), 'ambiguous-shift-layout',label) as check
  from layout_test_input cross join (values
    ('day','"2026-12-01"'::jsonb,'redundant matching day'),
    ('day','"2026-12-02"'::jsonb,'conflicting day'),('date','null'::jsonb,'null alternate date'),
    ('date','"2026-12-01"'::jsonb,'redundant date'),('position','0'::jsonb,'matching client position'),
    ('position','-1'::jsonb,'negative client position'),('position','null'::jsonb,'null client position'),
    ('position','"first"'::jsonb,'string client position')
  ) bad(field,value,label);
select pg_temp.reject_shift_layout(types,'{"2026-12-01":[{"id":"one","typeId":"missing"}]}',
  'orphan-type-reference','007 missing reference rejected') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,'{"2026-12-01":[{"id":"one","typeId":" M "}]}',
  'orphan-type-reference','007 reference not trimmed to make it resolve') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,'{"2026-12-01":[{"id":"one"}]}',
  'invalid-type-reference','007 missing typeId rejected') as check from layout_test_input;
select pg_temp.reject_shift_layout(types || (types->0),shifts,'duplicate-type-id',
  '007 ambiguous type catalog rejected') as check from layout_test_input;
select pg_temp.reject_shift_layout('[]','{"2026-12-01":[{"id":"one","typeId":"M"}]}',
  'orphan-type-reference','database type cannot repair incomplete proposed catalog') as check;
select pg_temp.reject_shift_layout(null,'{}','invalid-types-collection','SQL NULL types rejected') as check;
select pg_temp.reject_shift_layout('[]',null,'invalid-shifts-map','SQL NULL shifts rejected') as check;
select pg_temp.reject_shift_layout('[]','null','invalid-shifts-map','JSON null shifts rejected') as check;
select pg_temp.reject_shift_layout('[]','[]','invalid-shifts-map','array map rejected') as check;
select pg_temp.reject_shift_layout(types,'{"2026-12-01":"M"}','invalid-shift-day-entries',
  'legacy day string not normalized') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,'{"2026-12-01":{"0":{"id":"one","typeId":"M"}}}',
  'invalid-shift-day-entries','object is not an ordered day array') as check from layout_test_input;
select pg_temp.reject_shift_layout(types,'{"2026-12-01":[null]}','invalid-shift-reference-record',
  'null entry not skipped') as check from layout_test_input;
select pg_temp.reject_shift_layout('[]','{"0000-01-01":[]}','invalid-shift-date','empty day year zero rejected') as check;
select pg_temp.reject_shift_layout('[]','{"2026-02-30":[]}','invalid-shift-date','empty impossible day rejected') as check;
select pg_temp.reject_shift_layout('[]','{"2026-2-01":[]}','invalid-shift-date','noncanonical date key rejected') as check;

-- Pure layout output is not permission to save. No interval or overlap checks here.
do $$
declare
  types jsonb;
  shifts jsonb;
  before_types text;
  before_shifts text;
begin
  select i.types,i.shifts into types,shifts from layout_test_input i;
  shifts := jsonb_set(shifts,'{2026-12-01,0,extra}','{"keep":true}');
  before_types := types::text;
  before_shifts := shifts::text;
  perform * from turni_private.validated_snapshot_shift_layout(types,shifts);
  if types::text <> before_types or shifts::text <> before_shifts then
    raise exception 'FAILED: layout changed inputs';
  end if;
end;
$$;
select pg_temp.ok(true,'both inputs, array order and extra fields remain unchanged') as check;
select pg_temp.expect_sqlstate($q$do $body$
begin
  update public.calendars set revision=revision+1 where id='10000000-0000-4000-8000-000000000001';
  perform * from turni_private.validated_snapshot_shift_layout(
    '[{"id":"M","code":"M","description":"M","color":"#123456"}]',
    '{"2026-12-01":[{"id":"same","typeId":"M"},{"id":"same","typeId":"M"}]}');
end;
$body$;$q$,'22023','identity error aborts caller subtransaction') as check;
select pg_temp.ok((select revision=7 and name='Condiviso' from public.calendars
  where id='10000000-0000-4000-8000-000000000001') and (select count(*)=4 from public.operation_receipts)
  and (select count(*)=6 from public.shifts),'caller write rolled back, shifts and receipts unchanged') as check;
set local role authenticated;
select pg_temp.expect_sqlstate($q$select * from turni_private.validated_snapshot_shift_layout('[]','{}')$q$,
  '42501','authenticated layout execution denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select * from turni_private.validated_snapshot_shift_layout('[]','{}')$q$,
  '42501','anon layout execution denied') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select * from turni_private.validated_snapshot_shift_layout('[]','{}')$q$,
  '42501','service_role layout execution denied') as check;
reset role;
