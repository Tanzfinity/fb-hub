-- Taventra Hub · Integration framework 2/3: the provider catalogue and the four tables.
--
-- Generalises the Hotel PMS (RezLynx) pattern: a fixed allow-list changed only by migrations,
-- secrets held in Vault and never readable by anyone signed in, single-use claims for sync
-- work, and counts-only sync history. Nothing here calls another system, and every provider
-- starts switched off.
--
--  * private.integration_providers: the providers the platform knows about (key, kind,
--    whether it is a development mock) and the platform-wide switch, off by default. Adding
--    or enabling one is a reviewed migration (or a platform admin action); there is no
--    business-facing screen for it.
--  * public.integration_connections: one row per business (optionally per property) and
--    provider. config holds non-secret settings only; secrets live in Vault and the row keeps
--    only the Vault secret ids (credential_secret_id, webhook_secret_id), which are not
--    granted to signed-in users. Readable by integrations.manage holders who can reach the
--    property. Written only by the integration_* functions (20261209400200).
--  * public.integration_sync_runs: one row per sync: status, trigger, attempt, timings and
--    counts. error_code is a fixed list; error_detail is a short, data-free message.
--  * public.integration_external_refs: maps a provider's id to a Taventra Hub record, unique
--    per connection, external type and external id, so a record is never created twice.
--  * public.integration_webhook_events: one row per delivery, unique per connection and
--    delivery id (idempotency). The payload is held only until processed, and is never
--    granted to signed-in users (column grants); payload_sha256 stays for audit.

-- Provider catalogue ------------------------------------------------------------------------
create table private.integration_providers (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  kind text not null check (kind in ('pms', 'epos', 'reservations', 'spa_booking', 'accounting',
                                     'payroll', 'hr', 'comms')),
  is_mock boolean not null default false,
  supports_webhooks boolean not null default false,
  enabled boolean not null default false
);
comment on table private.integration_providers is
  'Integration providers known to the platform and the platform-wide switch (off by default). Changed only by migrations.';
alter table private.integration_providers enable row level security;
revoke all on private.integration_providers from public, anon, authenticated;

-- Seeded switched off. Mocks never call anything outside Taventra Hub; rezlynx is the
-- existing Hotel PMS client, which keeps its own pms_* tables and pms-sync function.
insert into private.integration_providers (key, kind, is_mock, supports_webhooks, enabled) values
  ('rezlynx', 'pms', false, false, false),
  ('mock_pms', 'pms', true, true, false),
  ('mock_epos', 'epos', true, true, false),
  ('mock_reservations', 'reservations', true, true, false),
  ('mock_spa_booking', 'spa_booking', true, true, false),
  ('mock_accounting', 'accounting', true, false, false),
  ('mock_payroll', 'payroll', true, false, false)
on conflict (key) do nothing;

-- Connections -------------------------------------------------------------------------------
create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  provider text not null references private.integration_providers (key),
  kind text not null check (kind in ('pms', 'epos', 'reservations', 'spa_booking', 'accounting',
                                     'payroll', 'hr', 'comms')),
  status text not null default 'disabled' check (status in ('disabled', 'configured', 'active', 'error')),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object' and pg_column_size(config) <= 8192),
  credential_secret_id uuid,
  webhook_secret_id uuid,
  last_sync_requested_at timestamptz,
  last_synced_at timestamptz,
  last_error_code text check (last_error_code is null or last_error_code in
    ('auth', 'timeout', 'rate_limited', 'fault', 'config', 'validation')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.integration_connections is
  'Connections to other systems. Written only by integration_* functions; holds no secrets (Vault ids only, not granted).';
-- one connection per business, property and provider (a null property is business-wide)
create unique index integration_connections_scope_key
  on public.integration_connections (organisation_id, provider, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index integration_connections_organisation_id_idx on public.integration_connections (organisation_id);
create index integration_connections_location_org_idx on public.integration_connections (location_id, organisation_id);
create index integration_connections_provider_idx on public.integration_connections (provider);
create index integration_connections_created_by_idx on public.integration_connections (created_by);
create trigger integration_connections_set_updated_at before update on public.integration_connections
  for each row execute function private.set_updated_at();

alter table public.integration_connections enable row level security;
revoke all on public.integration_connections from public, anon, authenticated;
grant select (id, organisation_id, location_id, provider, kind, status, config, last_sync_requested_at,
              last_synced_at, last_error_code, created_by, created_at, updated_at)
  on public.integration_connections to authenticated;

create policy "Integration managers see their business's connections"
  on public.integration_connections for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('integrations.manage')), false)
    and (location_id is null
         or coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                       (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Sync runs ---------------------------------------------------------------------------------
create table public.integration_sync_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  connection_id uuid not null references public.integration_connections (id) on delete cascade,
  trigger text not null check (trigger in ('manual', 'schedule', 'webhook', 'retry')),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'partial', 'failed', 'cancelled')),
  attempt integer not null default 1 check (attempt between 1 and 10),
  requested_by uuid references public.profiles (id) on delete set null,
  queued_at timestamptz not null default now(),
  -- a retry waits for its back-off: it cannot be claimed before this time
  not_before timestamptz,
  claimed_at timestamptz,
  finished_at timestamptz,
  records_in integer not null default 0 check (records_in >= 0),
  records_created integer not null default 0 check (records_created >= 0),
  records_updated integer not null default 0 check (records_updated >= 0),
  records_skipped integer not null default 0 check (records_skipped >= 0),
  error_code text check (error_code is null or error_code in
    ('auth', 'timeout', 'rate_limited', 'fault', 'config', 'validation')),
  error_detail text check (error_detail is null or char_length(error_detail) <= 200),
  check ((status in ('failed')) = (error_code is not null)),
  check ((status in ('succeeded', 'partial', 'failed', 'cancelled')) = (finished_at is not null))
);
comment on table public.integration_sync_runs is
  'Sync history: status, timings and counts only. No records, payloads or credentials. Written only by functions.';
