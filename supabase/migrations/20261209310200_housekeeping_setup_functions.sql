-- Taventra Hub · Housekeeping & Rooms v0 (3/4): access helpers, set-up functions and settings.
-- Signed-in users have no INSERT, UPDATE or DELETE grants on the hk_* tables: every change
-- goes through these functions, which check the module, the permission, the property and the
-- room's department, and write the history.
--
--  * hk_save_room_type / hk_set_room_type_archived (housekeeping.manage)
--  * hk_save_room / hk_add_rooms / hk_set_room_archived (housekeeping.manage, in the room's
--    department): a new room starts vacant, dirty and in service, with a "created" event.
--  * hk_save_settings (housekeeping.manage) and hk_settings_for (anyone who uses the board):
--    the per-property settings, with their defaults when none are saved.
-- Tests: supabase/tests/housekeeping_test.sql.

-- Access ------------------------------------------------------------------------------------
-- The caller holds p_perm in the business, has Housekeeping (granted, switched on, allowed for
-- their departments) and can see the property and the department (when given).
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
    and private.can_access_department(p_org, p_location, p_department);
$$;
revoke all on function private.hk_can(uuid, uuid, uuid, text) from public;

create or replace function private.hk_can_any(p_org uuid, p_location uuid, p_department uuid, p_perms text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from unnest(p_perms) p where private.hk_can(p_org, p_location, p_department, p));
$$;
revoke all on function private.hk_can_any(uuid, uuid, uuid, text[]) from public;

