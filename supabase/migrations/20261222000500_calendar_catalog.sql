begin;

-- Scalar JSON avoids Data API row limits truncating a calendar catalog.
-- Owner profile and caller membership are read in the same statement snapshot.
create function public.read_calendar_catalog()
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id,
    'name', c.name,
    'ownerId', c.owner_id,
    'ownerDisplayName', p.display_name,
    'role', case when c.owner_id = (select auth.uid()) then 'owner' else m.role::text end,
    'revision', c.revision
  ) order by c.created_at, c.id), '[]'::jsonb)
  from public.calendars c
  left join public.profiles p on p.user_id = c.owner_id
  left join public.calendar_members m on m.calendar_id = c.id and m.user_id = (select auth.uid())
  where (select auth.uid()) is not null and c.deleted_at is null;
$$;
revoke all on function public.read_calendar_catalog() from public, anon, authenticated, service_role;
grant execute on function public.read_calendar_catalog() to authenticated;
comment on function public.read_calendar_catalog() is
  'Read-only catalog with owner identity, nullable display name, caller role and revision; RLS and column grants apply.';

commit;
