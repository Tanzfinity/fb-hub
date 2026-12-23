-- Taventra Hub · Spa online booking 3/6: booking requests from guests.
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-booking.md. Tests: supabase/tests/spa_online_test.sql (O10–O14).
--  * private.spa_book_core: the booking code staff use, taken out of public.spa_book_booking so online requests pass
--    the same slot rule. One change: a package for several guests costs the package price for each guest. The booking
--    panel already showed that total, but the booking was saved at one package price.
--  * private.challenge_spend: the form check (signed, solved, used once) taken out of public.request_access.
--  * public.spa_public_challenge / spa_public_request: what the website form calls.
-- Errors: SP404 not open, SP409 the price changed, SP410 the time has gone, SP429 too many, 22023 not valid.

-- Built from the version in 20261222100500_spa_vouchers.sql.
CREATE OR REPLACE FUNCTION private.spa_book_core(p_org uuid, p_location uuid, p_payload jsonb, p_source text, p_status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_guest text := btrim(coalesce(p_payload ->> 'guest_name', ''));
  v_email text := nullif(lower(btrim(coalesce(p_payload ->> 'guest_email', ''))), '');
  v_phone text := nullif(btrim(coalesce(p_payload ->> 'guest_phone', '')), '');
  v_stay text := nullif(btrim(coalesce(p_payload ->> 'guest_stay_ref', '')), '');
  v_notes text := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  v_payment text := coalesce(p_payload ->> 'payment', 'unpaid');
  v_package uuid := nullif(p_payload ->> 'package_id', '')::uuid;
  v_lines jsonb := p_payload -> 'lines';
  v_count int;
  v_booking uuid;
  v_ref text;
  v_party int;
  v_pkg_price integer; v_pkg_vat integer; v_pkg_items uuid[];
  v_list_total bigint := 0; v_alloc bigint := 0;
  l jsonb; i int := 0;
  v_treat uuid; v_room uuid; v_starts timestamptz; v_ends timestamptz; v_minutes int; v_guests int;
  v_therapists uuid[]; v_th uuid; v_price integer; v_vat integer; v_list integer; v_label text;
  v_msg text; v_state text;
  v_code text := nullif(btrim(coalesce(p_payload ->> 'voucher_code', '')), '');
  v_override boolean := coalesce((p_payload ->> 'voucher_override')::boolean, false);
begin
  if char_length(v_guest) not between 1 and 80 then
    raise exception 'Give the guest''s name (up to 80 characters).' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+$') then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone is not null and char_length(v_phone) not between 5 and 30 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_stay, '')) > 20 then
    raise exception 'The room number or stay reference is up to 20 characters.' using errcode = '22023';
  end if;
  if char_length(coalesce(v_notes, '')) > 500 then
    raise exception 'Notes are up to 500 characters.' using errcode = '22023';
  end if;
  if v_payment not in ('unpaid', 'desk', 'room_charge') then
    raise exception 'Choose how the guest will pay.' using errcode = '22023';
  end if;
  if v_payment = 'room_charge' and v_stay is null then
    raise exception 'Give the room number or stay reference to charge the room.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_lines) is distinct from 'array' or jsonb_array_length(v_lines) not between 1 and 20 then
    raise exception 'A booking has 1 to 20 treatments.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_lines);

  -- Package: each guest's treatments must be the package's; each guest pays the package price, shared pro rata over the lines.
  if v_package is not null then
    select p.price_pence, p.vat_rate_bp into v_pkg_price, v_pkg_vat from public.spa_packages p
    where p.id = v_package and p.organisation_id = p_org and p.location_id = p_location and p.archived_at is null;
    if v_pkg_price is null then
      raise exception 'Choose a package at this property.' using errcode = '22023';
    end if;
    select array_agg(x.treatment_id order by x.treatment_id) into v_pkg_items
    from public.spa_package_items x where x.package_id = v_package;
    if exists (select 1 from (
                 select coalesce(btrim(e ->> 'guest_label'), '') g,
                        array_agg((e ->> 'treatment_id')::uuid order by (e ->> 'treatment_id')::uuid) t
                 from jsonb_array_elements(v_lines) e group by 1) s
               where s.t is distinct from v_pkg_items) then
      raise exception 'Each guest''s treatments must match the package.' using errcode = '22023';
    end if;
    v_pkg_price := v_pkg_price * (select count(distinct coalesce(btrim(e ->> 'guest_label'), ''))
                                  from jsonb_array_elements(v_lines) e)::integer;
    select coalesce(sum(t.price_pence), 0) into v_list_total
    from jsonb_array_elements(v_lines) e join public.spa_treatments t on t.id = (e ->> 'treatment_id')::uuid;
  end if;

  select greatest(count(distinct coalesce(btrim(e ->> 'guest_label'), '')),
                  coalesce(max(t.guests), 1))
  into v_party
  from jsonb_array_elements(v_lines) e left join public.spa_treatments t on t.id = (e ->> 'treatment_id')::uuid;

  perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || p_location::text, 0));
  v_ref := private.spa_new_ref(p_org);
  insert into public.spa_bookings (organisation_id, location_id, department_id, ref, source, guest_name, guest_email,
    guest_phone, guest_stay_ref, party_size, package_id, notes, payment, status, created_by)
  values (p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
          v_ref, p_source, v_guest, v_email, v_phone, v_stay, least(v_party, 20), v_package, v_notes, v_payment, p_status,
          (select auth.uid()))
  returning id into v_booking;

  for l in select e from jsonb_array_elements(v_lines) e loop
    i := i + 1;
    begin
      v_treat := nullif(l ->> 'treatment_id', '')::uuid;
      v_room := nullif(l ->> 'room_id', '')::uuid;
      v_starts := nullif(l ->> 'starts_at', '')::timestamptz;
      v_label := nullif(btrim(coalesce(l ->> 'guest_label', '')), '');
      if char_length(coalesce(v_label, '')) > 40 then
        raise exception 'The guest label is up to 40 characters.' using errcode = '22023';
      end if;
      select t.guests, t.price_pence, t.vat_rate_bp into v_guests, v_list, v_vat
      from public.spa_treatments t where t.id = v_treat and t.organisation_id = p_org and t.location_id = p_location;
      v_guests := coalesce(v_guests, 1);
      if v_guests = 2 then
        if jsonb_typeof(l -> 'therapist_ids') is distinct from 'array' then
          v_therapists := array[nullif(l ->> 'therapist_id', '')::uuid, null];
        else
          select array_agg(nullif(x, '')::uuid order by o) into v_therapists
          from jsonb_array_elements_text(l -> 'therapist_ids') with ordinality e(x, o);
        end if;
        if coalesce(array_length(v_therapists, 1), 0) <> 2 or v_therapists[1] is null or v_therapists[2] is null
           or v_therapists[1] = v_therapists[2] then
          raise exception 'This treatment is for two guests: choose two therapists.' using errcode = '22023';
        end if;
      else
        v_therapists := array[nullif(l ->> 'therapist_id', '')::uuid];
      end if;
      foreach v_th in array v_therapists loop
        v_minutes := private.spa_check_booking_parts(p_org, p_location, v_treat, v_th, v_room);
      end loop;
      if v_starts is null then
        raise exception 'Choose a start time.' using errcode = '22023';
      end if;
      if (select r.capacity from public.spa_rooms r where r.id = v_room) < v_guests then
        raise exception 'This treatment is for two guests: choose a room for two.' using errcode = '22023';
      end if;
      v_ends := v_starts + make_interval(mins => v_minutes);
      if v_package is not null then
        if i = v_count then
          v_price := v_pkg_price - v_alloc;
        elsif v_list_total > 0 then
          v_price := floor(v_pkg_price::numeric * coalesce(v_list, 0) / v_list_total);
        else
          v_price := floor(v_pkg_price::numeric / v_count);
        end if;
        v_alloc := v_alloc + v_price;
        v_vat := v_pkg_vat;
      else
        v_price := v_list;
      end if;
      -- Couples: two rows, one per therapist, each at the per-person price; the second is checked with the first
      -- already in the room.
      foreach v_th in array v_therapists loop
        perform private.spa_require_slot(p_org, p_location, '{}', v_treat, v_th, v_room, v_starts, v_ends,
          private.spa_turnover(p_org, p_location, v_treat));
        perform private.spa_store_line(p_org, p_location, v_booking,
          case when v_guests = 2 and v_th = v_therapists[2] then coalesce(v_label, v_guest) || ' (2)' else v_label end,
          v_treat, v_th, v_room, v_starts, v_ends, v_guest, v_stay,
          case when v_package is not null and v_guests = 2 and v_th = v_therapists[2] then 0 else v_price end,
          v_vat);
      end loop;
    exception when others then
      get stacked diagnostics v_msg = message_text, v_state = returned_sqlstate;
      if v_count > 1 then
        v_msg := 'Line ' || i || ': ' || v_msg;
      end if;
      raise exception using message = v_msg, errcode = v_state;
    end;
  end loop;

  if v_code is not null then
    perform private.spa_redeem_voucher(p_org, p_location, v_booking, v_code, v_override);
  end if;
  return jsonb_build_object('booking_id', v_booking, 'ref', v_ref);
