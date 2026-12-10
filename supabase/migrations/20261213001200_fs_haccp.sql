-- Taventra Hub · HACCP plans (HACCP and supplier approval, task 3; 10/12/2026).
-- Design: docs/superpowers/specs/2026-12-10-haccp-supplier-approval-design.md §5.3–5.4.
--
-- One HACCP plan per property, built around the seven principles of Reg. (EC) 852/2004 Art. 5:
-- process steps, their hazards and control measures, critical control points (CCPs) with critical
-- limits, monitoring, corrective action and verification, and the records that show monitoring
-- (links to fridges and freezers, cleaning tasks and delivery checks the app already holds).
--
--   * Versions: one draft at a time per plan; publishing makes the draft the plan in force and the
--     previous published version superseded. Published and superseded versions, their steps,
--     hazards, CCPs and links can never change (trigger), so the plan an inspector saw stays
--     exactly as it was. Changes start a new draft copied from the published version.
--   * The client sends the whole draft as JSON (the HaccpDraft shape in src/modules/food-safety);
--     fs_haccp_save_draft validates it and replaces the draft's rows in one transaction.
--   * Reading: Food safety staff (record or manage) at a property they can access. Writing:
--     food_safety.manage at that property, only through the functions below.
--   * fs_haccp_changes: changes that should trigger a review (new dish, supplier, equipment,
--     process). Each one emits haccp.review_triggered.
--   * fs_haccp_ccp_monitoring: per CCP, readings expected and taken, out-of-range readings, missed
--     cleaning and rejected deliveries in a period, by the same rules as the food safety report.
--   * Business events haccp.version_published and haccp.review_triggered (AI Core).

-- Tables ----------------------------------------------------------------------------------------

create table public.fs_haccp_plans (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null unique,
  nation text not null check (nation in ('england', 'wales', 'northern_ireland', 'scotland')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fs_haccp_plans_org_loc_idx on public.fs_haccp_plans (organisation_id, location_id);
create index fs_haccp_plans_by_idx on public.fs_haccp_plans (created_by);

create table public.fs_haccp_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  plan_id uuid not null references public.fs_haccp_plans (id) on delete cascade,
  version_no int not null check (version_no >= 1),
  status text not null default 'draft' check (status in ('draft', 'published', 'superseded')),
  scope text not null default '' check (char_length(scope) <= 2000),
  team_member_ids uuid[] not null default '{}' check (cardinality(team_member_ids) <= 50),
  guide text not null default 'none' check (guide in ('sfbb', 'cooksafe', 'safe_catering', 'none')),
  prerequisites jsonb not null default '{}'::jsonb
    check (jsonb_typeof(prerequisites) = 'object' and pg_column_size(prerequisites) <= 4096),
  review_due_on date,
  published_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (plan_id, version_no),
  check (status = 'draft' or (published_at is not null and review_due_on is not null))
);
create unique index fs_haccp_versions_one_draft on public.fs_haccp_versions (plan_id) where status = 'draft';
create index fs_haccp_versions_org_loc_idx on public.fs_haccp_versions (organisation_id, location_id);
create index fs_haccp_versions_published_by_idx on public.fs_haccp_versions (published_by);
create index fs_haccp_versions_created_by_idx on public.fs_haccp_versions (created_by);

create table public.fs_haccp_steps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version_id uuid not null references public.fs_haccp_versions (id) on delete cascade,
  position int not null check (position between 0 and 99),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 1000),
  unique (version_id, position)
);
create index fs_haccp_steps_org_loc_idx on public.fs_haccp_steps (organisation_id, location_id);

create table public.fs_haccp_hazards (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version_id uuid not null references public.fs_haccp_versions (id) on delete cascade,
  step_id uuid not null references public.fs_haccp_steps (id) on delete cascade,
  position int not null check (position between 0 and 99),
  hazard_type text not null check (hazard_type in ('microbiological', 'chemical', 'physical', 'allergen')),
  description text not null default '' check (char_length(description) <= 500),
  control_measure text not null default '' check (char_length(control_measure) <= 500)
);
create index fs_haccp_hazards_step_idx on public.fs_haccp_hazards (step_id);
create index fs_haccp_hazards_version_idx on public.fs_haccp_hazards (version_id);
create index fs_haccp_hazards_org_loc_idx on public.fs_haccp_hazards (organisation_id, location_id);

