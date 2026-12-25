-- Taventra Hub · Events online enquiries 1/5: settings and website addresses.
-- Plan: docs/superpowers/plans/2026-12-25-events-enquiries.md. Tests: supabase/tests/events_enquiries_test.sql (Q1–Q3).
--  * public.ev_online_settings: one row a property. Off until someone who runs events there switches it on.
--  * public.ev_online_sites: the website addresses that may show the enquiry form inside their own pages.
--  * private.ev_online_location(slug): the one place that decides whether a property's form is open.
-- The same rules as spa online booking (20261225100000), kept apart so that each module works alone.

create table public.ev_online_settings (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  enabled boolean not null default false,
  slug text check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$'),
  phone text check (phone ~ '^[0-9+() ]{5,30}$'),
  privacy_url text check (char_length(privacy_url) <= 300 and privacy_url ~ '^https://[^\s/?#@]+\.[^\s@]+$'),
  intro text check (char_length(intro) <= 1000),
  accent text check (accent ~ '^#[0-9a-f]{6}$'),
  theme text not null default 'light' check (theme in ('light', 'dark')),
  daily_limit integer not null default 30 check (daily_limit between 1 and 200),
  retention_months integer not null default 12 check (retention_months between 3 and 36),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  constraint ev_online_settings_ready check (not enabled
    or (slug is not null and phone is not null and privacy_url is not null))
);
-- One open form a name. A name only saved with the form off keeps nobody out.
create unique index ev_online_settings_slug_idx on public.ev_online_settings (slug) where enabled;
create index ev_online_settings_location_idx on public.ev_online_settings (location_id, organisation_id);
create index ev_online_settings_org_idx on public.ev_online_settings (organisation_id);
create index ev_online_settings_updated_by_idx on public.ev_online_settings (updated_by);
create trigger ev_online_settings_audit after insert or update on public.ev_online_settings
  for each row execute function private.audit_row_change('organisation_id');

create table public.ev_online_sites (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  -- scheme and host only: this goes into a security header, so nothing else may get in
  origin text not null check (char_length(origin) <= 200
    and origin ~ '^https://[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+(?::[0-9]{2,5})?$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (location_id, origin),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.ev_online_sites is
  'Website addresses that may show a property''s events enquiry form in a frame. Every other site is refused.';
create index ev_online_sites_location_idx on public.ev_online_sites (location_id, organisation_id);
create index ev_online_sites_org_idx on public.ev_online_sites (organisation_id);
create index ev_online_sites_created_by_idx on public.ev_online_sites (created_by);
create trigger ev_online_sites_audit after insert or update or delete on public.ev_online_sites
  for each row execute function private.audit_row_change('organisation_id');

alter table public.ev_online_settings enable row level security;
alter table public.ev_online_sites enable row level security;
revoke all on public.ev_online_settings, public.ev_online_sites from anon, authenticated;
grant select on public.ev_online_settings, public.ev_online_sites to authenticated;
create policy "Events managers can view online enquiry settings"
  on public.ev_online_settings for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );
create policy "Events managers can view online enquiry websites"
  on public.ev_online_sites for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and coalesce((organisation_id, location_id) in
                 (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k), false)
  );

-- A page name that has been open to visitors stays with the first business that used it, so an old link never leads
-- to somebody else. A removed business leaves the name unusable (organisation_id becomes null).
create table private.ev_online_slugs (
  slug text primary key,
  organisation_id uuid references public.organisations (id) on delete set null,
  first_used_at timestamptz not null default now()
);
create index ev_online_slugs_org_idx on private.ev_online_slugs (organisation_id);
alter table private.ev_online_slugs enable row level security;
revoke all on private.ev_online_slugs from public, anon, authenticated;

