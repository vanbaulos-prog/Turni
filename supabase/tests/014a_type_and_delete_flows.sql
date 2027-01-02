-- Existing RPC 014, no new migration. Scratch transaction is rolled back by runner.
create temporary table flow_payload(types jsonb,shifts jsonb) on commit drop;
insert into public.shifts(calendar_id,id,day,kind,type_id,"position") values
 ('10000000-0000-4000-8000-000000000001','unchanged-overlap','2026-12-31','all-day','M',3);
insert into flow_payload select s->'shiftTypes',s->'shifts' from (select public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') s) q;
grant select on flow_payload to authenticated;
update flow_payload set types=types||'[ {"id":"unused","code":"U","description":"Unused","color":"#123456","archived":false} ]'::jsonb;
set local request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}';
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000014001','10000000-0000-4000-8000-000000000001',7,
 (select types from flow_payload),(select shifts from flow_payload))->>'revision'='8','create unused type preserves historical overlapping intervals') as check;
reset role;
update flow_payload set types=(select jsonb_agg(case when t->>'id'='N' then t||'{"archived":true}'::jsonb else t end order by ord)
 from jsonb_array_elements(types) with ordinality q(t,ord))||'[{"id":"N-v2","code":"N","description":"New version","color":"#abcdef","archived":false}]'::jsonb;
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000014002','10000000-0000-4000-8000-000000000001',8,
 (select types from flow_payload),(select shifts from flow_payload))->>'revision'='9','version archives used N and appends active N-v2') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->'shifts'->'2026-12-31' @> '[{"id":"night","typeId":"N"}]'::jsonb,'night retains historical type identity') as check;
select pg_temp.expect_sqlstate($q$select public.save_calendar_snapshot('30000000-0000-4000-8000-000000014003','10000000-0000-4000-8000-000000000001',9,
 (select jsonb_agg(case when t->>'id'='N' then t||'{"description":"Destroy"}'::jsonb else t end) from flow_payload,jsonb_array_elements(types) t),
 (select shifts from flow_payload))$q$,'22023','used historic content cannot change') as check;
select pg_temp.ok((public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->>'revision')='9','rejected type mutation rolls back revision') as check;
reset role;
update flow_payload set types=(select jsonb_agg(case when t->>'id'='N-v2' then t||'{"archived":true}'::jsonb else t end order by ord)
 from jsonb_array_elements(types) with ordinality q(t,ord));
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000014004','10000000-0000-4000-8000-000000000001',9,
 (select types from flow_payload),(select shifts from flow_payload))->>'revision'='10','archive flag only') as check;
reset role;
update flow_payload set types=(select jsonb_agg(case when t->>'id'='N' then t||'{"archived":false}'::jsonb else t end order by ord)
 from jsonb_array_elements(types) with ordinality q(t,ord));
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000014005','10000000-0000-4000-8000-000000000001',10,
 (select types from flow_payload),(select shifts from flow_payload))->>'revision'='11','reactivate when code is free') as check;
reset role;
update flow_payload set types=(select jsonb_agg(t order by ord) from jsonb_array_elements(types) with ordinality q(t,ord) where t->>'id'<>'unused'),
 shifts=jsonb_set(shifts,'{2026-12-31}',(select jsonb_agg(e order by ord) from jsonb_array_elements(shifts->'2026-12-31') with ordinality q(e,ord) where e->>'id'<>'night'));
set local role authenticated;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000014006','10000000-0000-4000-8000-000000000001',11,
 (select types from flow_payload),(select shifts from flow_payload))->>'revision'='12','delete unused type and precise shift ID; compaction does not revalidate unchanged overlaps') as check;
select pg_temp.ok(not (public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->'shifts'->'2026-12-31' @> '[{"id":"night"}]'::jsonb)
 and public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->'shifts'->'2026-12-31' @> '[{"id":"morning"},{"id":"unchanged-overlap"}]'::jsonb,'unrelated IDs remain intact') as check;
select pg_temp.ok(public.save_calendar_snapshot('30000000-0000-4000-8000-000000014006','10000000-0000-4000-8000-000000000001',11,
 (select types from flow_payload),(select shifts from flow_payload))->>'revision'='12','response loss replay increments only once') as check;
select pg_temp.direct_writes_denied('type and deletion RPC client') as check;