create table public.fs_haccp_ccps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version_id uuid not null references public.fs_haccp_versions (id) on delete cascade,
  step_id uuid not null unique references public.fs_haccp_steps (id) on delete cascade,
  critical_limit text not null default '' check (char_length(critical_limit) <= 300),
  limit_value numeric(8,2),
  limit_unit text check (limit_unit is null or limit_unit in ('°C', 'minutes', 'hours', 'pH', 'other')),
  monitoring text not null default '' check (char_length(monitoring) <= 500),
  frequency text not null default '' check (char_length(frequency) <= 120),
  responsible text not null default '' check (char_length(responsible) <= 120),
  corrective_action text not null default '' check (char_length(corrective_action) <= 500),
  verification text not null default '' check (char_length(verification) <= 500)
);
create index fs_haccp_ccps_version_idx on public.fs_haccp_ccps (version_id);
create index fs_haccp_ccps_org_loc_idx on public.fs_haccp_ccps (organisation_id, location_id);

create table public.fs_haccp_ccp_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  version_id uuid not null references public.fs_haccp_versions (id) on delete cascade,
  ccp_id uuid not null references public.fs_haccp_ccps (id) on delete cascade,
  link_type text not null check (link_type in ('equipment', 'cleaning_task', 'deliveries')),
  equipment_id uuid references public.fs_equipment (id),
  cleaning_task_id uuid references public.fs_cleaning_tasks (id),
  check ((link_type = 'equipment' and equipment_id is not null and cleaning_task_id is null)
      or (link_type = 'cleaning_task' and cleaning_task_id is not null and equipment_id is null)
      or (link_type = 'deliveries' and equipment_id is null and cleaning_task_id is null))
);
create index fs_haccp_ccp_links_ccp_idx on public.fs_haccp_ccp_links (ccp_id);
create index fs_haccp_ccp_links_version_idx on public.fs_haccp_ccp_links (version_id);
create index fs_haccp_ccp_links_org_loc_idx on public.fs_haccp_ccp_links (organisation_id, location_id);
create index fs_haccp_ccp_links_equipment_idx on public.fs_haccp_ccp_links (equipment_id);
create index fs_haccp_ccp_links_cleaning_idx on public.fs_haccp_ccp_links (cleaning_task_id);

