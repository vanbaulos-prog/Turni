-- LOCAL SCRATCH ENGINE ONLY. Never apply this file to a Supabase project.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
alter table auth.users add column email_confirmed_at timestamptz;
alter table auth.users add column raw_user_meta_data jsonb not null default '{}'::jsonb;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid;
$$;
revoke all on auth.users from public, anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
