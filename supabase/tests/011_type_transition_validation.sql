-- Pure old/new type-history checks; fixtures and helpers roll back in the runner.
create function pg_temp.accept_type_transition(ot jsonb, os jsonb, nt jsonb, ns jsonb, label text)
returns text language plpgsql security invoker as $$
begin
  perform turni_private.validate_snapshot_type_transition(ot,os,nt,ns);
  return 'ok - ' || label;
end;
$$;
create function pg_temp.reject_type_transition(ot jsonb, os jsonb, nt jsonb, ns jsonb, reason text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    perform turni_private.validate_snapshot_type_transition(ot,os,nt,ns);
  exception when sqlstate '22023' then
    if sqlerrm <> reason then raise exception 'FAILED: % (unexpected validation code)', label; end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: % (accepted destructive transition)', label;
end;
$$;
create temporary table type_transition_input(types jsonb, shifts jsonb) on commit drop;
insert into type_transition_input values (
  '[{"id":"used","code":"M","description":"Mattina","color":"#AbC123"},
    {"id":"free","code":"F","description":"Libera","color":"#123456","archived":false},
    {"id":"old","code":"N","description":"Storica","color":"#abcdef","archived":true}]',
  '{"2026-12-01":[{"id":"s","typeId":"used","kind":"all-day"}],
    "2026-12-02":[{"id":"hist","typeId":"old","kind":"all-day"}]}');

select pg_temp.ok((select not prosecdef and provolatile='i' and not proisstrict
  and proowner='postgres'::regrole and proconfig @> array['search_path=""']
  from pg_proc where oid='turni_private.validate_snapshot_type_transition(jsonb,jsonb,jsonb,jsonb)'::regprocedure),
  'private pure invoker type-transition routine with fixed path') as check;
select pg_temp.ok(not has_function_privilege(role_name,
  'turni_private.validate_snapshot_type_transition(jsonb,jsonb,jsonb,jsonb)','EXECUTE'),
  'type transition EXECUTE denied to ' || role_name) as check
  from (values ('anon'),('authenticated'),('service_role')) roles(role_name);
select pg_temp.ok(not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid='turni_private.validate_snapshot_type_transition(jsonb,jsonb,jsonb,jsonb)'::regprocedure
    and a.grantee=0 and a.privilege_type='EXECUTE'),'PUBLIC type transition EXECUTE denied') as check;
select pg_temp.ok(to_regprocedure('public.validate_snapshot_type_transition(jsonb,jsonb,jsonb,jsonb)') is null,
  'no public type transition wrapper') as check;
select pg_temp.accept_type_transition('[]','{}','[]','{}','empty transition') as check;
select pg_temp.accept_type_transition(types,shifts,types,shifts,'unchanged active and archived history') as check
  from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,jsonb_set(types,'{0,archived}','false'),shifts,
  'missing archived and explicit false have the same active meaning') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,jsonb_set(types,'{0,archived}','true'),shifts,
  'archive used type without changing historic fields or references') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,jsonb_set(types,'{2,archived}','false'),shifts,
  'reactivate historical archived type when its code is available') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,
  jsonb_set(types,'{0,archived}','true') ||
    '{"id":"used-v2","code":"M","description":"Nuova versione","color":"#654321","archived":false}'::jsonb,
  shifts || '{"2026-12-03":[{"id":"new","typeId":"used-v2","kind":"all-day"}]}'::jsonb,
  'archive old version and add new active ID reusing its code; old shifts keep old references') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,jsonb_set(types,'{1,description}','"Modificata"'),shifts,
  'unused active type may change in place') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,jsonb_set(types,'{1,code}','"N"'),
  shifts || '{"2026-12-03":[{"id":"first","typeId":"free","kind":"all-day"}]}'::jsonb,
  'unused active type can change before first reference; archived code does not reserve active code') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,types - 1,shifts,'unused active type deletion') as check from type_transition_input;
select pg_temp.accept_type_transition(jsonb_set(types,'{2,archived}','false'),'{}',types - 2,'{}',
  'after separate reactivation an unreferenced type may be deleted') as check from type_transition_input;
