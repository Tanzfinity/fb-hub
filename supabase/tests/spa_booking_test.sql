-- Taventra Hub · Spa booking system Phase 1 tests (21/12/2026).
-- Plan: docs/superpowers/plans/2026-12-21-spa-booking.md. Design: docs/superpowers/specs/2026-12-21-spa-booking-design.md.
-- Task 1 (P1–P6): set-up tables (opening hours, closures, equipment, treatment prices and extras, room capacity).
-- Self-rolling-back. success → "SPA BOOKING TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner; um: manager (spa.book, not spa.manage); ut: therapist in Spa; uk: Kitchen member; ub: other business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ut2 uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; dep_spa uuid; dep_kit uuid;
  mm uuid; mt uuid; mk uuid; mt2 uuid;
  room1 uuid; room2 uuid; room_c uuid; room_th uuid; tr1 uuid; tr2 uuid; tr_c uuid; tr_th uuid; eq1 uuid;
  n int; ok boolean; npass int := 0; s text; j jsonb; tbl text;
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

  raise exception 'SPA BOOKING TESTS PASSED (%/6)', npass;
end
$t$;
