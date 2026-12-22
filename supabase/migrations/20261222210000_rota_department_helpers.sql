-- Taventra Hub · Rota department limits, part 1: two set-based helpers for the policies and
-- functions that follow (department home, 22/12/2026).
--
-- * private.rota_property_locations(): properties whose WHOLE rota the signed-in person plans
--   (every department). Narrower than private.rota_managed_locations() (20261203155711), which
--   also holds the properties where someone plans one department only and stays as it is.
-- * private.rota_team_members(): people the signed-in person may put on a rota. The people they
--   manage (private.rls_manageable_members), plus people with no department at a property where
--   they work: private.shift_before_write lets a department's manager roster those too.

create function private.rota_property_locations()
returns table (organisation_id uuid, location_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.organisation_id, m.location_id
  from private.rota_managed_locations() m
  where m.organisation_id in (select private.rls_all_department_orgs())
     or (m.organisation_id, m.location_id) in (
       select a.organisation_id, a.location_id
       from private.rls_department_assignments() a
       where a.department_id is null);
$$;
revoke all on function private.rota_property_locations() from public, anon;
grant execute on function private.rota_property_locations() to authenticated;
comment on function private.rota_property_locations() is
  'Properties whose whole rota (every department) the signed-in person plans. Set-based, for RLS.';

create function private.rota_team_members()
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select private.rls_manageable_members('rota.manage')
  union
  select ea.membership_id
  from public.employee_assignments ea
  join private.rota_managed_locations() m
    on m.organisation_id = ea.organisation_id and m.location_id = ea.location_id
  where ea.department_id is null;
$$;
revoke all on function private.rota_team_members() from public, anon;
grant execute on function private.rota_team_members() to authenticated;
comment on function private.rota_team_members() is
  'People the signed-in person may put on a rota: those they manage, and people with no department at their properties. Set-based, for RLS.';