end;
$function$;
revoke all on function private.spa_book_core(uuid, uuid, jsonb, text, text) from public, anon, authenticated;

create or replace function public.spa_book_booking(p_org uuid, p_location uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
  if coalesce(p_payload ->> 'source', 'desk') not in ('desk', 'phone') then
    raise exception 'That booking source is not allowed here.' using errcode = '22023';
  end if;
  return private.spa_book_core(p_org, p_location, p_payload, coalesce(p_payload ->> 'source', 'desk'), 'confirmed');
end;
$$;

create function private.challenge_spend(p_challenge text, p_signature text, p_solution text, p_bits integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(coalesce(p_challenge, ''), '.');
  v_issued timestamptz;
  v_hash text;
begin
  -- The challenge: well formed, signed by us, 3 seconds to 2 hours old, solved, unused.
  if array_length(v_parts, 1) is distinct from 3 or v_parts[1] <> 'v1'
     or v_parts[2] !~ '^[0-9]{9,11}$' or v_parts[3] !~ '^[0-9a-f]{32}$'
     or coalesce(p_solution, '') !~ '^[0-9]{1,12}$'
     or coalesce(p_signature, '') <> private.access_challenge_sign(p_challenge) then
    raise exception 'The form check did not pass.' using errcode = '22023';
  end if;
  v_issued := to_timestamp(v_parts[2]::bigint);
  if v_issued > now() - interval '3 seconds' or v_issued < now() - interval '2 hours'
     or not private.access_challenge_solved(p_challenge, p_solution, p_bits) then
    raise exception 'The form check did not pass.' using errcode = '22023';
  end if;
  delete from private.access_challenge_uses where used_at < now() - interval '3 hours';
  v_hash := encode(extensions.digest(p_challenge, 'sha256'), 'hex');
  insert into private.access_challenge_uses (challenge_hash) values (v_hash)
  on conflict do nothing;
  if not found then
    raise exception 'The form check did not pass.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.challenge_spend(text, text, text, integer) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.request_access(p_business_name text, p_contact_name text, p_email text, p_phone text, p_message text, p_challenge text, p_signature text, p_solution text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits());
  if (select count(*) from public.access_requests where created_at > now() - interval '1 day') >= 100
     or (select count(*) from public.access_requests
         where email = lower(btrim(p_email))::extensions.citext and created_at > now() - interval '1 day') >= 3 then
    raise exception 'We have already received your request. We will be in touch.' using errcode = 'P0001';
  end if;
  insert into public.access_requests (business_name, contact_name, email, phone, message)
  values (btrim(p_business_name), btrim(p_contact_name), lower(btrim(p_email)),
          nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_message, '')), ''));
