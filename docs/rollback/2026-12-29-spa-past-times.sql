-- Reverses 20270115220030, 20270115220020 and 20270115220010 (spa: no bookings in the past). The app needs no other
-- version and no data changes. The functions below are the definitions from before. Afterwards remove the three versions
-- from supabase_migrations.schema_migrations if they are to be applied again.
begin;

CREATE OR REPLACE FUNCTION public.spa_availability(p_org uuid, p_location uuid, p_on date, p_treatment uuid)
 RETURNS TABLE(starts_at timestamp with time zone, therapist_ids uuid[], room_ids uuid[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.spa_public_times(p_slug text, p_on date, p_key text, p_party integer)
 RETURNS timestamp with time zone[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '2s'
AS $function$
declare
  v_loc uuid;
  v_starts timestamptz[];
  v_last timestamptz[];
  v_today date := (now() at time zone 'Europe/London')::date;
begin
  select l.location_id into v_loc from private.spa_online_location(p_slug) l;
  if v_loc is null then
    raise exception 'Online booking is not open.' using errcode = 'SP404';
  end if;
  -- a day outside the booking window has no times: nothing to work out, keep or count
  if p_on is null or p_on < v_today
     or p_on > v_today + (select s.online_days_ahead from public.spa_settings s where s.location_id = v_loc) then
    return private.spa_online_starts(p_slug, p_on, p_key, p_party, now());
  end if;
  select c.starts into v_starts from private.spa_public_slots c
  where c.location_id = v_loc and c.on_date = p_on and c.item_key = p_key and c.party = p_party
    and c.computed_at > now() - interval '1 minute';
  if found then
    return v_starts;
  end if;
  -- when the spa is busy, the last answer is used for up to 15 minutes: booking always checks the diary itself
  select c.starts into v_last from private.spa_public_slots c
  where c.location_id = v_loc and c.on_date = p_on and c.item_key = p_key and c.party = p_party
    and c.computed_at > now() - interval '15 minutes';
  -- one calculation at a time for a spa, at most 60 a minute, so a flood here cannot slow the rest of the database
  begin
    perform pg_advisory_xact_lock(hashtextextended('spa_times:' || v_loc::text, 0));
  exception when lock_not_available then
    if v_last is not null then
      return v_last;
    end if;
    raise exception 'Too many people are looking at times just now.' using errcode = 'SP429';
  end;
  if (select count(*) from private.spa_public_slots c
      where c.location_id = v_loc and c.computed_at > now() - interval '1 minute') >= 60 then
    if v_last is not null then
      return v_last;
    end if;
    raise exception 'Too many people are looking at times just now.' using errcode = 'SP429';
  end if;
  v_starts := private.spa_online_starts(p_slug, p_on, p_key, p_party, now());
  insert into private.spa_public_slots as c (location_id, on_date, item_key, party, starts)
  values (v_loc, p_on, p_key, p_party, v_starts)
  on conflict (location_id, on_date, item_key, party) do update set starts = excluded.starts, computed_at = now();
  return v_starts;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_book(p_org uuid, p_location uuid, p_treatment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamp with time zone, p_guest_name text, p_guest_stay_ref text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_minutes integer;
  v_ends timestamptz;
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  v_minutes := private.spa_check_booking_parts(p_org, p_location, p_treatment, p_therapist, p_room);
  if (select t.guests from public.spa_treatments t where t.id = p_treatment) = 2 then
    raise exception 'This treatment is for two guests: book it from the booking panel with two therapists.'
      using errcode = '22023';
  end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.spa_book_booking(p_org uuid, p_location uuid, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  if coalesce(p_payload ->> 'source', 'desk') not in ('desk', 'phone') then
    raise exception 'That booking source is not allowed here.' using errcode = '22023';
  end if;
  return private.spa_book_core(p_org, p_location, p_payload, coalesce(p_payload ->> 'source', 'desk'), 'confirmed');
end;
$function$;

CREATE OR REPLACE FUNCTION private.demo_spa(p_org uuid, p_a uuid, p_users jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.demo_spa_diary(p_org, p_a, p_users);
  if p_users ->> 'login' is null then
    return;
  end if;
  begin
    perform private.demo_spa_online(p_org, p_a, (p_users ->> 'login')::uuid);
  exception when others then
    raise warning 'demo spa online booking skipped: %', sqlerrm;
  end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_move(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamp with time zone, p_seen jsonb DEFAULT NULL::jsonb)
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
  if jsonb_typeof(p_seen) <> 'array' then
    raise exception 'Say where the booking was before the move.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || a.location_id::text, 0));
  -- read again under the lock: somebody else may have moved or cancelled it while this call waited
  select * into a from public.spa_appointments x where x.id = a.id for update;
  if a.id is null or a.status not in ('booked', 'checked_in') then
    raise exception 'That change is not allowed.' using errcode = '22023';
  end if;
  if p_seen is not null then
    perform private.spa_require_seen(array[a.id], p_seen);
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

CREATE OR REPLACE FUNCTION public.spa_move_group(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid, p_starts_at timestamp with time zone, p_seen jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.spa_appointments;
  l public.spa_appointments;
  v_ids uuid[];
  v_left uuid[];
  v_id uuid;
  v_therapist uuid;
  v_ends timestamptz;
  v_from timestamptz;
  v_until timestamptz;
begin
  a := private.require_spa_appt(p_org, p_appointment, array['spa.book']);
  if a.source <> 'manual' then
    raise exception 'Bookings from the booking system are changed there.' using errcode = '55000';
  end if;
  if p_starts_at is null or not isfinite(p_starts_at) then
    raise exception 'Choose a start time.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_seen) is distinct from 'array' then
    raise exception 'Say where the booking was before the move.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || a.location_id::text, 0));
  -- read again under the lock: somebody else may have moved or cancelled it while this call waited
  perform 1 from public.spa_appointments x where x.booking_id = a.booking_id order by x.starts_at, x.id for update;
  select * into a from public.spa_appointments x where x.id = a.id;
  if a.id is null or a.status not in ('booked', 'checked_in') then
    raise exception '%', case a.status when 'cancelled' then 'This booking has been cancelled.'
        when 'completed' then 'This booking is already completed.'
        when 'no_show' then 'This guest has been marked as a no-show.'
        else 'This booking is no longer in the diary.' end using errcode = '22023';
  end if;
  -- the dragged line first
  select array_agg(x.id order by x.id = a.id desc, x.id), min(x.starts_at), max(x.ends_at)
  into v_ids, v_from, v_until
  from public.spa_appointments x
  where x.booking_id = a.booking_id and x.treatment_id = a.treatment_id and x.room_id is not distinct from a.room_id
    and x.starts_at = a.starts_at and x.status in ('booked', 'checked_in') and x.source = 'manual';
  if p_starts_at = a.starts_at and p_room is not distinct from a.room_id and p_therapist is not distinct from a.therapist_id then
    return 0;
  end if;
  perform private.spa_require_seen(v_ids, p_seen);
  if p_therapist is not null and exists (select 1 from public.spa_appointments x where x.id = any (v_ids) and x.id <> a.id
                                         and x.therapist_id = p_therapist) then
    raise exception 'Each guest needs their own therapist.' using errcode = '22023';
  end if;
  foreach v_id in array v_ids loop
    select x.therapist_id into v_therapist from public.spa_appointments x where x.id = v_id;
    perform private.spa_check_booking_parts(p_org, a.location_id, a.treatment_id,
      case when v_id = a.id then p_therapist else v_therapist end, p_room);
  end loop;
  if cardinality(v_ids) > 1 then
    perform private.spa_require_places(p_org, a.location_id, v_ids, a.treatment_id, p_room, p_starts_at,
      p_starts_at + (a.ends_at - a.starts_at), a.turnover_minutes, cardinality(v_ids));
  end if;

  v_left := v_ids;
  foreach v_id in array v_ids loop
    select * into l from public.spa_appointments x where x.id = v_id;
    v_therapist := case when v_id = a.id then p_therapist else l.therapist_id end;
    v_ends := p_starts_at + (l.ends_at - l.starts_at);
    perform private.spa_require_slot(p_org, l.location_id, v_left, l.treatment_id, v_therapist, p_room, p_starts_at,
      v_ends, l.turnover_minutes);
    update public.spa_appointments
    set therapist_id = v_therapist, room_id = p_room, starts_at = p_starts_at, ends_at = v_ends, updated_at = now()
    where id = v_id;
    insert into public.spa_appointment_events (organisation_id, appointment_id, kind, from_value, to_value, actor_id)
    values (p_org, v_id, 'moved', private.spa_when(l.starts_at), private.spa_when(p_starts_at), (select auth.uid()));
    v_left := array_remove(v_left, v_id);
  end loop;
  -- the place left and the place taken, not the weeks between them
  perform private.spa_refresh_clash(a.location_id, v_from, v_until);
  perform private.spa_refresh_clash(a.location_id, p_starts_at, p_starts_at + (v_until - v_from));
  return cardinality(v_ids);
end;
$function$;

drop function private.spa_require_move(public.spa_appointments, timestamptz);
drop function private.spa_require_start(timestamptz);

commit;
