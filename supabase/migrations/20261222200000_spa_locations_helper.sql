-- Taventra Hub · Department home, task 1 (1/3): one rule for who may open a property's spa.
-- Plan: docs/superpowers/plans/2026-12-22-department-home.md (decision 4).
--
-- The leak: spa access asked can_access_department(…, spa_settings.department_id), which is true for everyone while the
-- link is empty, and rows booked while it was empty keep no department, so choosing one later did not close them.
--
-- private.rls_spa_locations(): the (business, property) pairs whose spa the signed-in person may open. It fails closed:
--  * people with locations.access_all or departments.access_all: every property of the business (which properties they
--    may see is still decided by the location rule beside it);
--  * people assigned to the whole property (an assignment there with no department);
--  * people assigned, at that property, to the department in spa_settings.department_id (archived or not: an archived
--    department stays linked, it never opens the spa to others);
--  * only while no department is chosen: a named therapist (spa_therapist_treatments) of a treatment in use at that
--    property who is also assigned to that property.
-- It is always added to the existing checks with AND, so it can only narrow access.
-- Nobody signed in (cron) gets no rows; the retention job does not use it.
--
-- public.spa_my_locations(org): the same list for one business, so a page can say "you can't open this spa" instead of
-- showing an empty diary.
-- New functions only. Tests: supabase/tests/spa_department_access_test.sql.

create function private.rls_spa_locations()
returns table (organisation_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  with me as (
    select m.id, m.organisation_id,
           exists (select 1 from public.role_permissions rp
                   where rp.role_id = m.role_id
                     and rp.permission_key in ('locations.access_all', 'departments.access_all')) as all_departments
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.user_id = (select auth.uid()) and m.status = 'active'
      and o.archived_at is null and o.suspended_at is null
  )
  select me.organisation_id, l.id
  from me
  join public.locations l on l.organisation_id = me.organisation_id
  where me.all_departments
  union
  select me.organisation_id, ea.location_id
  from me
  join public.employee_assignments ea on ea.membership_id = me.id and ea.organisation_id = me.organisation_id
  left join public.spa_settings s on s.location_id = ea.location_id and s.organisation_id = ea.organisation_id
  where not me.all_departments
    and (ea.department_id is null
         or ea.department_id = s.department_id
         or (s.department_id is null
             and exists (select 1
                         from public.spa_therapist_treatments l
                         join public.spa_treatments t on t.id = l.treatment_id
                         where l.membership_id = me.id
                           and t.location_id = ea.location_id and t.archived_at is null)));
end;
$$;
revoke all on function private.rls_spa_locations() from public, anon;
grant execute on function private.rls_spa_locations() to authenticated;

create function public.spa_my_locations(p_org uuid)
returns setof uuid
language sql stable security invoker set search_path = ''
as $$
  select s.location_id from private.rls_spa_locations() s where s.organisation_id = p_org;
$$;
revoke all on function public.spa_my_locations(uuid) from public, anon;
grant execute on function public.spa_my_locations(uuid) to authenticated;
