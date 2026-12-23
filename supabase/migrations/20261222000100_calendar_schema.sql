-- Step 2. Run as postgres against a new Supabase project with Auth already installed.
-- Client writes remain closed until the transactional APIs of step 4 exist.
begin;

do $$
begin
  if current_user <> 'postgres' then
    raise exception 'TURNI migrations must run as postgres';
  end if;
  if to_regclass('auth.users') is null or to_regprocedure('auth.uid()') is null then
    raise exception 'Supabase Auth prerequisites are missing';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_roles where rolname = 'anon')
     or not exists (select 1 from pg_roles where rolname = 'service_role') then
    raise exception 'Supabase API roles are missing';
  end if;
end;
$$;

create schema turni_private authorization postgres;
revoke all on schema turni_private from public, anon, authenticated, service_role;
revoke create on schema public from public, anon, authenticated, service_role;

-- Candidate for the existing Intl.Collator('en', { usage: 'search', sensitivity: 'accent' }).
-- The deployment's ICU must pass the comparison fixtures before the client is connected.
create collation turni_private.calendar_names (
  provider = icu, locale = 'en-u-co-search-ks-level2', deterministic = false
);
create collation turni_private.unicode_case (
  provider = icu, locale = 'und', deterministic = true
);

create function turni_private.trim_js(value text)
returns text language sql immutable strict security invoker set search_path = ''
as $$
  select pg_catalog.btrim(value,
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
$$;
revoke all on function turni_private.trim_js(text) from public, anon, authenticated, service_role;

create type public.calendar_member_role as enum ('editor', 'viewer');
create type public.shift_kind as enum ('all-day', 'timed');

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(turni_private.trim_js(display_name)) between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (isfinite(created_at) and isfinite(updated_at) and updated_at >= created_at)
);

create table public.calendars (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  name text not null check (name = turni_private.trim_js(name) and char_length(name) between 1 and 60),
  name_key text collate turni_private.calendar_names
    generated always as (normalize(turni_private.trim_js(name), NFC)) stored,
  origin_id uuid not null default gen_random_uuid()
    check (origin_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  revision bigint not null default 0 check (revision between 0 and 9007199254740991),
  access_revision bigint not null default 0 check (access_revision between 0 and 9007199254740991),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (isfinite(created_at) and isfinite(updated_at) and updated_at >= created_at),
  check (deleted_at is null or (isfinite(deleted_at) and deleted_at >= created_at))
);
create unique index calendars_owner_name_active on public.calendars(owner_id, name_key) where deleted_at is null;
create unique index calendars_owner_origin_active on public.calendars(owner_id, origin_id) where deleted_at is null;

create table public.calendar_members (
  calendar_id uuid not null references public.calendars(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.calendar_member_role not null,
  created_at timestamptz not null default now() check (isfinite(created_at)),
  primary key (calendar_id, user_id)
);
create index calendar_members_user on public.calendar_members(user_id, calendar_id);

create table public.shift_types (
  calendar_id uuid not null references public.calendars(id) on delete cascade,
  id text not null check (turni_private.trim_js(id) <> ''),
  code text not null check (turni_private.trim_js(code) <> ''),
  code_key text generated always as
    (lower(turni_private.trim_js(code) collate turni_private.unicode_case)) stored,
  description text not null check (turni_private.trim_js(description) <> ''),
  color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived boolean not null default false,
  position integer not null default 0 check (position >= 0),
  primary key (calendar_id, id)
);
create unique index shift_types_active_code on public.shift_types(calendar_id, code_key) where not archived;

create table public.shifts (
  calendar_id uuid not null references public.calendars(id) on delete cascade,
  id text not null check (turni_private.trim_js(id) <> ''),
  day date not null check (day between date '0001-01-01' and date '9999-12-31'),
  kind public.shift_kind not null,
  type_id text not null,
  start_time time without time zone,
  end_time time without time zone,
  end_day date,
  position integer not null default 0 check (position >= 0),
  primary key (calendar_id, id),
  foreign key (calendar_id, type_id) references public.shift_types(calendar_id, id) on delete restrict,
  constraint shifts_interval check (
    (kind = 'all-day' and start_time is null and end_time is null and end_day is null)
    or (kind = 'timed' and start_time is not null and end_time is not null and end_day is not null
      and start_time < time '24:00' and end_time < time '24:00'
      and extract(second from start_time) = 0 and extract(second from end_time) = 0
      and end_day between day and day + 1
      and end_day <= date '9999-12-31'
      and end_day + end_time > day + start_time
      and (end_day + end_time) - (day + start_time) < interval '24 hours')
  )
);
create index shifts_calendar_day on public.shifts(calendar_id, day, position, id);
create index shifts_type_reference on public.shifts(calendar_id, type_id);

create table public.calendar_invitations (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars(id) on delete cascade,
  email text not null check (email = turni_private.trim_js(email) and position('@' in email) > 1),
  email_key text generated always as (lower(email collate turni_private.unicode_case)) stored,
  role public.calendar_member_role not null,
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now() check (isfinite(created_at)),
  expires_at timestamptz not null check (isfinite(expires_at) and expires_at > created_at),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  check ((accepted_at is null) = (accepted_by is null)),
  check (accepted_at is null or (isfinite(accepted_at) and accepted_at >= created_at and accepted_at < expires_at)),
  check (revoked_at is null or (isfinite(revoked_at) and revoked_at >= created_at)),
  check (accepted_at is null or revoked_at is null)
);
create unique index invitations_pending_email on public.calendar_invitations(calendar_id, email_key)
  where accepted_at is null and revoked_at is null;
create index invitations_inviter on public.calendar_invitations(invited_by);
create index invitations_acceptor on public.calendar_invitations(accepted_by);

create table public.operation_receipts (
  actor_id uuid not null references auth.users(id) on delete cascade,
  operation_id uuid not null,
  operation_kind text not null check (operation_kind in
    ('create-calendar', 'rename-calendar', 'delete-calendar', 'save-calendar', 'import-calendars', 'change-members')),
  calendar_id uuid references public.calendars(id) on delete restrict,
  payload_hash bytea not null check (octet_length(payload_hash) = 32),
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  created_at timestamptz not null default now() check (isfinite(created_at)),
  primary key (actor_id, operation_id)
);
create index receipts_calendar on public.operation_receipts(calendar_id);

-- Supabase default grants must not expose new tables between migrations.
revoke all on table public.profiles, public.calendars, public.calendar_members,
  public.shift_types, public.shifts, public.calendar_invitations, public.operation_receipts
  from public, anon, authenticated, service_role;
alter table public.profiles enable row level security;
alter table public.calendars enable row level security;
alter table public.calendar_members enable row level security;
alter table public.shift_types enable row level security;
alter table public.shifts enable row level security;
alter table public.calendar_invitations enable row level security;
alter table public.operation_receipts enable row level security;

comment on column public.calendars.owner_id is 'Authoritative owner. Owner is not a member role.';
comment on column public.calendars.revision is 'Optimistic snapshot revision. Incremented by the step 4 transactional API.';
comment on column public.calendars.access_revision is 'Membership revision. Incremented under the same calendar lock by the future API.';
comment on table public.operation_receipts is 'Minimal committed results. Future RPC writes receipt and mutation in one transaction.';
comment on table public.shifts is 'Civil local dates/times. Overlap checks and type-version mutations belong to step 4.';

commit;
