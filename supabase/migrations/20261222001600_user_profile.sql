-- Own profile RPCs. Existing shared profile column grants and row policy stay intact.
begin;
create table turni_private.profile_details (
  user_id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null check (turni_private.trim_js(first_name) <> ''),
  last_name text not null check (turni_private.trim_js(last_name) <> '')
);
alter table turni_private.profile_details enable row level security;
revoke all on turni_private.profile_details from public, anon, authenticated, service_role;

create function public.read_my_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  account jsonb;
  details turni_private.profile_details%rowtype;
  label text;
begin
  if actor is null then raise exception using errcode='42501', message='session-required'; end if;
  select to_jsonb(u) into account from auth.users u where u.id=actor;
  if account is null or account->>'email_confirmed_at' is null then
    raise exception using errcode='42501', message='verified-account-required';
  end if;
  select * into details from turni_private.profile_details where user_id=actor;
  select display_name into label from public.profiles where user_id=actor;
  return jsonb_build_object('user_id',actor,'display_name',label,
    'first_name',details.first_name,'last_name',details.last_name,
    'complete',details.user_id is not null and nullif(label,'') is not null,
    -- Staged Auth data is private draft data, never a public label.
    'registration',case when details.user_id is null then jsonb_build_object(
      'first_name',case when jsonb_typeof(account#>'{raw_user_meta_data,turni_profile,first_name}')='string'
        then account#>>'{raw_user_meta_data,turni_profile,first_name}' end,
      'last_name',case when jsonb_typeof(account#>'{raw_user_meta_data,turni_profile,last_name}')='string'
        then account#>>'{raw_user_meta_data,turni_profile,last_name}' end,
      'display_name',case when jsonb_typeof(account#>'{raw_user_meta_data,turni_profile,display_name}')='string'
        then account#>>'{raw_user_meta_data,turni_profile,display_name}' end) else null end);
end;
$$;

create function public.complete_my_profile(p_first_name text,p_last_name text,p_display_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); value text;
begin
  -- Also verifies the Auth account against the database, not client metadata/JWT claims.
  perform public.read_my_profile();
  foreach value in array array[p_first_name,p_last_name,p_display_name] loop
    if value is null or value='' or value<>turni_private.trim_js(value) or value ~ '[[:cntrl:]]' then
      raise exception using errcode='22023', message='invalid-profile';
    end if;
  end loop;
  if char_length(p_display_name)>100 then raise exception using errcode='22023', message='invalid-profile'; end if;
  insert into turni_private.profile_details(user_id,first_name,last_name)
    values(actor,p_first_name,p_last_name)
    on conflict(user_id) do update set first_name=excluded.first_name,last_name=excluded.last_name;
  insert into public.profiles(user_id,display_name) values(actor,p_display_name)
    on conflict(user_id) do update set display_name=excluded.display_name,updated_at=now();
  return public.read_my_profile();
end;
$$;
alter function public.read_my_profile() owner to postgres;
alter function public.complete_my_profile(text,text,text) owner to postgres;
revoke all on function public.read_my_profile(),public.complete_my_profile(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.read_my_profile(),public.complete_my_profile(text,text,text) to authenticated;
-- Fail rather than broadening inherited access to private profile data.
do $$ declare role_name text; begin
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(role_name,'turni_private.profile_details','SELECT,INSERT,UPDATE,DELETE') then
      raise exception 'Unexpected effective privileges on private profiles';
    end if;
  end loop;
end; $$;
commit;
