-- Taventra Hub · Regulatory Intelligence R1 (2/5): the shared library tables.
-- Design: docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md §5–§6.
--
-- Platform tables, deliberately without organisation_id: official sources, publications, their
-- versions and Taventra's verification are public information shared by every business (approved by
-- the owner 11/12/2026). They hold no customer data.
--  * Read: people with regulatory.view in at least one business with the module on
--    (private.reg_reader()), and platform admins. Nobody else, and nothing for anon.
--  * Write: nobody through the API. Console functions (platform admin + aal2) and the monitor's
--    service-role functions write them (later migrations).
--  * Versions, sections, analyses, verifications and events are immutable (trigger), so what a
--    business read and what Taventra confirmed can always be shown again.
--  * Library candidates, monitor runs and a source's last error are for platform admins only.
--  * simulated = true marks test fixtures; no official text is ever typed in.
-- Tests: supabase/tests/regulatory_test.sql (G5–G10).

create or replace function private.reg_reader()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return exists (
    select 1 from private.rls_permission_orgs('regulatory.view') p(o)
    where p.o in (select private.rls_module_orgs('regulatory_intelligence'))
  );
end;
$$;
revoke all on function private.reg_reader() from public, anon;
grant execute on function private.reg_reader() to authenticated;
comment on function private.reg_reader() is
  'True when the caller holds regulatory.view in a business with Regulatory Intelligence on. Used once per query in reg_ policies.';

create or replace function private.reg_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Regulatory % rows are immutable', tg_table_name using errcode = '42501';
end;
$$;
revoke all on function private.reg_immutable() from public, anon, authenticated;

create table public.reg_sources (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9][a-z0-9_-]*$'),
  authority text not null check (length(authority) between 1 and 200),
  name text not null check (length(name) between 1 and 200),
  homepage_url text not null check (homepage_url ~ '^https://'),
  feed_url text not null check (feed_url ~ '^https://'),
  method text not null check (method in ('govuk_search_api', 'atom', 'rss', 'legislation_feed', 'page_watch', 'document_watch')),
  jurisdictions text[] not null default '{}'
    check (jurisdictions <@ array['england', 'wales', 'scotland', 'northern_ireland']),
  categories text[] not null default '{}'
    check (categories <@ array['food_safety', 'health_safety', 'fire_safety', 'employment', 'licensing', 'environment',
                               'data_protection', 'accessibility', 'consumer', 'industry_guidance', 'other']),
  enabled boolean not null default false,
  check_interval interval not null default interval '6 hours' check (check_interval >= interval '30 minutes'),
  next_check_at timestamptz,
  last_success_at timestamptz,
  last_item_at timestamptz,
  status text not null default 'not_checked' check (status in ('not_checked', 'working', 'failing', 'blocked', 'disabled')),
  last_error text check (length(last_error) <= 2000),
  consecutive_failures integer not null default 0 check (consecutive_failures >= 0),
  terms_note text check (length(terms_note) <= 2000),
  verified_by uuid,
  verified_at timestamptz,
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.reg_sources is 'Official feeds and pages Regulatory Intelligence checks. Platform data, no organisation.';

