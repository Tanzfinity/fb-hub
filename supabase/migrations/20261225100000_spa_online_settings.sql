-- Taventra Hub · Spa online booking 1/6: settings and website addresses (owner approved 23/12/2026).
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-booking.md. Tests: supabase/tests/spa_online_test.sql (O1–O4).
--  * spa_settings gains the online booking settings. Off for every spa until someone with spa.manage switches it on.
--  * public.spa_online_sites: the website addresses that may show the booking screen inside their own pages.
--  * private.spa_online_location(slug): the one place that decides whether a spa's online booking is open.

alter table public.spa_settings
  add column online_enabled boolean not null default false,
  -- "manage" is the address of the guest's own booking page
  add column online_slug text unique check (online_slug ~ '^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$' and online_slug <> 'manage'),
  add column online_days_ahead integer not null default 60 check (online_days_ahead between 1 and 180),
  add column online_min_notice_hours integer not null default 24 check (online_min_notice_hours between 0 and 72),
  add column online_cancel_hours integer not null default 24 check (online_cancel_hours between 0 and 168),
  add column online_auto_confirm boolean not null default false,
  add column online_daily_limit integer not null default 50 check (online_daily_limit between 1 and 200),
  add column online_policy_text text check (char_length(online_policy_text) <= 2000),
  add column online_privacy_url text check (char_length(online_privacy_url) <= 300 and online_privacy_url ~ '^https://[^\s/?#@]+\.[^\s@]+$'),
  add column online_contact_phone text check (online_contact_phone ~ '^[0-9+() ]{5,30}$'),
  add column online_accent text check (online_accent ~ '^#[0-9a-f]{6}$'),
  add column online_theme text not null default 'light' check (online_theme in ('light', 'dark')),
  add constraint spa_settings_online_ready check (not online_enabled
    or (online_slug is not null and online_privacy_url is not null and online_contact_phone is not null));

