-- First private snapshot-validation block: type catalog and typeId references only.
-- Does not validate dates, intervals, shift IDs, overlaps or type-version mutations.
begin;

do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

create function turni_private.validate_snapshot_type_data(p_shift_types jsonb, p_shifts jsonb)
returns void language plpgsql immutable security invoker set search_path = ''
as $$
declare
  item jsonb;
  field_name text;
  day_entries jsonb;
begin
  -- Do not use STRICT: SQL NULL is invalid input, not a successful no-op.
  if jsonb_typeof(p_shift_types) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'invalid-types-collection';
  end if;
  if jsonb_typeof(p_shifts) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'invalid-shifts-map';
  end if;

  for item in select value from jsonb_array_elements(p_shift_types) loop
    if jsonb_typeof(item) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'invalid-type-record';
    end if;
    foreach field_name in array array['id', 'code', 'description'] loop
      if jsonb_typeof(item->field_name) is distinct from 'string' then
        raise exception using errcode = '22023', message = 'invalid-type-' || field_name;
      end if;
      if turni_private.trim_js(item->>field_name) = '' then
        raise exception using errcode = '22023', message = 'invalid-type-' || field_name;
      end if;
    end loop;
    if jsonb_typeof(item->'color') is distinct from 'string' then
      raise exception using errcode = '22023', message = 'invalid-type-color';
    end if;
    if (item->>'color') !~ '^#[0-9a-fA-F]{6}$' then
      raise exception using errcode = '22023', message = 'invalid-type-color';
    end if;
    if item ? 'archived' and jsonb_typeof(item->'archived') is distinct from 'boolean' then
      raise exception using errcode = '22023', message = 'invalid-type-archived';
    end if;
  end loop;

  -- Exact IDs; only code comparison uses the schema's existing trim/lower rule.
  -- No trim, lower, NFC, defaults or reordering are written back to the payload.
  if exists (select 1 from jsonb_array_elements(p_shift_types) t
    group by (t.value->>'id') collate "C" having count(*) > 1) then
    raise exception using errcode = '22023', message = 'duplicate-type-id';
  end if;
  if exists (select 1 from jsonb_array_elements(p_shift_types) t
    where t.value->'archived' is distinct from 'true'::jsonb
    group by lower(turni_private.trim_js(t.value->>'code') collate turni_private.unicode_case) collate "C"
    having count(*) > 1) then
    raise exception using errcode = '22023', message = 'duplicate-active-type-code';
  end if;

  -- The type block requires an unambiguous canonical reference envelope. It does
  -- not accept legacy strings or silently skip malformed days/entries.
  for day_entries in select value from jsonb_each(p_shifts) loop
    if jsonb_typeof(day_entries) is distinct from 'array' then
      raise exception using errcode = '22023', message = 'invalid-shift-day-entries';
    end if;
    for item in select value from jsonb_array_elements(day_entries) loop
      if jsonb_typeof(item) is distinct from 'object' then
        raise exception using errcode = '22023', message = 'invalid-shift-reference-record';
      end if;
      if jsonb_typeof(item->'typeId') is distinct from 'string' then
        raise exception using errcode = '22023', message = 'invalid-type-reference';
      end if;
      if turni_private.trim_js(item->>'typeId') = '' then
        raise exception using errcode = '22023', message = 'invalid-type-reference';
      end if;
    end loop;
  end loop;
  if exists (
    select 1 from jsonb_each(p_shifts) d
    cross join lateral jsonb_array_elements(d.value) e
    where not exists (select 1 from jsonb_array_elements(p_shift_types) t
      where (t.value->>'id') collate "C" = (e.value->>'typeId') collate "C")
  ) then
    raise exception using errcode = '22023', message = 'orphan-type-reference';
  end if;
end;
$$;
alter function turni_private.validate_snapshot_type_data(jsonb, jsonb) owner to postgres;
revoke all on function turni_private.validate_snapshot_type_data(jsonb, jsonb)
  from public, anon, authenticated, service_role;

-- authenticated has schema USAGE for existing RLS helpers. Never revoke that
-- shared grant; check this new function's effective EXECUTE, including inheritance.
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(api_role,
      'turni_private.validate_snapshot_type_data(jsonb,jsonb)', 'EXECUTE') then
      raise exception 'Unexpected effective EXECUTE on private snapshot validator';
    end if;
  end loop;
  if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid = 'turni_private.validate_snapshot_type_data(jsonb,jsonb)'::regprocedure
      and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'PUBLIC must have no EXECUTE on private snapshot validator';
  end if;
end;
$$;

comment on function turni_private.validate_snapshot_type_data(jsonb, jsonb) is
  'Private pure type/reference validation only. Not a complete snapshot validator or save API. Never normalizes input.';
commit;
