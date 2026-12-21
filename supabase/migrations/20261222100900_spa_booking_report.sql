-- Taventra Hub · Spa booking Phase 1, Task 7: summary figures for reports and dashboards (21/12/2026).
-- Plan: docs/superpowers/plans/2026-12-21-spa-booking.md (Task 7). Design: docs/superpowers/specs/2026-12-21-spa-booking-design.md.
-- public.spa_booking_summary(org, location or null for every spa the caller can see, from, to) returns figures only:
-- revenue (gross and net of VAT, per line), minutes booked, room and therapist utilisation, revenue per treatment
-- hour, no-show and cancellation rates, waitlist entries not booked and room charges still to post. No guest field.
--  * Lines count by their London start date. Revenue and minutes leave out cancelled lines (a no-show held the slot).
--  * Net per line = round(price × 10000 / (10000 + VAT basis points)), the same rounding as the booking header.
--  * Rooms: place-minutes ÷ (capacity × open minutes); open minutes come from opening hours less closure days.
--  * Therapists: booked minutes ÷ published shift minutes (less breaks) when any shift exists ('shifts'); otherwise
--    ÷ (open minutes × therapists who had a line) ('opening_hours'). Null when there is nothing to divide by.
-- Tests: supabase/tests/spa_booking_test.sql (R1–R3).

create or replace function public.spa_booking_summary(p_org uuid, p_location uuid, p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locs uuid[];
  v_gross bigint; v_net bigint; v_minutes bigint; v_th_minutes bigint;
  v_lines integer; v_cancelled integer; v_no_show integer; v_live integer;
  v_shift_minutes bigint; v_room_capacity_minutes bigint; v_place_minutes bigint; v_th_open_minutes bigint;
  v_waitlist integer; v_to_post integer;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = '22023';
  end if;
  select coalesce(array_agg(l.id), '{}') into v_locs
  from public.locations l
  where l.organisation_id = p_org and (p_location is null or l.id = p_location)
    and coalesce(private.spa_can(p_org, l.id, 'spa.view'), false);
  if cardinality(v_locs) = 0 then
    raise exception 'You cannot see these spa figures.' using errcode = '42501';
  end if;

  -- the lines in the period
  create temporary table if not exists pg_temp.spa_summary_lines (
    location_id uuid, therapist_id uuid, room_id uuid, status text, minutes integer, price integer, net integer
  ) on commit drop;
  truncate pg_temp.spa_summary_lines;
  insert into pg_temp.spa_summary_lines
  select a.location_id, a.therapist_id, a.room_id, a.status,
         (extract(epoch from (a.ends_at - a.starts_at)) / 60)::integer,
         coalesce(a.price_pence, 0),
         round(coalesce(a.price_pence, 0) * 10000.0 / (10000 + coalesce(a.vat_rate_bp, 0)))::integer
  from public.spa_appointments a
  where a.organisation_id = p_org and a.location_id = any (v_locs)
    and (a.starts_at at time zone 'Europe/London')::date between p_from and p_to;

  select count(*), count(*) filter (where status = 'cancelled'), count(*) filter (where status = 'no_show'),
         count(*) filter (where status <> 'cancelled'),
         coalesce(sum(price) filter (where status <> 'cancelled'), 0),
         coalesce(sum(net) filter (where status <> 'cancelled'), 0),
         coalesce(sum(minutes) filter (where status <> 'cancelled'), 0),
         coalesce(sum(minutes) filter (where status <> 'cancelled' and therapist_id is not null), 0)
    into v_lines, v_cancelled, v_no_show, v_live, v_gross, v_net, v_minutes, v_th_minutes
  from pg_temp.spa_summary_lines;

  -- open minutes per property and day: opening hours for the weekday, none on a closure day
  with days as (
    select l.loc, d::date as day
    from unnest(v_locs) as l(loc), generate_series(p_from, p_to, interval '1 day') d
  ), open_day as (
    select days.loc, days.day,
           coalesce(sum(extract(epoch from (h.closes - h.opens)) / 60), 0)::bigint as minutes
    from days
    left join public.spa_opening_hours h
      on h.location_id = days.loc and h.organisation_id = p_org and h.weekday = extract(isodow from days.day)::integer
    where not exists (select 1 from public.spa_closures c where c.location_id = days.loc and c.on_date = days.day)
    group by days.loc, days.day
  ), open_loc as (
    select loc, sum(minutes)::bigint as minutes from open_day group by loc
  )
  select
    (select coalesce(sum(r.capacity * o.minutes), 0)
       from public.spa_rooms r join open_loc o on o.loc = r.location_id
      where r.organisation_id = p_org and r.archived_at is null),
    (select coalesce(sum(o.minutes * t.n), 0)
       from open_loc o
       join (select location_id, count(distinct therapist_id) as n from pg_temp.spa_summary_lines
              where status <> 'cancelled' and therapist_id is not null group by location_id) t on t.location_id = o.loc)
    into v_room_capacity_minutes, v_th_open_minutes;

  select coalesce(sum(minutes), 0) into v_place_minutes
  from pg_temp.spa_summary_lines where status <> 'cancelled' and room_id is not null;

  select coalesce(sum(extract(epoch from (s.ends_at - s.starts_at)) / 60 - s.break_minutes), 0)::bigint
    into v_shift_minutes
  from public.shifts s
  where s.organisation_id = p_org and s.location_id = any (v_locs) and s.status = 'published'
    and s.membership_id in (select therapist_id from pg_temp.spa_summary_lines where therapist_id is not null)
    and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to;

  select count(*) into v_waitlist
  from public.spa_waitlist w
  where w.organisation_id = p_org and w.location_id = any (v_locs) and w.on_date between p_from and p_to
    and w.status <> 'booked';

  select count(*) into v_to_post
  from public.spa_bookings b
  where b.organisation_id = p_org and b.location_id = any (v_locs) and b.status = 'completed'
    and b.payment = 'room_charge' and b.posted_to_room_at is null;

  return jsonb_build_object(
    'revenue_gross_pence', v_gross,
    'revenue_net_pence', v_net,
    'booked_minutes', v_minutes,
    'room_utilisation_pct',
      case when v_room_capacity_minutes > 0 then round(v_place_minutes * 100.0 / v_room_capacity_minutes, 1) end,
    'therapist_utilisation_pct',
      case when v_shift_minutes > 0 then round(v_th_minutes * 100.0 / v_shift_minutes, 1)
           when v_th_open_minutes > 0 then round(v_th_minutes * 100.0 / v_th_open_minutes, 1) end,
    'therapist_basis', case when v_shift_minutes > 0 then 'shifts' else 'opening_hours' end,
    'revenue_per_treatment_hour_pence', case when v_minutes > 0 then round(v_gross * 60.0 / v_minutes) end,
    'no_show_rate_pct', case when v_live > 0 then round(v_no_show * 100.0 / v_live, 1) end,
    'cancellation_rate_pct', case when v_lines > 0 then round(v_cancelled * 100.0 / v_lines, 1) end,
    'waitlist_not_booked', v_waitlist,
    'to_post_count', v_to_post);
end;
$$;
revoke all on function public.spa_booking_summary(uuid, uuid, date, date) from public, anon;
grant execute on function public.spa_booking_summary(uuid, uuid, date, date) to authenticated;
