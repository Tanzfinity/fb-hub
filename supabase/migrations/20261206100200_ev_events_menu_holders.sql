-- Taventra Hub · Events: menu holders can open the events at their properties (06/12/2026).
--
-- A custom role with "Attach event menus" (events.menu) but not "View events" reached the event
-- page but could not read the event, and the bucket rule could not see provisional events, so it
-- could not attach a menu there although ev_add_menu allows it. The live policy (20261205208000)
-- gets one more branch, like events.sheets: menu holders see every event at their properties.
-- Organiser details, priced lines and sheet rows keep their own policies. Set-based helpers only.

drop policy "Events users can view events at their properties" on public.ev_events;
create policy "Events users can view events at their properties"
  on public.ev_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.menu')), false)
         or (status in ('confirmed', 'completed')
             and coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false))
         or (status in ('confirmed', 'completed')
             and coalesce(id in (select private.rls_reader_events()), false)))
  );
