-- Taventra Hub · Housekeeping & Rooms v0 (4/4): the room workflow.
--
--   dirty ──start──► in_progress ──finish (or its checklist completed)──► clean
--   clean ──inspect (or its inspection checklist completed)──► inspected
--   clean ──send back with a note──► dirty
--
--  * hk_start_clean / hk_finish_clean (housekeeping.clean, or inspect/manage): rooms assigned
--    to the caller or to nobody. When the room type has a cleaning checklist (and Daily
--    Operations is on), starting opens an unscheduled checklist run for it; the attendant
--    answers it on the normal checklist screen, and completing the run finishes the clean.
--  * hk_start_inspection / hk_inspect (housekeeping.inspect or manage): only a clean room.
--    The inspection checklist, when the room type has one, works the same way. A failed
--    inspection sends the room back to dirty with a note (an open inspection run is left
--    incomplete).
--  * hk_assign / hk_set_priority (housekeeping.inspect or manage), several rooms at once.
--  * hk_set_occupancy (housekeeping.manage; with the property setting "occupancy_by_view",
--    anyone who can see the room): "departed" makes a clean or inspected room dirty.
--  * hk_set_service (housekeeping.manage): out of order / out of service with a reason;
--    back in service the room is dirty.
--  * hk_assignees: the people an inspector can assign at a property, with whether they are
--    on a published shift there today.
--  * A trigger on checklist_runs finishes the clean or inspection linked to a run when the
--    run is completed, and refuses to complete an inspection run for someone who cannot
--    inspect. The checklist engine itself is unchanged and knows nothing about rooms.
-- Device ids (p_client_id) make retries safe: a repeated call changes nothing.
-- Tests: supabase/tests/housekeeping_test.sql.

-- Loads the room and its status (locked) and checks the caller may act on it.
create or replace function private.require_hk_room(p_org uuid, p_room_id uuid, p_perms text[])
returns public.hk_room_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
  st public.hk_room_status;
begin
  if not private.hk_can_any(p_org, null, null, p_perms) then
    raise exception 'You cannot do this.' using errcode = '42501';
  end if;
  select * into r from public.hk_rooms where id = p_room_id and organisation_id = p_org;
  if r.id is null then
    raise exception 'Room not found.' using errcode = 'P0002';
  end if;
  if not private.hk_can_any(p_org, r.location_id, r.department_id, p_perms) then
    raise exception 'You cannot do this for this room.' using errcode = '42501';
  end if;
  if r.archived_at is not null then
    raise exception 'This room is no longer in use.' using errcode = 'P0001';
  end if;
  select * into st from public.hk_room_status where room_id = r.id for update;
  return st;
end;
$$;
revoke all on function private.require_hk_room(uuid, uuid, text[]) from public;

-- Attendants (housekeeping.clean only) work on rooms assigned to them or to nobody.
create or replace function private.hk_check_assignment(p_org uuid, st public.hk_room_status)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if st.assigned_to is not null and st.assigned_to is distinct from private.my_membership(p_org)
     and not private.has_permission(p_org, 'housekeeping.inspect')
     and not private.has_permission(p_org, 'housekeeping.manage') then
    raise exception 'This room is assigned to someone else.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.hk_check_assignment(uuid, public.hk_room_status) from public;

-- Opens an unscheduled checklist run for a room, or returns null when there is no checklist
-- to use (none set, Daily Operations off, or the checklist has been retired).
create or replace function private.hk_open_run(p_org uuid, p_room_id uuid, p_template uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.checklist_templates;
  v_location uuid;
  v_run uuid;
begin
  if p_template is null or not private.module_enabled(p_org, 'daily_operations') then
    return null;
  end if;
  select * into t from public.checklist_templates
  where id = p_template and organisation_id = p_org and archived_at is null and current_version_id is not null;
  if t.id is null then
    return null;
  end if;
  select location_id into v_location from public.hk_rooms where id = p_room_id;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, is_scheduled, started_by)
  values (p_org, v_location, t.id, t.current_version_id, private.org_today(p_org), false, (select auth.uid()))
  returning id into v_run;
  return v_run;
end;
$$;
revoke all on function private.hk_open_run(uuid, uuid, uuid) from public;

