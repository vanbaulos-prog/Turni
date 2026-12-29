-- Sequential contract tests. Real lock contention requires independent connections.
set local statement_timeout = '10s';
select pg_temp.ok((select prosecdef and provolatile = 'v' and proconfig @> array['search_path=""']
  and proowner = 'postgres'::regrole from pg_proc
  where oid = 'public.rename_calendar(uuid,uuid,bigint,text)'::regprocedure), 'rename privileged volatile fixed-path function') as check;
select pg_temp.ok((select not prosecdef and provolatile = 's' from pg_proc
  where oid = 'public.read_calendar_operation_receipt(uuid)'::regprocedure), 'receipt reader uses invoker RLS') as check;
select pg_temp.ok(has_function_privilege('authenticated', 'public.rename_calendar(uuid,uuid,bigint,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.rename_calendar(uuid,uuid,bigint,text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.rename_calendar(uuid,uuid,bigint,text)', 'EXECUTE'),
  'only authenticated API role can execute rename') as check;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select pg_temp.direct_writes_denied('rename owner') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',7,' Rinomina ')
  = '{"ok":true,"changed":true,"revision":8}'::jsonb, 'owner rename increments once and trims') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',7,'Rinomina')->>'revision' = '8', 'canonical duplicate replays') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000001',8,'Rinomina')
  = '{"ok":true,"changed":false,"revision":8}'::jsonb, 'identical name records a no-change receipt') as check;
select pg_temp.ok((select origin_id='20000000-0000-4000-8000-000000000001' and access_revision=0
  from public.calendars where id='10000000-0000-4000-8000-000000000001')
  and (select count(*)=3 from public.shift_types where calendar_id='10000000-0000-4000-8000-000000000001')
  and (select count(*)=3 from public.shifts where calendar_id='10000000-0000-4000-8000-000000000001'),
  'rename preserves origin, access revision, shifts and types') as check;
select pg_temp.ok((select result = '{"ok":true,"changed":false,"revision":8}'::jsonb
  from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000101'), 'no-change receipt committed') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000102',
  '10000000-0000-4000-8000-000000000001',8,'Secondo')->>'revision'='9', 'second operation increments') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',7,'Rinomina')->>'revision'='8', 'lost-response retry returns historical revision') as check;
select pg_temp.ok((select name='Secondo' and revision=9 from public.calendars
  where id='10000000-0000-4000-8000-000000000001'), 'replay never overwrites newer name') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',7,'Different')$q$, 'PT409', 'operation ID rejects different name') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',8,'Rinomina')$q$, 'PT409', 'fingerprint includes expected revision') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000002',7,'Rinomina')$q$, 'PT409', 'fingerprint includes calendar') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',9,'Secondo')$q$, 'PT409', 'operation namespace shared with other kinds') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000103',
  '10000000-0000-4000-8000-000000000001',8,'Secondo')$q$, 'PT409', 'stale revision conflicts even for identical name') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000104',
  '10000000-0000-4000-8000-000000000001',9,' PRIVATO ')$q$, 'PT409', 'owner name collision respects collation and trim') as check;
select pg_temp.ok(public.read_calendar_operation_receipt('30000000-0000-4000-8000-000000000104') is null,
  'failed collision has no committed receipt') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000105',
  '10000000-0000-4000-8000-000000000001',9,'Estraneo')->>'revision'='10', 'same name belonging to another owner is allowed') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',10,' ')$q$, '22023', 'empty name denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',10,repeat('a',61))$q$, '22023', 'long name denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(null,
  '10000000-0000-4000-8000-000000000001',10,'Name')$q$, '22023', 'missing operation ID denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',-1,'Name')$q$, '22023', 'negative revision denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000004',0,'Name')$q$, '42501', 'tombstone denied') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000099',0,'Name')$q$, '42501', 'missing calendar uses same denial') as check;
reset role;

-- Receipt failure after the UPDATE must roll back both name and revision.
create function pg_temp.block_rename_receipt() returns trigger language plpgsql as $$
begin raise exception 'synthetic receipt failure'; end;
$$;
create trigger synthetic_rename_receipt_failure before insert on public.operation_receipts
  for each row when (new.operation_id='30000000-0000-4000-8000-000000000120'::uuid)
  execute function pg_temp.block_rename_receipt();
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.rename_calendar('30000000-0000-4000-8000-000000000120',
  '10000000-0000-4000-8000-000000000001',10,'Should roll back')$q$, 'P0001', 'receipt insert failure rolls back RPC') as check;
