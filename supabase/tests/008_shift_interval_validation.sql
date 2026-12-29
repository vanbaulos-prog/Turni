-- Temporal block only. All data and session-local helpers roll back.
create function pg_temp.accept_shift_interval(day text, entry jsonb, expected tsrange, label text)
returns text language plpgsql security invoker as $$
declare actual tsrange;
begin
  actual := turni_private.validated_shift_interval(day, entry);
  if actual is distinct from expected or not lower_inc(actual) or upper_inc(actual)
    or isempty(actual) or lower_inf(actual) or upper_inf(actual) then
    raise exception 'FAILED: %', label;
  end if;
  return 'ok - ' || label;
end;
$$;
create function pg_temp.reject_shift_interval(day text, entry jsonb, reason text, label text)
returns text language plpgsql security invoker as $$
begin
  begin
    perform turni_private.validated_shift_interval(day, entry);
  exception when sqlstate '22023' then
    if sqlerrm <> reason then raise exception 'FAILED: % (unexpected validation code)', label; end if;
    return 'ok - ' || label;
  end;
  raise exception 'FAILED: % (accepted invalid interval)', label;
end;
$$;

select pg_temp.ok((select count(*)=3 and bool_and(not prosecdef and provolatile='i'
  and not proisstrict and proowner='postgres'::regrole and proconfig @> array['search_path=""'])
  from pg_proc where oid = any(array['turni_private.parse_shift_civil_date(text)'::regprocedure,
    'turni_private.validated_shift_interval(text,jsonb)'::regprocedure,
    'turni_private.validate_snapshot_intervals(jsonb)'::regprocedure])),
  'three pure private invoker routines with fixed paths and explicit NULL checks') as check;
select pg_temp.ok(not has_function_privilege(role_name, routine, 'EXECUTE'),
  'effective EXECUTE denied: ' || role_name || ' / ' || routine::text) as check
  from (values ('anon'),('authenticated'),('service_role')) roles(role_name)
  cross join unnest(array['turni_private.parse_shift_civil_date(text)'::regprocedure,
    'turni_private.validated_shift_interval(text,jsonb)'::regprocedure,
    'turni_private.validate_snapshot_intervals(jsonb)'::regprocedure]) funcs(routine);
select pg_temp.ok(not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid = any(array['turni_private.parse_shift_civil_date(text)'::regprocedure,
    'turni_private.validated_shift_interval(text,jsonb)'::regprocedure,
    'turni_private.validate_snapshot_intervals(jsonb)'::regprocedure])
    and a.grantee=0 and a.privilege_type='EXECUTE'), 'PUBLIC has no interval EXECUTE') as check;
select pg_temp.ok(to_regprocedure('public.parse_shift_civil_date(text)') is null
  and to_regprocedure('public.validated_shift_interval(text,jsonb)') is null
  and to_regprocedure('public.validate_snapshot_intervals(jsonb)') is null, 'no public interval wrapper') as check;