-- Applies the end of a clean or an inspection (called by the functions and the run trigger).
create or replace function private.hk_complete(p_org uuid, p_room_id uuid, p_kind text, p_run uuid, p_note text, p_client uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.hk_room_status;
begin
  select * into st from public.hk_room_status where room_id = p_room_id for update;
  if p_kind = 'clean' then
    update public.hk_room_status
    set cleanliness = 'clean', current_run_id = null, current_run_kind = null, last_cleaned_at = now(),
        updated_by = (select auth.uid()), updated_at = now()
    where room_id = p_room_id;
    perform private.hk_log(p_org, p_room_id, 'clean_finished', st.cleanliness, 'clean', null, p_run, p_client);
  else
    update public.hk_room_status
    set cleanliness = 'inspected', current_run_id = null, current_run_kind = null, last_inspected_at = now(),
        note = null, updated_by = (select auth.uid()), updated_at = now()
    where room_id = p_room_id;
    perform private.hk_log(p_org, p_room_id, 'inspected', st.cleanliness, 'inspected', p_note, p_run, p_client);
  end if;
end;
$$;
revoke all on function private.hk_complete(uuid, uuid, text, uuid, text, uuid) from public;

-- Completes the open run of a room (the run's own trigger checks every required answer; the
-- trigger below then applies the result). The device id is handed to that trigger.
create or replace function private.hk_complete_run(p_run uuid, p_client uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('taventra.hk_client_id', coalesce(p_client::text, ''), true);
  update public.checklist_runs set status = 'completed' where id = p_run and status = 'in_progress';
  perform set_config('taventra.hk_client_id', '', true);
end;
$$;
revoke all on function private.hk_complete_run(uuid, uuid) from public;

create or replace function private.hk_client_seen(p_org uuid, p_client uuid)
returns public.hk_room_events
language sql
stable
security definer
set search_path = ''
as $$
  select e.* from public.hk_room_events e where e.organisation_id = p_org and e.client_id = p_client
    and p_client is not null limit 1;
$$;
revoke all on function private.hk_client_seen(uuid, uuid) from public;

-- Cleaning ------------------------------------------------------------------------------------
create or replace function public.hk_start_clean(p_org uuid, p_room_id uuid, p_client_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen public.hk_room_events := private.hk_client_seen(p_org, p_client_id);
  st public.hk_room_status;
  v_template uuid;
  v_run uuid;
begin
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  if seen.id is not null then
    return seen.checklist_run_id;
  end if;
  perform private.hk_check_assignment(p_org, st);
  if st.service <> 'in_service' then
    raise exception 'This room is out of order.' using errcode = 'P0001';
  end if;
  if st.cleanliness = 'in_progress' and st.current_run_kind = 'clean' then
    return st.current_run_id;  -- already being cleaned
  end if;
  if st.cleanliness <> 'dirty' then
    raise exception 'This room is already clean.' using errcode = 'P0001';
  end if;
  select t.clean_template_id into v_template
  from public.hk_rooms r join public.hk_room_types t on t.id = r.room_type_id where r.id = p_room_id;
  v_run := private.hk_open_run(p_org, p_room_id, v_template);
  update public.hk_room_status
  set cleanliness = 'in_progress', current_run_id = v_run, current_run_kind = 'clean',
      updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'clean_started', 'dirty', 'in_progress', null, v_run, p_client_id);
  return v_run;
end;
$$;

create or replace function public.hk_finish_clean(p_org uuid, p_room_id uuid, p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen public.hk_room_events := private.hk_client_seen(p_org, p_client_id);
  st public.hk_room_status;
begin
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  if seen.id is not null then
    return;
  end if;
  perform private.hk_check_assignment(p_org, st);
  if st.cleanliness <> 'in_progress' or st.current_run_kind is distinct from 'clean' then
    raise exception 'Start cleaning this room first.' using errcode = 'P0001';
  end if;
  if st.current_run_id is not null
     and exists (select 1 from public.checklist_runs where id = st.current_run_id and status = 'in_progress') then
    perform private.hk_complete_run(st.current_run_id, p_client_id);  -- the run trigger finishes the clean
  else
    perform private.hk_complete(p_org, p_room_id, 'clean', st.current_run_id, null, p_client_id);
  end if;
end;
$$;

-- Inspection ------------------------------------------------------------------------------------
create or replace function public.hk_start_inspection(p_org uuid, p_room_id uuid, p_client_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen public.hk_room_events := private.hk_client_seen(p_org, p_client_id);
  st public.hk_room_status;
  v_template uuid;
  v_run uuid;
begin
  st := private.require_hk_room(p_org, p_room_id, array['housekeeping.inspect', 'housekeeping.manage']);
  if seen.id is not null then
    return seen.checklist_run_id;
  end if;
  if st.cleanliness <> 'clean' then
    raise exception 'Only a clean room can be inspected.' using errcode = 'P0001';
  end if;
  if st.current_run_kind = 'inspect' and st.current_run_id is not null
     and exists (select 1 from public.checklist_runs where id = st.current_run_id and status = 'in_progress') then
    return st.current_run_id;  -- already being inspected
  end if;
  select t.inspect_template_id into v_template
  from public.hk_rooms r join public.hk_room_types t on t.id = r.room_type_id where r.id = p_room_id;
  v_run := private.hk_open_run(p_org, p_room_id, v_template);
  if v_run is null then
    return null;  -- no inspection checklist: inspect with hk_inspect directly
  end if;
  update public.hk_room_status
  set current_run_id = v_run, current_run_kind = 'inspect', updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'inspection_started', 'clean', 'clean', null, v_run, p_client_id);
  return v_run;
end;
$$;

create or replace function public.hk_inspect(p_org uuid, p_room_id uuid, p_passed boolean, p_note text, p_client_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen public.hk_room_events := private.hk_client_seen(p_org, p_client_id);
  st public.hk_room_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_open boolean;
begin
  st := private.require_hk_room(p_org, p_room_id, array['housekeeping.inspect', 'housekeeping.manage']);
  if seen.id is not null then
    return;
  end if;
  if st.cleanliness <> 'clean' then
    raise exception 'Only a clean room can be inspected.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the note to 500 characters.' using errcode = 'P0001';
  end if;
  v_open := st.current_run_kind = 'inspect' and st.current_run_id is not null
    and exists (select 1 from public.checklist_runs where id = st.current_run_id and status = 'in_progress');
  if coalesce(p_passed, false) then
    if v_open then
      perform private.hk_complete_run(st.current_run_id, p_client_id);  -- the run trigger passes it
    else
      perform private.hk_complete(p_org, p_room_id, 'inspect', st.current_run_id, v_note, p_client_id);
    end if;
    return;
  end if;
  if v_note is null then
    raise exception 'Say what needs doing again.' using errcode = 'P0001';
  end if;
  update public.hk_room_status
  set cleanliness = 'dirty', note = v_note, current_run_id = null, current_run_kind = null,
      updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'sent_back', 'clean', 'dirty', v_note,
    case when st.current_run_kind = 'inspect' then st.current_run_id end, p_client_id);
end;
$$;

-- When a run linked to a room is completed (on the checklist screen or by the functions above),
-- finish the clean or pass the inspection. Someone who could not do that here cannot do it
-- by completing the checklist either.
create or replace function private.hk_after_run_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.hk_room_status;
  r public.hk_rooms;
  v_client uuid := nullif(current_setting('taventra.hk_client_id', true), '')::uuid;
begin
  select * into st from public.hk_room_status where current_run_id = new.id for update;
  if st.room_id is null then
    return null;
  end if;
  select * into r from public.hk_rooms where id = st.room_id;
  if st.current_run_kind = 'inspect' then
    if not private.hk_can_any(r.organisation_id, r.location_id, r.department_id,
                              array['housekeeping.inspect', 'housekeeping.manage']) then
      raise exception 'Only someone who inspects rooms can complete this inspection.' using errcode = '42501';
    end if;
    if st.cleanliness <> 'clean' then
      return null;
    end if;
    perform private.hk_complete(r.organisation_id, r.id, 'inspect', new.id, null, v_client);
  else
    if not private.hk_can_any(r.organisation_id, r.location_id, r.department_id,
                              array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']) then
      raise exception 'Only housekeeping staff can complete this room''s cleaning checklist.' using errcode = '42501';
    end if;
    if st.cleanliness <> 'in_progress' then
      return null;
    end if;
    perform private.hk_complete(r.organisation_id, r.id, 'clean', new.id, null, v_client);
  end if;
  return null;
end;
$$;
revoke all on function private.hk_after_run_completed() from public;
create trigger checklist_runs_hk_completed after update of status on public.checklist_runs
  for each row when (new.status = 'completed' and old.status is distinct from 'completed')
  execute function private.hk_after_run_completed();

-- Assignment and priority --------------------------------------------------------------------------
create or replace function public.hk_assign(p_org uuid, p_room_ids uuid[], p_membership_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid;
  st public.hk_room_status;
  r public.hk_rooms;
  v_user uuid;
  n integer := 0;
begin
  if not private.hk_can_any(p_org, null, null, array['housekeeping.inspect', 'housekeeping.manage']) then
    raise exception 'You cannot assign rooms.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_room_ids), 0) not between 1 and 500 then
    raise exception 'Choose between 1 and 500 rooms.' using errcode = 'P0001';
  end if;
  if p_membership_id is not null then
    select m.user_id into v_user from public.memberships m
    where m.id = p_membership_id and m.organisation_id = p_org and m.status = 'active';
    if v_user is null then
      raise exception 'That person is not in this business.' using errcode = 'P0001';
    end if;
  end if;
  foreach v_room in array p_room_ids loop
    st := private.require_hk_room(p_org, v_room, array['housekeeping.inspect', 'housekeeping.manage']);
    select * into r from public.hk_rooms where id = v_room;
    if v_user is not null and not (
      v_user in (select x from private.members_with_permission(p_org, 'housekeeping.clean', r.location_id) x)
      and private.person_can_access_department(p_org, v_user, r.location_id, r.department_id)
      and private.person_module_ok(p_org, v_user, 'housekeeping')
    ) then
      raise exception 'That person does not clean room % (property, department or permission).', r.number
        using errcode = 'P0001';
    end if;
    continue when st.assigned_to is not distinct from p_membership_id;
    update public.hk_room_status
    set assigned_to = p_membership_id, updated_by = (select auth.uid()), updated_at = now()
    where room_id = v_room;
    perform private.hk_log(p_org, v_room, 'assigned', st.assigned_to::text, p_membership_id::text, null, null, null);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.hk_set_priority(p_org uuid, p_room_ids uuid[], p_priority integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid;
  st public.hk_room_status;
  n integer := 0;
begin
  if not private.hk_can_any(p_org, null, null, array['housekeeping.inspect', 'housekeeping.manage']) then
    raise exception 'You cannot change priorities.' using errcode = '42501';
  end if;
  if p_priority is null or p_priority not between 0 and 3 then
    raise exception 'Choose a priority from 0 to 3.' using errcode = 'P0001';
  end if;
  if coalesce(cardinality(p_room_ids), 0) not between 1 and 500 then
    raise exception 'Choose between 1 and 500 rooms.' using errcode = 'P0001';
  end if;
  foreach v_room in array p_room_ids loop
    st := private.require_hk_room(p_org, v_room, array['housekeeping.inspect', 'housekeeping.manage']);
    continue when st.priority = p_priority;
    update public.hk_room_status
    set priority = p_priority, updated_by = (select auth.uid()), updated_at = now()
    where room_id = v_room;
    perform private.hk_log(p_org, v_room, 'priority', st.priority::text, p_priority::text, null, null, null);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Occupancy and service ----------------------------------------------------------------------------
create or replace function public.hk_set_occupancy(p_org uuid, p_room_id uuid, p_occupancy text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
  st public.hk_room_status;
  v_by_view boolean;
  v_dirty boolean;
begin
  select * into r from public.hk_rooms where id = p_room_id and organisation_id = p_org;
  select coalesce((select s.occupancy_by_view from public.hk_settings s where s.location_id = r.location_id), false)
    into v_by_view;
  if r.id is null or not (
    private.hk_can(p_org, r.location_id, r.department_id, 'housekeeping.manage')
    or (v_by_view and private.hk_can_any(p_org, r.location_id, r.department_id,
          array['housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect']))
  ) then
    raise exception 'You cannot change who is in this room.' using errcode = '42501';
  end if;
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  if p_occupancy is null or p_occupancy not in ('vacant', 'occupied', 'due_out', 'departed', 'arriving') then
    raise exception 'Choose vacant, occupied, due out, departed or arriving.' using errcode = 'P0001';
  end if;
  if st.occupancy = p_occupancy then
    return;
  end if;
  v_dirty := p_occupancy = 'departed' and st.cleanliness in ('clean', 'inspected');
  update public.hk_room_status
  set occupancy = p_occupancy, cleanliness = case when v_dirty then 'dirty' else cleanliness end,
      updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'occupancy', st.occupancy, p_occupancy,
    case when v_dirty then 'Needs cleaning after departure' end, null, null);
end;
$$;

create or replace function public.hk_set_service(p_org uuid, p_room_id uuid, p_service text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  st public.hk_room_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  st := private.require_hk_room(p_org, p_room_id, array['housekeeping.manage']);
  if p_service is null or p_service not in ('in_service', 'out_of_order', 'out_of_service') then
    raise exception 'Choose in service, out of order or out of service.' using errcode = 'P0001';
  end if;
  if p_service <> 'in_service' and v_note is null then
    raise exception 'Give the reason the room cannot be used.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'Keep the reason to 500 characters.' using errcode = 'P0001';
  end if;
  if st.service = p_service then
    return;
  end if;
  if p_service = 'in_service' then
    update public.hk_room_status
    set service = 'in_service', cleanliness = 'dirty', note = null, current_run_id = null, current_run_kind = null,
        updated_by = (select auth.uid()), updated_at = now()
    where room_id = p_room_id;
  else
    update public.hk_room_status
    set service = p_service, note = v_note, updated_by = (select auth.uid()), updated_at = now()
    where room_id = p_room_id;
  end if;
  perform private.hk_log(p_org, p_room_id, 'service', st.service, p_service, v_note, null, null);
end;
$$;

-- Who can be assigned ---------------------------------------------------------------------------------
-- People with housekeeping.clean placed at the property in Housekeeping (or the whole
-- property), and whether they are on a published shift there today. Inspectors only.
create or replace function public.hk_assignees(p_org uuid, p_location_id uuid)
returns table (membership_id uuid, user_id uuid, name text, on_shift boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.user_id, coalesce(p.preferred_name, p.full_name, p.email, ''),
         exists (select 1 from public.shifts s
                 where s.organisation_id = p_org and s.location_id = p_location_id and s.membership_id = m.id
                   and s.status = 'published'
                   and (s.starts_at at time zone 'Europe/London')::date = private.org_today(p_org))
  from public.memberships m
  left join public.profiles p on p.id = m.user_id
  where m.organisation_id = p_org and m.status = 'active'
    and private.hk_can_any(p_org, p_location_id, null, array['housekeeping.inspect', 'housekeeping.manage'])
    and private.can_access_location(p_org, p_location_id)
    and m.user_id in (select x from private.members_with_permission(p_org, 'housekeeping.clean', p_location_id) x)
    and private.person_module_ok(p_org, m.user_id, 'housekeeping')
    and exists (select 1 from public.employee_assignments ea
                left join public.departments d on d.id = ea.department_id
                where ea.membership_id = m.id and ea.location_id = p_location_id
                  and (ea.department_id is null or (d.kind = 'housekeeping' and d.archived_at is null)))
  order by 3;
$$;

revoke all on function public.hk_start_clean(uuid, uuid, uuid) from public, anon;
revoke all on function public.hk_finish_clean(uuid, uuid, uuid) from public, anon;
revoke all on function public.hk_start_inspection(uuid, uuid, uuid) from public, anon;
revoke all on function public.hk_inspect(uuid, uuid, boolean, text, uuid) from public, anon;
revoke all on function public.hk_assign(uuid, uuid[], uuid) from public, anon;
revoke all on function public.hk_set_priority(uuid, uuid[], integer) from public, anon;
revoke all on function public.hk_set_occupancy(uuid, uuid, text) from public, anon;
revoke all on function public.hk_set_service(uuid, uuid, text, text) from public, anon;
revoke all on function public.hk_assignees(uuid, uuid) from public, anon;
grant execute on function public.hk_start_clean(uuid, uuid, uuid) to authenticated;
grant execute on function public.hk_finish_clean(uuid, uuid, uuid) to authenticated;
grant execute on function public.hk_start_inspection(uuid, uuid, uuid) to authenticated;
grant execute on function public.hk_inspect(uuid, uuid, boolean, text, uuid) to authenticated;
grant execute on function public.hk_assign(uuid, uuid[], uuid) to authenticated;
grant execute on function public.hk_set_priority(uuid, uuid[], integer) to authenticated;
grant execute on function public.hk_set_occupancy(uuid, uuid, text) to authenticated;
grant execute on function public.hk_set_service(uuid, uuid, text, text) to authenticated;
grant execute on function public.hk_assignees(uuid, uuid) to authenticated;
