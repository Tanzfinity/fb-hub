-- Taventra Hub · Spa booking review fix I2 (22/12/2026): rooms and equipment count peak use, not every overlap.
-- Before: private.spa_slot_problem added up every live appointment overlapping the candidate window, so a
-- capacity-2 room with guests at 10:00–10:30 and 10:30–11:00 refused a third guest for 10:00–11:00 although no
-- more than two were ever in the room together (the same for equipment units). Now it takes the most guests (or
-- units) in use at any one moment of the window: the peak of half-open intervals [start, end + turnover) inside
-- [p_starts, end + turnover) is reached at the window's start or where another appointment starts inside it.
-- London time, turnover, opening hours, therapists and leave are unchanged. spa_refresh_clash and
-- spa_availability call this function, so they follow.
-- Tests: supabase/tests/spa_booking_test.sql (I2, I2b; S1–S10 unchanged).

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
    -- the most guests in the room at any one moment of [p_starts, v_until): the peak is at the window's start
    -- or where another appointment starts inside it
    if coalesce((
         with occ as (
           select b.starts_at as s, b.ends_at + make_interval(mins => b.turnover_minutes) as e
           from public.spa_appointments b
           where b.location_id = p_location and b.room_id = p_room and b.status in ('booked', 'checked_in')
             and not (b.id = any (coalesce(p_except, '{}')))
             and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts)
         select max((select count(*) from occ o where o.s <= pt.t and o.e > pt.t))
         from (select p_starts as t union select o.s from occ o where o.s > p_starts) pt), 0)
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
            -- the most units in use at any one moment of [p_starts, v_until), as for rooms
            with occ as (
              select b.starts_at as s, b.ends_at + make_interval(mins => b.turnover_minutes) as e, used.units
              from public.spa_appointments b
              join public.spa_treatment_equipment used on used.treatment_id = b.treatment_id and used.equipment_id = need.equipment_id
              where b.location_id = p_location and b.status in ('booked', 'checked_in')
                and not (b.id = any (coalesce(p_except, '{}')))
                and b.starts_at < v_until and b.ends_at + make_interval(mins => b.turnover_minutes) > p_starts)
            select max((select coalesce(sum(o.units), 0) from occ o where o.s <= pt.t and o.e > pt.t))
            from (select p_starts as t union select o.s from occ o where o.s > p_starts) pt), 0)
          > q.quantity) then
    return 'equipment_short';
  end if;
  return null;
end;
$$;
revoke all on function private.spa_slot_problem(uuid, uuid, uuid[], uuid, uuid, uuid, timestamptz, timestamptz, integer,
  integer) from public;