select pg_temp.accept_shift_interval(day, entry, tsrange(start_at,end_at,'[)'),label) as check from (values
  ('2026-12-01','{"kind":"timed","startTime":"08:00","endTime":"12:00"}'::jsonb,
    timestamp '2026-12-01 08:00',timestamp '2026-12-01 12:00','daytime inferred same day'),
  ('2026-12-01','{"kind":"timed","startTime":"08:00","endTime":"12:00","endDate":"2026-12-01"}'::jsonb,
    timestamp '2026-12-01 08:00',timestamp '2026-12-01 12:00','explicit same day'),
  ('2026-12-01','{"kind":"timed","startTime":"22:00","endTime":"06:00"}'::jsonb,
    timestamp '2026-12-01 22:00',timestamp '2026-12-02 06:00','night inferred next day'),
  ('2026-12-01','{"kind":"timed","startTime":"22:00","endTime":"06:00","endDate":"2026-12-02"}'::jsonb,
    timestamp '2026-12-01 22:00',timestamp '2026-12-02 06:00','explicit night'),
  ('2026-01-31','{"kind":"timed","startTime":"23:59","endTime":"00:00"}'::jsonb,
    timestamp '2026-01-31 23:59',timestamp '2026-02-01 00:00','one-minute month rollover'),
  ('2026-12-31','{"kind":"timed","startTime":"23:59","endTime":"00:00"}'::jsonb,
    timestamp '2026-12-31 23:59',timestamp '2027-01-01 00:00','year rollover'),
  ('2024-02-28','{"kind":"timed","startTime":"23:59","endTime":"00:00"}'::jsonb,
    timestamp '2024-02-28 23:59',timestamp '2024-02-29 00:00','leap-day rollover'),
  ('2000-02-29','{"kind":"all-day"}'::jsonb,
    timestamp '2000-02-29',timestamp '2000-03-01','Gregorian leap century all-day'),
  ('2026-12-01','{"kind":"timed","startTime":"00:00","endTime":"00:01"}'::jsonb,
    timestamp '2026-12-01 00:00',timestamp '2026-12-01 00:01','minimum positive minute'),
  ('2026-12-01','{"kind":"timed","startTime":"00:00","endTime":"23:59"}'::jsonb,
    timestamp '2026-12-01 00:00',timestamp '2026-12-01 23:59','maximum daytime 1439 minutes'),
  ('2026-12-01','{"kind":"timed","startTime":"08:01","endTime":"08:00"}'::jsonb,
    timestamp '2026-12-01 08:01',timestamp '2026-12-02 08:00','maximum night 1439 minutes'),
  ('0001-01-01','{"kind":"all-day"}'::jsonb,
    timestamp '0001-01-01',timestamp '0001-01-02','first cloud civil day'),
  ('0099-12-31','{"kind":"timed","startTime":"23:59","endTime":"00:00"}'::jsonb,
    timestamp '0099-12-31 23:59',timestamp '0100-01-01 00:00','early years are not remapped to 1900'),
  ('9999-12-31','{"kind":"timed","startTime":"00:00","endTime":"23:59"}'::jsonb,
    timestamp '9999-12-31 00:00',timestamp '9999-12-31 23:59','last day daytime allowed'),
  ('9999-12-31','{"kind":"all-day"}'::jsonb,
    timestamp '9999-12-31',timestamp '10000-01-01','last all-day exclusive computational bound'),
  ('2026-12-01','{"kind":"all-day","startTime":null,"endTime":null,"endDate":null}'::jsonb,
    timestamp '2026-12-01',timestamp '2026-12-02','all-day explicit null matches SQL null columns')
) cases(day,entry,start_at,end_at,label);

select pg_temp.reject_shift_interval(day,'{"kind":"all-day"}','invalid-shift-date',label) as check from (values
  (null::text,'SQL NULL day'),('','empty day'),('0000-02-29','year zero rejected in cloud'),
  ('10000-01-01','five-digit year rejected'),('2026-02-29','non-leap February 29'),
  ('1900-02-29','non-leap century'),('2026-04-31','April 31'),('2026-00-01','zero month'),
  ('2026-13-01','month thirteen'),('2026-01-00','zero day'),('2026-01-32','day thirty-two'),
  ('2026-2-01','unpadded month'),('2026-02-1','unpadded day'),('01/02/2026','locale date rejected'),
  (' 2026-02-01','leading blank'),('2026-02-01 ','trailing blank'),
  (E'2026-02-01\n','trailing newline'),('2026-02-01T00:00:00Z','timestamp rejected'),
  ('infinity','infinite date rejected'),('２０２６-０２-０１','non-ASCII digits rejected')
) cases(day,label);
select pg_temp.reject_shift_interval('2026-12-01',entry,'invalid-shift-record',label) as check from (values
  (null::jsonb,'SQL null entry'),('null'::jsonb,'JSON null entry'),('[]'::jsonb,'array entry'),
  ('"M"'::jsonb,'legacy string not normalized')) cases(entry,label);
