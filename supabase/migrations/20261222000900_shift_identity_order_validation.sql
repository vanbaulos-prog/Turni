-- Private identity/date/array-position block. No writes or public save API.
begin;
do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

create function turni_private.validated_snapshot_shift_layout(p_shift_types jsonb, p_shifts jsonb)
returns table(id text, day date, type_id text, "position" integer)
language plpgsql immutable security invoker set search_path = ''
as $$
declare
  day_record record;
  item jsonb;
begin
  -- Reuse the complete catalog/reference contract, including shape validation.
  -- Only the proposed catalog can resolve typeId; no database fallback.
  perform turni_private.validate_snapshot_type_data(p_shift_types, p_shifts);
  for day_record in select d.key, d.value from jsonb_each(p_shifts) d loop
    perform turni_private.parse_shift_civil_date(day_record.key);
    for item in select e.value from jsonb_array_elements(day_record.value) e loop
      if jsonb_typeof(item->'id') is distinct from 'string' then
        raise exception using errcode = '22023', message = 'invalid-shift-id';
      end if;
      if turni_private.trim_js(item->>'id') = '' then
        raise exception using errcode = '22023', message = 'invalid-shift-id';
      end if;
      -- The canonical shape has one date source (map key) and one order source
      -- (array index). Reject redundant/conflicting declarations, even JSON null.
      if item ?| array['day', 'date', 'position'] then
        raise exception using errcode = '22023', message = 'ambiguous-shift-layout';
      end if;
    end loop;
  end loop;
  if exists (
    select 1 from jsonb_each(p_shifts) d
    cross join lateral jsonb_array_elements(d.value) e
    group by (e.value->>'id') collate "C" having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'duplicate-shift-id';
  end if;

  -- Validate the entire input before producing any layout. Ordinality is 1-based,
  -- position 0-based. No lexicographic ID/time sorting or client positions.
  -- JSONB array length is already an int; index-1 fits the schema's integer.
  return query
    select e.value->>'id', turni_private.parse_shift_civil_date(d.key),
      e.value->>'typeId', (e.ordinality - 1)::integer
    from jsonb_each(p_shifts) d
    cross join lateral jsonb_array_elements(d.value) with ordinality e(value, ordinality)
    order by d.key collate "C", e.ordinality;
end;
$$;
alter function turni_private.validated_snapshot_shift_layout(jsonb, jsonb) owner to postgres;
revoke all on function turni_private.validated_snapshot_shift_layout(jsonb, jsonb)
  from public, anon, authenticated, service_role;
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(api_role,
      'turni_private.validated_snapshot_shift_layout(jsonb,jsonb)', 'EXECUTE') then
      raise exception 'Unexpected effective EXECUTE on private shift layout';
    end if;
  end loop;
  if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='turni_private.validated_snapshot_shift_layout(jsonb,jsonb)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE') then
    raise exception 'PUBLIC must have no EXECUTE on private shift layout';
  end if;
end;
$$;
comment on function turni_private.validated_snapshot_shift_layout(jsonb, jsonb) is
  'Private identity/type-reference/date/array-position projection only. Does not check intervals, overlaps, old versions or authorize writes.';
commit;
