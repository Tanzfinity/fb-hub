-- Taventra Hub · Spa diary board, S1 (7/8): several separate bookings for one session, at one time.
-- Plan: docs/superpowers/plans/2026-12-22-spa-diary-board.md (decision 4).
--  * public.spa_book_many (spa.book at the spa): 1 to 20 bookings, 40 guests at most, for a treatment without a
--    therapist in one room at one time. Each entry becomes its own booking through public.spa_book_booking, with one
--    diary line for each guest, so prices, VAT, history and clashes are those of any booking. All are saved or none:
--    the places are checked for everyone first, and an entry that is refused is named ("Booking 2: …").
-- Tests: supabase/tests/spa_diary_board_test.sql (M, D).

create function public.spa_book_many(p_org uuid, p_location uuid, p_treatment uuid, p_room uuid, p_starts_at timestamptz,
  p_bookings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_minutes integer;
  v_total integer := 0;
  v_guests integer;
  v_result jsonb := '[]';
  v_name text;
  v_stay text;
  v_payment text;
  e jsonb;
  i integer := 0;
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_bookings) is distinct from 'array' or jsonb_array_length(p_bookings) not between 1 and 20 then
    raise exception 'Add 1 to 20 bookings.' using errcode = '22023';
  end if;
  if exists (select 1 from public.spa_treatments t where t.id = p_treatment and t.organisation_id = p_org
             and t.location_id = p_location and t.archived_at is null and t.needs_therapist) then
    raise exception 'This treatment needs a therapist: book it from the booking panel.' using errcode = '22023';
  end if;
  v_minutes := private.spa_check_booking_parts(p_org, p_location, p_treatment, null, p_room);
  if p_starts_at is null or not isfinite(p_starts_at) then
    raise exception 'Choose a start time.' using errcode = '22023';
  end if;
  for e in select x from jsonb_array_elements(p_bookings) x loop
    i := i + 1;
    v_name := btrim(coalesce(e ->> 'guest_name', ''));
    v_stay := btrim(coalesce(e ->> 'guest_stay_ref', ''));
    v_payment := coalesce(e ->> 'payment', 'unpaid');
    if char_length(v_name) not between 1 and 80 then
      raise exception 'Booking %: give the guest''s name (up to 80 characters).', i using errcode = '22023';
    end if;
    v_guests := case when e ->> 'guests' ~ '^[0-9]{1,2}$' then (e ->> 'guests')::integer end;
    if coalesce(v_guests, 0) not between 1 and 20 then
      raise exception 'Booking %: give the number of guests, 1 to 20.', i using errcode = '22023';
    end if;
    if char_length(v_stay) > 20 then
      raise exception 'Booking %: the room number or stay reference is up to 20 characters.', i using errcode = '22023';
    end if;
    if v_payment not in ('unpaid', 'desk', 'room_charge') then
      raise exception 'Booking %: choose how the guest will pay.', i using errcode = '22023';
    end if;
    if v_payment = 'room_charge' and v_stay = '' then
      raise exception 'Booking %: give the room number or stay reference to charge the room.', i using errcode = '22023';
    end if;
    v_total := v_total + v_guests;
  end loop;
  if v_total > 40 then
    raise exception 'Add up to 40 guests at a time.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  perform private.spa_require_places(p_org, p_location, '{}', p_treatment, p_room, p_starts_at,
    p_starts_at + make_interval(mins => v_minutes), private.spa_turnover(p_org, p_location, p_treatment), v_total);
  for e in select x from jsonb_array_elements(p_bookings) x loop
    v_guests := (e ->> 'guests')::integer;
    v_result := v_result || public.spa_book_booking(p_org, p_location, jsonb_build_object(
      'guest_name', e ->> 'guest_name', 'guest_stay_ref', e ->> 'guest_stay_ref',
      'payment', coalesce(e ->> 'payment', 'unpaid'),
      'lines', (select jsonb_agg(jsonb_build_object('treatment_id', p_treatment, 'room_id', p_room, 'starts_at', p_starts_at,
                  'guest_label', case when v_guests > 1 then 'Guest ' || g end) order by g)
                from generate_series(1, v_guests) g)));
  end loop;
  return v_result;
end;
$$;
revoke all on function public.spa_book_many(uuid, uuid, uuid, uuid, timestamptz, jsonb) from public, anon;
grant execute on function public.spa_book_many(uuid, uuid, uuid, uuid, timestamptz, jsonb) to authenticated;