create index integration_sync_runs_organisation_id_idx on public.integration_sync_runs (organisation_id);
create index integration_sync_runs_connection_id_idx on public.integration_sync_runs (connection_id, queued_at desc);
create index integration_sync_runs_requested_by_idx on public.integration_sync_runs (requested_by);

alter table public.integration_sync_runs enable row level security;
revoke all on public.integration_sync_runs from public, anon, authenticated;
grant select on public.integration_sync_runs to authenticated;

create policy "Integration managers see their connections' sync history"
  on public.integration_sync_runs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('integrations.manage')), false)
    and connection_id in (select c.id from public.integration_connections c)
  );

-- External references -----------------------------------------------------------------------
create table public.integration_external_refs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  connection_id uuid not null references public.integration_connections (id) on delete cascade,
  provider text not null references private.integration_providers (key),
  external_type text not null check (external_type ~ '^[a-z][a-z0-9_]{1,40}$'),
  external_id text not null check (char_length(external_id) between 1 and 200),
  entity_type text not null check (entity_type ~ '^[a-z][a-z0-9_]{1,40}$'),
  entity_id uuid not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (connection_id, external_type, external_id)
);
comment on table public.integration_external_refs is
  'Provider id to Taventra Hub record. Unique per connection, external type and id, so nothing is imported twice.';
create index integration_external_refs_organisation_id_idx on public.integration_external_refs (organisation_id);
create index integration_external_refs_provider_idx on public.integration_external_refs (provider);
create index integration_external_refs_entity_idx on public.integration_external_refs (entity_type, entity_id);

alter table public.integration_external_refs enable row level security;
revoke all on public.integration_external_refs from public, anon, authenticated;
grant select on public.integration_external_refs to authenticated;

create policy "Integration managers see their connections' external references"
  on public.integration_external_refs for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('integrations.manage')), false)
    and connection_id in (select c.id from public.integration_connections c)
  );

-- Webhook deliveries ------------------------------------------------------------------------
create table public.integration_webhook_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  connection_id uuid not null references public.integration_connections (id) on delete cascade,
  provider text not null references private.integration_providers (key),
  delivery_id text not null check (delivery_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  event_type text check (event_type is null or event_type ~ '^[A-Za-z0-9._:-]{1,80}$'),
  signature_verified boolean not null,
  payload jsonb,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  error text check (error is null or char_length(error) <= 200),
  unique (connection_id, delivery_id),
  -- only signed deliveries are stored; the payload is dropped once processed
  check (signature_verified),
  check (processed_at is null or payload is null)
);
comment on table public.integration_webhook_events is
  'Webhook deliveries, one per connection and delivery id. Payload kept only until processed and never granted to signed-in users.';
create index integration_webhook_events_organisation_id_idx on public.integration_webhook_events (organisation_id);
create index integration_webhook_events_provider_idx on public.integration_webhook_events (provider);
create index integration_webhook_events_received_at_idx on public.integration_webhook_events (received_at);

alter table public.integration_webhook_events enable row level security;
revoke all on public.integration_webhook_events from public, anon, authenticated;
grant select (id, organisation_id, connection_id, provider, delivery_id, event_type, signature_verified,
              payload_sha256, received_at, processed_at, error)
  on public.integration_webhook_events to authenticated;

create policy "Integration managers see their connections' webhook deliveries"
  on public.integration_webhook_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('integrations.manage')), false)
    and connection_id in (select c.id from public.integration_connections c)
  );
