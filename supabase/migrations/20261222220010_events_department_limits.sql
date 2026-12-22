-- Taventra Hub · Department home: events are run by the events team (22/12/2026).
--
-- Found on the local harness: a default Department Manager of any department (they all hold
-- events.manage) read organisers' contacts and quoted money, cancelled confirmed events and read
-- the money report; supervisors edited any working sheet. Now events.manage and events.sheets
-- also need: access to all departments or properties, a whole-property assignment at the event's
-- property, or an assignment there to a department of kind "events" (the property's or a
-- business-wide one). A property with no events department in use keeps the earlier rule, because
-- otherwise nobody but whole-property people could run its events.
-- Unchanged: confirmed events and their issued sheets with dietary needs for everyone with
-- events.view, chosen sheet readers, a person's own event tasks, and events.menu (the kitchen
-- attaches menus). Enquiries, drafts, dietary drafts and templates follow the new rule.
--
-- Previous definitions: private.ev_can 20261204201946; public.report_events 20261204202108 (with
-- `jit = off` from 20261209100600); policies: ev_event_details, ev_tasks 20261204201504;
-- ev_sheet_lines, ev_dietary, ev_event_field_values, ev_sheet_templates 20261205201200 (or their
-- table migration); ev_sheet_readers 20261205208000; ev_menus 20261205210100; ev_events
-- 20261206100200; ev_sheet_versions 20261206110100. Exact text and rollback:
-- docs/rollback/2026-12-22-department-home-events-housekeeping.sql.
-- Tests: supabase/tests/department_events_hk_test.sql (D1–D9).

create or replace function private.ev_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'events')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then true
             else private.can_access_location(p_org, p_location) end
    -- Running events belongs to the events team. Without a property (business-wide fields and
    -- templates): the events team of any property.
    and (p_perm not in ('events.manage', 'events.sheets')
         or exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
                    where k.organisation_id = p_org
                      and (p_location is null or k.location_id = p_location)));
$$;

