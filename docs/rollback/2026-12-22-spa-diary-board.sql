-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 6.
--
-- Reverses 20261223230000 (changes from a screen that is out of date) and 20261223100000 to 20261223100090 (spa diary
-- board, task S1). Run the app version from before the board first:
-- the newer app calls the functions this removes.
-- WARNING: moving or cancelling from a page that is out of date overwrites a colleague's change again.
-- WARNING, data that is lost for good:
--  * every block in the diary (public.spa_blocks): blocked rooms and therapists can be booked again at once;
--  * who confirmed which booking and when (spa_bookings.confirmed_at / confirmed_by), with the 'confirmed' and
--    'unconfirmed' lines of the appointment history;
--  * the spa.block permission on every role, including roles a business gave it to itself.
-- Bookings, moves and the other history stay. The audit log keeps its record of the blocks. Clashes marked only because
-- of a block are cleared.
--
-- The functions below are the exact previous definitions, as PostgreSQL printed them; private.action_items_for loses only
-- the condition that was added. Afterwards remove the eleven versions from supabase_migrations.schema_migrations if they
-- are to be applied again.
begin;

-- 20261223230000: the three functions that were there before, without what the caller saw
drop function public.spa_move(uuid, uuid, uuid, uuid, timestamptz, jsonb);
drop function public.spa_set_status(uuid, uuid, text, text);
drop function public.spa_set_booking_status(uuid, uuid, text, integer);
CREATE OR REPLACE FUNCTION public.spa_move(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if (select t.guests from public.spa_treatments t where t.id = a.treatment_id) = 2 then
    raise exception 'This is one guest of a couples treatment: cancel the booking and book both guests again to move it.'
      using errcode = '22023';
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
$function$;

CREATE OR REPLACE FUNCTION public.spa_set_booking_status(p_org uuid, p_booking uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b public.spa_bookings;
  r record;
begin
  select * into b from public.spa_bookings x where x.id = p_booking and x.organisation_id = p_org;
  if b.id is null or not coalesce(private.spa_can_at(p_org, b.location_id, b.department_id, 'spa.book'), false) then
    raise exception 'You cannot change this booking.' using errcode = '42501';
  end if;
  if coalesce(p_status, '') not in ('confirmed', 'checked_in', 'completed', 'cancelled', 'no_show') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  if p_status = 'confirmed' then
    if b.status <> 'requested' then
      raise exception 'That change is not allowed.' using errcode = '22023';
    end if;
    update public.spa_bookings set status = 'confirmed', updated_at = now() where id = p_booking;
    return;
  end if;
  if b.source = 'import' and p_status not in ('checked_in', 'completed', 'no_show') then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || b.location_id::text, 0));
  for r in select a.id from public.spa_appointments a
           where a.booking_id = p_booking and a.status in ('booked', 'checked_in') and a.status <> p_status
           order by a.starts_at, a.id loop
    perform private.spa_apply_status(r.id, p_status, (select auth.uid()));
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_set_status(p_org uuid, p_appointment uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.spa_appointments;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if coalesce(p_status, '') not in ('booked', 'checked_in', 'completed', 'cancelled', 'no_show') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  if a.source = 'integration' and p_status not in ('checked_in', 'completed', 'no_show') then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  perform private.spa_apply_status(a.id, p_status, (select auth.uid()));
end;
$function$;

revoke all on function public.spa_move(uuid, uuid, uuid, uuid, timestamptz) from public, anon;
revoke all on function public.spa_set_status(uuid, uuid, text) from public, anon;
revoke all on function public.spa_set_booking_status(uuid, uuid, text) from public, anon;
grant execute on function public.spa_move(uuid, uuid, uuid, uuid, timestamptz) to authenticated;
grant execute on function public.spa_set_status(uuid, uuid, text) to authenticated;
grant execute on function public.spa_set_booking_status(uuid, uuid, text) to authenticated;

drop function public.spa_block_time(uuid, uuid, uuid[], uuid[], timestamptz, timestamptz, text, boolean);
drop function public.spa_unblock_time(uuid, uuid);
drop function public.spa_confirm_booking(uuid, uuid, boolean);
drop function public.spa_move_group(uuid, uuid, uuid, uuid, timestamptz, jsonb);
drop function public.spa_book_many(uuid, uuid, uuid, uuid, timestamptz, jsonb);
drop function private.spa_require_places(uuid, uuid, uuid[], uuid, uuid, timestamptz, timestamptz, integer, integer);
drop function private.spa_require_seen(uuid[], jsonb);

do $patch$
declare
  def text := pg_get_functiondef('private.action_items_for(uuid, text[])'::regprocedure);
  added constant text :=
'      and not exists (select 1 from public.spa_blocks bl
                      where bl.location_id = a.location_id
                        and bl.starts_at < a.ends_at and bl.ends_at > a.starts_at
                        and (bl.therapist_id = a.therapist_id or bl.room_id = a.room_id))
