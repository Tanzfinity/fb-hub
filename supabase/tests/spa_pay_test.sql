-- Taventra Hub · Spa online payments tests (23/12/2026).
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-payments.md.
-- P1–P4 Stripe accounts and what to ask for. P5–P10 the card step and the hold. P11–P15 what Stripe tells us. P16–P22 fees and refunds. P23–P27 who cancelled, moved visits,
-- checked-in requests, and answers that have not come yet.
-- Self-rolling-back. success → "SPA PAY TESTS PASSED (n/n)". Development database only.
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
  tick uuid; rec record; acct text; paid jsonb; s2 text; i int; fee text; fid uuid;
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

  -- The visit as the guest booked it, not moved since.
  create function pg_temp.visit(p_booking uuid, p_from interval) returns void language plpgsql as $f$
  begin
    update public.spa_appointments set starts_at = now() + p_from, ends_at = now() + p_from + interval '1 hour' where booking_id = p_booking;
    alter table public.spa_payments disable trigger spa_payments_fixed;
    update public.spa_payments set agreed_starts_at = now() + p_from where booking_id = p_booking and parent_id is null;
    alter table public.spa_payments enable trigger spa_payments_fixed;
  end $f$;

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
         'spap-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, ut2, uk, ub]) as u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Spa Pay A', 'spap-a-' || sfx, '{hotel}', 'Spa Pay Hotel');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Pay B', 'spap-b-' || sfx, '{hotel}', 'Other Hotel');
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
  acct := 'acct_Test' || sfx;
  good := jsonb_build_object('enabled', true, 'slug', slug, 'phone', '020 7946 0000', 'policy_text', 'Please give 24 hours notice.',
    'privacy_url', 'https://hotel.example.co.uk/privacy', 'min_notice_hours', 0, 'days_ahead', 60);
  -- both therapists work 09:00–18:00 on day d
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status)
  select org_a, loc, dep_spa, m, pg_temp.lon(d, '09:00'), pg_temp.lon(d, '18:00'), 'draft' from unnest(array[mt, mt2]) m;
  update public.shifts set status = 'published', published_at = now() where organisation_id = org_a;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_online(org_a, loc, good);

  -- P1 Another business reads and saves nothing, and cannot connect Stripe for this spa
  tick := public.spa_pay_connect_begin(org_a, loc);
  reset role;
  select * into rec from public.spa_pay_connect_claim(tick);
  if rec.location_id is distinct from loc or rec.organisation_id <> org_a or rec.stripe_account is not null or rec.business_name <> 'Spa Pay A' then
    raise exception 'SPA PAY TEST FAILED: P1 ticket %', rec; end if;
  if public.spa_pay_account_save(loc, acct, false) <> acct then raise exception 'SPA PAY TEST FAILED: P1 account not saved'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if (select count(*) from public.spa_pay_accounts where stripe_account = acct) <> 1 then
    raise exception 'SPA PAY TEST FAILED: P1 the spa cannot see its own account'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if exists (select 1 from public.spa_pay_accounts) then raise exception 'SPA PAY TEST FAILED: P1 account crosses businesses'; end if;
  if not pg_temp.fails(format('select public.spa_save_pay(%L, %L, ''none'', 25, 50)', org_a, loc), '42501')
     or not pg_temp.fails(format('select public.spa_save_pay(%L, %L, ''none'', 25, 50)', org_b, loc), '42501')
     or not pg_temp.fails(format('select public.spa_pay_connect_begin(%L, %L)', org_a, loc), '42501') then
    raise exception 'SPA PAY TEST FAILED: P1 another business changed payments'; end if;
  reset role;
  -- a ticket works once, for two minutes
  if exists (select 1 from public.spa_pay_connect_claim(tick)) or exists (select 1 from public.spa_pay_connect_claim(gen_random_uuid())) then
    raise exception 'SPA PAY TEST FAILED: P1 ticket used twice'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  tick := public.spa_pay_connect_begin(org_a, loc);
  update private.spa_pay_tickets set created_at = now() - interval '3 minutes' where id = tick;
  if exists (select 1 from public.spa_pay_connect_claim(tick)) then raise exception 'SPA PAY TEST FAILED: P1 old ticket'; end if;
  -- an account is never swapped for another, nor shared between spas
  if public.spa_pay_account_save(loc, 'acct_Other' || sfx, true) <> acct
     or (select charges_enabled from public.spa_pay_accounts where location_id = loc) then
    raise exception 'SPA PAY TEST FAILED: P1 account swapped'; end if;
  if not pg_temp.fails(format('select public.spa_pay_account_save(%L, %L, true)', loc_b, acct), '23505') then
    raise exception 'SPA PAY TEST FAILED: P1 one account for two businesses'; end if;
  npass := npass + 1;

  -- P2 Asking for a card needs a Stripe account that can take payments; "nothing" always saves
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach s in array array['guarantee', 'deposit', 'full'] loop
    if not pg_temp.fails(format('select public.spa_save_pay(%L, %L, %L, 25, 50)', org_a, loc, s), '22023') then
      raise exception 'SPA PAY TEST FAILED: P2 % without Stripe', s; end if;
  end loop;
  perform public.spa_save_pay(org_a, loc, 'none', 25, 50);
  reset role;
  if public.spa_pay_account_state('acct_Unknown' || sfx, true) or not public.spa_pay_account_state(acct, true) then
    raise exception 'SPA PAY TEST FAILED: P2 account state'; end if;
  set local role authenticated;
  foreach s in array array['guarantee', 'deposit', 'full'] loop
    perform public.spa_save_pay(org_a, loc, s, 25, 50);
    if (select x.online_pay from public.spa_settings x where x.location_id = loc) <> s then
      raise exception 'SPA PAY TEST FAILED: P2 % not saved', s; end if;
  end loop;
  -- saving the booking rules leaves the payment choice alone
  perform public.spa_save_online(org_a, loc, good);
  if (select (x.online_pay, x.online_deposit_percent, x.online_fee_percent) is distinct from ('full'::text, 25, 50) or x.online_pay_set_at is null
      from public.spa_settings x where x.location_id = loc) then raise exception 'SPA PAY TEST FAILED: P2 choice lost'; end if;
  reset role;
  npass := npass + 1;

  -- P2 (cont.) A business that disconnects Stripe can connect again; its choice is kept for when it does
  begin
    if not public.spa_pay_account_state(acct, null) then raise exception 'SPA PAY TEST FAILED: P2 disconnect'; end if;
    if exists (select 1 from public.spa_pay_accounts where location_id = loc)
       or public.spa_pay_account_save(loc, 'acct_Again' || sfx, false) <> 'acct_Again' || sfx
       or (select online_pay from public.spa_settings where location_id = loc) <> 'full' then
      raise exception 'SPA PAY TEST FAILED: P2 connect again'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- P3 spa.book alone changes nothing and sees no account; nobody writes directly; only the service role reports for Stripe
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  if not pg_temp.fails(format('select public.spa_save_pay(%L, %L, ''none'', 25, 50)', org_a, loc), '42501')
     or not pg_temp.fails(format('select public.spa_pay_connect_begin(%L, %L)', org_a, loc), '42501') then
    raise exception 'SPA PAY TEST FAILED: P3 spa.book changed payments'; end if;
  if exists (select 1 from public.spa_pay_accounts) then raise exception 'SPA PAY TEST FAILED: P3 spa.book sees the account'; end if;
  reset role;
  if has_table_privilege('anon', 'public.spa_pay_accounts', 'select')
     or has_table_privilege('authenticated', 'public.spa_pay_accounts', 'insert,update,delete')
     or has_function_privilege('anon', 'public.spa_save_pay(uuid,uuid,text,integer,integer)', 'execute')
     or has_function_privilege('anon', 'public.spa_pay_connect_begin(uuid,uuid)', 'execute') then
    raise exception 'SPA PAY TEST FAILED: P3 grants'; end if;
  foreach s in array array['public.spa_pay_connect_claim(uuid)', 'public.spa_pay_account_save(uuid,text,boolean)',
      'public.spa_pay_account_state(text,boolean)'] loop
    if has_function_privilege('anon', s, 'execute') or has_function_privilege('authenticated', s, 'execute')
       or not has_function_privilege('service_role', s, 'execute') then raise exception 'SPA PAY TEST FAILED: P3 grant on %', s; end if;
  end loop;
  -- charging a guest's card is for owners and general managers
  if (select array_agg(p.role_key order by p.role_key) from public.role_template_permissions p where p.permission_key = 'spa.charge')
       is distinct from array['general_manager', 'owner']
     or (select array_agg(x.key order by x.key) from public.role_permissions p join public.roles x on x.id = p.role_id
         where p.organisation_id = org_a and p.permission_key = 'spa.charge') is distinct from array['general_manager', 'owner'] then
    raise exception 'SPA PAY TEST FAILED: P3 who holds spa.charge'; end if;
  npass := npass + 1;

  -- P4 Limits: a fee of 0 to 50%, a deposit of 1 to 100%; a card guarantee needs a fee to guarantee
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  foreach s in array array['''guarantee'', 25, 51', '''guarantee'', 25, -1', '''guarantee'', 25, 0', '''guarantee'', 25, null',
      '''deposit'', 0, 50', '''deposit'', 101, 50', '''deposit'', null, 50', '''none'', 25, 51', '''all'', 25, 50', 'null, 25, 50'] loop
    if not pg_temp.fails(format('select public.spa_save_pay(%L, %L, %s)', org_a, loc, s), '22023') then
      raise exception 'SPA PAY TEST FAILED: P4 accepted %', s; end if;
  end loop;
  perform public.spa_save_pay(org_a, loc, 'deposit', 1, 0);
  perform public.spa_save_pay(org_a, loc, 'deposit', 100, 50);
  reset role;
  npass := npass + 1;

  -- an easy form check, so the tests are quick
  create or replace function private.access_challenge_bits() returns integer language sql immutable set search_path = '' as 'select 5';

  -- P5 Nothing asked for, or Stripe not ready: booking works as before
  perform set_config('request.jwt.claims', c_o, true);
  perform public.spa_save_pay(org_a, loc, 'none', 25, 50);
  perform public.spa_save_online(org_a, loc, good || '{"auto_confirm":true}');
  req := jsonb_build_object('key', 't:' || tr1, 'party', 1, 'starts_at', pg_temp.lon(d, '10:00'), 'total_pence', 8000,
    'name', 'Sam Hill', 'email', 'sam@example.test', 'phone', '020 7946 0001');
  if public.spa_public_menu(slug) ->> 'payment' <> 'none' or public.spa_public_quote(slug, 't:' || tr1, 1) ->> 'mode' <> 'none' then
    raise exception 'SPA PAY TEST FAILED: P5 nothing asked for'; end if;
  begin
    j := pg_temp.ask(slug, req);
    if j ->> 'status' <> 'confirmed' or j ->> 'ref' is null then raise exception 'SPA PAY TEST FAILED: P5 %', j; end if;
    -- a card is wanted but Stripe has stopped the account: the guest can ask, and staff decide
    perform public.spa_save_pay(org_a, loc, 'guarantee', 25, 50);
    perform public.spa_pay_account_state(acct, false);
    j := pg_temp.ask(slug, req || jsonb_build_object('starts_at', pg_temp.lon(d, '14:00')));
    if public.spa_public_menu(slug) ->> 'payment' <> 'none' or j ->> 'status' <> 'requested' then
      raise exception 'SPA PAY TEST FAILED: P5 stopped account %', j; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- P6 Amounts are worked out here and always rounded down
  perform public.spa_save_pay(org_a, loc, 'deposit', 25, 50);
  j := public.spa_public_quote(slug, 't:' || tr1, 1);
  if (j ->> 'amount_pence')::int <> 2000 or (j ->> 'agreed_pence')::int <> 2000
     or j ->> 'terms' <> 'I agree to pay Spa Pay A £20.00 now as a deposit, and the other £60.00 at the spa. It is refunded in full if I cancel at least 24 hours before my visit. After that, Spa Pay A decides how much to refund.' then
    raise exception 'SPA PAY TEST FAILED: P6 deposit %', j; end if;
  update public.spa_settings set online_deposit_percent = 33 where location_id = loc;
  if (private.spa_pay_quote(loc, 1001)).amount_pence <> 330 then raise exception 'SPA PAY TEST FAILED: P6 rounding'; end if;
  -- under Stripe's smallest payment no card is asked for
  if (private.spa_pay_quote(loc, 90)).mode <> 'none' or (private.spa_pay_quote(loc, 91)).agreed_pence <> 30 then
    raise exception 'SPA PAY TEST FAILED: P6 smallest payment'; end if;
  perform public.spa_save_pay(org_a, loc, 'full', 25, 50);
  j := public.spa_public_quote(slug, 't:' || tr_c, 2);
  if (j ->> 'amount_pence')::int <> 15000 or j ->> 'terms' ~ 'deposit' then raise exception 'SPA PAY TEST FAILED: P6 full %', j; end if;
  perform public.spa_save_pay(org_a, loc, 'guarantee', 25, 50);
  j := public.spa_public_quote(slug, 't:' || tr1, 1);
  if (j ->> 'amount_pence')::int <> 0 or (j ->> 'agreed_pence')::int <> 4000 or public.spa_public_menu(slug) ->> 'payment' <> 'guarantee'
     or j ->> 'terms' <> 'I agree that Spa Pay A may charge my card up to £40.00 if I cancel with less than 24 hours'' notice or do not arrive. Nothing is taken now.' then
    raise exception 'SPA PAY TEST FAILED: P6 guarantee %', j; end if;
  if not pg_temp.fails(format('select public.spa_public_quote(%L, %L, 2)', slug, 't:' || tr1), '22023')
     or not pg_temp.fails(format('select public.spa_public_quote(%L, %L, 1)', slug_b, 't:' || tr1), 'SP404') then
    raise exception 'SPA PAY TEST FAILED: P6 quote for nothing offered'; end if;
  npass := npass + 1;

  -- P9 The guest must have agreed to exactly this amount and these words
  foreach s in array array['{}', '{"agreed_pence":3999}', '{"agreed_terms":"I agree to nothing"}', '{"agreed_pence":null}'] loop
    j2 := req || jsonb_build_object('agreed_pence', 4000, 'agreed_terms', j ->> 'terms') || s::jsonb;
    if s = '{}' then j2 := req; end if;
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, j2), 'SP409') then
      raise exception 'SPA PAY TEST FAILED: P9 accepted %', s; end if;
  end loop;
  req := req || jsonb_build_object('agreed_pence', 4000, 'agreed_terms', j ->> 'terms');
  npass := npass + 1;

  -- P7 A held time is refused to the next guest and to staff, and free once the hold ends
  j := pg_temp.ask(slug, req);
  tok := j ->> 'token';
  if j ->> 'status' <> 'awaiting_payment' or j ? 'ref' or char_length(tok) <> 43
     or (j ->> 'hold_until')::timestamptz <> now() + interval '35 minutes' then raise exception 'SPA PAY TEST FAILED: P7 hold %', j; end if;
  -- there are two therapists, so a second guest fits and a third does not
  if not pg_temp.lon(d, '10:00') = any (public.spa_public_times(slug, d, 't:' || tr1, 1)) then raise exception 'SPA PAY TEST FAILED: P7 room for one more'; end if;
  tok2 := pg_temp.ask(slug, req || '{"email":"alex@example.test"}') ->> 'token';
  if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || '{"email":"jo@example.test"}'), 'SP410')
     or pg_temp.lon(d, '10:00') = any (public.spa_public_times(slug, d, 't:' || tr1, 1)) then
    raise exception 'SPA PAY TEST FAILED: P7 held time given away'; end if;
  begin
    perform public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Desk', 'lines', jsonb_build_array(
      jsonb_build_object('treatment_id', tr1, 'therapist_id', mt, 'room_id', room1, 'starts_at', pg_temp.lon(d, '10:00')))));
    raise exception 'SPA PAY TEST FAILED: P7 staff booked over a hold';
  exception when sqlstate '23P01' then
    if sqlerrm !~ '^An online guest is on the payment page for that time\. It is free again by \d\d:\d\d ' then
      raise exception 'SPA PAY TEST FAILED: P7 staff message %', sqlerrm; end if;
  end;
  -- the link shows the held time, and another guest's link shows only its own
  j := public.spa_public_view(tok);
  if j ->> 'status' <> 'awaiting_payment' or j #>> '{items,0,name}' <> 'Swedish massage' or (j #>> '{payment,terms_amount_pence}')::int <> 4000
     or (j ->> 'can_cancel')::boolean or j::text ~ 'sam@|Sam Hill|7946 0001' then raise exception 'SPA PAY TEST FAILED: P7 view %', j; end if;
  -- letting it go frees it at once; so does the end of the hold
  perform public.spa_public_cancel(tok2);
  if public.spa_public_view(tok2) ->> 'status' <> 'payment_ended' or not pg_temp.fails(format('select public.spa_public_cancel(%L)', tok2), 'SP404')
     or not pg_temp.lon(d, '10:00') = any (public.spa_public_times(slug, d, 't:' || tr1, 1)) then raise exception 'SPA PAY TEST FAILED: P7 let go'; end if;
  begin
    update private.spa_pay_holds set hold_until = now() - interval '1 second';
    update private.spa_pay_hold_lines set hold_until = now() - interval '1 second';
    if exists (select 1 from public.spa_pay_start_claim(tok)) or public.spa_public_view(tok) ->> 'status' <> 'payment_ended'
       or private.spa_slot_problem(org_a, loc, '{}', tr1, mt, room1, pg_temp.lon(d, '10:00'), pg_temp.lon(d, '11:00'), 10, 1) is not null then
      raise exception 'SPA PAY TEST FAILED: P7 ended hold'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  -- a couple holds two therapists and one room; a held guest cannot fill the spa from one address
  begin
    j := public.spa_public_quote(slug, 't:' || tr_c, 2);
    perform pg_temp.ask(slug, req || jsonb_build_object('key', 't:' || tr_c, 'party', 2, 'total_pence', 15000, 'email', 'two@example.test',
      'starts_at', pg_temp.lon(d, '14:00'), 'agreed_pence', 7500, 'agreed_terms', j ->> 'terms'));
    if (select (count(distinct l.therapist_id), count(distinct l.room_id), count(*)) from private.spa_pay_hold_lines l
        where l.starts_at = pg_temp.lon(d, '14:00')) is distinct from (2::bigint, 1::bigint, 2::bigint) then
      raise exception 'SPA PAY TEST FAILED: P7 couple'; end if;
    perform pg_temp.ask(slug, req || jsonb_build_object('starts_at', pg_temp.lon(d, '12:00')));
    perform pg_temp.ask(slug, req || jsonb_build_object('starts_at', pg_temp.lon(d, '16:00')));
    if not pg_temp.fails(format('select pg_temp.ask(%L, %L)', slug, req || jsonb_build_object('starts_at', pg_temp.lon(d, '12:00'))), 'SP429') then
      raise exception 'SPA PAY TEST FAILED: P7 a fourth hold for one address'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  -- the Edge Function gets what Stripe needs, once Stripe can take payments, and keeps the first page it opened
  select * into rec from public.spa_pay_start_claim(tok);
  if rec.stripe_account <> acct or rec.mode <> 'guarantee' or rec.amount_pence <> 0 or rec.guest_email <> 'sam@example.test'
     or rec.expires_at <> now() + interval '32 minutes' or rec.stripe_session is not null then raise exception 'SPA PAY TEST FAILED: P7 claim %', rec; end if;
  perform public.spa_pay_start_save(rec.hold_id, 'cs_test_1' || sfx);
  perform public.spa_pay_start_save(rec.hold_id, 'cs_test_2' || sfx);
  if (select c.stripe_session from public.spa_pay_start_claim(tok) c) <> 'cs_test_1' || sfx
     or exists (select 1 from public.spa_pay_start_claim(tok2)) or exists (select 1 from public.spa_pay_start_claim(repeat('a', 43))) then
    raise exception 'SPA PAY TEST FAILED: P7 page kept'; end if;
  foreach s in array array['public.spa_pay_start_claim(text)', 'public.spa_pay_start_save(uuid,text)'] loop
    if has_function_privilege('anon', s, 'execute') or has_function_privilege('authenticated', s, 'execute')
       or not has_function_privilege('service_role', s, 'execute') then raise exception 'SPA PAY TEST FAILED: P7 grant on %', s; end if;
  end loop;
  npass := npass + 1;

  -- P8 A held time is no booking: staff lists, reports and the Action Centre read bookings and appointments only
  if exists (select 1 from public.spa_bookings where organisation_id = org_a) or exists (select 1 from public.spa_appointments where organisation_id = org_a) then
    raise exception 'SPA PAY TEST FAILED: P8 a hold became a booking'; end if;
  -- it never marks a real booking as a clash, and the nightly job blanks the guest after a day
  begin
    perform set_config('request.jwt.claims', c_o, true);
    j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Pat', 'lines', jsonb_build_array(
      jsonb_build_object('treatment_id', tr1, 'therapist_id', mt, 'room_id', room1, 'starts_at', pg_temp.lon(d, '14:00')))));
    -- as an import from a booking system would leave it: on top of the held time
    update public.spa_appointments a set starts_at = l.starts_at, ends_at = l.ends_at, therapist_id = l.therapist_id, room_id = l.room_id
    from private.spa_pay_hold_lines l where a.booking_id = (j ->> 'booking_id')::uuid;
    perform private.spa_refresh_clash(loc, pg_temp.lon(d, '10:00'), pg_temp.lon(d, '11:00'));
    if (select a.clash from public.spa_appointments a where a.booking_id = (j ->> 'booking_id')::uuid) then
      raise exception 'SPA PAY TEST FAILED: P8 clash with a hold'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  begin
    update private.spa_pay_holds set created_at = now() - interval '25 hours', hold_until = now() - interval '24 hours';
    update private.spa_pay_hold_lines set hold_until = now() - interval '24 hours';
    perform private.spa_guest_purge((now() at time zone 'Europe/London')::date);
    if exists (select 1 from private.spa_pay_holds where details is not null or guest_email is not null) or exists (select 1 from private.spa_pay_hold_lines)
       or not exists (select 1 from private.spa_pay_holds) then raise exception 'SPA PAY TEST FAILED: P8 details kept'; end if;
    update private.spa_pay_holds set created_at = now() - interval '31 days';
    perform private.spa_guest_purge((now() at time zone 'Europe/London')::date);
    if exists (select 1 from private.spa_pay_holds) then raise exception 'SPA PAY TEST FAILED: P8 holds kept'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- P10 What was agreed cannot be changed; staff read payments at their spa, others nothing, nobody writes
  perform set_config('request.jwt.claims', c_o, true);
  j := public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Pat', 'lines', jsonb_build_array(
    jsonb_build_object('treatment_id', tr2, 'therapist_id', mt, 'room_id', room1, 'starts_at', pg_temp.lon(d, '16:00')))));
  insert into public.spa_payments (organisation_id, location_id, booking_id, kind, amount_pence, state, terms_text, terms_amount_pence,
    terms_notice_hours, agreed_at, agreed_starts_at, card_last4, stripe_account)
  values (org_a, loc, (j ->> 'booking_id')::uuid, 'guarantee', 0, 'saved', 'I agree', 2000, 24, now(), now() + interval '3 days', '4242', acct) returning id into bk;
  foreach s in array array['terms_text = ''x''', 'terms_amount_pence = 1', 'terms_notice_hours = 1', 'agreed_at = now() - interval ''1 day''', 'agreed_starts_at = now()',
      'amount_pence = 5', 'kind = ''full''', 'booking_id = null'] loop
    if not pg_temp.fails(format('update public.spa_payments set %s where id = %L', s, bk), '55000') then
      raise exception 'SPA PAY TEST FAILED: P10 changed %', s; end if;
  end loop;
  update public.spa_payments set state = 'failed' where id = bk;
  -- anyone at the spa who takes bookings, therapists included, can tell a guest what was paid
  foreach s in array array[c_o, c_m, c_t] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    if (select count(*) from public.spa_payments x where x.id = bk and x.card_last4 = '4242') <> 1 then raise exception 'SPA PAY TEST FAILED: P10 staff cannot see it'; end if;
    if not pg_temp.fails('select stripe_customer from public.spa_payments', '42501') then raise exception 'SPA PAY TEST FAILED: P10 Stripe ids shown'; end if;
    reset role;
  end loop;
  foreach s in array array[c_b, c_k] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    if exists (select id from public.spa_payments) then raise exception 'SPA PAY TEST FAILED: P10 seen by %', s; end if;
    reset role;
  end loop;
  if has_table_privilege('authenticated', 'public.spa_payments', 'insert,update,delete') or has_any_column_privilege('anon', 'public.spa_payments', 'select') then
    raise exception 'SPA PAY TEST FAILED: P10 grants'; end if;
  if exists (select 1 from public.audit_logs a where a.organisation_id = org_a and a.entity_type = 'spa_payments' and a.changes::text ~ '4242|stripe_customer') then
    raise exception 'SPA PAY TEST FAILED: P10 card in the audit log'; end if;
  npass := npass + 1;

  -- P11–P15 share one held time with a deposit of £20.00 and Stripe's page open
  perform set_config('request.jwt.claims', c_o, true);
  delete from public.spa_payments where organisation_id = org_a;
  perform public.spa_save_pay(org_a, loc, 'deposit', 25, 50);
  j := public.spa_public_quote(slug, 't:' || tr1, 1);
  req := req || jsonb_build_object('starts_at', pg_temp.lon(d, '12:00'), 'email', 'kim@example.test', 'agreed_pence', 2000, 'agreed_terms', j ->> 'terms');
  tok := pg_temp.ask(slug, req) ->> 'token';
  s := 'cs_test_late' || sfx;
  perform public.spa_pay_start_save((select c.hold_id from public.spa_pay_start_claim(tok) c), s);
  paid := '{"amount_pence":2000,"payment_intent":"pi_1","customer":null,"payment_method":"pm_1","card_brand":"visa","card_last4":"4242","card_exp_month":8,"card_exp_year":2030}';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- P14 A message about another business's account, or a page we do not know, changes nothing
  if public.spa_pay_result('evt_0', 'acct_Other1234', s, 'completed', paid) <> 'unknown'
     or public.spa_pay_result('evt_0', acct, 'cs_test_other', 'completed', paid) <> 'unknown'
     or not pg_temp.fails(format('select public.spa_pay_result(''evt_0'', %L, %L, ''completed'', %L)', acct, s, paid || '{"amount_pence":1}'), '22023')
     or public.spa_public_view(tok) ->> 'status' <> 'awaiting_payment'
     or exists (select 1 from public.spa_payments where organisation_id = org_a) then raise exception 'SPA PAY TEST FAILED: P14'; end if;
  npass := npass + 1;

  -- P11 The same message twice, or another one about the same page: one booking and one payment
  begin
    if public.spa_pay_result('evt_1', acct, s, 'completed', paid) <> 'done' or public.spa_pay_result('evt_1', acct, s, 'completed', paid) <> 'repeat'
       or public.spa_pay_result('evt_2', acct, s, 'completed', paid) <> 'repeat' or public.spa_pay_result('evt_3', acct, s, 'expired', null) <> 'repeat'
       or public.spa_pay_result(null, acct, s, 'completed', paid) <> 'repeat' then raise exception 'SPA PAY TEST FAILED: P11 answers'; end if;
    select p.* into rec from public.spa_payments p where p.organisation_id = org_a;
    if (select count(*) from public.spa_payments where organisation_id = org_a) <> 1 or rec.kind <> 'deposit' or rec.state <> 'paid' or rec.amount_pence <> 2000
       or rec.card_last4 <> '4242' or rec.terms_text <> j ->> 'terms' or rec.agreed_at <> now() or rec.agreed_starts_at <> pg_temp.lon(d, '12:00') or rec.stripe_payment_intent <> 'pi_1' then
      raise exception 'SPA PAY TEST FAILED: P11 payment %', rec; end if;
    j2 := public.spa_public_view(tok);
    if j2 ->> 'status' <> 'confirmed' or j2 ->> 'ref' is null or (j2 #>> '{payment,amount_pence}')::int <> 2000 or not (j2 ->> 'can_cancel')::boolean then
      raise exception 'SPA PAY TEST FAILED: P11 view %', j2; end if;
    if (select (b.guest_name, b.guest_email, b.source, b.total_pence, b.created_by is null) from public.spa_bookings b where b.id = rec.booking_id)
         is distinct from ('Sam Hill'::text, 'kim@example.test'::text, 'online'::text, 8000, true)
       or exists (select 1 from private.spa_pay_hold_lines l join private.spa_pay_holds h on h.id = l.hold_id where h.booking_id = rec.booking_id)
       or exists (select 1 from private.spa_pay_holds h where h.booking_id = rec.booking_id and h.details is not null)
       or exists (select 1 from public.spa_appointments a where a.booking_id = rec.booking_id and a.clash) then raise exception 'SPA PAY TEST FAILED: P11 booking'; end if;
    -- old messages are forgotten after 90 days
    update private.spa_pay_events set received_at = now() - interval '91 days';
    perform private.spa_guest_purge((now() at time zone 'Europe/London')::date);
    if exists (select 1 from private.spa_pay_events) then raise exception 'SPA PAY TEST FAILED: P11 events kept'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- P12 The page closed without a card: the time is free, and no payment or booking is left
  begin
    s2 := public.spa_pay_result('evt_1', acct, s, 'expired', null);
    if s2 <> 'done' or public.spa_public_view(tok) ->> 'status' <> 'payment_ended'
       or exists (select 1 from private.spa_pay_hold_lines l where l.starts_at = pg_temp.lon(d, '12:00'))
       or exists (select 1 from public.spa_payments where organisation_id = org_a) then raise exception 'SPA PAY TEST FAILED: P12'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- P13 Paid after the hold ended: kept while the time is free, else refunded in full with no booking
  foreach t in array array['free', 'therapist taken', 'full', 'let go', 'past', 'price'] loop
    begin
      update private.spa_pay_holds set hold_until = now() - interval '1 minute' where stripe_session = s;
      update private.spa_pay_hold_lines l set hold_until = now() - interval '1 minute' from private.spa_pay_holds h where h.id = l.hold_id and h.stripe_session = s;
      perform set_config('request.jwt.claims', c_o, true);
      if t in ('therapist taken', 'full') then
        for x, bk in select l.starts_at, m from private.spa_pay_hold_lines l join private.spa_pay_holds h on h.id = l.hold_id, unnest(array[mt, mt2]) m
            where h.stripe_session = s and (t = 'full' or m = l.therapist_id) loop
          perform public.spa_book_booking(org_a, loc, jsonb_build_object('guest_name', 'Desk', 'lines', jsonb_build_array(
            jsonb_build_object('treatment_id', tr1, 'therapist_id', bk, 'room_id', case when bk = mt then room1 else room2 end, 'starts_at', x))));
        end loop;
      elsif t = 'let go' then
        update private.spa_pay_holds set hold_until = now() + interval '9 minutes' where stripe_session = s;
        perform public.spa_public_cancel(tok);
      elsif t = 'past' then
        update private.spa_pay_holds set starts_at = now() - interval '1 minute' where stripe_session = s;
      elsif t = 'price' then
        update public.spa_treatments set price_pence = 9900 where id = tr1;
      end if;
      perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
      s2 := public.spa_pay_result('evt_1', acct, s, 'completed', paid);
      select count(*) filter (where p.kind = 'deposit' and p.state = 'paid'), count(*) filter (where p.kind = 'refund' and p.state = 'waiting' and p.amount_pence = 2000),
             count(p.booking_id) into n, k, i from public.spa_payments p where p.organisation_id = org_a;
      if t in ('free', 'therapist taken', 'price') then
        if s2 <> 'done' or (n, k, i) <> (1, 0, 1) or public.spa_public_view(tok) ->> 'status' <> 'confirmed'
           or (public.spa_public_view(tok) ->> 'total_pence')::int <> 8000 then raise exception 'SPA PAY TEST FAILED: P13 % % % % %', t, s2, n, k, i; end if;
      else
        if s2 <> 'refund' or (n, k, i) <> (1, 1, 0) or exists (select 1 from public.spa_bookings b where b.organisation_id = org_a and b.source = 'online') then
          raise exception 'SPA PAY TEST FAILED: P13 % % % % %', t, s2, n, k, i; end if;
        if t <> 'past' and (public.spa_public_view(tok) ->> 'status' <> 'payment_refunded'
             or (public.spa_public_view(tok) #>> '{payment,refund_pence}')::int <> 2000) then raise exception 'SPA PAY TEST FAILED: P13 % view', t; end if;
        if public.spa_pay_result('evt_2', acct, s, 'completed', paid) <> 'repeat' then raise exception 'SPA PAY TEST FAILED: P13 % twice', t; end if;
      end if;
      raise exception 'undo' using errcode = 'ZZ001';
    exception when sqlstate 'ZZ001' then null;
    end;
  end loop;
  npass := npass + 1;

  -- P15 Confirmed or a request, as the spa has chosen; a saved card is kept for a later fee
  begin
    update public.spa_settings set online_auto_confirm = false where location_id = loc;
    update private.spa_pay_holds set mode = 'guarantee', amount_pence = 0 where stripe_session = s;
    s2 := public.spa_pay_result('evt_1', acct, s, 'completed', paid || '{"amount_pence":0,"payment_intent":null,"customer":"cus_1"}');
    if s2 <> 'done' or public.spa_public_view(tok) ->> 'status' <> 'requested'
       or (select (p.kind, p.state, p.stripe_customer, p.stripe_payment_method) from public.spa_payments p where p.organisation_id = org_a)
          is distinct from ('guarantee'::text, 'saved'::text, 'cus_1'::text, 'pm_1'::text) then raise exception 'SPA PAY TEST FAILED: P15'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  -- a guest who has come back can ask for the page to be checked, with the whole private link only
  if (select c.stripe_session from public.spa_pay_check_claim(tok) c) <> s or exists (select 1 from public.spa_pay_check_claim(repeat('a', 43))) then
    raise exception 'SPA PAY TEST FAILED: P15 check'; end if;
  foreach s2 in array array['public.spa_pay_result(text,text,text,text,jsonb)', 'public.spa_pay_check_claim(text)'] loop
    if has_function_privilege('anon', s2, 'execute') or has_function_privilege('authenticated', s2, 'execute')
       or not has_function_privilege('service_role', s2, 'execute') then raise exception 'SPA PAY TEST FAILED: P15 grant on %', s2; end if;
  end loop;
  npass := npass + 1;

  -- P16–P19, P22 A fee: only for a no-show or a late cancellation, only up to what was agreed, by the right person, once
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  begin
    update private.spa_pay_holds set mode = 'guarantee', amount_pence = 0, terms_amount_pence = 4000 where stripe_session = s;
    perform public.spa_pay_result('evt_1', acct, s, 'completed', paid || '{"amount_pence":0,"payment_intent":null,"customer":"cus_1"}');
    select p.booking_id into bk from public.spa_payments p where p.organisation_id = org_a;
    fee := format('select public.spa_pay_fee(%L, %L, %%s, %%L)', org_a, bk);
    perform set_config('request.jwt.claims', c_o, true);
    if not pg_temp.fails(format(fee, 4000, 'Did not arrive'), '22023') then raise exception 'SPA PAY TEST FAILED: P17 fee before the visit'; end if;
    begin
      perform public.spa_set_booking_status(org_a, bk, 'cancelled');
      if not pg_temp.fails(format(fee, 4000, 'x'), '22023') or (select p.released_at from public.spa_payments p where p.booking_id = bk) is null
         or (select count(*) from public.spa_payments where booking_id = bk) <> 1 then raise exception 'SPA PAY TEST FAILED: P17 fee after a cancellation in time'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    begin
      update public.spa_bookings set status = 'requested' where id = bk;
      perform pg_temp.visit(bk, '2 hours');
      perform public.spa_set_booking_status(org_a, bk, 'cancelled');
      if not pg_temp.fails(format(fee, 4000, 'x'), '22023') then raise exception 'SPA PAY TEST FAILED: P17 fee for a declined request'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    foreach t in array array['cancelled', 'no_show'] loop
      begin
        perform pg_temp.visit(bk, case t when 'no_show' then interval '-20 minutes' else '2 hours' end);
        if t = 'cancelled' then perform public.spa_guest_cancel(org_a, bk, 0); else perform public.spa_set_booking_status(org_a, bk, t); end if;
        foreach s2 in array array['4001, ''x''', '29, ''x''', 'null, ''x''', '100, '' ''', '100, null'] loop
          if not pg_temp.fails(format('select public.spa_pay_fee(%L, %L, %s)', org_a, bk, s2), '22023') then raise exception 'SPA PAY TEST FAILED: P16 took %', s2; end if;
        end loop;
        foreach s2 in array array[c_m, c_t, c_k, c_b] loop
          perform set_config('request.jwt.claims', s2, true);
          if not pg_temp.fails(format(fee, 4000, 'x'), '42501') or not pg_temp.fails(replace(format(fee, 1, 'x'), 'pay_fee', 'pay_refund'), '42501') then
            raise exception 'SPA PAY TEST FAILED: P18 %', s2; end if;
        end loop;
        perform set_config('request.jwt.claims', c_o, true);
        set local role authenticated;
        fid := public.spa_pay_fee(org_a, bk, 3500, ' Did not arrive ');
        reset role;
        if not pg_temp.fails(format(fee, 100, 'x'), '23505') then raise exception 'SPA PAY TEST FAILED: P19 second fee'; end if;
        select * into rec from public.spa_pay_run_claim(fid);
        if rec.kind <> 'fee' or rec.amount_pence <> 3500 or rec.customer <> 'cus_1' or rec.payment_method <> 'pm_1' or rec.stripe_account <> acct
           or rec.booking_ref is null or exists (select 1 from public.spa_pay_run_claim(fid)) or exists (select 1 from public.spa_pay_run_claim(null)) then
          raise exception 'SPA PAY TEST FAILED: P19 claim %', rec; end if;
        -- a refused card can be tried again, by a person; an unanswered one cannot
        perform public.spa_pay_run_save(fid, 'failed', null, 'card_declined');
        if (select p.failure_code from public.spa_payments p where p.id = fid) <> 'card_declined' then raise exception 'SPA PAY TEST FAILED: P19 refused'; end if;
        fid := public.spa_pay_fee(org_a, bk, 3500, 'Second try');
        perform public.spa_pay_run_save(fid, 'paid', 'pi_fee', null);
        perform public.spa_pay_run_save(fid, 'failed', null, 'late answer');
        if (select (p.state, p.stripe_payment_intent) from public.spa_payments p where p.id = fid) is distinct from ('paid'::text, 'pi_fee'::text) then
          raise exception 'SPA PAY TEST FAILED: P19 paid'; end if;
        -- a fee can be given back, and never more than it
        if not pg_temp.fails(replace(format(fee, 3501, 'x'), 'pay_fee', 'pay_refund'), '22023') then raise exception 'SPA PAY TEST FAILED: P20 fee refund'; end if;
        perform public.spa_pay_refund(org_a, bk, 3500, 'Goodwill');
        if (public.spa_public_view(tok) #>> '{payment,fee_pence}')::int <> 3500 then raise exception 'SPA PAY TEST FAILED: P19 guest view'; end if;
        select count(*) into n from public.audit_logs a where a.organisation_id = org_a and a.entity_type = 'spa_payments' and a.action = 'insert'
          and a.actor_id = uo and a.changes ->> 'kind' = 'fee' and a.changes ->> 'amount_pence' = '3500' and a.changes ->> 'reason' = 'Did not arrive';
        if n <> 1 or exists (select 1 from public.audit_logs a where a.organisation_id = org_a and a.entity_type = 'spa_payments'
             and a.changes::text ~ 'ending 4242|"4242"|cus_1|pm_1|pi_fee|visa|acct_') then raise exception 'SPA PAY TEST FAILED: P22 audit %', n; end if;
        -- erasing the guest forgets the card, and nothing more can be charged
        perform public.spa_booking_erase(org_a, bk);
        if exists (select 1 from public.spa_payments p where p.booking_id = bk and (p.card_last4 is not null or p.stripe_customer is not null or p.reason is not null)) then
          raise exception 'SPA PAY TEST FAILED: P22 card kept'; end if;
        raise exception 'undo' using errcode = 'ZZ002';
      exception when sqlstate 'ZZ002' then null;
      end;
    end loop;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 5;

  -- P20, P21 Refunds: by themselves when declined, unanswered or cancelled in time; else a manager decides, never past what was paid
  begin
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    perform public.spa_pay_result('evt_1', acct, s, 'completed', paid);
    select p.booking_id into bk from public.spa_payments p where p.organisation_id = org_a;
    -- counts the calls instead of making them
    perform set_config('spap.woken', '0', true);
    create or replace function private.spa_pay_wake() returns void language plpgsql security definer set search_path = '' as
      $w$ begin perform set_config('spap.woken', (current_setting('spap.woken')::int + 1)::text, true); end $w$;
    foreach t in array array['guest', 'staff', 'phoned', 'staff late', 'declined', 'unanswered', 'late', 'no_show', 'part'] loop
      begin
        perform set_config('request.jwt.claims', c_o, true);
        if t in ('late', 'staff late', 'no_show', 'declined', 'unanswered') then perform pg_temp.visit(bk, '2 hours'); end if;
        if t in ('declined', 'unanswered') then update public.spa_bookings set status = 'requested' where id = bk; end if;
        if t = 'part' then perform public.spa_pay_refund(org_a, bk, 500, 'Shorter treatment'); end if;
        if t = 'guest' then perform public.spa_public_cancel(tok);
        elsif t in ('phoned', 'late') then perform public.spa_guest_cancel(org_a, bk, 0);
        elsif t = 'unanswered' then
          perform private.spa_pay_sweep();
          if exists (select 1 from public.spa_payments where booking_id = bk and kind = 'refund') then raise exception 'SPA PAY TEST FAILED: P21 too early'; end if;
          -- the guest may still walk in late, so nothing happens until the visit would be over
          perform pg_temp.visit(bk, '-30 minutes');
          perform private.spa_pay_sweep();
          if exists (select 1 from public.spa_payments where booking_id = bk and kind = 'refund') then raise exception 'SPA PAY TEST FAILED: P21 during the visit'; end if;
          perform pg_temp.visit(bk, '-61 minutes');
          perform private.spa_pay_sweep();
          perform private.spa_pay_sweep();
          -- nobody can accept it with the money already gone
          if (select b.status from public.spa_bookings b where b.id = bk) <> 'cancelled' then raise exception 'SPA PAY TEST FAILED: P21 left open'; end if;
        else perform public.spa_set_booking_status(org_a, bk, case t when 'no_show' then t else 'cancelled' end);
        end if;
        select count(*), coalesce(sum(p.amount_pence), 0) into n, k from public.spa_payments p where p.booking_id = bk and p.kind = 'refund' and p.state = 'waiting';
        if (n, k) <> (case when t in ('late', 'no_show') then 0 when t = 'part' then 2 else 1 end, case when t in ('late', 'no_show') then 0 else 2000 end) then
          raise exception 'SPA PAY TEST FAILED: P21 % % %', t, n, k; end if;
        if t = 'late' then
          perform public.spa_pay_refund(org_a, bk, 1500, 'Half');
          if not pg_temp.fails(format('select public.spa_pay_refund(%L, %L, 501, ''x'')', org_a, bk), '22023')
             or not pg_temp.fails(format('select public.spa_pay_refund(%L, %L, 0, ''x'')', org_a, bk), '22023')
             or not pg_temp.fails(format('select public.spa_pay_fee(%L, %L, 100, ''x'')', org_a, bk), '22023') then raise exception 'SPA PAY TEST FAILED: P20 too much'; end if;
          select * into rec from public.spa_pay_run_claim(null);
          if rec.payment_intent <> 'pi_1' or rec.amount_pence <> 1500 or rec.kind <> 'refund' then raise exception 'SPA PAY TEST FAILED: P20 claim %', rec; end if;
          perform public.spa_pay_run_save(rec.payment_id, 'paid', 're_1', null);
          if not pg_temp.fails(format('select public.spa_pay_refund(%L, %L, 501, ''x'')', org_a, bk), '22023') then raise exception 'SPA PAY TEST FAILED: P20 after paying'; end if;
          -- a refund the bank sends back is told to whoever can deal with it, and its amount can be refunded again
          perform public.spa_pay_refund_failed('acct_Other1234', 're_1', 'expired_or_canceled_card');
          if (select p.state from public.spa_payments p where p.id = rec.payment_id) <> 'paid' then raise exception 'SPA PAY TEST FAILED: P20 other account'; end if;
          perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
          perform public.spa_pay_refund_failed(acct, 're_1', 'expired_or_canceled_card');
          if (select array_agg(x.recipient_id) from public.notifications x where x.organisation_id = org_a and x.kind = 'spa.refund_failed') is distinct from array[uo] then
            raise exception 'SPA PAY TEST FAILED: P20 told'; end if;
          perform set_config('request.jwt.claims', c_o, true);
          fid := public.spa_pay_refund(org_a, bk, 2000, 'Again');
          -- with no answer for 20 hours it is not sent again, and a person is told
          update public.spa_payments set state = 'waiting' where id = fid;
          alter table public.spa_payments disable trigger spa_payments_fixed;
          update public.spa_payments set created_at = now() - interval '21 hours' where id = fid;
          alter table public.spa_payments enable trigger spa_payments_fixed;
          if exists (select 1 from public.spa_pay_run_claim(fid)) then raise exception 'SPA PAY TEST FAILED: P20 sent late'; end if;
          perform private.spa_pay_sweep();
          if (select p.failure_code from public.spa_payments p where p.id = fid) <> 'not_confirmed' then raise exception 'SPA PAY TEST FAILED: P20 not confirmed'; end if;
          -- P27 it may have reached the guest, so the same money cannot be sent again from here
          if not pg_temp.fails(format('select public.spa_pay_refund(%L, %L, 1, ''x'')', org_a, bk), '22023') then raise exception 'SPA PAY TEST FAILED: P27'; end if;
        elsif t in ('guest', 'staff') then
          if current_setting('spap.woken')::int <> 1 then
            raise exception 'SPA PAY TEST FAILED: P21 nobody asked to send it'; end if;
        end if;
        raise exception 'undo' using errcode = 'ZZ002';
      exception when sqlstate 'ZZ002' then null;
      end;
    end loop;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  begin
    perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
    update private.spa_pay_holds set mode = 'guarantee', amount_pence = 0, terms_amount_pence = 4000 where stripe_session = s;
    perform public.spa_pay_result('evt_1', acct, s, 'completed', paid || '{"amount_pence":0,"payment_intent":null,"customer":"cus_1"}');
    select p.booking_id into bk from public.spa_payments p where p.organisation_id = org_a;
    fee := format('select public.spa_pay_fee(%L, %L, 4000, ''x'')', org_a, bk);
    perform set_config('request.jwt.claims', c_o, true);

    -- P23 Checking a guest in accepts their request: it is never swept away as unanswered
    begin
      update public.spa_bookings set status = 'requested' where id = bk;
      perform pg_temp.visit(bk, '-5 minutes');
      perform public.spa_set_booking_status(org_a, bk, 'checked_in');
      perform pg_temp.visit(bk, '-3 hours');
      perform private.spa_pay_sweep();
      if (select b.status from public.spa_bookings b where b.id = bk) <> 'confirmed'
         or (select p.released_at from public.spa_payments p where p.booking_id = bk) is not null then raise exception 'SPA PAY TEST FAILED: P23'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    npass := npass + 1;

    -- P24 The spa brings the visit forward: the guest may still cancel free, by link or by phone, until it starts
    begin
      update public.spa_appointments set starts_at = now() + interval '2 hours', ends_at = now() + interval '3 hours' where booking_id = bk;
      j := public.spa_public_view(tok);
      if not (j ->> 'can_cancel')::boolean or (j ->> 'cancel_by')::timestamptz <> now() + interval '2 hours' then raise exception 'SPA PAY TEST FAILED: P24 %', j; end if;
      perform public.spa_guest_cancel(org_a, bk, 0);
      if not pg_temp.fails(fee, '22023') then raise exception 'SPA PAY TEST FAILED: P24 fee'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    -- moved later, the notice counts from the new time
    begin
      perform pg_temp.visit(bk, '2 hours');
      update public.spa_appointments set starts_at = now() + interval '3 days', ends_at = now() + interval '73 hours' where booking_id = bk;
      if not (public.spa_public_view(tok) ->> 'can_cancel')::boolean then raise exception 'SPA PAY TEST FAILED: P24 later'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    npass := npass + 1;

    -- P25 No fee for a no-show before the visit has started, nor when the spa cancelled at the last minute
    begin
      perform public.spa_set_booking_status(org_a, bk, 'no_show');
      if not pg_temp.fails(fee, '22023') then raise exception 'SPA PAY TEST FAILED: P25 before the visit'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    begin
      perform pg_temp.visit(bk, '2 hours');
      perform public.spa_set_booking_status(org_a, bk, 'cancelled');
      if not pg_temp.fails(fee, '22023') or public.spa_public_view(tok) ->> 'cancelled_by' <> 'spa' then raise exception 'SPA PAY TEST FAILED: P25 spa cancelled'; end if;
      raise exception 'undo' using errcode = 'ZZ002';
    exception when sqlstate 'ZZ002' then null;
    end;
    -- the same rights as any other cancellation, and only while the booking is live
    foreach s2 in array array[c_k, c_b] loop
      perform set_config('request.jwt.claims', s2, true);
      if not pg_temp.fails(format('select public.spa_guest_cancel(%L, %L, 0)', org_a, bk), '42501') then raise exception 'SPA PAY TEST FAILED: P25 %', s2; end if;
    end loop;
    perform set_config('request.jwt.claims', c_o, true);
    perform public.spa_guest_cancel(org_a, bk, 0);
    if public.spa_public_view(tok) ->> 'cancelled_by' <> 'guest' or not pg_temp.fails(format('select public.spa_guest_cancel(%L, %L, 0)', org_a, bk), '22023')
       or has_function_privilege('anon', 'public.spa_guest_cancel(uuid,uuid,integer)', 'execute') then raise exception 'SPA PAY TEST FAILED: P25 twice'; end if;
    npass := npass + 1;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;

  -- P26 The hold is over but Stripe has not said how its page ended: the guest is never told that they are not booked
  begin
    update private.spa_pay_holds set hold_until = now() - interval '1 minute' where stripe_session = s;
    if public.spa_public_view(tok) ->> 'status' <> 'payment_checking' then raise exception 'SPA PAY TEST FAILED: P26 %', public.spa_public_view(tok) ->> 'status'; end if;
    update private.spa_pay_holds set stripe_session = null where stripe_session = s;
    if public.spa_public_view(tok) ->> 'status' <> 'payment_ended' then raise exception 'SPA PAY TEST FAILED: P26 no page'; end if;
    raise exception 'undo' using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null;
  end;
  npass := npass + 1;

  -- Stripe pages nobody told us about are looked at after the hold, not again for 10 minutes
  update private.spa_pay_holds set hold_until = now() - interval '1 minute' where stripe_session = s;
  if (select count(*) from public.spa_pay_open_pages() c where c.stripe_session = s) <> 1 then raise exception 'SPA PAY TEST FAILED: P21 open page'; end if;
  if exists (select 1 from public.spa_pay_open_pages()) then raise exception 'SPA PAY TEST FAILED: P21 looked at twice'; end if;
  foreach s2 in array array['public.spa_pay_run_claim(uuid)', 'public.spa_pay_run_save(uuid,text,text,text)', 'public.spa_pay_refund_failed(text,text,text)', 'public.spa_pay_open_pages()'] loop
    if has_function_privilege('anon', s2, 'execute') or has_function_privilege('authenticated', s2, 'execute')
       or not has_function_privilege('service_role', s2, 'execute') then raise exception 'SPA PAY TEST FAILED: P21 grant on %', s2; end if;
  end loop;
  if has_function_privilege('anon', 'public.spa_pay_fee(uuid,uuid,integer,text)', 'execute') or has_function_privilege('anon', 'public.spa_pay_refund(uuid,uuid,integer,text)', 'execute') then
    raise exception 'SPA PAY TEST FAILED: P18 grant'; end if;
  npass := npass + 2;

  raise exception 'SPA PAY TESTS PASSED (%/27)', npass;
end
$t$;
