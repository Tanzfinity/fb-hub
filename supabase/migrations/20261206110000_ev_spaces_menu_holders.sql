-- Taventra Hub · Events: menu holders read the rooms at their properties (06/12/2026).
--
-- A custom role with only "Attach event menus" (events.menu) opens the event page (20261206100200)
-- but could not read ev_spaces, so the room showed blank. The live policy gets one more branch,
-- events.menu, beside view / manage / sheets; the property rule is unchanged. Rooms hold names,
-- capacities and notes only. Set-based helpers only. Grants on the table are unchanged.

drop policy "Events users can view spaces at their properties" on public.ev_spaces;
create policy "Events users can view spaces at their properties"
  on public.ev_spaces for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.menu')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
