-- Isolated creation RPC. No application/router/UI write capability is enabled.
begin;
do $$ begin
  if current_user <> 'postgres' then raise exception 'TURNI migrations must run as postgres'; end if;
end $$;

-- Fail on incompatible existing receipts; never rewrite applied history.
alter table public.operation_receipts add constraint create_receipt_minimal check (
  operation_kind <> 'create-calendar' or (
    calendar_id is not null and result ?& array['ok','calendarId','revision']
    and result - array['ok','calendarId','revision']::text[] = '{}'::jsonb
    and result->'ok' = 'true'::jsonb and result->'revision' = '0'::jsonb
    and jsonb_typeof(result->'calendarId') = 'string'
    and result->>'calendarId' = calendar_id::text
  )
);

create function public.create_calendar(p_operation_id uuid, p_name text, p_shift_types jsonb default '[]'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  clean_name text;
  fingerprint bytea;
  receipt public.operation_receipts%rowtype;
  created_id uuid;
  item jsonb;
  outcome jsonb;
  failed_constraint text;
begin
  if actor is null or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','') <> 'authenticated' then
    raise exception using errcode='42501', message='session-required';
  end if;
  if p_operation_id is null or p_name is null or p_shift_types is null then
    raise exception using errcode='22023', message='invalid-create-input';
  end if;
  clean_name := turni_private.trim_js(p_name);
  if char_length(clean_name) not between 1 and 60 then
    raise exception using errcode='22023', message='invalid-calendar-name';
  end if;
  fingerprint := pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
    'version',1,'kind','create-calendar','name',clean_name,'shiftTypes',p_shift_types)::text,'UTF8'));
  -- Same operation/catalog lock order as 006; exact receipt PK remains authoritative.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'turni.operation:' || actor::text || ':' || p_operation_id::text,0));
  select r.* into receipt from public.operation_receipts r where r.actor_id=actor and r.operation_id=p_operation_id;
  if found then
    if receipt.operation_kind <> 'create-calendar' or receipt.payload_hash <> fingerprint then
      raise exception using errcode='PT409', message='operation-id-reused';
    end if;
    -- Historic result only: no name, origin, catalog, snapshot or current ACL/data.
    return receipt.result;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('turni.catalog:' || actor::text,0));
  perform turni_private.validate_snapshot_type_data(p_shift_types,'{}'::jsonb);
  for item in select value from jsonb_array_elements(p_shift_types) loop
    if item - array['id','code','description','color','archived']::text[] <> '{}'::jsonb then
      raise exception using errcode='22023', message='unmapped-type-field';
    end if;
  end loop;
  begin
    -- IDs, ICS origin, owner and initial revisions are server-owned.
    insert into public.calendars(owner_id,name,revision,access_revision)
      values(actor,clean_name,0,0) returning id into created_id;
  exception when unique_violation then
    get stacked diagnostics failed_constraint = constraint_name;
    if failed_constraint = 'calendars_owner_name_active' then
      raise exception using errcode='PT409', message='calendar-name-conflict';
    end if;
    raise exception using errcode='40001', message='calendar-identity-conflict';
  when foreign_key_violation then
    raise exception using errcode='42501', message='session-required';
  end;
  insert into public.shift_types(calendar_id,id,code,description,color,archived,"position")
    select created_id,t.value->>'id',t.value->>'code',t.value->>'description',t.value->>'color',
      coalesce((t.value->>'archived')::boolean,false),(t.ordinality-1)::integer
    from jsonb_array_elements(p_shift_types) with ordinality t(value,ordinality);
  -- No shifts, membership, invitations or implicit personal profile are created.
  outcome := jsonb_build_object('ok',true,'calendarId',created_id,'revision',0);
  insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
    values(actor,p_operation_id,'create-calendar',created_id,fingerprint,outcome);
  return outcome;
end;
$$;
alter function public.create_calendar(uuid,text,jsonb) owner to postgres;
revoke all on function public.create_calendar(uuid,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.create_calendar(uuid,text,jsonb) to authenticated;
do $$
declare api_role text; table_name text; col record;
begin
  foreach api_role in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(api_role,'public.create_calendar(uuid,text,jsonb)','EXECUTE') <> (api_role='authenticated') then
      raise exception 'Unexpected effective creation EXECUTE';
    end if;
    foreach table_name in array array['profiles','calendars','calendar_members','shift_types','shifts','calendar_invitations','operation_receipts'] loop
      if has_table_privilege(api_role,'public.'||table_name,'INSERT,UPDATE,DELETE,TRUNCATE') then
        raise exception 'Unexpected effective direct write';
      end if;
      for col in select attnum from pg_attribute where attrelid=('public.'||table_name)::regclass and attnum>0 and not attisdropped loop
        if has_column_privilege(api_role,'public.'||table_name,col.attnum,'INSERT,UPDATE') then raise exception 'Unexpected effective direct column write'; end if;
      end loop;
    end loop;
  end loop;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='public.create_calendar(uuid,text,jsonb)'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE') then
    raise exception 'PUBLIC creation EXECUTE forbidden';
  end if;
end;
$$;
comment on function public.create_calendar(uuid,text,jsonb) is
  'Atomic authenticated own-calendar creation: server UUID/origin, revision zero, validated initial types, empty shifts, owner-unique name, actor-bound minimal receipt. Replay is historical; UI remains blocked.';
notify pgrst,'reload schema';
commit;
