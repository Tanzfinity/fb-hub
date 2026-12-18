-- Taventra Hub · Martyn's Law readiness pack, standard tier (roadmap, owner approved 18/12/2026).
-- Design: docs/superpowers/specs/2026-12-18-martyns-law-readiness-design.md.
-- A guide to the Terrorism (Protection of Premises) Act 2025 duties for standard tier premises
-- (200–799 people): evacuation, invacuation, lockdown and communication procedures, staff awareness
-- and notifying the SIA. It records the steps a business takes; it never says a venue complies.
--
-- * Permission regulatory.protect (Regulatory Intelligence module): owner, admin, general manager and
--   manager by default.
-- * mlaw_sites: per site, the most people expected at once (with a short reason), how often drills
--   are due (3, 6 or 12 months) and the four procedure SOPs and four drill checklists of the pack
--   (in the order evacuation, invacuation, lockdown, communication). The SOPs and checklists are
--   ordinary records the signed-in user creates through the existing paths; mlaw_link_pack() only
--   records which they are, and links them to the business's Martyn's Law obligation when it has one.
-- * mlaw_sia_notices: the dates the business says it told the SIA, and why. The app never contacts
--   the SIA.
-- * mlaw_readiness(): per site and procedure, whether the SOP is published, how many people at the
--   site have acknowledged it, the last completed drill at the site and the last SIA notice.
-- Writes only through these functions; readers need regulatory.protect. No new personal data: drills
-- record a number of people, not names.
-- Tests: supabase/tests/martyns_law_test.sql.

insert into public.permissions (key, module_key, description) values
  ('regulatory.protect', 'regulatory_intelligence', 'Prepare for Martyn''s Law: capacity check, procedures, drills and the SIA notification log')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select key, 'regulatory.protect' from public.role_templates
where key in ('owner', 'admin', 'general_manager', 'manager')
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'regulatory.protect'
from public.roles r
where r.is_system and r.key in ('owner', 'admin', 'general_manager', 'manager')
on conflict do nothing;

