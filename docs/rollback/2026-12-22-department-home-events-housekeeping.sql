-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 9.
--
-- Rollback for 20261222220000–20261222220020 (events and housekeeping department limits).
-- Puts back the exact functions and policies that were in force before (generated from the
-- database with pg_get_functiondef and pg_policies) and removes the new helpers. No data changes.
-- WARNING: this reopens the leaks those migrations close (organiser contacts and money, and
-- lost-property owners, to every department manager). Roll the app back first: its screens call
-- public.my_department_kind_locations, and without it they hide the managing controls.
-- To apply the migrations again afterwards, also remove their rows from
-- supabase_migrations.schema_migrations (versions 20261222220000, 20261222220010, 20261222220020).
-- Tested on the local harness: apply, roll back, compare every function and policy, apply again.
begin;

alter policy "Sheet writers can view draft dietary needs" on public.ev_dietary using (((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false)) AND (event_id IN ( SELECT e.id
   FROM ev_events e))));

alter policy "Events managers can view organiser details" on public.ev_event_details using ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) AND (event_id IN ( SELECT e.id
   FROM ev_events e))));

alter policy "Sheet writers can view field answers" on public.ev_event_field_values using (((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false)) AND (event_id IN ( SELECT e.id
   FROM ev_events e))));

alter policy "Events users can view events at their properties" on public.ev_events using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('events'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.menu'::text) AS rls_permission_orgs)), false) OR ((status = ANY (ARRAY['confirmed'::text, 'completed'::text])) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.view'::text) AS rls_permission_orgs)), false)) OR ((status = ANY (ARRAY['confirmed'::text, 'completed'::text])) AND COALESCE((id IN ( SELECT private.rls_reader_events() AS rls_reader_events)), false)))));

alter policy "Events users can view the menus of events they can see" on public.ev_menus using (((event_id IN ( SELECT e.id
   FROM ev_events e)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.menu'::text) AS rls_permission_orgs)), false) OR ((withdrawn_at IS NULL) AND (event_id IN ( SELECT e.id
   FROM ev_events e
  WHERE (e.status = ANY (ARRAY['confirmed'::text, 'completed'::text]))))))));

alter policy "Events managers can view draft function sheets" on public.ev_sheet_lines using ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) AND (event_id IN ( SELECT e.id
   FROM ev_events e))));

alter policy "Sheet writers can view sheet readers" on public.ev_sheet_readers using (((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false)) AND (event_id IN ( SELECT e.id
   FROM ev_events e))));

alter policy "Events managers can view sheet templates" on public.ev_sheet_templates using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('events'::text) AS rls_module_orgs)), false) AND COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false)));

alter policy "Writers, or viewers of a confirmed event, view issued sheets" on public.ev_sheet_versions using (((event_id IN ( SELECT e.id
   FROM ev_events e)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false) OR (event_id IN ( SELECT e.id
   FROM ev_events e
  WHERE (e.status = ANY (ARRAY['confirmed'::text, 'completed'::text])))))));

alter policy "Event tasks are visible to managers and their owner" on public.ev_tasks using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('events'::text) AS rls_module_orgs)), false) AND ((assignee_id = ( SELECT auth.uid() AS uid)) OR ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('events.sheets'::text) AS rls_permission_orgs)), false)) AND (event_id IN ( SELECT e.id
   FROM ev_events e))))));