select pg_temp.ok((select name='Estraneo' and revision=10 from public.calendars
  where id='10000000-0000-4000-8000-000000000001'), 'name and revision preserved on receipt failure') as check;
select pg_temp.ok(public.read_calendar_operation_receipt('30000000-0000-4000-8000-000000000120') is null, 'failed RPC has no receipt') as check;
reset role;
drop trigger synthetic_rename_receipt_failure on public.operation_receipts;
select pg_temp.expect_sqlstate($q$update public.operation_receipts set result=result || '{"name":"private"}'::jsonb
  where operation_id='30000000-0000-4000-8000-000000000100'$q$, '23514', 'receipt cannot retain calendar content') as check;
select pg_temp.ok((select octet_length(payload_hash)=32 from public.operation_receipts
  where actor_id='00000000-0000-4000-8000-000000000001' and operation_id='30000000-0000-4000-8000-000000000100'), 'server fingerprint exists') as check;
update public.calendars set revision=9007199254740991 where id='10000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',9007199254740991,'Overflow')$q$, '22003', 'revision ceiling enforced') as check;
select pg_temp.ok(public.rename_calendar(gen_random_uuid(), '10000000-0000-4000-8000-000000000001',
  9007199254740991,'Estraneo')->>'changed'='false', 'no-change allowed at revision ceiling') as check;
reset role;
update public.calendars set revision=10 where id='10000000-0000-4000-8000-000000000001';

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',10,'Editor')$q$, '42501', 'editor cannot rename') as check;
select pg_temp.ok(public.read_calendar_operation_receipt('30000000-0000-4000-8000-000000000100') is null, 'editor cannot read owner receipt') as check;
select pg_temp.direct_writes_denied('rename editor') as check;
reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',10,'Viewer')$q$, '42501', 'viewer cannot rename') as check;
reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',10,'Stranger')$q$, '42501', 'stranger cannot rename') as check;
reset role;

-- Admin changes synthetic fixture ownership to model loss of all access. No transfer RPC is introduced.
update public.calendars set owner_id='00000000-0000-4000-8000-000000000004', name='Private current name',
  revision=11, access_revision=access_revision+1 where id='10000000-0000-4000-8000-000000000001';
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is null, 'former owner loses snapshot access') as check;
select pg_temp.ok(public.read_calendar_operation_receipt('30000000-0000-4000-8000-000000000100')
  = jsonb_build_object('operationId','30000000-0000-4000-8000-000000000100', 'calendarId','10000000-0000-4000-8000-000000000001',
    'operationKind','rename-calendar','result','{"ok":true,"changed":true,"revision":8}'::jsonb), 'revoked actor gets only own historical receipt') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',7,'Rinomina')->>'revision'='8', 'revoked duplicate only acknowledges old commit') as check;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000101',
  '10000000-0000-4000-8000-000000000001',8,'Rinomina')
  = '{"ok":true,"changed":false,"revision":8}'::jsonb, 'revoked no-change replay remains historical') as check;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',11,'Forbidden')$q$, '42501', 'revoked actor cannot start a new rename') as check;
reset role;
select pg_temp.ok((select name='Private current name' and revision=11 from public.calendars
  where id='10000000-0000-4000-8000-000000000001'), 'revoked retry did not read or overwrite current name') as check;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(public.rename_calendar('30000000-0000-4000-8000-000000000100',
  '10000000-0000-4000-8000-000000000001',11,'New owner')->>'revision'='12', 'same operation ID belongs to a different actor namespace') as check;
reset role;

set local request.jwt.claims = '{"role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,'Missing identity')$q$, '42501', 'authenticated without subject denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select public.rename_calendar(gen_random_uuid(),
  '10000000-0000-4000-8000-000000000001',12,'Anonymous')$q$, '42501', 'anonymous cannot execute rename') as check;
select pg_temp.expect_sqlstate($q$select public.read_calendar_operation_receipt(gen_random_uuid())$q$, '42501', 'anonymous cannot execute receipt RPC') as check;
reset role;
