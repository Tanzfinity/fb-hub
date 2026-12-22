-- Taventra Hub · Spa diary board, S1 (3/8): the slot rule knows blocked time.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 3).
--  * private.spa_slot_problem returns 'blocked' when a block on the room or the therapist at that property overlaps the
--    treatment [starts, ends). Turnover may run into a block: nobody is being treated, and a block that starts as a
--    treatment ends is the usual way to plan cleaning. Booking, moving, free times and the clash mark all ask this
--    function, so they follow. Previous definition: 20261222101300_spa_slot_peak_use.sql.
--  * private.spa_require_slot says so in words, and private.spa_refresh_clash marks a booking under a block as a clash.
--    Previous definitions: 20261222100200_spa_slot_rule.sql.
-- Tests: supabase/tests/spa_diary_board_test.sql (B).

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
  -- blocked time comes first, so that a booking under a forced block is always a clash, whatever else is wrong with it;
  -- the treatment itself may not overlap a block, its turnover may
  if exists (select 1 from public.spa_blocks x
             where x.location_id = p_location and x.organisation_id = p_org
               and x.ends_at > p_starts and x.starts_at < p_ends
               and (x.room_id = p_room or x.therapist_id = p_therapist)) then
    return 'blocked';
  end if;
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
    when 'blocked' then
      raise exception 'That time is blocked in the diary.' using errcode = '22023';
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

-- A clash: a live appointment that overlaps others beyond what the room, therapist or equipment allow, or a block,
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
                in ('therapist_busy', 'room_full', 'equipment_short', 'blocked'), false)) as should
    from public.spa_appointments x
    where x.location_id = p_location and x.starts_at < p_to + interval '1 hour' and x.ends_at > p_from - interval '1 hour'
  ) v
  where a.id = v.id and a.clash is distinct from v.should;
end;
$$;