create table public.reg_items (
  id uuid primary key default gen_random_uuid(),
  canonical_url text not null unique check (canonical_url ~ '^https://'),
  title text not null check (length(title) between 1 and 500),
  authority text check (length(authority) <= 200),
  doc_type text check (doc_type in ('legislation', 'guidance', 'standard', 'announcement')),
  jurisdictions text[] not null default '{}'
    check (jurisdictions <@ array['england', 'wales', 'scotland', 'northern_ireland']),
  categories text[] not null default '{}'
    check (categories <@ array['food_safety', 'health_safety', 'fire_safety', 'employment', 'licensing', 'environment',
                               'data_protection', 'accessibility', 'consumer', 'industry_guidance', 'other']),
  area_keys text[] not null default '{}',
  department_kinds text[] not null default '{}',
  published_at timestamptz,
  effective_from date,
  first_seen_at timestamptz not null default now(),
  current_version_id uuid,
  status text not null default 'detected'
    check (status in ('detected', 'retrieved', 'analysed', 'awaiting_verification', 'verified', 'superseded', 'withdrawn')),
  supersedes uuid references public.reg_items(id),
  superseded_by uuid references public.reg_items(id),
  withdrawn_at timestamptz,
  in_library boolean not null default false,
  library_added_by uuid,
  library_added_at timestamptz,
  legislation_uri text check (legislation_uri ~ '^https://www\.legislation\.gov\.uk/'),
  changes_not_applied boolean not null default false,
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.reg_items is 'One official publication, identified by its canonical URL. Platform data, no organisation.';
create index reg_items_supersedes_idx on public.reg_items (supersedes);
create index reg_items_superseded_by_idx on public.reg_items (superseded_by);
create index reg_items_first_seen_idx on public.reg_items (first_seen_at desc);
create index reg_items_library_idx on public.reg_items (in_library) where in_library;
create index reg_items_categories_idx on public.reg_items using gin (categories);

create table public.reg_item_versions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.reg_items(id),
  version_no integer not null check (version_no >= 1),
  retrieved_at timestamptz not null default now(),
  content_hash text not null,
  source_updated_at timestamptz,
  change_kind text not null check (change_kind in ('new', 'amended', 'replaced', 'withdrawn')),
  changes jsonb,
  created_at timestamptz not null default now(),
  unique (item_id, version_no)
);
comment on table public.reg_item_versions is 'What was retrieved at a point in time. Immutable.';
alter table public.reg_items
  add constraint reg_items_current_version_fkey foreign key (current_version_id) references public.reg_item_versions(id);
create index reg_items_current_version_idx on public.reg_items (current_version_id);

create table public.reg_version_sections (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.reg_item_versions(id),
  ord integer not null check (ord >= 0),
  anchor text not null check (anchor ~ '^[a-z0-9][a-z0-9._-]*$' and length(anchor) <= 120),
  heading text check (length(heading) <= 500),
  body text not null check (octet_length(body) <= 100000),
  created_at timestamptz not null default now(),
  unique (version_id, anchor)
);
comment on table public.reg_version_sections is 'A version''s text, one section or paragraph per row, plain text only. Immutable.';
create index reg_version_sections_order_idx on public.reg_version_sections (version_id, ord);

create table public.reg_sightings (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.reg_items(id),
  source_id uuid not null references public.reg_sources(id),
  entry_url text not null check (entry_url ~ '^https://'),
  seen_at timestamptz not null default now(),
  unique (item_id, source_id, entry_url)
);
comment on table public.reg_sightings is 'Each time a source listed an item: the deduplication record.';
create index reg_sightings_source_idx on public.reg_sightings (source_id);

create table public.reg_analyses (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.reg_item_versions(id),
  method text not null check (method in ('rules', 'ai_practice', 'ai_live')),
  ai_run_id uuid,
  fields jsonb not null default '{}',
  created_at timestamptz not null default now()
);
comment on table public.reg_analyses is 'Structured explanation of a version, by rules or AI, with citations. Immutable.';
create index reg_analyses_version_idx on public.reg_analyses (version_id);

create table public.reg_verifications (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.reg_item_versions(id),
  verifier uuid not null,
  decision text not null check (decision in ('verified', 'rejected', 'needs_more')),
  facts jsonb not null default '{}',
  notes text check (length(notes) <= 4000),
  created_at timestamptz not null default now()
);
comment on table public.reg_verifications is 'A platform admin''s confirmation of a version''s facts. Immutable.';
create index reg_verifications_version_idx on public.reg_verifications (version_id);

create table public.reg_monitor_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.reg_sources(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text not null check (outcome in ('running', 'ok', 'failed', 'blocked', 'skipped')),
  entries_read integer not null default 0,
  new_items integer not null default 0,
  new_versions integer not null default 0,
  error text check (length(error) <= 2000)
);
comment on table public.reg_monitor_runs is 'One check of one source. Platform admins only. Kept 90 days.';
create index reg_monitor_runs_source_idx on public.reg_monitor_runs (source_id, started_at desc);

