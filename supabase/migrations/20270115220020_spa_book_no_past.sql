-- Spa: a new booking cannot start in the past (29/12/2026). Free times no longer offer it; this is the rule behind them,
-- for typed times too. Online requests already need a time from now on (spa_public_request).
-- spa_book_many saves through spa_book_booking. Undo: docs/rollback/2026-12-29-spa-past-times.sql.

-- Refuses a start that has passed. Staff can still record a guest who has just started: up to an hour back.
-- The showcase demo is built with bookings from earlier the same day: only its builder sets taventra.demo_build,
-- for its own transaction (nobody signed in can set it).
create function private.spa_require_start(p_starts timestamptz)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_starts < now() - interval '1 hour' and coalesce(current_setting('taventra.demo_build', true), '') <> 'on' then
    raise exception 'That time has passed. Choose a time from now on, or up to an hour ago for a guest who has already started.'
      using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.spa_require_start(timestamptz) from public, anon, authenticated;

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
  perform private.spa_require_start(p_starts_at);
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
declare
  v_made jsonb;
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  if coalesce(p_payload ->> 'source', 'desk') not in ('desk', 'phone') then
    raise exception 'That booking source is not allowed here.' using errcode = '22023';
  end if;
  v_made := private.spa_book_core(p_org, p_location, p_payload, coalesce(p_payload ->> 'source', 'desk'), 'confirmed');
  -- after the booking's own checks, so their words come first; a refusal undoes the booking
  perform private.spa_require_start(min(a.starts_at)) from public.spa_appointments a
  where a.booking_id = (v_made ->> 'booking_id')::uuid;
  return v_made;
end;
$function$;

CREATE OR REPLACE FUNCTION private.demo_spa(p_org uuid, p_a uuid, p_users jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform set_config('taventra.demo_build', 'on', true);
  perform private.demo_spa_diary(p_org, p_a, p_users);
  perform set_config('taventra.demo_build', '', true);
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
