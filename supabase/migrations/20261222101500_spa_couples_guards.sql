-- Taventra Hub · Spa booking review fix M2 (22/12/2026): couples treatments are only booked and kept as a pair.
-- A guests = 2 treatment is two diary rows (one per therapist, same room and time), made by spa_book_booking.
--  * public.spa_book (one line, v0) refuses a couples treatment: it would book one row for two guests.
--  * public.spa_move refuses to move one line of a couples treatment: it would split the pair.
-- Both raise 22023 with a message that says what to do instead. Bodies otherwise as in 20261222100200.
-- Tests: supabase/tests/spa_booking_test.sql (M2).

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
$$;
