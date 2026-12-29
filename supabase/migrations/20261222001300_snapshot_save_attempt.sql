-- Private transaction preparation only. No snapshot writer or public save RPC.
begin;
do $$
begin
  if current_user <> 'postgres' then raise exception 'TURNI migrations must run as postgres'; end if;
end;
$$;

alter table public.operation_receipts add constraint save_receipt_minimal check (
  operation_kind <> 'save-calendar' or (
    calendar_id is not null and result ?& array['ok','revision']
    and result - array['ok','revision']::text[] = '{}'::jsonb
    and result->'ok' = 'true'::jsonb
    and case when jsonb_typeof(result->'revision') = 'number' then
      (result->>'revision')::numeric between 1 and 9007199254740991
      and trunc((result->>'revision')::numeric) = (result->>'revision')::numeric
      else false end
  )
);

create function turni_private.prepare_calendar_snapshot_save(
  p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint,
  p_shift_types jsonb, p_shifts jsonb
) returns jsonb language plpgsql volatile security invoker set search_path = '' set datestyle = 'ISO, MDY'
as $$
declare
  actor uuid := auth.uid();
  fingerprint bytea;
  receipt public.operation_receipts%rowtype;
  calendar_row public.calendars%rowtype;
  actor_role text;
  old_snapshot jsonb;
  delta jsonb;
begin
  if actor is null or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','') <> 'authenticated' then
    raise exception using errcode='42501', message='session-required';
  end if;
  if p_operation_id is null or p_calendar_id is null or p_expected_revision is null
    or p_expected_revision not between 0 and 9007199254740991
    or p_shift_types is null or p_shifts is null then
    raise exception using errcode='22023', message='invalid-save-input';
  end if;
  -- JSONB object-key order is irrelevant; array order and exact JSON values are
  -- bound, including absent vs explicit fields. Never normalize the attempt.
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'version',1,'kind','save-calendar','calendarId',p_calendar_id,
    'expectedRevision',p_expected_revision,'shiftTypes',p_shift_types,'shifts',p_shifts
  )::text,'UTF8'));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'turni.operation:' || actor::text || ':' || p_operation_id::text,0));
  select r.* into receipt from public.operation_receipts r
    where r.actor_id=actor and r.operation_id=p_operation_id;
  if found then
    if receipt.operation_kind <> 'save-calendar' or receipt.calendar_id is distinct from p_calendar_id
      or receipt.payload_hash <> fingerprint then
      raise exception using errcode='PT409', message='operation-id-reused';
    end if;
    -- Historical acknowledgment before current ACL/state checks. No current data.
    return jsonb_build_object('status','replayed','result',receipt.result);
  end if;

  select c.* into calendar_row from public.calendars c where c.id=p_calendar_id for update;
  if not found or calendar_row.deleted_at is not null then
    raise exception using errcode='42501', message='calendar-unavailable';
  end if;
  actor_role := turni_private.calendar_role(p_calendar_id);
  if actor_role is null or actor_role not in ('owner','editor') then
    raise exception using errcode='42501', message='calendar-unavailable';
  end if;
  if calendar_row.revision <> p_expected_revision then
    raise exception using errcode='PT409', message='calendar-revision-conflict';
  end if;
  if calendar_row.revision=9007199254740991 then
    raise exception using errcode='22003', message='calendar-revision-exhausted';
  end if;
  -- The future caller executes as postgres AFTER this explicit ACL check. All
  -- writers/membership mutations must hold the same calendar lock until commit.
  old_snapshot := public.read_calendar_snapshot(p_calendar_id);
  if old_snapshot is null or (old_snapshot->>'revision')::bigint <> calendar_row.revision then
    raise exception using errcode='40001', message='calendar-snapshot-inconsistent';
  end if;
  delta := turni_private.validate_snapshot_shift_transition(
    old_snapshot->'shiftTypes',old_snapshot->'shifts',p_shift_types,p_shifts);
  -- Internal context only. Not a commit, receipt, public response or durable
  -- reservation. Locks live until the CALLER TRANSACTION ends, not just return.
  return jsonb_build_object('status','prepared','operationId',p_operation_id,'calendarId',p_calendar_id,
    'baseRevision',calendar_row.revision,'nextRevision',calendar_row.revision+1,
    'payloadHash',encode(fingerprint,'hex'),'delta',delta);
end;
$$;
alter function turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb) owner to postgres;
revoke all on function turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)
  from public, anon, authenticated, service_role;
do $$
declare api_role text;
begin
  foreach api_role in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(api_role,
      'turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE') then
      raise exception 'Unexpected effective EXECUTE on private save preparation';
    end if;
  end loop;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE') then
    raise exception 'PUBLIC must have no EXECUTE on private save preparation';
  end if;
end;
$$;
comment on function turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb) is
  'Private attempt envelope: operation lock, historical replay, calendar lock/ACL/revision, server old snapshot, 007-012 validation. No writes or receipt insertion; future writer and receipt must share the same transaction.';
commit;
