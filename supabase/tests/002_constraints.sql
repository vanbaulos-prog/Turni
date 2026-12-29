select pg_temp.expect_sqlstate($q$insert into public.calendar_members(calendar_id, user_id, role)
  values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'owner')$q$,
  '22P02', 'owner cannot be represented as membership role') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendar_members(calendar_id, user_id, role)
  values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'viewer')$q$,
  '23505', 'one membership per user and calendar') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name)
  values ('00000000-0000-4000-8000-000000000099', 'Unknown')$q$, '23503', 'calendar requires existing Auth user') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name)
  values ('00000000-0000-4000-8000-000000000001', 'CONDIVISO')$q$, '23505', 'case-insensitive owner catalog names') as check;
insert into public.calendars(owner_id, name) values ('00000000-0000-4000-8000-000000000004', 'Condiviso');
select pg_temp.ok((select count(*) = 2 from public.calendars where name = 'Condiviso'), 'different owners can share calendar name') as check;
insert into public.calendars(owner_id, name) values
  ('00000000-0000-4000-8000-000000000001', 'Caffè'),
  ('00000000-0000-4000-8000-000000000001', 'cafe'),
  ('00000000-0000-4000-8000-000000000001', 'café');
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name)
  values ('00000000-0000-4000-8000-000000000001', U&'CAFFE\0300')$q$, '23505', 'canonical Unicode duplicate rejected') as check;
select pg_temp.ok((select count(*) = 2 from public.calendars where name in ('cafe', 'café')), 'accents distinguish names') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name)
  values ('00000000-0000-4000-8000-000000000001', U&'\00A0Name\FEFF')$q$, '23514', 'JS whitespace must be trimmed') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name)
  values ('00000000-0000-4000-8000-000000000001', repeat('😀', 61))$q$, '23514', 'name limited to 60 Unicode code points') as check;
insert into public.calendars(owner_id, name) values ('00000000-0000-4000-8000-000000000001', repeat('😀', 60));
select pg_temp.ok((select count(*) = 1 from public.calendars where name = repeat('😀', 60)), '60 supplementary code points accepted') as check;
select pg_temp.expect_sqlstate($q$update public.calendars set revision = -1$q$, '23514', 'negative revision rejected') as check;
select pg_temp.expect_sqlstate($q$update public.calendars set revision = 9007199254740992$q$, '23514', 'unsafe JS revision rejected') as check;
select pg_temp.expect_sqlstate($q$update public.calendars set access_revision = -1$q$, '23514', 'negative access revision rejected') as check;
select pg_temp.expect_sqlstate($q$update public.calendars set access_revision = 9007199254740992$q$, '23514', 'unsafe access revision rejected') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendars(owner_id, name, origin_id)
  values ('00000000-0000-4000-8000-000000000001', 'Duplicate origin', '20000000-0000-4000-8000-000000000001')$q$,
  '23505', 'origin unique inside live owner catalog') as check;
select pg_temp.expect_sqlstate($q$update public.calendars set origin_id = '00000000-0000-0000-0000-000000000000'$q$,
  '23514', 'origin uses UUID v4 backup contract') as check;
select pg_temp.expect_sqlstate($q$update public.calendars set updated_at = created_at - interval '1 second'$q$,
  '23514', 'metadata timestamp order') as check;

select pg_temp.expect_sqlstate($q$insert into public.shift_types(calendar_id, id, code, description, color)
  values ('10000000-0000-4000-8000-000000000001', 'duplicate', U&'\00A0m\FEFF', 'Morning', '#123456')$q$,
  '23505', 'active code normalizes JS trim and lowercase') as check;
select pg_temp.expect_sqlstate($q$update public.shift_types set archived = false where id = 'N-old'$q$,
  '23505', 'reactivation rejects existing active code') as check;
select pg_temp.expect_sqlstate($q$update public.shift_types set color = 'red'$q$, '23514', 'color requires six hex digits') as check;
select pg_temp.expect_sqlstate($q$update public.shift_types set code = U&'\2000'$q$, '23514', 'empty trimmed type code rejected') as check;
select pg_temp.expect_sqlstate($q$update public.shift_types set description = ''$q$, '23514', 'empty description rejected') as check;
select pg_temp.expect_sqlstate($q$delete from public.shift_types where calendar_id = '10000000-0000-4000-8000-000000000001'
  and id = 'N-old'$q$, '23503,23001', 'historical type protected while referenced') as check;
select pg_temp.expect_sqlstate($q$insert into public.shifts(calendar_id, id, day, kind, type_id)
  values ('10000000-0000-4000-8000-000000000002', 'cross', '2026-12-01', 'all-day', 'M')$q$,
  '23503', 'type reference stays inside the same calendar') as check;