create function private.ev_require_manage(p_org uuid, p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_location is null or not coalesce(private.ev_can(p_org, p_location, 'events.manage'), false)
     or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'You cannot manage events at this property.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.ev_require_manage(uuid, uuid) from public, anon, authenticated;

create function public.ev_save_online(p_org uuid, p_location uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on boolean := coalesce((p_payload ->> 'enabled')::boolean, false);
  v_slug text := nullif(lower(btrim(coalesce(p_payload ->> 'slug', ''))), '');
  v_privacy text := nullif(btrim(coalesce(p_payload ->> 'privacy_url', '')), '');
  v_phone text := nullif(btrim(coalesce(p_payload ->> 'phone', '')), '');
begin
  perform private.ev_require_manage(p_org, p_location);
  if v_on and (v_slug is null or v_privacy is null or v_phone is null) then
    raise exception 'Give a page name, a phone number and your privacy notice link before switching on.' using errcode = '22023';
  end if;
  if exists (select 1 from private.ev_online_slugs n where n.slug = v_slug and n.organisation_id is distinct from p_org) then
    raise exception 'Another business uses this page name.' using errcode = '23505';
  end if;
  insert into public.ev_online_settings as s (location_id, organisation_id, enabled, slug, phone, privacy_url, intro,
    accent, theme, daily_limit, retention_months, updated_by)
  values (p_location, p_org, v_on, v_slug, v_phone, v_privacy, nullif(btrim(coalesce(p_payload ->> 'intro', '')), ''),
    nullif(lower(btrim(coalesce(p_payload ->> 'accent', ''))), ''), coalesce(p_payload ->> 'theme', 'light'),
    coalesce((p_payload ->> 'daily_limit')::integer, 30), coalesce((p_payload ->> 'retention_months')::integer, 12),
    (select auth.uid()))
  on conflict (location_id) do update
    set enabled = excluded.enabled, slug = excluded.slug, phone = excluded.phone, privacy_url = excluded.privacy_url,
        intro = excluded.intro, accent = excluded.accent, theme = excluded.theme, daily_limit = excluded.daily_limit,
        retention_months = excluded.retention_months, updated_by = excluded.updated_by, updated_at = now();
  if v_on then
    insert into private.ev_online_slugs (slug, organisation_id) values (v_slug, p_org) on conflict (slug) do nothing;
  end if;
exception
  when check_violation then
    raise exception 'One of the online enquiry settings is not valid.' using errcode = '22023';
end;
$$;
revoke all on function public.ev_save_online(uuid, uuid, jsonb) from public, anon;
grant execute on function public.ev_save_online(uuid, uuid, jsonb) to authenticated;

create function public.ev_save_online_sites(p_org uuid, p_location uuid, p_origins text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_origins text[];
begin
  perform private.ev_require_manage(p_org, p_location);
  select coalesce(array_agg(distinct lower(btrim(o))), '{}') into v_origins from unnest(coalesce(p_origins, '{}')) o;
  if cardinality(v_origins) > 10 then
    raise exception 'List up to 10 website addresses.' using errcode = '22023';
  end if;
  delete from public.ev_online_sites s where s.location_id = p_location and s.organisation_id = p_org
    and not (s.origin = any (v_origins));
  insert into public.ev_online_sites (organisation_id, location_id, origin, created_by)
  select p_org, p_location, o, (select auth.uid()) from unnest(v_origins) o
  on conflict (location_id, origin) do nothing;
exception
  when check_violation or not_null_violation then
    raise exception 'Website addresses look like https://www.example.co.uk' using errcode = '22023';
end;
$$;
revoke all on function public.ev_save_online_sites(uuid, uuid, text[]) from public, anon;
grant execute on function public.ev_save_online_sites(uuid, uuid, text[]) to authenticated;

-- The property behind a page name, or no row: off, unknown, archived, suspended and "module off" look the same.
create function private.ev_online_location(p_slug text)
returns table (organisation_id uuid, location_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select s.organisation_id, s.location_id
  from public.ev_online_settings s
  join public.organisations o on o.id = s.organisation_id and o.archived_at is null and o.suspended_at is null
  join public.locations l on l.id = s.location_id and l.archived_at is null
  where s.slug = p_slug and s.enabled and private.module_enabled(s.organisation_id, 'events');
$$;
revoke all on function private.ev_online_location(text) from public, anon, authenticated;
