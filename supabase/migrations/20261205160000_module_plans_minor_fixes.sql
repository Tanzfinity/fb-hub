-- Taventra Hub · Module plans: the smaller review findings (05/12/2026).
--   1. An Action Centre item given to someone who cannot open its module sends no notification.
--   2. Only people who manage modules see the business's plan and granted modules.
--   3. Plans (names and module lists) are readable by platform admins only.
--   4. A placement at an archived property no longer limits a person's department modules.
--   5. A grant dated to start later is switched on once it starts (hourly sweep).
--   6. Saving modules for several departments at once is all or nothing.
-- Tests: supabase/tests/module_plans_minors_test.sql.

-- 1. Which module each Action Centre item belongs to.
create table private.action_kind_modules (
  kind text primary key,
  module_key text not null references public.modules (key)
);
create index action_kind_modules_module_key_idx on private.action_kind_modules (module_key);
alter table private.action_kind_modules enable row level security;
revoke all on private.action_kind_modules from public, anon, authenticated;
insert into private.action_kind_modules (kind, module_key) values
  ('allergen_review', 'allergens'), ('allergen_unapproved', 'allergens'), ('allergen_unread', 'allergens'),
  ('audit_action_mine', 'audits'), ('audit_action_overdue', 'audits'), ('audit_approval', 'audits'),
  ('audit_due', 'audits'),
  ('availability_pending', 'rota'), ('claim_pending', 'rota'), ('leave_pending', 'rota'),
  ('open_shift_soon', 'rota'), ('swap_pending', 'rota'),
  ('briefing_unread', 'briefings'),
  ('certificate_expiring', 'staff'),
  ('checklist_countersign', 'daily_operations'), ('checklist_overdue', 'daily_operations'),
  ('corrective_action', 'daily_operations'),
  ('cleaning_missed', 'food_safety'), ('temperature_missing', 'food_safety'),
  ('clock_in_missing', 'time_attendance'), ('timesheets_to_approve', 'time_attendance'),
  ('event_numbers_due', 'events'), ('event_sheet_unissued', 'events'), ('event_task_mine', 'events'),
  ('handover_unacknowledged', 'handovers'),
  ('incident_open', 'incidents'),
  ('maintenance_mine', 'maintenance'), ('maintenance_overdue', 'maintenance'),
  ('maintenance_urgent', 'maintenance'), ('service_due', 'maintenance'), ('warranty_expiring', 'maintenance'),
  ('sop_acknowledgement', 'sop_library'), ('sop_review', 'sop_library'),
  ('stock_low', 'stock'), ('stocktake_approval', 'stock'), ('stocktake_open', 'stock'),
  ('task_overdue', 'tasks');

create or replace function private.action_item_state_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_module text;
begin
  if new.owner_id is not null and new.owner_id is distinct from (select auth.uid())
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id) then
    select k.module_key into v_module from private.action_kind_modules k where k.kind = new.kind;
    if v_module is not null
       and not (private.module_enabled(new.organisation_id, v_module)
                and private.person_module_ok(new.organisation_id, new.owner_id, v_module)) then
      return null;
    end if;
    perform private.notify(new.organisation_id, new.owner_id, 'action.assigned',
      left('Over to you: ' || coalesce(new.title, 'an Action Centre item'), 200),
      'A manager asked you to deal with this. It is in your Action Centre.', '/actions?owner=me');
  end if;
  return null;
end;
$$;
revoke all on function private.action_item_state_notify() from public, anon, authenticated;

-- 2. The plan and the granted list are for people who manage modules.
create or replace function private.workspace_modules(org uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with granted as (select g as key from private.org_granted_modules(org) g),
  org_on as (
    select om.module_key as key from public.organisation_modules om
    where om.organisation_id = org and om.disabled_at is null
      and om.module_key in (select key from granted)
  ),
  manager as (select private.has_permission(org, 'modules.manage') as yes)
  select case when not private.is_org_member(org) then null else jsonb_build_object(
    'modules', coalesce((select jsonb_agg(key order by key) from org_on
                         where private.person_module_ok(org, (select auth.uid()), key)), '[]'::jsonb),
    'org_modules', coalesce((select jsonb_agg(key order by key) from org_on), '[]'::jsonb),
    'granted_modules', case when (select yes from manager)
      then coalesce((select jsonb_agg(key order by key) from granted), '[]'::jsonb)
      else '[]'::jsonb end,
    'plan', case when (select yes from manager) then
             (select jsonb_build_object('name', p.name, 'valid_to', se.valid_to)
              from public.subscription_entitlements se join public.plans p on p.key = se.package_key
              where se.organisation_id = org and se.kind = 'package'
                and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now())
              order by se.valid_from desc limit 1) end
  ) end;
$$;
revoke all on function private.workspace_modules(uuid) from public, anon;
grant execute on function private.workspace_modules(uuid) to authenticated;