create table public.spa_online_sites (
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
comment on table public.spa_online_sites is
  'Website addresses that may show a spa''s online booking screen in a frame. Every other site is refused.';
create index spa_online_sites_location_idx on public.spa_online_sites (location_id, organisation_id);
create index spa_online_sites_org_idx on public.spa_online_sites (organisation_id);
create index spa_online_sites_created_by_idx on public.spa_online_sites (created_by);
create trigger spa_online_sites_audit after insert or update or delete on public.spa_online_sites
  for each row execute function private.audit_row_change('organisation_id');

alter table public.spa_online_sites enable row level security;
revoke all on public.spa_online_sites from anon, authenticated;
grant select on public.spa_online_sites to authenticated;
create policy "Spa users can view spa_online_sites at their properties"
  on public.spa_online_sites for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('spa')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('spa.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.book')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('spa.consult')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- A page name that has been open to guests stays with the first business that used it: old "Book now" links must never
-- lead guests to somebody else. A removed business leaves the name unusable (organisation_id becomes null).
create table private.spa_online_slugs (
  slug text primary key,
  organisation_id uuid references public.organisations (id) on delete set null,
  first_used_at timestamptz not null default now()
);
create index spa_online_slugs_org_idx on private.spa_online_slugs (organisation_id);
alter table private.spa_online_slugs enable row level security;
revoke all on private.spa_online_slugs from public, anon, authenticated;

-- What guests may book online: on, not archived, with a price; a package also needs every treatment in it to be
-- a live one-guest treatment (the desk's package rule).
create function private.spa_online_items(p_org uuid, p_location uuid)
returns table (item_key text, kind text, id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select 't:' || t.id, 'treatment', t.id from public.spa_treatments t
  where t.organisation_id = p_org and t.location_id = p_location and t.online and t.archived_at is null
    and t.price_pence > 0
  union all
  select 'p:' || p.id, 'package', p.id from public.spa_packages p
  where p.organisation_id = p_org and p.location_id = p_location and p.online and p.archived_at is null
    and p.price_pence > 0
    and exists (select 1 from public.spa_package_items i where i.package_id = p.id)
    and not exists (select 1 from public.spa_package_items i join public.spa_treatments t on t.id = i.treatment_id
                    where i.package_id = p.id and (t.archived_at is not null or t.guests <> 1));
$$;
revoke all on function private.spa_online_items(uuid, uuid) from public, anon, authenticated;

create function public.spa_save_online(p_org uuid, p_location uuid, p_payload jsonb)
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
  perform private.spa_require_manage(p_org, p_location);
  if v_on then
    if v_slug is null or v_privacy is null or v_phone is null then
      raise exception 'Give a page name, a phone number and your privacy notice link before switching on.' using errcode = '22023';
    end if;
    if not exists (select 1 from private.spa_online_items(p_org, p_location)) then
      raise exception 'Tick "Guests can book this online" on at least one treatment or package with a price first.' using errcode = '22023';
    end if;
  end if;
  if exists (select 1 from private.spa_online_slugs n where n.slug = v_slug and n.organisation_id is distinct from p_org) then
    raise exception 'Another spa uses this page name.' using errcode = '23505';
  end if;
  insert into public.spa_settings as s (location_id, organisation_id, online_enabled, online_slug, online_days_ahead,
    online_min_notice_hours, online_cancel_hours, online_auto_confirm, online_daily_limit, online_policy_text,
    online_privacy_url, online_contact_phone, online_accent, online_theme, updated_by)
  values (p_location, p_org, v_on, v_slug,
    coalesce((p_payload ->> 'days_ahead')::integer, 60), coalesce((p_payload ->> 'min_notice_hours')::integer, 24),
    coalesce((p_payload ->> 'cancel_hours')::integer, 24), coalesce((p_payload ->> 'auto_confirm')::boolean, false),
    coalesce((p_payload ->> 'daily_limit')::integer, 50), nullif(btrim(coalesce(p_payload ->> 'policy_text', '')), ''),
    v_privacy, v_phone, nullif(lower(btrim(coalesce(p_payload ->> 'accent', ''))), ''),
    coalesce(p_payload ->> 'theme', 'light'), (select auth.uid()))
  on conflict (location_id) do update
    set online_enabled = excluded.online_enabled, online_slug = excluded.online_slug,
        online_days_ahead = excluded.online_days_ahead, online_min_notice_hours = excluded.online_min_notice_hours,
        online_cancel_hours = excluded.online_cancel_hours, online_auto_confirm = excluded.online_auto_confirm,
        online_daily_limit = excluded.online_daily_limit, online_policy_text = excluded.online_policy_text,
        online_privacy_url = excluded.online_privacy_url, online_contact_phone = excluded.online_contact_phone,
        online_accent = excluded.online_accent, online_theme = excluded.online_theme,
        updated_by = excluded.updated_by, updated_at = now();
  if v_on then
    insert into private.spa_online_slugs (slug, organisation_id) values (v_slug, p_org) on conflict (slug) do nothing;
  end if;
exception
  when check_violation then
    raise exception 'One of the online booking settings is not valid.' using errcode = '22023';
end;
$$;
revoke all on function public.spa_save_online(uuid, uuid, jsonb) from public, anon;
grant execute on function public.spa_save_online(uuid, uuid, jsonb) to authenticated;

create function public.spa_save_online_sites(p_org uuid, p_location uuid, p_origins text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_origins text[];
begin
  perform private.spa_require_manage(p_org, p_location);
  select coalesce(array_agg(distinct lower(btrim(o))), '{}') into v_origins from unnest(coalesce(p_origins, '{}')) o;
  if cardinality(v_origins) > 10 then
    raise exception 'List up to 10 website addresses.' using errcode = '22023';
  end if;
  delete from public.spa_online_sites s where s.location_id = p_location and s.organisation_id = p_org
    and not (s.origin = any (v_origins));
  insert into public.spa_online_sites (organisation_id, location_id, origin, created_by)
  select p_org, p_location, o, (select auth.uid()) from unnest(v_origins) o
  on conflict (location_id, origin) do nothing;
exception
  when check_violation or not_null_violation then
    raise exception 'Website addresses look like https://www.example.co.uk' using errcode = '22023';
end;
$$;
revoke all on function public.spa_save_online_sites(uuid, uuid, text[]) from public, anon;
grant execute on function public.spa_save_online_sites(uuid, uuid, text[]) to authenticated;

-- The spa behind a page name, or no row at all: off, unknown, archived, suspended and "module not granted" look the same.
create function private.spa_online_location(p_slug text)
returns table (organisation_id uuid, location_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select s.organisation_id, s.location_id
  from public.spa_settings s
  join public.organisations o on o.id = s.organisation_id and o.archived_at is null and o.suspended_at is null
  join public.locations l on l.id = s.location_id and l.archived_at is null
  where s.online_slug = p_slug and s.online_enabled and private.module_enabled(s.organisation_id, 'spa');
$$;
revoke all on function private.spa_online_location(text) from public, anon, authenticated;
