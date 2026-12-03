-- F&B Hub · Faster row-level security (03/12/2026).
--
-- Problem: policies called helpers such as private.can_view_member(membership_id, ...) or
-- private.can_manage_department(organisation_id, location_id, department_id) with the row's own
-- columns. Postgres cannot cache those calls, so every row ran 10–20 nested SECURITY DEFINER
-- functions (about 1 ms a row). A 70-person business took 1.4 s to read its rota and 1.2 s to
-- read its timesheets, and every button that saved something waited for that.
--
-- Fix: each helper gets a set-returning twin that lists, once per query, the organisations,
-- locations, departments or people the signed-in user can reach. Policies then test
-- "row value IN (that list)", which Postgres evaluates once per statement and hashes.
-- The rules themselves do not change: each replacement is the same condition written as a
-- set, wrapped in COALESCE(..., false) so NULLs behave exactly as the old functions did
-- (they returned false, never NULL). The old helpers stay for functions and triggers.

-- 1. Set-returning helpers --------------------------------------------------------------------

-- private.is_org_member(org)
create or replace function private.rls_member_orgs()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
$$;

-- private.module_member(org, module) = is_org_member(org) and module_enabled(org, module)
create or replace function private.rls_module_orgs(p_module text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and exists (select 1 from public.organisation_modules om
                where om.organisation_id = m.organisation_id and om.module_key = p_module
                  and om.disabled_at is null);
$$;

-- private.has_permission(org, perm)
create or replace function private.rls_permission_orgs(p_perm text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and rp.permission_key = p_perm;
$$;

-- private.my_membership(org), as (organisation, membership) pairs
create or replace function private.rls_my_memberships()
returns table (organisation_id uuid, membership_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.organisation_id, m.id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
$$;

-- The assignment half of private.can_access_location(org, loc):
-- is_org_member(org) and an active assignment of mine at that location.
create or replace function private.rls_assigned_locations()
returns table (organisation_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select ea.organisation_id, ea.location_id
  from public.employee_assignments ea
  join public.memberships m on m.id = ea.membership_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and ea.organisation_id in (select private.rls_member_orgs());
$$;

-- Organisations where my active role holds locations.access_all or departments.access_all
-- (the first branch of can_manage_department / person_can_access_department).
create or replace function private.rls_all_department_orgs()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.organisation_id
  from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'));
$$;

-- My active assignments (the second branch of the department checks).
create or replace function private.rls_department_assignments()
returns table (organisation_id uuid, location_id uuid, department_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.organisation_id, ea.location_id, ea.department_id
  from public.memberships m
  join public.employee_assignments ea on ea.membership_id = m.id
  where m.user_id = (select auth.uid()) and m.status = 'active';
$$;

-- private.can_manage_member(membership, perm), as the list of memberships
create or replace function private.rls_manageable_members(p_perm text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select target.id
  from public.memberships target
  where target.organisation_id in (select private.rls_permission_orgs(p_perm))
    and (
      target.organisation_id in (select private.rls_permission_orgs('locations.access_all'))
      or exists (
        select 1
        from public.employee_assignments mine
        join public.memberships me on me.id = mine.membership_id
          and me.user_id = (select auth.uid()) and me.status = 'active'
        join public.employee_assignments theirs on theirs.location_id = mine.location_id
        where theirs.membership_id = target.id
          and (mine.department_id is null
               or theirs.department_id = mine.department_id
               or target.organisation_id in (select private.rls_permission_orgs('departments.access_all')))
      )
    );
$$;

-- private.can_view_member(membership, perm): yourself, or someone you could manage.
create or replace function private.rls_viewable_members(p_perm text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.memberships m where m.user_id = (select auth.uid())
  union
  select private.rls_manageable_members(p_perm);
$$;

do $grants$
declare f text;
begin
  foreach f in array array[
    'private.rls_member_orgs()', 'private.rls_module_orgs(text)', 'private.rls_permission_orgs(text)',
    'private.rls_my_memberships()', 'private.rls_assigned_locations()', 'private.rls_all_department_orgs()',
    'private.rls_department_assignments()', 'private.rls_manageable_members(text)',
    'private.rls_viewable_members(text)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $grants$;

-- 2. Rewrite the policies ----------------------------------------------------------------------
-- Calls whose arguments are plain column references are replaced; anything else is left as it
-- was. Both the "( SELECT private.f(...) AS f)" form and the bare call are handled.

create or replace function private.rls_rewrite(p_expr text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  c constant text := '([a-z_]+(?:\.[a-z_]+)?)';        -- a column reference
  l constant text := '(''[a-z_.]+''::text)';            -- a permission or module key
  s text := p_expr;
  f text;
begin
  if s is null then
    return null;
  end if;
  -- Drop the scalar-subquery wrapper around calls we are about to replace.
  foreach f in array array['module_member', 'has_permission', 'is_org_member', 'can_access_location',
                           'can_manage_department', 'can_access_department', 'can_view_member',
                           'can_manage_member', 'my_membership'] loop
    s := regexp_replace(s, '\( SELECT (private\.' || f || '\(' || c || '(?:, ' || c || ')?(?:, ' || c || ')?(?:, ' || l || ')?\)) AS ' || f || '\)', '\1', 'g');
  end loop;

  s := regexp_replace(s, 'private\.module_member\(' || c || ', ' || l || '\)',
         'COALESCE((\1 IN (SELECT private.rls_module_orgs(\2))), false)', 'g');
  s := regexp_replace(s, 'private\.has_permission\(' || c || ', ' || l || '\)',
         'COALESCE((\1 IN (SELECT private.rls_permission_orgs(\2))), false)', 'g');
  s := regexp_replace(s, 'private\.is_org_member\(' || c || '\)',
         'COALESCE((\1 IN (SELECT private.rls_member_orgs())), false)', 'g');
  s := regexp_replace(s, 'private\.can_access_location\(' || c || ', ' || c || '\)',
         '(COALESCE((\1 IN (SELECT private.rls_permission_orgs(''locations.access_all''::text))), false)'
         || ' OR COALESCE(((\1, \2) IN (SELECT a.organisation_id, a.location_id FROM private.rls_assigned_locations() a)), false))', 'g');
  s := regexp_replace(s, 'private\.can_manage_department\(' || c || ', ' || c || ', ' || c || '\)',
         '(COALESCE((\1 IN (SELECT private.rls_all_department_orgs())), false)'
         || ' OR COALESCE(((\1, \2) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)'
         || ' OR COALESCE(((\1, \2, \3) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false))', 'g');
  s := regexp_replace(s, 'private\.can_access_department\(' || c || ', ' || c || ', ' || c || '\)',
         '(\3 IS NULL'
         || ' OR COALESCE((\1 IN (SELECT private.rls_all_department_orgs())), false)'
         || ' OR COALESCE(((\1, \2) IN (SELECT a.organisation_id, a.location_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)'
         || ' OR COALESCE(((\1, \2, \3) IN (SELECT a.organisation_id, a.location_id, a.department_id FROM private.rls_department_assignments() a)), false)'
         || ' OR (\2 IS NULL AND (COALESCE((\1 IN (SELECT a.organisation_id FROM private.rls_department_assignments() a WHERE a.department_id IS NULL)), false)'
         || ' OR COALESCE(((\1, \3) IN (SELECT a.organisation_id, a.department_id FROM private.rls_department_assignments() a)), false))))', 'g');
  s := regexp_replace(s, 'private\.can_view_member\(' || c || ', ' || l || '\)',
         'COALESCE((\1 IN (SELECT private.rls_viewable_members(\2))), false)', 'g');
  s := regexp_replace(s, 'private\.can_manage_member\(' || c || ', ' || l || '\)',
         'COALESCE((\1 IN (SELECT private.rls_manageable_members(\2))), false)', 'g');
  -- "membership_id = private.my_membership(organisation_id)"
  s := regexp_replace(s, c || ' = private\.my_membership\(' || c || '\)',
         'COALESCE(((\2, \1) IN (SELECT a.organisation_id, a.membership_id FROM private.rls_my_memberships() a)), false)', 'g');
  return s;
end;
$$;
revoke all on function private.rls_rewrite(text) from public, anon, authenticated;