select pg_temp.reject_shift_interval('2026-12-01',entry,'invalid-shift-kind',label) as check from (values
  ('{}'::jsonb,'missing kind'),('{"kind":null}'::jsonb,'null kind'),('{"kind":1}'::jsonb,'numeric kind'),
  ('{"kind":"TIMED"}'::jsonb,'case-sensitive kind'),('{"kind":"unknown"}'::jsonb,'unknown kind')
) cases(entry,label);
select pg_temp.reject_shift_interval('2026-12-01',
  jsonb_set('{"kind":"timed","startTime":"08:00","endTime":"12:00"}',array[field],value),
  'invalid-shift-time','invalid ' || field || ': ' || label) as check
  from (values ('startTime'),('endTime')) fields(field) cross join (values
    ('null'::jsonb,'null'),('800'::jsonb,'number'),('true'::jsonb,'boolean'),('[]'::jsonb,'array'),
    ('"8:00"'::jsonb,'unpadded hour'),('"08:0"'::jsonb,'unpadded minute'),('"24:00"'::jsonb,'24:00'),
    ('"23:60"'::jsonb,'minute sixty'),('"08:00:00"'::jsonb,'seconds'),('"08:00Z"'::jsonb,'UTC suffix'),
    ('" 08:00"'::jsonb,'space'),('"08:00\n"'::jsonb,'newline'),('"０８:００"'::jsonb,'non-ASCII digits')
  ) bad(value,label);
select pg_temp.reject_shift_interval('2026-12-01',entry,'invalid-shift-time',label) as check from (values
  ('{"kind":"timed","endTime":"12:00"}'::jsonb,'missing start time'),
  ('{"kind":"timed","startTime":"08:00"}'::jsonb,'missing end time')
) cases(entry,label);
select pg_temp.reject_shift_interval('2026-12-01',entry,'invalid-shift-duration',label) as check from (values
  ('{"kind":"timed","startTime":"08:00","endTime":"08:00"}'::jsonb,'zero duration'),
  ('{"kind":"timed","startTime":"08:00","endTime":"08:00","endDate":"2026-12-02"}'::jsonb,'exactly 24 hours'),
  ('{"kind":"timed","startTime":"08:00","endTime":"08:01","endDate":"2026-12-02"}'::jsonb,'24 hours plus one minute'),
  ('{"kind":"timed","startTime":"22:00","endTime":"06:00","endDate":"2026-12-01"}'::jsonb,'night ending same day'),
  ('{"kind":"timed","startTime":"08:00","endTime":"12:00","endDate":"2026-11-30"}'::jsonb,'previous final day'),
  ('{"kind":"timed","startTime":"22:00","endTime":"06:00","endDate":"2026-12-03"}'::jsonb,'night skipping a day')
) cases(entry,label);
select pg_temp.reject_shift_interval('2026-12-01',jsonb_build_object('kind','timed','startTime','08:00','endTime','12:00',
  'endDate',value),'invalid-shift-date',label) as check from (values
  ('null'::jsonb,'null final day'),('20261201'::jsonb,'numeric final day'),('"0000-01-01"'::jsonb,'year zero final day'),
  ('"2026-02-30"'::jsonb,'impossible final day'),('"2026-12-01 "'::jsonb,'padded final day'),
  ('"10000-01-01"'::jsonb,'out-of-range final day')
) bad(value,label);
select pg_temp.reject_shift_interval('9999-12-31','{"kind":"timed","startTime":"23:59","endTime":"00:00"}',
  'invalid-shift-date','inferred night cannot cross last cloud date') as check;
select pg_temp.reject_shift_interval('2026-12-01',jsonb_build_object('kind','all-day',field,value),
  'unexpected-all-day-time','all-day non-null ' || field) as check from (values
    ('startTime','"08:00"'::jsonb),('endTime','"12:00"'::jsonb),('endDate','"2026-12-02"'::jsonb)
) bad(field,value);

-- Semi-open endpoints, without introducing cross-shift validation.
select pg_temp.ok(not (turni_private.validated_shift_interval('2026-12-01',
  '{"kind":"timed","startTime":"08:00","endTime":"12:00"}') &&
  turni_private.validated_shift_interval('2026-12-01',
  '{"kind":"timed","startTime":"12:00","endTime":"16:00"}')), 'adjacent computational intervals do not intersect') as check;
