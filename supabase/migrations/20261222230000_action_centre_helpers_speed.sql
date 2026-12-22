-- Taventra Hub · Action Centre speed: two helper functions planned once per call.
--
-- Why: action_centre() timed out on the small live database when several people opened the
-- Overview at once. On a new connection much of the time goes on planning two helpers:
--   * private.rls_manageable_members worked out the caller's own memberships again for every
--     person in the business (a nested EXISTS); now one join from the caller's assignments.
--   * private.person_module_ok joined the membership into each of its four checks; now it reads the
--     person's one membership first (a person has at most one per business) and uses its id.
-- Same answers, same owner, SECURITY DEFINER, search_path and grants. CREATE OR REPLACE keeps the grants.
--
-- Previous definitions: rls_manageable_members in 20261211000100_rls_helpers_plpgsql.sql,
-- person_module_ok in 20261205170000_module_checks_plpgsql.sql.
-- Roll back: docs/rollback/2026-12-22-department-home-action-centre.sql.

create or replace function private.rls_manageable_members(p_perm text)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select target.id
  from public.memberships target
  where target.organisation_id in (select private.rls_permission_orgs(p_perm))
    and target.organisation_id in (select private.rls_permission_orgs('locations.access_all'))
  union
  select target.id
  from public.memberships me
  join public.employee_assignments mine on mine.membership_id = me.id
  join public.employee_assignments theirs on theirs.location_id = mine.location_id
  join public.memberships target on target.id = theirs.membership_id
  where me.user_id = (select auth.uid()) and me.status = 'active'
    and target.organisation_id in (select private.rls_permission_orgs(p_perm))
    and (mine.department_id is null
         or theirs.department_id = mine.department_id
         or target.organisation_id in (select private.rls_permission_orgs('departments.access_all')));
end;
$$;
revoke all on function private.rls_manageable_members(text) from public, anon;
grant execute on function private.rls_manageable_members(text) to authenticated;

create or replace function private.person_module_ok(org uuid, person uuid, module text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member uuid;
  v_role uuid;
begin
  if not coalesce((select md.department_scoped from public.modules md where md.key = module), true) then
    return true;
  end if;
  -- At most one row: a person has one membership per business (unique organisation_id, user_id).
  select m.id, m.role_id into v_member, v_role
  from public.memberships m
  where m.organisation_id = org and m.user_id = person and m.status = 'active';
  if v_member is null then
    return false;
  end if;
  return (
    exists (select 1 from public.role_permissions rp where rp.role_id = v_role
            and rp.permission_key in ('locations.access_all', 'departments.access_all'))
    or not exists (
      select 1 from public.employee_assignments ea
      join public.locations l on l.id = ea.location_id and l.archived_at is null
      left join public.departments d on d.id = ea.department_id
      where ea.membership_id = v_member and (ea.department_id is null or d.archived_at is null))
    or exists (
      select 1 from public.employee_assignments ea
      join public.locations l on l.id = ea.location_id and l.archived_at is null
      left join public.departments d on d.id = ea.department_id
      where ea.membership_id = v_member
        and (ea.department_id is null
             or (d.archived_at is null
                 and (not exists (select 1 from public.department_modules dm
                                  where dm.department_id = ea.department_id)
                      or exists (select 1 from public.department_modules dm
                                 where dm.department_id = ea.department_id
                                   and dm.module_key = module)))))
  );
end;
$$;
