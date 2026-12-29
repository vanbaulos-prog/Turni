-- Private old/new type-history invariants. No public save API or data migration.
begin;
do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

create function turni_private.validate_snapshot_type_transition(
  p_old_types jsonb, p_old_shifts jsonb, p_new_types jsonb, p_new_shifts jsonb
) returns void language plpgsql immutable security invoker set search_path = ''
as $$
declare
  previous jsonb;
  proposed jsonb;
  previously_used boolean;
  changed boolean;
begin
  -- Old input must ultimately come from the trusted, locked server snapshot.
  -- Do not repair malformed history or weaken existing cloud contracts.
  perform * from turni_private.validated_snapshot_shift_layout(p_old_types, p_old_shifts);
  perform turni_private.validate_snapshot_intervals(p_old_shifts);
  perform * from turni_private.validated_snapshot_shift_layout(p_new_types, p_new_shifts);
  perform turni_private.validate_snapshot_intervals(p_new_shifts);

  for previous in select t.value from jsonb_array_elements(p_old_types) t loop
    select t.value into proposed from jsonb_array_elements(p_new_types) t
      where (t.value->>'id') collate "C" = (previous->>'id') collate "C";
    select exists(select 1 from jsonb_each(p_old_shifts) d
      cross join lateral jsonb_array_elements(d.value) e
      where (e.value->>'typeId') collate "C" = (previous->>'id') collate "C")
      into previously_used;
    if proposed is null then
      if previously_used then
        raise exception using errcode = '22023', message = 'used-type-removed';
      end if;
      if previous->'archived' = 'true'::jsonb then
        raise exception using errcode = '22023', message = 'archived-type-removed';
      end if;
      -- Only active, unreferenced old types can disappear. New references have
      -- already been validated against the new catalog, never the old one.
      continue;
    end if;
    changed := previous->'code' is distinct from proposed->'code'
      or previous->'description' is distinct from proposed->'description'
      or previous->'color' is distinct from proposed->'color';
    if changed and previously_used then
      raise exception using errcode = '22023', message = 'used-type-content-changed';
    end if;
    if changed and previous->'archived' = 'true'::jsonb then
      -- Reactivation is a flag-only operation. Editing follows in a later save.
      raise exception using errcode = '22023', message = 'archived-type-content-changed';
    end if;
  end loop;

  -- Archived types may remain on the SAME shift identity/type relation, including
  -- after edits to its time. New/retargeted relations must use an active type.
  if exists (
    select 1 from jsonb_each(p_new_shifts) d
    cross join lateral jsonb_array_elements(d.value) e
    join jsonb_array_elements(p_new_types) t
      on (t.value->>'id') collate "C" = (e.value->>'typeId') collate "C"
    where t.value->'archived' = 'true'::jsonb
      and not exists(select 1 from jsonb_each(p_old_shifts) od
        cross join lateral jsonb_array_elements(od.value) oe
        where (oe.value->>'id') collate "C" = (e.value->>'id') collate "C"
          and (oe.value->>'typeId') collate "C" = (e.value->>'typeId') collate "C")
  ) then
    raise exception using errcode = '22023', message = 'archived-type-new-reference';
  end if;
end;
$$;
alter function turni_private.validate_snapshot_type_transition(jsonb, jsonb, jsonb, jsonb) owner to postgres;
revoke all on function turni_private.validate_snapshot_type_transition(jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated, service_role;
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(api_role,
      'turni_private.validate_snapshot_type_transition(jsonb,jsonb,jsonb,jsonb)', 'EXECUTE') then
      raise exception 'Unexpected effective EXECUTE on private type transition validator';
    end if;
  end loop;
  if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='turni_private.validate_snapshot_type_transition(jsonb,jsonb,jsonb,jsonb)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE') then
    raise exception 'PUBLIC must have no EXECUTE on private type transition validator';
  end if;
end;
$$;
comment on function turni_private.validate_snapshot_type_transition(jsonb, jsonb, jsonb, jsonb) is
  'Private old/new type invariants only. Protect old referenced content and archived records; new archived references denied. Trusted caller must supply old snapshot from server. No writes or lineage inference.';
commit;
