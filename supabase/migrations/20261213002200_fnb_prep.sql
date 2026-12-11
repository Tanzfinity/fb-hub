-- Taventra Hub · Food & Beverage tools 2/6: the kitchen prep list.
-- Design: docs/superpowers/specs/2026-12-11-fnb-prep-86-refusals-design.md §3 (approved 11/12/2026).
--
--   * fnb_prep_items: the property's prep library (par quantity, section, optional department,
--     optional links to an Allergens dish or a Stock item, used only while that module is on).
--   * fnb_prep_lists: one list per property, service date (Europe/London) and period.
--   * fnb_prep_tasks: the lines on a list; a closed list is read-only.
--   * Reading: Daily Operations on, fnb.prep or fnb.prep_manage, access to the property and, for
--     items and tasks with a department, to that department (set-based department rule).
--   * Writing only through the functions below (signed-in users have SELECT only), so staff with
--     fnb.prep can change a task's status and note but not its quantity or person.
-- Tests: supabase/tests/fnb_test.sql (F3-F8, F16).

create table public.fnb_prep_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  section text check (section is null or char_length(section) <= 40),
  unit text not null default 'each' check (unit in
    ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion')),
  par_quantity numeric(12, 3) check (par_quantity is null or par_quantity between 0 and 100000),
  department_id uuid,
  recipe_id uuid references public.allergen_recipes (id) on delete set null,
  stock_item_id uuid references public.st_items (id) on delete set null,
  sort integer not null default 0 check (sort between 0 and 10000),
  archived_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id)
);
create index fnb_prep_items_org_loc_idx on public.fnb_prep_items (organisation_id, location_id);
create index fnb_prep_items_dept_idx on public.fnb_prep_items (department_id, organisation_id);
create index fnb_prep_items_recipe_idx on public.fnb_prep_items (recipe_id);
create index fnb_prep_items_stock_idx on public.fnb_prep_items (stock_item_id);
create index fnb_prep_items_by_idx on public.fnb_prep_items (created_by);

