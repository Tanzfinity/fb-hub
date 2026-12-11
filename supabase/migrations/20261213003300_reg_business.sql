-- Taventra Hub · Regulatory Intelligence R1 (4/5): each business's decisions, obligations and licences.
-- Design: docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md §5, §6, §10, §12.
--
--  * reg_assessments: the business's decision on a verified item (whole business or one property):
--    action_required, implemented or not_applicable. "Impact assessment required" is computed by
--    reg_awaiting_assessment(), never stored, so verification never fans rows out to every business.
--  * reg_obligations: requirements the business accepted, with review dates; reg_control_links points
--    an obligation or a licence condition at the business's own checks (references only, no copies).
--  * reg_licences + reg_licence_conditions: the business's own licences register. Conditions are the
--    business's own words from its licence ("From your licence"). Copies live in the private bucket
--    regulatory-licences at <org>/<licence>/<file>; signed URLs only.
--  * reg_notification_prefs: per person.
--  * Every change is kept as an immutable *_events row (update blocked; rows go only when the business
--    itself is deleted).
--  * Reads: regulatory.view in the business with the module on; a personal licence holder also reads
--    their own licence. Writes: only through these functions (regulatory.assess / regulatory.licences).
-- Tests: supabase/tests/regulatory_test.sql (G13–G22).

create or replace function private.can_reg(p_org uuid, p_perm text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select auth.uid()) is not null
     and private.module_member(p_org, 'regulatory_intelligence')
     and private.has_permission(p_org, p_perm);
end;
$$;
revoke all on function private.can_reg(uuid, text) from public, anon, authenticated;

-- Tables ----------------------------------------------------------------------------------------

create table public.reg_assessments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  item_id uuid not null references public.reg_items (id),
  location_id uuid references public.locations (id) on delete cascade,
  status text not null check (status in ('action_required', 'implemented', 'not_applicable')),
  area_keys text[] not null default '{}' check (cardinality(area_keys) <= 20),
  department_kinds text[] not null default '{}' check (cardinality(department_kinds) <= 20),
  notes text check (char_length(notes) <= 2000),
  decided_by uuid,
  decided_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reg_assessments_one_per_scope unique nulls not distinct (organisation_id, item_id, location_id)
);
comment on table public.reg_assessments is 'A business''s decision on a verified regulatory item. Written by reg_assess only.';
create index reg_assessments_item_idx on public.reg_assessments (item_id);
create index reg_assessments_location_idx on public.reg_assessments (location_id);

create table public.reg_assessment_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  assessment_id uuid not null references public.reg_assessments (id) on delete cascade,
  status text not null,
  area_keys text[] not null default '{}',
  department_kinds text[] not null default '{}',
  notes text,
  actor uuid,
  created_at timestamptz not null default now()
);
comment on table public.reg_assessment_events is 'History of a business''s regulatory decisions. Immutable.';
create index reg_assessment_events_org_idx on public.reg_assessment_events (organisation_id);
create index reg_assessment_events_assessment_idx on public.reg_assessment_events (assessment_id, created_at);

create table public.reg_obligations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  item_id uuid not null references public.reg_items (id),
  requirement text not null check (char_length(requirement) between 3 and 2000),
  jurisdictions text[] not null default '{}'
    check (jurisdictions <@ array['england', 'wales', 'scotland', 'northern_ireland']),
  business_types text[] not null default '{}' check (cardinality(business_types) <= 20),
  area_keys text[] not null default '{}' check (cardinality(area_keys) <= 20),
  department_kinds text[] not null default '{}' check (cardinality(department_kinds) <= 20),
  responsible_role text check (char_length(responsible_role) <= 120),
  effective_from date,
  evidence_expected text check (char_length(evidence_expected) <= 1000),
  review_frequency text not null default 'annual'
    check (review_frequency in ('none', 'monthly', 'quarterly', 'six_monthly', 'annual')),
  status text not null default 'action_required' check (status in ('action_required', 'implemented', 'retired')),
  review_due date,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.reg_obligations is 'Requirements a business accepted from a verified item. Written by reg_obligation_save only.';
create index reg_obligations_org_idx on public.reg_obligations (organisation_id, status);
create index reg_obligations_item_idx on public.reg_obligations (item_id);

