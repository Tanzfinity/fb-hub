-- Spa booking Phase 1, Task 3: packages and multi-line bookings.
--  * spa_save_package: spa.manage; items are single-guest treatments at the same property.
--  * spa_book_booking: one booking over several lines (guests, treatments, couples, a package); every line
--    passes the slot rule or nothing is written. With more than one line, errors say which line.
--  * spa_set_booking_status: changes every live line of a booking at once.
--  spa_book is unchanged: its row gets a header from the insert trigger.

create or replace function public.spa_save_package(p_org uuid, p_id uuid, p_location uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_location uuid := p_location;
  v_id uuid := p_id;
  v_items uuid[];
  v_name text := btrim(coalesce(p_payload ->> 'name', ''));
  v_price integer;
  v_vat integer := coalesce((p_payload ->> 'vat_rate_bp')::integer, 2000);
begin
  if p_id is not null then
    select p.location_id into v_location from public.spa_packages p where p.id = p_id and p.organisation_id = p_org;
  end if;
  if v_location is null
     or not coalesce(private.spa_can(p_org, v_location, 'spa.manage'), false) then
    raise exception 'You cannot change the spa set-up.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 1 and 80 then
    raise exception 'Give the package a name (up to 80 characters).' using errcode = '22023';
  end if;
  begin
    v_price := (p_payload ->> 'price_pence')::integer;
  exception when others then
    v_price := null;
  end;
  if v_price is null or v_price not between 0 and 10000000 then
    raise exception 'Give the package price.' using errcode = '22023';
  end if;
  if v_vat not between 0 and 10000 then
    raise exception 'The VAT rate is not valid.' using errcode = '22023';
  end if;
  if char_length(coalesce(p_payload ->> 'description', '')) > 500
     or char_length(coalesce(p_payload ->> 'inclusions', '')) > 500 then
    raise exception 'The description and what is included are up to 500 characters each.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_payload -> 'items') is distinct from 'array'
     or jsonb_array_length(p_payload -> 'items') not between 1 and 10 then
    raise exception 'A package has 1 to 10 treatments.' using errcode = '22023';
  end if;
  select array_agg(x::uuid order by o) into v_items
  from jsonb_array_elements_text(p_payload -> 'items') with ordinality e(x, o);
  if exists (select 1 from unnest(v_items) i
             where not exists (select 1 from public.spa_treatments t where t.id = i and t.organisation_id = p_org
                               and t.location_id = v_location and t.archived_at is null and t.guests = 1)) then
    raise exception 'Choose treatments for one guest at this property.' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.spa_packages (organisation_id, location_id, name, description, inclusions, price_pence,
      vat_rate_bp, online)
    values (p_org, v_location, v_name, nullif(btrim(p_payload ->> 'description'), ''),
            nullif(btrim(p_payload ->> 'inclusions'), ''), v_price, v_vat,
            coalesce((p_payload ->> 'online')::boolean, false))
    returning id into v_id;
  else
    update public.spa_packages
    set name = v_name, description = nullif(btrim(p_payload ->> 'description'), ''),
        inclusions = nullif(btrim(p_payload ->> 'inclusions'), ''), price_pence = v_price, vat_rate_bp = v_vat,
        online = coalesce((p_payload ->> 'online')::boolean, online),
        archived_at = case when coalesce((p_payload ->> 'archived')::boolean, false)
                           then coalesce(archived_at, now()) else null end,
        updated_at = now()
    where id = v_id;
    delete from public.spa_package_items where package_id = v_id;
  end if;
  insert into public.spa_package_items (organisation_id, package_id, treatment_id, sort)
  select p_org, v_id, i, (o - 1)::smallint from unnest(v_items) with ordinality u(i, o);
  return v_id;
end;
$$;
revoke all on function public.spa_save_package(uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.spa_save_package(uuid, uuid, uuid, jsonb) to authenticated;

-- One diary line of a booking: snapshot price given by the caller; history event; clash refresh.
create or replace function private.spa_store_line(p_org uuid, p_location uuid, p_booking uuid, p_label text,
  p_treatment uuid, p_therapist uuid, p_room uuid, p_starts timestamptz, p_ends timestamptz, p_guest_name text,
  p_stay_ref text, p_price integer, p_vat integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.spa_appointments (organisation_id, location_id, department_id, booking_id, guest_label,
    treatment_id, therapist_id, room_id, starts_at, ends_at, guest_name, guest_stay_ref, source, created_by,
    turnover_minutes, price_pence, vat_rate_bp)
  values (p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
          p_booking, p_label, p_treatment, p_therapist, p_room, p_starts, p_ends, p_guest_name, p_stay_ref, 'manual',
          (select auth.uid()), private.spa_turnover(p_org, p_location, p_treatment), p_price, p_vat)
  returning id into v_id;
  insert into public.spa_appointment_events (organisation_id, appointment_id, kind, to_value, actor_id)
  values (p_org, v_id, 'created', private.spa_when(p_starts), (select auth.uid()));
  perform private.spa_refresh_clash(p_location, p_starts, p_ends);
  return v_id;
end;
$$;
revoke all on function private.spa_store_line(uuid, uuid, uuid, text, uuid, uuid, uuid, timestamptz, timestamptz,
  text, text, integer, integer) from public;

create or replace function public.spa_book_booking(p_org uuid, p_location uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guest text := btrim(coalesce(p_payload ->> 'guest_name', ''));
  v_email text := nullif(lower(btrim(coalesce(p_payload ->> 'guest_email', ''))), '');
  v_phone text := nullif(btrim(coalesce(p_payload ->> 'guest_phone', '')), '');
  v_stay text := nullif(btrim(coalesce(p_payload ->> 'guest_stay_ref', '')), '');
  v_notes text := nullif(btrim(coalesce(p_payload ->> 'notes', '')), '');
  v_payment text := coalesce(p_payload ->> 'payment', 'unpaid');
  v_source text := coalesce(p_payload ->> 'source', 'desk');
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
begin
  if not coalesce(private.spa_can(p_org, p_location, 'spa.book'), false) then
    raise exception 'You cannot book at this spa.' using errcode = '42501';
  end if;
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
  if v_source not in ('desk', 'phone') then
    raise exception 'That booking source is not allowed here.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_lines) is distinct from 'array' or jsonb_array_length(v_lines) not between 1 and 20 then
    raise exception 'A booking has 1 to 20 treatments.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(v_lines);

  -- Package: each guest's treatments must be the package's; the package price is shared pro rata.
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
    guest_phone, guest_stay_ref, party_size, package_id, notes, payment, created_by)
  values (p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org),
          v_ref, v_source, v_guest, v_email, v_phone, v_stay, least(v_party, 20), v_package, v_notes, v_payment,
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

  return jsonb_build_object('booking_id', v_booking, 'ref', v_ref);
end;
$$;
revoke all on function public.spa_book_booking(uuid, uuid, jsonb) from public, anon;
grant execute on function public.spa_book_booking(uuid, uuid, jsonb) to authenticated;

-- Every live line of a booking at once. 'confirmed' only moves a requested booking on.
create or replace function public.spa_set_booking_status(p_org uuid, p_booking uuid, p_status text)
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
  for r in select a.id from public.spa_appointments a
           where a.booking_id = p_booking and a.status in ('booked', 'checked_in') and a.status <> p_status
           order by a.starts_at, a.id loop
    perform private.spa_apply_status(r.id, p_status, (select auth.uid()));
  end loop;
end;
$$;
revoke all on function public.spa_set_booking_status(uuid, uuid, text) from public, anon;
grant execute on function public.spa_set_booking_status(uuid, uuid, text) to authenticated;
