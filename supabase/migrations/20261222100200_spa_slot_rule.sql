-- Taventra Hub · Spa booking Phase 1, Task 2: one slot rule for booking, moving, availability and the clash flag.
-- Design: docs/superpowers/specs/2026-12-21-spa-booking-design.md §4.2 and §7.
--  * spa_appointments.turnover_minutes: snapshot of the treatment's (or the spa's default) turnover when stored.
--  * private.spa_slot_problem: null when the slot is free, else a reason code. An appointment occupies
--    [starts, ends + turnover). Live = booked or checked_in. Each appointment is one guest's place in its room.
--    Opening hours are checked only when the property has any rows; closures always. London local time.
--  * private.spa_require_slot raises the reason as a message (clashes keep 23P01 and v0's wording).
--  * spa_check_booking_parts: sessions without a therapist (needs_therapist = false) take no therapist;
--    every other treatment needs one. spa_book / spa_move use the new rule; spa_refresh_clash too.
--  * spa_availability: free start times on a 5-minute grid for one day and one treatment.
-- Tests: supabase/tests/spa_booking_test.sql (S1–S10); spa_test.sql stays green.

alter table public.spa_appointments
  add column turnover_minutes integer not null default 0 check (turnover_minutes between 0 and 60);

create or replace function private.spa_turnover(p_org uuid, p_location uuid, p_treatment uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select t.turnover_minutes from public.spa_treatments t where t.id = p_treatment and t.organisation_id = p_org),
    (select s.default_turnover_minutes from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
    0);
$$;
revoke all on function private.spa_turnover(uuid, uuid, uuid) from public;

create or replace function private.spa_slot_problem(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid,
  p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_turnover integer, p_places integer)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_until timestamptz := p_ends + make_interval(mins => coalesce(p_turnover, 0));
  v_start_local timestamp := p_starts at time zone 'Europe/London';
  v_end_local timestamp := p_ends at time zone 'Europe/London';
  v_day date := (p_starts at time zone 'Europe/London')::date;
  v_kinds text[];
  v_capacity integer;
  v_room_kind text;
begin
  -- closures and opening hours
  if exists (select 1 from public.spa_closures c where c.location_id = p_location and c.organisation_id = p_org
             and c.on_date in (v_day, v_end_local::date)) then
    return 'closed';
  end if;
  if exists (select 1 from public.spa_opening_hours h where h.location_id = p_location and h.organisation_id = p_org)
     and (v_end_local::date <> v_day
          or not exists (select 1 from public.spa_opening_hours h
                         where h.location_id = p_location and h.organisation_id = p_org
                           and h.weekday = extract(isodow from v_day)::integer
                           and h.opens <= v_start_local::time and v_end_local::time <= h.closes)) then
    return 'closed';
  end if;
  -- the room: kind and places
  if p_room is not null then
    select r.capacity, r.kind into v_capacity, v_room_kind from public.spa_rooms r
    where r.id = p_room and r.organisation_id = p_org and r.location_id = p_location;
    select t.room_kinds into v_kinds from public.spa_treatments t where t.id = p_treatment and t.organisation_id = p_org;
    if coalesce(cardinality(v_kinds), 0) > 0 and not (v_room_kind = any (v_kinds)) then
      return 'room_kind';
    end if;
    if (select count(*) from public.spa_appointments b
        where b.location_id = p_location and b.room_id = p_room and b.status in ('booked', 'checked_in')
          and not (b.id = any (coalesce(p_except, '{}')))
          and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts)
       + coalesce(p_places, 1) > coalesce(v_capacity, 1) then
      return 'room_full';
    end if;
  end if;
  -- the therapist: other appointments, leave, shifts
  if p_therapist is not null then
    if exists (select 1 from public.spa_appointments b
               where b.location_id = p_location and b.therapist_id = p_therapist and b.status in ('booked', 'checked_in')
                 and not (b.id = any (coalesce(p_except, '{}')))
                 and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts) then
      return 'therapist_busy';
    end if;
    if exists (select 1 from public.leave_requests l
               where l.organisation_id = p_org and l.membership_id = p_therapist and l.status = 'approved'
                 and v_day between l.starts_on and l.ends_on) then
      return 'on_leave';
    end if;
    if exists (select 1 from public.shifts s
               where s.organisation_id = p_org and s.membership_id = p_therapist and s.status = 'published'
                 and (s.starts_at at time zone 'Europe/London')::date = v_day)
       and not exists (select 1 from public.shifts s
                       where s.organisation_id = p_org and s.membership_id = p_therapist and s.status = 'published'
                         and s.starts_at <= p_starts and s.ends_at >= p_ends) then
      return 'outside_shift';
    end if;
  end if;
  -- shared equipment
  if p_treatment is not null and exists (
    select 1
    from public.spa_treatment_equipment need
    join public.spa_equipment q on q.id = need.equipment_id
    where need.treatment_id = p_treatment
      and need.units * coalesce(p_places, 1) + coalesce((
            select sum(used.units)
            from public.spa_appointments b
            join public.spa_treatment_equipment used on used.treatment_id = b.treatment_id and used.equipment_id = need.equipment_id
            where b.location_id = p_location and b.status in ('booked', 'checked_in')
              and not (b.id = any (coalesce(p_except, '{}')))
              and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts), 0)
          > q.quantity) then
    return 'equipment_short';
  end if;
  return null;
end;
$$;
revoke all on function private.spa_slot_problem(uuid, uuid, uuid[], uuid, uuid, uuid, timestamptz, timestamptz, integer,
  integer) from public;

create or replace function private.spa_require_slot(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid,
  p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_turnover integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_problem text := private.spa_slot_problem(p_org, p_location, p_except, p_treatment, p_therapist, p_room, p_starts,
    p_ends, p_turnover, 1);
begin
  case v_problem
    when 'therapist_busy', 'room_full' then
      raise exception 'That clashes with another booking.' using errcode = '23P01';
    when 'equipment_short' then
      raise exception 'Not enough equipment is free then.' using errcode = '23P01';
    when 'closed' then
      raise exception 'The spa is closed then.' using errcode = '22023';
    when 'room_kind' then
      raise exception 'That treatment cannot go in that room.' using errcode = '22023';
    when 'on_leave' then
      raise exception 'They are on leave that day.' using errcode = '22023';
    when 'outside_shift' then
      raise exception 'Outside their shift.' using errcode = '22023';
    else
      null;
  end case;
end;
$$;
revoke all on function private.spa_require_slot(uuid, uuid, uuid[], uuid, uuid, uuid, timestamptz, timestamptz, integer)
  from public;

-- v0 signature kept for anything that still calls it (no treatment: hours, rooms, therapists only).
create or replace function private.spa_check_slot(p_org uuid, p_location uuid, p_except uuid, p_therapist uuid,
  p_room uuid, p_starts timestamptz, p_ends timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.spa_require_slot(p_org, p_location, case when p_except is null then '{}'::uuid[] else array[p_except] end,
    null, p_therapist, p_room, p_starts, p_ends, 0);
end;
$$;

create or replace function private.spa_check_booking_parts(p_org uuid, p_location uuid, p_treatment uuid,
  p_therapist uuid, p_room uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_minutes integer;
  v_needs boolean;
begin
  select t.minutes, t.needs_therapist into v_minutes, v_needs from public.spa_treatments t
  where t.id = p_treatment and t.organisation_id = p_org and t.location_id = p_location and t.archived_at is null;
  if v_minutes is null then
    raise exception 'Choose a treatment.' using errcode = '22023';
  end if;
  if not v_needs then
    if p_therapist is not null then
      raise exception 'This session is booked without a therapist.' using errcode = '22023';
    end if;
  else
    if p_therapist is null then
      raise exception 'Choose a therapist.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.spa_therapist_treatments l
                   join public.memberships m on m.id = l.membership_id and m.status = 'active'
                   where l.membership_id = p_therapist and l.treatment_id = p_treatment and l.organisation_id = p_org) then
      raise exception 'They do not do this treatment.' using errcode = '22023';
    end if;
  end if;
  if p_room is null or not exists (select 1 from public.spa_rooms r where r.id = p_room and r.organisation_id = p_org
                                   and r.location_id = p_location and r.archived_at is null) then
    raise exception 'Choose a room.' using errcode = '22023';
  end if;
  return v_minutes;
end;
$$;

-- Same signature as v0; also keeps the turnover snapshot.
create or replace function private.spa_store_appointment(p_org uuid, p_location uuid, p_treatment uuid,
  p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_guest_name text, p_stay_ref text,
  p_source text, p_connection uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id, room_id,
    starts_at, ends_at, guest_name, guest_stay_ref, source, connection_id, created_by, turnover_minutes)
  values (p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
          p_treatment, p_therapist, p_room, p_starts, p_ends, nullif(btrim(p_guest_name), ''),
          nullif(btrim(p_stay_ref), ''), p_source, p_connection, (select auth.uid()),
          private.spa_turnover(p_org, p_location, p_treatment))
  returning id into v_id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, to_value, actor_id)
  values (p_org, v_id, case when p_source = 'integration' then 'imported' else 'created' end,
          private.spa_when(p_starts), (select auth.uid()));
  perform private.spa_refresh_clash(p_location, p_starts, p_ends);
  return v_id;
end;
$$;

-- A clash: a live appointment that overlaps others beyond what the room, therapist or equipment allow,
-- or a manual appointment that needs a therapist and has none.
create or replace function private.spa_refresh_clash(p_location uuid, p_from timestamptz, p_to timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.spa_appointments a
  set clash = v.should, updated_at = now()
  from (
    select x.id,
           x.status in ('booked', 'checked_in') and (
             (x.source = 'manual' and x.therapist_id is null and x.ends_at > now()
              and coalesce((select t.needs_therapist from public.spa_treatments t where t.id = x.treatment_id), true))
             or coalesce(private.spa_slot_problem(x.organisation_id, x.location_id, array[x.id], x.treatment_id,
                  x.therapist_id, x.room_id, x.starts_at, x.ends_at, x.turnover_minutes, 1)
                in ('therapist_busy', 'room_full', 'equipment_short'), false)) as should
    from public.spa_appointments x
    where x.location_id = p_location and x.starts_at < p_to + interval '1 hour' and x.ends_at > p_from - interval '1 hour'
  ) v
  where a.id = v.id and a.clash is distinct from v.should;
end;
$$;

create or replace function public.spa_book(p_org uuid, p_location uuid, p_treatment uuid, p_therapist uuid,
  p_room uuid, p_starts_at timestamptz, p_guest_name text, p_guest_stay_ref text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minutes integer;
  v_ends timestamptz;
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  v_minutes := private.spa_check_booking_parts(p_org, p_location, p_treatment, p_therapist, p_room);
  if p_starts_at is null then
    raise exception 'Choose a start time.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_guest_name, ''))) not between 1 and 80 then
    raise exception 'Give the guest''s name (up to 80 characters).' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_guest_stay_ref, ''))) > 20 then
    raise exception 'The room number or stay reference is up to 20 characters.' using errcode = '22023';
  end if;
  v_ends := p_starts_at + make_interval(mins => v_minutes);
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  perform private.spa_require_slot(p_org, p_location, '{}', p_treatment, p_therapist, p_room, p_starts_at, v_ends,
    private.spa_turnover(p_org, p_location, p_treatment));
  return private.spa_store_appointment(p_org, p_location, p_treatment, p_therapist, p_room, p_starts_at, v_ends,
    p_guest_name, p_guest_stay_ref, 'manual', null);
end;
$$;

create or replace function public.spa_move(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid,
  p_starts_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.spa_appointments;
  v_ends timestamptz;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if a.source <> 'manual' then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  if a.status not in ('booked', 'checked_in') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  perform private.spa_check_booking_parts(p_org, a.location_id, a.treatment_id, p_therapist, p_room);
  if p_starts_at is null then
    raise exception 'Choose a start time.' using errcode = '22023';
  end if;
  v_ends := p_starts_at + (a.ends_at - a.starts_at);
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || a.location_id::text, 0));
  perform private.spa_require_slot(p_org, a.location_id, array[a.id], a.treatment_id, p_therapist, p_room, p_starts_at,
    v_ends, a.turnover_minutes);
  update public.spa_appointments set therapist_id = p_therapist, room_id = p_room, starts_at = p_starts_at,
    ends_at = v_ends, updated_at = now()
  where id = a.id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, from_value, to_value, actor_id)
  values (p_org, a.id, 'moved', private.spa_when(a.starts_at), private.spa_when(p_starts_at), (select auth.uid()));
  perform private.spa_refresh_clash(a.location_id, least(a.starts_at, p_starts_at), greatest(a.ends_at, v_ends));