';
begin
  if (length(def) - length(replace(def, added, ''))) <> length(added) then
    raise exception 'private.action_items_for: expected the added condition once';
  end if;
  execute replace(def, added, '');
end;
$patch$;

CREATE OR REPLACE FUNCTION public.spa_booking_export(p_org uuid, p_booking uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  b public.spa_bookings;
  lines jsonb;
begin
  b := private.spa_require_booking_manage(p_org, p_booking);
  select coalesce(jsonb_agg(jsonb_build_object(
           'treatment', t.name, 'guest_label', a.guest_label, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
           'status', a.status, 'price_pence', a.price_pence) order by a.starts_at, a.id), '[]'::jsonb)
    into lines
  from public.spa_appointments a
  left join public.spa_treatments t on t.id = a.treatment_id
  where a.booking_id = b.id;
  insert into private.spa_access_log (organisation_id, booking_id, actor_id, action)
  values (p_org, b.id, (select auth.uid()), 'exported');
  return jsonb_build_object(
    'ref', b.ref, 'status', b.status, 'source', b.source, 'created_at', b.created_at,
    'guest_name', b.guest_name, 'guest_email', b.guest_email, 'guest_phone', b.guest_phone,
    'guest_stay_ref', b.guest_stay_ref, 'party_size', b.party_size, 'notes', b.notes,
    'payment', b.payment, 'total_pence', b.total_pence, 'vat_pence', b.vat_pence, 'lines', lines);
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
  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION private.spa_slot_problem(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid, p_therapist uuid, p_room uuid, p_starts timestamp with time zone, p_ends timestamp with time zone, p_turnover integer, p_places integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.spa_require_slot(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid, p_therapist uuid, p_room uuid, p_starts timestamp with time zone, p_ends timestamp with time zone, p_turnover integer)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION private.spa_refresh_clash(p_location uuid, p_from timestamp with time zone, p_to timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

-- clashes that were only a block's, asked again with the rule above
do $clash$
declare
  b record;
begin
  for b in select distinct x.location_id, x.starts_at, x.ends_at from public.spa_blocks x loop
    perform private.spa_refresh_clash(b.location_id, b.starts_at, b.ends_at);
  end loop;
end;
$clash$;
drop table public.spa_blocks;

delete from public.spa_appointment_events where kind in ('confirmed', 'unconfirmed');
alter table public.spa_appointment_events drop constraint spa_appointment_events_kind_check;
alter table public.spa_appointment_events add constraint spa_appointment_events_kind_check
  check (kind in ('created', 'moved', 'status', 'consent', 'assigned', 'imported', 'import_update'));
alter table public.spa_bookings drop column confirmed_at, drop column confirmed_by;

delete from public.role_permissions where permission_key = 'spa.block';
delete from public.role_template_permissions where permission_key = 'spa.block';
delete from public.permissions where key = 'spa.block';

commit;
