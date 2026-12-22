-- Taventra Hub · Department home: rooms are run by housekeeping (22/12/2026).
--
-- Found on the local harness: a default Department Manager of any department (they all hold
-- housekeeping.manage) archived a room and read a lost-property owner's name and phone. Now:
--  * Set-up, archive, settings, out-of-order, assigning, priorities, inspection and lost-property
--    handling also need access to all departments or properties, a whole-property assignment at the
--    room's property, or an assignment there to a department of kind "housekeeping". A property
--    with no housekeeping department in use keeps the earlier rule.
--  * Lost-property owner details (name, contact): the same people, but with NO such exception. At a
--    property with no housekeeping department only whole-property and all-access people see them.
--  * Who is in a room (housekeeping.occupancy) and taking a room off sale while reporting a fault:
--    housekeeping and also reception (spec 2026-12-09-housekeeping-rooms-design.md §5, "reception
--    (front office)"). The property's "occupancy by anyone who sees the board" choice still works.
--  * Cleaning: housekeeping, or the person the room was given to.
--  * A room kept by another department (hk_rooms.department_id): that department assigns, orders,
--    inspects and cleans it; only housekeeping sets it up or archives it.
-- Unchanged: the rooms board, the lost-property list (it never holds owner details), and that anyone
-- with housekeeping.clean may report a fault or hand in a found item.
--
-- Previous definitions: private.hk_can 20261209310200; private.hk_check_assignment 20261209310300;
-- public.hk_report_fault 20261215200100; public.hk_lost_owner and public.hk_set_lost_owner
-- 20261215200200. Exact text and rollback:
-- docs/rollback/2026-12-22-department-home-events-housekeeping.sql.
-- Tests: supabase/tests/department_events_hk_test.sql (H1–H9).

create or replace function private.hk_can(p_org uuid, p_location uuid, p_department uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'housekeeping')
    and private.has_permission(p_org, p_perm)
    and (p_location is null or private.can_access_location(p_org, p_location))
    and private.can_access_department(p_org, p_location, p_department)
    -- Without a property this is only the first look; every caller checks again with the room's.
    and (p_location is null
         or p_perm not in ('housekeeping.manage', 'housekeeping.inspect', 'housekeeping.occupancy',
                           'housekeeping.lost_dispose')
         or (p_org, p_location) in (select k.organisation_id, k.location_id
               from private.rls_department_kind_or_absent_locations('housekeeping') k)
         or (p_perm = 'housekeeping.occupancy'
             and (p_org, p_location) in (select k.organisation_id, k.location_id
                   from private.rls_department_kind_or_absent_locations('reception') k))
         or (p_perm in ('housekeeping.inspect', 'housekeeping.occupancy') and p_department is not null
             and (p_org, p_location, p_department) in (select a.organisation_id, a.location_id, a.department_id
                   from private.rls_department_assignments() a)));
$$;

-- Owner details are personal data: strictly housekeeping, whole-property or all-access people.
create function private.hk_can_see_owner(p_org uuid, p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_location is not null
    and private.hk_can(p_org, p_location, null, 'housekeeping.manage')
    and (p_org, p_location) in (select k.organisation_id, k.location_id
          from private.rls_department_kind_locations('housekeeping') k);
$$;
revoke all on function private.hk_can_see_owner(uuid, uuid) from public, anon, authenticated;

-- Called for every clean (start, finish, checklist completed).
create or replace function private.hk_check_assignment(p_org uuid, st public.hk_room_status)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
begin
  if st.assigned_to is not null and st.assigned_to = private.my_membership(p_org) then
    return;
  end if;
  select * into r from public.hk_rooms where id = st.room_id;
  if private.hk_can_any(p_org, r.location_id, r.department_id,
                        array['housekeeping.inspect', 'housekeeping.manage']) then
    return;
  end if;
  if st.assigned_to is not null then
    raise exception 'This room is assigned to someone else.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from private.rls_department_kind_or_absent_locations('housekeeping') k
                 where k.organisation_id = p_org and k.location_id = r.location_id)
     and not exists (select 1 from private.rls_department_assignments() a
                     where a.organisation_id = p_org and a.location_id = r.location_id
                       and a.department_id = r.department_id) then
    raise exception 'Only the housekeeping team cleans this room. Ask them to assign it to you.'
      using errcode = '42501';
  end if;
end;
$$;

-- Taking a room off sale: housekeeping, reception, or the department that keeps the room.
create function private.hk_can_take_off_sale(p_org uuid, p_location uuid, p_department uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.rls_department_kind_or_absent_locations('housekeeping') k
                 where k.organisation_id = p_org and k.location_id = p_location)
      or exists (select 1 from private.rls_department_kind_or_absent_locations('reception') k
                 where k.organisation_id = p_org and k.location_id = p_location)
      or exists (select 1 from private.rls_department_assignments() a
                 where a.organisation_id = p_org and a.location_id = p_location and a.department_id = p_department);
$$;
revoke all on function private.hk_can_take_off_sale(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.hk_report_fault(p_org uuid, p_room_id uuid, p_title text, p_details text, p_priority text, p_out_of_order boolean, p_client_id uuid)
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
  if coalesce(p_out_of_order, false) and st.service = 'in_service'
     and not private.hk_can_take_off_sale(p_org, r.location_id, r.department_id) then
    raise exception 'Only housekeeping or reception can take a room off sale. Report the fault without that choice.'
      using errcode = '42501';
  end if;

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

create or replace function public.hk_lost_owner(p_org uuid, p_item_id uuid)
 RETURNS TABLE(owner_name text, owner_contact text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_location uuid;
begin
  select i.location_id into v_location from public.hk_lost_items i where i.id = p_item_id and i.organisation_id = p_org;
  if v_location is null or not private.hk_can_see_owner(p_org, v_location) then
    raise exception 'You cannot see the owner''s details.' using errcode = '42501';
  end if;
  return query select o.owner_name, o.owner_contact from private.hk_lost_owners o where o.item_id = p_item_id;
end;
$function$;

create or replace function public.hk_set_lost_owner(p_org uuid, p_item_id uuid, p_owner_name text, p_owner_contact text)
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
  if not private.hk_can_see_owner(p_org, i.location_id) then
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

