-- Isolated public backend RPC. Application adapter/UI remain read-only.
begin;
do $$
begin
  if current_user <> 'postgres' then raise exception 'TURNI migrations must run as postgres'; end if;
end;
$$;

create function public.save_calendar_snapshot(
  p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint,
  p_shift_types jsonb, p_shifts jsonb
) returns jsonb language plpgsql volatile security definer set search_path = '' set datestyle = 'ISO, MDY'
as $$
declare
  ctx jsonb;
  item jsonb;
  result jsonb;
begin
  ctx := turni_private.prepare_calendar_snapshot_save(
    p_operation_id,p_calendar_id,p_expected_revision,p_shift_types,p_shifts);
  if ctx->>'status' = 'replayed' then return ctx->'result'; end if;
  if ctx->>'status' is distinct from 'prepared' then
    raise exception using errcode='40001', message='invalid-save-context';
  end if;
  -- Existing validators deliberately permit extra metadata. This writer cannot
  -- store it: reject rather than silently dropping it. Replay is historical and
  -- intentionally returns before fresh mapping restrictions.
  for item in select t.value from jsonb_array_elements(p_shift_types) t loop
    if item - array['id','code','description','color','archived']::text[] <> '{}'::jsonb then
      raise exception using errcode='22023', message='unmapped-type-field';
    end if;
  end loop;
  for item in select e.value from jsonb_each(p_shifts) d
    cross join lateral jsonb_array_elements(d.value) e loop
    if item - array['id','typeId','kind','startTime','endTime','endDate']::text[] <> '{}'::jsonb then
      raise exception using errcode='22023', message='unmapped-shift-field';
    end if;
  end loop;

  delete from public.shifts s where s.calendar_id=p_calendar_id and s.id in
    (select value from jsonb_array_elements_text(ctx->'delta'->'removedIds'));
  -- 011 guarantees that absent types are old active/unreferenced records.
  delete from public.shift_types t where t.calendar_id=p_calendar_id
    and not exists(select 1 from jsonb_array_elements(p_shift_types) n
      where (n.value->>'id') collate "C" = t.id collate "C");

  -- Release only active keys that disappear/change. This makes swaps and code
  -- reuse safe with the immediate partial unique index. Never visible at commit.
  update public.shift_types t set archived=true
    from jsonb_array_elements(p_shift_types) n
    where t.calendar_id=p_calendar_id and not t.archived
      and t.id collate "C" = (n.value->>'id') collate "C"
      and (n.value->'archived'='true'::jsonb or
        (t.code_key collate "C") is distinct from
        (lower(turni_private.trim_js(n.value->>'code') collate turni_private.unicode_case) collate "C"));

  insert into public.shift_types as stored(calendar_id,id,code,description,color,archived,"position")
    select p_calendar_id,t.value->>'id',t.value->>'code',t.value->>'description',t.value->>'color',
      coalesce((t.value->>'archived')::boolean,false),(t.ordinality-1)::integer
    from jsonb_array_elements(p_shift_types) with ordinality t(value,ordinality)
    where true
    on conflict(calendar_id,id) do update set code=excluded.code,description=excluded.description,
      color=excluded.color,archived=excluded.archived,"position"=excluded."position"
    where row(stored.code,stored.description,stored.color,stored.archived,stored."position")
      is distinct from row(excluded.code,excluded.description,excluded.color,excluded.archived,excluded."position");

  insert into public.shifts as stored(calendar_id,id,day,kind,type_id,start_time,end_time,end_day,"position")
    select p_calendar_id,e.value->>'id',turni_private.parse_shift_civil_date(d.key),
      (e.value->>'kind')::public.shift_kind,e.value->>'typeId',
      case when e.value->>'kind'='timed' then lower(i.span)::time end,
      case when e.value->>'kind'='timed' then upper(i.span)::time end,
      case when e.value->>'kind'='timed' then upper(i.span)::date end,(e.ordinality-1)::integer
    from jsonb_each(p_shifts) d
    cross join lateral jsonb_array_elements(d.value) with ordinality e(value,ordinality)
    cross join lateral (select turni_private.validated_shift_interval(d.key,e.value) as span) i
    where true
    on conflict(calendar_id,id) do update set day=excluded.day,kind=excluded.kind,type_id=excluded.type_id,
      start_time=excluded.start_time,end_time=excluded.end_time,end_day=excluded.end_day,"position"=excluded."position"
    where row(stored.day,stored.kind,stored.type_id,stored.start_time,stored.end_time,stored.end_day,stored."position")
      is distinct from row(excluded.day,excluded.kind,excluded.type_id,excluded.start_time,excluded.end_time,excluded.end_day,excluded."position");

  update public.calendars set revision=(ctx->>'nextRevision')::bigint,
    updated_at=greatest(clock_timestamp(),created_at,updated_at)
    where id=p_calendar_id and revision=(ctx->>'baseRevision')::bigint and deleted_at is null;
  if not found then raise exception using errcode='40001', message='save-context-changed'; end if;
  result := jsonb_build_object('ok',true,'revision',(ctx->>'nextRevision')::bigint);
  insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
    values(auth.uid(),p_operation_id,'save-calendar',p_calendar_id,decode(ctx->>'payloadHash','hex'),result);
  return result;
exception when unique_violation or foreign_key_violation or check_violation or not_null_violation then
  -- The complete function's writes roll back; do not expose constraint payloads.
  raise exception using errcode='22023', message='snapshot-write-failed';
end;
$$;
alter function public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb) owner to postgres;
revoke all on function public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb) to authenticated;
do $$
declare api_role text; table_name text; col record;
begin
  foreach api_role in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(api_role,'public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE')
      <> (api_role='authenticated') then raise exception 'Unexpected effective save EXECUTE'; end if;
    foreach table_name in array array['profiles','calendars','calendar_members','shift_types','shifts','calendar_invitations','operation_receipts'] loop
      if has_table_privilege(api_role,'public.'||table_name,'INSERT,UPDATE,DELETE,TRUNCATE') then
        raise exception 'Unexpected effective direct write';
      end if;
      for col in select attnum from pg_attribute where attrelid=('public.'||table_name)::regclass
        and attnum>0 and not attisdropped loop
        if has_column_privilege(api_role,'public.'||table_name,col.attnum,'INSERT,UPDATE') then
          raise exception 'Unexpected effective direct column write';
        end if;
      end loop;
    end loop;
  end loop;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)'::regprocedure
      and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'PUBLIC save EXECUTE forbidden'; end if;
end;
$$;
comment on function public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb) is
  'Isolated atomic owner/editor save: server old state and 007-013 validation, row mapping, one revision, minimal receipt in same transaction. Replay returns historical result only. App remains read-only.';
notify pgrst,'reload schema';
commit;