CREATE OR REPLACE FUNCTION private.ev_can(p_org uuid, p_location uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(p_org, 'events')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then true
             else private.can_access_location(p_org, p_location) end;
$function$;

CREATE OR REPLACE FUNCTION private.hk_can(p_org uuid, p_location uuid, p_department uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.module_member(p_org, 'housekeeping')
    and private.has_permission(p_org, p_perm)
    and (p_location is null or private.can_access_location(p_org, p_location))
    and private.can_access_department(p_org, p_location, p_department);
$function$;

CREATE OR REPLACE FUNCTION private.hk_check_assignment(p_org uuid, st hk_room_status)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if st.assigned_to is not null and st.assigned_to is distinct from private.my_membership(p_org)
     and not private.has_permission(p_org, 'housekeeping.inspect')
     and not private.has_permission(p_org, 'housekeeping.manage') then
    raise exception 'This room is assigned to someone else.' using errcode = 'P0001';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.report_events(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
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
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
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

CREATE OR REPLACE FUNCTION public.hk_report_fault(p_org uuid, p_room_id uuid, p_title text, p_details text, p_priority text, p_out_of_order boolean, p_client_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.hk_rooms;
  st public.hk_room_status;
  e public.hk_room_events;
  v_title text := btrim(coalesce(p_title, ''));
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
  v_job uuid;
begin
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  if not private.module_enabled(p_org, 'maintenance') then
    raise exception 'Maintenance is not switched on for this business.' using errcode = 'P0001';
  end if;
  e := private.hk_retry(p_org, p_room_id, p_client_id);
  if e.id is not null then
    return e.mt_job_id;
  end if;
  if char_length(v_title) < 3 or char_length(v_title) > 80 then
    raise exception 'Describe the fault in 3 to 80 characters.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_details, '')) > 2000 then
    raise exception 'Keep the details to 2,000 characters.' using errcode = 'P0001';
  end if;
  if p_priority is null or p_priority not in ('low', 'normal', 'high', 'urgent') then
    raise exception 'Choose low, normal, high or urgent.' using errcode = 'P0001';
  end if;
  select * into r from public.hk_rooms where id = p_room_id;

  insert into public.mt_jobs (organisation_id, location_id, kind, title, details, priority, source_type, source_id)
  values (p_org, r.location_id, 'fault', 'Room ' || r.number || ': ' || v_title, v_details, p_priority,
          'housekeeping', r.id)
  returning id into v_job;

  insert into public.hk_room_events (organisation_id, room_id, kind, note, mt_job_id, client_id, actor_id)
  values (p_org, r.id, 'fault_reported', v_title, v_job, p_client_id, (select auth.uid()));

  -- Out of order now, linked to this job, only when the room was in use: a room already out of
  -- use keeps its reason and its link.
  if coalesce(p_out_of_order, false) and st.service = 'in_service' then
    update public.hk_room_status
    set service = 'out_of_order', note = left(v_title, 500), service_job_id = v_job, service_since = now(),
        updated_by = (select auth.uid()), updated_at = now()
    where room_id = r.id;
    insert into public.hk_room_events (organisation_id, room_id, kind, from_value, to_value, note, mt_job_id, actor_id)
    values (p_org, r.id, 'service', 'in_service', 'out_of_order', v_title, v_job, (select auth.uid()));
  end if;
  return v_job;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hk_lost_owner(p_org uuid, p_item_id uuid)
 RETURNS TABLE(owner_name text, owner_contact text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_location uuid;
begin
  select i.location_id into v_location from public.hk_lost_items i where i.id = p_item_id and i.organisation_id = p_org;
  if v_location is null or not private.hk_can(p_org, v_location, null, 'housekeeping.manage') then
    raise exception 'You cannot see the owner''s details.' using errcode = '42501';
  end if;
  return query select o.owner_name, o.owner_contact from private.hk_lost_owners o where o.item_id = p_item_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.hk_set_lost_owner(p_org uuid, p_item_id uuid, p_owner_name text, p_owner_contact text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  i public.hk_lost_items;
  v_name text := nullif(btrim(coalesce(p_owner_name, '')), '');
  v_contact text := nullif(btrim(coalesce(p_owner_contact, '')), '');
begin
  i := private.hk_lost_item(p_org, p_item_id);
  if not private.hk_can(p_org, i.location_id, null, 'housekeeping.manage') then
    raise exception 'You cannot see or change the owner''s details.' using errcode = '42501';
  end if;
  if char_length(coalesce(v_name, '')) > 120 or char_length(coalesce(v_contact, '')) > 200 then
    raise exception 'Keep the name to 120 characters and the contact to 200.' using errcode = 'P0001';
  end if;
  if v_name is null and v_contact is null then
    delete from private.hk_lost_owners where item_id = i.id;
    return;
  end if;
  insert into private.hk_lost_owners (item_id, organisation_id, owner_name, owner_contact, updated_at)
  values (i.id, p_org, v_name, v_contact, now())
  on conflict (item_id) do update
    set owner_name = excluded.owner_name, owner_contact = excluded.owner_contact, updated_at = now();
end;
$function$;

drop function private.hk_can_see_owner(uuid, uuid);
drop function private.hk_can_take_off_sale(uuid, uuid, uuid);
drop function public.my_department_kind_locations(uuid, text[]);
drop function private.rls_department_kind_or_absent_locations(text);
drop function private.rls_department_kind_locations(text);
commit;
