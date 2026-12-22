-- Taventra Hub · Department home: "which properties do I cover for this kind of department?"
-- (22/12/2026, docs/superpowers/plans/2026-12-22-department-home.md, task 3).
--
-- Set-based helpers for rules such as "only the events team runs events". The kind is the
-- department's `kind` column: never its name, and never the person's role.
--  * private.rls_department_kind_locations(kind): (business, property) pairs the caller covers:
--    every property they can open when they have access to all departments or all properties;
--    a property where they have a whole-property assignment; a property where they are
--    assigned to a department of that kind in use (the property's own or a business-wide one).
--  * private.rls_department_kind_or_absent_locations(kind): the same, plus the caller's assigned
--    properties that have no department of that kind in use, so a small site without, say, an
--    events department can still run its events. NEVER use this one for personal data that must
--    stay closed.
--  * public.my_department_kind_locations(org, kinds): the same answer for the screens, so they
--    hide what the database refuses. It gives back property ids only.
-- The helpers say nothing about modules or permissions: combine them with
-- private.rls_module_orgs() and private.rls_permission_orgs().
-- New functions: no previous definition. Rollback:
-- docs/rollback/2026-12-22-department-home-events-housekeeping.sql.
-- Tests: supabase/tests/department_events_hk_test.sql (D8, D9, H8).

create function private.rls_department_kind_locations(p_kind text)
returns table (organisation_id uuid, location_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select l.organisation_id, l.id
  from public.locations l
  where l.organisation_id in (select private.rls_permission_orgs('locations.access_all'))
  union
  select a.organisation_id, a.location_id
  from private.rls_department_assignments() a
  left join public.departments d on d.id = a.department_id
  where a.location_id is not null
    and a.organisation_id in (select private.rls_member_orgs())
    and (a.department_id is null
         or (d.kind = p_kind and d.archived_at is null)
         or a.organisation_id in (select private.rls_all_department_orgs()));
end;
$$;

create function private.rls_department_kind_or_absent_locations(p_kind text)
returns table (organisation_id uuid, location_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  select k.organisation_id, k.location_id from private.rls_department_kind_locations(p_kind) k
  union
  select a.organisation_id, a.location_id
  from private.rls_assigned_locations() a
  where not exists (
    select 1 from public.departments d
    where d.organisation_id = a.organisation_id and d.kind = p_kind and d.archived_at is null
      and (d.location_id is null or d.location_id = a.location_id));
end;
$$;

create function public.my_department_kind_locations(p_org uuid, p_kinds text[])
returns table (kind text, location_id uuid, department_absent boolean)
language sql
stable
set search_path = ''
as $$
  select k.kind, a.location_id,
         (a.organisation_id, a.location_id) not in (
           select s.organisation_id, s.location_id from private.rls_department_kind_locations(k.kind) s)
  from (select distinct u.kind from unnest(p_kinds) u(kind)) k
  cross join lateral private.rls_department_kind_or_absent_locations(k.kind) a
  where a.organisation_id = p_org;
$$;

revoke all on function private.rls_department_kind_locations(text) from public, anon;
revoke all on function private.rls_department_kind_or_absent_locations(text) from public, anon;
revoke all on function public.my_department_kind_locations(uuid, text[]) from public, anon;
grant execute on function private.rls_department_kind_locations(text) to authenticated;
grant execute on function private.rls_department_kind_or_absent_locations(text) to authenticated;
grant execute on function public.my_department_kind_locations(uuid, text[]) to authenticated;
