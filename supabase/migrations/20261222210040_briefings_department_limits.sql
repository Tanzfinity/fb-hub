-- Taventra Hub · Briefings follow the department rule.
-- Previous policies: 20261202012635_stage_c_briefings, as rewritten set-based by
-- 20261203041216_rls_set_based_checks.
--
-- Anyone with briefings.publish read, archived and published briefings for every department at
-- their property. Now:
-- * read: as addressed to you, or that you published; publishers also read their departments'
--   briefings and the ones for a whole property (unchanged for whole-property people);
-- * publish and archive: a department's briefing by people who run that department; one for the
--   whole property (no department) by people who cover the whole property or every department.
--   Every property at once still needs locations.access_all to publish.

drop policy "Staff can view briefings addressed to them" on public.briefings;
create policy "Staff can view briefings addressed to them"
  on public.briefings for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('briefings')), false)
    and (
      published_by = (select auth.uid())
      or (archived_at is null
          and (select private.briefing_audience(organisation_id, location_id, department_id, (select auth.uid()))))
      or (coalesce(organisation_id in (select private.rls_permission_orgs('briefings.publish')), false)
          and (location_id is null
               or coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
               or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
          and (department_id is null
               or coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
               or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id
                    from private.rls_department_assignments() a where a.department_id is null), false)
               or coalesce((organisation_id, department_id) in (select a.organisation_id, a.department_id
                    from private.rls_department_assignments() a), false)))
    )
  );

drop policy "Managers can publish briefings" on public.briefings;
create policy "Managers can publish briefings"
  on public.briefings for insert to authenticated
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('briefings')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('briefings.publish')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or (location_id is not null
             and coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)))
    and (coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id
              from private.rls_department_assignments() a where a.department_id is null), false)
         or coalesce((organisation_id, location_id, department_id) in (select a.organisation_id, a.location_id, a.department_id
              from private.rls_department_assignments() a), false))
  );

drop policy "Managers can archive briefings" on public.briefings;
create policy "Managers can archive briefings"
  on public.briefings for update to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('briefings')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('briefings.publish')), false)
    and (location_id is null
         or coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (coalesce(organisation_id in (select private.rls_all_department_orgs()), false)
         -- Someone who covers a whole property may archive its briefings and, as before, one sent
         -- to every property.
         or (location_id is null and coalesce(organisation_id in (select a.organisation_id
              from private.rls_department_assignments() a where a.department_id is null), false))
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id
              from private.rls_department_assignments() a where a.department_id is null), false)
         or coalesce((organisation_id, location_id, department_id) in (select a.organisation_id, a.location_id, a.department_id
              from private.rls_department_assignments() a), false))
  )
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('briefings.publish')), false));