create table public.reg_obligation_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  obligation_id uuid not null references public.reg_obligations (id) on delete cascade,
  snapshot jsonb not null,
  actor uuid,
  created_at timestamptz not null default now()
);
comment on table public.reg_obligation_events is 'History of a business''s obligations. Immutable.';
create index reg_obligation_events_org_idx on public.reg_obligation_events (organisation_id);
create index reg_obligation_events_obligation_idx on public.reg_obligation_events (obligation_id, created_at);

create table public.reg_licences (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid references public.locations (id) on delete cascade,
  type text not null check (type in ('premises', 'club_premises', 'personal', 'temporary_event', 'late_night_refreshment',
                                     'pavement', 'music', 'food_registration', 'gambling_permit', 'other',
                                     'premises_scotland', 'personal_scotland', 'occasional')),
  reference text check (char_length(reference) <= 120),
  issuing_authority text check (char_length(issuing_authority) <= 200),
  holder_membership_id uuid references public.memberships (id) on delete set null,
  holder_name text check (char_length(holder_name) <= 200),
  granted_on date,
  expires_on date,
  next_date_on date,
  next_date_kind text check (next_date_kind in ('fee', 'renewal')),
  status text not null default 'active'
    check (status in ('active', 'applied', 'varied', 'suspended', 'surrendered', 'expired')),
  item_ids uuid[] not null default '{}' check (cardinality(item_ids) <= 20),
  file_path text check (char_length(file_path) <= 300),
  notes text check (char_length(notes) <= 2000),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_on is null or granted_on is null or expires_on >= granted_on)
);
comment on table public.reg_licences is 'The business''s own licences. expires_on null = does not expire. Written by reg_licence_* functions only.';
create index reg_licences_org_idx on public.reg_licences (organisation_id);
create index reg_licences_location_idx on public.reg_licences (location_id);
create index reg_licences_holder_idx on public.reg_licences (holder_membership_id);

create table public.reg_licence_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  licence_id uuid not null references public.reg_licences (id) on delete cascade,
  kind text not null check (kind in ('saved', 'file_added', 'reminder_60', 'reminder_14')),
  snapshot jsonb not null default '{}',
  actor uuid,
  created_at timestamptz not null default now()
);
comment on table public.reg_licence_events is 'History of a licence, including reminders sent. Immutable.';
create index reg_licence_events_org_idx on public.reg_licence_events (organisation_id);
create index reg_licence_events_licence_idx on public.reg_licence_events (licence_id, kind);

create table public.reg_licence_conditions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  licence_id uuid not null references public.reg_licences (id) on delete cascade,
  number text check (char_length(number) <= 20),
  text text not null check (char_length(text) between 1 and 4000),
  obligation_id uuid references public.reg_obligations (id) on delete set null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.reg_licence_conditions is 'Conditions as written on the business''s licence (the business''s own words).';
create index reg_licence_conditions_org_idx on public.reg_licence_conditions (organisation_id);
create index reg_licence_conditions_licence_idx on public.reg_licence_conditions (licence_id);
create index reg_licence_conditions_obligation_idx on public.reg_licence_conditions (obligation_id);

create table public.reg_control_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  obligation_id uuid references public.reg_obligations (id) on delete cascade,
  condition_id uuid references public.reg_licence_conditions (id) on delete cascade,
  kind text not null check (kind in ('checklist_template', 'audit_template', 'sop', 'haccp_plan', 'mt_asset',
                                     'certificate_type', 'refusals_log')),
  ref_id uuid not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (num_nonnulls(obligation_id, condition_id) = 1),
  constraint reg_control_links_unique unique nulls not distinct (obligation_id, condition_id, kind, ref_id)
);
comment on table public.reg_control_links is 'Points an obligation or licence condition at the business''s own check. References only.';
create index reg_control_links_org_idx on public.reg_control_links (organisation_id);
create index reg_control_links_condition_idx on public.reg_control_links (condition_id);

create table public.reg_notification_prefs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  categories text[] not null default '{}'
    check (categories <@ array['food_safety', 'health_safety', 'fire_safety', 'employment', 'licensing', 'environment',
                               'data_protection', 'accessibility', 'consumer', 'industry_guidance', 'other']),
  digest boolean not null default true,
  effective_reminders boolean not null default true,
  last_seen_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id)
);
comment on table public.reg_notification_prefs is 'A person''s Regulatory Intelligence notification choices. Empty categories = all.';
create index reg_notification_prefs_user_idx on public.reg_notification_prefs (user_id);

create trigger reg_assessment_events_immutable before update on public.reg_assessment_events
  for each row execute function private.reg_immutable();
