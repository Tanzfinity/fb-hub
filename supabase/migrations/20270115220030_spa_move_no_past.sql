-- Spa: a booking cannot be moved into the past (29/12/2026). Undo: docs/rollback/2026-12-29-spa-past-times.sql.

-- Refuses moving a booking to a start that has passed, unless it was at that time before: Undo puts a booking back where
-- it was, and changing only the therapist or the room of a treatment under way keeps its time.
create function private.spa_require_move(p_appt public.spa_appointments, p_starts timestamptz)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_starts = p_appt.starts_at
     or exists (select 1 from public.spa_appointment_events e
                where e.appointment_id = p_appt.id and e.organisation_id = p_appt.organisation_id and e.kind = 'moved'
                  and e.from_value = private.spa_when(p_starts)) then
    return;
  end if;
  perform private.spa_require_start(p_starts);
end;
$$;
revoke all on function private.spa_require_move(public.spa_appointments, timestamptz) from public, anon, authenticated;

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
  perform private.spa_require_move(a, p_starts_at);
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
  perform private.spa_require_move(a, p_starts_at);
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
