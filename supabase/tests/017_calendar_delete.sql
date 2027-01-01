-- Sequential transaction/rollback coverage; independent-connection lock races remain a real DB test.
set local statement_timeout='10s';
select pg_temp.ok(has_function_privilege('authenticated','public.delete_calendar(uuid,uuid,bigint)','EXECUTE')
  and not has_function_privilege('anon','public.delete_calendar(uuid,uuid,bigint)','EXECUTE')
  and not has_function_privilege('service_role','public.delete_calendar(uuid,uuid,bigint)','EXECUTE'),'delete least privilege') as check;
select pg_temp.ok((select prosecdef and proowner='postgres'::regrole and proconfig @> array['search_path=""']
  from pg_proc where oid='public.delete_calendar(uuid,uuid,bigint)'::regprocedure),'fixed-path owner function') as check;
set local role anon;
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',7)$q$,'42501','anonymous denied') as check;
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',7)$q$,'42501','editor denied') as check;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',7)$q$,'42501','reader denied') as check;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}';
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',7)$q$,'42501','stranger denied') as check;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
select pg_temp.direct_writes_denied('delete owner') as check;
select pg_temp.ok(public.calendar_action_capabilities()='{"rename":true,"delete":true}'::jsonb,'runtime gate available') as check;
select pg_temp.expect_sqlstate($q$select public.delete_calendar(null,'10000000-0000-4000-8000-000000000001',7)$q$,'22023','null operation rejected') as check;
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',6)$q$,'PT409','stale revision denied') as check;
reset role;
select pg_temp.ok((select count(*)=3 from public.shifts where calendar_id='10000000-0000-4000-8000-000000000001'),'rejection preserved shifts') as check;
-- Receipt failure must roll back content erasure and tombstone in one subtransaction.
create function pg_temp.reject_delete_receipt() returns trigger language plpgsql as $$ begin
  if new.operation_kind='delete-calendar' then raise exception using errcode='P0001',message='synthetic-receipt-failure'; end if; return new;
end $$;
create trigger synthetic_delete_failure before insert on public.operation_receipts for each row execute function pg_temp.reject_delete_receipt();
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',7)$q$,'P0001','receipt failure rolls back deletion') as check;
reset role;
select pg_temp.ok((select deleted_at is null and revision=7 and name='Condiviso' from public.calendars where id='10000000-0000-4000-8000-000000000001')
  and (select count(*)=3 from public.shifts where calendar_id='10000000-0000-4000-8000-000000000001')
  and (select count(*)=2 from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000001'),'full rollback keeps data and memberships') as check;
drop trigger synthetic_delete_failure on public.operation_receipts;
set local role authenticated;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000169','10000000-0000-4000-8000-000000000001',7,'Prima di eliminare')->>'revision'='8','rename shares revision boundary') as check;
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',7)$q$,'PT409','rename before delete makes old revision conflict') as check;
select pg_temp.ok(public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',8)='{"ok":true,"revision":9}'::jsonb,'owner commits tombstone') as check;
select pg_temp.ok(public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',8)='{"ok":true,"revision":9}'::jsonb,'lost response replay returns history') as check;
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',9)$q$,'PT409','ID payload reuse denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',8,'Nuovo')$q$,'PT409','cross-kind ID reuse denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000001',9,'Nuovo')$q$,'42501','new write after tombstone denied') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot('30000000-0000-4000-8000-000000000173','10000000-0000-4000-8000-000000000001',9,'[]'::jsonb,'{}'::jsonb)$q$,'42501','snapshot save cannot resurrect a tombstone') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000169','10000000-0000-4000-8000-000000000001',7,'Prima di eliminare')->>'revision'='8','rename historical acknowledgement survives deletion') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is null,'deleted snapshot unavailable') as check;
reset role;
select pg_temp.ok((select deleted_at is not null and name='Eliminato' and revision=9 and access_revision=1
  and origin_id<>'20000000-0000-4000-8000-000000000001' from public.calendars where id='10000000-0000-4000-8000-000000000001'),'minimal tombstone erases old label and origin') as check;
select pg_temp.ok(not exists(select 1 from public.shifts where calendar_id='10000000-0000-4000-8000-000000000001')
  and not exists(select 1 from public.shift_types where calendar_id='10000000-0000-4000-8000-000000000001')
  and not exists(select 1 from public.calendar_members where calendar_id='10000000-0000-4000-8000-000000000001')
  and not exists(select 1 from public.calendar_invitations where calendar_id='10000000-0000-4000-8000-000000000001'),'all private contents removed') as check;
-- Revocation/ownership loss can only replay the actor's historic minimal outcome.
update public.calendars set owner_id='00000000-0000-4000-8000-000000000004' where id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.ok(public.delete_calendar('30000000-0000-4000-8000-000000000170','10000000-0000-4000-8000-000000000001',8)='{"ok":true,"revision":9}'::jsonb,'receipt after ownership loss exposes no current data') as check;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000000174','10000000-0000-4000-8000-000000000002',0,
  public.read_calendar_snapshot('10000000-0000-4000-8000-000000000002')->'shiftTypes',
  public.read_calendar_snapshot('10000000-0000-4000-8000-000000000002')->'shifts')->>'revision'='1','snapshot save advances the common revision before deletion') as check;
select pg_temp.expect_sqlstate($q$select public.delete_calendar('30000000-0000-4000-8000-000000000172','10000000-0000-4000-8000-000000000002',0)$q$,'PT409','save winning the lock makes stale delete conflict') as check;
select pg_temp.ok(public.delete_calendar('30000000-0000-4000-8000-000000000172','10000000-0000-4000-8000-000000000002',1)->>'revision'='2','last owned active calendar may be deleted after explicit revision update') as check;