create table public.reg_events (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.reg_items(id),
  version_id uuid references public.reg_item_versions(id),
  source_id uuid references public.reg_sources(id),
  kind text not null check (kind in ('detected', 'version_added', 'analysed', 'verified', 'rejected', 'needs_more',
                                     'facts_changed', 'superseded', 'withdrawn', 'library_added',
                                     'source_added', 'source_changed', 'source_enabled', 'source_disabled')),
  actor uuid,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
comment on table public.reg_events is 'Audit of every platform change. actor null = the monitor. Immutable.';
create index reg_events_item_idx on public.reg_events (item_id, created_at desc);
create index reg_events_version_idx on public.reg_events (version_id);
create index reg_events_source_idx on public.reg_events (source_id);

create table public.reg_library_candidates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 500),
  official_url text not null unique check (official_url ~ '^https://'),
  authority text not null check (length(authority) <= 200),
  doc_type text not null check (doc_type in ('legislation', 'guidance', 'standard', 'announcement')),
  category text not null
    check (category in ('food_safety', 'health_safety', 'fire_safety', 'employment', 'licensing', 'environment',
                        'data_protection', 'accessibility', 'consumer', 'industry_guidance', 'other')),
  nations text[] not null default '{}' check (nations <@ array['england', 'wales', 'scotland', 'northern_ireland']),
  relevance text not null check (length(relevance) <= 2000),
  evidence text not null check (length(evidence) <= 4000),
  decision text check (decision in ('approved', 'rejected')),
  decision_note text check (length(decision_note) <= 2000),
  decided_by uuid,
  decided_at timestamptz,
  item_id uuid references public.reg_items(id),
  created_at timestamptz not null default now()
);
comment on table public.reg_library_candidates is 'Researched starting list for the Library, decided by the owner. Platform admins only.';
create index reg_library_candidates_item_idx on public.reg_library_candidates (item_id);

-- Immutability
create trigger reg_item_versions_immutable before update or delete on public.reg_item_versions
  for each row execute function private.reg_immutable();
create trigger reg_version_sections_immutable before update or delete on public.reg_version_sections
  for each row execute function private.reg_immutable();
create trigger reg_analyses_immutable before update or delete on public.reg_analyses
  for each row execute function private.reg_immutable();
create trigger reg_verifications_immutable before update or delete on public.reg_verifications
  for each row execute function private.reg_immutable();
create trigger reg_events_immutable before update or delete on public.reg_events
  for each row execute function private.reg_immutable();

-- Access: read-only for readers, nothing for anon, no direct writes
do $$
declare t text;
begin
  foreach t in array array['reg_sources', 'reg_items', 'reg_item_versions', 'reg_version_sections', 'reg_sightings',
                           'reg_analyses', 'reg_verifications', 'reg_monitor_runs', 'reg_events', 'reg_library_candidates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
  foreach t in array array['reg_items', 'reg_item_versions', 'reg_version_sections', 'reg_sightings',
                           'reg_analyses', 'reg_verifications', 'reg_events'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy "Readers and platform admins can read" on public.%I for select to authenticated
                     using ((select private.reg_reader()) or (select private.is_platform_admin()))$p$, t);
  end loop;
  foreach t in array array['reg_monitor_runs', 'reg_library_candidates'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy "Platform admins can read" on public.%I for select to authenticated
                     using ((select private.is_platform_admin()))$p$, t);
  end loop;
end
$$;

grant select (id, key, authority, name, homepage_url, feed_url, method, jurisdictions, categories, enabled,
              check_interval, next_check_at, last_success_at, last_item_at, status, consecutive_failures,
              terms_note, verified_by, verified_at, simulated, created_at, updated_at)
  on public.reg_sources to authenticated;
create policy "Readers and platform admins can read" on public.reg_sources for select to authenticated
  using ((select private.reg_reader()) or (select private.is_platform_admin()));