end;
$function$;

-- One bit harder than Request access, so about twice the work: under a second or two on a phone.
create function public.spa_public_challenge()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.access_challenge() || jsonb_build_object('bits', private.access_challenge_bits() + 1);
$$;
revoke all on function public.spa_public_challenge() from public;
grant execute on function public.spa_public_challenge() to anon, authenticated;

create unique index spa_bookings_cancel_token_idx on public.spa_bookings (cancel_token_hash) where cancel_token_hash is not null;
create index spa_bookings_online_idx on public.spa_bookings (location_id, created_at) where source = 'online';

-- True when a spa takes no more online bookings for now: the day's limit, or 20 requests nobody has answered.
-- Cancelled and declined bookings do not use up the day, but the four-times ceiling counts every one.
create function private.spa_online_full(p_location uuid, p_limit integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) filter (where b.status <> 'cancelled' and b.created_at > now() - interval '1 day') >= p_limit
      or count(*) filter (where b.created_at > now() - interval '1 day') >= p_limit * 4
      or count(*) filter (where b.status = 'requested' and exists (
           select 1 from public.spa_appointments a where a.booking_id = b.id and a.starts_at > now())) >= 20
  from public.spa_bookings b
  where b.location_id = p_location and b.source = 'online'
    and (b.created_at > now() - interval '1 day' or b.status = 'requested');
$$;
revoke all on function private.spa_online_full(uuid, integer) from public, anon, authenticated;

create function public.spa_public_request(p_slug text, p_payload jsonb, p_challenge text, p_signature text, p_solution text)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  s public.spa_settings;
  it record;
  v_key text := p_payload ->> 'key';
  v_party integer;
  v_starts timestamptz;
  v_total integer;
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_email text := lower(btrim(coalesce(p_payload ->> 'email', '')));
  v_phone text := btrim(coalesce(p_payload ->> 'phone', ''));
  v_today date := (now() at time zone 'Europe/London')::date;
  v_lines jsonb;
  v_made jsonb;
  v_status text;
  v_token text := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
