-- Taventra Hub · access-rule helpers keep their plans (09/12/2026).
--
-- The eight set-based helpers behind the access rules (SECURITY.md §1u) were SQL functions.
-- As SECURITY DEFINER functions they are never inlined, so the database planned each one again
-- on every call: with about 40 tables behind the Action Centre that was most of its time on the
-- live database (0.3–16 ms per call). As PL/pgSQL each connection plans them once and keeps
-- the plan. Measured on the local harness: Action Centre repeat calls about 25 ms → 14 ms,
-- first call on a new connection about 104 ms → 92 ms.
--
-- Only the language changes. Each query is copied word for word from the current definition
-- (the latest migrations; checked identical to the live database on 09/12/2026), wrapped in
-- "return query"; #variable_conflict
-- use_column keeps column names meaning columns where the function returns a table. Same
-- signatures, return types, STABLE, SECURITY DEFINER and search_path ''; CREATE OR REPLACE keeps
-- the existing grants (execute for authenticated only).
-- Test: supabase/tests/rls_helpers_plpgsql_test.sql (identical rows to the SQL definitions for
-- seven kinds of caller and every permission key).

create or replace function private.rls_member_orgs()
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
end;
$$;

create or replace function private.rls_my_memberships()
returns table (organisation_id uuid, membership_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.organisation_id, m.id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
end;
$$;

create or replace function private.rls_permission_orgs(p_perm text)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and rp.permission_key = p_perm;
end;
$$;

create or replace function private.rls_all_department_orgs()
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.organisation_id
  from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'));
end;
$$;

create or replace function private.rls_assigned_locations()
returns table (organisation_id uuid, location_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select ea.organisation_id, ea.location_id
  from public.employee_assignments ea
  join public.memberships m on m.id = ea.membership_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and ea.organisation_id in (select private.rls_member_orgs());
end;
$$;

create or replace function private.rls_department_assignments()
returns table (organisation_id uuid, location_id uuid, department_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.organisation_id, ea.location_id, ea.department_id
  from public.memberships m
  join public.employee_assignments ea on ea.membership_id = m.id
  where m.user_id = (select auth.uid()) and m.status = 'active';
end;
$$;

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
end;
$$;

create or replace function private.rls_viewable_members(p_perm text)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select m.id from public.memberships m where m.user_id = (select auth.uid())
  union
  select private.rls_manageable_members(p_perm);
end;
$$;
