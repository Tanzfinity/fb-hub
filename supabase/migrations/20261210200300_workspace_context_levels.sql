-- Taventra Hub · Workspace foundation W4 · Departments, positions and level in workspace_context
-- (10/12/2026)
--
-- workspace_context() keeps every field it returned and adds:
--   department_ids               departments the person is assigned to (not archived)
--   department_kinds             the kinds (departments.kind) of those departments
--   whole_property_location_ids  properties where an assignment has no department (whole property)
--   managed_department_ids       departments the person runs: the can_manage_department rule
--                                (departments.access_all / locations.access_all, a whole-property
--                                assignment at the department's property, or an assignment to that
--                                department), counted only when they hold a lead permission (below)
--                                and only for departments they can see
--   job_positions                [{id, name}] of their assignments' positions
--   workspace_level              'management' | 'department' | 'staff', from permissions and
--                                assignments only (never role names):
--     management  holds locations.access_all or departments.access_all AND a lead permission
--     department  otherwise, holds a lead permission AND runs at least one department
--     staff       everyone else
--
-- Lead permissions (private.workspace_lead_permissions, mirrored by WORKSPACE_LEAD_PERMISSIONS in
-- src/core/tenancy.ts): the keys that open Settings (org.manage, people.view, modules.manage,
-- locations.manage, roles.manage, pms.manage, integrations.manage) and the team-lead keys
-- (checklists.manage, actions.resolve, tasks.manage, handovers.acknowledge, staff.manage,
-- incidents.manage, briefings.publish) — the same keys isFrontline() already uses, so a person
-- isFrontline() calls frontline is always 'staff' here.
--
-- Still one round trip, still SECURITY INVOKER: every new read runs under the caller's RLS.

create or replace function private.workspace_lead_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'org.manage', 'people.view', 'modules.manage', 'locations.manage', 'roles.manage', 'pms.manage',
    'integrations.manage',
    'checklists.manage', 'actions.resolve', 'tasks.manage', 'handovers.acknowledge', 'staff.manage',
    'incidents.manage', 'briefings.publish'
  ]::text[];
$$;
revoke all on function private.workspace_lead_permissions() from public, anon;
grant execute on function private.workspace_lead_permissions() to authenticated;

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
  flags as (
    select coalesce(keys && array['locations.access_all', 'departments.access_all']::text[], false) as access_all,
           coalesce(keys && private.workspace_lead_permissions(), false) as lead
    from perms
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
  managed as (
    select vd.id from visible_departments vd, flags
    where flags.lead and (
      flags.access_all
      or exists (select 1 from assignments a
                 where a.department_id = vd.id
                    or (a.department_id is null and (vd.location_id is null or vd.location_id = a.location_id)))
    )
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
    'workspace_level', (
      select case
        when flags.access_all and flags.lead then 'management'
        when flags.lead and exists (select 1 from managed) then 'department'
        else 'staff' end
      from flags)
  ) end;
$$;
