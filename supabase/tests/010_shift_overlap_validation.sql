-- Candidate-vs-snapshot semantics; fixtures and helpers roll back in the runner.
create function pg_temp.accept_overlap(types jsonb, shifts jsonb, candidates jsonb, label text)
returns text language plpgsql security invoker as $$
begin
  perform turni_private.validate_snapshot_overlaps(types,shifts,candidates);
  return 'ok - ' || label;
end;
$$;
create function pg_temp.reject_overlap(types jsonb, shifts jsonb, candidates jsonb, reason text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    perform turni_private.validate_snapshot_overlaps(types,shifts,candidates);
  exception when sqlstate '22023' then
    if sqlerrm <> reason then raise exception 'FAILED: % (unexpected validation code)', label; end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: % (accepted invalid overlap data)', label;
end;
$$;
create temporary table overlap_test_types(types jsonb) on commit drop;
insert into overlap_test_types values ('[{"id":"M","code":"M","description":"Mattina","color":"#123456"},
  {"id":"old","code":"M","description":"Storica","color":"#abcdef","archived":true}]');

select pg_temp.ok((select not prosecdef and provolatile='i' and not proisstrict
  and proowner='postgres'::regrole and proconfig @> array['search_path=""']
  from pg_proc where oid='turni_private.validate_snapshot_overlaps(jsonb,jsonb,jsonb)'::regprocedure),
  'private pure invoker overlap function with fixed path') as check;
select pg_temp.ok(not has_function_privilege(role_name,
  'turni_private.validate_snapshot_overlaps(jsonb,jsonb,jsonb)','EXECUTE'),'overlap EXECUTE denied to ' || role_name) as check
  from (values ('anon'),('authenticated'),('service_role')) roles(role_name);
select pg_temp.ok(not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid='turni_private.validate_snapshot_overlaps(jsonb,jsonb,jsonb)'::regprocedure
    and a.grantee=0 and a.privilege_type='EXECUTE'),'PUBLIC overlap EXECUTE denied') as check;
select pg_temp.ok(to_regprocedure('public.validate_snapshot_overlaps(jsonb,jsonb,jsonb)') is null,
  'no public overlap wrapper') as check;
select pg_temp.accept_overlap('[]','{}','[]','empty snapshot and candidate set') as check;

select pg_temp.accept_overlap(types,shifts,candidates,label) as check from overlap_test_types cross join (values
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"10:00"},
    {"id":"two","typeId":"M","kind":"timed","startTime":"11:00","endTime":"12:00"}]}'::jsonb,
    '["one","two"]'::jsonb,'disjoint entries same day checked as full snapshot'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"12:00"},
    {"id":"two","typeId":"M","kind":"timed","startTime":"12:00","endTime":"16:00"}]}'::jsonb,
    '["one","two"]'::jsonb,'touching endpoints are not overlap'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2026-12-02":[{"id":"two","typeId":"old","kind":"timed","startTime":"06:00","endTime":"08:00"}]}'::jsonb,
    '["two"]'::jsonb,'night touches next day start'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"}],
    "2026-12-02":[{"id":"two","typeId":"M","kind":"all-day"}]}'::jsonb,
    '["one","two"]'::jsonb,'adjacent all-day entries'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"23:00","endTime":"00:00"}],
    "2026-12-02":[{"id":"two","typeId":"M","kind":"all-day"}]}'::jsonb,
    '["one","two"]'::jsonb,'night ends exactly at all-day midnight'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2026-12-03":[{"id":"two","typeId":"M","kind":"all-day"}]}'::jsonb,
    '["one","two"]'::jsonb,'separated dates with overnight entry'),
  ('{"2026-12-01":[{"id":"only","typeId":"M","kind":"all-day"}]}'::jsonb,
    '["only"]'::jsonb,'candidate never conflicts with itself'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"14:00"},
    {"id":"two","typeId":"old","kind":"timed","startTime":"12:00","endTime":"16:00"},
    {"id":"new","typeId":"M","kind":"timed","startTime":"17:00","endTime":"18:00"}]}'::jsonb,
    '["new"]'::jsonb,'unrelated historical overlap preserved like JavaScript'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"},{"id":"two","typeId":"old","kind":"all-day"}]}'::jsonb,
    '[]'::jsonb,'empty candidates do not enforce global historical cleanup')
) cases(shifts,candidates,label);

select pg_temp.reject_overlap(types,shifts,candidates,'shift-overlap',label) as check from overlap_test_types cross join (values
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"12:00"},
    {"id":"two","typeId":"M","kind":"timed","startTime":"11:59","endTime":"13:00"}]}'::jsonb,
    '["two"]'::jsonb,'one-minute overlap same day'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"16:00"},
    {"id":"two","typeId":"old","kind":"timed","startTime":"09:00","endTime":"10:00"}]}'::jsonb,
    '["two"]'::jsonb,'contained interval and archived reference'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"12:00"},
    {"id":"two","typeId":"M","kind":"timed","startTime":"08:00","endTime":"12:00"}]}'::jsonb,
    '["one","two"]'::jsonb,'identical intervals with distinct IDs'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2026-12-02":[{"id":"two","typeId":"M","kind":"timed","startTime":"05:59","endTime":"08:00"}]}'::jsonb,
    '["two"]'::jsonb,'candidate overlaps previous night'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2026-12-02":[{"id":"two","typeId":"M","kind":"timed","startTime":"05:59","endTime":"08:00"}]}'::jsonb,
    '["one"]'::jsonb,'night candidate overlaps next day symmetrically'),
  ('{"2026-01-31":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2026-02-01":[{"id":"two","typeId":"M","kind":"all-day"}]}'::jsonb,
    '["two"]'::jsonb,'month boundary night and all-day'),
  ('{"2026-12-31":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00","endDate":"2027-01-01"}],
    "2027-01-01":[{"id":"two","typeId":"M","kind":"all-day"}]}'::jsonb,
    '["one"]'::jsonb,'year boundary explicit night and all-day'),
  ('{"2024-02-28":[{"id":"one","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00"}],
    "2024-02-29":[{"id":"two","typeId":"M","kind":"timed","startTime":"05:00","endTime":"07:00"}]}'::jsonb,
    '["two"]'::jsonb,'leap-day overlap'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"},
    {"id":"two","typeId":"M","kind":"timed","startTime":"23:59","endTime":"00:00"}]}'::jsonb,
    '["two"]'::jsonb,'all-day blocks even last-minute timed entry'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"},{"id":"two","typeId":"old","kind":"all-day"}]}'::jsonb,
    '["one"]'::jsonb,'two all-day entries conflict'),
  ('{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"08:00","endTime":"14:00"},
    {"id":"two","typeId":"M","kind":"timed","startTime":"12:00","endTime":"16:00"},
    {"id":"new","typeId":"M","kind":"timed","startTime":"17:00","endTime":"18:00"}]}'::jsonb,
    '["one","two","new"]'::jsonb,'all IDs selected detects otherwise historical pair')
) cases(shifts,candidates,label);