-- Everything at the property for those who run its events and for menu holders; confirmed and
-- completed events for the team, as before.
alter policy "Events users can view events at their properties" on public.ev_events using (
  coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
  and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
       or coalesce((organisation_id, location_id) in
                   (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  and (
    ((coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
      or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
     and coalesce((organisation_id, location_id) in
                  (select k.organisation_id, k.location_id
                   from private.rls_department_kind_or_absent_locations('events') k), false))
    or coalesce(organisation_id in (select private.rls_permission_orgs('events.menu')), false)
    or (status in ('confirmed', 'completed')
        and (coalesce(organisation_id in (select private.rls_permission_orgs('events.view')), false)
             or coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
             or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false)
             or coalesce(id in (select private.rls_reader_events()), false)))
  )
);

alter policy "Events managers can view organiser details" on public.ev_event_details using (
  coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
  and event_id in (select e.id from public.ev_events e
                   where (e.organisation_id, e.location_id) in
                         (select k.organisation_id, k.location_id
                          from private.rls_department_kind_or_absent_locations('events') k))
);

alter policy "Events managers can view draft function sheets" on public.ev_sheet_lines using (
  coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
  and event_id in (select e.id from public.ev_events e
                   where (e.organisation_id, e.location_id) in
                         (select k.organisation_id, k.location_id
                          from private.rls_department_kind_or_absent_locations('events') k))
);

alter policy "Sheet writers can view draft dietary needs" on public.ev_dietary using (
  (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
   or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
  and event_id in (select e.id from public.ev_events e
                   where (e.organisation_id, e.location_id) in
                         (select k.organisation_id, k.location_id
                          from private.rls_department_kind_or_absent_locations('events') k))
);

alter policy "Sheet writers can view field answers" on public.ev_event_field_values using (
  (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
   or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
  and event_id in (select e.id from public.ev_events e
                   where (e.organisation_id, e.location_id) in
                         (select k.organisation_id, k.location_id
                          from private.rls_department_kind_or_absent_locations('events') k))
);

alter policy "Sheet writers can view sheet readers" on public.ev_sheet_readers using (
  (coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
   or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
  and event_id in (select e.id from public.ev_events e
                   where (e.organisation_id, e.location_id) in
                         (select k.organisation_id, k.location_id
                          from private.rls_department_kind_or_absent_locations('events') k))
);

-- Templates hold prices and belong to the whole business.
alter policy "Events managers can view sheet templates" on public.ev_sheet_templates using (
  coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
  and coalesce(organisation_id in (select k.organisation_id
                                   from private.rls_department_kind_or_absent_locations('events') k), false)
);

alter policy "Event tasks are visible to managers and their owner" on public.ev_tasks using (
  coalesce(organisation_id in (select private.rls_module_orgs('events')), false)
  and (assignee_id = (select auth.uid())
       or ((coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
            or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
           and event_id in (select e.id from public.ev_events e
                            where (e.organisation_id, e.location_id) in
                                  (select k.organisation_id, k.location_id
                                   from private.rls_department_kind_or_absent_locations('events') k))))
);

alter policy "Events users can view the menus of events they can see" on public.ev_menus using (
  event_id in (select e.id from public.ev_events e)
  and (coalesce(organisation_id in (select private.rls_permission_orgs('events.menu')), false)
       or (withdrawn_at is null
           and event_id in (select e.id from public.ev_events e where e.status in ('confirmed', 'completed')))
       or ((coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
            or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
           and event_id in (select e.id from public.ev_events e
                            where (e.organisation_id, e.location_id) in
                                  (select k.organisation_id, k.location_id
                                   from private.rls_department_kind_or_absent_locations('events') k))))
);

alter policy "Writers, or viewers of a confirmed event, view issued sheets" on public.ev_sheet_versions using (
  event_id in (select e.id from public.ev_events e)
  and (event_id in (select e.id from public.ev_events e where e.status in ('confirmed', 'completed'))
       or ((coalesce(organisation_id in (select private.rls_permission_orgs('events.manage')), false)
            or coalesce(organisation_id in (select private.rls_permission_orgs('events.sheets')), false))
           and event_id in (select e.id from public.ev_events e
                            where (e.organisation_id, e.location_id) in
                                  (select k.organisation_id, k.location_id
                                   from private.rls_department_kind_or_absent_locations('events') k))))
);

-- Money: only the properties where the caller runs events.
create or replace function public.report_events(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'events') and private.has_permission(p_org, 'events.manage')) then
    return jsonb_build_object('properties', '[]'::jsonb, 'types', '[]'::jsonb);
  end if;
  -- Refused, not zero: the figures exist, they are just not this person's to see.
  if not exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception 'Event figures are for the people who run events at this property.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
        and (l.organisation_id, l.id) in (
              select k.organisation_id, k.location_id
              from private.rls_department_kind_or_absent_locations('events') k)
    ),
    ev as (
      select e.location_id, e.event_type, e.status, coalesce(e.final_guests, e.guests) as guests,
             d.quoted_total_pence
      from public.ev_events e
      left join public.ev_event_details d on d.event_id = e.id
      where e.organisation_id = p_org and e.location_id in (select id from locs)
        and (e.starts_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id, count(*) as events,
             count(*) filter (where status = 'confirmed') as confirmed,
             count(*) filter (where status = 'completed') as completed,
             count(*) filter (where status = 'cancelled') as cancelled,
             count(*) filter (where status in ('enquiry', 'provisional')) as pending,
             coalesce(sum(guests) filter (where status in ('confirmed', 'completed')), 0) as guests,
             coalesce(sum(quoted_total_pence) filter (where status in ('confirmed', 'completed')), 0) as value
      from ev group by location_id
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name, 'events', p.events, 'confirmed', p.confirmed,
                 'completed', p.completed, 'cancelled', p.cancelled, 'pending', p.pending,
                 'guests', p.guests, 'quoted_pence', p.value)
               order by l.name)
        from locs l join per_location p on p.location_id = l.id), '[]'::jsonb),
      'types', coalesce((
        select jsonb_agg(jsonb_build_object('event_type', t.event_type, 'events', t.events, 'guests', t.guests)
               order by t.events desc, t.event_type)
        from (select event_type, count(*) as events,
                     coalesce(sum(guests) filter (where status in ('confirmed', 'completed')), 0) as guests
              from ev where status <> 'cancelled' group by event_type) t), '[]'::jsonb)
    )
  );
end;
$function$;