begin
  select x.* into s from public.spa_settings x join private.spa_online_location(p_slug) l on l.location_id = x.location_id;
  if s.location_id is null then
    raise exception 'Online booking is not open.' using errcode = 'SP404';
  end if;
  begin
    v_party := (p_payload ->> 'party')::integer;
    v_starts := (p_payload ->> 'starts_at')::timestamptz;
    v_total := (p_payload ->> 'total_pence')::integer;
  exception when data_exception then
    raise exception 'Choose a treatment, a time and a number of guests.' using errcode = '22023';
  end;
  if v_party is null or v_starts is null or v_total is null then
    raise exception 'Choose a treatment, a time and a number of guests.' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]' then
    raise exception 'Give your name (up to 80 characters).' using errcode = '22023';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'The email address does not look right.' using errcode = '22023';
  end if;
  if v_phone !~ '^[0-9+() ]{5,30}$' or char_length(regexp_replace(v_phone, '\D', '', 'g')) < 7 then
    raise exception 'The phone number does not look right.' using errcode = '22023';
  end if;
  perform private.challenge_spend(p_challenge, p_signature, p_solution, private.access_challenge_bits() + 1);

  -- From here a refusal is an answer, {"error": code}, and not an error: an error would undo the spent form check too,
  -- and one solved check could then be sent again and again.
  begin
    -- counted before the wait as well, so a flood of refused requests does not hold up the diary
    if private.spa_online_full(s.location_id, s.online_daily_limit) then
      raise exception 'The spa cannot take more online bookings just now.' using errcode = 'SP429';
    end if;
    -- one booking at a time for this spa, staff and guests alike
    begin
      perform pg_advisory_xact_lock(hashtextextended('spa_diary:' || s.location_id::text, 0));
    exception when lock_not_available then
      raise exception 'The spa is busy just now.' using errcode = 'SP429';
    end;
    if private.spa_online_full(s.location_id, s.online_daily_limit) then
      raise exception 'The spa cannot take more online bookings just now.' using errcode = 'SP429';
    end if;

    it := private.spa_online_item(s.organisation_id, s.location_id, v_key);
    if it.treatment_ids is null or v_party not between it.party_min and it.party_max then
      raise exception 'Choose something this spa offers online.' using errcode = '22023';
    end if;
    if it.price_pence * v_party <> v_total then
      raise exception 'The price has changed.' using errcode = 'SP409';
    end if;
    if v_starts < now() + make_interval(hours => s.online_min_notice_hours)
       or (v_starts at time zone 'Europe/London')::date > v_today + s.online_days_ahead
       or extract(epoch from v_starts)::bigint % 900 <> 0
       or not exists (select 1 from public.spa_opening_hours h where h.location_id = s.location_id) then
      raise exception 'That time has gone.' using errcode = 'SP410';
    end if;
    v_lines := private.spa_online_allot(s.organisation_id, s.location_id, v_key, v_party, v_starts);
    if v_lines is null then
      raise exception 'That time has gone.' using errcode = 'SP410';
    end if;
    -- last, so that a price or time made to fail never tells whether an address has bookings here
    if (select count(*) from public.spa_bookings b where b.location_id = s.location_id and b.source = 'online'
          and b.created_at > now() - interval '1 day' and b.guest_email = v_email) >= 3 then
      raise exception 'The spa cannot take more online bookings just now.' using errcode = 'SP429';
    end if;

    v_status := case when s.online_auto_confirm then 'confirmed' else 'requested' end;
    -- only what is listed here is passed on: anything else in the form is dropped
    v_made := private.spa_book_core(s.organisation_id, s.location_id, jsonb_build_object('guest_name', v_name,
      'guest_email', v_email, 'guest_phone', v_phone, 'payment', 'unpaid', 'lines', v_lines,
      'package_id', case when v_key like 'p:%' then substr(v_key, 3) end), 'online', v_status);
    update public.spa_bookings set cancel_token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex')
    where id = (v_made ->> 'booking_id')::uuid;
    -- the time is no longer free: the next visitor's list is worked out afresh
    delete from private.spa_public_slots c where c.location_id = s.location_id
      and c.on_date = (v_starts at time zone 'Europe/London')::date;
  exception when sqlstate 'SP409' or sqlstate 'SP410' or sqlstate 'SP429' or sqlstate '22023' then
    return jsonb_build_object('error', sqlstate);
  end;
  return jsonb_build_object('ref', v_made ->> 'ref', 'status', v_status, 'token', v_token);
end;
$$;
revoke all on function public.spa_public_request(text, jsonb, text, text, text) from public;
grant execute on function public.spa_public_request(text, jsonb, text, text, text) to anon, authenticated;
