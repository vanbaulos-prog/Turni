-- Sequential SQL contract only; real concurrent connections are tested via Data API.
create temporary table create_results(label text primary key, result jsonb) on commit drop;
grant select,insert,update on create_results to authenticated;
select pg_temp.ok((select prosecdef and provolatile='v' and proconfig @> array['search_path=""']
  and proowner='postgres'::regrole from pg_proc where oid='public.create_calendar(uuid,text,jsonb)'::regprocedure),
  'creation is volatile definer with fixed path and postgres owner') as check;
select pg_temp.ok(has_function_privilege('authenticated','public.create_calendar(uuid,text,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.create_calendar(uuid,text,jsonb)','EXECUTE')
  and not has_function_privilege('service_role','public.create_calendar(uuid,text,jsonb)','EXECUTE')
  and not exists(select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a
    where p.oid='public.create_calendar(uuid,text,jsonb)'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE'),
  'creation EXECUTE excludes anonymous, service and PUBLIC') as check;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
insert into create_results values('owner',public.create_calendar('30000000-0000-4000-8000-000000000700',
  '  Créazione test  ','[{"id":"first","code":"F","description":"First","color":"#123456"},{"id":"archived","code":"A","description":"Archived","color":"#ABCDEF","archived":true}]'));
select pg_temp.ok(result - array['ok','calendarId','revision']::text[]='{}'::jsonb
  and result->'ok'='true'::jsonb and result->'revision'='0'::jsonb and result->>'calendarId' is not null,
  'creation receipt/result is minimal with initial revision zero') as check from create_results where label='owner';
select pg_temp.ok(c.owner_id=auth.uid() and c.name='Créazione test' and c.revision=0 and c.access_revision=0
  and c.created_at=c.updated_at and c.deleted_at is null
  and c.origin_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',
  'server owns calendar identity, ICS origin, owner and initial metadata') as check
  from create_results r join public.calendars c on c.id=(r.result->>'calendarId')::uuid where r.label='owner';
select pg_temp.ok((select count(*)=2 from public.shift_types where calendar_id=(result->>'calendarId')::uuid)
  and not exists(select 1 from public.shifts where calendar_id=(result->>'calendarId')::uuid)
  and not exists(select 1 from public.calendar_members where calendar_id=(result->>'calendarId')::uuid),
  'initial types are atomic, shifts empty and no implicit membership') as check from create_results where label='owner';
select pg_temp.ok(public.read_calendar_snapshot((result->>'calendarId')::uuid)->'shiftTypes'=
  '[{"id":"first","code":"F","description":"First","color":"#123456","archived":false},{"id":"archived","code":"A","description":"Archived","color":"#ABCDEF","archived":true}]'::jsonb,
  'snapshot preserves supplied type order and archived state') as check from create_results where label='owner';
select pg_temp.ok(exists(select 1 from jsonb_array_elements(public.read_calendar_catalog()) c
  where c.value->>'id'=result->>'calendarId' and c.value->>'role'='owner' and c.value->'revision'='0'::jsonb),
  'catalog read exposes the committed calendar with creator as owner') as check from create_results where label='owner';
select pg_temp.ok(public.create_calendar('30000000-0000-4000-8000-000000000700','Créazione test',
  '[{"id":"first","code":"F","description":"First","color":"#123456"},{"id":"archived","code":"A","description":"Archived","color":"#ABCDEF","archived":true}]')=result,
  'same operation and normalized name replay the historical result') as check from create_results where label='owner';
select pg_temp.ok((select count(*)=1 from public.calendars where owner_id=auth.uid() and name='Créazione test')
  and (select count(*)=1 from public.operation_receipts where actor_id=auth.uid()
    and operation_id='30000000-0000-4000-8000-000000000700'), 'replay creates no second calendar or receipt') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar('30000000-0000-4000-8000-000000000700','Different','[]')$q$,
  'PT409','operation ID cannot be rebound to another payload') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar('30000000-0000-4000-8000-000000000700','Créazione test','[]')$q$,
  'PT409','fingerprint includes initial types') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar('30000000-0000-4000-8000-000000000001','Reserved')$q$,
  'PT409','operation ID namespace is shared with other mutation kinds') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),U&'CRE\0301AZIONE TEST')$q$,
  'PT409','same owner name collision respects case and NFC collation') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(null,'Name')$q$,'22023','null operation rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),null)$q$,'22023','null name rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'   ')$q$,'22023','empty trimmed name rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),repeat('x',61))$q$,'22023','name length limit enforced') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Invalid catalog',null)$q$,'22023','SQL null catalog rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Invalid catalog','{}')$q$,'22023','catalog shape rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Invalid catalog',
  '[{"id":"a","code":"A","description":"A","color":"#123456"},{"id":"a","code":"B","description":"B","color":"#123456"}]')$q$,
  '22023','duplicate type IDs rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Invalid catalog',
  '[{"id":"a","code":" A ","description":"A","color":"#123456"},{"id":"b","code":"a","description":"B","color":"#123456"}]')$q$,
  '22023','duplicate active codes rejected') as check;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Invalid catalog',
  '[{"id":"a","code":"A","description":"A","color":"#123456","position":7}]')$q$,
  '22023','unmapped fields cannot be silently discarded') as check;
insert into create_results values('boundary',public.create_calendar('30000000-0000-4000-8000-000000000701',repeat('x',60)));
select pg_temp.ok(not exists(select 1 from public.shift_types where calendar_id=(result->>'calendarId')::uuid)
  and public.read_calendar_snapshot((result->>'calendarId')::uuid)->'shifts'='{}'::jsonb,
  'sixty-character boundary and empty default catalog accepted') as check from create_results where label='boundary';
