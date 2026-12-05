-- Taventra Hub · Events: who reads what once there are sheet writers (05/12/2026).
--
-- Sheet writers (events.sheets) see every event at their properties (sheets are often written
-- before confirmation), its rooms, tasks, dietary needs and extra field answers. They do not
-- see organiser details or sheet lines (which carry prices); the later write functions
-- hand them the lines without prices. Templates carry prices: events managers only.
-- Policies are replaced from the live definitions; every check is the set-based
-- private.rls_* form.

create or replace function private.ev_can_write_sheet(p_org uuid, p_location uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return private.ev_can(p_org, p_location, 'events.manage')
      or private.ev_can(p_org, p_location, 'events.sheets');
end;
$$;
revoke all on function private.ev_can_write_sheet(uuid, uuid) from public, anon;

-- Spaces
drop policy "Events users can view spaces at their properties" on public.ev_spaces;
create policy "Events users can view spaces at their properties"
  on public.ev_spaces for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

-- Events
drop policy "Events users can view events at their properties" on public.ev_events;
create policy "Events users can view events at their properties"
  on public.ev_events for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
         or (status in ('confirmed', 'completed')
             and coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)))
  );

-- Tasks
drop policy "Event tasks are visible to managers and their owner" on public.ev_tasks;
create policy "Event tasks are visible to managers and their owner"
  on public.ev_tasks for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (assignee_id = (select auth.uid())
         or ((coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
              or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
             and event_id in (select e.id from public.ev_events e)))
  );

-- Dietary needs
drop policy "Events managers can view draft dietary needs" on public.ev_dietary;
create policy "Sheet writers can view draft dietary needs"
  on public.ev_dietary for select to authenticated
  using (
    (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
     or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
    and event_id in (select e.id from public.ev_events e)
  );

-- Extra fields: anyone with events access in a business that has the module
create policy "Events users can view sheet fields"
  on public.ev_fields for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
  );

-- Field answers: sheet writers and managers, for events they can see
create policy "Sheet writers can view field answers"
  on public.ev_event_field_values for select to authenticated
  using (
    (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
     or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
    and event_id in (select e.id from public.ev_events e)
  );

-- Templates carry prices: events managers only
create policy "Events managers can view sheet templates"
  on public.ev_sheet_templates for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
  );
