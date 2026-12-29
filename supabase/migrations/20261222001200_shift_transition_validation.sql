-- Private old/new shift diff and trusted overlap-candidate derivation.
begin;
do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

create function turni_private.validate_snapshot_shift_transition(
  p_old_types jsonb, p_old_shifts jsonb, p_new_types jsonb, p_new_shifts jsonb
) returns jsonb language plpgsql immutable security invoker set search_path = ''
as $$
declare
  outcome jsonb;
begin
  -- 011 composes 007/009 and 008 for BOTH snapshots and protects type history.
  -- A future caller must obtain old state from the database under lock, not UI.
  perform turni_private.validate_snapshot_type_transition(p_old_types,p_old_shifts,p_new_types,p_new_shifts);
  with old_rows as materialized (
    select e.value->>'id' as shift_id, d.key as day_key, e.ordinality as array_order,
      e.value->>'typeId' as type_id, e.value->>'kind' as shift_kind,
      turni_private.validated_shift_interval(d.key,e.value) as span
    from jsonb_each(p_old_shifts) d
    cross join lateral jsonb_array_elements(d.value) with ordinality e(value,ordinality)
  ), new_rows as materialized (
    select e.value->>'id' as shift_id, d.key as day_key, e.ordinality as array_order,
      e.value->>'typeId' as type_id, e.value->>'kind' as shift_kind,
      turni_private.validated_shift_interval(d.key,e.value) as span
    from jsonb_each(p_new_shifts) d
    cross join lateral jsonb_array_elements(d.value) with ordinality e(value,ordinality)
  ), changes as (
    select o.shift_id as old_id, n.shift_id as new_id,
      o.day_key as old_day, n.day_key as new_day, o.array_order as old_order, n.array_order as new_order,
      o.shift_id is null as added, n.shift_id is null as removed,
      o.shift_id is not null and n.shift_id is not null and (
        (o.day_key collate "C") is distinct from (n.day_key collate "C")
        or (o.type_id collate "C") is distinct from (n.type_id collate "C")
        or o.shift_kind is distinct from n.shift_kind or o.span is distinct from n.span
      ) as modified,
      o.shift_id is not null and n.shift_id is not null and o.day_key = n.day_key
        and o.array_order <> n.array_order as order_changed
    from old_rows o full join new_rows n on o.shift_id collate "C" = n.shift_id collate "C"
  )
  select jsonb_build_object(
    'candidateIds',coalesce(jsonb_agg(c.new_id order by c.new_day collate "C",c.new_order)
      filter (where c.added or c.modified),'[]'::jsonb),
    'addedIds',coalesce(jsonb_agg(c.new_id order by c.new_day collate "C",c.new_order)
      filter (where c.added),'[]'::jsonb),
    'modifiedIds',coalesce(jsonb_agg(c.new_id order by c.new_day collate "C",c.new_order)
      filter (where c.modified),'[]'::jsonb),
    'removedIds',coalesce(jsonb_agg(c.old_id order by c.old_day collate "C",c.old_order)
      filter (where c.removed),'[]'::jsonb),
    'orderChangedIds',coalesce(jsonb_agg(c.new_id order by c.new_day collate "C",c.new_order)
      filter (where c.order_changed),'[]'::jsonb)
  ) into outcome from changes c;

  -- Only server-derived candidates; no input parameter can suppress this check.
  -- Order-only changes (including deletion compaction) do not change intervals.
  perform turni_private.validate_snapshot_overlaps(p_new_types,p_new_shifts,outcome->'candidateIds');
  return outcome;
end;
$$;
alter function turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb) owner to postgres;
revoke all on function turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)
  from public, anon, authenticated, service_role;
do $$
declare api_role text;
begin
  foreach api_role in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(api_role,
      'turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)','EXECUTE') then
      raise exception 'Unexpected effective EXECUTE on private shift transition validator';
    end if;
  end loop;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE') then
    raise exception 'PUBLIC must have no EXECUTE on private shift transition validator';
  end if;
end;
$$;
comment on function turni_private.validate_snapshot_shift_transition(jsonb,jsonb,jsonb,jsonb) is
  'Private shift delta and overlap validation. Adds/date/type/kind/interval changes are candidates; removals/order-only are not. Internal diff only, not a public receipt. Old state must be server-trusted.';
commit;
