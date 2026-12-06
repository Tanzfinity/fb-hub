-- Taventra Hub · Hotel PMS (Guestline RezLynx) 2/3: connection, daily figures, endpoint
-- allow-list and the encrypted credential store.
--
--  * public.pms_connections: one per property. Readable by pms.manage holders who can reach
--    the property, with the module on. Written only by the pms_* functions.
--  * public.pms_daily_figures: daily counts only (never guest names, contacts, booking
--    references, room numbers or costs). Readable by pms.view (or pms.manage) holders who
--    can reach the property, with the module on. Written only by functions (Task 2).
--  * private.pms_endpoints: the fixed allow-list of RezLynx endpoints. Adding one is a
--    reviewed migration; there is no screen for it.
--  * private.pms_credentials: the password, encrypted with pgp_sym_encrypt under the Vault
--    secret pms_credential_key (the hr_field_key pattern). Never readable by anyone signed in.

-- Endpoint allow-list ---------------------------------------------------------------------
create table private.pms_endpoints (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  url text not null check (url ~ '^https://[a-z0-9.-]+/')
);
comment on table private.pms_endpoints is 'Allowed RezLynx endpoints. Changed only by migrations.';
insert into private.pms_endpoints (key, url)
values ('rezlynx_gateway', 'https://developers.azure-api.net/rezlynx-web-service/')
on conflict (key) do nothing;
alter table private.pms_endpoints enable row level security;
revoke all on private.pms_endpoints from public, anon, authenticated;

-- Connections ---------------------------------------------------------------------------
create table public.pms_connections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null unique,
  provider text not null default 'rezlynx' check (provider in ('rezlynx')),
  mode text not null default 'practice' check (mode in ('practice', 'live')),
  site_id text check (site_id is null or char_length(site_id) between 1 and 40),
  interface_id integer check (interface_id is null or interface_id between 1 and 2147483647),
  operator_code text check (operator_code is null or char_length(operator_code) between 1 and 40),
  endpoint_key text references private.pms_endpoints (key),
  rooms_to_sell integer check (rooms_to_sell is null or rooms_to_sell between 1 and 5000),
  enabled boolean not null default true,
  last_synced_at timestamptz,
  last_sync_requested_at timestamptz,
  last_status text check (last_status is null or last_status in ('ok', 'partial', 'error')),
  last_error_code text check (last_error_code is null or last_error_code in ('auth', 'timeout', 'fault')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  -- live mode needs every connection detail (the password is checked by pms_save_connection)
  check (mode = 'practice' or (site_id is not null and interface_id is not null
                               and operator_code is not null and endpoint_key is not null))
);
comment on table public.pms_connections is
  'Hotel system connection per property. Written only by pms_* functions; holds no password.';
create index pms_connections_organisation_id_idx on public.pms_connections (organisation_id);
create index pms_connections_location_org_idx on public.pms_connections (location_id, organisation_id);
create index pms_connections_endpoint_key_idx on public.pms_connections (endpoint_key);
create index pms_connections_created_by_idx on public.pms_connections (created_by);
create trigger pms_connections_set_updated_at before update on public.pms_connections
  for each row execute function private.set_updated_at();

alter table public.pms_connections enable row level security;
revoke all on public.pms_connections from public, anon, authenticated;
grant select on public.pms_connections to authenticated;

create policy "PMS managers see their properties' hotel system connection"
  on public.pms_connections for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('pms')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('pms.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                       (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Daily figures ---------------------------------------------------------------------------
create table public.pms_daily_figures (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  arrivals_rooms integer not null default 0 check (arrivals_rooms >= 0),
  arrivals_guests integer not null default 0 check (arrivals_guests >= 0),
  departures_rooms integer not null default 0 check (departures_rooms >= 0),
  departures_guests integer not null default 0 check (departures_guests >= 0),
  departures_left_rooms integer not null default 0 check (departures_left_rooms >= 0),
  inhouse_rooms integer not null default 0 check (inhouse_rooms >= 0),
  inhouse_guests integer not null default 0 check (inhouse_guests >= 0),
  occupancy_pct numeric(5, 1) check (occupancy_pct is null or occupancy_pct >= 0),
  source text not null check (source in ('practice', 'rezlynx')),
  synced_at timestamptz not null default now(),
  primary key (location_id, day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.pms_daily_figures is
  'Daily room and guest counts per property (London calendar days). Counts only, no guest data. Written only by functions.';
create index pms_daily_figures_organisation_id_idx on public.pms_daily_figures (organisation_id);
create index pms_daily_figures_location_org_idx on public.pms_daily_figures (location_id, organisation_id);

alter table public.pms_daily_figures enable row level security;
revoke all on public.pms_daily_figures from public, anon, authenticated;
grant select on public.pms_daily_figures to authenticated;

create policy "People with pms.view see their properties' hotel figures"
  on public.pms_daily_figures for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('pms')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('pms.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('pms.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                       (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Encrypted credentials ------------------------------------------------------------------
create table private.pms_credentials (
  connection_id uuid primary key references public.pms_connections (id) on delete cascade,
  password_enc bytea not null,
  updated_at timestamptz not null default now()
);
comment on table private.pms_credentials is
  'RezLynx passwords, encrypted under the Vault secret pms_credential_key. Never readable by signed-in users.';
alter table private.pms_credentials enable row level security;
revoke all on private.pms_credentials from public, anon, authenticated;

-- The encryption key (random, generated here; it never appears in the repository) --------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'pms_credential_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'base64'),
      'pms_credential_key',
      'Taventra Hub: encrypts hotel system (RezLynx) passwords (private.pms_credentials)');
  end if;
end $$;

create or replace function private.pms_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select ds.decrypted_secret from vault.decrypted_secrets ds where ds.name = 'pms_credential_key';
$$;
revoke all on function private.pms_key() from public, anon, authenticated;