create table public.mlaw_sites (
  location_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  expected_capacity integer check (expected_capacity is null or expected_capacity between 1 and 100000),
  capacity_note text check (capacity_note is null or (char_length(capacity_note) between 1 and 200 and capacity_note = btrim(capacity_note))),
  drill_every_months smallint not null default 6 check (drill_every_months in (3, 6, 12)),
  sop_ids uuid[] not null default '{}' check (cardinality(sop_ids) in (0, 4)),
  drill_template_ids uuid[] not null default '{}' check (cardinality(drill_template_ids) in (0, 4)),
  pack_created_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.mlaw_sites is
  'Martyn''s Law readiness per site: expected capacity, drill interval and the pack''s SOPs and drill checklists. Written only by mlaw_save_site() and mlaw_link_pack(); read by holders of regulatory.protect.';
create index mlaw_sites_org on public.mlaw_sites (organisation_id);
create index mlaw_sites_location_org on public.mlaw_sites (location_id, organisation_id);
create index mlaw_sites_updated_by on public.mlaw_sites (updated_by);

create table public.mlaw_sia_notices (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  notified_on date not null,
  reason text not null check (reason in ('became_responsible', 'details_changed', 'no_longer_responsible')),
  note text check (note is null or (char_length(note) between 1 and 300 and note = btrim(note))),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.mlaw_sia_notices is
  'Martyn''s Law: dates the business says it notified the SIA, and why. The app never contacts the SIA. Written only by mlaw_record_notice().';
create index mlaw_sia_notices_org on public.mlaw_sia_notices (organisation_id);
create index mlaw_sia_notices_location_org on public.mlaw_sia_notices (location_id, organisation_id, notified_on desc);
create index mlaw_sia_notices_created_by on public.mlaw_sia_notices (created_by);

alter table public.mlaw_sites enable row level security;
alter table public.mlaw_sia_notices enable row level security;
revoke all on public.mlaw_sites from public, anon, authenticated;
revoke all on public.mlaw_sia_notices from public, anon, authenticated;
grant select on public.mlaw_sites to authenticated;
grant select on public.mlaw_sia_notices to authenticated;

create policy "Martyn's Law readers can read sites" on public.mlaw_sites for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
         and coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.protect')), false));
create policy "Martyn's Law readers can read SIA notices" on public.mlaw_sia_notices for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
         and coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.protect')), false));

-- The caller may prepare this site: module on, regulatory.protect, access to the site, and the site
-- belongs to the business and is not archived.
create function private.mlaw_check(p_org uuid, p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.can_reg(p_org, 'regulatory.protect') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is null or not exists (
    select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org and l.archived_at is null
  ) then
    raise exception 'Unknown site' using errcode = '22023';
  end if;
  if not private.can_access_location(p_org, p_location) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.mlaw_check(uuid, uuid) from public, anon, authenticated;

create function public.mlaw_save_site(p_org uuid, p_location uuid, p_capacity integer, p_note text, p_drill_months integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.mlaw_check(p_org, p_location);
  if p_capacity is null or p_capacity not between 1 and 100000 then
    raise exception 'Capacity must be between 1 and 100000' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 200 then
    raise exception 'Note too long' using errcode = '22023';
  end if;
  if p_drill_months is null or p_drill_months not in (3, 6, 12) then
    raise exception 'Drills are due every 3, 6 or 12 months' using errcode = '22023';
  end if;
  insert into public.mlaw_sites (location_id, organisation_id, expected_capacity, capacity_note, drill_every_months, updated_by)
  values (p_location, p_org, p_capacity, v_note, p_drill_months, (select auth.uid()))
  on conflict (location_id) do update
    set expected_capacity = excluded.expected_capacity, capacity_note = excluded.capacity_note,
        drill_every_months = excluded.drill_every_months, updated_at = now(), updated_by = excluded.updated_by;
end;
$$;
revoke all on function public.mlaw_save_site(uuid, uuid, integer, text, integer) from public, anon;
grant execute on function public.mlaw_save_site(uuid, uuid, integer, text, integer) to authenticated;

create function public.mlaw_link_pack(p_org uuid, p_location uuid, p_sop_ids uuid[], p_template_ids uuid[])
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_obligation uuid;
begin
  perform private.mlaw_check(p_org, p_location);
  if coalesce(cardinality(p_sop_ids), 0) <> 4 or coalesce(cardinality(p_template_ids), 0) <> 4
     or (select count(distinct x) from unnest(p_sop_ids) x) <> 4
     or (select count(distinct x) from unnest(p_template_ids) x) <> 4 then
    raise exception 'The pack needs four procedures and four drills' using errcode = '22023';
  end if;
  if (select count(*) from public.sop_documents d where d.id = any (p_sop_ids) and d.organisation_id = p_org) <> 4
     or (select count(*) from public.checklist_templates t
         where t.id = any (p_template_ids) and t.organisation_id = p_org and t.location_id = p_location) <> 4 then
    raise exception 'Unknown procedures or drills' using errcode = '22023';
  end if;
  if exists (select 1 from public.mlaw_sites s where s.location_id = p_location and s.pack_created_at is not null) then
    raise exception 'This site already has the pack' using errcode = '22023';
  end if;
  insert into public.mlaw_sites (location_id, organisation_id, sop_ids, drill_template_ids, pack_created_at, updated_by)
  values (p_location, p_org, p_sop_ids, p_template_ids, now(), (select auth.uid()))
  on conflict (location_id) do update
    set sop_ids = excluded.sop_ids, drill_template_ids = excluded.drill_template_ids,
        pack_created_at = excluded.pack_created_at, updated_at = now(), updated_by = excluded.updated_by;

  -- Link to the business's Martyn's Law obligation, when it has one.
  select o.id into v_obligation
  from public.reg_obligations o
  join public.reg_items i on i.id = o.item_id
  where o.organisation_id = p_org and o.status <> 'retired'
    and i.canonical_url = 'https://www.legislation.gov.uk/ukpga/2025/10'
  order by o.created_at
  limit 1;
  if v_obligation is not null then
    insert into public.reg_control_links (organisation_id, obligation_id, kind, ref_id, created_by)
    select p_org, v_obligation, 'sop', x, (select auth.uid()) from unnest(p_sop_ids) x
    union all
    select p_org, v_obligation, 'checklist_template', x, (select auth.uid()) from unnest(p_template_ids) x
    on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.mlaw_link_pack(uuid, uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.mlaw_link_pack(uuid, uuid, uuid[], uuid[]) to authenticated;

create function public.mlaw_record_notice(p_org uuid, p_location uuid, p_notified_on date, p_reason text, p_note text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  perform private.mlaw_check(p_org, p_location);
  if p_notified_on is null or p_notified_on > private.org_today(p_org) or p_notified_on < date '2025-04-03' then
    raise exception 'Choose a date between 03/04/2025 and today' using errcode = '22023';
  end if;
  if p_reason is null or p_reason not in ('became_responsible', 'details_changed', 'no_longer_responsible') then
    raise exception 'Unknown reason' using errcode = '22023';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'Note too long' using errcode = '22023';
  end if;
  insert into public.mlaw_sia_notices (organisation_id, location_id, notified_on, reason, note, created_by)
  values (p_org, p_location, p_notified_on, p_reason, v_note, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.mlaw_record_notice(uuid, uuid, date, text, text) from public, anon;
grant execute on function public.mlaw_record_notice(uuid, uuid, date, text, text) to authenticated;

-- Per site the caller can reach: one row per procedure (0 evacuation, 1 invacuation, 2 lockdown,
-- 3 communication) once the pack exists, otherwise one row with a null procedure.
create function public.mlaw_readiness(p_org uuid)
returns table (
  location_id uuid, location_name text, expected_capacity integer, capacity_note text,
  drill_every_months smallint, pack_created_at timestamptz,
  procedure smallint, sop_id uuid, sop_published boolean, aware integer, staff integer,
  template_id uuid, last_drill_on date, last_notice_on date, last_notice_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date;
begin
  if not private.can_reg(p_org, 'regulatory.protect') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_today := private.org_today(p_org);
  return query
  with sites as (
    select l.id, l.name, s.expected_capacity, s.capacity_note, coalesce(s.drill_every_months, 6::smallint) as months,
           s.pack_created_at, s.sop_ids, s.drill_template_ids
    from public.locations l
    left join public.mlaw_sites s on s.location_id = l.id
    where l.organisation_id = p_org and l.archived_at is null and private.can_access_location(p_org, l.id)
  ),
  people as (
    select distinct ea.location_id, m.user_id
    from public.employee_assignments ea
    join public.memberships m on m.id = ea.membership_id
    where ea.organisation_id = p_org and m.status = 'active' and m.user_id is not null
      and (m.ends_on is null or m.ends_on >= v_today)
  ),
  rws as (
    select st.*, p.n::smallint as proc,
           case when st.pack_created_at is null then null else st.sop_ids[p.n + 1] end as sop,
           case when st.pack_created_at is null then null else st.drill_template_ids[p.n + 1] end as tpl
    from sites st
    cross join lateral (
      select g as n from generate_series(0, 3) g where st.pack_created_at is not null
      union all
      select null where st.pack_created_at is null
    ) p
  )
  select r.id, r.name, r.expected_capacity, r.capacity_note, r.months, r.pack_created_at,
         r.proc, r.sop,
         case when r.sop is null then null else coalesce(pub.version_id is not null, false) end,
         (select count(*)::int from people pe
          where pe.location_id = r.id and pub.version_id is not null
            and exists (select 1 from public.sop_acknowledgements a
                        where a.version_id = pub.version_id and a.user_id = pe.user_id)),
         (select count(*)::int from people pe where pe.location_id = r.id),
         r.tpl,
         (select max((cr.completed_at at time zone 'Europe/London')::date)
          from public.checklist_runs cr
          where cr.template_id = r.tpl and cr.location_id = r.id and cr.status = 'completed'),
         n.notified_on, n.reason
  from rws r
  left join lateral (
    select d.current_version_id as version_id
    from public.sop_documents d
    join public.sop_versions v on v.id = d.current_version_id and v.status = 'published'
    where d.id = r.sop and d.organisation_id = p_org and d.archived_at is null
  ) pub on true
  left join lateral (
    select x.notified_on, x.reason from public.mlaw_sia_notices x
    where x.location_id = r.id and x.organisation_id = p_org
    order by x.notified_on desc, x.created_at desc limit 1
  ) n on true
  order by r.name, r.id, r.proc nulls first;
end;
$$;
revoke all on function public.mlaw_readiness(uuid) from public, anon;
grant execute on function public.mlaw_readiness(uuid) to authenticated;
