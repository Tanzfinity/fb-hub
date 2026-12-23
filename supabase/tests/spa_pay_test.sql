-- Taventra Hub · Spa online payments tests (23/12/2026).
-- Plan: docs/superpowers/plans/2026-12-23-spa-online-payments.md.
-- P1–P4 Stripe accounts and what to ask for.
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
  tick uuid; rec record; acct text;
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

  raise exception 'SPA PAY TESTS PASSED (%/4)', npass;
end
$t$;
