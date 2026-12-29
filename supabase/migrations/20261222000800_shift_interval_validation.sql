-- Private civil-date/interval block. No public save RPC or cross-shift checks.
begin;
do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

create function turni_private.parse_shift_civil_date(p_value text)
returns date language plpgsql immutable security invoker set search_path = ''
as $$
declare
  parsed date;
  civil_year integer;
begin
  -- Exact ASCII form before numeric conversion; never use permissive date casts.
  if p_value is null or char_length(p_value) <> 10
    or p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception using errcode = '22023', message = 'invalid-shift-date';
  end if;
  civil_year := substring(p_value from 1 for 4)::integer;
  if civil_year not between 1 and 9999 then
    raise exception using errcode = '22023', message = 'invalid-shift-date';
  end if;
  begin
    parsed := make_date(civil_year, substring(p_value from 6 for 2)::integer,
      substring(p_value from 9 for 2)::integer);
  exception when datetime_field_overflow then
    raise exception using errcode = '22023', message = 'invalid-shift-date';
  end;
  return parsed;
end;
$$;

create function turni_private.validated_shift_interval(p_day text, p_entry jsonb)
returns tsrange language plpgsql immutable security invoker set search_path = ''
as $$
declare
  civil_day date;
  final_day date;
  start_text text;
  end_text text;
  start_clock time without time zone;
  end_clock time without time zone;
  interval_start timestamp without time zone;
  interval_end timestamp without time zone;
begin
  civil_day := turni_private.parse_shift_civil_date(p_day);
  if jsonb_typeof(p_entry) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'invalid-shift-record';
  end if;
  if jsonb_typeof(p_entry->'kind') is distinct from 'string' then
    raise exception using errcode = '22023', message = 'invalid-shift-kind';
  end if;
  if p_entry->>'kind' = 'all-day' then
    -- SQL all-day rows require NULL temporal columns. Explicit JSON null is
    -- compatible; non-null fields must not be silently discarded as in JS reads.
    if (p_entry ? 'startTime' and p_entry->'startTime' <> 'null'::jsonb)
      or (p_entry ? 'endTime' and p_entry->'endTime' <> 'null'::jsonb)
      or (p_entry ? 'endDate' and p_entry->'endDate' <> 'null'::jsonb) then
      raise exception using errcode = '22023', message = 'unexpected-all-day-time';
    end if;
    -- At the last admitted day the exclusive computational upper bound is
    -- 10000-01-01. It is not a stored day/end_day or an accepted input date.
    return tsrange(civil_day::timestamp, (civil_day + 1)::timestamp, '[)');
  end if;
  if p_entry->>'kind' <> 'timed' then
    raise exception using errcode = '22023', message = 'invalid-shift-kind';
  end if;
  if jsonb_typeof(p_entry->'startTime') is distinct from 'string'
    or jsonb_typeof(p_entry->'endTime') is distinct from 'string' then
    raise exception using errcode = '22023', message = 'invalid-shift-time';
  end if;
  start_text := p_entry->>'startTime';
  end_text := p_entry->>'endTime';
  if char_length(start_text) <> 5 or char_length(end_text) <> 5
    or start_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or end_text !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception using errcode = '22023', message = 'invalid-shift-time';
  end if;
  start_clock := make_time(substring(start_text from 1 for 2)::integer,
    substring(start_text from 4 for 2)::integer, 0);
  end_clock := make_time(substring(end_text from 1 for 2)::integer,
    substring(end_text from 4 for 2)::integer, 0);
  if start_clock = end_clock then
    raise exception using errcode = '22023', message = 'invalid-shift-duration';
  end if;
  if p_entry ? 'endDate' then
    if jsonb_typeof(p_entry->'endDate') is distinct from 'string' then
      raise exception using errcode = '22023', message = 'invalid-shift-date';
    end if;
    final_day := turni_private.parse_shift_civil_date(p_entry->>'endDate');
  else
    -- Derived interval only. Never add, remove or change a JSON property.
    final_day := civil_day + case when end_clock < start_clock then 1 else 0 end;
  end if;
  if final_day > date '9999-12-31' then
    raise exception using errcode = '22023', message = 'invalid-shift-date';
  end if;
  if final_day < civil_day or final_day > civil_day + 1
    or (end_clock < start_clock and final_day <> civil_day + 1) then
    raise exception using errcode = '22023', message = 'invalid-shift-duration';
  end if;
  interval_start := civil_day + start_clock;
  interval_end := final_day + end_clock;
  if interval_end <= interval_start or interval_end - interval_start >= interval '24 hours' then
    raise exception using errcode = '22023', message = 'invalid-shift-duration';
  end if;
  return tsrange(interval_start, interval_end, '[)');
end;
$$;

create function turni_private.validate_snapshot_intervals(p_shifts jsonb)
returns void language plpgsql immutable security invoker set search_path = ''
as $$
declare
  day_record record;
  entry jsonb;
begin
  if jsonb_typeof(p_shifts) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'invalid-shifts-map';
  end if;
  for day_record in select key, value from jsonb_each(p_shifts) loop
    -- Empty days must also have valid keys.
    perform turni_private.parse_shift_civil_date(day_record.key);
    if jsonb_typeof(day_record.value) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'invalid-shift-day-entries';
    end if;
    for entry in select value from jsonb_array_elements(day_record.value) loop
      perform turni_private.validated_shift_interval(day_record.key, entry);
    end loop;
  end loop;
end;
$$;

alter function turni_private.parse_shift_civil_date(text) owner to postgres;
alter function turni_private.validated_shift_interval(text, jsonb) owner to postgres;
alter function turni_private.validate_snapshot_intervals(jsonb) owner to postgres;
revoke all on function turni_private.parse_shift_civil_date(text),
  turni_private.validated_shift_interval(text, jsonb), turni_private.validate_snapshot_intervals(jsonb)
  from public, anon, authenticated, service_role;
do $$
declare
  routine regprocedure;
  api_role text;
begin
  foreach routine in array array['turni_private.parse_shift_civil_date(text)'::regprocedure,
    'turni_private.validated_shift_interval(text,jsonb)'::regprocedure,
    'turni_private.validate_snapshot_intervals(jsonb)'::regprocedure] loop
    foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(api_role, routine, 'EXECUTE') then
        raise exception 'Unexpected effective EXECUTE on private interval validator';
      end if;
    end loop;
    if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
      where p.oid = routine and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      raise exception 'PUBLIC must have no EXECUTE on private interval validator';
    end if;
  end loop;
end;
$$;
comment on function turni_private.parse_shift_civil_date(text) is
  'Exact civil YYYY-MM-DD, Gregorian years 0001..9999. No DateStyle or time-zone interpretation.';
comment on function turni_private.validated_shift_interval(text, jsonb) is
  'Private civil [start,end) interval. Timed duration 0<d<24h; all-day one civil day. No input rewriting.';
comment on function turni_private.validate_snapshot_intervals(jsonb) is
  'Private temporal block only. Does not check IDs, references, overlaps, versions or authorize writes.';
commit;
