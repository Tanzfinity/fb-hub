-- Taventra Hub · Department home, task 10: who may see and run a property's other work
-- (22/12/2026, docs/superpowers/plans/2026-12-22-department-home.md).
--
-- Set-based helpers on top of private.rls_department_kind_locations() (20261222220000). They look at
-- the department's `kind`, never at its name or the person's role, and say nothing about modules or
-- permissions: combine them with private.rls_module_orgs() and private.rls_permission_orgs().
--  * rls_whole_property_locations(): properties the caller covers as a whole (access to all
--    properties or all departments, or an assignment to the property without a department).
--  * rls_whole_business_orgs(): businesses the caller covers as a whole: access to all properties,
--    or whole-property cover of every property in use (the general manager of a one-site business).
--  * rls_stock_locations(): stock items, counts sign-off and costs: whole property, kitchen and bar;
--    everyone assigned there where the property has neither a kitchen nor a bar department.
--  * rls_refusal_locations(): the refusals log: whole property, bar and restaurant.
--  * rls_licence_locations(): a property's licences: whole property and its management department.
--  * rls_maintenance_locations(): managing repairs and equipment: whole property and maintenance;
--    everyone assigned there where the property has no maintenance department.
--  * public.my_property_limits(org): the same answers for the screens and reports, one row for each
--    property the caller can open. Presentation only: the database checks every read and write.
-- New functions: no previous definition.
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql.
-- Tests: supabase/tests/department_other_limits_test.sql.

create function private.rls_whole_property_locations()
returns table (organisation_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  select l.organisation_id, l.id
  from public.locations l
  where l.organisation_id in (select private.rls_permission_orgs('locations.access_all'))
  union
  select a.organisation_id, a.location_id
  from private.rls_department_assignments() a
  where a.location_id is not null
    and a.organisation_id in (select private.rls_member_orgs())
    and (a.department_id is null or a.organisation_id in (select private.rls_all_department_orgs()));
end;
$$;

create function private.rls_whole_business_orgs()
returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  select private.rls_permission_orgs('locations.access_all')
  union
  select w.organisation_id
  from (select distinct x.organisation_id from private.rls_whole_property_locations() x) w
  where not exists (
    select 1 from public.locations l
    where l.organisation_id = w.organisation_id and l.archived_at is null
      and l.id not in (select y.location_id from private.rls_whole_property_locations() y));
end;
$$;

create function private.rls_stock_locations()
returns table (organisation_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  select k.organisation_id, k.location_id from private.rls_department_kind_locations('kitchen') k
  union
  select b.organisation_id, b.location_id from private.rls_department_kind_locations('bar') b
  union
  (select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k
   intersect
   select b.organisation_id, b.location_id from private.rls_department_kind_or_absent_locations('bar') b);
end;
$$;

create function private.rls_refusal_locations()
returns table (organisation_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select k.organisation_id, k.location_id from private.rls_department_kind_locations('bar') k
  union
  select f.organisation_id, f.location_id from private.rls_department_kind_locations('foh') f;
$$;

create function private.rls_licence_locations()
returns table (organisation_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select k.organisation_id, k.location_id from private.rls_department_kind_locations('management') k;
$$;

create function private.rls_maintenance_locations()
returns table (organisation_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('maintenance') k;
$$;

create function public.my_property_limits(p_org uuid)
returns table (location_id uuid, whole_property boolean, whole_business boolean, stock boolean,
               maintenance boolean, refusals boolean, licences boolean, rota_property boolean,
               events boolean, housekeeping boolean, spa boolean)
language sql stable set search_path = '' as $$
  select l.id,
         l.id in (select x.location_id from private.rls_whole_property_locations() x),
         l.organisation_id in (select private.rls_whole_business_orgs()),
         l.id in (select x.location_id from private.rls_stock_locations() x),
         l.id in (select x.location_id from private.rls_maintenance_locations() x),
         l.id in (select x.location_id from private.rls_refusal_locations() x),
         l.id in (select x.location_id from private.rls_licence_locations() x),
         l.id in (select x.location_id from private.rota_property_locations() x),
         l.id in (select x.location_id from private.rls_department_kind_or_absent_locations('events') x),
         l.id in (select x.location_id from private.rls_department_kind_or_absent_locations('housekeeping') x),
         l.id in (select x.location_id from private.rls_spa_locations() x)
  from public.locations l
  where l.organisation_id = p_org
    and l.organisation_id in (select private.rls_member_orgs());
$$;

do $g$
declare f text;
begin
  foreach f in array array[
    'private.rls_whole_property_locations()', 'private.rls_whole_business_orgs()', 'private.rls_stock_locations()',
    'private.rls_refusal_locations()', 'private.rls_licence_locations()', 'private.rls_maintenance_locations()',
    'public.my_property_limits(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$g$;
