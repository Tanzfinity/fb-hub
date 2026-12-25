-- Taventra Hub · Spa online booking tests (23/12/2026).
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-booking.md.
-- O1–O4 settings and website addresses; O5–O9 public menu, times and frame list; O10–O14 booking requests;
-- O15–O18 the guest's own booking, the Action Centre and retention; O19–O21 the security review of 23/12/2026.
-- Self-rolling-back. success → "SPA ONLINE TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner; um: manager (spa.book, not spa.manage); ut, ut2: therapists; uk: Kitchen member; ub: other business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ut2 uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; dep_spa uuid; dep_kit uuid; mt uuid; mt2 uuid; mk uuid;
  room1 uuid; room2 uuid; room_c uuid; room_th uuid; tr1 uuid; tr2 uuid; tr_c uuid; tr_th uuid; tr_off uuid; tr_b uuid;
  pkg uuid; pkg_mix uuid; slug text; slug_b text; good jsonb; req jsonb;
  -- d: a day inside the booking window; tests that need fixed dates pass their own "now"
  d date := (now() at time zone 'Europe/London')::date + 10;
  n int; npass int := 0; j jsonb; j2 jsonb; ts timestamptz[]; s text; t text; x timestamptz; bk uuid; k int;
  req19 jsonb; tok text; tok2 text; t0 timestamptz; ms numeric;
  c_anon text := json_build_object('role', 'anon')::text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  create function pg_temp.fails(p_sql text, p_code text) returns boolean language plpgsql as $f$
  begin
    execute p_sql;
    return false;
  exception when others then
    if sqlstate <> p_code then raise notice 'got % (%) for %', sqlstate, sqlerrm, left(p_sql, 120); end if;
    return sqlstate = p_code;
  end $f$;
  create function pg_temp.lon(p_day date, p_time time) returns timestamptz language sql as
    $f$ select (p_day + p_time) at time zone 'Europe/London' $f$;

  -- A website form's call: a challenge from p_age ago, solved here, sent as an anonymous visitor.
  create function pg_temp.ask(p_slug text, p_payload jsonb, p_age interval default interval '10 seconds') returns jsonb language plpgsql as $f$
  declare
    ch text := 'v1.' || floor(extract(epoch from now() - p_age))::bigint || '.' || encode(extensions.gen_random_bytes(16), 'hex');
    sol int := 0;
    sig text := private.access_challenge_sign(ch);
    r jsonb;
  begin
    while not private.access_challenge_solved(ch, sol::text, 6) loop sol := sol + 1; end loop;
    set local role anon;
    r := public.spa_public_request(p_slug, p_payload, ch, sig, sol::text);
    reset role;
    -- refusals after the form check come back as an answer, so that the spent check is kept (O19)
    if r ? 'error' then raise exception 'refused' using errcode = r ->> 'error'; end if;
    return r;
  end $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spao-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, ut2, uk, ub]) as u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Spa Online A', 'spao-a-' || sfx, '{hotel}', 'Spa Online Hotel');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Online B', 'spao-b-' || sfx, '{hotel}', 'Other Hotel');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o, unnest(array['spa', 'rota']) m on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Spa', 'other') returning id into dep_spa;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dep_kit;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, v.u, r.id from (values (um, 'manager'), (ut, 'team_member'), (uk, 'team_member'), (ut2, 'team_member')) v(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = v.k;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mt2 from public.memberships where organisation_id = org_a and user_id = ut2;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mt, loc, dep_spa), (org_a, mt2, loc, dep_spa), (org_a, mk, loc, dep_kit),
    (org_a, (select id from public.memberships where organisation_id = org_a and user_id = um), loc, dep_spa);

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_settings(org_a, loc, dep_spa, 10);
  room1 := public.spa_save_room(org_a, null, loc, 'Room 1', 'treatment', false);
  room2 := public.spa_save_room(org_a, null, loc, 'Room 2', 'treatment', false);
  room_c := public.spa_save_room(org_a, null, loc, 'Couples suite', 'treatment', false);
  room_th := public.spa_save_room(org_a, null, loc, 'Thermal suite', 'thermal', false);
  perform public.spa_save_room_capacity(org_a, room_c, 2);
  perform public.spa_save_room_capacity(org_a, room_th, 4);
  tr1 := public.spa_save_treatment(org_a, null, loc, 'Swedish massage', 60, true, null, false);
  tr2 := public.spa_save_treatment(org_a, null, loc, 'Facial', 30, false, null, false);
  tr_c := public.spa_save_treatment(org_a, null, loc, 'Couples massage', 60, false, null, false);
  tr_th := public.spa_save_treatment(org_a, null, loc, 'Thermal journey', 120, false, null, false);
  tr_off := public.spa_save_treatment(org_a, null, loc, 'Staff only treatment', 60, false, null, false);
  perform public.spa_save_treatment_extras(org_a, tr1, '{"price_pence":8000,"online":true,"room_kinds":["treatment"],"category":"Massage"}');
  perform public.spa_save_treatment_extras(org_a, tr2, '{"price_pence":4000,"online":true,"room_kinds":["treatment"]}');
  perform public.spa_save_treatment_extras(org_a, tr_c, '{"price_pence":7500,"online":true,"guests":2,"room_kinds":["treatment"]}');
  perform public.spa_save_treatment_extras(org_a, tr_th, '{"price_pence":3000,"online":true,"needs_therapist":false,"room_kinds":["thermal"]}');
  perform public.spa_save_treatment_extras(org_a, tr_off, '{"price_pence":5000}');
  perform public.spa_set_therapist_treatments(org_a, mt, array[tr1, tr2, tr_c]);
  perform public.spa_set_therapist_treatments(org_a, mt2, array[tr1, tr2, tr_c]);
  pkg := public.spa_save_package(org_a, null, loc, jsonb_build_object('name', 'Spa day', 'price_pence', 9900, 'online', true,
    'inclusions', 'Lunch', 'items', jsonb_build_array(tr1, tr2)));
  perform public.spa_save_opening_hours(org_a, loc,
    (select jsonb_agg(jsonb_build_object('weekday', w, 'opens', '09:00', 'closes', '18:00')) from generate_series(1, 7) w));
  reset role;
  slug := 'oak-spa-' || sfx;
  slug_b := 'other-spa-' || sfx;
  good := jsonb_build_object('enabled', true, 'slug', slug, 'phone', '020 7946 0000', 'policy_text', 'Please give 24 hours notice.',
    'privacy_url', 'https://hotel.example.co.uk/privacy', 'min_notice_hours', 0, 'days_ahead', 60);
  -- both therapists work 09:00–18:00 on day d
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status)
  select org_a, loc, dep_spa, m, pg_temp.lon(d, '09:00'), pg_temp.lon(d, '18:00'), 'draft' from unnest(array[mt, mt2]) m;
  update public.shifts set status = 'published', published_at = now() where organisation_id = org_a;

  -- O1 Another business sees no addresses and cannot save anything
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_online_sites(org_a, loc, array['https://hotel.example.co.uk', 'https://www.hotel.example.co.uk']);
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if exists (select 1 from public.spa_online_sites) then raise exception 'SPA ONLINE TEST FAILED: O1 addresses cross businesses'; end if;
  if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_a, loc, good), '42501')
     or not pg_temp.fails(format('select public.spa_save_online_sites(%L, %L, %L)', org_a, loc, '{https://evil.example.com}'), '42501')
  then raise exception 'SPA ONLINE TEST FAILED: O1 another business saved'; end if;
  reset role;
  npass := npass + 1;

  -- O2 spa.book alone cannot save; anon has no table access; nobody writes directly
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if (select count(*) from public.spa_online_sites) <> 2 then raise exception 'SPA ONLINE TEST FAILED: O2 manager cannot see addresses'; end if;
  if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_a, loc, good), '42501')
     or not pg_temp.fails(format('select public.spa_save_online_sites(%L, %L, %L)', org_a, loc, '{}'), '42501')
  then raise exception 'SPA ONLINE TEST FAILED: O2 spa.book saved settings'; end if;
  reset role;
  if has_table_privilege('anon', 'public.spa_online_sites', 'select')
     or has_table_privilege('authenticated', 'public.spa_online_sites', 'insert,update,delete')
     or has_function_privilege('anon', 'public.spa_save_online(uuid,uuid,jsonb)', 'execute') then
    raise exception 'SPA ONLINE TEST FAILED: O2 grants';
  end if;
  npass := npass + 1;

  -- O3 Switching on needs a page name, phone, privacy link and a priced online item; addresses are https hosts only
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach s in array array['slug', 'phone', 'privacy_url'] loop
    if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_a, loc, good - s), '22023') then
      raise exception 'SPA ONLINE TEST FAILED: O3 on without %', s; end if;
  end loop;
  foreach j in array array['{"privacy_url":"http://hotel.example.co.uk/p"}'::jsonb, '{"privacy_url":"javascript:alert(1)"}',
      '{"slug":"Not a slug!"}', '{"slug":"manage"}', '{"accent":"red"}', '{"accent":"#fff;}"}', '{"theme":"pink"}', '{"days_ahead":0}', '{"days_ahead":181}',
      '{"min_notice_hours":73}', '{"cancel_hours":169}', '{"daily_limit":0}', '{"phone":"<b>1</b>"}'] loop
    if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_a, loc, good || j), '22023') then
      raise exception 'SPA ONLINE TEST FAILED: O3 accepted %', j; end if;
  end loop;
  foreach s in array array['http://hotel.example.co.uk', 'https://hotel.example.co.uk/spa', 'https://*.example.co.uk', 'https://localhost',
      'https://a.example; script-src *', 'javascript:alert(1)', 'https://user@hotel.example.co.uk'] loop
    if not pg_temp.fails(format('select public.spa_save_online_sites(%L, %L, array[%L])', org_a, loc, s), '22023') then
      raise exception 'SPA ONLINE TEST FAILED: O3 address accepted %', s; end if;
  end loop;
  if not pg_temp.fails(format('select public.spa_save_online_sites(%L, %L, (select array_agg(''https://s'' || g || ''.example.com'') from generate_series(1, 11) g))',
       org_a, loc), '22023') then raise exception 'SPA ONLINE TEST FAILED: O3 eleven addresses'; end if;
  if (select count(*) from public.spa_online_sites) <> 2 then raise exception 'SPA ONLINE TEST FAILED: O3 refused save changed addresses'; end if;
  perform public.spa_save_online(org_a, loc, good || '{"accent":"#0F766E","theme":"dark"}');
  if (select online_accent from public.spa_settings where location_id = loc) <> '#0f766e' then raise exception 'SPA ONLINE TEST FAILED: O3 accent'; end if;
  perform public.spa_save_online(org_a, loc, good);
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_b, loc_b, good || jsonb_build_object('slug', slug_b)), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O3 on with nothing to book'; end if;
  tr_b := public.spa_save_treatment(org_b, null, loc_b, 'Thermal', 60, false, null, false);
  perform public.spa_save_treatment_extras(org_b, tr_b, '{"price_pence":2000,"online":true,"needs_therapist":false}');
  if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_b, loc_b, good), '23505') then
    raise exception 'SPA ONLINE TEST FAILED: O3 page name used twice'; end if;
  perform public.spa_save_online(org_b, loc_b, good || jsonb_build_object('slug', slug_b));
  reset role;
  npass := npass + 1;

  -- O4 The door is shut for: off, module off, grant ended, suspended, archived, unknown
  if (select l.location_id from private.spa_online_location(slug) l) is distinct from loc then raise exception 'SPA ONLINE TEST FAILED: O4 open spa not found'; end if;
  foreach s in array array[
      format('update public.spa_settings set online_enabled = false where location_id = %L', loc),
      format('update public.organisation_modules set disabled_at = now() where organisation_id = %L and module_key = ''spa''', org_a),
      format('update public.subscription_entitlements set valid_from = now() - interval ''2 days'', valid_to = now() - interval ''1 day'' where organisation_id = %L', org_a),
      format('update public.organisations set suspended_at = now() where id = %L', org_a),
      format('update public.organisations set archived_at = now() where id = %L', org_a),
      format('update public.locations set archived_at = now() where id = %L', loc)] loop
    begin
      execute s;
      if exists (select 1 from private.spa_online_location(slug)) then raise exception 'SPA ONLINE TEST FAILED: O4 still open after %', s; end if;
      raise exception 'undo' using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  if exists (select 1 from private.spa_online_location('nobody')) or exists (select 1 from private.spa_online_location(null)) then
    raise exception 'SPA ONLINE TEST FAILED: O4 unknown name'; end if;
  npass := npass + 1;

  -- O5 The menu: exactly these keys, only what is on, live and priced
  perform set_config('request.jwt.claims', c_anon, true);
  set local role anon;
  j := public.spa_public_menu(slug);
  if public.spa_public_menu('nobody') is not null then raise exception 'SPA ONLINE TEST FAILED: O5 unknown spa has a menu'; end if;
  reset role;
  if (select array_agg(o order by o) from jsonb_object_keys(j) o) is distinct from
     array['accent', 'business', 'cancel_hours', 'days_ahead', 'demo', 'items', 'payment', 'phone', 'policy', 'privacy_url', 'request', 'spa', 'theme'] then
    raise exception 'SPA ONLINE TEST FAILED: O5 menu keys %', (select array_agg(o order by o) from jsonb_object_keys(j) o); end if;
  if (select array_agg(i ->> 'key' order by i ->> 'key') from jsonb_array_elements(j -> 'items') i) is distinct from
     (select array_agg(o order by o) from unnest(array['t:' || tr1, 't:' || tr2, 't:' || tr_c, 't:' || tr_th, 'p:' || pkg]) o) then
    raise exception 'SPA ONLINE TEST FAILED: O5 items %', j -> 'items'; end if;
  select i into j2 from jsonb_array_elements(j -> 'items') i where i ->> 'key' = 'p:' || pkg;
  if j2 <> jsonb_build_object('key', 'p:' || pkg, 'kind', 'package', 'name', 'Spa day', 'category', null, 'description', null,
       'inclusions', 'Lunch', 'treatments', jsonb_build_array('Swedish massage', 'Facial'), 'minutes', 90, 'price_pence', 9900,
       'party_min', 1, 'party_max', 4, 'consultation', true) then raise exception 'SPA ONLINE TEST FAILED: O5 package %', j2; end if;
  if exists (select 1 from jsonb_array_elements(j -> 'items') i where i ->> 'key' = 't:' || tr_c and (i ->> 'party_min' <> '2' or i ->> 'party_max' <> '2'))
     or exists (select 1 from jsonb_array_elements(j -> 'items') i where i ->> 'key' = 't:' || tr1 and i ->> 'party_max' <> '1') then
    raise exception 'SPA ONLINE TEST FAILED: O5 party sizes'; end if;
  update public.spa_treatments set price_pence = 0 where id = tr2;
  update public.spa_treatments set archived_at = now() where id = tr_th;
  j := public.spa_public_menu(slug);
  if (select count(*) from jsonb_array_elements(j -> 'items')) <> 3 then raise exception 'SPA ONLINE TEST FAILED: O5 unpriced or archived item shown'; end if;
  update public.spa_treatments set price_pence = 4000 where id = tr2;
  update public.spa_treatments set archived_at = null where id = tr_th;
  npass := npass + 1;

  -- O6 Times follow the diary: shifts, leave, blocks, other bookings, places, party size
  ts := private.spa_online_starts(slug, d, 't:' || tr1, 1, now());
  if cardinality(ts) <> 33 or ts[1] <> pg_temp.lon(d, '09:00') or ts[33] <> pg_temp.lon(d, '17:00') then
    raise exception 'SPA ONLINE TEST FAILED: O6 open day % %', cardinality(ts), ts; end if;
  if cardinality(private.spa_online_starts(slug, d + 1, 't:' || tr1, 1, now())) <> 0 then raise exception 'SPA ONLINE TEST FAILED: O6 day with no shifts'; end if;
  if cardinality(private.spa_online_starts(slug, d + 1, 't:' || tr_th, 1, now())) = 0 then raise exception 'SPA ONLINE TEST FAILED: O6 session needs no shift'; end if;
  begin
    perform set_config('request.jwt.claims', c_o, true);
    -- one therapist on leave, the other blocked 09:00–12:00
    insert into public.leave_types (organisation_id, name, needs_approval) values (org_a, 'Spa test leave', false) returning id into bk;
    perform set_config('request.jwt.claims', c_t, true);  -- the therapist's own request
    insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, status)
    values (org_a, mt, bk, d, d, 'approved');
    perform set_config('request.jwt.claims', c_o, true);
    if not exists (select 1 from public.leave_requests where membership_id = mt and status = 'approved') then
      raise exception 'SPA ONLINE TEST FAILED: fixture leave is not approved'; end if;
    insert into public.spa_blocks (organisation_id, location_id, department_id, therapist_id, starts_at, ends_at, reason)
    values (org_a, loc, dep_spa, mt2, pg_temp.lon(d, '09:00'), pg_temp.lon(d, '12:00'), 'Training');
    ts := private.spa_online_starts(slug, d, 't:' || tr1, 1, now());
    if ts[1] <> pg_temp.lon(d, '12:00') then raise exception 'SPA ONLINE TEST FAILED: O6 leave and block ignored %', ts[1]; end if;
    if cardinality(private.spa_online_starts(slug, d, 't:' || tr_c, 2, now())) <> 0 then raise exception 'SPA ONLINE TEST FAILED: O6 couple with one therapist'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  begin
    -- three places taken in the thermal suite 09:00–11:00; a single booking in the couples suite 09:00–10:00
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    perform public.spa_book_many(org_a, loc, tr_th, room_th, pg_temp.lon(d, '09:00'), '[{"guest_name":"Group","guests":3}]');
    perform public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Solo', 'payment', 'desk', 'lines', jsonb_build_array(
      jsonb_build_object('treatment_id', tr1, 'therapist_id', mt, 'room_id', room_c, 'starts_at', pg_temp.lon(d, '09:00')))));
    reset role;
    if (private.spa_online_starts(slug, d, 't:' || tr_th, 1, now()))[1] <> pg_temp.lon(d, '09:00')
       or (private.spa_online_starts(slug, d, 't:' || tr_th, 2, now()))[1] <> pg_temp.lon(d, '11:00') then
      raise exception 'SPA ONLINE TEST FAILED: O6 places in the suite'; end if;
    -- a guest is never put in a treatment room that someone else is using
    update public.spa_rooms set archived_at = now() where id in (room1, room2);
    if (private.spa_online_starts(slug, d, 't:' || tr1, 1, now()))[1] <> pg_temp.lon(d, '10:00') then
      raise exception 'SPA ONLINE TEST FAILED: O6 two strangers in one treatment room'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  -- a package for two: both guests together, massage then facial, two therapists at each step
  j := private.spa_online_allot(org_a, loc, 'p:' || pkg, 2, pg_temp.lon(d, '10:00'));
  if jsonb_array_length(j) <> 4
     or (select count(distinct (l ->> 'therapist_id')) from jsonb_array_elements(j) l where l ->> 'treatment_id' = tr1::text) <> 2
     or exists (select 1 from jsonb_array_elements(j) l where l ->> 'treatment_id' = tr2::text and (l ->> 'starts_at')::timestamptz <> pg_temp.lon(d, '11:00'))
     or (select count(distinct l ->> 'guest_label') from jsonb_array_elements(j) l) <> 2 then
    raise exception 'SPA ONLINE TEST FAILED: O6 package for two %', j; end if;
  if private.spa_online_allot(org_a, loc, 'p:' || pkg, 3, pg_temp.lon(d, '10:00')) is not null then
    raise exception 'SPA ONLINE TEST FAILED: O6 three guests, two therapists'; end if;
  foreach s in array array[format('select private.spa_online_starts(%L, %L, %L, 5, now())', slug, d, 't:' || tr_th),
      format('select private.spa_online_starts(%L, %L, %L, 0, now())', slug, d, 't:' || tr_th),
      format('select private.spa_online_starts(%L, %L, %L, 1, now())', slug, d, 't:' || tr_c),
      format('select private.spa_online_starts(%L, %L, %L, 2, now())', slug, d, 't:' || tr1),
      format('select private.spa_online_starts(%L, %L, %L, 1, now())', slug, d, 't:' || tr_off),
      format('select private.spa_online_starts(%L, %L, %L, 1, now())', slug, d, 't:' || tr_b),
      format('select private.spa_online_starts(%L, %L, ''rubbish'', 1, now())', slug, d)] loop
    if not pg_temp.fails(s, '22023') then raise exception 'SPA ONLINE TEST FAILED: O6 accepted %', s; end if;
  end loop;
  npass := npass + 1;

  -- O7 Window and clock changes: notice, days ahead, London time, each time once
  if cardinality(private.spa_online_starts(slug, d, 't:' || tr_th, 1, pg_temp.lon(d - 61, '12:00'))) <> 0
     or cardinality(private.spa_online_starts(slug, d, 't:' || tr_th, 1, pg_temp.lon(d + 1, '12:00'))) <> 0 then
    raise exception 'SPA ONLINE TEST FAILED: O7 outside the window'; end if;
  update public.spa_settings set online_min_notice_hours = 24 where location_id = loc;
  if (private.spa_online_starts(slug, d, 't:' || tr_th, 1, pg_temp.lon(d - 1, '12:05')))[1] <> pg_temp.lon(d, '12:15') then
    raise exception 'SPA ONLINE TEST FAILED: O7 notice'; end if;
  update public.spa_settings set online_min_notice_hours = 0 where location_id = loc;
  delete from public.spa_opening_hours where location_id = loc and weekday = 7;
  insert into public.spa_opening_hours (organisation_id, location_id, weekday, opens, closes) values (org_a, loc, 7, '00:30', '12:00');
  foreach x in array array[pg_temp.lon('2027-03-28', '12:00'), pg_temp.lon('2027-10-31', '12:00')] loop
    ts := private.spa_online_starts(slug, (x at time zone 'Europe/London')::date, 't:' || tr_th, 1, x - interval '5 days');
    if (select count(*) from unnest(ts) v) <> (select count(distinct to_char(v at time zone 'Europe/London', 'HH24:MI')) from unnest(ts) v)
       or not (x - interval '3 hours' = any (ts)) or (select max(v) from unnest(ts) v) + interval '2 hours' > x then
      raise exception 'SPA ONLINE TEST FAILED: O7 clock change % %', x, ts; end if;
  end loop;
  -- back to the usual Sunday: d itself can be one
  update public.spa_opening_hours set opens = '09:00', closes = '18:00' where location_id = loc and weekday = 7;
  npass := npass + 1;

  -- O8 One spa's flood stops at 60 calculations a minute and leaves other spas alone; repeats are free
  perform set_config('request.jwt.claims', c_anon, true);
  set local role anon;
  for k in 1..60 loop
    perform public.spa_public_times(slug, d + (k % 15), 't:' || tr_th, 1 + (k / 15) % 4);
  end loop;
  perform public.spa_public_times(slug, d + 1, 't:' || tr_th, 1);
  if not pg_temp.fails(format('select public.spa_public_times(%L, %L, %L, 1)', slug, d, 't:' || tr1), 'SP429') then
    raise exception 'SPA ONLINE TEST FAILED: O8 no limit'; end if;
  perform public.spa_public_times(slug_b, d, 't:' || tr_b, 1);
  reset role;
  delete from private.spa_public_slots;
  npass := npass + 1;

  -- O9 What the public can reach
  set local role anon;
  if public.spa_public_frame(slug) is distinct from array['https://hotel.example.co.uk', 'https://www.hotel.example.co.uk']
     or public.spa_public_frame(slug_b) <> '{}' or public.spa_public_frame('nobody') <> '{}' then
    raise exception 'SPA ONLINE TEST FAILED: O9 frame list'; end if;
  if cardinality(public.spa_public_times(slug, d, 't:' || tr1, 1)) = 0 then raise exception 'SPA ONLINE TEST FAILED: O9 public times'; end if;
  foreach s in array array['spa_settings', 'spa_online_sites', 'spa_rooms', 'spa_treatments', 'spa_bookings', 'spa_appointments', 'spa_packages', 'shifts'] loop
    if not pg_temp.fails('select 1 from public.' || s, '42501') then raise exception 'SPA ONLINE TEST FAILED: O9 anon reads %', s; end if;
  end loop;
  if not pg_temp.fails(format('select private.spa_online_allot(%L, %L, %L, 1, now())', org_a, loc, 't:' || tr1), '42501') then
    raise exception 'SPA ONLINE TEST FAILED: O9 anon reaches private'; end if;
  reset role;
  update public.spa_settings set online_enabled = false where location_id = loc;
  if public.spa_public_frame(slug) <> '{}' or public.spa_public_menu(slug) is not null
     or not pg_temp.fails(format('select public.spa_public_times(%L, %L, %L, 1)', slug, d, 't:' || tr1), 'SP404') then
    raise exception 'SPA ONLINE TEST FAILED: O9 answers while off'; end if;
  update public.spa_settings set online_enabled = true where location_id = loc;
  npass := npass + 1;

  req := jsonb_build_object('key', 't:' || tr1, 'party', 1, 'starts_at', pg_temp.lon(d, '09:00'), 'total_pence', 8000,
    'name', 'Sam Hill', 'email', 'Sam@Example.com', 'phone', '020 7946 0001');

  -- The real strength of the form check, then an easy one so the suite is quick (undone with everything else)
  if (public.spa_public_challenge() ->> 'bits')::int <> 18 then raise exception 'SPA ONLINE TEST FAILED: O13 bits'; end if;
  create or replace function private.access_challenge_bits() returns integer language sql immutable set search_path = '' as 'select 5';

  -- O10 A good request: right status, source, payment, price and VAT; extra keys dropped
  update public.spa_settings set online_auto_confirm = false where location_id = loc;
  j := pg_temp.ask(slug, req || jsonb_build_object('notes', 'Bad back', 'payment', 'desk', 'price_pence', 1, 'source', 'desk', 'voucher_code', 'X'));
  select to_jsonb(b) into j2 from public.spa_bookings b where b.organisation_id = org_a and b.ref = j ->> 'ref';
  if j ->> 'status' <> 'requested' or j2 ->> 'status' <> 'requested' or j2 ->> 'source' <> 'online' or j2 ->> 'payment' <> 'unpaid'
     or j2 ->> 'notes' is not null or (j2 ->> 'total_pence')::int <> 8000 or (j2 ->> 'vat_pence')::int <> 1333
     or j2 ->> 'guest_email' <> 'sam@example.com' or j2 ->> 'department_id' <> dep_spa::text then
    raise exception 'SPA ONLINE TEST FAILED: O10 request %', j2; end if;
  tok := j ->> 'token';
  update public.spa_settings set online_auto_confirm = true where location_id = loc;
  -- a package for two costs two package prices, as the menu says
  j := pg_temp.ask(slug, req || jsonb_build_object('key', 'p:' || pkg, 'party', 2, 'total_pence', 19800, 'email', 'two@example.com', 'starts_at', pg_temp.lon(d, '14:00')));
  if j ->> 'status' <> 'confirmed' or (select total_pence from public.spa_bookings where organisation_id = org_a and ref = j ->> 'ref') <> 19800
     or (select party_size from public.spa_bookings where organisation_id = org_a and ref = j ->> 'ref') <> 2 then
    raise exception 'SPA ONLINE TEST FAILED: O10 package for two'; end if;
  j := pg_temp.ask(slug, req || jsonb_build_object('key', 't:' || tr_c, 'party', 2, 'total_pence', 15000, 'email', 'two@example.com', 'starts_at', pg_temp.lon(d, '11:00')));
  if (select total_pence from public.spa_bookings where organisation_id = org_a and ref = j ->> 'ref') <> 15000 then
    raise exception 'SPA ONLINE TEST FAILED: O10 couple'; end if;
  j := pg_temp.ask(slug, req || jsonb_build_object('key', 't:' || tr_th, 'party', 3, 'total_pence', 9000, 'email', 'three@example.com', 'starts_at', pg_temp.lon(d, '11:00')));
  if (select total_pence from public.spa_bookings where organisation_id = org_a and ref = j ->> 'ref') <> 9000 then
    raise exception 'SPA ONLINE TEST FAILED: O10 session for three'; end if;
  if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || jsonb_build_object('total_pence', 7900)), 'SP409') then
    raise exception 'SPA ONLINE TEST FAILED: O10 old price accepted'; end if;
  update public.spa_settings set online_auto_confirm = false where location_id = loc;
  npass := npass + 1;

  -- O11 The last place goes once (one more therapist is free at the time of the first request, then nobody)
  perform pg_temp.ask(slug, req || '{"email":"second@example.com"}');
  select count(*) into n from public.spa_bookings where organisation_id = org_a;
  if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || '{"email":"late@example.com"}'), 'SP410')
     or (select count(*) from public.spa_bookings where organisation_id = org_a) <> n then
    raise exception 'SPA ONLINE TEST FAILED: O11 last place given twice'; end if;
  npass := npass + 1;

  -- O12 Closed, archived, too soon, too far, off the quarter hour: refused, nothing stored
  j := req || jsonb_build_object('email', 'o12@example.com', 'starts_at', pg_temp.lon(d, '16:30'));
  foreach s in array array[
      format('update public.spa_settings set online_enabled = false where location_id = %L|SP404', loc),
      format('update public.spa_treatments set archived_at = now() where id = %L|22023', tr1),
      format('update public.spa_settings set online_min_notice_hours = 72 where location_id = %L|SP410', loc),
      format('update public.spa_settings set online_days_ahead = 1 where location_id = %L|SP410', loc),
      format('delete from public.spa_opening_hours where location_id = %L|SP410', loc),
      format('update public.shifts set status = ''draft'' where organisation_id = %L|SP410', org_a)] loop
    begin
      execute split_part(s, '|', 1);
      x := case when s like '%notice%' then pg_temp.lon((now() at time zone 'Europe/London')::date + 1, '12:00') else pg_temp.lon(d, '16:30') end;
      if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, j || jsonb_build_object('starts_at', x)), split_part(s, '|', 2)) then
        raise exception 'SPA ONLINE TEST FAILED: O12 booked after %', s; end if;
      raise exception 'undo' using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, j || jsonb_build_object('starts_at', pg_temp.lon(d, '16:31'))), 'SP410')
     or (select count(*) from public.spa_bookings where organisation_id = org_a) <> n then
    raise exception 'SPA ONLINE TEST FAILED: O12 stored a refused booking'; end if;
  npass := npass + 1;

  -- O13 Limits: three a day for an email, 20 unanswered, the daily limit; the form check works once
  begin
    for k in 1..3 loop
      perform pg_temp.ask(slug, req || jsonb_build_object('key', 't:' || tr_th, 'total_pence', 3000, 'email', 'often@example.com', 'starts_at', pg_temp.lon(d + k, '09:00')));
    end loop;
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || jsonb_build_object('key', 't:' || tr_th, 'total_pence', 3000,
         'email', 'OFTEN@example.com', 'starts_at', pg_temp.lon(d + 4, '09:00'))), 'SP429') then
      raise exception 'SPA ONLINE TEST FAILED: O13 fourth for one email'; end if;
    update public.spa_bookings set created_at = now() - interval '2 days' where organisation_id = org_a;
    for k in 1..20 - (select count(*) from public.spa_bookings where organisation_id = org_a and status = 'requested') loop
      perform pg_temp.ask(slug, req || jsonb_build_object('key', 't:' || tr_th, 'total_pence', 3000, 'email', 'n' || k || '@example.com', 'starts_at', pg_temp.lon(d + 5 + k, '09:00')));
    end loop;
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || jsonb_build_object('key', 't:' || tr_th, 'total_pence', 3000,
         'email', 'last@example.com', 'starts_at', pg_temp.lon(d + 4, '09:00'))), 'SP429') then
      raise exception 'SPA ONLINE TEST FAILED: O13 21st unanswered'; end if;
    update public.spa_bookings set status = 'confirmed' where organisation_id = org_a;
    update public.spa_settings set online_daily_limit = (select count(*) from public.spa_bookings b
      where b.organisation_id = org_a and b.created_at > now() - interval '1 day') where location_id = loc;
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || jsonb_build_object('key', 't:' || tr_th, 'total_pence', 3000,
         'email', 'last@example.com', 'starts_at', pg_temp.lon(d + 4, '09:00'))), 'SP429') then
      raise exception 'SPA ONLINE TEST FAILED: O13 daily limit'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  j := req || jsonb_build_object('email', 'o13@example.com', 'key', 't:' || tr_th, 'total_pence', 3000, 'starts_at', pg_temp.lon(d + 3, '09:00'));
  if not pg_temp.fails(format('select pg_temp.ask(%L, %L, interval ''3 hours'')', slug, j), '22023')
     or not pg_temp.fails(format('select pg_temp.ask(%L, %L, interval ''0'')', slug, j), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O13 old or instant check'; end if;
  s := 'v1.' || floor(extract(epoch from now() - interval '1 minute'))::bigint || '.' || repeat('ab', 16);
  if not pg_temp.fails(format('select public.spa_public_request(%L, %L, %L, ''forged'', ''1'')', slug, j, s), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O13 forged'; end if;
  k := 0;
  while not private.access_challenge_solved(s, k::text, 6) loop k := k + 1; end loop;
  if not private.access_challenge_solved(s, (k + 1)::text, 6)
     and not pg_temp.fails(format('select public.spa_public_request(%L, %L, %L, %L, %L)', slug, j, s, private.access_challenge_sign(s), k + 1), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O13 unsolved'; end if;
  perform public.spa_public_request(slug, j, s, private.access_challenge_sign(s), k::text);
  if not pg_temp.fails(format('select public.spa_public_request(%L, %L, %L, %L, %L)', slug, j, s, private.access_challenge_sign(s), k), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O13 used twice'; end if;
  npass := npass + 1;

  -- O14 The private link is stored only as a hash nobody can read; bad details are refused
  if tok !~ '^[A-Za-z0-9_-]{43}$' or exists (select 1 from public.spa_bookings b where to_jsonb(b)::text like '%' || tok || '%')
     or not exists (select 1 from public.spa_bookings b where b.cancel_token_hash = encode(extensions.digest(tok, 'sha256'), 'hex'))
     or has_column_privilege('authenticated', 'public.spa_bookings', 'cancel_token_hash', 'select') then
    raise exception 'SPA ONLINE TEST FAILED: O14 token'; end if;
  foreach j2 in array array['{"phone":""}'::jsonb, '{"phone":"call me"}', '{"phone":"((((((("}', '{"email":"nope"}', '{"email":""}', '{"name":" "}',
      '{"party":null}', '{"party":"x"}', '{"starts_at":"soon"}', '{"total_pence":null}', jsonb_build_object('name', repeat('a', 81)),
      jsonb_build_object('name', E'a\nb'), jsonb_build_object('key', 't:' || tr_off), jsonb_build_object('key', null)] loop
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, j || j2), '22023') then
      raise exception 'SPA ONLINE TEST FAILED: O14 accepted %', j2; end if;
  end loop;
  npass := npass + 1;

  -- O15 The private link shows its own booking and no contact details
  tok2 := pg_temp.ask(slug, req || jsonb_build_object('key', 'p:' || pkg, 'party', 1, 'total_pence', 9900, 'email', 'o15@example.com',
    'starts_at', pg_temp.lon(d, '16:00'))) ->> 'token';
  set local role anon;
  j := public.spa_public_view(tok2);
  j2 := public.spa_public_view(tok);
  if public.spa_public_view(null) is not null or public.spa_public_view('') is not null or public.spa_public_view(repeat('A', 43)) is not null
     or public.spa_public_view(tok || 'x') is not null then raise exception 'SPA ONLINE TEST FAILED: O15 wrong link answered'; end if;
  reset role;
  if j ->> 'ref' = j2 ->> 'ref' or j ->> 'status' <> 'requested' or jsonb_array_length(j -> 'items') <> 2 or not (j ->> 'can_cancel')::boolean
     or (j ->> 'cancel_by')::timestamptz <> pg_temp.lon(d - 1, '16:00') or (j ->> 'total_pence')::int <> 9900
     or j::text ~* 'sam|example\.com|7946 0001|Room 1' or j ? 'id' then
    raise exception 'SPA ONLINE TEST FAILED: O15 view %', j; end if;
  begin
    update public.spa_appointments set starts_at = now() - interval '3 hours', ends_at = now() - interval '2 hours'
    where booking_id = (select id from public.spa_bookings where ref = j ->> 'ref' and organisation_id = org_a);
    if public.spa_public_view(tok2) is not null then raise exception 'SPA ONLINE TEST FAILED: O15 link outlives the visit'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- O17 An unanswered request is on the spa team's list, without the guest's name, and goes when it is answered
  select id into bk from public.spa_bookings where ref = j ->> 'ref' and organisation_id = org_a;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select title || severity || link into s from public.action_centre(org_a) where kind = 'spa_online_request' and ref_id = bk;
  reset role;
  if s is distinct from 'Swedish massage · ' || to_char(d, 'DD/MM') || ' 16:002/spa/bookings/' || (j ->> 'ref') then
    raise exception 'SPA ONLINE TEST FAILED: O17 item %', s; end if;
  foreach t in array array[c_k, c_b] loop
    perform set_config('request.jwt.claims', t, true);
    set local role authenticated;
    if exists (select 1 from public.action_centre(case when t = c_b then org_b else org_a end) where kind = 'spa_online_request') then
      raise exception 'SPA ONLINE TEST FAILED: O17 shown to %', t; end if;
    reset role;
  end loop;
  update public.spa_bookings set created_at = now() - interval '25 hours' where id = bk;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if (select severity from public.action_centre(org_a) where kind = 'spa_online_request' and ref_id = bk) <> 1 then
    raise exception 'SPA ONLINE TEST FAILED: O17 old request not critical'; end if;
  perform public.spa_set_booking_status(org_a, bk, 'confirmed');
  if exists (select 1 from public.action_centre(org_a) where kind = 'spa_online_request' and ref_id = bk) then
    raise exception 'SPA ONLINE TEST FAILED: O17 item stays after accepting'; end if;
  reset role;
  if public.spa_public_view(tok2) ->> 'status' <> 'confirmed' then raise exception 'SPA ONLINE TEST FAILED: O17 guest does not see the answer'; end if;
  npass := npass + 1;

  -- O16 The guest cancels: slot free again, once only, not after the notice or check-in; staff cannot then accept it
  begin
    update public.spa_settings set online_cancel_hours = 168 where location_id = loc;
    update public.spa_appointments set starts_at = starts_at - interval '5 days', ends_at = ends_at - interval '5 days' where booking_id = bk;
    if not pg_temp.fails(format('select public.spa_public_cancel(%L)', tok2), 'SP409') then raise exception 'SPA ONLINE TEST FAILED: O16 after the notice'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  begin
    update public.spa_appointments set status = 'checked_in' where booking_id = bk and treatment_id = tr1;
    if not pg_temp.fails(format('select public.spa_public_cancel(%L)', tok2), 'SP409') then raise exception 'SPA ONLINE TEST FAILED: O16 after check-in'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  perform set_config('request.jwt.claims', c_anon, true);
  set local role anon;
  perform public.spa_public_cancel(tok2);
  if not pg_temp.fails(format('select public.spa_public_cancel(%L)', tok2), 'SP409')
     or not pg_temp.fails(format('select public.spa_public_cancel(%L)', repeat('A', 43)), 'SP404') then
    raise exception 'SPA ONLINE TEST FAILED: O16 cancelled twice'; end if;
  j := public.spa_public_view(tok2);
  perform public.spa_public_cancel(tok);
  reset role;
  if j ->> 'status' <> 'cancelled' or j ->> 'cancelled_by' <> 'guest' or (j ->> 'can_cancel')::boolean or jsonb_array_length(j -> 'items') <> 2
     or exists (select 1 from public.spa_appointments where booking_id = bk and status <> 'cancelled')
     or (select guest_cancelled_at from public.spa_bookings where id = bk) is null then
    raise exception 'SPA ONLINE TEST FAILED: O16 cancel %', j; end if;
  if private.spa_online_allot(org_a, loc, 't:' || tr1, 1, pg_temp.lon(d, '09:00')) is null then
    raise exception 'SPA ONLINE TEST FAILED: O16 the time is not free again'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_set_booking_status(%L, %L, ''confirmed'')', org_a,
       (select id from public.spa_bookings where ref = j2 ->> 'ref' and organisation_id = org_a)), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O16 accepted after the guest cancelled'; end if;
  reset role;
  npass := npass + 1;

  req19 := req || jsonb_build_object('key', 't:' || tr_th, 'total_pence', 3000, 'email', 'o19@example.com', 'starts_at', pg_temp.lon(d + 6, '09:00'));
  -- O19 A form check is spent even when the booking is refused, so one solved check cannot be used to flood the diary
  s := 'v1.' || floor(extract(epoch from now() - interval '1 minute'))::bigint || '.' || repeat('cd', 16);
  k := 0;
  while not private.access_challenge_solved(s, k::text, 6) loop k := k + 1; end loop;
  t := private.access_challenge_sign(s);
  set local role anon;
  j2 := public.spa_public_request(slug, req19 || '{"total_pence":1}', s, t, k::text);
  reset role;
  if j2 <> '{"error":"SP409"}' then raise exception 'SPA ONLINE TEST FAILED: O19 refusal %', j2; end if;
  if not pg_temp.fails(format('select public.spa_public_request(%L, %L, %L, %L, %L)', slug, req19, s, private.access_challenge_sign(s), k), '22023') then
    raise exception 'SPA ONLINE TEST FAILED: O19 spent check used again'; end if;
  -- a refused price or time never tells whether an address has bookings
  begin
    update public.spa_bookings set guest_email = 'busy@example.com', source = 'online', created_at = now() where organisation_id = org_a;
    update public.spa_settings set online_daily_limit = 200 where location_id = loc;
    update public.spa_bookings set status = 'confirmed' where organisation_id = org_a and status = 'requested';
    if (select count(*) from public.spa_bookings where organisation_id = org_a) < 3
       or not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req19 || '{"total_pence":1,"email":"busy@example.com"}'), 'SP409')
       or not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req19 || '{"email":"busy@example.com"}'), 'SP429') then
      raise exception 'SPA ONLINE TEST FAILED: O19 the email limit answers first'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- O20 Closing a spa's page is not cheap: days with nothing to work out do not count, recent answers are used when
  -- the limit is reached, and bookings that staff decline stop counting towards the day
  begin
    delete from private.spa_public_slots;
    set local role anon;
    for k in 1..80 loop
      perform public.spa_public_times(slug, d + 100 + k, 't:' || tr_th, 1);
    end loop;
    ts := public.spa_public_times(slug, d, 't:' || tr_th, 1);
    reset role;
    update private.spa_public_slots set computed_at = now() - interval '5 minutes';
    insert into private.spa_public_slots (location_id, on_date, item_key, party, starts)
    select loc, d + 200 + g, 'x', 1, '{}' from generate_series(1, 60) g;
    set local role anon;
    if cardinality(ts) = 0 or public.spa_public_times(slug, d, 't:' || tr_th, 1) <> ts then
      raise exception 'SPA ONLINE TEST FAILED: O20 recent times not used'; end if;
    reset role;
    update private.spa_public_slots set computed_at = now() - interval '20 minutes' where item_key <> 'x';
    if not pg_temp.fails(format('select public.spa_public_times(%L, %L, %L, 1)', slug, d, 't:' || tr_th), 'SP429') then
      raise exception 'SPA ONLINE TEST FAILED: O20 old times used'; end if;
    update public.spa_bookings set source = 'online', created_at = now(), status = 'cancelled', guest_email = 'x@example.com' where organisation_id = org_a;
    select count(*) into n from public.spa_bookings where organisation_id = org_a;
    update public.spa_settings set online_daily_limit = n where location_id = loc;
    perform pg_temp.ask(slug, req19);
    update public.spa_settings set online_daily_limit = n / 4 where location_id = loc;
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req19 || '{"email":"y@example.com"}'), 'SP429') then
      raise exception 'SPA ONLINE TEST FAILED: O20 no ceiling'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- O21 Every offered time can be booked, whatever minute the spa opens; a page name stays with its first business
  begin
    update public.spa_opening_hours set opens = '09:10' where location_id = loc;
    ts := private.spa_online_starts(slug, d + 7, 't:' || tr_th, 1, now());
    if ts[1] <> pg_temp.lon(d + 7, '09:15') then raise exception 'SPA ONLINE TEST FAILED: O21 first time %', ts[1]; end if;
    perform pg_temp.ask(slug, req19 || jsonb_build_object('starts_at', ts[1]));
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_online(org_a, loc, good || jsonb_build_object('slug', slug || '-new'));
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_save_online(%L, %L, %L)', org_b, loc_b, good), '23505') then
    raise exception 'SPA ONLINE TEST FAILED: O21 a released page name was taken'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_online(org_a, loc, good);
  reset role;
  npass := npass + 1;

  -- O18 Erasing a guest ends the link; old worked-out times go
  update private.spa_public_slots set computed_at = now() - interval '2 days';
  perform private.spa_blank_booking_guest(bk);
  perform private.spa_guest_purge((now() at time zone 'Europe/London')::date);
  if public.spa_public_view(tok2) is not null or public.spa_public_view(tok) is null or exists (select 1 from private.spa_public_slots) then
    raise exception 'SPA ONLINE TEST FAILED: O18 link or times kept'; end if;
  npass := npass + 1;

  raise exception 'SPA ONLINE TESTS PASSED (%/21)', npass;
end
$t$;
