-- Oakmere showcase demo: spa booking Phase 1 (step 35 of the builder, extended 22/12/2026).
--
-- Redefines private.demo_spa (20261216100900_demo_spa.sql) so the demo spa also shows the booking
-- system. The builder already calls it as step 35, so the builder itself is not changed. Added:
--  * booking set-up before the diary (so today's bookings carry a price and VAT snapshot): 10-minute
--    turnover and 24-month guest retention; opening hours 09:00–20:00 every day; Christmas Day closed;
--    a hot stone set (2) used by the hot stone massage and a facial steamer (1); prices with VAT included
--    at 20%, categories and room kinds; the Rose Suite (a room for two) and a couples massage (two
--    therapists, priced per person); a thermal suite for 8 and a thermal session booked by capacity
--    (no therapist); a "Thermal and massage" package;
--  * after the diary: a £50 gift voucher, a thermal session today paid with it, a couples booking for
--    tomorrow (two guests, two therapists, charged to room 412) and a waitlist guest for a hot stone
--    massage this afternoon, who matches the 16:00 cancellation.
-- Both additions run in their own blocks: if one fails, it is skipped with a warning ("demo spa booking
-- set-up skipped: ..." / "demo spa booking diary skipped: ...") and the v0 spa is built as before.
-- Guest and buyer names are made up; the one email address uses the demo's .test domain. No health
-- details. Nothing here rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_spa(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_domain constant text := '@team.oakmere-demo.test';
  v_login text := p_users ->> 'login';
  v_today date := private.org_today(p_org);
  v_dep uuid;
  v_role uuid;
  v_t1 uuid; v_t2 uuid;          -- therapist memberships
  v_u uuid;
  v_r1 uuid; v_r2 uuid; v_nail uuid;
  v_massage uuid; v_facial uuid; v_hot uuid; v_mani uuid;
  v_conn uuid;
  v_id uuid;
  v_rose uuid; v_thermal uuid; v_couples uuid; v_session uuid; v_stones uuid;
  v_closed date;
  v_code text;
  at_ timestamptz;
  i int := 0;
  p record;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'spa') on conflict do nothing;

  select id into v_dep from public.departments
  where organisation_id = p_org and location_id = p_a and name = 'Spa';
  if v_dep is null then
    insert into public.departments (organisation_id, location_id, name, kind)
    values (p_org, p_a, 'Spa', 'other') returning id into v_dep;
  end if;

  -- Two therapists with today's shifts (09:00–17:30 and 11:00–19:30).
  select id into v_role from public.roles where organisation_id = p_org and key = 'team_member';
  for p in select * from (values ('Isla Fernandes', time '09:00', time '17:30'),
                                 ('Noah Whitfield', time '11:00', time '19:30')) x(full_name, s, e)
  loop
    i := i + 1;
    v_u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                            raw_user_meta_data, created_at, updated_at)
    values (v_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'spa-therapist-' || i || c_domain, now(), '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', p.full_name), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    values (p_org, v_u, v_role) returning id into v_id;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
    values (p_org, v_id, p_a, v_dep, 'Spa Therapist', true);
    insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
    values (v_id, p_org, 'Spa Therapist', 'full_time', v_today - (200 * i));
    insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                               break_minutes, role_label, status, created_by)
    values (p_org, p_a, v_dep, v_id, (v_today + p.s) at time zone 'Europe/London',
            (v_today + p.e) at time zone 'Europe/London', 30, 'Spa Therapist', 'published', v_login::uuid);
    if i = 1 then v_t1 := v_id; else v_t2 := v_id; end if;
  end loop;

  -- Set-up, as the Owner.
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.spa_save_settings(p_org, p_a, v_dep, 10);
  v_r1 := public.spa_save_room(p_org, null, p_a, 'Willow Room', 'treatment', false);
  v_r2 := public.spa_save_room(p_org, null, p_a, 'Birch Room', 'treatment', false);
  v_nail := public.spa_save_room(p_org, null, p_a, 'Nail bar', 'nail_bar', false);
  v_massage := public.spa_save_treatment(p_org, null, p_a, 'Swedish massage', 60, false, 'MAS60', false);
  v_facial := public.spa_save_treatment(p_org, null, p_a, 'Signature facial', 75, true, 'FAC75', false);
  v_hot := public.spa_save_treatment(p_org, null, p_a, 'Hot stone massage', 90, false, null, false);
  v_mani := public.spa_save_treatment(p_org, null, p_a, 'Manicure', 45, false, null, false);

  -- Booking set-up (spa booking Phase 1, 22/12/2026), before the diary so today's bookings take a
  -- price snapshot. Its own block: if it fails, the v0 spa above and below is built without it.
  begin
    perform public.spa_save_booking_settings(p_org, p_a, 10, 24);
    perform public.spa_save_opening_hours(p_org, p_a,
      (select jsonb_agg(jsonb_build_object('weekday', d, 'opens', '09:00', 'closes', '20:00')) from generate_series(1, 7) d));
    -- Christmas Day closed: the next one after tomorrow, so it never lands on a demo booking day.
    v_closed := make_date(extract(year from v_today + 2)::integer, 12, 25);
    if v_closed < v_today + 2 then
      v_closed := make_date(extract(year from v_today + 2)::integer + 1, 12, 25);
    end if;
    perform public.spa_save_closure(p_org, p_a, v_closed, 'Christmas Day');
    v_stones := public.spa_save_equipment(p_org, null, p_a, 'Hot stone set', 2, false);
    perform public.spa_save_equipment(p_org, null, p_a, 'Facial steamer', 1, false);
    perform public.spa_save_treatment_extras(p_org, v_massage, jsonb_build_object('price_pence', 7500,
      'vat_rate_bp', 2000, 'category', 'Massage', 'room_kinds', jsonb_build_array('treatment'),
      'description', 'Full-body massage with light to medium pressure.'));
    perform public.spa_save_treatment_extras(p_org, v_facial, jsonb_build_object('price_pence', 8500,
      'vat_rate_bp', 2000, 'category', 'Facial', 'room_kinds', jsonb_build_array('treatment')));
    perform public.spa_save_treatment_extras(p_org, v_hot, jsonb_build_object('price_pence', 9500,
      'vat_rate_bp', 2000, 'category', 'Massage', 'turnover_minutes', 15, 'room_kinds', jsonb_build_array('treatment'),
      'equipment', jsonb_build_array(jsonb_build_object('equipment_id', v_stones, 'units', 1))));
    perform public.spa_save_treatment_extras(p_org, v_mani, jsonb_build_object('price_pence', 3500,
      'vat_rate_bp', 2000, 'category', 'Hands and feet', 'room_kinds', jsonb_build_array('nail_bar')));
    -- A room for two, and a couples massage: two therapists, priced per person.
    v_rose := public.spa_save_room(p_org, null, p_a, 'Rose Suite', 'treatment', false);
    perform public.spa_save_room_capacity(p_org, v_rose, 2);
    v_couples := public.spa_save_treatment(p_org, null, p_a, 'Couples massage', 60, false, null, false);
    perform public.spa_save_treatment_extras(p_org, v_couples, jsonb_build_object('price_pence', 8000,
      'vat_rate_bp', 2000, 'category', 'Massage', 'guests', 2, 'room_kinds', jsonb_build_array('treatment'),
      'description', 'Side-by-side massage for two guests. The price is per person.'));
    -- A thermal suite booked by capacity: no therapist, one place per guest.
    v_thermal := public.spa_save_room(p_org, null, p_a, 'Thermal suite', 'thermal', false);
    perform public.spa_save_room_capacity(p_org, v_thermal, 8);
    v_session := public.spa_save_treatment(p_org, null, p_a, 'Thermal suite session', 120, false, null, false);
    perform public.spa_save_treatment_extras(p_org, v_session, jsonb_build_object('price_pence', 3500,
      'vat_rate_bp', 2000, 'category', 'Thermal', 'turnover_minutes', 0, 'needs_therapist', false,
      'room_kinds', jsonb_build_array('thermal')));
    perform public.spa_save_package(p_org, null, p_a, jsonb_build_object('name', 'Thermal and massage',
      'price_pence', 9500, 'vat_rate_bp', 2000,
      'description', 'Two hours in the thermal suite and a Swedish massage.',
      'inclusions', 'Robe and slippers, herbal tea in the relaxation room.',
      'items', jsonb_build_array(v_session, v_massage)));
  exception when others then
    raise warning 'demo spa booking set-up skipped: %', sqlerrm;
    v_rose := null; v_thermal := null; v_couples := null; v_session := null;
  end;
  perform public.spa_set_therapist_treatments(p_org, v_t1, array_remove(array[v_massage, v_facial, v_hot, v_couples], null));
  perform public.spa_set_therapist_treatments(p_org, v_t2, array_remove(array[v_massage, v_hot, v_mani, v_couples], null));
  perform public.spa_publish_consent_form(p_org, p_a, 'Treatment consent',
    'I have told my therapist about anything that may affect my treatment, and I agree to the treatment described to me. I can stop the treatment at any time.');
  perform public.spa_publish_consult_form(p_org, p_a,
    '[{"id":"q1","text":"Are you pregnant or could you be?","type":"yes_no"},
      {"id":"q2","text":"Do you have any allergies or skin sensitivities?","type":"text"},
      {"id":"q3","text":"Have you had a skin treatment or sunburn in the last two weeks?","type":"yes_no"}]'::jsonb);

  -- Today's diary. Bookings are made now and dated to the build day; statuses earlier in the day
  -- are set as the therapist would have set them.
  for p in select * from (values
      (1, v_t1, v_r1, v_massage, time '09:30', 'Grace Holloway', '214', 'completed', true),
      (2, v_t1, v_r1, v_facial, time '11:00', 'Priya Nair', '108', 'checked_in', true),
      (3, v_t1, v_r1, v_hot, time '14:00', 'Tom Ashworth', 'Day guest', 'booked', false),
      (4, v_t2, v_r2, v_massage, time '11:30', 'Hannah Clarke', '305', 'no_show', false),
      (5, v_t2, v_nail, v_mani, time '13:00', 'Ellie Brooks', '221', 'booked', false),
      (6, v_t2, v_r2, v_hot, time '16:00', 'Marcus Webb', '117', 'cancelled', false),
      (7, v_t2, v_r2, v_massage, time '17:45', 'Sofia Romano', 'Day guest', 'booked', false)
    ) x(n, ther, room, tr, st, guest, stay, status, consent)
  loop
    at_ := (v_today + p.st) at time zone 'Europe/London';
    v_id := public.spa_book(p_org, p_a, p.tr, p.ther, p.room, at_, p.guest, p.stay);
    if p.consent then
      perform public.spa_record_consent(p_org, v_id, true);
    end if;
    if p.status <> 'booked' then
      if p.status = 'completed' then
        perform public.spa_set_status(p_org, v_id, 'checked_in');
      end if;
      perform public.spa_set_status(p_org, v_id, p.status);
    end if;
  end loop;

  -- The practice booking system: one booking in the Willow Room at 14:30 (a clash with the hot
  -- stone massage) and one with a code Taventra does not know.
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (p_org, p_a, 'mock_spa_booking', 'spa_booking', 'active') returning id into v_conn;
  perform public.spa_import(p_org, v_conn, p_a, jsonb_build_array(
    jsonb_build_object('externalId', 'DEMO-SPA-1', 'date', v_today::text, 'start', '14:30', 'minutes', 60,
                       'treatmentCode', 'MAS60', 'status', 'booked', 'roomRef', 'Willow Room'),
    jsonb_build_object('externalId', 'DEMO-SPA-2', 'date', v_today::text, 'start', '15:30', 'minutes', 30,
                       'treatmentCode', 'SCALP30', 'status', 'booked')));

  -- Spa booking Phase 1 (22/12/2026): a gift voucher, a thermal session paid with it, a couples
  -- booking for tomorrow charged to the room, and a waitlist guest who matches the cancelled hot stone
  -- massage at 16:00 (the Action Centre shows the match while that slot is still ahead). Its own block.
  if v_couples is not null then
    begin
      v_code := public.spa_issue_voucher(p_org, jsonb_build_object('location_id', p_a, 'kind', 'value',
        'value_pence', 5000, 'purpose', 'multi', 'expires_on', (v_today + 365)::text,
        'buyer_name', 'Daniel Hart')) ->> 'code';
      perform public.spa_book_booking(p_org, p_a, jsonb_build_object('guest_name', 'Amelia Hart',
        'guest_stay_ref', 'Day guest', 'payment', 'desk', 'source', 'desk', 'voucher_code', v_code,
        'lines', jsonb_build_array(jsonb_build_object('treatment_id', v_session, 'room_id', v_thermal,
          'starts_at', (v_today + time '10:00') at time zone 'Europe/London'))));
      perform public.spa_book_booking(p_org, p_a, jsonb_build_object('guest_name', 'Olivia Carter',
        'guest_email', 'olivia.carter@guests.oakmere-demo.test', 'guest_stay_ref', '412', 'payment', 'room_charge',
        'source', 'phone', 'notes', 'Anniversary: two glasses of water in the room, please.',
        'lines', jsonb_build_array(jsonb_build_object('treatment_id', v_couples, 'room_id', v_rose,
          'therapist_ids', jsonb_build_array(v_t1, v_t2), 'guest_label', 'Olivia Carter',
          'starts_at', (v_today + 1 + time '11:00') at time zone 'Europe/London'))));
      perform public.spa_save_waitlist(p_org, null, p_a, jsonb_build_object('on_date', v_today::text,
        'treatment_id', v_hot, 'earliest', '15:00', 'latest', '18:00', 'guest_name', 'Ruth Okafor',
        'notes', 'Staying in room 209 until Friday.'));
    exception when others then
      raise warning 'demo spa booking diary skipped: %', sqlerrm;
    end;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
end;
$$;
revoke all on function private.demo_spa(uuid, uuid, jsonb) from public, anon, authenticated;
