begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'TURNI migrations must run as postgres'; end if;
end $$;

alter table public.operation_receipts add constraint delete_receipt_minimal check (
  operation_kind <> 'delete-calendar' or (
    calendar_id is not null and result ?& array['ok','revision']
    and result - array['ok','revision']::text[] = '{}'::jsonb
    and result->'ok' = 'true'::jsonb
    and case when jsonb_typeof(result->'revision')='number' then
      (result->>'revision')::numeric between 1 and 9007199254740991
      and trunc((result->>'revision')::numeric)=(result->>'revision')::numeric else false end
  )
);

create function public.delete_calendar(p_operation_id uuid,p_calendar_id uuid,p_expected_revision bigint)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  fingerprint bytea;
  receipt public.operation_receipts%rowtype;
  target public.calendars%rowtype;
  outcome jsonb;
begin
  if actor is null or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')<>'authenticated' then
    raise exception using errcode='42501',message='session-required';
  end if;
  if p_operation_id is null or p_calendar_id is null or p_expected_revision is null
    or p_expected_revision<0 or p_expected_revision>9007199254740991 then
    raise exception using errcode='22023',message='invalid-delete-input';
  end if;
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'version',1,'kind','delete-calendar','calendarId',p_calendar_id,'expectedRevision',p_expected_revision)::text,'UTF8'));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('turni.operation:'||actor::text||':'||p_operation_id::text,0));
  select r.* into receipt from public.operation_receipts r where r.actor_id=actor and r.operation_id=p_operation_id;
  if found then
    if receipt.operation_kind<>'delete-calendar' or receipt.calendar_id is distinct from p_calendar_id or receipt.payload_hash<>fingerprint then
      raise exception using errcode='PT409',message='operation-id-reused';
    end if;
    return receipt.result; -- Own historical acknowledgement only, before current ACL.
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('turni.catalog:'||actor::text,0));
  select c.* into target from public.calendars c where c.id=p_calendar_id for update;
  if not found or target.owner_id<>actor or target.deleted_at is not null then
    raise exception using errcode='42501',message='calendar-unavailable';
  end if;
  if target.revision<>p_expected_revision then
    raise exception using errcode='PT409',message='calendar-revision-conflict';
  end if;
  if target.revision=9007199254740991 or target.access_revision=9007199254740991 then
    raise exception using errcode='22003',message='calendar-revision-exhausted';
  end if;
  -- Same row lock as snapshot save and rename. No physical calendar/receipt cleanup.
  delete from public.shifts where calendar_id=p_calendar_id;
  delete from public.shift_types where calendar_id=p_calendar_id;
  delete from public.calendar_invitations where calendar_id=p_calendar_id;
  delete from public.calendar_members where calendar_id=p_calendar_id;
  -- Keep only schema-required tombstone identity/ownership/revisions/timestamps.
  -- Replace the former user label and ICS origin, so neither survives deletion.
  update public.calendars set name='Eliminato',origin_id=gen_random_uuid(),
    revision=target.revision+1,access_revision=target.access_revision+1,
    deleted_at=greatest(clock_timestamp(),target.created_at,target.updated_at),
    updated_at=greatest(clock_timestamp(),target.created_at,target.updated_at)
    where id=p_calendar_id;
  outcome:=jsonb_build_object('ok',true,'revision',target.revision+1);
  insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
    values(actor,p_operation_id,'delete-calendar',p_calendar_id,fingerprint,outcome);
  return outcome;
end $$;
alter function public.delete_calendar(uuid,uuid,bigint) owner to postgres;
revoke all on function public.delete_calendar(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.delete_calendar(uuid,uuid,bigint) to authenticated;

-- Runtime deployment gate. An old server returns RPC-not-found: delete stays closed.
create function public.calendar_action_capabilities() returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('rename',true,'delete',true) where auth.uid() is not null;
$$;
revoke all on function public.calendar_action_capabilities() from public,anon,authenticated,service_role;
grant execute on function public.calendar_action_capabilities() to authenticated;
do $$ declare api_role text; routine regprocedure; begin
  foreach routine in array array['public.delete_calendar(uuid,uuid,bigint)'::regprocedure,'public.calendar_action_capabilities()'::regprocedure] loop
    foreach api_role in array array['anon','authenticated','service_role'] loop
      if has_function_privilege(api_role,routine,'EXECUTE')<>(api_role='authenticated') then raise exception 'Unexpected effective EXECUTE'; end if;
    end loop;
    if exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a where p.oid=routine and a.grantee=0 and a.privilege_type='EXECUTE') then
      raise exception 'Unexpected PUBLIC EXECUTE';
    end if;
  end loop;
end $$;
comment on function public.delete_calendar(uuid,uuid,bigint) is 'Owner-only atomic tombstone/content erasure, minimal historical receipt and server payload identity. No physical tombstone or receipt expiry.';
notify pgrst,'reload schema';
commit;
