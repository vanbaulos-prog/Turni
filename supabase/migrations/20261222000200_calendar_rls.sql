begin;

-- postgres owns these helpers and bypasses RLS. Do not FORCE RLS on their tables.
-- Each helper derives the actor from auth.uid(); callers cannot supply an actor.
create function turni_private.calendar_role(calendar uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select case when c.owner_id = (select auth.uid()) then 'owner'
    else (select m.role::text from public.calendar_members m
      where m.calendar_id = c.id and m.user_id = (select auth.uid())) end
  from public.calendars c where c.id = calendar and c.deleted_at is null;
$$;
alter function turni_private.calendar_role(uuid) owner to postgres;
revoke all on function turni_private.calendar_role(uuid) from public, anon, authenticated, service_role;

create function turni_private.can_read_profile(target_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    target_user = (select auth.uid()) or exists (
      select 1 from public.calendars c
      where turni_private.calendar_role(c.id) is not null
        and (c.owner_id = target_user or exists (
          select 1 from public.calendar_members m where m.calendar_id = c.id and m.user_id = target_user
        ))
    )
  );
$$;
alter function turni_private.can_read_profile(uuid) owner to postgres;
revoke all on function turni_private.can_read_profile(uuid) from public, anon, authenticated, service_role;

grant usage on schema public, turni_private to authenticated;
grant execute on function turni_private.calendar_role(uuid), turni_private.can_read_profile(uuid) to authenticated;

create policy profiles_read on public.profiles for select to authenticated
  using (turni_private.can_read_profile(user_id));
create policy calendars_read on public.calendars for select to authenticated
  using (turni_private.calendar_role(id) is not null);
create policy members_read on public.calendar_members for select to authenticated
  using (turni_private.calendar_role(calendar_id) is not null);
create policy types_read on public.shift_types for select to authenticated
  using (turni_private.calendar_role(calendar_id) is not null);
create policy shifts_read on public.shifts for select to authenticated
  using (turni_private.calendar_role(calendar_id) is not null);
create policy invitations_owner_read on public.calendar_invitations for select to authenticated
  using (turni_private.calendar_role(calendar_id) = 'owner');
create policy receipts_actor_read on public.operation_receipts for select to authenticated
  using (actor_id = (select auth.uid()));

grant select on public.profiles, public.calendars, public.calendar_members, public.shift_types, public.shifts to authenticated;
-- Token digests and payload fingerprints are never exposed to client readers.
grant select (id, calendar_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_by, revoked_at)
  on public.calendar_invitations to authenticated;
grant select (actor_id, operation_id, operation_kind, calendar_id, result, created_at)
  on public.operation_receipts to authenticated;

commit;