select pg_temp.ok(not (turni_private.validated_shift_interval('2026-12-01','{"kind":"all-day"}')
  @> timestamp '2026-12-02 00:00'), 'all-day upper endpoint excluded') as check;

set local timezone = 'Europe/Rome';
set local datestyle = 'SQL, DMY';
select pg_temp.accept_shift_interval('2026-03-29','{"kind":"timed","startTime":"01:00","endTime":"04:00"}',
  tsrange(timestamp '2026-03-29 01:00',timestamp '2026-03-29 04:00','[)'), 'civil interval independent of DST and DateStyle') as check;
select pg_temp.ok(upper(turni_private.validated_shift_interval('2026-03-29',
  '{"kind":"timed","startTime":"01:00","endTime":"04:00"}')) -
  lower(turni_private.validated_shift_interval('2026-03-29',
  '{"kind":"timed","startTime":"01:00","endTime":"04:00"}')) = interval '3 hours', 'civil hours are not elapsed zoned hours') as check;

do $$
declare
  shifts jsonb := '{"2026-12-31":[{"id":"second","kind":"timed","startTime":"22:00","endTime":"06:00","extra":1},
    {"id":"first","kind":"timed","startTime":"21:00","endTime":"23:00","endDate":"2026-12-31"}]}';
  before_input text := shifts::text;
begin
  perform turni_private.validate_snapshot_intervals(shifts);
  if shifts::text <> before_input then raise exception 'FAILED: input changed'; end if;
end;
$$;
select pg_temp.ok(true,'snapshot order, explicit/omitted endDate, extra fields unchanged; overlaps not checked') as check;
select turni_private.validate_snapshot_intervals('{}');
select turni_private.validate_snapshot_intervals('{"2024-02-29":[]}');
select pg_temp.ok(true,'empty map and valid empty day accepted') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{"0000-01-01":[]}')$q$,
  '22023','empty day still rejects year zero') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{"2026-02-30":[]}')$q$,
  '22023','empty day still rejects impossible date') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals(null)$q$,'22023','SQL null map rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('null')$q$,'22023','JSON null map rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('[]')$q$,'22023','array map rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{"2026-12-01":"M"}')$q$,
  '22023','legacy day string rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{"2026-12-01":[null]}')$q$,
  '22023','malformed entry not skipped') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals(
  '{"2026-12-01":[{"kind":"all-day"},{"kind":"timed","startTime":"24:00","endTime":"06:00"}]}')$q$,
  '22023','a valid first entry does not hide an invalid later entry') as check;
select pg_temp.expect_sqlstate($q$do $body$
begin
  update public.calendars set revision=revision+1 where id='10000000-0000-4000-8000-000000000001';
  perform turni_private.validate_snapshot_intervals('{"2026-02-30":[]}');
end;
$body$;$q$,'22023','temporal error aborts caller subtransaction') as check;
select pg_temp.ok((select revision=7 and name='Condiviso' from public.calendars
  where id='10000000-0000-4000-8000-000000000001') and (select count(*)=4 from public.operation_receipts),
  'caller write rolled back and no receipt created') as check;

set local role authenticated;
select pg_temp.expect_sqlstate($q$select turni_private.parse_shift_civil_date('2026-12-01')$q$,'42501','authenticated parser denied') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validated_shift_interval('2026-12-01','{"kind":"all-day"}')$q$,'42501','authenticated interval denied') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{}')$q$,'42501','authenticated map validator denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select turni_private.parse_shift_civil_date('2026-12-01')$q$,'42501','anon parser denied') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validated_shift_interval('2026-12-01','{"kind":"all-day"}')$q$,'42501','anon interval denied') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{}')$q$,'42501','anon map validator denied') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select turni_private.parse_shift_civil_date('2026-12-01')$q$,'42501','service role parser denied') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validated_shift_interval('2026-12-01','{"kind":"all-day"}')$q$,'42501','service role interval denied') as check;
select pg_temp.expect_sqlstate($q$select turni_private.validate_snapshot_intervals('{}')$q$,'42501','service role map validator denied') as check;
reset role;