create table public.fs_haccp_changes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  plan_id uuid not null references public.fs_haccp_plans (id) on delete cascade,
  change_kind text not null check (change_kind in ('dish', 'supplier', 'equipment', 'process', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  recorded_by uuid references auth.users (id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index fs_haccp_changes_plan_idx on public.fs_haccp_changes (plan_id, recorded_at desc);
create index fs_haccp_changes_org_loc_idx on public.fs_haccp_changes (organisation_id, location_id);
create index fs_haccp_changes_by_idx on public.fs_haccp_changes (recorded_by);

comment on table public.fs_haccp_plans is 'One HACCP plan per property. Written only through the fs_haccp_* functions.';
comment on table public.fs_haccp_versions is
  'HACCP plan versions: one draft at a time; published and superseded versions (and their rows) never change.';
comment on table public.fs_haccp_changes is 'Changes that should prompt a HACCP review (emits haccp.review_triggered).';

-- Grants and read policies (Food safety staff at a property they can access) --------------------

do $$
declare t text;
begin
  foreach t in array array['fs_haccp_plans', 'fs_haccp_versions', 'fs_haccp_steps', 'fs_haccp_hazards',
                           'fs_haccp_ccps', 'fs_haccp_ccp_links', 'fs_haccp_changes']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$
      create policy "Food safety staff can view HACCP plans at their properties"
        on public.%I for select to authenticated
        using (
          coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
          and (coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.record')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false))
          and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
               or coalesce((organisation_id, location_id) in
                           (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
        )$p$, t);
  end loop;
end;
$$;

-- Immutability ----------------------------------------------------------------------------------
-- Rows of a version that is not a draft cannot be changed or deleted. Deletes cascading from a
-- deleted property or organisation (trigger depth > 1) are allowed.

create function private.fs_haccp_version_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'draft' then
      return new;
    end if;
    if old.status = 'published' and new.status = 'superseded'
       and (to_jsonb(old) - 'status') = (to_jsonb(new) - 'status') then
      return new;
    end if;
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  if old.status <> 'draft' and pg_trigger_depth() < 2 then
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
revoke all on function private.fs_haccp_version_guard() from public, anon, authenticated;

create trigger fs_haccp_versions_guard before update or delete on public.fs_haccp_versions
  for each row execute function private.fs_haccp_version_guard();

create function private.fs_haccp_row_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  select v.status into v_status from public.fs_haccp_versions v where v.id = old.version_id;
  if v_status is not null and v_status <> 'draft' and (tg_op = 'UPDATE' or pg_trigger_depth() < 2) then
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' then
    return new;
  end if;
  return old;
end;
$$;
revoke all on function private.fs_haccp_row_guard() from public, anon, authenticated;

create trigger fs_haccp_steps_guard before update or delete on public.fs_haccp_steps
  for each row execute function private.fs_haccp_row_guard();
create trigger fs_haccp_hazards_guard before update or delete on public.fs_haccp_hazards
  for each row execute function private.fs_haccp_row_guard();
create trigger fs_haccp_ccps_guard before update or delete on public.fs_haccp_ccps
  for each row execute function private.fs_haccp_row_guard();
create trigger fs_haccp_ccp_links_guard before update or delete on public.fs_haccp_ccp_links
  for each row execute function private.fs_haccp_row_guard();

-- Helpers ---------------------------------------------------------------------------------------

create function private.fs_can_at(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'food_safety')
     and (private.has_permission(p_org, p_perm)
          or (p_perm = 'food_safety.record' and private.has_permission(p_org, 'food_safety.manage')))
     and private.can_access_location(p_org, p_location);
$$;
revoke all on function private.fs_can_at(uuid, uuid, text) from public, anon, authenticated;

-- Replace a draft version's header and rows with the client's HaccpDraft JSON.
create function private.fs_haccp_write_draft(p_version uuid, p_draft jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fs_haccp_versions;
  d jsonb := p_draft;
  s jsonb; h jsonb; c jsonb; l jsonb;
  s_pos int; h_pos int;
  v_step uuid; v_ccp uuid; v_link_id uuid;
  v_team uuid[];
begin
  select * into v from public.fs_haccp_versions where id = p_version for update;
  if v.id is null or v.status <> 'draft' then
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  if d is null or jsonb_typeof(d) <> 'object'
     or jsonb_typeof(coalesce(d->'steps', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(d->'steps', '[]'::jsonb)) > 40
     or (d ? 'prerequisites' and jsonb_typeof(d->'prerequisites') not in ('object', 'null')) then
    raise exception 'invalid_draft' using errcode = 'P0001';
  end if;
  select coalesce(array_agg(x::uuid), '{}') into v_team
  from jsonb_array_elements_text(coalesce(d->'team_member_ids', '[]'::jsonb)) x;
  if exists (select 1 from unnest(v_team) m
             where not exists (select 1 from public.memberships ms
                               where ms.id = m and ms.organisation_id = v.organisation_id)) then
    raise exception 'invalid_draft' using errcode = 'P0001';
  end if;

  update public.fs_haccp_versions set
    scope = coalesce(d->>'scope', ''),
    guide = coalesce(nullif(d->>'guide', ''), 'none'),
    prerequisites = coalesce(nullif(d->'prerequisites', 'null'::jsonb), '{}'::jsonb),
    team_member_ids = v_team
  where id = v.id;

  delete from public.fs_haccp_steps where version_id = v.id;

  for s, s_pos in select e, o::int - 1 from jsonb_array_elements(coalesce(d->'steps', '[]'::jsonb)) with ordinality as x(e, o)
  loop
    if jsonb_typeof(s) <> 'object'
       or jsonb_typeof(coalesce(s->'hazards', '[]'::jsonb)) <> 'array'
       or jsonb_array_length(coalesce(s->'hazards', '[]'::jsonb)) > 20 then
      raise exception 'invalid_draft' using errcode = 'P0001';
    end if;
    insert into public.fs_haccp_steps (organisation_id, location_id, version_id, position, name, description)
    values (v.organisation_id, v.location_id, v.id, s_pos, btrim(coalesce(s->>'name', '')), coalesce(s->>'description', ''))
    returning id into v_step;

    for h, h_pos in select e, o::int - 1 from jsonb_array_elements(coalesce(s->'hazards', '[]'::jsonb)) with ordinality as x(e, o)
    loop
      insert into public.fs_haccp_hazards (organisation_id, location_id, version_id, step_id, position, hazard_type,
                                           description, control_measure)
      values (v.organisation_id, v.location_id, v.id, v_step, h_pos, h->>'type', coalesce(h->>'description', ''),
              coalesce(h->>'control', ''));
    end loop;

    c := s->'ccp';
    if c is not null and jsonb_typeof(c) = 'object' then
      if jsonb_typeof(coalesce(c->'links', '[]'::jsonb)) <> 'array'
         or jsonb_array_length(coalesce(c->'links', '[]'::jsonb)) > 10 then
        raise exception 'invalid_draft' using errcode = 'P0001';
      end if;
      insert into public.fs_haccp_ccps (organisation_id, location_id, version_id, step_id, critical_limit, limit_value,
        limit_unit, monitoring, frequency, responsible, corrective_action, verification)
      values (v.organisation_id, v.location_id, v.id, v_step, coalesce(c->>'critical_limit', ''),
        nullif(c->>'limit_value', '')::numeric, nullif(c->>'limit_unit', ''), coalesce(c->>'monitoring', ''),
        coalesce(c->>'frequency', ''), coalesce(c->>'responsible', ''), coalesce(c->>'corrective_action', ''),
        coalesce(c->>'verification', ''))
      returning id into v_ccp;

      for l in select e from jsonb_array_elements(coalesce(c->'links', '[]'::jsonb)) x(e)
      loop
        v_link_id := nullif(l->>'id', '')::uuid;
        if (l->>'type') = 'equipment' and not exists (
              select 1 from public.fs_equipment q where q.id = v_link_id
              and q.organisation_id = v.organisation_id and q.location_id = v.location_id) then
          raise exception 'invalid_link' using errcode = 'P0001';
        elsif (l->>'type') = 'cleaning_task' and not exists (
              select 1 from public.fs_cleaning_tasks q where q.id = v_link_id
              and q.organisation_id = v.organisation_id and q.location_id = v.location_id) then
          raise exception 'invalid_link' using errcode = 'P0001';
        end if;
        insert into public.fs_haccp_ccp_links (organisation_id, location_id, version_id, ccp_id, link_type,
                                               equipment_id, cleaning_task_id)
        values (v.organisation_id, v.location_id, v.id, v_ccp, l->>'type',
                case when l->>'type' = 'equipment' then v_link_id end,
                case when l->>'type' = 'cleaning_task' then v_link_id end);
      end loop;
    end if;
  end loop;
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
       or wrong_object_type or unique_violation then
    raise exception 'invalid_draft' using errcode = 'P0001';
end;
$$;
revoke all on function private.fs_haccp_write_draft(uuid, jsonb) from public, anon, authenticated;

-- A version as HaccpDraft JSON (used to copy the published version into a new draft).
create function private.fs_haccp_version_json(p_version uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'scope', v.scope, 'guide', v.guide, 'prerequisites', v.prerequisites, 'team_member_ids', to_jsonb(v.team_member_ids),
    'steps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', s.name, 'description', s.description,
        'hazards', coalesce((select jsonb_agg(jsonb_build_object('type', h.hazard_type, 'description', h.description,
                                                                 'control', h.control_measure) order by h.position)
                             from public.fs_haccp_hazards h where h.step_id = s.id), '[]'::jsonb),
        'ccp', (select jsonb_build_object('critical_limit', c.critical_limit, 'limit_value', c.limit_value,
                  'limit_unit', c.limit_unit, 'monitoring', c.monitoring, 'frequency', c.frequency,
                  'responsible', c.responsible, 'corrective_action', c.corrective_action,
                  'verification', c.verification,
                  'links', coalesce((select jsonb_agg(jsonb_build_object('type', k.link_type,
                                       'id', coalesce(k.equipment_id, k.cleaning_task_id)) order by k.id)
                                     from public.fs_haccp_ccp_links k where k.ccp_id = c.id), '[]'::jsonb))
                from public.fs_haccp_ccps c where c.step_id = s.id))
        order by s.position)
      from public.fs_haccp_steps s where s.version_id = v.id), '[]'::jsonb))
  from public.fs_haccp_versions v where v.id = p_version;
$$;
revoke all on function private.fs_haccp_version_json(uuid) from public, anon, authenticated;

-- Functions -------------------------------------------------------------------------------------

create function public.fs_haccp_start(p_org uuid, p_location uuid, p_nation text, p_draft jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan uuid;
  v_version uuid;
begin
  if not private.fs_can_at(p_org, p_location, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org) then
    raise exception 'Property not found.' using errcode = 'P0002';
  end if;
  if p_nation is null or p_nation not in ('england', 'wales', 'northern_ireland', 'scotland') then
    raise exception 'invalid_nation' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.fs_haccp_plans p where p.location_id = p_location) then
    raise exception 'plan_exists' using errcode = 'P0001';
  end if;
  insert into public.fs_haccp_plans (organisation_id, location_id, nation, created_by)
  values (p_org, p_location, p_nation, (select auth.uid()))
  returning id into v_plan;
  insert into public.fs_haccp_versions (organisation_id, location_id, plan_id, version_no, created_by)
  values (p_org, p_location, v_plan, 1, (select auth.uid()))
  returning id into v_version;
  perform private.fs_haccp_write_draft(v_version, p_draft);
  return v_version;
end;
$$;

create function public.fs_haccp_save_draft(p_org uuid, p_version uuid, p_draft jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fs_haccp_versions;
begin
  select * into v from public.fs_haccp_versions where id = p_version and organisation_id = p_org;
  if v.id is null or not private.fs_can_at(p_org, v.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  perform private.fs_haccp_write_draft(v.id, p_draft);
end;
$$;

create function public.fs_haccp_publish(p_org uuid, p_version uuid, p_review_due_on date default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fs_haccp_versions;
begin
  select * into v from public.fs_haccp_versions where id = p_version and organisation_id = p_org;
  if v.id is null or not private.fs_can_at(p_org, v.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  -- Lock the plan so two publishes cannot overlap.
  perform 1 from public.fs_haccp_plans where id = v.plan_id for update;
  select * into v from public.fs_haccp_versions where id = p_version;
  if v.status <> 'draft' then
    raise exception 'version_not_draft' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.fs_haccp_steps s where s.version_id = v.id) then
    raise exception 'no_steps' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.fs_haccp_ccps c where c.version_id = v.id
             and (btrim(c.critical_limit) = '' or btrim(c.monitoring) = '' or btrim(c.frequency) = ''
                  or btrim(c.responsible) = '' or btrim(c.corrective_action) = '')) then
    raise exception 'ccp_incomplete' using errcode = 'P0001';
  end if;
  if p_review_due_on is not null and p_review_due_on <= current_date then
    raise exception 'invalid_review_date' using errcode = 'P0001';
  end if;
  update public.fs_haccp_versions set status = 'superseded'
  where plan_id = v.plan_id and status = 'published';
  update public.fs_haccp_versions set status = 'published', published_by = (select auth.uid()), published_at = now(),
    review_due_on = coalesce(p_review_due_on, (current_date + interval '12 months')::date)
  where id = v.id;
end;
$$;

create function public.fs_haccp_new_draft(p_org uuid, p_plan uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.fs_haccp_plans;
  v_from uuid;
  v_id uuid;
begin
  select * into p from public.fs_haccp_plans where id = p_plan and organisation_id = p_org;
  if p.id is null or not private.fs_can_at(p_org, p.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  perform 1 from public.fs_haccp_plans where id = p.id for update;
  select id into v_id from public.fs_haccp_versions where plan_id = p.id and status = 'draft';
  if v_id is not null then
    return v_id;
  end if;
  select id into v_from from public.fs_haccp_versions where plan_id = p.id and status = 'published';
  if v_from is null then
    raise exception 'no_published_version' using errcode = 'P0001';
  end if;
  insert into public.fs_haccp_versions (organisation_id, location_id, plan_id, version_no, created_by)
  values (p.organisation_id, p.location_id, p.id,
          (select max(version_no) + 1 from public.fs_haccp_versions where plan_id = p.id), (select auth.uid()))
  returning id into v_id;
  perform private.fs_haccp_write_draft(v_id, private.fs_haccp_version_json(v_from));
  return v_id;
end;
$$;

create function public.fs_haccp_record_change(p_org uuid, p_plan uuid, p_kind text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.fs_haccp_plans;
  v_id uuid;
begin
  select * into p from public.fs_haccp_plans where id = p_plan and organisation_id = p_org;
  if p.id is null or not private.fs_can_at(p_org, p.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('dish', 'supplier', 'equipment', 'process', 'other') then
    raise exception 'invalid_change_kind' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'The note must be 500 characters or fewer.' using errcode = 'P0001';
  end if;
  insert into public.fs_haccp_changes (organisation_id, location_id, plan_id, change_kind, note, recorded_by)
  values (p.organisation_id, p.location_id, p.id, p_kind, btrim(coalesce(p_note, '')), (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

-- CCP monitoring, by the food safety report's rules:
--   equipment: one reading a day is expected for each day the equipment existed in the period
--     (from its first reading if earlier than when it was added, to the day before it was archived;
--     today counts only once it has a reading); recorded = days with a reading; out of range =
--     readings outside the limits;
--   cleaning tasks: periods due in the period with a known outcome (done, late, missed);
--     recorded = done or late; missed cleaning = missed;
--   delivery checks: rejected deliveries at the property.
create function public.fs_haccp_ccp_monitoring(p_org uuid, p_version uuid, p_from date, p_to date)
returns table (ccp_id uuid, expected int, recorded int, out_of_range int, missed_cleaning int, rejected_deliveries int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.fs_haccp_versions;
  v_tz text;
  v_today date;
  v_to date;
  v_start timestamptz;
  v_end timestamptz;
begin
  select * into v from public.fs_haccp_versions x where x.id = p_version and x.organisation_id = p_org;
  if v.id is null or not private.fs_can_at(p_org, v.location_id, 'food_safety.record') then
    raise exception 'You cannot see this HACCP plan.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_today := private.org_today(p_org);
  v_to := least(p_to, v_today);
  v_start := p_from::timestamp at time zone v_tz;
  v_end := (p_to + 1)::timestamp at time zone v_tz;

  return query
  with links as (
    select k.ccp_id, k.link_type, k.equipment_id, k.cleaning_task_id
    from public.fs_haccp_ccp_links k where k.version_id = v.id
  ),
  equipment as (
    select k.ccp_id, e.id,
           greatest(p_from, least((e.created_at at time zone v_tz)::date,
             coalesce(((select min(t0.recorded_at) from public.fs_temperature_logs t0
                        where t0.equipment_id = e.id) at time zone v_tz)::date,
                      (e.created_at at time zone v_tz)::date))) as first_day,
           least(v_to, coalesce((e.archived_at at time zone v_tz)::date - 1, v_to)) as last_day,
           exists (select 1 from public.fs_temperature_logs t
                   where t.equipment_id = e.id and t.recorded_at >= (v_today::timestamp at time zone v_tz)) as read_today
    from links k join public.fs_equipment e on e.id = k.equipment_id
    where k.link_type = 'equipment'
  ),
  eq as (
    select e.ccp_id,
           sum(case when e.first_day <= e.last_day
                    then e.last_day - e.first_day + 1
                         - case when not e.read_today and v_today between e.first_day and e.last_day then 1 else 0 end
                    else 0 end)::int as expected,
           sum((select count(distinct (t.recorded_at at time zone v_tz)::date) from public.fs_temperature_logs t
                where t.equipment_id = e.id and t.recorded_at >= v_start and t.recorded_at < v_end
                  and (t.recorded_at at time zone v_tz)::date between e.first_day and e.last_day))::int as recorded,
           sum((select count(*) from public.fs_temperature_logs t
                where t.equipment_id = e.id and not t.in_range
                  and t.recorded_at >= v_start and t.recorded_at < v_end))::int as out_of_range
    from equipment e group by e.ccp_id
  ),
  cl as (
    select k.ccp_id,
           count(*) filter (where c.status in ('done', 'late', 'missed'))::int as expected,
           count(*) filter (where c.status in ('done', 'late'))::int as recorded,
           count(*) filter (where c.status = 'missed')::int as missed
    from links k join public.fs_cleaning_schedule(p_org, p_from, v_to) c on c.task_id = k.cleaning_task_id
    where k.link_type = 'cleaning_task'
    group by k.ccp_id
  ),
  dl as (
    select k.ccp_id, (select count(*) from public.fs_deliveries d
                      where d.organisation_id = p_org and d.location_id = v.location_id and d.outcome = 'rejected'
                        and d.recorded_at >= v_start and d.recorded_at < v_end)::int as rejected
    from links k where k.link_type = 'deliveries'
    group by k.ccp_id
  )
  select c.id, coalesce(eq.expected, 0) + coalesce(cl.expected, 0), coalesce(eq.recorded, 0) + coalesce(cl.recorded, 0),
         coalesce(eq.out_of_range, 0), coalesce(cl.missed, 0), coalesce(dl.rejected, 0)
  from public.fs_haccp_ccps c
  left join eq on eq.ccp_id = c.id
  left join cl on cl.ccp_id = c.id
  left join dl on dl.ccp_id = c.id
  where c.version_id = v.id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['public.fs_haccp_start(uuid, uuid, text, jsonb)', 'public.fs_haccp_save_draft(uuid, uuid, jsonb)',
                           'public.fs_haccp_publish(uuid, uuid, date)', 'public.fs_haccp_new_draft(uuid, uuid)',
                           'public.fs_haccp_record_change(uuid, uuid, text, text)',
                           'public.fs_haccp_ccp_monitoring(uuid, uuid, date, date)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Business events -------------------------------------------------------------------------------

create function private.fs_haccp_published_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'haccp.version_published', 'haccp_version', new.id,
    p_location_id => new.location_id, p_occurred_at => new.published_at,
    p_payload => jsonb_build_object('plan_id', new.plan_id, 'version_no', new.version_no,
      'steps', (select count(*) from public.fs_haccp_steps s where s.version_id = new.id),
      'ccps', (select count(*) from public.fs_haccp_ccps c where c.version_id = new.id)));
  return null;
end;
$$;
revoke all on function private.fs_haccp_published_event() from public, anon, authenticated;

create trigger fs_haccp_versions_published after update of status on public.fs_haccp_versions
  for each row when (old.status = 'draft' and new.status = 'published')
  execute function private.fs_haccp_published_event();

create function private.fs_haccp_change_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(new.organisation_id, 'haccp.review_triggered', 'haccp_plan', new.plan_id,
    p_location_id => new.location_id, p_occurred_at => new.recorded_at,
    p_payload => jsonb_build_object('plan_id', new.plan_id, 'change_kind', new.change_kind));
  return null;
end;
$$;
revoke all on function private.fs_haccp_change_event() from public, anon, authenticated;

create trigger fs_haccp_changes_event after insert on public.fs_haccp_changes
  for each row execute function private.fs_haccp_change_event();

-- Who can read the new kinds: Food safety staff at a property they can access (as the plan).
do $$
declare v_qual text;
begin
  select qual into v_qual from pg_policies
  where schemaname = 'public' and tablename = 'business_events' and policyname = 'business_events_read';
  if v_qual is null then
    raise exception 'fs_haccp: business_events_read policy not found';
  end if;
  execute 'drop policy business_events_read on public.business_events';
  execute format($p$
    create policy business_events_read on public.business_events for select to authenticated
    using ((%s)
      or (sensitivity <> 'restricted'
          and kind in ('haccp.version_published', 'haccp.review_triggered')
          and organisation_id in (select private.rls_member_orgs())
          and organisation_id in (select private.rls_module_orgs('food_safety'))
          and (organisation_id in (select private.rls_permission_orgs('food_safety.record'))
               or organisation_id in (select private.rls_permission_orgs('food_safety.manage')))
          and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
               or (organisation_id, location_id) in
                  (select a.organisation_id, a.location_id from private.rls_assigned_locations() a))))
  $p$, v_qual);
end;
$$;
