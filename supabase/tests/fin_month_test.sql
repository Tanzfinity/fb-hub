-- Taventra Hub · Finance 4/6: a month worked out from Taventra's own records, against a hand-worked January 2026.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 4.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE MONTH TESTS PASSED (14/14)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid;
  v text; r text; n bigint; passed int := 0; fails text[] := '{}';
  ev1 uuid; ev2 uuid; tr uuid; cn uuid; it1 uuid; it2 uuid; it3 uuid; it4 uuid; j1 uuid; j2 uuid; nt uuid; k text; dep uuid;
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_b);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin kitchen', 'kitchen') returning id into d_kt;

  -- People: ug is the general manager of Site A only; ud is a department manager in its kitchen.
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'general_manager'), (ud, 'department_manager')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, case when m.user_id = ud then d_kt end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, ud);

  execute $f$
    -- Works a month out again and gives one line as "amount status", or "none".
    create function pg_temp.f(p_org uuid, p_loc uuid, p_month date, p_line text) returns text language plpgsql as $b$
    begin
      perform private.fin_work_out_month(p_org, p_loc, p_month);
      return coalesce((select string_agg(coalesce(x.amount_pence::text, 'null') || ' ' || x.status, ', ' order by x.area)
                       from private.fin_month_rows x where x.organisation_id = p_org and x.location_id is not distinct from p_loc
                         and x.month = p_month and x.line = p_line), 'none');
    end $b$ $f$;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_b, 'module', 'finance', 'manual');
  foreach k in array array['staff', 'rota', 'stock', 'events', 'maintenance', 'spa', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k) on conflict do nothing;
  end loop;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'finance');

  -- Takings: the till wins over a typed day, hours win over the same till's day total, the bar's
  -- 01:00 hour belongs to the evening before, practice data never counts.
  insert into public.sales_records (organisation_id, location_id, day, starts_at, stream, source, net_pence) values
    (org, loc, '2026-01-10', null, 'food_drink', 'manual', 100000),
    (org, loc, '2026-01-10', null, 'food_drink', 'square', 120000),
    (org, loc, '2026-01-11', '2026-01-11 12:00+00', 'food_drink', 'square', 50000),
    (org, loc, '2026-01-11', null, 'food_drink', 'square', 50000),
    (org, loc, '2026-02-01', '2026-02-01 01:00+00', 'food_drink', 'square', 3000),
    (org, loc, '2026-02-01', '2026-02-01 12:00+00', 'food_drink', 'square', 9999),
    (org, loc, '2026-01-01', '2026-01-01 02:00+00', 'food_drink', 'square', 4444),
    (org, loc, '2026-01-12', null, 'food_drink', 'mock_epos', 777777),
    (org, loc, '2026-01-05', null, 'rooms', 'manual', 200000),
    (org, loc, '2026-01-15', null, 'spa', 'manual', 5555),
    (org, loc, '2026-01-17', null, 'events', 'manual', 250000);

  -- A wedding: £500 deposit, then a final invoice for the £2,000 left (£2,500 with 20% VAT).
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, completed_at)
  values (org, loc, 'Fin wedding', 'wedding', 'completed', '2026-01-17 12:00+00', '2026-01-17 23:00+00', 50, '2026-01-18 09:00+00') returning id into ev1;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org, loc, 'Fin party', 'party', 'confirmed', '2026-01-24 12:00+00', '2026-01-24 23:00+00', 50);
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org, loc, 'Fin lunch', 'party', 'completed', '2026-03-07 12:00+00', '2026-03-07 15:00+00', 20) returning id into ev2;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values
    (org, loc, ev1, 'deposit', 1, 'FIN-1', '{"vat": {"net_pence": 41667, "vat_pence": 8333}}', 50000, '2025-11-01', '2025-11-08'),
    (org, loc, ev1, 'final', 2, 'FIN-2', '{"vat": {"net_pence": 166667, "vat_pence": 33333}}', 200000, '2026-01-20', '2026-02-20'),
    (org, loc, ev2, 'deposit', 3, 'FIN-3', '{"vat": null}', 10000, '2026-02-01', '2026-02-08');

  -- Spa: only completed treatments, without VAT; not the no-show, the booking still to come or the practice link.
  insert into public.spa_treatments (organisation_id, location_id, name, minutes, price_pence, vat_rate_bp) values (org, loc, 'Fin facial', 60, 6000, 2000) returning id into tr;
  insert into public.integration_connections (organisation_id, location_id, provider, kind) values (org, loc, 'mock_spa_booking', 'spa_booking') returning id into cn;
  insert into public.spa_appointments (organisation_id, location_id, treatment_id, guest_name, starts_at, ends_at, status, price_pence, vat_rate_bp, source, connection_id) values
    (org, loc, tr, 'Ann', '2026-01-20 10:00+00', '2026-01-20 11:00+00', 'completed', 6000, 2000, 'manual', null),
    (org, loc, tr, 'Bea', '2026-01-21 10:00+00', '2026-01-21 11:00+00', 'completed', 10000, 2000, 'manual', null),
    (org, loc, tr, 'Cat', '2026-01-22 10:00+00', '2026-01-22 11:00+00', 'no_show', 6000, 2000, 'manual', null),
    (org, loc, tr, 'Dee', '2026-01-23 10:00+00', '2026-01-23 11:00+00', 'booked', 6000, 2000, 'manual', null),
    (org, loc, tr, 'Eve', '2026-02-02 10:00+00', '2026-02-02 11:00+00', 'completed', 6000, 2000, 'manual', null),
    (org, loc, tr, 'Fay', '2026-01-24 10:00+00', '2026-01-24 11:00+00', 'completed', 6000, 2000, 'integration', cn);

  -- Stock booked in, and some thrown away.
  insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_pence) values (org, loc, 'Fin beef', 'food', 'kg', 400) returning id into it1;
  insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_pence) values (org, loc, 'Fin wine', 'alcohol', 'bottle', 250) returning id into it2;
  insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_pence) values (org, loc, 'Fin boxes', 'packaging', 'each', 15) returning id into it3;
  insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_pence) values (org, loc, 'Fin soap', 'cleaning', 'litre', 500) returning id into it4;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, reason, occurred_at) values
    (org, loc, it1, 'delivery', 2.5, 2.5, 401, null, '2026-01-06 09:00+00'),
    (org, loc, it1, 'delivery', 3, 5.5, 333, null, '2026-01-16 09:00+00'),
    (org, loc, it1, 'delivery', 3, 8.5, 333, null, '2026-02-16 09:00+00'),
    (org, loc, it1, 'waste', -1, 7.5, 400, 'spoiled', '2026-01-17 09:00+00'),
    (org, loc, it2, 'delivery', 12, 12, 250, null, '2026-01-06 09:00+00'),
    (org, loc, it3, 'delivery', 10, 10, 15, null, '2026-01-06 09:00+00'),
    (org, loc, it4, 'delivery', 4, 4, 500, null, '2026-01-06 09:00+00');

  -- Repairs: the cost is stored on the job and again on its note.
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  insert into public.mt_jobs (organisation_id, location_id, title) values (org, loc, 'Fin oven') returning id into j1;
  insert into public.mt_jobs (organisation_id, location_id, title) values (org, loc, 'Fin door') returning id into j2;
  update public.mt_jobs set status = 'fixed', fixed_at = '2026-01-14 10:00+00' where id = j1;
  insert into public.mt_job_notes (organisation_id, job_id, body) values (org, j1, 'Fixed') returning id into nt;
  insert into public.mt_job_costs (organisation_id, location_id, job_id, note_id, cost_pence, recorded_at) values
    (org, loc, j1, null, 7500, '2026-01-14 10:00+00'), (org, loc, j1, nt, 7500, '2026-01-14 10:00+00'), (org, loc, j2, null, 9999, '2026-01-14 10:00+00');

  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Rent', 'line', 'rent', 'net_pence', 180000, 'from_month', '2026-01-01')));
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Insurer', 'bill_date', '2026-01-02', 'to_month', '2026-12-01', 'line', 'insurance', 'net_pence', 1200000)));

  -- F1 each source to the penny
  v := '';
  foreach r in array array['sales_food_drink=173000 ok', 'sales_rooms=200000 ok', 'sales_spa=13333 ok', 'sales_events=208334 ok', 'sales_other=none',
      'stock_food=2002 estimate', 'stock_drink=3000 estimate', 'stock_other=150 estimate', 'cleaning=2000 estimate', 'memo_waste=400 estimate',
      'repairs=7500 estimate', 'rent=180000 ok', 'insurance=100000 ok'] loop
    k := pg_temp.f(org, loc, '2026-01-01', split_part(r, '=', 1));
    if k <> split_part(r, '=', 2) then v := v || ' ' || r || ' got ' || k || ';'; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('F1' || v); end if;

  -- F2 the final invoice is only what was left: the deposit is added back, once
  v := pg_temp.f(org, loc, '2026-01-01', 'sales_events');
  if v = '208334 ok' then passed := passed + 1; else fails := fails || ('F2 ' || v); end if;

  -- F3 the same wedding on the till: the owner of event sales counts it
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'sales_events', 'takings'));
  r := pg_temp.f(org, loc, '2026-01-01', 'sales_events'); if r <> '250000 ok' then v := v || ' till ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, null, null)', org, loc, 'sales_events'));
  r := pg_temp.f(org, loc, '2026-01-01', 'sales_events'); if r <> '208334 ok' then v := v || ' events ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F3' || v); end if;

  -- F4 no-show and future booking (in F1's amount); a completed treatment without a price is missing
  v := '';
  r := pg_temp.f(org, loc, '2026-02-01', 'sales_spa'); if r <> '5000 ok' then v := v || ' February ' || r; end if;
  update public.spa_appointments set price_pence = null where location_id = loc and guest_name = 'Eve';
  r := pg_temp.f(org, loc, '2026-02-01', 'sales_spa'); if r <> 'null missing' then v := v || ' no price ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F4' || v); end if;

  -- F5 a completed event with only a deposit invoice is missing; a repair counts once (F1)
  r := pg_temp.f(org, loc, '2026-03-01', 'sales_events');
  if r = 'null missing' then passed := passed + 1; else fails := fails || ('F5 ' || r); end if;

  -- F6 practice data alone is no sales at all
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc2, '2026-01-12', 'food_drink', 'mock_epos', 777777);
  r := pg_temp.f(org, loc2, '2026-01-01', 'sales_food_drink');
  if r = 'null missing' then passed := passed + 1; else fails := fails || ('F6 ' || r); end if;

  -- F7 two real systems for one figure: choose, never add
  v := '';
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc, '2026-01-13', 'food_drink', 'toast', 1000);
  r := pg_temp.f(org, loc, '2026-01-01', 'sales_food_drink'); if r <> 'null choose_source' then v := v || ' ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, %L)', org, loc, 'sales_food_drink', 'takings', 'square'));
  r := pg_temp.f(org, loc, '2026-01-01', 'sales_food_drink'); if r <> '173000 ok' then v := v || ' chosen ' || r; end if;
  delete from public.sales_records where location_id = loc and source = 'toast';
  if v = '' then passed := passed + 1; else fails := fails || ('F7' || v); end if;

  -- F8 the trading day: 01:00 on 1 February is January's; with a day that ends at midnight it is February's
  v := '';
  r := pg_temp.f(org, loc, '2026-02-01', 'sales_food_drink'); if r <> '9999 ok' then v := v || ' February ' || r; end if;
  r := pg_temp.f(org, loc, '2025-12-01', 'sales_food_drink'); if r <> '4444 ok' then v := v || ' December ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"day_ends_at": "00:00"}'));
  r := pg_temp.f(org, loc, '2026-02-01', 'sales_food_drink'); if r <> '12999 ok' then v := v || ' midnight ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"day_ends_at": "05:00"}'));
  if v = '' then passed := passed + 1; else fails := fails || ('F8' || v); end if;

  -- F9 a cost every business has says missing until it is entered or marked not used
  v := '';
  r := pg_temp.f(org, loc, '2025-12-01', 'rent'); if r <> 'null missing' then v := v || ' rent ' || r; end if;
  r := pg_temp.f(org, loc, '2026-01-01', 'energy'); if r <> 'null missing' then v := v || ' energy ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, true)', org, loc, 'energy'));
  r := pg_temp.f(org, loc, '2026-01-01', 'energy'); if r <> 'none' then v := v || ' not used ' || r; end if;
  r := pg_temp.f(org, loc, '2025-12-01', 'stock_food'); if r <> 'null missing' then v := v || ' food sold and no stock ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F9' || v); end if;

  -- F10 Finance on its own: nothing is £0
  v := '';
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'sales_food_drink'); if r <> 'null not_connected' then v := v || ' sales ' || r; end if;
  perform pg_temp.as_user(ub, format('select public.fin_set_source(%L, %L, %L, %L, null)', org_b, loc_b, 'sales_events', 'events'));
  perform pg_temp.as_user(ub, format('select public.fin_set_source(%L, %L, %L, %L, null)', org_b, loc_b, 'stock', 'stock'));
  perform pg_temp.as_user(ub, format('select public.fin_set_source(%L, %L, %L, %L, null)', org_b, loc_b, 'repairs', 'maintenance'));
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'sales_events') || pg_temp.f(org_b, loc_b, '2026-01-01', 'stock_food') || pg_temp.f(org_b, loc_b, '2026-01-01', 'repairs');
  if r <> 'null not_connectednull not_connectednull not_connected' then v := v || ' modules ' || r; end if;
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'wages'); if r <> 'null missing' then v := v || ' wages ' || r; end if;
  if exists (select 1 from private.fin_month_rows where organisation_id = org_b and amount_pence is not null) then v := v || ' has amounts;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F10' || v); end if;

  -- F11 days without sales; a closed day is not a gap
  v := '';
  r := pg_temp.as_user(uo, format('select count(*) || %L || (count(*) filter (where day = %L)) || (count(*) filter (where day = %L)) from public.fin_missing_days(%L, %L, %L)',
    ' ', '2026-01-31', '2026-01-20', org, loc, '2026-01-01'));
  if r <> '27 01' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-01-20', 'Closed for repairs'));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc, '2026-01-01'));
  if r <> '26' then v := v || ' after closing ' || r; end if;
  perform pg_temp.as_user(ug, format('select public.fin_set_closed_day(%L, %L, %L, null)', org, loc, '2026-01-20'));
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc, '2026-01-01'));
  if r <> '27' then v := v || ' open again ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F11' || v); end if;

  -- F12 kept apart
  v := '';
  foreach r in array array[
    format('select public.fin_refresh(%L, %L, %L, %L)', org, loc2, '2026-01-01', '2026-01-01'),
    format('select public.fin_refresh(%L, null, %L, %L)', org, '2026-01-01', '2026-01-01'),
    format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc2, '2026-01-01'),
    format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc2, '2026-01-20', 'Closed')] loop
    if pg_temp.as_user(ug, r) not like 'ERR:42501%' then v := v || ' manager of Site A: ' || r; end if;
    if pg_temp.as_user(ub, r) not like 'ERR:42501%' then v := v || ' business B: ' || r; end if;
    if pg_temp.as_user(uo, r, 'aal1') not like 'ERR:42501%' then v := v || ' aal1: ' || r; end if;
  end loop;
  if pg_temp.as_user(ug, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2026-01-01', '2026-01-01')) like 'ERR%' then v := v || ' own property;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F12' || v); end if;

  -- F13 the same again changes nothing, and work done in the last 15 minutes is not repeated
  v := '';
  perform pg_temp.f(org, loc, '2026-01-01', 'rent');
  select md5(string_agg(to_jsonb(x)::text, '|' order by x.line, x.area)) into r from (select * from private.fin_month_rows where location_id = loc and month = '2026-01-01') x;
  perform pg_temp.f(org, loc, '2026-01-01', 'rent');
  select md5(string_agg(to_jsonb(x)::text, '|' order by x.line, x.area)) into k from (select * from private.fin_month_rows where location_id = loc and month = '2026-01-01') x;
  if r is distinct from k then v := v || ' changed;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2026-01-01', '2026-03-01'));
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2026-01-01', '2026-03-01'));
  if k <> '0' then v := v || ' repeated ' || r || '/' || k; end if;
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, %L, true)', org, loc, '2026-01-01', '2026-03-01'));
  if k <> '3' then v := v || ' forced ' || k; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Printer', 'bill_date', '2026-02-02', 'line', 'marketing', 'net_pence', 100)));
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2026-01-01', '2026-03-01'));
  if k <> '1' then v := v || ' after a bill ' || k; end if;
  if pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2025-01-01', '2026-02-01')) not like 'ERR:22023%' then v := v || ' 14 months;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2040-01-01', '2040-02-01')) not like 'ERR:22023%' then v := v || ' the future;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F13' || v); end if;

  -- F14 one source per line: a cleaning bill replaces the estimate from Stock, and costs of the business stay apart
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Cleaner', 'bill_date', '2026-01-02', 'line', 'cleaning', 'net_pence', 700)));
  r := pg_temp.f(org, loc, '2026-01-01', 'cleaning'); if r <> '700 ok' then v := v || ' cleaning ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, '{"supplier_name": "HMRC", "bill_date": "2026-01-02", "line": "tax", "net_pence": 900}'));
  r := pg_temp.f(org, null, '2026-01-01', 'tax') || ' / ' || pg_temp.f(org, loc, '2026-01-01', 'tax') || ' / ' || pg_temp.f(org, null, '2026-01-01', 'rent');
  if r <> '900 ok / none / none' then v := v || ' tax ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F14' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE MONTH TESTS FAILED (%/14): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE MONTH TESTS PASSED (%/14)', passed;
end;
$t$;
