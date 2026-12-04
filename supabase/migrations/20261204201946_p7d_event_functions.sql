-- Taventra Hub · Phase 7D · Events functions. Signed-in users have no INSERT, UPDATE or
-- DELETE grants on the events tables: every change goes through these functions, which
-- check the module, the permission and the property.
--
--  * ev_save_space / ev_set_space_archived (events.manage)
--  * ev_save_event (events.manage): the booking, with organiser details and money. A
--    provisional or confirmed event cannot overlap another in the same room.
--  * ev_set_status (events.manage): enquiry → provisional → confirmed → completed, or
--    cancelled with a reason; a cancelled event can be reopened as an enquiry.
--  * ev_set_final_numbers (events.manage)
--  * ev_save_sheet (events.manage): replaces the working function sheet and dietary needs.
--  * ev_issue_sheet (events.manage): freezes the sheet as a new numbered version for the
--    team (confirmed events only). Issued versions are never changed.
--  * ev_save_task / ev_delete_task (events.manage), ev_set_task_done (the owner or a manager).
-- Function sheets are planning aids: nothing here confirms that a dish is safe for a guest
-- with an allergy; that stays with the kitchen's allergen records and a person's check.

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
             else private.can_access_location(p_org, p_location) end;
$$;
revoke all on function private.ev_can(uuid, uuid, text) from public;

