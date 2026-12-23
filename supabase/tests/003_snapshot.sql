select pg_temp.ok((select not prosecdef and proconfig @> array['search_path=""']
  from pg_proc where oid = 'public.read_calendar_snapshot(uuid)'::regprocedure), 'snapshot uses invoker and fixed path') as check;
insert into public.calendars(id, owner_id, name) values
  ('10000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'Empty');
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->>'revision' = '7', 'snapshot revision preserved') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>>'{calendar,originId}'
  = '20000000-0000-4000-8000-000000000001', 'snapshot origin preserved') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>>'{calendar,createdAt}'
  = '2026-12-01T00:00:00.000Z', 'timestamps compatible with JSON backup') as check;
select pg_temp.ok(jsonb_array_length(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->'shiftTypes') = 3,
  'snapshot includes archived types') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>>'{shiftTypes,0,id}' = 'N-old',
  'type position preserved') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>>'{shifts,2026-12-31,0,id}' = 'morning',
  'shift position preserved') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>>'{shifts,2026-12-31,1,endDate}' = '2027-01-01',
  'night end date preserved') as check;
select pg_temp.ok(not (public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>'{shifts,2026-12-31,0}' ? 'endDate'),
  'same-day timed entry omits endDate') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')#>'{shifts,2026-12-30,0}'
  = '{"id":"day","typeId":"N-old","kind":"all-day"}'::jsonb, 'all-day shape preserved') as check;
select pg_temp.ok(not (public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')->'calendar' ? 'owner_id'),
  'snapshot omits internal ownership fields') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000003') is null, 'snapshot hides foreign calendar') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000004') is null, 'snapshot hides tombstone') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000099') is null, 'snapshot returns null for missing calendar') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000005')->'shifts' = '{}'::jsonb,
  'empty calendar returns shifts object') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000005')->'shiftTypes' = '[]'::jsonb,
  'empty calendar returns types array') as check;
reset role;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is not null, 'editor snapshot allowed') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000002') is null, 'editor private snapshot denied') as check;
reset role;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is not null, 'viewer snapshot allowed') as check;
reset role;

-- A hostile search_path cannot replace the tables used by privileged helpers.
create temporary table calendars(id uuid, owner_id uuid, deleted_at timestamptz);
create temporary table calendar_members(calendar_id uuid, user_id uuid, role text);
insert into pg_temp.calendars values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', null);
set local search_path = pg_temp, public, turni_private;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000004"}';
set local role authenticated;
select pg_temp.ok(turni_private.calendar_role('10000000-0000-4000-8000-000000000001') is null, 'search path cannot spoof ownership') as check;
select pg_temp.ok(not turni_private.can_read_profile('00000000-0000-4000-8000-000000000001'), 'search path cannot spoof shared profile access') as check;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is null, 'stranger snapshot denied with hostile path') as check;
reset role;

set local request.jwt.claims = '{}';
set local role authenticated;
select pg_temp.ok(public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001') is null, 'missing subject snapshot denied') as check;
reset role;
set local role anon;
select pg_temp.expect_sqlstate($q$select public.read_calendar_snapshot('10000000-0000-4000-8000-000000000001')$q$,
  '42501', 'anonymous cannot execute snapshot RPC') as check;
reset role;
