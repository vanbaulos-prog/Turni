-- Actual RPC transactions in the scratch engine, rolled back by the outer runner.
insert into public.shifts(calendar_id,id,day,kind,type_id,"position") values
  ('10000000-0000-4000-8000-000000000001','historical-all-day','2026-12-31','all-day','M',3);
insert into public.shift_types(calendar_id,id,code,description,color,"position") values
  ('10000000-0000-4000-8000-000000000001','freeA','A','A','#123456',3),
  ('10000000-0000-4000-8000-000000000001','freeB','B','B','#123456',4);
create temporary table save_rpc_payload(types jsonb, shifts jsonb, original_types jsonb, original_shifts jsonb, before_failure jsonb) on commit drop;
insert into save_rpc_payload select s->'shiftTypes',s->'shifts',s->'shiftTypes',s->'shifts',null
  from (select public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') as s) q;
grant select on save_rpc_payload to authenticated;
select pg_temp.ok((select prosecdef and provolatile='v' and proowner='postgres'::regrole
  and proconfig @> array['search_path=""'] from pg_proc
  where oid='public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)'::regprocedure),'fixed-path privileged RPC') as check;
select pg_temp.ok(has_function_privilege('authenticated','public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE')
  and not has_function_privilege('service_role','public.save_calendar_snapshot(uuid,uuid,bigint,jsonb,jsonb)','EXECUTE'),
  'only authenticated API role can invoke public save') as check;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000300',
  '10000000-0000-4000-8000-000000000001',7,types,shifts)='{"ok":true,"revision":8}'::jsonb,
  'owner saves identical snapshot, increments once, preserves historical overlaps') as check from save_rpc_payload;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000300',
  '10000000-0000-4000-8000-000000000001',7,original_types,original_shifts)='{"ok":true,"revision":8}'::jsonb,
  'identical replay returns original result') as check from save_rpc_payload;
select pg_temp.ok((public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->>'revision')='8'
  and (select count(*)=1 from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000300'),
  'replay did not rewrite or duplicate receipt') as check;
select pg_temp.ok((select origin_id='20000000-0000-4000-8000-000000000001' and access_revision=0
  and name='Condiviso' and created_at=timestamptz '2026-12-01Z' from public.calendars
  where id='10000000-0000-4000-8000-000000000001'),'origin, owner metadata and access revision stay unchanged') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',7,types,shifts) from save_rpc_payload$q$,'PT409','stale revision conflicts') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot('30000000-0000-4000-8000-000000000300',
  '10000000-0000-4000-8000-000000000001',8,types,shifts) from save_rpc_payload$q$,'PT409','changed payload cannot reuse operation ID') as check;
reset role;
update save_rpc_payload set types=jsonb_set(jsonb_set(types,'{3,code}','"B"'),'{4,code}','"A"');
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000301',
  '10000000-0000-4000-8000-000000000001',8,types,shifts)->>'revision'='9',
  'valid unused active code swap succeeds with immediate unique index') as check from save_rpc_payload;
select pg_temp.ok((select code='B' and not archived from public.shift_types where calendar_id='10000000-0000-4000-8000-000000000001' and id='freeA')
  and (select code='A' and not archived from public.shift_types where calendar_id='10000000-0000-4000-8000-000000000001' and id='freeB'),
  'temporary key release leaves correct final archive flags') as check;
reset role;
update save_rpc_payload set types=jsonb_set(types,'{1,archived}','true') ||
  '{"id":"N-v2","code":"N","description":"Nuova notte","color":"#123456"}'::jsonb,
  shifts=shifts || '{"2027-01-02":[{"id":"new-night","typeId":"N-v2","kind":"timed","startTime":"22:00","endTime":"06:00"}]}'::jsonb;
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000302',
  '10000000-0000-4000-8000-000000000001',9,types,shifts)->>'revision'='10',
  'new version and night stored atomically with old history intact') as check from save_rpc_payload;
