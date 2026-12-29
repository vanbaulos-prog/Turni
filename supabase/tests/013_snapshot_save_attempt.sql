-- Preparation contract only. The temporary writer below SIMULATES a no-content-
-- change commit; it is not an implemented snapshot save RPC or a network test.
create temporary table save_attempt_payload(types jsonb, shifts jsonb) on commit drop;
insert into save_attempt_payload select s->'shiftTypes',s->'shifts' from
  (select public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') as s) q;
create function pg_temp.simulate_save_commit(op uuid) returns jsonb language plpgsql security invoker as $$
declare ctx jsonb; rev bigint; t jsonb; s jsonb; result jsonb;
begin
  select revision into rev from public.calendars where id='10000000-0000-4000-8000-000000000001';
  select p.types,p.shifts into t,s from save_attempt_payload p;
  ctx := turni_private.prepare_calendar_snapshot_save(op,'10000000-0000-4000-8000-000000000001',rev,t,s);
  if ctx->>'status' <> 'prepared' then raise exception 'Expected fresh synthetic preparation'; end if;
  update public.calendars set revision=(ctx->>'nextRevision')::bigint where id='10000000-0000-4000-8000-000000000001';
  result := jsonb_build_object('ok',true,'revision',(ctx->>'nextRevision')::bigint);
  insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
    values(auth.uid(),op,'save-calendar','10000000-0000-4000-8000-000000000001',decode(ctx->>'payloadHash','hex'),result);
  return result;
end;
$$;
select pg_temp.ok((select not prosecdef and provolatile='v' and not proisstrict
  and proowner='postgres'::regrole and proconfig @> array['search_path=""'] from pg_proc
  where oid='turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)'::regprocedure),
  'private invoker volatile preparation, no default NULL bypass') as check;
select pg_temp.ok(not has_function_privilege(role_name,
  'turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE'),
  'save preparation denied to ' || role_name) as check from (values ('anon'),('authenticated'),('service_role')) roles(role_name);
select pg_temp.ok(not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
  where p.oid='turni_private.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)'::regprocedure
    and a.grantee=0 and a.privilege_type='EXECUTE'),'PUBLIC has no preparation EXECUTE') as check;
select pg_temp.ok(to_regprocedure('public.prepare_calendar_snapshot_save(uuid,uuid,bigint,jsonb,jsonb)') is null,
  'no public preparation endpoint') as check;

set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select pg_temp.ok((turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',7,types,shifts))->>'status'='prepared',
  'owner can prepare with current revision and server-read old snapshot') as check from save_attempt_payload;
select pg_temp.ok((select revision=7 from public.calendars where id='10000000-0000-4000-8000-000000000001')
  and not exists(select 1 from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000200'),
  'preparation alone neither mutates revision nor records success') as check;
select pg_temp.ok(exists(select 1 from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted)
  and exists(select 1 from pg_locks where pid=pg_backend_pid() and relation='public.calendars'::regclass
    and mode='RowShareLock' and granted),'transaction retains operation and calendar relation locks after return') as check;
select pg_temp.ok((turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',7,types,shifts))->>'nextRevision'='8',
  'retry before a receipt is still preparation; identical content requires next revision on eventual save') as check from save_attempt_payload;
set local datestyle='SQL, DMY';
select pg_temp.ok((turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000202',
  '10000000-0000-4000-8000-000000000001',7,types,shifts))->>'status'='prepared',
  'server snapshot read has canonical date keys despite caller DateStyle') as check from save_attempt_payload;
set local datestyle='ISO, MDY';
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',6,types,shifts) from save_attempt_payload$q$,
  'PT409','obsolete revision rejected under lock') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',7,jsonb_set(types,'{2,description}','"Rewrite"'),shifts) from save_attempt_payload$q$,
  '22023','server old snapshot feeds type-history validator') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(
  '30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',7,types,shifts)
  from save_attempt_payload$q$,'PT409','operation namespace includes other kinds') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(null,
  '10000000-0000-4000-8000-000000000001',7,'[]','{}')$q$,'22023','missing operation rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',-1,'[]','{}')$q$,'22023','negative revision rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000004',0,'[]','{}')$q$,'42501','tombstone unavailable for new preparation') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000099',0,'[]','{}')$q$,'42501','missing calendar uses same unavailability error') as check;