select pg_temp.accept_type_transition(jsonb_set(types,'{2,archived}','false'),'{}',
  jsonb_set(jsonb_set(types,'{2,archived}','false'),'{2,description}','"Dopo riattivazione"'),'{}',
  'after separate reactivation an unreferenced type may be edited') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-02}',
    '[{"id":"hist","typeId":"old","kind":"timed","startTime":"08:00","endTime":"12:00"}]'),
  'same archived shift/type relation survives an interval edit') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,jsonb_set(types,'{2,archived}','false'),
  shifts || '{"2026-12-03":[{"id":"new","typeId":"old","kind":"all-day"}]}'::jsonb,
  'reactivation permits new references to now-active type') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,
  jsonb_build_array(types->2,types->1,types->0),shifts,
  'catalog order may change without rewriting version content') as check from type_transition_input;
select pg_temp.accept_type_transition(types,shifts,types,'{}',
  'deleting shifts alone keeps historical type definitions') as check from type_transition_input;

select pg_temp.reject_type_transition(types,shifts,jsonb_set(types,array['0',field],value),shifts,
  'used-type-content-changed',label) as check from type_transition_input cross join (values
    ('code','"M2"'::jsonb,'used code change'),('code','"m"'::jsonb,'case-only historical code change'),
    ('description','"Altra"'::jsonb,'used description change'),('description','" Mattina "'::jsonb,'historical trim change'),
    ('color','"#654321"'::jsonb,'used color change'),('color','"#aBc123"'::jsonb,'case-only historical color change')
  ) changes(field,value,label);
select pg_temp.reject_type_transition(types,shifts,jsonb_set(types,'{0,id}','"replacement"'),
  jsonb_set(shifts,'{2026-12-01,0,typeId}','"replacement"'),'used-type-removed',
  'used ID cannot be replaced by relinking old shifts') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types - 0,'{}','used-type-removed',
  'removing all old shifts in same proposal cannot erase a previously used definition') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,jsonb_set(jsonb_set(types,'{0,archived}','true'),'{0,description}','"Rewrite"'),shifts,
  'used-type-content-changed','archiving does not license a historical rewrite') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,jsonb_set(types,'{0,description}','"Rewrite"'),'{}',
  'used-type-content-changed','old references protect content even when new references disappear') as check from type_transition_input;
select pg_temp.reject_type_transition(types,'{}',types - 2,'{}','archived-type-removed',
  'unreferenced archived type cannot be deleted without prior reactivation') as check from type_transition_input;
select pg_temp.reject_type_transition(types,'{}',jsonb_set(types,'{2,description}','"Rewrite"'),'{}',
  'archived-type-content-changed','unreferenced archived definition cannot be edited in place') as check from type_transition_input;
select pg_temp.reject_type_transition(types,'{}',
  jsonb_set(jsonb_set(types,'{2,archived}','false'),'{2,description}','"Rewrite"'),'{}',
  'archived-type-content-changed','combined reactivation and edit cannot bypass archived protection') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,jsonb_set(types,'{2,color}','"#000000"'),shifts,
  'used-type-content-changed','already archived used version remains immutable') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types,
  shifts || '{"2026-12-03":[{"id":"new","typeId":"old","kind":"all-day"}]}'::jsonb,
  'archived-type-new-reference','new shift cannot use an archived version') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-01,0,typeId}','"old"'),
  'archived-type-new-reference','existing shift cannot be retargeted to a different archived version') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types,jsonb_set(shifts,'{2026-12-02,0,id}','"recreated"'),
  'archived-type-new-reference','new shift identity cannot impersonate a historical relation') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,jsonb_set(types,'{0,archived}','true'),
  shifts || '{"2026-12-03":[{"id":"new","typeId":"used","kind":"all-day"}]}'::jsonb,
  'archived-type-new-reference','new reference cannot be hidden behind simultaneous archive') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,jsonb_set(types,'{1,code}','" m "'),shifts,
  'duplicate-active-type-code','007 active code collision uses trim and case folding') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types ||
  '{"id":"v2","code":"M","description":"Nuova","color":"#123456"}'::jsonb,shifts,
  'duplicate-active-type-code','new version cannot reuse code while old version stays active') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,
  jsonb_set(types,'{2,archived}','false') || '{"id":"new","code":" n ","description":"Nuova","color":"#123456"}'::jsonb,
  shifts,'duplicate-active-type-code','reactivation rejected if active code is occupied') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types - 0,shifts,'orphan-type-reference',
  '007 refuses deletion with surviving references') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types - 1,
  shifts || '{"2026-12-03":[{"id":"new","typeId":"free","kind":"all-day"}]}'::jsonb,
  'orphan-type-reference','new references also prevent unused type deletion') as check from type_transition_input;
