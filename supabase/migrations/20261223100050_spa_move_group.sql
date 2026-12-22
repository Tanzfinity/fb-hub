-- Taventra Hub · Spa diary board, S1 (6/8): move the guests of a booking who are together.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 5).
--  * private.spa_require_places: a slot for several guests of one session at once. A full room says how many places are
--    free; everything else is private.spa_require_slot's message.
--  * public.spa_move_group (spa.book where the appointment is): the dragged line and the live lines of its booking with
--    the same treatment, room and start go to the new room and time together; only the dragged line takes p_therapist.
--    None of them counts against the others' old places; each is then checked with those already moved in place. All
--    move or none does. Returns how many lines moved: 0 when it was dropped where it already was.
--    public.spa_move (one line, not couples) is unchanged.
-- Tests: supabase/tests/spa_diary_board_test.sql (G, D).

create function private.spa_require_places(p_org uuid, p_location uuid, p_except uuid[], p_treatment uuid, p_room uuid,
  p_starts timestamptz, p_ends timestamptz, p_turnover integer, p_places integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_problem text := private.spa_slot_problem(p_org, p_location, p_except, p_treatment, null, p_room, p_starts, p_ends,
    p_turnover, p_places);
  v_free integer := 0;
begin
  if v_problem = 'room_full' then
    -- ask the same rule for one guest more each time, so the number can never disagree with it
    while v_free < p_places - 1
      and private.spa_slot_problem(p_org, p_location, p_except, p_treatment, null, p_room, p_starts, p_ends,
            p_turnover, v_free + 1) is distinct from 'room_full' loop
      v_free := v_free + 1;
    end loop;
    raise exception '% free then, and this needs %.',
      case v_free when 0 then 'There are no places' when 1 then 'There is 1 place'
                  else 'There are ' || v_free || ' places' end, p_places using errcode = '23P01';
  elsif v_problem = 'equipment_short' then
    raise exception 'Not enough equipment is free then.' using errcode = '23P01';
  end if;
  perform private.spa_require_slot(p_org, p_location, p_except, p_treatment, null, p_room, p_starts, p_ends, p_turnover);
end;
$$;
revoke all on function private.spa_require_places(uuid, uuid, uuid[], uuid, uuid, timestamptz, timestamptz, integer,
  integer) from public, anon, authenticated;

create function public.spa_move_group(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid,
  p_starts_at timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || a.location_id::text, 0));
  -- read again under the lock: somebody else may have moved or cancelled it while this call waited
  perform 1 from public.spa_appointments x where x.booking_id = a.booking_id order by x.starts_at, x.id for update;
  select * into a from public.spa_appointments x where x.id = a.id;
  if a.id is null or a.status not in ('booked', 'checked_in') then
    raise exception 'That change is not allowed.' using errcode = '22023';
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
$$;
revoke all on function public.spa_move_group(uuid, uuid, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.spa_move_group(uuid, uuid, uuid, uuid, timestamptz) to authenticated;
