-- Taventra Hub · Events: issued sheets of reopened or cancelled events for writers only (06/12/2026).
--
-- The ev_sheet_versions policy (20261204201504) was "the event is visible". Since 20261206100200
-- every events.menu holder (every Head Chef role, and any custom menu role) sees events of every
-- status, so it also saw the issued snapshots, with their dietary needs and extra details, of
-- cancelled and reopened (enquiry / provisional) events. Now a snapshot is visible when its event
-- is visible AND either the caller holds events.manage or events.sheets in that business, or the
-- event is confirmed or completed. Readers and view-only members are unchanged (they only see
-- confirmed or completed events anyway). Set-based helpers only. Grants on the table are unchanged.

drop policy "People who can see an event can view its issued sheets" on public.ev_sheet_versions;
create policy "Writers, or anyone who can see a confirmed or completed event, can view its issued sheets"
  on public.ev_sheet_versions for select to authenticated
  using (
    event_id in (select e.id from public.ev_events e)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
         or event_id in (select e.id from public.ev_events e where e.status in ('confirmed', 'completed')))
  );
