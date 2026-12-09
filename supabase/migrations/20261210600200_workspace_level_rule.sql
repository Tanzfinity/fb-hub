-- Taventra Hub · One workspace level rule (stream S review I2, M1, M4; 09/12/2026).
--
-- Before this, three rules gave the level and disagreed in 10 of 22 reviewed cases:
-- workspace_context() (access_all + any "lead" key = management, people.view counted as a lead
-- key), the AI code (deriveDepartmentScope, then the lower of the two) and the audit helper
-- private.ai_caller_level. Now one SQL function decides, and everything reads it:
--
--   private.workspace_level(org) -> 'management' | 'department' | 'staff'
--     management  reports.view AND a management-grade key AND not limited to departments:
--                 locations.access_all, or an assignment with no department (the whole property).
--                 departments.access_all alone does NOT count (owner decision I1).
--     department  reports.view AND a management-grade or supervisor-grade key AND the person runs
--                 at least one department (private.workspace_managed_departments: the
--                 can_manage_department set — departments.access_all / locations.access_all, an
--                 assignment to the department, or a whole-property assignment at its property).
--     staff       everyone else. people.view and the Settings keys (modules.manage, roles.manage,
--                 integrations.manage, ...) never set the level; they still open Settings.
--   Management-grade keys: private.workspace_management_permissions(). Supervisor-grade keys:
--   private.workspace_supervisor_permissions(). Mirrored in src/core/workspace-level.ts (a Vitest
--   test keeps them equal). Permissions and assignments only, never role names. reports.view is
--   required for both levels above staff, so one permission slipped onto a team member never lifts
--   them, and the hr_payroll template (no reports.view) is staff level with its HR and pay pages.
--
-- * workspace_context() returns this level, and managed_department_ids is now the same set the
--   level uses (empty for staff level; people.view no longer "runs" departments, review M4).
--   Rebuilt from 20261210200500; only the flags/managed CTEs and workspace_level change.
-- * ai_run_tool_call() checks a tool's minimum level with private.workspace_level (review M1).
--   Rebuilt from 20261210400100; only the level call changes. private.ai_caller_level is dropped.
-- * The level is presentation and a second layer for the assistant: RLS and each action's
--   permission check still decide every row and write.
--
-- The new functions are SECURITY INVOKER (workspace_context is invoker and calls them, so
-- signed-in people can execute them; they only ever describe the caller). Not for anon. They
-- spell out department visibility themselves, so the level is the same under RLS
-- (workspace_context) and without it (ai_run_tool_call, a definer).

create or replace function private.workspace_management_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['org.manage', 'people.manage', 'staff.manage', 'rota.manage', 'checklists.manage',
               'food_safety.manage', 'maintenance.manage', 'housekeeping.manage']::text[];
$$;
revoke all on function private.workspace_management_permissions() from public, anon;
grant execute on function private.workspace_management_permissions() to authenticated;

create or replace function private.workspace_supervisor_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['tasks.manage', 'incidents.manage', 'actions.manage', 'actions.resolve',
               'briefings.publish', 'handovers.acknowledge']::text[];
$$;
revoke all on function private.workspace_supervisor_permissions() from public, anon;
grant execute on function private.workspace_supervisor_permissions() to authenticated;

