-- Isolated server contract. No application/UI activation and no new direct writes.
begin;

do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
end;
$$;

-- Constrain only this implemented operation; other operation contracts stay closed.
-- Existing incompatible rename receipts abort migration rather than being rewritten.
alter table public.operation_receipts add constraint rename_receipt_minimal check (
  operation_kind <> 'rename-calendar' or (
    calendar_id is not null
    and result ?& array['ok', 'changed', 'revision']
    and result - array['ok', 'changed', 'revision']::text[] = '{}'::jsonb
    and result->'ok' = 'true'::jsonb
    and jsonb_typeof(result->'changed') = 'boolean'
    and case when jsonb_typeof(result->'revision') = 'number' then
      (result->>'revision')::numeric between 0 and 9007199254740991
      and trunc((result->>'revision')::numeric) = (result->>'revision')::numeric
      else false end
  )
);

create function public.rename_calendar(
  p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint, p_name text
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  normalized_name text;
  fingerprint bytea;
  receipt public.operation_receipts%rowtype;
  calendar_row public.calendars%rowtype;
  outcome jsonb;
  next_revision bigint;
  changed boolean;
begin
  if actor is null or coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', ''
  ) <> 'authenticated' then
    raise exception using errcode = '42501', message = 'session-required';
  end if;
  if p_operation_id is null or p_calendar_id is null or p_expected_revision is null
    or p_expected_revision < 0 or p_expected_revision > 9007199254740991 or p_name is null then
    raise exception using errcode = '22023', message = 'invalid-rename-input';
  end if;
  normalized_name := turni_private.trim_js(p_name);
  if char_length(normalized_name) not between 1 and 60 then
    raise exception using errcode = '22023', message = 'invalid-calendar-name';
  end if;

  -- JSONB fixes object-key order; trimmed display name remains case/accent sensitive.
  -- IDs, expected revision, kind and contract version are part of the server hash.
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'version', 1, 'kind', 'rename-calendar', 'calendarId', p_calendar_id,
    'expectedRevision', p_expected_revision, 'name', normalized_name
  )::text, 'UTF8'));

  -- Operation -> owner catalog -> calendar, always transaction-scoped.
  -- Hash collisions only add contention; the receipt PK and comparisons remain exact.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'turni.operation:' || actor::text || ':' || p_operation_id::text, 0));
  select r.* into receipt from public.operation_receipts r
    where r.actor_id = actor and r.operation_id = p_operation_id;
  if found then
    if receipt.operation_kind <> 'rename-calendar' or receipt.calendar_id is distinct from p_calendar_id
      or receipt.payload_hash <> fingerprint then
      raise exception using errcode = 'PT409', message = 'operation-id-reused';
    end if;
    -- Historical acknowledgment only. No current calendar query or ACL bypass for new writes.
    return receipt.result;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('turni.catalog:' || actor::text, 0));
  select c.* into calendar_row from public.calendars c where c.id = p_calendar_id for update;
  if not found or calendar_row.owner_id <> actor or calendar_row.deleted_at is not null then
    raise exception using errcode = '42501', message = 'calendar-unavailable';
  end if;
  if calendar_row.revision <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'calendar-revision-conflict';
  end if;

  changed := (calendar_row.name collate "C") is distinct from (normalized_name collate "C");
  next_revision := calendar_row.revision;
  if changed then
    if next_revision = 9007199254740991 then
      raise exception using errcode = '22003', message = 'calendar-revision-exhausted';
    end if;
    next_revision := next_revision + 1;
    begin
      update public.calendars set name = normalized_name, revision = next_revision,
        updated_at = greatest(clock_timestamp(), calendar_row.created_at, calendar_row.updated_at)
        where id = p_calendar_id;
    exception when unique_violation then
      -- Do not expose conflicting calendar name/owner/index details from PostgreSQL.
      raise exception using errcode = 'PT409', message = 'calendar-name-conflict';
    end;
  end if;

  outcome := jsonb_build_object('ok', true, 'changed', changed, 'revision', next_revision);
  insert into public.operation_receipts(actor_id, operation_id, operation_kind, calendar_id, payload_hash, result)
    values (actor, p_operation_id, 'rename-calendar', p_calendar_id, fingerprint, outcome);
  return outcome;
end;
$$;
alter function public.rename_calendar(uuid, uuid, bigint, text) owner to postgres;
revoke all on function public.rename_calendar(uuid, uuid, bigint, text) from public, anon, authenticated, service_role;
grant execute on function public.rename_calendar(uuid, uuid, bigint, text) to authenticated;

create function public.read_calendar_operation_receipt(p_operation_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('operationId', r.operation_id, 'calendarId', r.calendar_id,
    'operationKind', r.operation_kind, 'result', r.result)
  from public.operation_receipts r
  where r.actor_id = (select auth.uid()) and r.operation_id = p_operation_id
    and r.operation_kind = 'rename-calendar';
$$;
revoke all on function public.read_calendar_operation_receipt(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_calendar_operation_receipt(uuid) to authenticated;

-- Effective privilege checks include PUBLIC and inherited role grants. Do not repair
-- unexpected parent-role grants automatically; fail the migration instead.
do $$
declare
  api_role text;
  routine regprocedure;
  table_name text;
  column_row record;
begin
  foreach routine in array array['public.rename_calendar(uuid,uuid,bigint,text)'::regprocedure,
    'public.read_calendar_operation_receipt(uuid)'::regprocedure] loop
    foreach api_role in array array['authenticated', 'anon', 'service_role'] loop
      if has_function_privilege(api_role, routine, 'EXECUTE') <> (api_role = 'authenticated') then
        raise exception 'Unexpected effective EXECUTE for role %', api_role;
      end if;
    end loop;
    if exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
      where p.oid = routine and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
      raise exception 'PUBLIC must have no EXECUTE on calendar write contracts';
    end if;
  end loop;
  foreach api_role in array array['authenticated', 'anon', 'service_role'] loop
    foreach table_name in array array['profiles', 'calendars', 'calendar_members', 'shift_types',
      'shifts', 'calendar_invitations', 'operation_receipts'] loop
      if has_table_privilege(api_role, 'public.' || table_name, 'INSERT,UPDATE,DELETE,TRUNCATE') then
        raise exception 'Unexpected effective direct write on application table';
      end if;
      for column_row in select attnum from pg_attribute
        where attrelid = ('public.' || table_name)::regclass and attnum > 0 and not attisdropped loop
        if has_column_privilege(api_role, 'public.' || table_name, column_row.attnum, 'INSERT,UPDATE') then
          raise exception 'Unexpected effective direct column write';
        end if;
      end loop;
    end loop;
  end loop;
end;
$$;

comment on function public.rename_calendar(uuid, uuid, bigint, text) is
  'Isolated owner-only rename. Same actor/operation/canonical payload replays minimal committed outcome; no client activation.';
comment on function public.read_calendar_operation_receipt(uuid) is
  'Only own historical rename acknowledgment, including after access loss. NULL does not prove a pending write aborted.';
notify pgrst, 'reload schema';
commit;
