-- Taventra Hub · Spa diary board: a change from a screen that is out of date never overwrites a colleague's.
-- Previous definitions: spa_move_group in 20261223100050, spa_move in 20261222101500, spa_set_status in
-- 20261216100400, spa_set_booking_status in 20261222100400. Bodies otherwise as there.
--  * public.spa_move_group now needs p_seen: where the caller saw the line and every guest who moves with it, as
--    [{"id","starts_at","therapist_id","room_id"}, …]. Under the diary lock and the row locks they must be exactly the
--    guests who would move, each exactly there; otherwise SP409 and nothing changes. There is no default, so nothing can
--    call it without. A line that is no longer live says why (cancelled, completed, no-show).
--  * public.spa_move (one line, the booking's own page) takes the same p_seen and now reads the line again under the lock.
--    It may be left out, because the app that is live until this one is deployed does not send it.
--  * public.spa_set_status and public.spa_set_booking_status: cancelling can say what the caller saw (p_seen: the line's
--    status; p_seen_arrived: how many guests had arrived). Somebody checked in since is not cancelled. Every other change
--    of status already refuses by itself when the line has moved on, and confirming twice or removing a block that has
--    gone loses nothing.
-- Dropped and created again because the arguments change; the grants are the same as before.
-- Rollback: docs/rollback/2026-12-22-spa-diary-board.sql. Tests: supabase/tests/spa_diary_board_test.sql (S, G).

create function private.spa_require_seen(p_ids uuid[], p_seen jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists ((select x.id, x.starts_at, x.therapist_id, x.room_id from public.spa_appointments x where x.id = any (p_ids)
              except select s.id, s.starts_at, s.therapist_id, s.room_id
              from jsonb_to_recordset(p_seen) s(id uuid, starts_at timestamptz, therapist_id uuid, room_id uuid))
             union all
             (select s.id, s.starts_at, s.therapist_id, s.room_id
              from jsonb_to_recordset(p_seen) s(id uuid, starts_at timestamptz, therapist_id uuid, room_id uuid)
              except select x.id, x.starts_at, x.therapist_id, x.room_id from public.spa_appointments x where x.id = any (p_ids))) then
    raise exception 'Somebody else has moved this booking since you opened the diary. Nothing was changed.'
      using errcode = 'SP409';
  end if;
end;
$$;
revoke all on function private.spa_require_seen(uuid[], jsonb) from public, anon, authenticated;

drop function public.spa_move_group(uuid, uuid, uuid, uuid, timestamptz);
create function public.spa_move_group(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid,
  p_starts_at timestamptz, p_seen jsonb)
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
$$;

drop function public.spa_move(uuid, uuid, uuid, uuid, timestamptz);
create function public.spa_move(p_org uuid, p_appointment uuid, p_therapist uuid, p_room uuid,
  p_starts_at timestamptz, p_seen jsonb default null)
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
$$;

drop function public.spa_set_status(uuid, uuid, text);
create function public.spa_set_status(p_org uuid, p_appointment uuid, p_status text, p_seen text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  if p_status = 'cancelled' and p_seen <> 'checked_in'
     and (select x.status from public.spa_appointments x where x.id = a.id for update) = 'checked_in' then
    raise exception 'This guest has been checked in since you opened the page. Nothing was changed.'
      using errcode = 'SP409';
  end if;
  perform private.spa_apply_status(a.id, p_status, (select auth.uid()));
end;
$$;

drop function public.spa_set_booking_status(uuid, uuid, text);
create function public.spa_set_booking_status(p_org uuid, p_booking uuid, p_status text,
  p_seen_arrived integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  if p_status = 'cancelled' and p_seen_arrived is not null then
    perform 1 from public.spa_appointments a where a.booking_id = p_booking order by a.starts_at, a.id for update;
    if (select count(*) from public.spa_appointments a where a.booking_id = p_booking and a.status = 'checked_in')
       > p_seen_arrived then
      raise exception 'This guest has been checked in since you opened the page. Nothing was changed.'
        using errcode = 'SP409';
    end if;
  end if;
  for r in select a.id from public.spa_appointments a
           where a.booking_id = p_booking and a.status in ('booked', 'checked_in') and a.status <> p_status
           order by a.starts_at, a.id loop
    perform private.spa_apply_status(r.id, p_status, (select auth.uid()));
  end loop;
end;
$$;

revoke all on function public.spa_move_group(uuid, uuid, uuid, uuid, timestamptz, jsonb) from public, anon;
revoke all on function public.spa_move(uuid, uuid, uuid, uuid, timestamptz, jsonb) from public, anon;
revoke all on function public.spa_set_status(uuid, uuid, text, text) from public, anon;
revoke all on function public.spa_set_booking_status(uuid, uuid, text, integer) from public, anon;
grant execute on function public.spa_move_group(uuid, uuid, uuid, uuid, timestamptz, jsonb) to authenticated;
grant execute on function public.spa_move(uuid, uuid, uuid, uuid, timestamptz, jsonb) to authenticated;
grant execute on function public.spa_set_status(uuid, uuid, text, text) to authenticated;
grant execute on function public.spa_set_booking_status(uuid, uuid, text, integer) to authenticated;