end;
$$;

-- Free start times for one treatment on one day (5-minute grid), with the therapists and rooms that fit.
-- Opening hours that day, or 07:00–22:00 when the spa has none set. Bounded: at most 288 starts.
create or replace function public.spa_availability(p_org uuid, p_location uuid, p_on date, p_treatment uuid)
returns table (starts_at timestamptz, therapist_ids uuid[], room_ids uuid[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.spa_treatments%rowtype;
  v_has_hours boolean;
  v_turn integer;
  w record;
  v_local timestamp;
  v_start timestamptz;
  v_end timestamptz;
  v_th uuid[];
  v_rooms uuid[];
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  select * into t from public.spa_treatments x
  where x.id = p_treatment and x.organisation_id = p_org and x.location_id = p_location and x.archived_at is null;
  if t.id is null or p_on is null then
    raise exception 'Choose a treatment and a day.' using errcode = '22023';
  end if;
  v_turn := private.spa_turnover(p_org, p_location, p_treatment);
  v_has_hours := exists (select 1 from public.spa_opening_hours h where h.location_id = p_location and h.organisation_id = p_org);
  for w in
    select h.opens, h.closes from public.spa_opening_hours h
    where v_has_hours and h.location_id = p_location and h.organisation_id = p_org
      and h.weekday = extract(isodow from p_on)::integer
    union all
    select time '07:00', time '22:00' where not v_has_hours
    order by 1
  loop
    v_local := p_on + w.opens;
    while v_local + make_interval(mins => t.minutes) <= p_on + w.closes loop
      v_start := v_local at time zone 'Europe/London';
      v_end := v_start + make_interval(mins => t.minutes);
      select coalesce(array_agg(r.id order by r.name), '{}') into v_rooms from public.spa_rooms r
      where r.location_id = p_location and r.organisation_id = p_org and r.archived_at is null and r.capacity >= t.guests
        and private.spa_slot_problem(p_org, p_location, '{}', p_treatment, null, r.id, v_start, v_end, v_turn, t.guests) is null;
      if cardinality(v_rooms) > 0 then
        if t.needs_therapist then
          select coalesce(array_agg(l.membership_id order by l.membership_id), '{}') into v_th
          from public.spa_therapist_treatments l
          join public.memberships m on m.id = l.membership_id and m.status = 'active'
          where l.treatment_id = p_treatment and l.organisation_id = p_org
            and private.spa_slot_problem(p_org, p_location, '{}', p_treatment, l.membership_id, null, v_start, v_end,
                  v_turn, 1) is null;
        else
          v_th := '{}';
        end if;
        if not t.needs_therapist or cardinality(v_th) >= t.guests then
          starts_at := v_start;
          therapist_ids := v_th;
          room_ids := v_rooms;
          return next;
        end if;
      end if;
      v_local := v_local + interval '5 minutes';
    end loop;
  end loop;
end;
$$;
revoke all on function public.spa_availability(uuid, uuid, date, uuid) from public, anon;
grant execute on function public.spa_availability(uuid, uuid, date, uuid) to authenticated;