-- A checklist template can be a room standard when it is in use at this property and runs
-- "when needed" (so it never appears in today's scheduled checklists).
create or replace function private.hk_check_template(p_org uuid, p_location uuid, p_template uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_template is null then
    return;
  end if;
  if not exists (
    select 1 from public.checklist_templates t
    where t.id = p_template and t.organisation_id = p_org and t.archived_at is null
      and (t.location_id is null or t.location_id = p_location)
      and t.frequency = 'on_demand' and t.current_version_id is not null
  ) then
    raise exception 'Choose a checklist for this property that is set to run "when needed".' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.hk_check_template(uuid, uuid, uuid) from public;

-- Appends one history entry. The caller has already checked access.
create or replace function private.hk_log(
  p_org uuid, p_room uuid, p_kind text, p_from text, p_to text, p_note text, p_run uuid, p_client uuid
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.hk_room_events (organisation_id, room_id, kind, from_value, to_value, note,
    checklist_run_id, client_id, actor_id)
  values (p_org, p_room, p_kind, p_from, p_to, nullif(btrim(coalesce(p_note, '')), ''), p_run, p_client,
    (select auth.uid()));
$$;
revoke all on function private.hk_log(uuid, uuid, text, text, text, text, uuid, uuid) from public;

-- Room types -----------------------------------------------------------------------------------
create or replace function public.hk_save_room_type(
  p_org uuid, p_room_type_id uuid, p_location_id uuid, p_name text,
  p_clean_template_id uuid, p_inspect_template_id uuid, p_standard_minutes integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  rt public.hk_room_types;
  v_id uuid := p_room_type_id;
  v_location uuid := p_location_id;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if p_room_type_id is not null then
    select * into rt from public.hk_room_types where id = p_room_type_id and organisation_id = p_org for update;
    if rt.id is null then
      raise exception 'Room type not found.' using errcode = 'P0002';
    end if;
    v_location := rt.location_id; -- a room type stays at its property
  end if;
  if v_location is null or not private.hk_can(p_org, v_location, null, 'housekeeping.manage') then
    raise exception 'You cannot set up rooms at this property.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Give the room type a name (up to 60 characters).' using errcode = 'P0001';
  end if;
  if p_standard_minutes is not null and p_standard_minutes not between 1 and 480 then
    raise exception 'The cleaning time must be between 1 and 480 minutes.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hk_room_types x where x.location_id = v_location and x.archived_at is null
             and lower(btrim(x.name)) = lower(v_name) and x.id is distinct from p_room_type_id) then
    raise exception 'There is already a room type called % at this property.', v_name using errcode = 'P0001';
  end if;
  perform private.hk_check_template(p_org, v_location, p_clean_template_id);
  perform private.hk_check_template(p_org, v_location, p_inspect_template_id);
  if v_id is null then
    insert into public.hk_room_types (organisation_id, location_id, name, clean_template_id, inspect_template_id,
      standard_minutes, created_by)
    values (p_org, v_location, v_name, p_clean_template_id, p_inspect_template_id, p_standard_minutes,
      (select auth.uid()))
    returning id into v_id;
  else
    update public.hk_room_types set name = v_name, clean_template_id = p_clean_template_id,
      inspect_template_id = p_inspect_template_id, standard_minutes = p_standard_minutes, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.hk_set_room_type_archived(p_org uuid, p_room_type_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  rt public.hk_room_types;
begin
  select * into rt from public.hk_room_types where id = p_room_type_id and organisation_id = p_org for update;
  if rt.id is null or not private.hk_can(p_org, rt.location_id, null, 'housekeeping.manage') then
    raise exception 'You cannot change this room type.' using errcode = '42501';
  end if;
  if not p_archived and exists (select 1 from public.hk_room_types x where x.location_id = rt.location_id
      and x.archived_at is null and lower(btrim(x.name)) = lower(btrim(rt.name)) and x.id <> rt.id) then
    raise exception 'There is already a room type called % at this property.', rt.name using errcode = 'P0001';
  end if;
  update public.hk_room_types
  set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
  where id = rt.id;
end;
$$;

-- Rooms ------------------------------------------------------------------------------------------
create or replace function public.hk_save_room(
  p_org uuid, p_room_id uuid, p_location_id uuid, p_room_type_id uuid, p_number text,
  p_floor text, p_zone text, p_department_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
  v_id uuid := p_room_id;
  v_location uuid := p_location_id;
  v_number text := btrim(coalesce(p_number, ''));
begin
  if p_room_id is not null then
    select * into r from public.hk_rooms where id = p_room_id and organisation_id = p_org for update;
    if r.id is null then
      raise exception 'Room not found.' using errcode = 'P0002';
    end if;
    v_location := r.location_id; -- a room stays at its property
    if not private.hk_can(p_org, v_location, r.department_id, 'housekeeping.manage') then
      raise exception 'You cannot change this room.' using errcode = '42501';
    end if;
  end if;
  if v_location is null or not private.hk_can(p_org, v_location, p_department_id, 'housekeeping.manage') then
    raise exception 'You cannot set up rooms in this property or department.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.hk_room_types t where t.id = p_room_type_id and t.organisation_id = p_org
                 and t.location_id = v_location
                 and (t.archived_at is null or t.id = r.room_type_id)) then
    raise exception 'Choose a room type in use at this property.' using errcode = 'P0001';
  end if;
  if p_department_id is not null and not exists (
    select 1 from public.departments d where d.id = p_department_id and d.organisation_id = p_org
      and d.archived_at is null and (d.location_id is null or d.location_id = v_location)) then
    raise exception 'Choose a department at this property.' using errcode = 'P0001';
  end if;
  if char_length(v_number) not between 1 and 20 then
    raise exception 'Give the room a number or name (up to 20 characters).' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hk_rooms x where x.location_id = v_location and x.archived_at is null
             and lower(btrim(x.number)) = lower(v_number) and x.id is distinct from p_room_id) then
    raise exception 'There is already a room % at this property.', v_number using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_floor, '')) > 40 or char_length(coalesce(p_zone, '')) > 40 then
    raise exception 'Floor and area can be up to 40 characters.' using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.hk_rooms (organisation_id, location_id, room_type_id, number, floor, zone, department_id, created_by)
    values (p_org, v_location, p_room_type_id, v_number, nullif(btrim(coalesce(p_floor, '')), ''),
      nullif(btrim(coalesce(p_zone, '')), ''), p_department_id, (select auth.uid()))
    returning id into v_id;
    insert into public.hk_room_status (room_id, organisation_id, updated_by)
    values (v_id, p_org, (select auth.uid()));
    perform private.hk_log(p_org, v_id, 'created', null, v_number, null, null, null);
  else
    update public.hk_rooms set room_type_id = p_room_type_id, number = v_number,
      floor = nullif(btrim(coalesce(p_floor, '')), ''), zone = nullif(btrim(coalesce(p_zone, '')), ''),
      department_id = p_department_id, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

-- Several rooms of one type in one go ("101" to "112"). Returns how many were added.
create or replace function public.hk_add_rooms(
  p_org uuid, p_location_id uuid, p_room_type_id uuid, p_numbers text[],
  p_floor text, p_zone text, p_department_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
  n integer := 0;
begin
  if not private.hk_can(p_org, p_location_id, p_department_id, 'housekeeping.manage') then
    raise exception 'You cannot set up rooms in this property or department.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_numbers), 0) not between 1 and 200 then
    raise exception 'Add between 1 and 200 rooms at a time.' using errcode = 'P0001';
  end if;
  foreach v_number in array p_numbers loop
    perform public.hk_save_room(p_org, null, p_location_id, p_room_type_id, v_number, p_floor, p_zone, p_department_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.hk_set_room_archived(p_org uuid, p_room_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.hk_rooms;
begin
  select * into r from public.hk_rooms where id = p_room_id and organisation_id = p_org for update;
  if r.id is null or not private.hk_can(p_org, r.location_id, r.department_id, 'housekeeping.manage') then
    raise exception 'You cannot change this room.' using errcode = '42501';
  end if;
  if not p_archived and exists (select 1 from public.hk_rooms x where x.location_id = r.location_id
      and x.archived_at is null and lower(btrim(x.number)) = lower(btrim(r.number)) and x.id <> r.id) then
    raise exception 'There is already a room % at this property.', r.number using errcode = 'P0001';
  end if;
  update public.hk_rooms
  set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
  where id = r.id;
end;
$$;

-- Settings -----------------------------------------------------------------------------------------
create or replace function public.hk_save_settings(
  p_org uuid, p_location_id uuid, p_inspection_required boolean, p_occupancy_by_view boolean,
  p_check_in_time time
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_location_id is null or not private.hk_can(p_org, p_location_id, null, 'housekeeping.manage') then
    raise exception 'You cannot change housekeeping settings at this property.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location_id and l.organisation_id = p_org) then
    raise exception 'Property not found.' using errcode = 'P0002';
  end if;
  insert into public.hk_settings (location_id, organisation_id, inspection_required, occupancy_by_view,
    check_in_time, updated_by, updated_at)
  values (p_location_id, p_org, coalesce(p_inspection_required, true), coalesce(p_occupancy_by_view, false),
    coalesce(p_check_in_time, '15:00'), (select auth.uid()), now())
  on conflict (location_id) do update
    set inspection_required = excluded.inspection_required, occupancy_by_view = excluded.occupancy_by_view,
        check_in_time = excluded.check_in_time, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

-- The settings in force at a property (the defaults when none are saved). Nothing for people
-- who do not use Housekeeping there.
create or replace function public.hk_settings_for(p_org uuid, p_location_id uuid)
returns table (inspection_required boolean, occupancy_by_view boolean, check_in_time time)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(s.inspection_required, true), coalesce(s.occupancy_by_view, false),
         coalesce(s.check_in_time, '15:00'::time)
  from (select 1) one
  left join public.hk_settings s on s.location_id = p_location_id and s.organisation_id = p_org
  where private.can_access_location(p_org, p_location_id)
    and private.hk_can_any(p_org, p_location_id, null,
          array['housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage'])
    and exists (select 1 from public.locations l where l.id = p_location_id and l.organisation_id = p_org);
$$;

revoke all on function public.hk_save_room_type(uuid, uuid, uuid, text, uuid, uuid, integer) from public, anon;
revoke all on function public.hk_set_room_type_archived(uuid, uuid, boolean) from public, anon;
revoke all on function public.hk_save_room(uuid, uuid, uuid, uuid, text, text, text, uuid) from public, anon;
revoke all on function public.hk_add_rooms(uuid, uuid, uuid, text[], text, text, uuid) from public, anon;
revoke all on function public.hk_set_room_archived(uuid, uuid, boolean) from public, anon;
revoke all on function public.hk_save_settings(uuid, uuid, boolean, boolean, time) from public, anon;
revoke all on function public.hk_settings_for(uuid, uuid) from public, anon;
grant execute on function public.hk_save_room_type(uuid, uuid, uuid, text, uuid, uuid, integer) to authenticated;
grant execute on function public.hk_set_room_type_archived(uuid, uuid, boolean) to authenticated;
grant execute on function public.hk_save_room(uuid, uuid, uuid, uuid, text, text, text, uuid) to authenticated;
grant execute on function public.hk_add_rooms(uuid, uuid, uuid, text[], text, text, uuid) to authenticated;
grant execute on function public.hk_set_room_archived(uuid, uuid, boolean) to authenticated;
grant execute on function public.hk_save_settings(uuid, uuid, boolean, boolean, time) to authenticated;
grant execute on function public.hk_settings_for(uuid, uuid) to authenticated;