-- Raises when a provisional or confirmed event would overlap another in the same room.
create or replace function private.ev_check_clash(p_event uuid, p_space uuid, p_starts timestamptz, p_ends timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c public.ev_events;
begin
  if p_space is null then
    return;
  end if;
  select * into c from public.ev_events e
  where e.space_id = p_space and e.id is distinct from p_event
    and e.status in ('provisional', 'confirmed')
    and e.starts_at < p_ends and e.ends_at > p_starts
  order by e.starts_at
  limit 1;
  if c.id is not null then
    raise exception 'This room is already booked for "%" from % to %.', c.title,
      to_char(c.starts_at at time zone 'Europe/London', 'DD/MM/YYYY HH24:MI'),
      to_char(c.ends_at at time zone 'Europe/London', 'DD/MM/YYYY HH24:MI')
      using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.ev_check_clash(uuid, uuid, timestamptz, timestamptz) from public;

-- Spaces ----------------------------------------------------------------------------------
create or replace function public.ev_save_space(
  p_organisation_id uuid, p_space_id uuid, p_location_id uuid, p_name text,
  p_capacity_seated integer, p_capacity_standing integer, p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ev_spaces;
  v_id uuid;
begin
  if p_space_id is not null then
    select * into s from public.ev_spaces where id = p_space_id and organisation_id = p_organisation_id for update;
    if s.id is null then
      raise exception 'You cannot change this space.' using errcode = '42501';
    end if;
  end if;
  if not private.ev_can(p_organisation_id, coalesce(s.location_id, p_location_id), 'events.manage') then
    raise exception 'You cannot manage events at this property.' using errcode = '42501';
  end if;
  begin
    if s.id is null then
      insert into public.ev_spaces (organisation_id, location_id, name, capacity_seated, capacity_standing, notes, created_by)
      values (p_organisation_id, p_location_id, btrim(p_name), p_capacity_seated, p_capacity_standing,
              nullif(btrim(coalesce(p_notes, '')), ''), (select auth.uid()))
      returning id into v_id;
    else
      update public.ev_spaces set name = btrim(p_name), capacity_seated = p_capacity_seated,
        capacity_standing = p_capacity_standing, notes = nullif(btrim(coalesce(p_notes, '')), ''), updated_at = now()
      where id = s.id;
      v_id := s.id;
    end if;
  exception when unique_violation then
    raise exception 'There is already a space with this name at this property.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create or replace function public.ev_set_space_archived(p_organisation_id uuid, p_space_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.ev_spaces;
begin
  select * into s from public.ev_spaces where id = p_space_id and organisation_id = p_organisation_id for update;
  if s.id is null or not private.ev_can(p_organisation_id, s.location_id, 'events.manage') then
    raise exception 'You cannot change this space.' using errcode = '42501';
  end if;
  begin
    update public.ev_spaces set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
    where id = s.id;
  exception when unique_violation then
    raise exception 'Another space at this property already has this name.' using errcode = 'P0001';
  end;
end;
$$;

-- Events ----------------------------------------------------------------------------------
create or replace function public.ev_save_event(
  p_organisation_id uuid, p_event_id uuid, p_location_id uuid, p_space_id uuid, p_title text,
  p_event_type text, p_starts_at timestamptz, p_ends_at timestamptz, p_guests integer,
  p_final_numbers_due date, p_layout text, p_team_notes text, p_coordinator_id uuid, p_details jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  sp public.ev_spaces;
  v_loc uuid;
  v_id uuid;
  d jsonb := coalesce(p_details, '{}'::jsonb);
  v_sheet_relevant boolean;
begin
  if p_event_id is not null then
    select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
    if e.id is null then
      raise exception 'You cannot change this event.' using errcode = '42501';
    end if;
  end if;
  v_loc := coalesce(e.location_id, p_location_id);
  if not private.ev_can(p_organisation_id, v_loc, 'events.manage') then
    raise exception 'You cannot manage events at this property.' using errcode = '42501';
  end if;
  if e.status in ('completed', 'cancelled') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if p_space_id is not null then
    select * into sp from public.ev_spaces where id = p_space_id and organisation_id = p_organisation_id;
    if sp.id is null or sp.location_id <> v_loc or (sp.archived_at is not null and p_space_id is distinct from e.space_id) then
      raise exception 'Choose a room at this property.' using errcode = 'P0001';
    end if;
  end if;
  if p_coordinator_id is not null and p_coordinator_id is distinct from e.coordinator_id
     and not private.can_own_incident(p_organisation_id, v_loc, p_coordinator_id) then
    raise exception 'The coordinator must work at this property.' using errcode = 'P0001';
  end if;
  if p_ends_at is null or p_starts_at is null or p_ends_at <= p_starts_at then
    raise exception 'The event must finish after it starts.' using errcode = 'P0001';
  end if;
  if p_ends_at > p_starts_at + interval '7 days' then
    raise exception 'An event can last up to 7 days.' using errcode = 'P0001';
  end if;
  if e.status in ('provisional', 'confirmed') then
    perform private.ev_check_clash(e.id, p_space_id, p_starts_at, p_ends_at);
  end if;

  if e.id is null then
    insert into public.ev_events (organisation_id, location_id, space_id, title, event_type, starts_at, ends_at,
      guests, final_numbers_due, layout, team_notes, coordinator_id, created_by)
    values (p_organisation_id, v_loc, p_space_id, btrim(p_title), p_event_type, p_starts_at, p_ends_at, p_guests,
      p_final_numbers_due, p_layout, nullif(btrim(coalesce(p_team_notes, '')), ''), p_coordinator_id, (select auth.uid()))
    returning id into v_id;
  else
    v_sheet_relevant := e.space_id is distinct from p_space_id or e.title <> btrim(p_title)
      or e.starts_at <> p_starts_at or e.ends_at <> p_ends_at or e.guests <> p_guests
      or e.layout is distinct from p_layout
      or e.team_notes is distinct from nullif(btrim(coalesce(p_team_notes, '')), '');
    update public.ev_events set space_id = p_space_id, title = btrim(p_title), event_type = p_event_type,
      starts_at = p_starts_at, ends_at = p_ends_at, guests = p_guests, final_numbers_due = p_final_numbers_due,
      layout = p_layout, team_notes = nullif(btrim(coalesce(p_team_notes, '')), ''), coordinator_id = p_coordinator_id,
      sheet_changed_at = case when v_sheet_relevant then now() else sheet_changed_at end,
      updated_at = now()
    where id = e.id;
    v_id := e.id;
  end if;

  insert into public.ev_event_details as x (event_id, organisation_id, contact_name, company, phone, email,
    quoted_total_pence, deposit_pence, deposit_due_on, deposit_paid_on, sales_notes)
  values (v_id, p_organisation_id,
    nullif(btrim(d ->> 'contact_name'), ''), nullif(btrim(d ->> 'company'), ''), nullif(btrim(d ->> 'phone'), ''),
    nullif(btrim(d ->> 'email'), ''), (d ->> 'quoted_total_pence')::integer, (d ->> 'deposit_pence')::integer,
    (d ->> 'deposit_due_on')::date, (d ->> 'deposit_paid_on')::date, nullif(btrim(d ->> 'sales_notes'), ''))
  on conflict (event_id) do update set contact_name = excluded.contact_name, company = excluded.company,
    phone = excluded.phone, email = excluded.email, quoted_total_pence = excluded.quoted_total_pence,
    deposit_pence = excluded.deposit_pence, deposit_due_on = excluded.deposit_due_on,
    deposit_paid_on = excluded.deposit_paid_on, sales_notes = excluded.sales_notes, updated_at = now();

  if p_coordinator_id is not null and p_coordinator_id is distinct from e.coordinator_id
     and p_coordinator_id <> (select auth.uid()) then
    perform private.notify(p_organisation_id, p_coordinator_id, 'events.coordinator',
      'Event to coordinate', btrim(p_title) || ' on ' || to_char(p_starts_at at time zone 'Europe/London', 'DD/MM/YYYY'),
      '/events/' || v_id);
  end if;
  return v_id;
end;
$$;

create or replace function public.ev_set_status(p_organisation_id uuid, p_event_id uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_ok boolean;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  v_ok := case e.status
    when 'enquiry' then p_status in ('provisional', 'confirmed', 'cancelled')
    when 'provisional' then p_status in ('enquiry', 'confirmed', 'cancelled')
    when 'confirmed' then p_status in ('provisional', 'completed', 'cancelled')
    when 'completed' then p_status = 'confirmed'
    when 'cancelled' then p_status = 'enquiry'
    else false end;
  if not v_ok then
    raise exception 'An event cannot move from % to %.', e.status, p_status using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and (v_reason is null or char_length(v_reason) < 3) then
    raise exception 'Say why the event is cancelled.' using errcode = 'P0001';
  end if;
  if p_status = 'completed' and e.starts_at > now() then
    raise exception 'An event can only be completed once it has started.' using errcode = 'P0001';
  end if;
  if p_status in ('provisional', 'confirmed') then
    perform private.ev_check_clash(e.id, e.space_id, e.starts_at, e.ends_at);
  end if;
  update public.ev_events set status = p_status,
    confirmed_at = case when p_status = 'confirmed' then coalesce(confirmed_at, now())
                        when p_status in ('enquiry', 'provisional') then null else confirmed_at end,
    completed_at = case when p_status = 'completed' then now() when p_status = 'confirmed' then null else completed_at end,
    cancelled_at = case when p_status = 'cancelled' then now() end,
    cancelled_reason = case when p_status = 'cancelled' then v_reason end,
    updated_at = now()
  where id = e.id;
  -- Open tasks of a cancelled event are closed with it.
  if p_status = 'cancelled' then
    update public.ev_tasks set done_at = now(), done_by = (select auth.uid())
    where event_id = e.id and done_at is null;
  end if;
  if e.coordinator_id is not null and e.coordinator_id <> (select auth.uid())
     and p_status in ('confirmed', 'cancelled') then
    perform private.notify(p_organisation_id, e.coordinator_id,
      case p_status when 'confirmed' then 'events.confirmed' else 'events.cancelled' end,
      case p_status when 'confirmed' then 'Event confirmed' else 'Event cancelled' end,
      e.title || ' on ' || to_char(e.starts_at at time zone 'Europe/London', 'DD/MM/YYYY'),
      '/events/' || e.id);
  end if;
end;
$$;

create or replace function public.ev_set_final_numbers(p_organisation_id uuid, p_event_id uuid, p_final_guests integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if p_final_guests is not null and (p_final_guests < 0 or p_final_guests > 10000) then
    raise exception 'Enter a number of guests between 0 and 10,000.' using errcode = 'P0001';
  end if;
  update public.ev_events set final_guests = p_final_guests,
    sheet_changed_at = case when final_guests is distinct from p_final_guests then now() else sheet_changed_at end,
    updated_at = now()
  where id = e.id;
end;
$$;

-- Function sheets ------------------------------------------------------------------------
create or replace function public.ev_save_sheet(p_organisation_id uuid, p_event_id uuid, p_lines jsonb, p_dietary jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_bad text;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(coalesce(p_lines, '[]')) <> 'array' or jsonb_typeof(coalesce(p_dietary, '[]')) <> 'array'
     or jsonb_array_length(coalesce(p_lines, '[]')) > 200 or jsonb_array_length(coalesce(p_dietary, '[]')) > 200 then
    raise exception 'A function sheet can have up to 200 lines and 200 dietary needs.' using errcode = 'P0001';
  end if;
  select a into v_bad
  from jsonb_array_elements(coalesce(p_dietary, '[]')) x, jsonb_array_elements_text(coalesce(x -> 'allergens', '[]')) a
  where not exists (select 1 from public.allergens al where al.key = a)
  limit 1;
  if v_bad is not null then
    raise exception 'Unknown allergen: %.', v_bad using errcode = 'P0001';
  end if;

  delete from public.ev_sheet_lines where event_id = e.id;
  insert into public.ev_sheet_lines (organisation_id, event_id, position, section, at_time, description, quantity,
    unit_price_pence, notes)
  select p_organisation_id, e.id, (x.ord - 1)::integer, x.v ->> 'section', nullif(x.v ->> 'at_time', '')::time,
         btrim(x.v ->> 'description'), (x.v ->> 'quantity')::integer, (x.v ->> 'unit_price_pence')::integer,
         nullif(btrim(coalesce(x.v ->> 'notes', '')), '')
  from jsonb_array_elements(coalesce(p_lines, '[]')) with ordinality as x(v, ord);

  delete from public.ev_dietary where event_id = e.id;
  insert into public.ev_dietary (organisation_id, event_id, position, guest_label, guests, requirement, allergens)
  select p_organisation_id, e.id, (x.ord - 1)::integer, btrim(x.v ->> 'guest_label'),
         coalesce((x.v ->> 'guests')::integer, 1), btrim(x.v ->> 'requirement'),
         coalesce(array(select distinct jsonb_array_elements_text(coalesce(x.v -> 'allergens', '[]')) order by 1), '{}')
  from jsonb_array_elements(coalesce(p_dietary, '[]')) with ordinality as x(v, ord);

  update public.ev_events set sheet_changed_at = now(), updated_at = now() where id = e.id;
end;
$$;

create or replace function public.ev_issue_sheet(p_organisation_id uuid, p_event_id uuid, p_change_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  v_version integer;
  v_snapshot jsonb;
  v_note text := nullif(btrim(coalesce(p_change_note, '')), '');
  r record;
begin
  select * into e from public.ev_events where id = p_event_id and organisation_id = p_organisation_id for update;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this event.' using errcode = '42501';
  end if;
  if e.status <> 'confirmed' then
    raise exception 'Confirm the event before you issue its function sheet.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.ev_sheet_lines where event_id = e.id) then
    raise exception 'Add at least one line to the function sheet first.' using errcode = 'P0001';
  end if;
  if e.sheet_version > 0 and v_note is null then
    raise exception 'Say what changed since the last version.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'The note must be 500 characters or fewer.' using errcode = 'P0001';
  end if;

  select jsonb_build_object(
    'title', e.title, 'event_type', e.event_type, 'starts_at', e.starts_at, 'ends_at', e.ends_at,
    'guests', e.guests, 'final_guests', e.final_guests, 'layout', e.layout, 'team_notes', e.team_notes,
    'location', (select l.name from public.locations l where l.id = e.location_id),
    'space', (select s.name from public.ev_spaces s where s.id = e.space_id),
    'coordinator', (select coalesce(p.preferred_name, p.full_name) from public.profiles p where p.id = e.coordinator_id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('section', l.section, 'at_time', to_char(l.at_time, 'HH24:MI'),
                'description', l.description, 'quantity', l.quantity, 'notes', l.notes) order by l.position)
              from public.ev_sheet_lines l where l.event_id = e.id), '[]'),
    'dietary', coalesce((select jsonb_agg(jsonb_build_object('guest_label', d.guest_label, 'guests', d.guests,
                'requirement', d.requirement, 'allergens', to_jsonb(d.allergens)) order by d.position)
              from public.ev_dietary d where d.event_id = e.id), '[]'))
  into v_snapshot;

  v_version := e.sheet_version + 1;
  insert into public.ev_sheet_versions (organisation_id, event_id, version, snapshot, change_note, issued_by)
  values (p_organisation_id, e.id, v_version, v_snapshot, v_note, (select auth.uid()));
  update public.ev_events set sheet_version = v_version, sheet_issued_at = now(), sheet_changed_at = null, updated_at = now()
  where id = e.id;

  -- Tell the coordinator and the owners of open tasks (not the person issuing it).
  for r in
    select distinct u from (
      select e.coordinator_id u
      union select t.assignee_id from public.ev_tasks t where t.event_id = e.id and t.done_at is null
    ) x
    where u is not null and u <> (select auth.uid())
  loop
    perform private.notify(p_organisation_id, r.u, 'events.sheet_issued',
      case when v_version = 1 then 'Function sheet issued' else 'Function sheet updated (version ' || v_version || ')' end,
      e.title || ' on ' || to_char(e.starts_at at time zone 'Europe/London', 'DD/MM/YYYY'),
      '/events/' || e.id || '/sheet');
  end loop;
  return v_version;
end;
$$;

-- Event tasks ------------------------------------------------------------------------------
create or replace function public.ev_save_task(
  p_organisation_id uuid, p_task_id uuid, p_event_id uuid, p_title text, p_due_on date, p_assignee_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.ev_events;
  t public.ev_tasks;
  v_id uuid;
begin
  if p_task_id is not null then
    select * into t from public.ev_tasks where id = p_task_id and organisation_id = p_organisation_id for update;
    if t.id is null then
      raise exception 'You cannot change this task.' using errcode = '42501';
    end if;
  end if;
  select * into e from public.ev_events where id = coalesce(t.event_id, p_event_id) and organisation_id = p_organisation_id;
  if e.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot manage events at this property.' using errcode = '42501';
  end if;
  if e.status in ('cancelled', 'completed') then
    raise exception 'This event is closed. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if t.done_at is not null then
    raise exception 'This task is done. Reopen it before changing it.' using errcode = 'P0001';
  end if;
  if p_due_on is null then
    raise exception 'Choose a due date.' using errcode = 'P0001';
  end if;
  if p_assignee_id is not null and p_assignee_id is distinct from t.assignee_id
     and not private.can_own_incident(p_organisation_id, e.location_id, p_assignee_id) then
    raise exception 'The task owner must work at this property.' using errcode = 'P0001';
  end if;
  if t.id is null then
    insert into public.ev_tasks (organisation_id, event_id, title, due_on, assignee_id, created_by)
    values (p_organisation_id, e.id, btrim(p_title), p_due_on, p_assignee_id, (select auth.uid()))
    returning id into v_id;
  else
    update public.ev_tasks set title = btrim(p_title), due_on = p_due_on, assignee_id = p_assignee_id where id = t.id;
    v_id := t.id;
  end if;
  if p_assignee_id is not null and p_assignee_id is distinct from t.assignee_id and p_assignee_id <> (select auth.uid()) then
    perform private.notify(p_organisation_id, p_assignee_id, 'events.task_assigned', 'Event task for you',
      btrim(p_title) || ' — ' || e.title || ', due ' || to_char(p_due_on, 'DD/MM/YYYY'), '/events/' || e.id);
  end if;
  return v_id;
end;
$$;

create or replace function public.ev_set_task_done(p_organisation_id uuid, p_task_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.ev_tasks;
  e public.ev_events;
begin
  select * into t from public.ev_tasks where id = p_task_id and organisation_id = p_organisation_id for update;
  if t.id is not null then
    select * into e from public.ev_events where id = t.event_id;
  end if;
  if t.id is null or not (
       private.ev_can(p_organisation_id, e.location_id, 'events.manage')
       or (t.assignee_id = (select auth.uid()) and private.module_member(p_organisation_id, 'events'))) then
    raise exception 'You cannot change this task.' using errcode = '42501';
  end if;
  if e.status = 'cancelled' then
    raise exception 'This event is cancelled.' using errcode = 'P0001';
  end if;
  update public.ev_tasks set done_at = case when p_done then coalesce(done_at, now()) end,
    done_by = case when p_done then coalesce(done_by, (select auth.uid())) end
  where id = t.id;
end;
$$;

create or replace function public.ev_delete_task(p_organisation_id uuid, p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.ev_tasks;
  e public.ev_events;
begin
  select * into t from public.ev_tasks where id = p_task_id and organisation_id = p_organisation_id for update;
  if t.id is not null then
    select * into e from public.ev_events where id = t.event_id;
  end if;
  if t.id is null or not private.ev_can(p_organisation_id, e.location_id, 'events.manage') then
    raise exception 'You cannot change this task.' using errcode = '42501';
  end if;
  if t.done_at is not null then
    raise exception 'A finished task is kept.' using errcode = 'P0001';
  end if;
  delete from public.ev_tasks where id = t.id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'ev_save_space(uuid, uuid, uuid, text, integer, integer, text)',
    'ev_set_space_archived(uuid, uuid, boolean)',
    'ev_save_event(uuid, uuid, uuid, uuid, text, text, timestamptz, timestamptz, integer, date, text, text, uuid, jsonb)',
    'ev_set_status(uuid, uuid, text, text)',
    'ev_set_final_numbers(uuid, uuid, integer)',
    'ev_save_sheet(uuid, uuid, jsonb, jsonb)',
    'ev_issue_sheet(uuid, uuid, text)',
    'ev_save_task(uuid, uuid, uuid, text, date, uuid)',
    'ev_set_task_done(uuid, uuid, boolean)',
    'ev_delete_task(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