-- The departments the caller runs in a business: above staff level only (reports.view and a
-- management- or supervisor-grade key), then the can_manage_department set, departments not
-- archived, and only departments the person can see. Visibility is written out here (the same
-- rule as the departments SELECT policy: an organisation-wide department, or one at a property
-- they have through locations.access_all or an assignment), so the answer is the same whether
-- RLS applies (workspace_context, invoker) or not (ai_run_tool_call, definer).
create or replace function private.workspace_managed_departments(p_org uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  with me as (
    select m.id, m.role_id
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
      and o.archived_at is null
  ),
  keys as (
    select coalesce(array_agg(rp.permission_key), '{}'::text[]) as k
    from public.role_permissions rp join me on rp.role_id = me.role_id
  ),
  f as (
    select 'reports.view' = any(k)
             and k && (private.workspace_management_permissions()
                       || private.workspace_supervisor_permissions()) as lead,
           k && array['locations.access_all', 'departments.access_all']::text[] as access_all,
           'locations.access_all' = any(k) as all_locations
    from keys
  )
  select d.id
  from public.departments d, f
  where d.organisation_id = p_org and d.archived_at is null and f.lead
    -- Visible to the person (mirrors the departments SELECT policy).
    and (d.location_id is null or f.all_locations
         or exists (select 1 from public.employee_assignments a join me on a.membership_id = me.id
                    where a.location_id = d.location_id))
    and (f.access_all
         or exists (select 1 from public.employee_assignments a join me on a.membership_id = me.id
                    where a.department_id = d.id
                       or (a.department_id is null and d.location_id = a.location_id)));
$$;
revoke all on function private.workspace_managed_departments(uuid) from public, anon;
grant execute on function private.workspace_managed_departments(uuid) to authenticated;

create or replace function private.workspace_level(p_org uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with me as (
    select m.id, m.role_id
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
      and o.archived_at is null
  ),
  keys as (
    select coalesce(array_agg(rp.permission_key), '{}'::text[]) as k
    from public.role_permissions rp join me on rp.role_id = me.role_id
  ),
  f as (
    select 'reports.view' = any(k) as reports,
           k && private.workspace_management_permissions() as manages,
           k && private.workspace_supervisor_permissions() as supervises,
           'locations.access_all' = any(k)
             or exists (select 1 from public.employee_assignments a join me on a.membership_id = me.id
                        where a.department_id is null) as unscoped
    from keys
  )
  select case
    when not exists (select 1 from me) then 'staff'
    when f.reports and f.manages and f.unscoped then 'management'
    when f.reports and (f.manages or f.supervises)
         and exists (select 1 from private.workspace_managed_departments(p_org)) then 'department'
    else 'staff'
  end
  from f;
$$;
revoke all on function private.workspace_level(uuid) from public, anon;
grant execute on function private.workspace_level(uuid) to authenticated;

create or replace function public.workspace_context(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as uid
  ),
  org as (
    select o.* from public.organisations o
    where o.slug = lower(p_slug) and o.archived_at is null
  ),
  membership as (
    select m.id, m.role_id, r.key as role_key, r.name as role_name
    from public.memberships m
    join org on org.id = m.organisation_id
    join me on m.user_id = me.uid
    join public.roles r on r.id = m.role_id and r.organisation_id = m.organisation_id
    where m.status = 'active'
  ),
  mods as (
    select private.workspace_modules(org.id) as j from org
  ),
  perms as (
    select array_agg(rp.permission_key) as keys
    from public.role_permissions rp join membership on rp.role_id = membership.role_id
  ),
  assignments as (
    select ea.location_id, ea.department_id, ea.job_position_id
    from public.employee_assignments ea join membership on ea.membership_id = membership.id
  ),
  -- Departments this person can see (departments RLS), not archived.
  visible_departments as (
    select d.id, d.location_id from public.departments d join org on d.organisation_id = org.id
    where d.archived_at is null
  ),
  -- 20261210600200: the departments the person runs, by the single level rule (empty below
  -- department level; private.workspace_managed_departments, under the caller's RLS).
  managed as (
    select x.id from org, private.workspace_managed_departments(org.id) as x(id)
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((select to_jsonb(keys) from perms where keys is not null), '[]'::jsonb),
    'modules', coalesce((select j -> 'modules' from mods), '[]'::jsonb),
    'org_modules', coalesce((select j -> 'org_modules' from mods), '[]'::jsonb),
    'granted_modules', coalesce((select j -> 'granted_modules' from mods), '[]'::jsonb),
    'plan', (select j -> 'plan' from mods),
    'profile', (
      select jsonb_build_object('full_name', p.full_name, 'preferred_name', p.preferred_name)
      from public.profiles p join me on p.id = me.uid),
    'organisations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) order by o.name)
      from public.organisations o where o.archived_at is null), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n join org on org.id = n.organisation_id
      join me on n.recipient_id = me.uid where n.read_at is null),
    'assigned_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a), '[]'::jsonb),
    'department_ids', coalesce((
      select jsonb_agg(distinct a.department_id) from assignments a
      join visible_departments vd on vd.id = a.department_id), '[]'::jsonb),
    'department_kinds', coalesce((
      select jsonb_agg(distinct d.kind) from assignments a
      join public.departments d on d.id = a.department_id
      join visible_departments vd on vd.id = d.id), '[]'::jsonb),
    'whole_property_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a where a.department_id is null), '[]'::jsonb),
    'managed_department_ids', coalesce((select jsonb_agg(id order by id) from managed), '[]'::jsonb),
    'job_positions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id)
      from public.job_positions p
      where p.id in (select a.job_position_id from assignments a)), '[]'::jsonb),
    -- 20261210600200: the single level rule (private.workspace_level).
    'workspace_level', (select private.workspace_level(org.id) from org)
  ) end;
$$;


create or replace function public.ai_run_tool_call(
  p_organisation_id uuid, p_run_id uuid, p_run_key text, p_seq integer, p_tool text,
  p_status text, p_reason text, p_input jsonb, p_sources jsonb, p_duration_ms integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.ai_core_tools;
  v_next integer;
  v_levels constant text[] := array['staff', 'department', 'management'];
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.copilot'))
     or not exists (
       select 1 from public.ai_runs r
       where r.id = p_run_id and r.organisation_id = p_organisation_id
         and r.user_id = auth.uid() and r.status = 'running')
     or not private.ai_run_key_ok(p_run_id, p_run_key) then
    raise exception 'That assistant run cannot be updated.' using errcode = '42501';
  end if;
  select * into t from private.ai_core_tools where name = p_tool;
  if not found then
    raise exception 'Unknown assistant tool.' using errcode = 'P0001';
  end if;
  if t.name = 'unknown_tool' and p_status <> 'not_permitted' then
    raise exception 'An unknown tool can only be recorded as refused.' using errcode = 'P0001';
  end if;
  -- A result can only be recorded for a tool the person could run: its permission, its modules
  -- and its minimum level (the code checked the same before running it). The level is the one
  -- the whole app uses, private.workspace_level (20261210600200).
  if p_status = 'ok' and (
       not private.has_permission(p_organisation_id, t.permission)
       or exists (select 1 from unnest(t.modules) m
                  where not private.module_member(p_organisation_id, m))
       or array_position(v_levels, private.workspace_level(p_organisation_id))
          < array_position(v_levels, t.min_level)) then
    raise exception 'That assistant tool is not available to you.' using errcode = '42501';
  end if;
  select coalesce(max(c.seq), 0) + 1 into v_next from public.ai_tool_calls c where c.run_id = p_run_id;
  if p_seq is distinct from v_next then
    raise exception 'Tool calls must be recorded in order.' using errcode = 'P0001';
  end if;
  insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, reason,
                                    sensitivity, access, input, sources, duration_ms)
  values (p_organisation_id, p_run_id, auth.uid(), p_seq, t.name, p_status, left(p_reason, 40),
          t.sensitivity, t.access,
          case when jsonb_typeof(p_input) = 'object' then p_input else '{}'::jsonb end,
          case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end,
          least(greatest(coalesce(p_duration_ms, 0), 0), 600000));
end;
$$;
revoke all on function public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer) from public, anon;
grant execute on function public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer) to authenticated;

drop function private.ai_caller_level(uuid);
