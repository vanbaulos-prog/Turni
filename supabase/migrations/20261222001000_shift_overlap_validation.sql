-- Private candidate-vs-snapshot overlap block. No public save API or type diff.
begin;
do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

create function turni_private.validate_snapshot_overlaps(
  p_shift_types jsonb, p_shifts jsonb, p_candidate_ids jsonb
) returns void language plpgsql immutable security invoker set search_path = ''
as $$
declare
  candidate jsonb;
begin
  -- No lazy skipping of malformed existing entries: enforce the previously
  -- approved cloud contracts even for an empty candidate set.
  perform * from turni_private.validated_snapshot_shift_layout(p_shift_types, p_shifts);
  perform turni_private.validate_snapshot_intervals(p_shifts);
  if jsonb_typeof(p_candidate_ids) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'invalid-overlap-candidates';
  end if;
  for candidate in select c.value from jsonb_array_elements(p_candidate_ids) c loop
    if jsonb_typeof(candidate) is distinct from 'string' then
      raise exception using errcode = '22023', message = 'invalid-overlap-candidate-id';
    end if;
    if turni_private.trim_js(candidate #>> '{}') = '' then
      raise exception using errcode = '22023', message = 'invalid-overlap-candidate-id';
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements_text(p_candidate_ids) c
    group by c.value collate "C" having count(*) > 1) then
    raise exception using errcode = '22023', message = 'duplicate-overlap-candidate';
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(p_candidate_ids) c
    where not exists (select 1 from jsonb_each(p_shifts) d
      cross join lateral jsonb_array_elements(d.value) e
      where (e.value->>'id') collate "C" = c.value collate "C")
  ) then
    raise exception using errcode = '22023', message = 'unknown-overlap-candidate';
  end if;

  -- Candidate(s) against every other entry; no restriction to the same date.
  -- Exclude only the candidate itself, via the globally unique exact ID (009).
  -- Historical pairs unrelated to the candidate set remain outside this check.
  if exists (
    with intervals as materialized (
      select e.value->>'id' as shift_id,
        turni_private.validated_shift_interval(d.key, e.value) as span
      from jsonb_each(p_shifts) d
      cross join lateral jsonb_array_elements(d.value) e
    )
    select 1 from intervals a join intervals b
      on a.shift_id collate "C" <> b.shift_id collate "C" and a.span && b.span
    where exists (select 1 from jsonb_array_elements_text(p_candidate_ids) c
      where c.value collate "C" = a.shift_id collate "C")
  ) then
    raise exception using errcode = '22023', message = 'shift-overlap';
  end if;
end;
$$;
alter function turni_private.validate_snapshot_overlaps(jsonb, jsonb, jsonb) owner to postgres;
revoke all on function turni_private.validate_snapshot_overlaps(jsonb, jsonb, jsonb)
  from public, anon, authenticated, service_role;
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(api_role,
      'turni_private.validate_snapshot_overlaps(jsonb,jsonb,jsonb)', 'EXECUTE') then
      raise exception 'Unexpected effective EXECUTE on private overlap validator';
    end if;
  end loop;
  if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='turni_private.validate_snapshot_overlaps(jsonb,jsonb,jsonb)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE') then
    raise exception 'PUBLIC must have no EXECUTE on private overlap validator';
  end if;
end;
$$;
comment on function turni_private.validate_snapshot_overlaps(jsonb, jsonb, jsonb) is
  'Private explicit candidates vs proposed snapshot, excluding self. All IDs checks all pairs; unrelated historical overlaps remain. Future trusted caller must derive candidates server-side.';
commit;
