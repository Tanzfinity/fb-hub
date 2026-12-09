-- Taventra Hub · Housekeeping v0 fixes (2/2): the room workflow functions.
--
-- Replaces hk_start_clean, hk_finish_clean, hk_start_inspection, hk_inspect and
-- hk_set_occupancy (20261209310300); signatures and grants are unchanged.
--  * Inspection checklist: when the room type names one and Daily Operations is on, a room
--    passes only by completing that checklist (hk_inspect no longer passes it bare). If the
--    checklist has since been retired, inspections stop with a message until a housekeeping
--    manager chooses another one or removes it; they are not skipped.
--  * Out-of-order rooms: a clean cannot be finished and a room cannot be inspected or sent
--    back while it is out of order or out of service.
--  * "Departed" on a clean room also drops its open inspection run, so that run no longer
--    counts (see 20261209310500).
--  * Device ids belong to one room: a retry with the same id on the same room changes nothing;
--    the same id on another room is refused instead of silently doing nothing.
-- Tests: supabase/tests/housekeeping_test.sql (H17–H21).

-- A device id already used in this business: the earlier event, or null. Refused when that
-- event was for another room.
create or replace function private.hk_retry(p_org uuid, p_room_id uuid, p_client uuid)
returns public.hk_room_events
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.hk_room_events;
begin
  if p_client is null then
    return null;
  end if;
  select * into e from public.hk_room_events where organisation_id = p_org and client_id = p_client limit 1;
  if e.id is not null and e.room_id is distinct from p_room_id then
    raise exception 'This request was already used for another room. Reload the page and try again.'
      using errcode = 'P0001';
  end if;
  return e;
end;
$$;
revoke all on function private.hk_retry(uuid, uuid, uuid) from public;

-- The room type's inspection checklist when inspections must go through it (one is set and
-- Daily Operations is on), otherwise null.
create or replace function private.hk_inspect_template(p_org uuid, p_room_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.inspect_template_id
  from public.hk_rooms r join public.hk_room_types t on t.id = r.room_type_id
  where r.id = p_room_id and r.organisation_id = p_org
    and private.module_enabled(p_org, 'daily_operations');
$$;
revoke all on function private.hk_inspect_template(uuid, uuid) from public;

-- Cleaning ------------------------------------------------------------------------------------
create or replace function public.hk_start_clean(p_org uuid, p_room_id uuid, p_client_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  seen public.hk_room_events;
  st public.hk_room_status;
  v_template uuid;
  v_run uuid;
begin
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  seen := private.hk_retry(p_org, p_room_id, p_client_id);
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
  seen public.hk_room_events;
  st public.hk_room_status;
begin
  st := private.require_hk_room(p_org, p_room_id,
          array['housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage']);
  seen := private.hk_retry(p_org, p_room_id, p_client_id);
  if seen.id is not null then
    return;
  end if;
  perform private.hk_check_assignment(p_org, st);
  if st.service <> 'in_service' then
    raise exception 'This room is out of order.' using errcode = 'P0001';
  end if;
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
  seen public.hk_room_events;
  st public.hk_room_status;
  v_template uuid;
  v_run uuid;
begin
  st := private.require_hk_room(p_org, p_room_id, array['housekeeping.inspect', 'housekeeping.manage']);
  seen := private.hk_retry(p_org, p_room_id, p_client_id);
  if seen.id is not null then
    return seen.checklist_run_id;
  end if;
  if st.service <> 'in_service' then
    raise exception 'This room is out of order.' using errcode = 'P0001';
  end if;
  if st.cleanliness <> 'clean' then
    raise exception 'Only a clean room can be inspected.' using errcode = 'P0001';
  end if;
  if st.current_run_kind = 'inspect' and st.current_run_id is not null
     and exists (select 1 from public.checklist_runs where id = st.current_run_id and status = 'in_progress') then
    return st.current_run_id;  -- already being inspected
  end if;
  v_template := private.hk_inspect_template(p_org, p_room_id);
  if v_template is null then
    return null;  -- no inspection checklist: inspect with hk_inspect directly
  end if;
  v_run := private.hk_open_run(p_org, p_room_id, v_template);
  if v_run is null then
    raise exception 'This room type''s inspection checklist is no longer in use. Ask a housekeeping manager to choose another one or remove it.'
      using errcode = 'P0001';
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
  seen public.hk_room_events;
  st public.hk_room_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_open boolean;
begin
  st := private.require_hk_room(p_org, p_room_id, array['housekeeping.inspect', 'housekeeping.manage']);
  seen := private.hk_retry(p_org, p_room_id, p_client_id);
  if seen.id is not null then
    return;
  end if;
  if st.service <> 'in_service' then
    raise exception 'This room is out of order.' using errcode = 'P0001';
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
    elsif private.hk_inspect_template(p_org, p_room_id) is not null then
      raise exception 'Open the inspection checklist and complete it to pass this room.' using errcode = 'P0001';
    else
      perform private.hk_complete(p_org, p_room_id, 'inspect', null, v_note, p_client_id);
    end if;
    return;
  end if;
  if v_note is null then
    raise exception 'Say what needs doing again.' using errcode = 'P0001';
  end if;
  -- The open inspection run (if any) stops counting: the run trigger refuses it from now on.
  update public.hk_room_status
  set cleanliness = 'dirty', note = v_note, current_run_id = null, current_run_kind = null,
      updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'sent_back', 'clean', 'dirty', v_note,
    case when st.current_run_kind = 'inspect' then st.current_run_id end, p_client_id);
end;
$$;

-- Occupancy ----------------------------------------------------------------------------------------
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
  -- A departed guest makes a clean room dirty; its open inspection run (if any) stops counting.
  v_dirty := p_occupancy = 'departed' and st.cleanliness in ('clean', 'inspected');
  update public.hk_room_status
  set occupancy = p_occupancy,
      cleanliness = case when v_dirty then 'dirty' else cleanliness end,
      current_run_id = case when v_dirty then null else current_run_id end,
      current_run_kind = case when v_dirty then null else current_run_kind end,
      updated_by = (select auth.uid()), updated_at = now()
  where room_id = p_room_id;
  perform private.hk_log(p_org, p_room_id, 'occupancy', st.occupancy, p_occupancy,
    case when v_dirty then 'Needs cleaning after departure' end, null, null);
end;
$$;