create trigger reg_obligation_events_immutable before update on public.reg_obligation_events
  for each row execute function private.reg_immutable();
create trigger reg_licence_events_immutable before update on public.reg_licence_events
  for each row execute function private.reg_immutable();

-- Access ----------------------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['reg_assessments', 'reg_assessment_events', 'reg_obligations', 'reg_obligation_events',
                           'reg_control_links', 'reg_licence_events', 'reg_licence_conditions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy "Regulatory readers can read" on public.%I for select to authenticated
      using (coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.view')), false)
             and coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false))$p$, t);
  end loop;
end
$$;

alter table public.reg_licences enable row level security;
revoke all on public.reg_licences from public, anon, authenticated;
grant select on public.reg_licences to authenticated;
create policy "Regulatory readers and the holder can read" on public.reg_licences for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('regulatory_intelligence')), false)
         and (coalesce(organisation_id in (select private.rls_permission_orgs('regulatory.view')), false)
              or coalesce(holder_membership_id in (select m.membership_id from private.rls_my_memberships() m), false)));

alter table public.reg_notification_prefs enable row level security;
revoke all on public.reg_notification_prefs from public, anon, authenticated;
grant select on public.reg_notification_prefs to authenticated;
create policy "People read their own preferences" on public.reg_notification_prefs for select to authenticated
  using (user_id = (select auth.uid()));

-- Shared checks ---------------------------------------------------------------------------------

