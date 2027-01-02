-- Rollback of 20270206100030_counts_without_guests.sql: reports count only the enquiries and waiting-list places that still exist.
-- The counts kept so far are lost for good: copy private.ev_enquiries_past and private.spa_waitlist_past first if they may be needed.
CREATE OR REPLACE FUNCTION private.ev_enquiries_purge()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  delete from public.ev_enquiries e
  where (e.status = 'spam' and e.answered_at < now() - interval '30 days')
     or e.created_at < now() - make_interval(months => coalesce(
          (select s.retention_months from public.ev_online_settings s where s.location_id = e.location_id), 12));
  get diagnostics n = row_count;
  return n;
end;
$function$;
CREATE OR REPLACE FUNCTION private.spa_guest_purge(p_today date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in
    select b.id, b.organisation_id
    from public.spa_bookings b
    left join public.spa_settings s on s.location_id = b.location_id
    where (b.guest_name <> '—' or b.guest_email is not null or b.guest_phone is not null or b.notes is not null)
      and (select max(a.ends_at) from public.spa_appointments a where a.booking_id = b.id)
          < ((p_today - make_interval(months => coalesce(s.guest_retention_months, 24)))::timestamp
             at time zone 'Europe/London')
  loop
    perform private.spa_blank_booking_guest(r.id);
    insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
    values (r.organisation_id, r.id, null, 'purged');
    n := n + 1;
  end loop;
  delete from public.spa_waitlist w where w.on_date < p_today - 30;
  -- blocked time names a therapist or gives a reason, so it is kept no longer than the guests' details
  delete from public.spa_blocks x
  where x.ends_at < ((p_today - make_interval(months => coalesce((select s.guest_retention_months from public.spa_settings s
                       where s.location_id = x.location_id), 24)))::timestamp at time zone 'Europe/London');
  -- worked-out times for the website: useful for a minute, no guest data
  delete from private.spa_public_slots c where c.computed_at < now() - interval '1 day';
  return n;
end;
$function$;
CREATE OR REPLACE FUNCTION public.spa_booking_summary(p_org uuid, p_locations uuid[], p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where l.organisation_id = p_org and (p_locations is null or l.id = any (p_locations))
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

  -- whole room charges, and room-charge balances of part-voucher bookings with something left (20261222101400)
  select count(*) into v_to_post
  from public.spa_bookings b
  where b.organisation_id = p_org and b.location_id = any (v_locs) and b.status = 'completed'
    and b.posted_to_room_at is null
    and (b.payment = 'room_charge' or (b.balance_method = 'room_charge' and private.spa_room_charge_due(b.id) > 0));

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
$function$;
CREATE OR REPLACE FUNCTION public.report_event_enquiries(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'events') and private.has_permission(p_org, 'events.manage')) then
    return jsonb_build_object('months', '[]'::jsonb, 'types', '[]'::jsonb);
  end if;
  if not exists (select 1 from private.rls_department_kind_or_absent_locations('events') k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception 'Event figures are for the people who run events at this property.' using errcode = '42501';
  end if;
  return (
    with q as (
      select to_char(x.created_at at time zone 'Europe/London', 'YYYY-MM') as month, x.event_type,
             x.answered_at is not null as answered,
             case when x.answered_at is not null then extract(epoch from x.first_answered_at - x.created_at) / 3600.0 end as hours,
             coalesce(e.status in ('confirmed', 'completed'), false) as won
      from public.ev_enquiries x left join public.ev_events e on e.id = x.event_id
      where x.organisation_id = p_org and x.status <> 'spam'
        and (p_location is null or x.location_id = p_location)
        and (x.created_at at time zone 'Europe/London')::date between p_from and p_to
        and private.can_access_location(p_org, x.location_id)
        and (x.organisation_id, x.location_id) in (
              select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('events') k)
    )
    select jsonb_build_object(
      'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.month) from (
        select month, count(*) as enquiries, count(*) filter (where answered) as answered,
               round((percentile_cont(0.5) within group (order by hours))::numeric, 1) as hours,
               count(*) filter (where won) as won
        from q group by month) m), '[]'::jsonb),
      'types', coalesce((select jsonb_agg(to_jsonb(y) order by y.enquiries desc, y.event_type) from (
        select event_type, count(*) as enquiries, count(*) filter (where won) as won
        from q group by event_type) y), '[]'::jsonb))
  );
end;
$function$;
drop table private.ev_enquiries_past;
drop table private.spa_waitlist_past;