select pg_temp.ok((select archived and description='Notte' from public.shift_types
  where calendar_id='10000000-0000-4000-8000-000000000001' and id='N')
  and (select type_id='N' from public.shifts where calendar_id='10000000-0000-4000-8000-000000000001' and id='night')
  and (select end_day=date '2027-01-03' and end_time=time '06:00' and "position"=0 from public.shifts
    where calendar_id='10000000-0000-4000-8000-000000000001' and id='new-night'),
  'archived fields/references preserved and night rollover mapped') as check;
reset role;
update save_rpc_payload set shifts=shifts || '{"2027-01-04":[{"id":"editor-added","typeId":"N-v2","kind":"all-day"}]}'::jsonb;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000303',
  '10000000-0000-4000-8000-000000000001',10,types,shifts)->>'revision'='11','editor can save') as check from save_rpc_payload;
reset role;
delete from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000001'
  and user_id='00000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is null,
  'revoked editor has no current snapshot') as check;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000303',
  '10000000-0000-4000-8000-000000000001',10,types,shifts)='{"ok":true,"revision":11}'::jsonb,
  'replay after revocation confirms only historical receipt') as check from save_rpc_payload;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',11,types,shifts) from save_rpc_payload$q$,'42501','revoked editor cannot save new operation') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
update save_rpc_payload set before_failure=public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001'),
  types=jsonb_set(jsonb_set(jsonb_set(types,'{3,description}','"Rollback modification"'),'{3,code}','"A"'),'{4,code}','"B"'),
  shifts=shifts || '{"2027-01-06":[{"id":"rollback-added","typeId":"N-v2","kind":"all-day"}]}'::jsonb;
create function pg_temp.reject_save_receipt() returns trigger language plpgsql as $$
begin raise exception 'synthetic save receipt failure'; end;
$$;
create trigger synthetic_save_receipt_failure before insert on public.operation_receipts for each row
  when(new.operation_id='30000000-0000-4000-8000-000000000304'::uuid) execute function pg_temp.reject_save_receipt();
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot('30000000-0000-4000-8000-000000000304',
  '10000000-0000-4000-8000-000000000001',11,types,shifts) from save_rpc_payload$q$,'P0001','receipt failure rolls back complete RPC') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')=before_failure
  and not exists(select 1 from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000304'),
  'types, shifts, revision, timestamps and receipt all rolled back') as check from save_rpc_payload;
reset role;
drop trigger synthetic_save_receipt_failure on public.operation_receipts;
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000304',
  '10000000-0000-4000-8000-000000000001',11,types,shifts)->>'revision'='12','same attempt may retry after actual rollback') as check from save_rpc_payload;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,jsonb_set(types,'{3,extra}','true'),shifts) from save_rpc_payload$q$,
  '22023','unmapped type field rejected without silent loss') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,types,jsonb_set(shifts,'{2027-01-06,0,extra}','true')) from save_rpc_payload$q$,
  '22023','unmapped shift field rejected without silent loss') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,jsonb_set(types,'{2,description}','"History rewrite"'),shifts) from save_rpc_payload$q$,
  '22023','used type rewrite remains forbidden') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,types,
  shifts || '{"2027-01-08":[{"id":"forbidden","typeId":"N-old","kind":"all-day"}]}'::jsonb) from save_rpc_payload$q$,
  '22023','new reference to archived type remains forbidden') as check;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000305',
  '10000000-0000-4000-8000-000000000001',12,types - 4,jsonb_set(shifts,'{2027-01-04}','[]'))->>'revision'='13',
  'unused active type and removed shift may disappear atomically') as check from save_rpc_payload;
select pg_temp.ok(not exists(select 1 from public.shift_types where calendar_id='10000000-0000-4000-8000-000000000001' and id='freeB')
  and not exists(select 1 from public.shifts where calendar_id='10000000-0000-4000-8000-000000000001' and id='editor-added'),
  'removed rows are actually deleted, not merely omitted from result') as check;
select pg_temp.direct_writes_denied('atomic save owner') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',13,types,shifts) from save_rpc_payload$q$,'42501','viewer save denied') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',13,types,shifts) from save_rpc_payload$q$,'42501','stranger save denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,'[]','{}')$q$,'42501','anonymous EXECUTE denied') as check;
reset role;
