-- Synthetic identities. Every test runs in a transaction rolled back by the runner.
set local request.jwt.claim.sub = '';
set local request.jwt.claims = '{}';
insert into auth.users(id, email) values
  ('00000000-0000-4000-8000-000000000001', 'owner@test.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'editor@test.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'viewer@test.invalid'),
  ('00000000-0000-4000-8000-000000000004', 'stranger@test.invalid');
insert into public.profiles(user_id, display_name) values
  ('00000000-0000-4000-8000-000000000001', 'Owner'),
  ('00000000-0000-4000-8000-000000000002', 'Editor'),
  ('00000000-0000-4000-8000-000000000003', 'Viewer'),
  ('00000000-0000-4000-8000-000000000004', 'Stranger');
insert into public.calendars(id, owner_id, name, origin_id, revision, created_at, updated_at, deleted_at) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Condiviso',
    '20000000-0000-4000-8000-000000000001', 7, '2026-12-01Z', '2026-12-01Z', null),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Privato',
    '20000000-0000-4000-8000-000000000002', 0, '2026-12-01Z', '2026-12-01Z', null),
  ('10000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', 'Estraneo',
    '20000000-0000-4000-8000-000000000003', 0, '2026-12-01Z', '2026-12-01Z', null),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'Eliminato',
    '20000000-0000-4000-8000-000000000004', 0, '2026-12-01Z', '2026-12-01Z', '2026-12-02Z');
insert into public.calendar_members(calendar_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'editor'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'viewer'),
  ('10000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', 'editor');
insert into public.shift_types(calendar_id, id, code, description, color, archived, position) values
  ('10000000-0000-4000-8000-000000000001', 'N', 'N', 'Notte', '#123456', false, 1),
  ('10000000-0000-4000-8000-000000000001', 'N-old', 'N', 'Notte storica', '#654321', true, 0),
  ('10000000-0000-4000-8000-000000000001', 'M', 'M', 'Mattina', '#ABCDEF', false, 2),
  ('10000000-0000-4000-8000-000000000002', 'N', 'N', 'Privato', '#123456', false, 0),
  ('10000000-0000-4000-8000-000000000003', 'N', 'N', 'Estraneo', '#123456', false, 0),
  ('10000000-0000-4000-8000-000000000004', 'N', 'N', 'Eliminato', '#123456', false, 0);
insert into public.shifts(calendar_id, id, day, kind, type_id, start_time, end_time, end_day, position) values
  ('10000000-0000-4000-8000-000000000001', 'night', '2026-12-31', 'timed', 'N', '22:00', '06:00', '2027-01-01', 2),
  ('10000000-0000-4000-8000-000000000001', 'morning', '2026-12-31', 'timed', 'M', '08:00', '12:00', '2026-12-31', 0),
  ('10000000-0000-4000-8000-000000000001', 'day', '2026-12-30', 'all-day', 'N-old', null, null, null, 0),
  ('10000000-0000-4000-8000-000000000002', 'private', '2026-12-31', 'all-day', 'N', null, null, null, 0),
  ('10000000-0000-4000-8000-000000000003', 'foreign', '2026-12-31', 'all-day', 'N', null, null, null, 0),
  ('10000000-0000-4000-8000-000000000004', 'deleted', '2026-12-31', 'all-day', 'N', null, null, null, 0);
insert into public.calendar_invitations(calendar_id, email, role, token_hash, invited_by, created_at, expires_at) values
  ('10000000-0000-4000-8000-000000000001', 'pending@test.invalid', 'viewer', decode(repeat('01', 32), 'hex'),
    '00000000-0000-4000-8000-000000000001', '2026-12-01Z', '2027-01-01Z'),
  ('10000000-0000-4000-8000-000000000002', 'private@test.invalid', 'editor', decode(repeat('02', 32), 'hex'),
    '00000000-0000-4000-8000-000000000001', '2026-12-01Z', '2027-01-01Z'),
  ('10000000-0000-4000-8000-000000000003', 'foreign@test.invalid', 'editor', decode(repeat('03', 32), 'hex'),
    '00000000-0000-4000-8000-000000000004', '2026-12-01Z', '2027-01-01Z');
insert into public.operation_receipts(actor_id, operation_id, operation_kind, calendar_id, payload_hash, result)
-- Generic reserved ID for RLS/cross-kind tests, not a fabricated create receipt.
select id, '30000000-0000-4000-8000-000000000001', 'change-members', null,
  decode(repeat('04', 32), 'hex'), '{"ok":true}'::jsonb from auth.users
where email like '%@test.invalid';