-- 3. Plans are read on the admin pages only.
drop policy plans_select on public.plans;
create policy plans_select on public.plans for select to authenticated
  using ((select private.is_platform_admin()));

-- 4. Placements at archived properties (or in archived departments) are ignored.
create or replace function private.person_module_ok(org uuid, person uuid, module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not coalesce((select md.department_scoped from public.modules md where md.key = module), true)
    or exists (
      select 1
      from public.memberships m
      where m.organisation_id = org and m.user_id = person and m.status = 'active'
        and (
          exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                  and rp.permission_key in ('locations.access_all', 'departments.access_all'))
          or not exists (
            select 1 from public.employee_assignments ea
            join public.locations l on l.id = ea.location_id and l.archived_at is null
            left join public.departments d on d.id = ea.department_id
            where ea.membership_id = m.id and (ea.department_id is null or d.archived_at is null))
          or exists (
            select 1 from public.employee_assignments ea
            join public.locations l on l.id = ea.location_id and l.archived_at is null
            left join public.departments d on d.id = ea.department_id
            where ea.membership_id = m.id
              and (ea.department_id is null
                   or (d.archived_at is null
                       and (not exists (select 1 from public.department_modules dm
                                        where dm.department_id = ea.department_id)
                            or exists (select 1 from public.department_modules dm
                                       where dm.department_id = ea.department_id
                                         and dm.module_key = module)))))
        )
    );
$$;
revoke all on function private.person_module_ok(uuid, uuid, text) from public, anon, authenticated;

-- 5. Grants that start later: switched on (where the business never had the module) once
-- they start. start_applied_at records that a grant's start has been handled.
alter table public.subscription_entitlements add column start_applied_at timestamptz;
update public.subscription_entitlements set start_applied_at = valid_from where valid_from <= now();

create or replace function private.entitlement_mark_started()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.valid_from <= now() then
    new.start_applied_at := coalesce(new.start_applied_at, now());
  end if;
  return new;
end;
$$;
revoke all on function private.entitlement_mark_started() from public, anon, authenticated;
create trigger subscription_entitlements_mark_started
  before insert on public.subscription_entitlements
  for each row execute function private.entitlement_mark_started();

create or replace function private.switch_on_started_grants()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_ids uuid[];
  v_n int := 0;
begin
  select coalesce(array_agg(se.id), '{}') into v_ids
  from public.subscription_entitlements se
  where se.start_applied_at is null and se.kind in ('module', 'package')
    and se.valid_from <= now() and (se.valid_to is null or se.valid_to > now());
  if cardinality(v_ids) = 0 then
    return 0;
  end if;
  -- dependencies first (modules with none sort before those that need one)
  for r in
    select distinct x.organisation_id, m.key, m.depends_on, m.sort_order
    from (
      select se.organisation_id, se.module_key as key from public.subscription_entitlements se
      where se.id = any (v_ids) and se.kind = 'module'
      union
      select se.organisation_id, unnest(p.module_keys) from public.subscription_entitlements se
      join public.plans p on p.key = se.package_key
      where se.id = any (v_ids) and se.kind = 'package'
    ) x
    join public.modules m on m.key = x.key and m.status = 'available'
    join public.organisations o on o.id = x.organisation_id and o.archived_at is null
    order by x.organisation_id, cardinality(m.depends_on), m.sort_order
  loop
    perform private.grant_switch_on(r.organisation_id, r.key);
    v_n := v_n + 1;
  end loop;
  update public.subscription_entitlements set start_applied_at = now() where id = any (v_ids);
  return v_n;
end;
$$;
revoke all on function private.switch_on_started_grants() from public, anon, authenticated;

select cron.schedule('module-grants-start', '4 * * * *', 'select private.switch_on_started_grants()');

-- 6. Several departments in one call: every department is checked before anything changes,
-- and any refusal leaves all of them as they were.
create or replace function public.set_departments_modules(p_org uuid, p_departments uuid[], p_modules text[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dept uuid;
  v_ids uuid[] := coalesce((select array_agg(distinct d) from unnest(p_departments) d), '{}');
begin
  if not private.has_permission(p_org, 'modules.manage') then
    raise exception 'You do not have permission to change modules.' using errcode = '42501';
  end if;
  if cardinality(v_ids) = 0 or exists (
    select 1 from unnest(v_ids) d
    where not exists (select 1 from public.departments x where x.id = d and x.organisation_id = p_org)) then
    raise exception 'You do not have permission to change modules.' using errcode = '42501';
  end if;
  foreach v_dept in array v_ids loop
    perform public.set_department_modules(p_org, v_dept, p_modules);
  end loop;
  return cardinality(v_ids);
end;
$$;
revoke all on function public.set_departments_modules(uuid, uuid[], text[]) from public, anon;
grant execute on function public.set_departments_modules(uuid, uuid[], text[]) to authenticated;