select pg_temp.expect_sqlstate($q$insert into public.shifts(calendar_id, id, day, kind, type_id)
  values ('10000000-0000-4000-8000-000000000001', 'night', '2026-12-02', 'all-day', 'N')$q$,
  '23505', 'shift ID unique across days of one calendar') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set start_time = '08:00' where id = 'day'$q$,
  '23514', 'all-day entry cannot include times') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set end_day = null where id = 'night'$q$,
  '23514', 'timed entry requires end day') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set end_time = start_time, end_day = day where id = 'night'$q$,
  '23514', 'zero duration rejected') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set end_time = start_time, end_day = day + 1 where id = 'night'$q$,
  '23514', '24 hour duration rejected') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set end_day = day where id = 'night'$q$,
  '23514', 'night must roll into the next day') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set start_time = '24:00' where id = 'night'$q$,
  '23514', '24:00 excluded from canonical time') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set end_time = '06:00:01' where id = 'night'$q$,
  '23514', 'seconds excluded from minute time contract') as check;
select pg_temp.expect_sqlstate($q$update public.shifts set day = date 'infinity'$q$,
  '23514', 'non-finite civil date rejected') as check;
select pg_temp.ok((select end_day = date '2027-01-01' from public.shifts where id = 'night'), 'valid night crosses year boundary') as check;

select pg_temp.expect_sqlstate($q$update public.calendar_invitations set token_hash = decode('01', 'hex')$q$,
  '23514', 'invite digest length enforced') as check;
select pg_temp.expect_sqlstate($q$update public.calendar_invitations set expires_at = created_at$q$,
  '23514', 'invitation must have positive validity') as check;
select pg_temp.expect_sqlstate($q$update public.calendar_invitations set accepted_at = created_at$q$,
  '23514', 'accepted invitation requires accepting user') as check;
select pg_temp.expect_sqlstate($q$update public.calendar_invitations set accepted_at = expires_at + interval '1 second',
  accepted_by = '00000000-0000-4000-8000-000000000003'$q$,
  '23514', 'acceptance after expiration rejected') as check;
select pg_temp.expect_sqlstate($q$update public.calendar_invitations set accepted_at = expires_at,
  accepted_by = '00000000-0000-4000-8000-000000000003'$q$,
  '23514', 'acceptance at exact expiration rejected') as check;
select pg_temp.expect_sqlstate($q$insert into public.calendar_invitations(calendar_id, email, role, token_hash, invited_by, created_at, expires_at)
  values ('10000000-0000-4000-8000-000000000001', 'PENDING@test.invalid', 'editor', decode(repeat('05',32),'hex'),
    '00000000-0000-4000-8000-000000000001', '2026-12-01Z', '2027-01-01Z')$q$,
  '23505', 'pending invitation email uniqueness') as check;
select pg_temp.expect_sqlstate($q$update public.operation_receipts set payload_hash = decode('01','hex')$q$,
  '23514', 'payload fingerprint length enforced') as check;
select pg_temp.expect_sqlstate($q$update public.operation_receipts set result = '[]'::jsonb$q$,
  '23514', 'receipt requires result object') as check;
select pg_temp.expect_sqlstate($q$insert into public.operation_receipts select * from public.operation_receipts$q$,
  '23505', 'one receipt per actor and operation') as check;
select pg_temp.ok((select count(*) = 4 from public.operation_receipts), 'same operation UUID allowed for different actors') as check;

select pg_temp.expect_sqlstate($q$delete from auth.users where id = '00000000-0000-4000-8000-000000000001'$q$,
  '23503,23001', 'owner account deletion requires explicit calendar handling') as check;
select pg_temp.ok((select count(*) = 1 from public.profiles where user_id = '00000000-0000-4000-8000-000000000001'),
  'failed account deletion rolls back profile cascade') as check;
insert into public.operation_receipts(actor_id, operation_id, operation_kind, calendar_id, payload_hash, result)
values ('00000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 'save-calendar',
  '10000000-0000-4000-8000-000000000001', decode(repeat('06',32),'hex'), '{"ok":true,"revision":1}');
select pg_temp.expect_sqlstate($q$delete from public.calendars where id = '10000000-0000-4000-8000-000000000001'$q$,
  '23503,23001', 'receipt prevents unplanned calendar purge') as check;
delete from public.operation_receipts where operation_id = '30000000-0000-4000-8000-000000000002';
delete from public.calendars where id = '10000000-0000-4000-8000-000000000001';
select pg_temp.ok((select count(*) = 0 from public.shift_types where calendar_id = '10000000-0000-4000-8000-000000000001'),
  'approved calendar purge cascades types') as check;
select pg_temp.ok((select count(*) = 0 from public.shifts where calendar_id = '10000000-0000-4000-8000-000000000001'),
  'approved calendar purge cascades shifts') as check;
select pg_temp.ok((select count(*) = 0 from public.calendar_members where calendar_id = '10000000-0000-4000-8000-000000000001'),
  'approved calendar purge cascades memberships') as check;
select pg_temp.ok((select count(id) = 0 from public.calendar_invitations where calendar_id = '10000000-0000-4000-8000-000000000001'),
  'approved calendar purge cascades invitations') as check;
delete from auth.users where id = '00000000-0000-4000-8000-000000000003';
select pg_temp.ok((select count(*) = 0 from public.profiles where user_id = '00000000-0000-4000-8000-000000000003'),
  'nonowner account deletion removes profile') as check;
select pg_temp.ok((select count(*) = 0 from public.operation_receipts where actor_id = '00000000-0000-4000-8000-000000000003'),
  'nonowner account deletion removes own receipts') as check;