select pg_temp.reject_type_transition(types || (types->0),shifts,types,shifts,'duplicate-type-id',
  'malformed old catalog is not normalized or repaired') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types || (types->1),shifts,'duplicate-type-id',
  'ambiguous proposed catalog rejected') as check from type_transition_input;
select pg_temp.reject_type_transition(null,'{}','[]','{}','invalid-types-collection','SQL NULL old catalog rejected') as check;
select pg_temp.reject_type_transition('[]','{}','[]',null,'invalid-shifts-map','SQL NULL new map rejected') as check;
select pg_temp.reject_type_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-01,0,id}','null'),'invalid-shift-id','009 validates new identity') as check from type_transition_input;
select pg_temp.reject_type_transition(types,shifts,types,
  jsonb_set(shifts,'{2026-12-02}',
    '[{"id":"hist","typeId":"old","kind":"timed","startTime":"24:00","endTime":"06:00"}]'),
  'invalid-shift-time','008 validates intervals of unchanged archived relations') as check from type_transition_input;

do $$
declare
  ot jsonb;
  os jsonb;
  nt jsonb;
  ns jsonb;
  before_inputs text;
begin
  select i.types,i.shifts into ot,os from type_transition_input i;
  nt := jsonb_set(ot,'{0,archived}','true') ||
    '{"id":"v2","code":"M","description":"Nuova","color":"#123456","extra":1}'::jsonb;
  ns := os || '{"2026-12-03":[{"id":"new","typeId":"v2","kind":"timed","startTime":"22:00","endTime":"06:00","extra":true}]}'::jsonb;
  before_inputs := jsonb_build_array(ot,os,nt,ns)::text;
  perform turni_private.validate_snapshot_type_transition(ot,os,nt,ns);
  if jsonb_build_array(ot,os,nt,ns)::text <> before_inputs then
    raise exception 'FAILED: type transition changed an input';
  end if;
end;
$$;
select pg_temp.ok(true,'all four inputs, order, extra fields, archived omission and endDate remain unchanged') as check;
select pg_temp.expect_sqlstate($q$do $body$
begin
  update public.calendars set revision=revision+1 where id='10000000-0000-4000-8000-000000000001';
  perform turni_private.validate_snapshot_type_transition(
    '[{"id":"M","code":"M","description":"Before","color":"#123456"}]',
    '{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"}]}',
    '[{"id":"M","code":"M","description":"After","color":"#123456"}]',
    '{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"}]}');
end;
$body$;$q$,'22023','type-history violation rolls back caller subtransaction') as check;
select pg_temp.ok((select revision=7 and name='Condiviso' from public.calendars
  where id='10000000-0000-4000-8000-000000000001') and (select count(*)=6 from public.shift_types)
  and (select count(*)=4 from public.operation_receipts),'no partial metadata change or receipt') as check;
set local role authenticated;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_type_transition('[]','{}','[]','{}')$q$,
  '42501','authenticated type transition execution denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_type_transition('[]','{}','[]','{}')$q$,
  '42501','anon type transition execution denied') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_type_transition('[]','{}','[]','{}')$q$,
  '42501','service_role type transition execution denied') as check;
reset role;