set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',7,types,shifts) from save_attempt_payload$q$,
  '42501','reader is not a writer') as check;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}';
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',7,types,shifts) from save_attempt_payload$q$,
  '42501','stranger unavailable') as check;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',7,'[]','{}')$q$,'42501','no session rejected') as check;

set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
select pg_temp.ok(pg_temp.simulate_save_commit('30000000-0000-4000-8000-000000000200')
  = '{"ok":true,"revision":8}'::jsonb,'editor permitted: synthetic no-content-change commit with minimal receipt') as check;
select pg_temp.ok(turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',7,types,shifts)
  = '{"status":"replayed","result":{"ok":true,"revision":8}}'::jsonb,
  'discarded response recovered by same operation despite now-obsolete base revision') as check from save_attempt_payload;
select pg_temp.ok((select revision=8 from public.calendars where id='10000000-0000-4000-8000-000000000001')
  and (select count(*)=1 from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000200'),
  'replay never increments revision or duplicates receipt') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',8,types,shifts) from save_attempt_payload$q$,'PT409','reused ID with different revision rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000002',7,types,shifts) from save_attempt_payload$q$,'PT409','reused ID with different target rejected') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',7,jsonb_build_array(types->2,types->1,types->0),shifts)
  from save_attempt_payload$q$,'PT409','payload array order is bound by server fingerprint') as check;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',7,types,jsonb_set(shifts,'{2026-12-31,0,extra}','true'))
  from save_attempt_payload$q$,'PT409','exact changed JSON payload cannot reuse ID') as check;
delete from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000001'
  and user_id='00000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is null,
  'revoked editor no longer sees current snapshot') as check;
select pg_temp.ok((select result='{"ok":true,"revision":8}'::jsonb from public.operation_receipts
  where operation_id='30000000-0000-4000-8000-000000000200'),'RLS permits own minimal historical receipt after revocation') as check;
reset role;
select pg_temp.ok(turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',7,types,shifts)
  = '{"status":"replayed","result":{"ok":true,"revision":8}}'::jsonb,
  'revoked replay exposes only historical acknowledgment') as check from save_attempt_payload;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',8,types,shifts) from save_attempt_payload$q$,'42501','revoked actor cannot prepare new attempt') as check;
select pg_temp.expect_sqlstate($q$update public.operation_receipts set result=result || '{"snapshot":{}}'::jsonb
  where operation_id='30000000-0000-4000-8000-000000000200'$q$,'23514','save receipt cannot retain current data') as check;
select pg_temp.expect_sqlstate($q$update public.operation_receipts set result='{"ok":true}'
  where operation_id='30000000-0000-4000-8000-000000000200'$q$,'23514','save receipt requires revision') as check;

set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select pg_temp.ok((turni_private.prepare_calendar_snapshot_save('30000000-0000-4000-8000-000000000200',
  '10000000-0000-4000-8000-000000000001',8,types,shifts))->>'status'='prepared',
  'same operation ID is scoped to a different author') as check from save_attempt_payload;
select pg_temp.expect_sqlstate($q$do $body$
begin
  perform pg_temp.simulate_save_commit('30000000-0000-4000-8000-000000000201');
  raise exception 'synthetic rollback';
end;
$body$;$q$,'P0001','simulated writer and receipt roll back together') as check;
select pg_temp.ok((select revision=8 from public.calendars where id='10000000-0000-4000-8000-000000000001')
  and not exists(select 1 from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000201'),
  'no partial simulated commit or receipt') as check;
update public.calendars set revision=9007199254740991 where id='10000000-0000-4000-8000-000000000001';
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',9007199254740991,types,shifts) from save_attempt_payload$q$,
  '22003','even identical future save cannot overflow revision') as check;
set local role authenticated;
select pg_temp.expect_sqlstate($q$select turni_private.prepare_calendar_snapshot_save(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',0,'[]','{}')$q$,'42501','ordinary SQL client has no private EXECUTE') as check;
select pg_temp.direct_writes_denied('save preparation owner') as check;
reset role;