select pg_temp.direct_writes_denied('calendar creator') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}';
set local role authenticated;
insert into create_results values('editor',public.create_calendar('30000000-0000-4000-8000-000000000700','Créazione test'));
select pg_temp.ok((select result->>'calendarId' from create_results where label='editor') <>
  (select result->>'calendarId' from create_results where label='owner'), 'same operation ID and name are scoped to actor') as check;
select pg_temp.ok(public.read_calendar_snapshot((result->>'calendarId')::uuid) is null,
  'editor of another calendar gains no access to the owners new calendar') as check from create_results where label='owner';
select pg_temp.ok(not exists(select 1 from public.operation_receipts where actor_id='00000000-0000-4000-8000-000000000001'
  and operation_id='30000000-0000-4000-8000-000000000700'), 'creator receipts remain actor-only under RLS') as check;
reset role;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
set local role authenticated;
insert into create_results values('viewer',public.create_calendar(gen_random_uuid(),'Créazione test'));
select pg_temp.ok(exists(select 1 from public.calendars where id=(result->>'calendarId')::uuid and owner_id=auth.uid()),
  'viewer of another calendar can create a separately owned calendar') as check from create_results where label='viewer';
reset role;
-- Receipt failure AFTER calendar and type insertion must roll back both.
create function pg_temp.reject_create_receipt() returns trigger language plpgsql as $$
begin raise exception 'synthetic creation receipt failure'; end $$;
create trigger synthetic_create_receipt_failure before insert on public.operation_receipts for each row
  when(new.operation_id='30000000-0000-4000-8000-000000000714'::uuid) execute function pg_temp.reject_create_receipt();
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.create_calendar('30000000-0000-4000-8000-000000000714','Rollback create',
  '[{"id":"rollback","code":"R","description":"R","color":"#123456"}]')$q$,'P0001','receipt failure rolls back creation') as check;
select pg_temp.ok(not exists(select 1 from public.calendars where owner_id=auth.uid() and name='Rollback create')
  and not exists(select 1 from public.shift_types where id='rollback')
  and not exists(select 1 from public.operation_receipts where operation_id='30000000-0000-4000-8000-000000000714'),
  'no calendar, type or receipt remains after rollback') as check;
reset role;
drop trigger synthetic_create_receipt_failure on public.operation_receipts;
set local role authenticated;
insert into create_results values('retry',public.create_calendar('30000000-0000-4000-8000-000000000714','Rollback create',
  '[{"id":"rollback","code":"R","description":"R","color":"#123456"}]'));
select pg_temp.ok(result->'revision'='0'::jsonb, 'same operation can retry after confirmed rollback') as check from create_results where label='retry';
select pg_temp.ok(public.rename_calendar(gen_random_uuid(),(result->>'calendarId')::uuid,0,'Renamed after create')->>'revision'='1',
  'creation is compatible with later revisioned writes') as check from create_results where label='retry';
select pg_temp.ok(public.create_calendar('30000000-0000-4000-8000-000000000714','Rollback create',
  '[{"id":"rollback","code":"R","description":"R","color":"#123456"}]')=result,
  'lost response replay never rewrites a subsequently renamed calendar') as check from create_results where label='retry';
reset role;
update public.calendars set deleted_at=greatest(now(),created_at) where id=(select (result->>'calendarId')::uuid from create_results where label='retry');
set local role authenticated;
select pg_temp.ok(public.create_calendar('30000000-0000-4000-8000-000000000714','Rollback create',
  '[{"id":"rollback","code":"R","description":"R","color":"#123456"}]')=result
  and public.read_calendar_snapshot((result->>'calendarId')::uuid) is null,
  'tombstone replay confirms history without exposing current calendar data') as check from create_results where label='retry';
select pg_temp.expect_sqlstate($q$insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
  values(auth.uid(),gen_random_uuid(),'create-calendar',null,decode(repeat('00',32),'hex'),'{"ok":true}')$q$,
  '42501','direct receipt fabrication stays denied') as check;
reset role;
set local request.jwt.claims='{}';
set local role authenticated;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'No session')$q$,'42501','missing user denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Anonymous')$q$,'42501','anon execute denied') as check;
reset role;
set local role service_role;
select pg_temp.expect_sqlstate($q$select public.create_calendar(gen_random_uuid(),'Administrative')$q$,'42501','service role execute denied') as check;
reset role;
select pg_temp.expect_sqlstate($q$insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
  values('00000000-0000-4000-8000-000000000001',gen_random_uuid(),'create-calendar',
    '10000000-0000-4000-8000-000000000001',decode(repeat('00',32),'hex'),
    '{"ok":true,"calendarId":"10000000-0000-4000-8000-000000000001","revision":1}')$q$,
  '23514','even privileged fixture cannot insert a nonzero creation receipt revision') as check;
select pg_temp.expect_sqlstate($q$insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
  values('00000000-0000-4000-8000-000000000001',gen_random_uuid(),'create-calendar',
    '10000000-0000-4000-8000-000000000001',decode(repeat('00',32),'hex'),
    '{"ok":true,"calendarId":"10000000-0000-4000-8000-000000000002","revision":0}')$q$,
  '23514','creation receipt identity must match its calendar foreign key') as check;
select pg_temp.expect_sqlstate($q$insert into public.operation_receipts(actor_id,operation_id,operation_kind,calendar_id,payload_hash,result)
  values('00000000-0000-4000-8000-000000000001',gen_random_uuid(),'create-calendar',
    '10000000-0000-4000-8000-000000000001',decode(repeat('00',32),'hex'),
    '{"ok":true,"calendarId":null,"revision":0}')$q$,
  '23514','JSON null calendar identity cannot bypass the receipt check') as check;