select pg_temp.reject_overlap(types,'{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"}]}',
  value,reason,label) as check from overlap_test_types cross join (values
    (null::jsonb,'invalid-overlap-candidates','SQL null candidates'),
    ('null'::jsonb,'invalid-overlap-candidates','JSON null candidates'),
    ('{}'::jsonb,'invalid-overlap-candidates','object candidates'),
    ('[null]'::jsonb,'invalid-overlap-candidate-id','null candidate'),
    ('[1]'::jsonb,'invalid-overlap-candidate-id','numeric candidate'),
    ('[""]'::jsonb,'invalid-overlap-candidate-id','empty candidate'),
    ('["\u00a0\ufeff"]'::jsonb,'invalid-overlap-candidate-id','Unicode blank candidate'),
    ('["one","one"]'::jsonb,'duplicate-overlap-candidate','duplicate selection'),
    ('["missing"]'::jsonb,'unknown-overlap-candidate','unknown candidate'),
    ('[" one "]'::jsonb,'unknown-overlap-candidate','candidate IDs are not trimmed'),
    ('["ONE"]'::jsonb,'unknown-overlap-candidate','candidate IDs are case sensitive')
  ) bad(value,reason,label);
select pg_temp.reject_overlap('[]','{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"}]}','[]',
  'orphan-type-reference','007 reference validation even without candidates') as check;
select pg_temp.reject_overlap(types,'{"2026-12-01":[{"id":"one","typeId":"M","kind":"timed","startTime":"24:00","endTime":"06:00"}]}','[]',
  'invalid-shift-time','008 rejects malformed existing interval, not silently ignored') as check from overlap_test_types;
select pg_temp.reject_overlap(types,'{"2026-12-01":[{"id":"same","typeId":"M","kind":"all-day"},{"id":"same","typeId":"M","kind":"all-day"}]}','["same"]',
  'duplicate-shift-id','009 duplicates cannot be hidden by self-exclusion') as check from overlap_test_types;
select pg_temp.reject_overlap(types,'{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day","position":0}]}','[]',
  'ambiguous-shift-layout','009 rejects alternative ordering source') as check from overlap_test_types;
select pg_temp.reject_overlap('[]','{"0000-01-01":[]}','[]','invalid-shift-date','cloud year-zero policy preserved') as check;

do $$
declare
  types jsonb;
  shifts jsonb := '{"2026-12-01":[{"id":"b","typeId":"M","kind":"timed","startTime":"22:00","endTime":"06:00","extra":1},
    {"id":"a","typeId":"old","kind":"timed","startTime":"08:00","endTime":"12:00","endDate":"2026-12-01"}]}';
  candidates jsonb := '["b","a"]';
  before_types text;
  before_shifts text := shifts::text;
  before_candidates text := candidates::text;
begin
  select i.types into types from overlap_test_types i;
  before_types := types::text;
  perform turni_private.validate_snapshot_overlaps(types,shifts,candidates);
  if types::text <> before_types or shifts::text <> before_shifts or candidates::text <> before_candidates then
    raise exception 'FAILED: overlap validation changed input';
  end if;
end;
$$;
select pg_temp.ok(true,'catalog, order, IDs, extra fields and explicit/omitted endDate unchanged') as check;
select pg_temp.expect_sqlstate($q$do $body$
begin
  update public.calendars set revision=revision+1 where id='10000000-0000-4000-8000-000000000001';
  perform turni_private.validate_snapshot_overlaps(
    '[{"id":"M","code":"M","description":"M","color":"#123456"}]',
    '{"2026-12-01":[{"id":"one","typeId":"M","kind":"all-day"},{"id":"two","typeId":"M","kind":"all-day"}]}','["two"]');
end;
$body$;$q$,'22023','overlap error rolls back caller subtransaction') as check;
select pg_temp.ok((select revision=7 and name='Condiviso' from public.calendars
  where id='10000000-0000-4000-8000-000000000001') and (select count(*)=6 from public.shifts)
  and (select count(*)=4 from public.operation_receipts),'no partial write or new receipt') as check;
set local role authenticated;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_overlaps('[]','{}','[]')$q$,
  '42501','authenticated overlap execution denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_overlaps('[]','{}','[]')$q$,
  '42501','anon overlap execution denied') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_overlaps('[]','{}','[]')$q$,
  '42501','service_role overlap execution denied') as check;
reset role;
