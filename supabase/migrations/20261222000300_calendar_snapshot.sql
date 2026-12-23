begin;

-- One statement snapshot, with invoker permissions and RLS on every source table.
create function public.read_calendar_snapshot(calendar uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'calendar', jsonb_build_object(
      'id', c.id, 'originId', c.origin_id, 'name', c.name, 'revision', c.revision,
      'createdAt', to_char(c.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'updatedAt', to_char(c.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    ),
    'revision', c.revision,
    'shiftTypes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'code', t.code, 'description', t.description, 'color', t.color, 'archived', t.archived
      ) order by t.position, t.id collate "C")
      from public.shift_types t where t.calendar_id = c.id
    ), '[]'::jsonb),
    'shifts', coalesce((
      select jsonb_object_agg(days.day::text, days.entries) from (
        select s.day, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'id', s.id, 'typeId', s.type_id, 'kind', s.kind,
          'startTime', to_char(s.start_time, 'HH24:MI'),
          'endTime', to_char(s.end_time, 'HH24:MI'),
          'endDate', case when s.end_day <> s.day then s.end_day::text end
        )) order by s.position, s.id collate "C") as entries
        from public.shifts s where s.calendar_id = c.id group by s.day
      ) days
    ), '{}'::jsonb)
  ) from public.calendars c where c.id = calendar;
$$;
revoke all on function public.read_calendar_snapshot(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_calendar_snapshot(uuid) to authenticated;

comment on function public.read_calendar_snapshot(uuid) is
  'Step 2 read contract. Returns NULL when absent or inaccessible. No application client is connected yet.';

commit;