-- The referenced record must belong to the business (42501 otherwise).
create or replace function private.reg_check_ref(p_org uuid, p_kind text, p_ref uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ok boolean;
begin
  ok := case p_kind
    when 'checklist_template' then exists (select 1 from public.checklist_templates x where x.id = p_ref and x.organisation_id = p_org)
    when 'audit_template' then exists (select 1 from public.au_templates x where x.id = p_ref and x.organisation_id = p_org)
    when 'sop' then exists (select 1 from public.sop_documents x where x.id = p_ref and x.organisation_id = p_org)
    when 'haccp_plan' then exists (select 1 from public.fs_haccp_plans x where x.id = p_ref and x.organisation_id = p_org)
    when 'mt_asset' then exists (select 1 from public.mt_assets x where x.id = p_ref and x.organisation_id = p_org)
    when 'certificate_type' then exists (select 1 from public.qualification_types x where x.id = p_ref and x.organisation_id = p_org)
    when 'refusals_log' then exists (select 1 from public.locations x where x.id = p_ref and x.organisation_id = p_org)
    else null end;
  if ok is null then
    raise exception 'invalid_kind' using errcode = 'P0001';
  end if;
  if not ok then
    raise exception 'That record is not in this business.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.reg_check_ref(uuid, text, uuid) from public, anon, authenticated;

create or replace function private.reg_text_array(p jsonb, p_key text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array(select jsonb_array_elements_text(p -> p_key)), '{}')
  where jsonb_typeof(p -> p_key) = 'array'
  union all select '{}'::text[] where jsonb_typeof(p -> p_key) is distinct from 'array'
  limit 1;
$$;
revoke all on function private.reg_text_array(jsonb, text) from public, anon, authenticated;

-- Assessments and obligations -------------------------------------------------------------------

create or replace function public.reg_assess(p_org uuid, p_item uuid, p_location uuid, p_status text,
                                             p_areas text[], p_kinds text[], p_notes text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  if not private.can_reg(p_org, 'regulatory.assess') then
    raise exception 'You cannot make regulatory decisions here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_items where id = p_item and status = 'verified') then
    raise exception 'regulatory.errors.notVerified' using errcode = 'P0001';
  end if;
  if p_status is null or p_status not in ('action_required', 'implemented', 'not_applicable') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_location is not null and not exists (select 1 from public.locations
                                            where id = p_location and organisation_id = p_org) then
    raise exception 'That property is not in this business.' using errcode = '42501';
  end if;
  if v_notes is not null and char_length(v_notes) > 2000 then
    raise exception 'invalid_notes' using errcode = 'P0001';
  end if;
  insert into public.reg_assessments (organisation_id, item_id, location_id, status, area_keys, department_kinds,
                                      notes, decided_by, decided_at)
  values (p_org, p_item, p_location, p_status, coalesce(p_areas, '{}'), coalesce(p_kinds, '{}'), v_notes,
          (select auth.uid()), now())
  on conflict (organisation_id, item_id, location_id) do update
    set status = excluded.status, area_keys = excluded.area_keys, department_kinds = excluded.department_kinds,
        notes = excluded.notes, decided_by = excluded.decided_by, decided_at = now(), updated_at = now()
  returning id into v_id;
  insert into public.reg_assessment_events (organisation_id, assessment_id, status, area_keys, department_kinds, notes, actor)
  values (p_org, v_id, p_status, coalesce(p_areas, '{}'), coalesce(p_kinds, '{}'), v_notes, (select auth.uid()));
  return v_id;
end;
$$;

create or replace function public.reg_obligation_save(p_org uuid, p_obligation jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_obligation ->> 'id', '')::uuid;
  v_item uuid := nullif(p_obligation ->> 'item_id', '')::uuid;
  r public.reg_obligations%rowtype;
begin
  if not private.can_reg(p_org, 'regulatory.assess') then
    raise exception 'You cannot change obligations here.' using errcode = '42501';
  end if;
  if v_id is not null and not exists (select 1 from public.reg_obligations where id = v_id and organisation_id = p_org) then
    raise exception 'That obligation is not in this business.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_items where id = v_item and status = 'verified') then
    raise exception 'regulatory.errors.notVerified' using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.reg_obligations (organisation_id, item_id, requirement, created_by)
    values (p_org, v_item, btrim(coalesce(p_obligation ->> 'requirement', '')), (select auth.uid()))
    returning id into v_id;
  end if;
  update public.reg_obligations set
    item_id = v_item,
    requirement = btrim(coalesce(p_obligation ->> 'requirement', requirement)),
    jurisdictions = private.reg_text_array(p_obligation, 'jurisdictions'),
    business_types = private.reg_text_array(p_obligation, 'business_types'),
    area_keys = private.reg_text_array(p_obligation, 'area_keys'),
    department_kinds = private.reg_text_array(p_obligation, 'department_kinds'),
    responsible_role = nullif(btrim(coalesce(p_obligation ->> 'responsible_role', '')), ''),
    effective_from = nullif(p_obligation ->> 'effective_from', '')::date,
    evidence_expected = nullif(btrim(coalesce(p_obligation ->> 'evidence_expected', '')), ''),
    review_frequency = coalesce(nullif(p_obligation ->> 'review_frequency', ''), 'annual'),
    status = coalesce(nullif(p_obligation ->> 'status', ''), 'action_required'),
    review_due = nullif(p_obligation ->> 'review_due', '')::date,
    updated_at = now()
  where id = v_id
  returning * into r;
  insert into public.reg_obligation_events (organisation_id, obligation_id, snapshot, actor)
  values (p_org, v_id, to_jsonb(r) - 'organisation_id', (select auth.uid()));
  return v_id;
end;
$$;

create or replace function public.reg_control_link(p_org uuid, p_obligation uuid, p_kind text, p_ref uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_reg(p_org, 'regulatory.assess') then
    raise exception 'You cannot link checks here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_obligations where id = p_obligation and organisation_id = p_org) then
    raise exception 'That obligation is not in this business.' using errcode = '42501';
  end if;
  perform private.reg_check_ref(p_org, p_kind, p_ref);
  if coalesce(p_on, false) then
    insert into public.reg_control_links (organisation_id, obligation_id, kind, ref_id, created_by)
    values (p_org, p_obligation, p_kind, p_ref, (select auth.uid()))
    on conflict on constraint reg_control_links_unique do nothing;
  else
    delete from public.reg_control_links
    where organisation_id = p_org and obligation_id = p_obligation and kind = p_kind and ref_id = p_ref;
  end if;
end;
$$;

create or replace function public.reg_condition_link(p_org uuid, p_condition uuid, p_kind text, p_ref uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_licence_conditions where id = p_condition and organisation_id = p_org) then
    raise exception 'That condition is not in this business.' using errcode = '42501';
  end if;
  perform private.reg_check_ref(p_org, p_kind, p_ref);
  if coalesce(p_on, false) then
    insert into public.reg_control_links (organisation_id, condition_id, kind, ref_id, created_by)
    values (p_org, p_condition, p_kind, p_ref, (select auth.uid()))
    on conflict on constraint reg_control_links_unique do nothing;
  else
    delete from public.reg_control_links
    where organisation_id = p_org and condition_id = p_condition and kind = p_kind and ref_id = p_ref;
  end if;
end;
$$;

create or replace function public.reg_prefs_save(p_org uuid, p_prefs jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_reg(p_org, 'regulatory.view') then
    raise exception 'You cannot use Regulatory Intelligence here.' using errcode = '42501';
  end if;
  insert into public.reg_notification_prefs (organisation_id, user_id) values (p_org, (select auth.uid()))
  on conflict (organisation_id, user_id) do nothing;
  update public.reg_notification_prefs set
    categories = case when p_prefs ? 'categories' then private.reg_text_array(p_prefs, 'categories') else categories end,
    digest = coalesce((p_prefs ->> 'digest')::boolean, digest),
    effective_reminders = coalesce((p_prefs ->> 'effective_reminders')::boolean, effective_reminders),
    last_seen_at = case when coalesce((p_prefs ->> 'seen')::boolean, false) then now() else last_seen_at end,
    updated_at = now()
  where organisation_id = p_org and user_id = (select auth.uid());
end;
$$;

-- Verified items the business has not decided on, for its properties' nations. When any property has
-- no nation (or there are none), every verified item is listed: nothing is assumed not to apply.
create or replace function public.reg_awaiting_assessment(p_org uuid)
returns table (item_id uuid, title text, category text, verified_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_nations text[];
  v_unknown boolean;
begin
  if not private.can_reg(p_org, 'regulatory.view') then
    raise exception 'You cannot use Regulatory Intelligence here.' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct l.nation) filter (where l.nation is not null), '{}'),
         count(*) = 0 or bool_or(l.nation is null)
  into v_nations, v_unknown
  from public.locations l
  where l.organisation_id = p_org and l.archived_at is null;
  return query
  select i.id, i.title, i.categories[1],
         (select max(v.created_at) from public.reg_verifications v
          join public.reg_item_versions iv on iv.id = v.version_id
          where iv.item_id = i.id and v.decision = 'verified')
  from public.reg_items i
  where i.status = 'verified'
    and (v_unknown or cardinality(i.jurisdictions) = 0 or i.jurisdictions && v_nations)
    and not exists (select 1 from public.reg_assessments a where a.organisation_id = p_org and a.item_id = i.id)
  order by i.first_seen_at desc;
end;
$$;

-- Licences --------------------------------------------------------------------------------------

create or replace function public.reg_licence_save(p_org uuid, p_licence jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_licence ->> 'id', '')::uuid;
  v_location uuid := nullif(p_licence ->> 'location_id', '')::uuid;
  v_holder uuid := nullif(p_licence ->> 'holder_membership_id', '')::uuid;
  v_items uuid[] := coalesce(array(select jsonb_array_elements_text(p_licence -> 'item_ids')::uuid
                                   where jsonb_typeof(p_licence -> 'item_ids') = 'array'), '{}');
  r public.reg_licences%rowtype;
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if v_id is not null and not exists (select 1 from public.reg_licences where id = v_id and organisation_id = p_org) then
    raise exception 'That licence is not in this business.' using errcode = '42501';
  end if;
  if v_location is not null and not exists (select 1 from public.locations where id = v_location and organisation_id = p_org) then
    raise exception 'That property is not in this business.' using errcode = '42501';
  end if;
  if v_holder is not null and not exists (select 1 from public.memberships where id = v_holder and organisation_id = p_org) then
    raise exception 'That person is not in this business.' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_items) x where not exists (select 1 from public.reg_items i where i.id = x)) then
    raise exception 'invalid_item' using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.reg_licences (organisation_id, type, created_by)
    values (p_org, p_licence ->> 'type', (select auth.uid()))
    returning id into v_id;
  end if;
  update public.reg_licences set
    location_id = v_location,
    type = p_licence ->> 'type',
    reference = nullif(btrim(coalesce(p_licence ->> 'reference', '')), ''),
    issuing_authority = nullif(btrim(coalesce(p_licence ->> 'issuing_authority', '')), ''),
    holder_membership_id = v_holder,
    holder_name = nullif(btrim(coalesce(p_licence ->> 'holder_name', '')), ''),
    granted_on = nullif(p_licence ->> 'granted_on', '')::date,
    expires_on = nullif(p_licence ->> 'expires_on', '')::date,
    next_date_on = nullif(p_licence ->> 'next_date_on', '')::date,
    next_date_kind = nullif(p_licence ->> 'next_date_kind', ''),
    status = coalesce(nullif(p_licence ->> 'status', ''), 'active'),
    item_ids = v_items,
    notes = nullif(btrim(coalesce(p_licence ->> 'notes', '')), ''),
    updated_at = now()
  where id = v_id
  returning * into r;
  insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot, actor)
  values (p_org, v_id, 'saved', to_jsonb(r) - 'organisation_id', (select auth.uid()));
  return v_id;