create table public.fnb_prep_lists (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  service_date date not null,
  period text not null default 'all_day' check (period in ('all_day', 'morning', 'evening')),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  unique (location_id, service_date, period),
  check ((status = 'closed') = (closed_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fnb_prep_lists_org_loc_idx on public.fnb_prep_lists (organisation_id, location_id, service_date);
create index fnb_prep_lists_created_by_idx on public.fnb_prep_lists (created_by);
create index fnb_prep_lists_closed_by_idx on public.fnb_prep_lists (closed_by);

create table public.fnb_prep_tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  list_id uuid not null references public.fnb_prep_lists (id) on delete cascade,
  item_id uuid references public.fnb_prep_items (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  quantity numeric(12, 3) check (quantity is null or quantity between 0 and 100000),
  unit text not null default 'each' check (unit in
    ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion')),
  department_id uuid,
  assigned_to uuid references public.memberships (id) on delete set null,
  status text not null default 'to_do' check (status in ('to_do', 'doing', 'done', 'not_needed')),
  done_by uuid references auth.users (id) on delete set null,
  done_at timestamptz,
  note text check (note is null or char_length(note) <= 300),
  sort integer not null default 0 check (sort between 0 and 10000),
  created_at timestamptz not null default now(),
  check ((status = 'done') = (done_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id)
    on delete set null (department_id)
);
create index fnb_prep_tasks_list_idx on public.fnb_prep_tasks (list_id, sort);
create index fnb_prep_tasks_org_loc_idx on public.fnb_prep_tasks (organisation_id, location_id);
create index fnb_prep_tasks_item_idx on public.fnb_prep_tasks (item_id);
create index fnb_prep_tasks_dept_idx on public.fnb_prep_tasks (department_id, organisation_id);
create index fnb_prep_tasks_assigned_idx on public.fnb_prep_tasks (assigned_to);
create index fnb_prep_tasks_done_by_idx on public.fnb_prep_tasks (done_by);

comment on table public.fnb_prep_items is 'Kitchen prep library per property. Written only through the fnb_prep_* functions.';
comment on table public.fnb_prep_lists is 'Prep lists per property, date and period. A closed list is read-only.';
comment on table public.fnb_prep_tasks is 'Lines on a prep list. Written only through the fnb_prep_* functions.';

-- Grants and read policies ------------------------------------------------------------------------

alter table public.fnb_prep_items enable row level security;
alter table public.fnb_prep_lists enable row level security;
alter table public.fnb_prep_tasks enable row level security;
revoke all on public.fnb_prep_items, public.fnb_prep_lists, public.fnb_prep_tasks from public, anon, authenticated;
grant select on public.fnb_prep_items, public.fnb_prep_lists, public.fnb_prep_tasks to authenticated;

create policy "Prep staff can view prep lists at their properties"
  on public.fnb_prep_lists for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('fnb.prep')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('fnb.prep_manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                     (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

do $$
declare t text;
begin
  foreach t in array array['fnb_prep_items', 'fnb_prep_tasks'] loop
    execute format($p$
      create policy "Prep staff can view prep items and tasks at their properties and departments"
        on public.%I for select to authenticated
        using (
          coalesce(organisation_id in (select private.rls_module_orgs('daily_operations')), false)
          and (coalesce(organisation_id in (select private.rls_permission_orgs('fnb.prep')), false)
               or coalesce(organisation_id in (select private.rls_permission_orgs('fnb.prep_manage')), false))
          and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
               or coalesce((organisation_id, location_id) in
                           (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
          and (department_id is null
               or coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
               or coalesce((organisation_id, location_id) in
                           (select a.organisation_id, a.location_id from private.rls_department_assignments() a
                            where a.department_id is null), false)
               or coalesce((organisation_id, location_id, department_id) in
                           (select a.organisation_id, a.location_id, a.department_id
                            from private.rls_department_assignments() a), false))
        )$p$, t);
  end loop;
end;
$$;

-- Helpers -----------------------------------------------------------------------------------------

-- Optional links: an Allergens dish (business-wide) or a Stock item (same property), each only while
-- that module is switched on for the business.
create function private.fnb_check_links(p_org uuid, p_location uuid, p_recipe uuid, p_stock_item uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_recipe is not null and not (
       private.module_enabled(p_org, 'allergens')
       and exists (select 1 from public.allergen_recipes r
                   where r.id = p_recipe and r.organisation_id = p_org and r.archived_at is null)) then
    raise exception 'link_unavailable' using errcode = 'P0001';
  end if;
  if p_stock_item is not null and not (
       private.module_enabled(p_org, 'stock')
       and exists (select 1 from public.st_items s
                   where s.id = p_stock_item and s.organisation_id = p_org and s.location_id = p_location)) then
    raise exception 'link_unavailable' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.fnb_check_links(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- A department of the business at this property (or business-wide) that the caller can access.
create function private.fnb_check_department(p_org uuid, p_location uuid, p_department uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_department is null then
    return;
  end if;
  if not exists (select 1 from public.departments d
                 where d.id = p_department and d.organisation_id = p_org and d.archived_at is null
                   and (d.location_id is null or d.location_id = p_location))
     or not private.can_access_department(p_org, p_location, p_department) then
    raise exception 'invalid_department' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.fnb_check_department(uuid, uuid, uuid) from public, anon, authenticated;

-- Functions ---------------------------------------------------------------------------------------

create function public.fnb_prep_item_save(
  p_org uuid, p_id uuid, p_location uuid, p_name text, p_section text, p_unit text, p_par numeric,
  p_department uuid, p_recipe uuid, p_stock_item uuid, p_sort integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_old public.fnb_prep_items;
begin
  if not private.fnb_can(p_org, p_location, 'fnb.prep_manage') then
    raise exception 'You cannot change the prep library here.' using errcode = '42501';
  end if;
  if p_id is not null then
    select * into v_old from public.fnb_prep_items i
     where i.id = p_id and i.organisation_id = p_org and i.location_id = p_location;
    if v_old.id is null then
      raise exception 'Prep item not found.' using errcode = 'P0002';
    end if;
    perform private.fnb_check_department(p_org, p_location, v_old.department_id);
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if p_unit is null or p_unit not in ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion') then
    raise exception 'invalid_unit' using errcode = 'P0001';
  end if;
  perform private.fnb_check_department(p_org, p_location, p_department);
  perform private.fnb_check_links(p_org, p_location, p_recipe, p_stock_item);

  if p_id is null then
    insert into public.fnb_prep_items (organisation_id, location_id, name, section, unit, par_quantity,
                                       department_id, recipe_id, stock_item_id, sort, created_by)
    values (p_org, p_location, btrim(p_name), nullif(btrim(coalesce(p_section, '')), ''), p_unit, p_par,
            p_department, p_recipe, p_stock_item, coalesce(p_sort, 0), (select auth.uid()))
    returning id into v_id;
  else
    update public.fnb_prep_items set
      name = btrim(p_name), section = nullif(btrim(coalesce(p_section, '')), ''), unit = p_unit,
      par_quantity = p_par, department_id = p_department, recipe_id = p_recipe,
      stock_item_id = p_stock_item, sort = coalesce(p_sort, 0)
    where id = p_id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create function public.fnb_prep_item_archive(p_org uuid, p_id uuid, p_archive boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fnb_prep_items;
begin
  select * into v from public.fnb_prep_items i where i.id = p_id and i.organisation_id = p_org;
  if v.id is null then
    raise exception 'Prep item not found.' using errcode = 'P0002';
  end if;
  if not private.fnb_can(p_org, v.location_id, 'fnb.prep_manage') then
    raise exception 'You cannot change the prep library here.' using errcode = '42501';
  end if;
  perform private.fnb_check_department(p_org, v.location_id, v.department_id);
  update public.fnb_prep_items
     set archived_at = case when p_archive then coalesce(archived_at, now()) end
   where id = p_id;
end;
$$;

-- Creates the list for a property, date and period if it does not exist yet, then adds every active
-- library item (in departments the caller can access) that is not already on it, at its par quantity.
create function public.fnb_build_prep_list(p_org uuid, p_location uuid, p_date date, p_period text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list public.fnb_prep_lists;
  v_today date;
begin
  if not private.fnb_can(p_org, p_location, 'fnb.prep_manage') then
    raise exception 'You cannot build prep lists here.' using errcode = '42501';
  end if;
  if p_period is null or p_period not in ('all_day', 'morning', 'evening') then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;
  v_today := private.org_today(p_org);
  if p_date is null or p_date < v_today - 7 or p_date > v_today + 14 then
    raise exception 'invalid_date' using errcode = 'P0001';
  end if;

  insert into public.fnb_prep_lists (organisation_id, location_id, service_date, period, created_by)
  values (p_org, p_location, p_date, p_period, (select auth.uid()))
  on conflict (location_id, service_date, period) do nothing;
  select * into v_list from public.fnb_prep_lists l
   where l.location_id = p_location and l.service_date = p_date and l.period = p_period;
  if v_list.status = 'closed' then
    raise exception 'list_closed' using errcode = 'P0001';
  end if;

  insert into public.fnb_prep_tasks (organisation_id, location_id, list_id, item_id, name, quantity, unit,
                                     department_id, sort)
  select p_org, p_location, v_list.id, i.id, i.name, i.par_quantity, i.unit, i.department_id, i.sort
  from public.fnb_prep_items i
  where i.organisation_id = p_org and i.location_id = p_location and i.archived_at is null
    and private.can_access_department(p_org, p_location, i.department_id)
    and not exists (select 1 from public.fnb_prep_tasks t where t.list_id = v_list.id and t.item_id = i.id)
  order by i.sort, i.name;
  return v_list.id;
end;
$$;

-- Adds a line to an open list (p_id null) or changes one: name, quantity, unit, person, department.
create function public.fnb_prep_task_save(
  p_org uuid, p_id uuid, p_list uuid, p_name text, p_quantity numeric, p_unit text,
  p_assigned_to uuid, p_department uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.fnb_prep_tasks;
  v_list public.fnb_prep_lists;
  v_id uuid;
begin
  if p_id is not null then
    select * into v_task from public.fnb_prep_tasks t where t.id = p_id and t.organisation_id = p_org;
    if v_task.id is null then
      raise exception 'Prep task not found.' using errcode = 'P0002';
    end if;
  end if;
  select * into v_list from public.fnb_prep_lists l
   where l.id = coalesce(v_task.list_id, p_list) and l.organisation_id = p_org;
  if v_list.id is null then
    raise exception 'Prep list not found.' using errcode = 'P0002';
  end if;
  if not private.fnb_can(p_org, v_list.location_id, 'fnb.prep_manage') then
    raise exception 'You cannot change prep tasks here.' using errcode = '42501';
  end if;
  if v_list.status = 'closed' then
    raise exception 'list_closed' using errcode = 'P0001';
  end if;
  if v_task.id is not null then
    perform private.fnb_check_department(p_org, v_list.location_id, v_task.department_id);
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if p_unit is null or p_unit not in ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion') then
    raise exception 'invalid_unit' using errcode = 'P0001';
  end if;
  perform private.fnb_check_department(p_org, v_list.location_id, p_department);
  if p_assigned_to is not null and not exists (
       select 1 from public.memberships m
       where m.id = p_assigned_to and m.organisation_id = p_org and m.status = 'active') then
    raise exception 'invalid_person' using errcode = 'P0001';
  end if;

  if v_task.id is null then
    insert into public.fnb_prep_tasks (organisation_id, location_id, list_id, name, quantity, unit,
                                       department_id, assigned_to, sort)
    values (p_org, v_list.location_id, v_list.id, btrim(p_name), p_quantity, p_unit, p_department,
            p_assigned_to,
            least(10000, coalesce((select max(t.sort) + 1 from public.fnb_prep_tasks t where t.list_id = v_list.id), 0)))
    returning id into v_id;
  else
    update public.fnb_prep_tasks set
      name = btrim(p_name), quantity = p_quantity, unit = p_unit, department_id = p_department,
      assigned_to = p_assigned_to
    where id = v_task.id
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create function public.fnb_prep_task_set_status(p_org uuid, p_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task public.fnb_prep_tasks;
  v_list public.fnb_prep_lists;
begin
  select * into v_task from public.fnb_prep_tasks t where t.id = p_id and t.organisation_id = p_org;
  if v_task.id is null then
    raise exception 'Prep task not found.' using errcode = 'P0002';
  end if;
  if not (private.fnb_can(p_org, v_task.location_id, 'fnb.prep')
          or private.fnb_can(p_org, v_task.location_id, 'fnb.prep_manage')) then
    raise exception 'You cannot update prep tasks here.' using errcode = '42501';
  end if;
  if not private.can_access_department(p_org, v_task.location_id, v_task.department_id) then
    raise exception 'Prep task not found.' using errcode = 'P0002';
  end if;
  select * into v_list from public.fnb_prep_lists l where l.id = v_task.list_id;
  if v_list.status = 'closed' then
    raise exception 'list_closed' using errcode = 'P0001';
  end if;
  if p_status is null or p_status not in ('to_do', 'doing', 'done', 'not_needed') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  update public.fnb_prep_tasks set
    status = p_status,
    done_by = case when p_status = 'done' then (select auth.uid()) end,
    done_at = case when p_status = 'done' then now() end,
    note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note)
  where id = v_task.id;
end;
$$;

create function public.fnb_prep_list_close(p_org uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_list public.fnb_prep_lists;
begin
  select * into v_list from public.fnb_prep_lists l where l.id = p_id and l.organisation_id = p_org;
  if v_list.id is null then
    raise exception 'Prep list not found.' using errcode = 'P0002';
  end if;
  if not private.fnb_can(p_org, v_list.location_id, 'fnb.prep_manage') then
    raise exception 'You cannot close prep lists here.' using errcode = '42501';
  end if;
  if v_list.status = 'closed' then
    raise exception 'list_closed' using errcode = 'P0001';
  end if;
  update public.fnb_prep_lists set status = 'closed', closed_by = (select auth.uid()), closed_at = now()
   where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.fnb_prep_item_save(uuid, uuid, uuid, text, text, text, numeric, uuid, uuid, uuid, integer)',
    'public.fnb_prep_item_archive(uuid, uuid, boolean)',
    'public.fnb_build_prep_list(uuid, uuid, date, text)',
    'public.fnb_prep_task_save(uuid, uuid, uuid, text, numeric, text, uuid, uuid)',
    'public.fnb_prep_task_set_status(uuid, uuid, text, text)',
    'public.fnb_prep_list_close(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
