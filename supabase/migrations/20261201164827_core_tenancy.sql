-- F&B Hub · Phase 1 · Tenancy: organisations, profiles, locations, departments, outlets
--
-- Child tables reference their parent with a composite (id, organisation_id)
-- foreign key, so a row can never point at another organisation's location.

-- Organisations -----------------------------------------------------------------
create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug extensions.citext not null unique
    check (slug::text ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  business_types text[] not null default '{}',
  country_code text not null default 'GB' check (country_code ~ '^[A-Z]{2}$'),
  timezone text not null default 'Europe/London',
  locale text not null default 'en-GB',
  currency text not null default 'GBP' check (currency ~ '^[A-Z]{3}$'),
  onboarding_completed_at timestamptz,
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.organisations is 'A customer account (tenant). A hospitality group is one organisation with many locations.';

create trigger organisations_set_updated_at before update on public.organisations
  for each row execute function private.set_updated_at();

-- Profiles (1:1 with auth.users) ------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email extensions.citext,
  full_name text check (full_name is null or char_length(full_name) <= 120),
  preferred_name text check (preferred_name is null or char_length(preferred_name) <= 60),
  preferred_locale text not null default 'en-GB',
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Public profile for each auth user. Visible to the user and to people who share an organisation.';

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

-- Create / sync the profile when an auth user is created or changes email.
create or replace function private.handle_auth_user_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.profiles (id, email, full_name)
    values (
      new.id,
      new.email,
      nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), '')
    )
    on conflict (id) do nothing;
  elsif new.email is distinct from old.email then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function private.handle_auth_user_change() from public;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_auth_user_change();
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function private.handle_auth_user_change();

-- Locations ---------------------------------------------------------------------
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  address_line1 text,
  address_line2 text,
  town text,
  postcode text check (postcode is null or char_length(postcode) <= 10),
  phone text check (phone is null or char_length(phone) <= 30),
  timezone text not null default 'Europe/London',
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);

create index locations_organisation_id_idx on public.locations (organisation_id);
create trigger locations_set_updated_at before update on public.locations
  for each row execute function private.set_updated_at();

-- Departments -------------------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid, -- null = applies across the organisation
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kind text not null default 'other'
    check (kind in ('kitchen', 'foh', 'bar', 'housekeeping', 'events', 'maintenance', 'management', 'reception', 'other')),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);

create index departments_organisation_id_idx on public.departments (organisation_id);
create index departments_location_id_idx on public.departments (location_id);
create trigger departments_set_updated_at before update on public.departments
  for each row execute function private.set_updated_at();

-- Outlets -----------------------------------------------------------------------
create table public.outlets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  department_id uuid,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id)
);

comment on table public.outlets is 'A trading point within a location, e.g. a hotel''s restaurant or rooftop bar.';

create index outlets_organisation_id_idx on public.outlets (organisation_id);
create index outlets_location_id_idx on public.outlets (location_id);
create index outlets_department_id_idx on public.outlets (department_id);
create trigger outlets_set_updated_at before update on public.outlets
  for each row execute function private.set_updated_at();

alter table public.organisations enable row level security;
alter table public.profiles enable row level security;
alter table public.locations enable row level security;
alter table public.departments enable row level security;
alter table public.outlets enable row level security;

revoke all on public.organisations, public.profiles, public.locations,
  public.departments, public.outlets from anon, authenticated;
