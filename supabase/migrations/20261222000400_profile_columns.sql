-- Shared profiles expose identifiers and display names only. Row visibility stays in RLS.
begin;

revoke select on table public.profiles from public, anon, authenticated, service_role;

-- Table-level REVOKE does not remove independent column grants.
do $$
declare
  columns_list text;
begin
  select string_agg(format('%I', attname), ', ' order by attnum) into columns_list
    from pg_attribute where attrelid = 'public.profiles'::regclass and attnum > 0 and not attisdropped;
  execute format('revoke select (%s) on table public.profiles from public, anon, authenticated, service_role', columns_list);
end;
$$;

grant select (user_id, display_name) on table public.profiles to authenticated;

-- Check effective access, including inherited privileges and PUBLIC.
-- An unexpected parent-role grant aborts this migration instead of changing shared roles.
do $$
declare
  application_role text;
  column_record record;
  expected_access boolean;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass) then
    raise exception 'RLS must remain enabled on public.profiles';
  end if;
  foreach application_role in array array['authenticated', 'anon', 'service_role'] loop
    if has_table_privilege(application_role, 'public.profiles', 'SELECT') then
      raise exception 'Unexpected effective SELECT on public.profiles for role % (table-level or inherited)', application_role;
    end if;
    for column_record in select attnum, attname from pg_attribute
      where attrelid = 'public.profiles'::regclass and attnum > 0 and not attisdropped loop
      expected_access := application_role = 'authenticated' and column_record.attname in ('user_id', 'display_name');
      if has_column_privilege(application_role, 'public.profiles', column_record.attnum, 'SELECT') <> expected_access then
        raise exception 'Unexpected effective SELECT on profile column % for role % (including inherited grants)',
          column_record.attname, application_role;
      end if;
    end loop;
  end loop;
  if exists (
    select 1 from pg_class c cross join lateral aclexplode(c.relacl) a
    where c.oid = 'public.profiles'::regclass and a.grantee = 0 and a.privilege_type = 'SELECT'
    union all
    select 1 from pg_attribute t cross join lateral aclexplode(t.attacl) a
    where t.attrelid = 'public.profiles'::regclass and a.grantee = 0 and a.privilege_type = 'SELECT'
  ) then
    raise exception 'PUBLIC must have no SELECT on profiles or its columns';
  end if;
end;
$$;

commit;