end;
$$;

create or replace function public.reg_licence_condition_save(p_org uuid, p_condition jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_condition ->> 'id', '')::uuid;
  v_licence uuid := nullif(p_condition ->> 'licence_id', '')::uuid;
  v_obligation uuid := nullif(p_condition ->> 'obligation_id', '')::uuid;
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_licences where id = v_licence and organisation_id = p_org) then
    raise exception 'That licence is not in this business.' using errcode = '42501';
  end if;
  if v_id is not null and not exists (select 1 from public.reg_licence_conditions
                                      where id = v_id and organisation_id = p_org and licence_id = v_licence) then
    raise exception 'That condition is not in this business.' using errcode = '42501';
  end if;
  if v_obligation is not null and not exists (select 1 from public.reg_obligations
                                              where id = v_obligation and organisation_id = p_org) then
    raise exception 'That obligation is not in this business.' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.reg_licence_conditions (organisation_id, licence_id, number, text, obligation_id, created_by)
    values (p_org, v_licence, nullif(btrim(coalesce(p_condition ->> 'number', '')), ''),
            btrim(coalesce(p_condition ->> 'text', '')), v_obligation, (select auth.uid()))
    returning id into v_id;
  else
    update public.reg_licence_conditions set
      number = nullif(btrim(coalesce(p_condition ->> 'number', '')), ''),
      text = btrim(coalesce(p_condition ->> 'text', '')),
      obligation_id = v_obligation,
      updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.reg_licence_condition_delete(p_org uuid, p_condition uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  delete from public.reg_licence_conditions where id = p_condition and organisation_id = p_org;
  if not found then
    raise exception 'That condition is not in this business.' using errcode = '42501';
  end if;
end;
$$;

-- Records the uploaded copy; the file must already be in this licence's folder.
create or replace function public.reg_licence_file_set(p_org uuid, p_licence uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.can_reg(p_org, 'regulatory.licences') then
    raise exception 'You cannot change licences here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.reg_licences where id = p_licence and organisation_id = p_org) then
    raise exception 'That licence is not in this business.' using errcode = '42501';
  end if;
  if p_path is null or p_path !~ ('^' || p_org || '/' || p_licence || '/[A-Za-z0-9._-]{1,120}$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'regulatory-licences' and o.name = p_path) then
    raise exception 'invalid_path' using errcode = 'P0001';
  end if;
  update public.reg_licences set file_path = p_path, updated_at = now() where id = p_licence;
  insert into public.reg_licence_events (organisation_id, licence_id, kind, snapshot, actor)
  values (p_org, p_licence, 'file_added', jsonb_build_object('file_path', p_path), (select auth.uid()));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['public.reg_assess(uuid, uuid, uuid, text, text[], text[], text)',
                           'public.reg_obligation_save(uuid, jsonb)',
                           'public.reg_control_link(uuid, uuid, text, uuid, boolean)',
                           'public.reg_condition_link(uuid, uuid, text, uuid, boolean)',
                           'public.reg_prefs_save(uuid, jsonb)', 'public.reg_awaiting_assessment(uuid)',
                           'public.reg_licence_save(uuid, jsonb)', 'public.reg_licence_condition_save(uuid, jsonb)',
                           'public.reg_licence_condition_delete(uuid, uuid)',
                           'public.reg_licence_file_set(uuid, uuid, text)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$$;

-- Storage: private bucket for licence copies -----------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('regulatory-licences', 'regulatory-licences', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Licence copies: licence managers upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'regulatory-licences'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('regulatory_intelligence')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('regulatory.licences')), false)
    and exists (select 1 from public.reg_licences l
                where l.id = private.try_uuid((storage.foldername(name))[2])
                  and l.organisation_id = private.try_uuid((storage.foldername(name))[1]))
  );

create policy "Licence copies: regulatory readers read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'regulatory-licences'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('regulatory_intelligence')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('regulatory.view')), false)
  );

create policy "Licence copies: licence managers remove unused files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'regulatory-licences'
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_module_orgs('regulatory_intelligence')), false)
    and coalesce(private.try_uuid((storage.foldername(name))[1]) in (select private.rls_permission_orgs('regulatory.licences')), false)
    and not exists (select 1 from public.reg_licences l where l.file_path = storage.objects.name)
  );
