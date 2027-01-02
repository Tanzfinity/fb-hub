-- Taventra Hub · Spa booking system Phase 1 tests (21/12/2026).
-- Plan: docs/superpowers/plans/2026-12-21-spa-booking.md. Design: docs/superpowers/specs/2026-12-21-spa-booking-design.md.
-- Task 1 (P1–P6): set-up tables (opening hours, closures, equipment, treatment prices and extras, room capacity).
-- Task 3 (B1–B8): booking header, multi-guest, couples, packages, price snapshots, header totals.
-- Task 2 (S1–S10): the slot rule (turnover, capacity, equipment, hours, closures, room kinds, thermal sessions), availability.
-- Task 4 (V1–V6) vouchers; Task 5 (W1–W4) waitlist and posting; Task 6 (G1–G4) guest data retention, export, erase;
-- Task 7 (R1–R3) the summary figures.
-- V7 (review fix): a treatment voucher on a couples package booking pays for the priced line.
-- Self-rolling-back. success → "SPA BOOKING TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- Every booking is at least two weeks ahead on whatever day this runs: whole weeks of 52, so the
  -- weekdays and the clock change stay where the tests need them.
  later int := 364 * greatest(0, ceil((current_date + 14 - date '2027-03-01') / 364.0)::int);
  v_guess text;
  -- uo: owner; um: manager (spa.book, not spa.manage); ut: therapist in Spa; uk: Kitchen member; ub: other business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ut2 uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; dep_spa uuid; dep_kit uuid;
  mm uuid; mt uuid; mk uuid; mt2 uuid;
  room1 uuid; room2 uuid; room_c uuid; room_th uuid; tr1 uuid; tr2 uuid; tr_c uuid; tr_th uuid; eq1 uuid;
  eq2 uuid; ap uuid; d date := date '2027-03-01' + later; d2 date := date '2027-03-02' + later;
  d3 date := date '2027-03-03' + later; d4 date := date '2027-03-04' + later; pkg uuid; bk uuid; ref text;
  c_k text := json_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'aal', 'aal1')::text;
  vo1 uuid; vo2 uuid; vo3 uuid; code1 text; code2 text; code3 text; bk2 uuid; bk3 uuid; bk4 uuid;
  wl uuid; bk5 uuid; bkr uuid; wl_old uuid; wl_new uuid; pt date := date '2027-05-30' + later; rd date := date '2027-07-05' + later; bkx uuid;
  n int; ok boolean; npass int := 0; s text; j jsonb; tbl text;
  -- review fixes (22/12/2026)
  uv uuid := gen_random_uuid(); mv uuid; role_v uuid; c_v text; loc3 uuid; room_i2 uuid; eq3 uuid; ap2 uuid;
  vo4 uuid; code4 text; vo5 uuid; code5 text; vo6 uuid; code6 text; bk6 uuid; bk7 uuid; bk8 uuid; wl2 uuid;
  d5 date := date '2027-04-05' + later; d6 date := date '2027-04-06' + later; d7 date := date '2027-04-07' + later;
  rd2 date := date '2027-07-12' + later;
  pkg_c uuid; bkc uuid; i int; nfail int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  -- expects a statement to fail with a given SQLSTATE; runs as the current role
  create function pg_temp.fails(p_sql text, p_code text) returns boolean language plpgsql as $f$
  begin
    execute p_sql;
    return false;
  exception when others then
    return sqlstate = p_code;
  end $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spab-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, uk, ub, ut2]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Spa Book A', 'spab-a-' || sfx, '{hotel}', 'Spa Book Hotel A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Book B', 'spab-b-' || sfx, '{hotel}', 'Spa Book Hotel B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.locations (organisation_id, name) values (org_a, 'Spa Book Lodge') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'spa' from unnest(array[org_a, org_b]) o on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Spa', 'other') returning id into dep_spa;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dep_kit;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (ut, 'team_member'), (uk, 'team_member'), (ut2, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mt2 from public.memberships where organisation_id = org_a and user_id = ut2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mt, loc, dep_spa), (org_a, mk, loc, dep_kit), (org_a, mt2, loc, dep_spa);

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_settings(org_a, loc, dep_spa, 10);
  room1 := public.spa_save_room(org_a, null, loc, 'Room 1', 'treatment', false);
  room2 := public.spa_save_room(org_a, null, loc, 'Room 2', 'treatment', false);
  room_c := public.spa_save_room(org_a, null, loc, 'Couples suite', 'treatment', false);
  room_th := public.spa_save_room(org_a, null, loc, 'Thermal suite', 'thermal', false);
  tr1 := public.spa_save_treatment(org_a, null, loc, 'Swedish massage', 60, false, null, false);
  tr2 := public.spa_save_treatment(org_a, null, loc, 'Facial', 30, false, null, false);
  tr_c := public.spa_save_treatment(org_a, null, loc, 'Couples massage', 60, false, null, false);
  tr_th := public.spa_save_treatment(org_a, null, loc, 'Thermal journey', 120, false, null, false);
  perform public.spa_set_therapist_treatments(org_a, mt, array[tr1, tr2, tr_c]);
  perform public.spa_set_therapist_treatments(org_a, mt2, array[tr1, tr2, tr_c]);
  reset role;

  -- P4 Opening hours: split days save; overlap and backwards hours refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_opening_hours(org_a, loc,
    '[{"weekday":1,"opens":"09:00","closes":"13:00"},{"weekday":1,"opens":"14:00","closes":"20:00"}]');
  select count(*) into n from public.spa_opening_hours where location_id = loc and weekday = 1;
  if n <> 2 then raise exception 'SPA BOOKING TEST FAILED: P4 split day not saved (%)', n; end if;
  if not pg_temp.fails(format($s$select public.spa_save_opening_hours(%L, %L,
       '[{"weekday":1,"opens":"09:00","closes":"13:00"},{"weekday":1,"opens":"12:00","closes":"15:00"}]')$s$, org_a, loc), '22023')
  then raise exception 'SPA BOOKING TEST FAILED: P4 overlapping hours accepted'; end if;
  if not pg_temp.fails(format($s$select public.spa_save_opening_hours(%L, %L,
       '[{"weekday":2,"opens":"10:00","closes":"09:00"}]')$s$, org_a, loc), '22023')
  then raise exception 'SPA BOOKING TEST FAILED: P4 backwards hours accepted'; end if;
  select count(*) into n from public.spa_opening_hours where location_id = loc;
  if n <> 2 then raise exception 'SPA BOOKING TEST FAILED: P4 refused save changed rows (%)', n; end if;
  perform public.spa_save_closure(org_a, loc, date '2026-12-25', 'Christmas Day');
  if not exists (select 1 from public.spa_closures where location_id = loc and on_date = date '2026-12-25') then
    raise exception 'SPA BOOKING TEST FAILED: P4 closure not saved';
  end if;
  reset role;
  npass := npass + 1;

  -- P5 Treatment extras: price, VAT, couples, equipment; bad combinations refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  eq1 := public.spa_save_equipment(org_a, null, loc, 'Hot stone heater', 1, false);
  perform public.spa_save_treatment_extras(org_a, tr_c, jsonb_build_object('price_pence', 7500, 'vat_rate_bp', 2000,
    'guests', 2, 'category', 'Massage', 'equipment', jsonb_build_array(jsonb_build_object('equipment_id', eq1, 'units', 2))));
  select jsonb_build_object('p', price_pence, 'v', vat_rate_bp, 'g', guests, 'c', category) into j
  from public.spa_treatments where id = tr_c;
  if j <> '{"p":7500,"v":2000,"g":2,"c":"Massage"}'::jsonb then raise exception 'SPA BOOKING TEST FAILED: P5 extras %', j; end if;
  select units into n from public.spa_treatment_equipment where treatment_id = tr_c and equipment_id = eq1;
  if n is distinct from 2 then raise exception 'SPA BOOKING TEST FAILED: P5 equipment units %', n; end if;
  if not pg_temp.fails(format($s$select public.spa_save_treatment_extras(%L, %L, '{"guests":2,"needs_therapist":false}')$s$,
       org_a, tr_th), '22023') then raise exception 'SPA BOOKING TEST FAILED: P5 couples without therapist accepted'; end if;
  if not pg_temp.fails(format($s$select public.spa_save_treatment_extras(%L, %L, '{"price_pence":-1}')$s$, org_a, tr1), '22023')
  then raise exception 'SPA BOOKING TEST FAILED: P5 negative price accepted'; end if;
  perform public.spa_save_treatment_extras(org_a, tr_th, '{"needs_therapist":false,"room_kinds":["thermal"],"price_pence":4500}');
  if (select needs_therapist from public.spa_treatments where id = tr_th) then
    raise exception 'SPA BOOKING TEST FAILED: P5 thermal needs therapist';
  end if;
  reset role;
  npass := npass + 1;

  -- P6 Room capacity 1–20
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_save_room_capacity(%L, %L, 0)', org_a, room_c), '22023')
     or not pg_temp.fails(format('select public.spa_save_room_capacity(%L, %L, 21)', org_a, room_c), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: P6 capacity out of range accepted';
  end if;
  perform public.spa_save_room_capacity(org_a, room_c, 2);
  perform public.spa_save_room_capacity(org_a, room_th, 4);
  if (select capacity from public.spa_rooms where id = room_c) <> 2 then
    raise exception 'SPA BOOKING TEST FAILED: P6 capacity not saved';
  end if;
  perform public.spa_save_booking_settings(org_a, loc, 0, 24);
  reset role;
  npass := npass + 1;

  -- P2 Role limits: book-only members cannot change set-up
  foreach s in array array[c_m, c_t] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    if not pg_temp.fails(format($s$select public.spa_save_opening_hours(%L, %L, '[]')$s$, org_a, loc), '42501')
       or not pg_temp.fails(format('select public.spa_save_equipment(%L, null, %L, %L, 1, false)', org_a, loc, 'Towel warmer'), '42501')
       or not pg_temp.fails(format($s$select public.spa_save_treatment_extras(%L, %L, '{"price_pence":1}')$s$, org_a, tr1), '42501')
       or not pg_temp.fails(format('select public.spa_save_room_capacity(%L, %L, 3)', org_a, room1), '42501') then
      raise exception 'SPA BOOKING TEST FAILED: P2 book-only member changed set-up';
    end if;
    reset role;
  end loop;
  -- the therapist can still read the set-up
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.spa_opening_hours where location_id = loc;
  if n <> 2 then raise exception 'SPA BOOKING TEST FAILED: P2 therapist cannot read hours (%)', n; end if;
  reset role;
  npass := npass + 1;

  -- P1 Other business: sees nothing, changes nothing
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.spa_opening_hours) + (select count(*) from public.spa_closures)
       + (select count(*) from public.spa_equipment) + (select count(*) from public.spa_treatment_equipment) into n;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: P1 other business sees % rows', n; end if;
  if not pg_temp.fails(format($s$select public.spa_save_opening_hours(%L, %L, '[]')$s$, org_a, loc), '42501')
     or not pg_temp.fails(format($s$select public.spa_save_treatment_extras(%L, %L, '{"price_pence":1}')$s$, org_a, tr1), '42501')
     or not pg_temp.fails(format('select public.spa_save_equipment(%L, %L, %L, %L, 5, false)', org_a, eq1, loc, 'X'), '42501')
     or not pg_temp.fails(format('select public.spa_save_room_capacity(%L, %L, 3)', org_a, room1), '42501')
     or not pg_temp.fails(format('select public.spa_save_closure(%L, %L, %L, null)', org_a, loc, '2027-01-01'), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: P1 other business changed set-up';
  end if;
  reset role;
  npass := npass + 1;

  -- P3 anon has nothing; signed-in users cannot write directly
  foreach tbl in array array['spa_opening_hours', 'spa_closures', 'spa_equipment', 'spa_treatment_equipment'] loop
    if has_table_privilege('anon', 'public.' || tbl, 'select')
       or has_table_privilege('authenticated', 'public.' || tbl, 'insert')
       or has_table_privilege('authenticated', 'public.' || tbl, 'update')
       or has_table_privilege('authenticated', 'public.' || tbl, 'delete')
       or not has_table_privilege('authenticated', 'public.' || tbl, 'select') then
      raise exception 'SPA BOOKING TEST FAILED: P3 grants on %', tbl;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.spa_save_opening_hours(uuid, uuid, jsonb)', 'execute') then
    raise exception 'SPA BOOKING TEST FAILED: P3 anon can run set-up functions';
  end if;
  npass := npass + 1;

  -- Task 2 fixtures: no hours, no closure, turnover 0
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_opening_hours(org_a, loc, '[]');
  perform public.spa_delete_closure(org_a, (select id from public.spa_closures where location_id = loc and on_date = date '2026-12-25'));
  perform public.spa_save_booking_settings(org_a, loc, 0, 24);
  reset role;

  -- S1 No hours, equipment or shifts: books as v0 did (early morning fine; same therapist overlap refused)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ap := public.spa_book(org_a, loc, tr1, mt, room1, (d + time '06:00') at time zone 'Europe/London', 'Early guest', null);
  if ap is null then raise exception 'SPA BOOKING TEST FAILED: S1 early booking refused'; end if;
  if not pg_temp.fails(format('select public.spa_book(%L, %L, %L, %L, %L, %L, %L, null)', org_a, loc, tr1, mt, room2,
       (d + time '06:30') at time zone 'Europe/London', 'Clash'), '23P01') then
    raise exception 'SPA BOOKING TEST FAILED: S1 therapist overlap accepted';
  end if;
  reset role;
  npass := npass + 1;

  -- S2 Turnover: the room and therapist stay busy until end + turnover
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_booking_settings(org_a, loc, 15, 24);
  ap := public.spa_book(org_a, loc, tr2, mt2, room2, (d + time '08:00') at time zone 'Europe/London', 'Facial guest', null);
  perform public.spa_save_booking_settings(org_a, loc, 0, 24);
  reset role;
  if (select turnover_minutes from public.spa_appointments where id = ap) is distinct from 15 then
    raise exception 'SPA BOOKING TEST FAILED: S2 turnover not kept on the appointment';
  end if;
  s := private.spa_slot_problem(org_a, loc, '{}', tr2, mt, room2, (d + time '08:30') at time zone 'Europe/London',
         (d + time '09:00') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'room_full' then raise exception 'SPA BOOKING TEST FAILED: S2 room during turnover: %', s; end if;
  s := private.spa_slot_problem(org_a, loc, '{}', tr2, mt2, room1, (d + time '08:30') at time zone 'Europe/London',
         (d + time '09:00') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'therapist_busy' then raise exception 'SPA BOOKING TEST FAILED: S2 therapist during turnover: %', s; end if;
  s := private.spa_slot_problem(org_a, loc, '{}', tr2, mt, room2, (d + time '08:45') at time zone 'Europe/London',
         (d + time '09:15') at time zone 'Europe/London', 0, 1);
  if s is not null then raise exception 'SPA BOOKING TEST FAILED: S2 after turnover: %', s; end if;
  npass := npass + 1;

  -- S3 A capacity-2 room takes two guests at once, not three
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_book(org_a, loc, tr1, mt, room_c, (d + time '10:00') at time zone 'Europe/London', 'Guest A', null);
  perform public.spa_book(org_a, loc, tr1, mt2, room_c, (d + time '10:00') at time zone 'Europe/London', 'Guest B', null);
  reset role;
  s := private.spa_slot_problem(org_a, loc, '{}', tr1, null, room_c, (d + time '10:30') at time zone 'Europe/London',
         (d + time '11:30') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'room_full' then raise exception 'SPA BOOKING TEST FAILED: S3 third guest: %', s; end if;
  npass := npass + 1;

  -- S4 Equipment: one steamer shared by two treatments in different rooms
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  eq2 := public.spa_save_equipment(org_a, null, loc, 'Steamer', 1, false);
  perform public.spa_save_treatment_extras(org_a, tr1, jsonb_build_object('equipment', jsonb_build_array(jsonb_build_object('equipment_id', eq2, 'units', 1))));
  perform public.spa_save_treatment_extras(org_a, tr2, jsonb_build_object('equipment', jsonb_build_array(jsonb_build_object('equipment_id', eq2, 'units', 1))));
  perform public.spa_book(org_a, loc, tr2, mt, room1, (d + time '13:00') at time zone 'Europe/London', 'Steam guest', null);
  reset role;
  s := private.spa_slot_problem(org_a, loc, '{}', tr1, mt2, room2, (d + time '13:00') at time zone 'Europe/London',
         (d + time '14:00') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'equipment_short' then raise exception 'SPA BOOKING TEST FAILED: S4 equipment: %', s; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_treatment_extras(org_a, tr1, '{"equipment":[]}');
  perform public.spa_save_treatment_extras(org_a, tr2, '{"equipment":[]}');
  reset role;
  npass := npass + 1;

  -- S5 Opening hours (split day) and closures
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_opening_hours(org_a, loc,
    '[{"weekday":1,"opens":"09:00","closes":"13:00"},{"weekday":1,"opens":"14:00","closes":"20:00"}]');
  reset role;
  s := private.spa_slot_problem(org_a, loc, '{}', tr1, null, room2, (d + time '12:30') at time zone 'Europe/London',
         (d + time '13:30') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'closed' then raise exception 'SPA BOOKING TEST FAILED: S5 lunch closure: %', s; end if;
  s := private.spa_slot_problem(org_a, loc, '{}', tr1, null, room2, (d + time '14:00') at time zone 'Europe/London',
         (d + time '15:00') at time zone 'Europe/London', 0, 1);
  if s is not null then raise exception 'SPA BOOKING TEST FAILED: S5 open afternoon: %', s; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_closure(org_a, loc, d, 'Staff training');
  reset role;
  s := private.spa_slot_problem(org_a, loc, '{}', tr1, null, room2, (d + time '14:00') at time zone 'Europe/London',
         (d + time '15:00') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'closed' then raise exception 'SPA BOOKING TEST FAILED: S5 closure date: %', s; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_delete_closure(org_a, (select id from public.spa_closures where location_id = loc and on_date = d));
  perform public.spa_save_opening_hours(org_a, loc, '[]');
  reset role;
  npass := npass + 1;

  -- S6 The last place: the second booking for it is refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_book(org_a, loc, tr1, mt, room1, (d + time '15:00') at time zone 'Europe/London', 'First', null);
  if not pg_temp.fails(format('select public.spa_book(%L, %L, %L, %L, %L, %L, %L, null)', org_a, loc, tr1, mt2, room1,
       (d + time '15:00') at time zone 'Europe/London', 'Second'), '23P01') then
    raise exception 'SPA BOOKING TEST FAILED: S6 second booking for the last place accepted';
  end if;
  reset role;
  npass := npass + 1;

  -- S7 Thermal session: no therapist, one place per guest; a therapist is refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  for n in 1..4 loop
    perform public.spa_book(org_a, loc, tr_th, null, room_th, (d + time '16:00') at time zone 'Europe/London', 'Thermal ' || n, null);
  end loop;
  if not pg_temp.fails(format('select public.spa_book(%L, %L, %L, null, %L, %L, %L, null)', org_a, loc, tr_th, room_th,
       (d + time '16:30') at time zone 'Europe/London', 'Fifth'), '23P01') then
    raise exception 'SPA BOOKING TEST FAILED: S7 fifth thermal guest accepted';
  end if;
  if not pg_temp.fails(format('select public.spa_book(%L, %L, %L, %L, %L, %L, %L, null)', org_a, loc, tr_th, mt, room_th,
       (d + time '19:00') at time zone 'Europe/London', 'With therapist'), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: S7 therapist on a thermal session accepted';
  end if;
  if not pg_temp.fails(format('select public.spa_book(%L, %L, %L, null, %L, %L, %L, null)', org_a, loc, tr1, room2,
       (d + time '19:00') at time zone 'Europe/London', 'No therapist'), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: S7 massage without a therapist accepted';
  end if;
  reset role;
  if exists (select 1 from public.spa_appointments where treatment_id = tr_th and clash) then
    raise exception 'SPA BOOKING TEST FAILED: S7 thermal sessions marked as clashes';
  end if;
  npass := npass + 1;

  -- S8 Opening hours follow London time across the clock changes
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_opening_hours(org_a, loc, '[{"weekday":7,"opens":"09:00","closes":"17:00"}]');
  reset role;
  if private.spa_slot_problem(org_a, loc, '{}', tr1, null, room1, '2026-10-25 09:00+00', '2026-10-25 10:00+00', 0, 1) is not null
     or private.spa_slot_problem(org_a, loc, '{}', tr1, null, room1, '2026-10-25 08:00+00', '2026-10-25 09:00+00', 0, 1) is distinct from 'closed'
     or private.spa_slot_problem(org_a, loc, '{}', tr1, null, room1, '2027-03-28 08:00+00', '2027-03-28 09:00+00', 0, 1) is not null
     or private.spa_slot_problem(org_a, loc, '{}', tr1, null, room1, '2027-03-28 07:30+00', '2027-03-28 08:30+00', 0, 1) is distinct from 'closed' then
    raise exception 'SPA BOOKING TEST FAILED: S8 hours not in London time';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_opening_hours(org_a, loc, '[]');
  reset role;
  npass := npass + 1;

  -- S9 Availability: free start times on a 5-minute grid for one treatment
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_set_therapist_treatments(org_a, mt2, array[tr2, tr_c]);
  perform public.spa_book(org_a, loc, tr1, mt, room1, (d2 + time '10:00') at time zone 'Europe/London', 'Busy', null);
  select count(*) into n from public.spa_availability(org_a, loc, d2, tr1);
  if n = 0 or n > 288 then raise exception 'SPA BOOKING TEST FAILED: S9 % start times', n; end if;
  if exists (select 1 from public.spa_availability(org_a, loc, d2, tr1) x
             where x.starts_at in ((d2 + time '10:00') at time zone 'Europe/London', (d2 + time '10:30') at time zone 'Europe/London',
                                   (d2 + time '09:05') at time zone 'Europe/London'))
     or not exists (select 1 from public.spa_availability(org_a, loc, d2, tr1) x
                    where x.starts_at = (d2 + time '11:00') at time zone 'Europe/London' and x.therapist_ids = array[mt]
                      and room1 = any (x.room_ids))
     or not exists (select 1 from public.spa_availability(org_a, loc, d2, tr1) x
                    where x.starts_at = (d2 + time '09:00') at time zone 'Europe/London') then
    raise exception 'SPA BOOKING TEST FAILED: S9 wrong start times';
  end if;
  perform public.spa_set_therapist_treatments(org_a, mt2, array[tr1, tr2, tr_c]);
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if not pg_temp.fails(format('select * from public.spa_availability(%L, %L, %L, %L)', org_a, loc, d2, tr1), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: S9 other business read availability';
  end if;
  reset role;
  npass := npass + 1;

  -- S10 Room kinds: a thermal-only treatment cannot go in a treatment room
  s := private.spa_slot_problem(org_a, loc, '{}', tr_th, null, room1, (d2 + time '15:00') at time zone 'Europe/London',
         (d2 + time '17:00') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'room_kind' then raise exception 'SPA BOOKING TEST FAILED: S10 room kind: %', s; end if;
  npass := npass + 1;

  -- Task 3 fixtures: prices, no equipment on the couples massage
  c_k := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_treatment_extras(org_a, tr1, '{"price_pence":6000,"vat_rate_bp":2000}');
  perform public.spa_save_treatment_extras(org_a, tr2, '{"price_pence":3000,"vat_rate_bp":2000}');
  perform public.spa_save_treatment_extras(org_a, tr_c, '{"price_pence":9000,"equipment":[]}');
  reset role;

  -- B1 Two guests, two treatments each, one booking
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Alex Morgan', 'guest_email', 'alex@example.test',
    'payment', 'desk', 'lines', jsonb_build_array(
      jsonb_build_object('guest_label', 'Alex', 'treatment_id', tr1, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d4 + time '09:00') at time zone 'Europe/London'),
      jsonb_build_object('guest_label', 'Alex', 'treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d4 + time '10:00') at time zone 'Europe/London'),
      jsonb_build_object('guest_label', 'Sam', 'treatment_id', tr1, 'therapist_id', mt2, 'room_id', room2, 'starts_at', (d4 + time '09:00') at time zone 'Europe/London'),
      jsonb_build_object('guest_label', 'Sam', 'treatment_id', tr2, 'therapist_id', mt2, 'room_id', room2, 'starts_at', (d4 + time '10:00') at time zone 'Europe/London'))));
  reset role;
  bk := (j ->> 'booking_id')::uuid;
  ref := j ->> 'ref';
  select count(*) into n from public.spa_appointments where booking_id = bk;
  if n <> 4 then raise exception 'SPA BOOKING TEST FAILED: B1 % appointments', n; end if;
  if (select total_pence from public.spa_bookings where id = bk) <> 18000
     or (select party_size from public.spa_bookings where id = bk) <> 2
     or (select status from public.spa_bookings where id = bk) <> 'confirmed'
     or ref !~ '^SPA-[2-9A-HJKMNP-Z]{5}$' then
    raise exception 'SPA BOOKING TEST FAILED: B1 header % %', ref,
      (select row_to_json(b) from public.spa_bookings b where id = bk);
  end if;
  if (select vat_pence from public.spa_bookings where id = bk) <> 3000 then
    raise exception 'SPA BOOKING TEST FAILED: B1 VAT %', (select vat_pence from public.spa_bookings where id = bk);
  end if;
  npass := npass + 1;

  -- B2 Couples treatment: two therapists, one room for two, price per person
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Jo Patel', 'payment', 'unpaid',
    'lines', jsonb_build_array(jsonb_build_object('guest_label', 'Jo', 'treatment_id', tr_c, 'therapist_ids', jsonb_build_array(mt, mt2),
      'room_id', room_c, 'starts_at', (d4 + time '12:00') at time zone 'Europe/London'))));
  if not pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'Jo Patel', 'payment', 'unpaid',
       'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr_c, 'therapist_ids', jsonb_build_array(mt, mt2),
       'room_id', room1, 'starts_at', (d4 + time '15:00') at time zone 'Europe/London')))), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: B2 couples in a room for one accepted';
  end if;
  reset role;
  select count(*) into n from public.spa_appointments where booking_id = (j ->> 'booking_id')::uuid and room_id = room_c;
  if n <> 2 or (select total_pence from public.spa_bookings where id = (j ->> 'booking_id')::uuid) <> 18000 then
    raise exception 'SPA BOOKING TEST FAILED: B2 couples % rows', n;
  end if;
  npass := npass + 1;

  -- B3 Package: lines back to back for one guest; total is the package price, split across lines
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  pkg := public.spa_save_package(org_a, null, loc, jsonb_build_object('name', 'Relax day', 'price_pence', 8000,
    'vat_rate_bp', 2000, 'inclusions', 'Spa access 10:00–17:00', 'items', jsonb_build_array(tr1, tr2)));
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Lee Chen', 'payment', 'desk', 'package_id', pkg,
    'lines', jsonb_build_array(
      jsonb_build_object('treatment_id', tr1, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '10:00') at time zone 'Europe/London'),
      jsonb_build_object('treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '11:00') at time zone 'Europe/London'))));
  if not pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'Lee Chen',
       'payment', 'desk', 'package_id', pkg, 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2, 'therapist_id', mt2,
       'room_id', room2, 'starts_at', (d3 + time '14:00') at time zone 'Europe/London')))), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: B3 lines not matching the package accepted';
  end if;
  reset role;
  if (select total_pence from public.spa_bookings where id = (j ->> 'booking_id')::uuid) <> 8000
     or (select sum(price_pence) from public.spa_appointments where booking_id = (j ->> 'booking_id')::uuid) <> 8000
     or (select price_pence from public.spa_appointments where booking_id = (j ->> 'booking_id')::uuid and treatment_id = tr1) <> 5333 then
    raise exception 'SPA BOOKING TEST FAILED: B3 package prices';
  end if;
  npass := npass + 1;

  -- B4 One clashing line refuses the whole booking and writes nothing
  select count(*) into n from public.spa_bookings where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Clash Pair', 'payment', 'desk',
      'lines', jsonb_build_array(
        jsonb_build_object('treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '15:00') at time zone 'Europe/London'),
        jsonb_build_object('treatment_id', tr2, 'therapist_id', mt, 'room_id', room2, 'starts_at', (d3 + time '15:00') at time zone 'Europe/London'))));
  exception when exclusion_violation then
    get stacked diagnostics s = message_text;
    ok := s = 'Line 2: That clashes with another booking.';
  end;
  reset role;
  if not ok then raise exception 'SPA BOOKING TEST FAILED: B4 clash not refused with its line (%)', s; end if;
  if (select count(*) from public.spa_bookings where organisation_id = org_a) <> n
     or exists (select 1 from public.spa_appointments where guest_name = 'Clash Pair') then
    raise exception 'SPA BOOKING TEST FAILED: B4 partial booking written';
  end if;
  npass := npass + 1;

  -- B5 Charge to room needs a stay reference
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'Room Guest',
       'payment', 'room_charge', 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2, 'therapist_id', mt2,
       'room_id', room2, 'starts_at', (d3 + time '16:00') at time zone 'Europe/London')))), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: B5 room charge without stay reference accepted';
  end if;
  reset role;
  npass := npass + 1;

  -- B6 A later price change leaves booked prices alone
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_treatment_extras(org_a, tr1, '{"price_pence":6500,"vat_rate_bp":0}');
  reset role;
  if exists (select 1 from public.spa_appointments where booking_id = bk and treatment_id = tr1
             and (price_pence <> 6000 or vat_rate_bp <> 2000)) then
    raise exception 'SPA BOOKING TEST FAILED: B6 snapshot changed';
  end if;
  npass := npass + 1;

  -- B7 Cancelling one guest's line keeps the booking and recomputes its total
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_set_status(org_a, (select id from public.spa_appointments where booking_id = bk and guest_label = 'Alex' and treatment_id = tr1), 'cancelled');
  reset role;
  if (select status from public.spa_bookings where id = bk) <> 'confirmed'
     or (select total_pence from public.spa_bookings where id = bk) <> 12000 then
    raise exception 'SPA BOOKING TEST FAILED: B7 header after one line cancelled %', (select row_to_json(b) from public.spa_bookings b where id = bk);
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_set_booking_status(org_a, bk, 'cancelled');
  reset role;
  if (select status from public.spa_bookings where id = bk) <> 'cancelled'
     or exists (select 1 from public.spa_appointments where booking_id = bk and status <> 'cancelled') then
    raise exception 'SPA BOOKING TEST FAILED: B7 whole booking cancel';
  end if;
  npass := npass + 1;

  -- B8 Every diary booking has a header; spa_book still works; department and business limits
  if exists (select 1 from public.spa_appointments where source = 'manual' and booking_id is null) then
    raise exception 'SPA BOOKING TEST FAILED: B8 appointment without a booking';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ap := public.spa_book(org_a, loc, tr2, mt2, room2, (d3 + time '17:00') at time zone 'Europe/London', 'Walk-in', null);
  reset role;
  if not exists (select 1 from public.spa_bookings b join public.spa_appointments a on a.booking_id = b.id
                 where a.id = ap and b.source = 'desk' and b.guest_name = 'Walk-in' and b.total_pence = 3000) then
    raise exception 'SPA BOOKING TEST FAILED: B8 spa_book made no booking';
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'X',
       'payment', 'desk', 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2, 'therapist_id', mt2,
       'room_id', room2, 'starts_at', (d3 + time '18:00') at time zone 'Europe/London')))), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: B8 kitchen member booked';
  end if;
  select count(*) into n from public.spa_bookings;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: B8 kitchen member sees % bookings', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.spa_bookings) + (select count(*) from public.spa_packages)
       + (select count(*) from public.spa_package_items) into n;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: B8 other business sees % rows', n; end if;
  reset role;
  foreach tbl in array array['spa_bookings', 'spa_packages', 'spa_package_items'] loop
    if has_table_privilege('anon', 'public.' || tbl, 'select') or has_table_privilege('authenticated', 'public.' || tbl, 'insert')
       or has_table_privilege('authenticated', 'public.' || tbl, 'update') then
      raise exception 'SPA BOOKING TEST FAILED: B8 grants on %', tbl;
    end if;
  end loop;
  npass := npass + 1;

  -- V1 Issue needs spa.manage; codes are 8 characters; lookup needs spa.book in the business
  -- (from here the manager works at the property: assigned to it, no department)
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, null);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_issue_voucher(%L, %L)', org_a,
       jsonb_build_object('kind', 'value', 'value_pence', 5000, 'expires_on', date '2027-12-31' + later)), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: V1 spa.book issued a voucher';
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_issue_voucher(%L, %L)', org_a,
       jsonb_build_object('kind', 'value', 'value_pence', 5000, 'expires_on', '2020-01-01')), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: V1 voucher already expired accepted';
  end if;
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'value', 'value_pence', 5000, 'purpose', 'multi',
    'expires_on', date '2027-12-31' + later, 'buyer_name', 'Pat Buyer'));
  vo1 := (j ->> 'id')::uuid; code1 := j ->> 'code';
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'treatment', 'treatment_id', tr2, 'location_id', loc,
    'expires_on', date '2027-12-31' + later));
  vo2 := (j ->> 'id')::uuid; code2 := j ->> 'code';
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'value', 'value_pence', 4000, 'expires_on', date '2027-12-31' + later));
  vo3 := (j ->> 'id')::uuid; code3 := j ->> 'code';
  reset role;
  if code1 !~ '^[2-9A-HJKMNP-Z]{8}$' then raise exception 'SPA BOOKING TEST FAILED: V1 code %', code1; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  j := public.spa_voucher_lookup(org_a, lower(code1));
  select count(*) into n from public.spa_vouchers;
  reset role;
  if (j ->> 'balance_pence')::int <> 5000 or j ->> 'status' <> 'active' or n <> 3 then
    raise exception 'SPA BOOKING TEST FAILED: V1 lookup % sees %', j, n;
  end if;
  -- Codes are worth money, so they come from the secure generator: fixing the seed of the ordinary
  -- one must not make the next code known in advance (security check 25/12/2026).
  perform setseed(0.42);
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '' order by g) into v_guess
  from generate_series(1, 8) g;
  perform setseed(0.42);
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'value', 'value_pence', 100, 'expires_on', date '2027-12-31' + later));
  reset role;
  if j ->> 'code' = v_guess or j ->> 'code' !~ '^[2-9A-HJKMNP-Z]{8}$' then
    raise exception 'SPA BOOKING TEST FAILED: V1 the next code could be worked out (%)', j ->> 'code';
  end if;
  delete from public.spa_vouchers where id = (j ->> 'id')::uuid;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_voucher_lookup(%L, %L)', org_a, code1), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: V1 other business looked a voucher up';
  end if;
  select count(*) into n from public.spa_vouchers;
  reset role;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: V1 other business sees vouchers'; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.spa_vouchers;
  reset role;
  -- (22/12/2026) every voucher follows the spa department, all-properties ones too: spa.book alone is not enough
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: V1 kitchen sees % vouchers', n; end if;
  npass := npass + 1;

  -- V2 A £50 voucher on a £60 booking: balance 0, payment mixed
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Val Pair', 'payment', 'desk', 'voucher_code', code1,
    'lines', jsonb_build_array(
      jsonb_build_object('guest_label', 'Val', 'treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '12:00') at time zone 'Europe/London'),
      jsonb_build_object('guest_label', 'Kim', 'treatment_id', tr2, 'therapist_id', mt2, 'room_id', room2, 'starts_at', (d3 + time '12:00') at time zone 'Europe/London'))));
  reset role;
  bk2 := (j ->> 'booking_id')::uuid;
  if (select balance_pence from public.spa_vouchers where id = vo1) <> 0
     or (select payment from public.spa_bookings where id = bk2) <> 'mixed'
     or (select voucher_id from public.spa_bookings where id = bk2) <> vo1
     or (select sum(amount_pence) from public.spa_voucher_redemptions where voucher_id = vo1 and reason = 'redeem') <> 5000 then
    raise exception 'SPA BOOKING TEST FAILED: V2 redemption';
  end if;
  npass := npass + 1;

  -- V3 Expired: refused for spa.book, override needs spa.manage (55000, so the app shows the reason) and is logged
  update public.spa_vouchers set expires_on = date '2026-01-31' where id = vo2;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'Exp',
       'payment', 'desk', 'voucher_code', code2, 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2,
       'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '14:00') at time zone 'Europe/London')))), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: V3 expired voucher accepted';
  end if;
  if not pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'Exp',
       'payment', 'desk', 'voucher_code', code2, 'voucher_override', true, 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2,
       'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '14:00') at time zone 'Europe/London')))), '55000') then
    raise exception 'SPA BOOKING TEST FAILED: V3 override without spa.manage';
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Exp', 'payment', 'desk', 'voucher_code', code2,
    'voucher_override', true, 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2,
    'therapist_id', mt, 'room_id', room1, 'starts_at', (d3 + time '14:00') at time zone 'Europe/London'))));
  reset role;
  if (select payment from public.spa_bookings where id = (j ->> 'booking_id')::uuid) <> 'voucher'
     or (select status from public.spa_vouchers where id = vo2) <> 'used'
     or not exists (select 1 from public.spa_voucher_redemptions where voucher_id = vo2 and reason = 'expiry_override'
                    and amount_pence = 3000) then
    raise exception 'SPA BOOKING TEST FAILED: V3 override';
  end if;
  npass := npass + 1;

  -- V4 Cancelling one of two lines gives back that line's share
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.spa_set_status(org_a, (select id from public.spa_appointments where booking_id = bk2 and guest_label = 'Kim'), 'cancelled');
  reset role;
  if (select balance_pence from public.spa_vouchers where id = vo1) <> 2500
     or (select status from public.spa_vouchers where id = vo1) <> 'active' then
    raise exception 'SPA BOOKING TEST FAILED: V4 partial reversal %', (select balance_pence from public.spa_vouchers where id = vo1);
  end if;
  npass := npass + 1;

  -- V5 Cancelling the rest gives back the whole value through negative rows
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.spa_set_booking_status(org_a, bk2, 'cancelled');
  reset role;
  if (select balance_pence from public.spa_vouchers where id = vo1) <> 5000
     or (select sum(amount_pence) from public.spa_voucher_redemptions where voucher_id = vo1) <> 0
     or (select count(*) from public.spa_voucher_redemptions where voucher_id = vo1 and reason = 'cancel_reversal' and amount_pence < 0) <> 2 then
    raise exception 'SPA BOOKING TEST FAILED: V5 full reversal';
  end if;
  npass := npass + 1;

  -- V6 No-show keeps the redemption; a manager restores it once; the ledger cannot be changed
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'No Show', 'payment', 'unpaid', 'voucher_code', code3,
    'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2, 'therapist_id', mt, 'room_id', room1,
    'starts_at', (d3 + time '15:00') at time zone 'Europe/London'))));
  bk3 := (j ->> 'booking_id')::uuid;
  perform public.spa_set_booking_status(org_a, bk3, 'no_show');
  if not pg_temp.fails(format('select public.spa_restore_voucher(%L, %L)', org_a, bk3), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: V6 spa.book restored a voucher';
  end if;
  reset role;
  if (select balance_pence from public.spa_vouchers where id = vo3) <> 1000 then
    raise exception 'SPA BOOKING TEST FAILED: V6 no-show changed the balance';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_restore_voucher(org_a, bk3);
  if not pg_temp.fails(format('select public.spa_restore_voucher(%L, %L)', org_a, bk3), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: V6 restored twice';
  end if;
  reset role;
  if (select balance_pence from public.spa_vouchers where id = vo3) <> 4000
     or not exists (select 1 from public.spa_voucher_redemptions where voucher_id = vo3 and reason = 'manager_restore' and amount_pence = -3000) then
    raise exception 'SPA BOOKING TEST FAILED: V6 restore';
  end if;
  if not pg_temp.fails('update public.spa_voucher_redemptions set amount_pence = 0', '55000')
     or not pg_temp.fails('delete from public.spa_voucher_redemptions', '55000') then
    raise exception 'SPA BOOKING TEST FAILED: V6 redemptions changed';
  end if;
  foreach tbl in array array['spa_vouchers', 'spa_voucher_redemptions'] loop
    if has_table_privilege('anon', 'public.' || tbl, 'select') or has_table_privilege('authenticated', 'public.' || tbl, 'insert')
       or has_table_privilege('authenticated', 'public.' || tbl, 'update') then
      raise exception 'SPA BOOKING TEST FAILED: V6 grants on %', tbl;
    end if;
  end loop;
  npass := npass + 1;

  -- W1 Waitlist: spa.book saves; department scope; other business and kitchen see nothing
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  wl := public.spa_save_waitlist(org_a, null, loc, jsonb_build_object('on_date', d4, 'treatment_id', tr2,
    'earliest', '09:00', 'latest', '12:00', 'guest_name', 'Wait Guest', 'guest_email', 'wait@example.test',
    'notes', 'Prefers mornings'));
  if not pg_temp.fails(format('select public.spa_save_waitlist(%L, null, %L, %L)', org_a, loc,
       jsonb_build_object('on_date', d4, 'earliest', '12:00', 'latest', '09:00', 'guest_name', 'X')), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: W1 window backwards accepted';
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.spa_waitlist;
  reset role;
  if n <> 1 then raise exception 'SPA BOOKING TEST FAILED: W1 manager sees % entries', n; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.spa_waitlist;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: W1 kitchen sees the waitlist'; end if;
  if not pg_temp.fails(format('select public.spa_save_waitlist(%L, null, %L, %L)', org_a, loc,
       jsonb_build_object('on_date', d4, 'guest_name', 'X')), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: W1 kitchen added to the waitlist';
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.spa_waitlist;
  reset role;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: W1 other business sees the waitlist'; end if;
  if has_table_privilege('anon', 'public.spa_waitlist', 'select')
     or has_table_privilege('authenticated', 'public.spa_waitlist', 'insert') then
    raise exception 'SPA BOOKING TEST FAILED: W1 grants';
  end if;
  npass := npass + 1;

  -- W2 A cancelled Facial at 10:00 on that day matches: one item, treatment and time only
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*), min(i.title), bool_and(i.ref_id = wl) into n, s, ok
  from private.action_items_for(org_a, array['spa_waitlist_match']) i;
  reset role;
  if n <> 1 or not ok or s not like 'Facial%' or s like '%Wait%' or s like '%Alex%' then
    raise exception 'SPA BOOKING TEST FAILED: W2 % items, title %', n, s;
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_set_waitlist_status(org_a, wl, 'offered');
  select count(*) into n from private.action_items_for(org_a, array['spa_waitlist_match']) i;
  perform public.spa_set_waitlist_status(org_a, wl, 'open');
  reset role;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: W2 offered entry still listed'; end if;
  npass := npass + 1;

  -- W3 Only completed room charges go on the posting list; marking posted takes them off
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_mark_posted(%L, %L)', org_a, bk2), '22023') then
    raise exception 'SPA BOOKING TEST FAILED: W3 posted a booking that is not a completed room charge';
  end if;
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Room Guest', 'payment', 'room_charge',
    'guest_stay_ref', '204', 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2, 'therapist_id', mt2,
    'room_id', room2, 'starts_at', (d4 + time '14:00') at time zone 'Europe/London'))));
  bk5 := (j ->> 'booking_id')::uuid;
  select count(*) into n from public.spa_to_post(org_a, loc) t where t.booking_id = bk5;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: W3 not yet completed but listed'; end if;
  perform public.spa_set_booking_status(org_a, bk5, 'checked_in');
  perform public.spa_set_booking_status(org_a, bk5, 'completed');
  select count(*) into n from public.spa_to_post(org_a, loc) t where t.booking_id = bk5 and t.guest_stay_ref = '204'
    and t.total_pence = 3000;
  if n <> 1 then raise exception 'SPA BOOKING TEST FAILED: W3 completed room charge not listed'; end if;
  perform public.spa_mark_posted(org_a, bk5);
  select count(*) into n from public.spa_to_post(org_a, loc) t where t.booking_id = bk5;
  reset role;
  if n <> 0 or (select posted_to_room_at from public.spa_bookings where id = bk5) is null then
    raise exception 'SPA BOOKING TEST FAILED: W3 still listed after posting';
  end if;
  npass := npass + 1;

  -- W4 Module off: no waitlist items and no posting list
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'spa';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from private.action_items_for(org_a, array['spa_waitlist_match']) i;
  if n <> 0 then raise exception 'SPA BOOKING TEST FAILED: W4 items with the module off'; end if;
  if not pg_temp.fails(format('select * from public.spa_to_post(%L, %L)', org_a, loc), '42501') then
    raise exception 'SPA BOOKING TEST FAILED: W4 posting list with the module off';
  end if;
  reset role;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'spa';
  npass := npass + 1;

  -- G1 Purge: retention 1 month; a booking ended 3 months before is blanked (prices kept); a 2-week-old one is not
  insert into public.spa_settings (location_id, organisation_id, guest_retention_months)
  values (loc, org_a, 1) on conflict (location_id) do update set guest_retention_months = 1;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id, room_id,
    starts_at, ends_at, guest_name, guest_label)
  values (org_a, loc, dep_spa, tr2, mt2, room2, (pt - 14 + time '14:00') at time zone 'Europe/London',
    (pt - 14 + time '14:30') at time zone 'Europe/London', 'Recent Guest', 'Recent Guest')
  returning booking_id into bkr;
  update public.spa_bookings set guest_email = 'recent@example.test', guest_phone = '07700900111' where id = bkr;
  select b.total_pence into n from public.spa_bookings b where b.id = bk;
  perform private.spa_guest_purge(pt);
  if (select guest_name <> '—' or guest_email is not null or guest_phone is not null or notes is not null
             or total_pence <> n from public.spa_bookings where id = bk)
     or exists (select 1 from public.spa_appointments a where a.booking_id = bk
                and (a.guest_name <> '—' or a.guest_label is not null or a.guest_stay_ref is not null)) then
    raise exception 'SPA BOOKING TEST FAILED: G1 old booking not blanked';
  end if;
  if (select guest_stay_ref is distinct from '—' from public.spa_bookings where id = bk5) then
    raise exception 'SPA BOOKING TEST FAILED: G1 room-charge stay reference not blanked';
  end if;
  if (select guest_name <> 'Recent Guest' or guest_email is null from public.spa_bookings where id = bkr) then
    raise exception 'SPA BOOKING TEST FAILED: G1 recent booking blanked';
  end if;
  npass := npass + 1;

  -- G2 Export: spa.manage gets the guest fields and lines, and it is logged; a therapist and another business cannot
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_booking_export(org_a, bkr);
  reset role;
  if j ->> 'guest_name' <> 'Recent Guest' or j ->> 'guest_email' <> 'recent@example.test'
     or jsonb_array_length(j -> 'lines') <> 1 then
    raise exception 'SPA BOOKING TEST FAILED: G2 export %', j;
  end if;
  if not exists (select 1 from private.spa_access_log l where l.booking_id = bkr and l.action = 'exported' and l.actor_id = uo) then
    raise exception 'SPA BOOKING TEST FAILED: G2 export not logged';
  end if;
  foreach s in array array[c_t, c_m, c_b] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := pg_temp.fails(format('select public.spa_booking_export(%L, %L)', org_a, bkr), '42501');
    reset role;
    if not ok then raise exception 'SPA BOOKING TEST FAILED: G2 export allowed without spa.manage'; end if;
  end loop;
  npass := npass + 1;

  -- G3 Erase: blanks the guest fields now and logs it; spa.book alone cannot
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.spa_booking_erase(%L, %L)', org_a, bkr), '42501');
  reset role;
  if not ok then raise exception 'SPA BOOKING TEST FAILED: G3 erase allowed for spa.book'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_booking_erase(org_a, bkr);
  reset role;
  if (select guest_name <> '—' or guest_email is not null or guest_phone is not null from public.spa_bookings where id = bkr)
     or exists (select 1 from public.spa_appointments a where a.booking_id = bkr and (a.guest_name <> '—' or a.guest_label is not null))
     or not exists (select 1 from private.spa_access_log l where l.booking_id = bkr and l.action = 'erased') then
    raise exception 'SPA BOOKING TEST FAILED: G3 erase';
  end if;
  if exists (select 1 from public.audit_logs l where l.entity_id in (bkr, bk) and l.changes::text like '%Recent Guest%')
     or exists (select 1 from public.audit_logs l where l.entity_type = 'spa_bookings' and l.changes ? 'guest_email') then
    raise exception 'SPA BOOKING TEST FAILED: G3 guest details left in the audit log';
  end if;
  npass := npass + 1;

  -- G4 Waitlist rows go 30 days after their date
  insert into public.spa_waitlist (organisation_id, location_id, department_id, on_date, guest_name)
  values (org_a, loc, dep_spa, pt - 31, 'Old Wait') returning id into wl_old;
  insert into public.spa_waitlist (organisation_id, location_id, department_id, on_date, guest_name)
  values (org_a, loc, dep_spa, pt - 29, 'New Wait') returning id into wl_new;
  perform private.spa_guest_purge(pt);
  if exists (select 1 from public.spa_waitlist where id = wl_old)
     or not exists (select 1 from public.spa_waitlist where id = wl_new) then
    raise exception 'SPA BOOKING TEST FAILED: G4 waitlist clearing';
  end if;
  npass := npass + 1;

  -- R1 Revenue: one £90 line at 20% VAT → gross 9000, net 7500 (a Monday with nothing else booked)
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id, room_id,
    starts_at, ends_at, guest_name)
  values (org_a, loc, dep_spa, tr2, mt2, room2, (rd + time '10:00') at time zone 'Europe/London',
    (rd + time '12:00') at time zone 'Europe/London', 'Report Guest')
  returning booking_id into bkx;
  update public.spa_appointments set price_pence = 9000, vat_rate_bp = 2000 where booking_id = bkx;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status, published_at)
  values (org_a, loc, dep_spa, mt2, (rd + time '09:00') at time zone 'Europe/London',
    (rd + time '17:00') at time zone 'Europe/London', 'draft', null);
  update public.shifts set status = 'published', published_at = now()
  where membership_id = mt2 and starts_at = (rd + time '09:00') at time zone 'Europe/London';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_booking_summary(org_a, array[loc], rd, rd);
  reset role;
  if (j ->> 'revenue_gross_pence')::int <> 9000 or (j ->> 'revenue_net_pence')::int <> 7500
     or (j ->> 'booked_minutes')::int <> 120 or (j ->> 'revenue_per_treatment_hour_pence')::int <> 4500
     or j::text ~* 'guest' then
    raise exception 'SPA BOOKING TEST FAILED: R1 %', j;
  end if;
  npass := npass + 1;

  -- R2 Therapist utilisation: 120 booked of a 480-minute shift → 25%, basis shifts; no shift → opening hours
  if (j ->> 'therapist_utilisation_pct')::numeric <> 25 or j ->> 'therapist_basis' <> 'shifts' then
    raise exception 'SPA BOOKING TEST FAILED: R2 with a shift %', j;
  end if;
  delete from public.shifts where membership_id = mt2 and starts_at >= rd and starts_at < rd + 1;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_booking_summary(org_a, array[loc], rd, rd);
  reset role;
  if j ->> 'therapist_basis' <> 'opening_hours' then
    raise exception 'SPA BOOKING TEST FAILED: R2 without a shift %', j;
  end if;
  npass := npass + 1;

  -- R3 Another business, or no spa.view, gets nothing
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.spa_booking_summary(%L, %L, %L, %L)', org_a, array[loc], rd, rd), '42501')
        and pg_temp.fails(format('select public.spa_booking_summary(%L, null, %L, %L)', org_a, rd, rd), '42501');
  reset role;
  if not ok then raise exception 'SPA BOOKING TEST FAILED: R3 another business read the figures'; end if;
  npass := npass + 1;

  -- ===== Review fixes (22/12/2026) =====

  -- C1 A treatment voucher covers one line: cancelling another line gives nothing back and it cannot be
  -- used again; cancelling the covered line gives it all back
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'treatment', 'treatment_id', tr2, 'location_id', loc,
    'expires_on', date '2027-12-31' + later));
  vo4 := (j ->> 'id')::uuid; code4 := j ->> 'code';
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Tess Voucher', 'payment', 'desk',
    'voucher_code', code4, 'lines', jsonb_build_array(
      jsonb_build_object('guest_label', 'Tess', 'treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d5 + time '10:00') at time zone 'Europe/London'),
      jsonb_build_object('guest_label', 'Tess', 'treatment_id', tr1, 'therapist_id', mt2, 'room_id', room2, 'starts_at', (d5 + time '10:00') at time zone 'Europe/London'))));
  bk6 := (j ->> 'booking_id')::uuid;
  perform public.spa_set_status(org_a, (select id from public.spa_appointments where booking_id = bk6 and treatment_id = tr1), 'cancelled');
  ok := pg_temp.fails(format('select public.spa_book_booking(%L, %L, %L)', org_a, loc, jsonb_build_object('guest_name', 'Again',
       'payment', 'desk', 'voucher_code', code4, 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2,
       'therapist_id', mt, 'room_id', room1, 'starts_at', (d5 + time '12:00') at time zone 'Europe/London')))), '22023');
  reset role;
  if not ok or (select balance_pence from public.spa_vouchers where id = vo4) <> 0 then
    raise exception 'SPA BOOKING TEST FAILED: C1 treatment voucher usable again after another line was cancelled (balance %)',
      (select balance_pence from public.spa_vouchers where id = vo4);
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_set_status(org_a, (select id from public.spa_appointments where booking_id = bk6 and treatment_id = tr2), 'cancelled');
  reset role;
  if (select balance_pence from public.spa_vouchers where id = vo4) <> 3000
     or (select status from public.spa_vouchers where id = vo4) <> 'active' then
    raise exception 'SPA BOOKING TEST FAILED: C1 covered line cancelled but voucher not restored (balance %)',
      (select balance_pence from public.spa_vouchers where id = vo4);
  end if;
  if not exists (select 1 from public.spa_voucher_redemptions r join public.spa_appointments a on a.id = r.appointment_id
                 where r.voucher_id = vo4 and r.amount_pence > 0 and a.treatment_id = tr2) then
    raise exception 'SPA BOOKING TEST FAILED: C1 redemption does not record the line it covered';
  end if;
  npass := npass + 1;

  -- I2 Room capacity counts guests in the room at the same moment, not every overlap
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  room_i2 := public.spa_save_room(org_a, null, loc, 'Pair room', 'treatment', false);
  perform public.spa_save_room_capacity(org_a, room_i2, 2);
  perform public.spa_book(org_a, loc, tr2, mt, room_i2, (d6 + time '10:00') at time zone 'Europe/London', 'Room A', null);
  perform public.spa_book(org_a, loc, tr2, mt2, room_i2, (d6 + time '10:30') at time zone 'Europe/London', 'Room B', null);
  reset role;
  s := private.spa_slot_problem(org_a, loc, '{}', tr1, null, room_i2, (d6 + time '10:00') at time zone 'Europe/London',
         (d6 + time '11:00') at time zone 'Europe/London', 0, 1);
  if s is not null then raise exception 'SPA BOOKING TEST FAILED: I2 one guest beside two back-to-back guests refused: %', s; end if;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, room_id, starts_at, ends_at, guest_name)
  values (org_a, loc, dep_spa, tr_th, room_i2, (d6 + time '10:00') at time zone 'Europe/London',
          (d6 + time '11:00') at time zone 'Europe/London', 'Room C');
  perform private.spa_refresh_clash(loc, (d6 + time '10:00') at time zone 'Europe/London', (d6 + time '11:00') at time zone 'Europe/London');
  if exists (select 1 from public.spa_appointments where room_id = room_i2 and clash) then
    raise exception 'SPA BOOKING TEST FAILED: I2 back-to-back guests with one long stay marked as clashes';
  end if;
  s := private.spa_slot_problem(org_a, loc, '{}', tr2, null, room_i2, (d6 + time '10:15') at time zone 'Europe/London',
         (d6 + time '10:45') at time zone 'Europe/London', 0, 1);
  if s is distinct from 'room_full' then raise exception 'SPA BOOKING TEST FAILED: I2 third guest at once: %', s; end if;
  npass := npass + 1;

  -- I2b Equipment counts units in use at the same moment (quantity 2, two back-to-back users)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  eq3 := public.spa_save_equipment(org_a, null, loc, 'Stone set', 2, false);
  perform public.spa_save_treatment_extras(org_a, tr2, jsonb_build_object('equipment', jsonb_build_array(jsonb_build_object('equipment_id', eq3, 'units', 1))));
  perform public.spa_book(org_a, loc, tr2, mt, room1, (d7 + time '10:00') at time zone 'Europe/London', 'Stone A', null);
  perform public.spa_book(org_a, loc, tr2, mt2, room2, (d7 + time '10:30') at time zone 'Europe/London', 'Stone B', null);
  reset role;
  s := private.spa_slot_problem(org_a, loc, '{}', tr2, null, room_i2, (d7 + time '10:00') at time zone 'Europe/London',
         (d7 + time '11:00') at time zone 'Europe/London', 0, 1);
  if s is not null then raise exception 'SPA BOOKING TEST FAILED: I2b one set beside two back-to-back users refused: %', s; end if;
  s := private.spa_slot_problem(org_a, loc, '{}', tr2, null, room_i2, (d7 + time '10:00') at time zone 'Europe/London',
         (d7 + time '11:00') at time zone 'Europe/London', 0, 2);
  if s is distinct from 'equipment_short' then raise exception 'SPA BOOKING TEST FAILED: I2b two more sets at once: %', s; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_treatment_extras(org_a, tr2, '{"equipment":[]}');
  reset role;
  npass := npass + 1;

  -- I3 Both lines cancelled one after the other: header cancelled, total 0, value voucher fully back.
  -- (Two sessions cancelling lines at once are serialised by the booking-row lock taken in spa_refresh_booking and
  -- spa_voucher_on_cancel; one session cannot show that race, so this checks the sequential result.)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'value', 'value_pence', 5000, 'expires_on', date '2027-12-31' + later));
  vo5 := (j ->> 'id')::uuid; code5 := j ->> 'code';
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Two Lines', 'payment', 'desk', 'voucher_code', code5,
    'lines', jsonb_build_array(
      jsonb_build_object('treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', (d5 + time '14:00') at time zone 'Europe/London'),
      jsonb_build_object('treatment_id', tr2, 'therapist_id', mt2, 'room_id', room2, 'starts_at', (d5 + time '14:00') at time zone 'Europe/London'))));
  bk7 := (j ->> 'booking_id')::uuid;
  for ap2 in select id from public.spa_appointments where booking_id = bk7 order by therapist_id loop
    perform public.spa_set_status(org_a, ap2, 'cancelled');
  end loop;
  reset role;
  if (select status from public.spa_bookings where id = bk7) <> 'cancelled'
     or (select total_pence from public.spa_bookings where id = bk7) <> 0
     or (select balance_pence from public.spa_vouchers where id = vo5) <> 5000 then
    raise exception 'SPA BOOKING TEST FAILED: I3 after both cancels %', (select row_to_json(b) from public.spa_bookings b where id = bk7);
  end if;
  npass := npass + 1;

  -- I4 A room charge part-paid by voucher goes on the posting list for what is left, and can be marked posted
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'value', 'value_pence', 1000, 'expires_on', date '2027-12-31' + later));
  vo6 := (j ->> 'id')::uuid; code6 := j ->> 'code';
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Room Part', 'payment', 'room_charge',
    'guest_stay_ref', '305', 'voucher_code', code6, 'lines', jsonb_build_array(jsonb_build_object('treatment_id', tr2,
    'therapist_id', mt, 'room_id', room1, 'starts_at', (d5 + time '16:00') at time zone 'Europe/London'))));
  bk8 := (j ->> 'booking_id')::uuid;
  perform public.spa_set_booking_status(org_a, bk8, 'checked_in');
  perform public.spa_set_booking_status(org_a, bk8, 'completed');
  select count(*) into n from public.spa_to_post(org_a, loc) t
  where t.booking_id = bk8 and t.guest_stay_ref = '305' and t.total_pence = 2000;
  if n <> 1 then
    reset role;
    raise exception 'SPA BOOKING TEST FAILED: I4 part-voucher room charge not listed for its remainder';
  end if;
  perform public.spa_mark_posted(org_a, bk8);
  select count(*) into n from public.spa_to_post(org_a, loc) t where t.booking_id = bk8;
  reset role;
  if n <> 0 or (select posted_to_room_at from public.spa_bookings where id = bk8) is null then
    raise exception 'SPA BOOKING TEST FAILED: I4 part-voucher room charge not marked posted';
  end if;
  npass := npass + 1;

  -- M2 Couples treatments: the one-line booking refuses them, and one line of a pair cannot be moved alone
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.spa_book(%L, %L, %L, %L, %L, %L, %L, null)', org_a, loc, tr_c, mt, room_c,
          (d6 + time '14:00') at time zone 'Europe/London', 'Half couple'), '22023');
  select a.id into ap2 from public.spa_appointments a where a.treatment_id = tr_c and a.room_id = room_c
    and a.status = 'booked' and a.starts_at = (d4 + time '12:00') at time zone 'Europe/London' order by a.id limit 1;
  ok := ok and ap2 is not null
        and pg_temp.fails(format('select public.spa_move(%L, %L, %L, %L, %L)', org_a, ap2, mt, room_c,
              (d6 + time '16:00') at time zone 'Europe/London'), '22023');
  reset role;
  if not ok then raise exception 'SPA BOOKING TEST FAILED: M2 half a couples treatment booked or moved'; end if;
  npass := npass + 1;

  -- M7 The audit log keeps no voucher code (a bearer value) or buyer name
  if exists (select 1 from public.audit_logs l where l.entity_type = 'spa_vouchers'
             and (l.changes ? 'code' or l.changes ? 'buyer_name' or l.changes::text like '%Pat Buyer%'
                  or l.changes::text like '%' || code1 || '%')) then
    raise exception 'SPA BOOKING TEST FAILED: M7 voucher code or buyer name in the audit log';
  end if;
  npass := npass + 1;

  -- I1 Guest contact details (email, phone, notes) are for spa.book: a spa.view-only member reads bookings and
  -- the waitlist but not those columns; spa.book reads them through the contact functions
  update public.spa_bookings set guest_email = 'tess@example.test', guest_phone = '07700900222', notes = 'Window seat'
  where id = bk6;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  wl2 := public.spa_save_waitlist(org_a, null, loc, jsonb_build_object('on_date', d5, 'guest_name', 'Wait Two',
    'guest_email', 'wait2@example.test', 'guest_phone', '07700900333'));
  reset role;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (uv, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          'spab-v-' || sfx || '@example.test', now(), now(), now());
  insert into public.roles (organisation_id, key, name) values (org_a, 'spa_viewer_' || sfx, 'Spa viewer') returning id into role_v;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, role_v, 'spa.view');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uv, role_v) returning id into mv;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mv, loc, dep_spa);
  c_v := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  select count(*) into n from public.spa_bookings where id = bk6;
  ok := pg_temp.fails('select guest_email from public.spa_bookings', '42501')
        and pg_temp.fails('select guest_phone from public.spa_bookings', '42501')
        and pg_temp.fails('select notes from public.spa_bookings', '42501')
        and pg_temp.fails('select guest_email from public.spa_waitlist', '42501')
        and pg_temp.fails('select guest_phone from public.spa_waitlist', '42501')
        and pg_temp.fails('select notes from public.spa_waitlist', '42501');
  reset role;
  if n <> 1 or not ok then
    raise exception 'SPA BOOKING TEST FAILED: I1 spa.view-only member reads guest contact columns (sees % booking)', n;
  end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.spa_booking_contact(%L, %L)', org_a, bk6), '42501')
        and pg_temp.fails(format('select * from public.spa_waitlist_contact(%L, %L)', org_a, array[wl2]), '42501');
  reset role;
  if not ok then raise exception 'SPA BOOKING TEST FAILED: I1 spa.view-only member read contact details by function'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  j := public.spa_booking_contact(org_a, bk6);
  select w.guest_email into s from public.spa_waitlist_contact(org_a, array[wl2]) w where w.id = wl2;
  reset role;
  if j ->> 'guest_email' is distinct from 'tess@example.test' or j ->> 'guest_phone' is distinct from '07700900222'
     or j ->> 'notes' is distinct from 'Window seat' or s is distinct from 'wait2@example.test' then
    raise exception 'SPA BOOKING TEST FAILED: I1 spa.book cannot read contact details (% / %)', j, s;
  end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := pg_temp.fails(format('select public.spa_booking_contact(%L, %L)', org_a, bk6), '42501');
  select count(*) into n from public.spa_waitlist_contact(org_b, array[wl2]);
  reset role;
  if not ok or n <> 0 then raise exception 'SPA BOOKING TEST FAILED: I1 another business read contact details'; end if;
  npass := npass + 1;

  -- R4 A report scoped to two of three spas counts those two only
  insert into public.locations (organisation_id, name) values (org_a, 'Spa Book Annexe') returning id into loc3;
  insert into public.spa_appointments (organisation_id, location_id, source, starts_at, ends_at)
  select org_a, x, 'integration', (rd2 + time '10:00') at time zone 'Europe/London', (rd2 + time '11:00') at time zone 'Europe/London'
  from unnest(array[loc, loc2, loc3]) x;
  update public.spa_appointments set price_pence = 1000, vat_rate_bp = 0
  where organisation_id = org_a and starts_at = (rd2 + time '10:00') at time zone 'Europe/London';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_booking_summary(org_a, array[loc, loc2], rd2, rd2);
  n := (public.spa_booking_summary(org_a, null, rd2, rd2) ->> 'revenue_gross_pence')::int;
  reset role;
  if (j ->> 'revenue_gross_pence')::int <> 2000 or n <> 3000 then
    raise exception 'SPA BOOKING TEST FAILED: R4 two-spa scope % (all spas %)', j ->> 'revenue_gross_pence', n;
  end if;
  npass := npass + 1;

  -- V7 A treatment voucher on a couples package booking always pays for the priced line (the second guest's
  -- line of a couples package is priced 0); twenty bookings so the order of same-time lines can't hide it
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  pkg_c := public.spa_save_package(org_a, null, loc, jsonb_build_object('name', 'Couples escape', 'price_pence', 15000,
    'vat_rate_bp', 2000, 'items', jsonb_build_array(tr1)));
  -- spa_save_package takes one-guest treatments only, but spa_book_booking prices couples package lines (a
  -- packaged treatment can become a couples one later); the fixture puts the couples massage in directly.
  reset role;
  update public.spa_package_items set treatment_id = tr_c where package_id = pkg_c;
  set local role authenticated;
  for i in 0 .. 19 loop
    j := public.spa_issue_voucher(org_a, jsonb_build_object('kind', 'treatment', 'treatment_id', tr_c, 'location_id', loc,
      'expires_on', date '2027-12-31' + later));
    begin
      j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Pair ' || i, 'payment', 'desk',
        'package_id', pkg_c, 'voucher_code', j ->> 'code', 'lines', jsonb_build_array(jsonb_build_object('guest_label', 'Pair',
          'treatment_id', tr_c, 'therapist_ids', jsonb_build_array(mt, mt2), 'room_id', room_c,
          'starts_at', ((date '2027-09-01' + later + i) + time '12:00') at time zone 'Europe/London'))));
      bkc := (j ->> 'booking_id')::uuid;
      if coalesce((select sum(r.amount_pence) from public.spa_voucher_redemptions r where r.booking_id = bkc), 0) <= 0 then
        nfail := nfail + 1;
      end if;
    exception when invalid_parameter_value then
      nfail := nfail + 1;
    end;
  end loop;
  reset role;
  if nfail > 0 then
    raise exception 'SPA BOOKING TEST FAILED: V7 % of 20 couples package bookings could not use a treatment voucher', nfail;
  end if;
  if (select count(*) from public.spa_appointments a join public.spa_bookings b on b.id = a.booking_id
      where b.package_id = pkg_c and a.price_pence = 0) <> 20 then
    raise exception 'SPA BOOKING TEST FAILED: V7 fixture: expected one zero-priced couples line per booking';
  end if;
  npass := npass + 1;

  raise exception 'SPA BOOKING TESTS PASSED (%/51)', npass;
end
$t$;
