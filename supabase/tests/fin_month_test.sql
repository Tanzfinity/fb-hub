-- Taventra Hub · Finance 4/6: a month worked out from Taventra's own records, against a hand-worked January 2026.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 4.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE MONTH TESTS PASSED (27/27)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc3 uuid; loc_b uuid; d_kt uuid;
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
  values (org, loc, 'Fin party', 'party', 'confirmed', '2030-01-24 12:00+00', '2030-01-24 23:00+00', 50);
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
    (org, loc, tr, 'Dee', '2030-01-23 10:00+00', '2030-01-23 11:00+00', 'booked', 6000, 2000, 'manual', null),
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
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, 'energy'));
  r := pg_temp.f(org, loc, '2026-01-01', 'energy'); if r <> 'none' then v := v || ' not used ' || r; end if;
  r := pg_temp.f(org, loc, '2025-12-01', 'stock_food'); if r <> 'null missing' then v := v || ' food sold and no stock ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F9' || v); end if;

  -- F10 Finance on its own: nothing is £0
  v := '';
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'sales_food_drink'); if r <> 'null missing' then v := v || ' sales ' || r; end if;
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
  if r <> '31 11' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-01-20', 'Closed for repairs'));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc, '2026-01-01'));
  if r <> '30' then v := v || ' after closing ' || r; end if;
  perform pg_temp.as_user(ug, format('select public.fin_set_closed_day(%L, %L, %L, null)', org, loc, '2026-01-20'));
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc, '2026-01-01'));
  if r <> '31' then v := v || ' open again ' || r; end if;
  -- which types of sales: food was sold on the 10th and rooms on the 5th; nothing else has ever had takings here
  r := pg_temp.as_user(ug, format('select string_agg(day || %L || array_to_string(sales, %L), %L order by day) from public.fin_missing_days(%L, %L, %L) where day in (%L, %L, %L)',
    ' ', '+', ', ', org, loc, '2026-01-01', '2026-01-05', '2026-01-10', '2026-01-20'));
  if r <> '2026-01-05 sales_food_drink, 2026-01-10 sales_rooms, 2026-01-20 sales_rooms+sales_food_drink' then v := v || ' types ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F11' || v); end if;

  -- F12 kept apart
  v := '';
  foreach r in array array[
    format('select public.fin_refresh(%L, %L, %L)', org, loc2, '2026-01-01'),
    format('select public.fin_refresh(%L, null, %L)', org, '2026-01-01'),
    format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc2, '2026-01-01'),
    format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc2, '2026-01-20', 'Closed')] loop
    if pg_temp.as_user(ug, r) not like 'ERR:42501%' then v := v || ' manager of Site A: ' || r; end if;
    if pg_temp.as_user(ub, r) not like 'ERR:42501%' then v := v || ' business B: ' || r; end if;
    if pg_temp.as_user(uo, r, 'aal1') not like 'ERR:42501%' then v := v || ' aal1: ' || r; end if;
  end loop;
  if pg_temp.as_user(ug, format('select public.fin_refresh(%L, %L, %L)', org, loc, '2026-01-01')) like 'ERR%' then v := v || ' own property;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F12' || v); end if;

  -- F13 the same again changes nothing, and work done in the last 15 minutes is not repeated
  v := '';
  perform pg_temp.f(org, loc, '2026-01-01', 'rent');
  select md5(string_agg(to_jsonb(x)::text, '|' order by x.line, x.area)) into r from (select * from private.fin_month_rows where location_id = loc and month = '2026-01-01') x;
  perform pg_temp.f(org, loc, '2026-01-01', 'rent');
  select md5(string_agg(to_jsonb(x)::text, '|' order by x.line, x.area)) into k from (select * from private.fin_month_rows where location_id = loc and month = '2026-01-01') x;
  if r is distinct from k then v := v || ' changed;'; end if;
  delete from private.fin_month_changes where organisation_id = org;
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L)', org, loc, '2026-02-01'));
  if k <> 'recent' then v := v || ' again ' || k; end if;
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, true)', org, loc, '2026-02-01'));
  if k <> 'recent' then v := v || ' forced within two minutes ' || k; end if;
  update private.fin_month_runs set worked_out_at = now() - interval '3 minutes' where organisation_id = org;
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L)', org, loc, '2026-02-01')) || pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L, true)', org, loc, '2026-02-01'));
  if k <> 'recentworked_out' then v := v || ' after three minutes ' || k; end if;
  update private.fin_month_runs set worked_out_at = now() - interval '1 minute' where organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Printer', 'bill_date', '2026-02-02', 'line', 'marketing', 'net_pence', 100)));
  k := pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L)', org, loc, '2026-02-01')) || pg_temp.as_user(uo, format('select public.fin_refresh(%L, %L, %L)', org, loc, '2026-01-01'));
  if k <> 'worked_outrecent' then v := v || ' after a bill ' || k; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F13' || v); end if;

  -- F14 a cleaning bill beside cleaning materials from Stock: the business chooses, neither is dropped quietly
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Cleaner', 'bill_date', '2026-01-02', 'line', 'cleaning', 'net_pence', 700)));
  r := pg_temp.f(org, loc, '2026-01-01', 'cleaning'); if r <> 'null choose_source' then v := v || ' both ' || r; end if;
  select source into r from private.fin_month_rows where location_id = loc and month = '2026-01-01' and line = 'cleaning';
  if r <> 'bills_and_stock' then v := v || ' named ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'cleaning', 'bills'));
  r := pg_temp.f(org, loc, '2026-01-01', 'cleaning'); if r <> '700 ok' then v := v || ' bills ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc, 'cleaning', 'stock'));
  r := pg_temp.f(org, loc, '2026-01-01', 'cleaning'); if r <> '2000 estimate' then v := v || ' stock ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, '{"supplier_name": "HMRC", "bill_date": "2026-01-02", "line": "tax", "net_pence": 900}'));
  r := pg_temp.f(org, null, '2026-01-01', 'tax') || ' / ' || pg_temp.f(org, loc, '2026-01-01', 'tax') || ' / ' || pg_temp.f(org, null, '2026-01-01', 'rent');
  if r <> '900 ok / none / none' then v := v || ' tax ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F14' || v); end if;

  -- F15 a bill for the whole business beside a module at a property: choose, for stock, repairs and cleaning; nothing added twice
  v := '';
  insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence)
  select org, c.id, 'Wide', '2026-01-02', '2026-01-01', '2026-01-01', x, case when x = 'stock_food' then 'food_drink' else 'shared' end, 100000
  from (select id from private.fin_companies where organisation_id = org limit 1) c, unnest(array['stock_food', 'repairs', 'cleaning']) x;
  foreach k in array array['stock_food', 'repairs', 'cleaning'] loop
    r := pg_temp.f(org, null, '2026-01-01', k); if r <> 'null choose_source' then v := v || ' ' || k || ' ' || r; end if;
    r := pg_temp.f(org, loc, '2026-01-01', k); if r !~ 'estimate' then v := v || ' property ' || k || ' ' || r; end if;
  end loop;
  -- in a month where no module counted anything, the bill counts
  insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence)
  select org, id, 'Wide', '2025-07-02', '2025-07-01', '2025-07-01', 'repairs', 'shared', 5000 from private.fin_companies where organisation_id = org limit 1;
  r := pg_temp.f(org, null, '2025-07-01', 'repairs'); if r <> '5000 ok' then v := v || ' alone ' || r; end if;
  -- the property's own old bills beside Stock
  insert into private.fin_bills (organisation_id, location_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence)
  select org, loc, id, 'Old', '2026-02-02', '2026-02-01', '2026-02-01', 'stock_food', 'food_drink', 7000 from private.fin_companies where organisation_id = org limit 1;
  r := pg_temp.f(org, loc, '2026-02-01', 'stock_food'); if r <> 'null choose_source' then v := v || ' own bills ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F15' || v); end if;

  -- F16 a cost of the whole business covers a property only when the business says so, and only in months that have it
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, '{"supplier_name": "Storage", "bill_date": "2026-01-02", "line": "rent", "net_pence": 5000}'));
  r := pg_temp.f(org, loc2, '2026-01-01', 'rent'); if r <> 'null missing' then v := v || ' not said ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, loc2, 'rent', 'business_wide'));
  r := pg_temp.f(org, loc2, '2026-01-01', 'rent') || ' ' || pg_temp.f(org, loc2, '2026-02-01', 'rent'); if r <> 'null held_by_business null missing' then v := v || ' covered ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, null, %L, %L)', org, 'depreciation', 'not_used'));
  r := pg_temp.f(org, null, '2026-02-01', 'depreciation'); if r <> '0 ok' then v := v || ' none of it ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F16' || v); end if;

  -- F17 a till changed on 15 June: each day has one source, and the months before keep theirs
  v := '';
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values
    (org, loc2, '2026-05-10', 'food_drink', 'square', 100000), (org, loc2, '2026-06-10', 'food_drink', 'square', 50000),
    (org, loc2, '2026-06-20', 'food_drink', 'toast', 60000), (org, loc2, '2026-06-21', 'food_drink', 'square', 1), (org, loc2, '2026-07-10', 'food_drink', 'toast', 70000);
  r := pg_temp.f(org, loc2, '2026-06-01', 'sales_food_drink'); if r <> 'null choose_source' then v := v || ' not chosen ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, %L, %L)', org, loc2, 'sales_food_drink', 'takings', 'toast', '2026-06-15'));
  r := pg_temp.f(org, loc2, '2026-05-01', 'sales_food_drink') || ', ' || pg_temp.f(org, loc2, '2026-06-01', 'sales_food_drink') || ', ' || pg_temp.f(org, loc2, '2026-07-01', 'sales_food_drink');
  if r <> '100000 ok, 110000 ok, 70000 ok' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F17' || v); end if;

  -- F18 the till was down on 2 October and its takings were typed; the till's 01:00 hour belongs to the 1st
  insert into public.sales_records (organisation_id, location_id, day, starts_at, stream, source, net_pence) values
    (org, loc2, '2026-10-01', '2026-10-01 20:00+01', 'rooms', 'square', 30000), (org, loc2, '2026-10-02', '2026-10-02 01:00+01', 'rooms', 'square', 5000),
    (org, loc2, '2026-10-02', null, 'rooms', 'manual', 40000), (org, loc2, '2026-10-01', null, 'rooms', 'manual', 999);
  r := pg_temp.f(org, loc2, '2026-10-01', 'sales_rooms');
  if r = '75000 ok' then passed := passed + 1; else fails := fails || ('F18 ' || r); end if;

  -- F19 events: paid in full by the deposit counts; part-invoiced is an estimate; over but never marked completed is said
  v := '';
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, completed_at)
  values (org, loc2, 'Prepaid', 'party', 'completed', '2026-04-11 12:00+01', '2026-04-11 23:00+01', 50, '2026-04-12 09:00+01') returning id into ev1;
  insert into public.ev_event_details (event_id, organisation_id, quoted_total_pence) values (ev1, org, 600000) on conflict (event_id) do update set quoted_total_pence = 600000;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
  values (org, loc2, ev1, 'deposit', 11, 'FIN-11', '{"vat": {"net_pence": 500000, "vat_pence": 100000}}', 600000, '2026-02-01', '2026-02-08');
  r := pg_temp.f(org, loc2, '2026-04-01', 'sales_events'); if r <> '500000 ok' then v := v || ' prepaid ' || r; end if;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests)
  values (org, loc2, 'Forgotten', 'party', 'confirmed', '2026-04-18 12:00+01', '2026-04-18 23:00+01', 50), (org, loc2, 'Forgotten too', 'party', 'confirmed', '2026-05-18 12:00+01', '2026-05-18 23:00+01', 50);
  r := pg_temp.f(org, loc2, '2026-04-01', 'sales_events') || ', ' || pg_temp.f(org, loc2, '2026-05-01', 'sales_events');
  select r || ' ' || string_agg(source, ' ') into r from private.fin_month_rows where location_id = loc2 and month in ('2026-04-01', '2026-05-01') and line = 'sales_events';
  if r <> '500000 estimate, null missing events_not_completed events_not_completed' then v := v || ' forgotten ' || r; end if;
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, completed_at)
  values (org, loc2, 'Part', 'party', 'completed', '2026-08-11 12:00+01', '2026-08-11 23:00+01', 50, '2026-08-12 09:00+01') returning id into ev2;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on)
  values (org, loc2, ev2, 'interim', 12, 'FIN-12', '{"vat": {"net_pence": 100000, "vat_pence": 20000}}', 120000, '2026-02-01', '2026-02-08');
  r := pg_temp.f(org, loc2, '2026-08-01', 'sales_events'); if r <> '100000 estimate' then v := v || ' interim ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F19' || v); end if;

  -- F20 the same for a past treatment that nobody marked as done
  insert into public.spa_appointments (organisation_id, location_id, treatment_id, guest_name, starts_at, ends_at, status, price_pence, vat_rate_bp, source) values
    (org, loc, tr, 'Gil', '2026-01-25 10:00+00', '2026-01-25 11:00+00', 'booked', 6000, 2000, 'manual');
  r := pg_temp.f(org, loc, '2026-01-01', 'sales_spa');
  if r = '18333 estimate' then passed := passed + 1; else fails := fails || ('F20 ' || r); end if;

  -- F21 a credit note comes off what Stock counted; a delivery without its cost makes the amount an estimate that says so
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Butcher', 'bill_date', '2026-01-20', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 500, 'is_credit', true)));
  r := pg_temp.f(org, loc, '2026-01-01', 'stock_food'); if r <> '1502 estimate' then v := v || ' credit ' || r; end if;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, reason, occurred_at)
  values (org, loc, it2, 'delivery', 5, 17, 0, null, '2026-01-07 09:00+00');
  r := pg_temp.f(org, loc, '2026-01-01', 'stock_drink');
  select r || ' ' || source into r from private.fin_month_rows where location_id = loc and month = '2026-01-01' and line = 'stock_drink';
  if r <> '3000 estimate stock_some_costs_missing' then v := v || ' no cost ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F21' || v); end if;

  -- F22 dates that would loop or mean nothing
  v := '';
  foreach k in array array['-infinity', 'infinity', '2040-01-01', '0001-01-01'] loop
    foreach r in array array[format('select public.fin_refresh(%L, %L, %L)', org, loc, k), format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc, k),
                             format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, k, 'Closed')] loop
      if pg_temp.as_user(uo, 'set local statement_timeout = 2000') is null or pg_temp.as_user(uo, r) not like 'ERR:22023%' then v := v || ' ' || r; end if;
    end loop;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('F22' || v); end if;

  -- F23 sales typed for a month are one more source: alone they count, beside takings or treatments the business chooses, never a sum
  v := '';
  r := pg_temp.as_user(ub, format('select public.fin_save_sales(%L, %L, %L, %L, 90000)', org_b, loc_b, 'sales_food_drink', '2026-01-01')); if r <> '' then v := v || ' save ' || r; end if;
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'sales_food_drink'); if r <> '90000 ok' then v := v || ' Finance alone ' || r; end if;
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'sales_rooms') || ' ' || pg_temp.f(org_b, loc_b, '2026-02-01', 'sales_food_drink'); if r <> 'none null missing' then v := v || ' others ' || r; end if;
  r := pg_temp.f(org_b, loc_b, '2026-01-01', 'stock_food'); if r <> 'null not_connected' then v := v || ' stock ' || r; end if;
  foreach k in array array['sales_rooms takings 75000', 'sales_events events 100000'] loop
    r := case when k like 'sales_rooms%' then '2026-10-01' else '2026-08-01' end;
    perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 60000)', org, loc2, split_part(k, ' ', 1), r));
    v := v || replace(pg_temp.f(org, loc2, r::date, split_part(k, ' ', 1)), 'null choose_source', '');
    if not exists (select 1 from private.fin_month_rows where location_id = loc2 and month = r::date and line = split_part(k, ' ', 1) and source = 'typed_and_' || split_part(k, ' ', 2)) then
      v := v || ' both ' || k || ' ' || pg_temp.f(org, loc2, r::date, split_part(k, ' ', 1)); end if;
    perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc2, split_part(k, ' ', 1), 'typed'));
    if pg_temp.f(org, loc2, r::date, split_part(k, ' ', 1)) <> '60000 ok' then v := v || ' typed chosen ' || k; end if;
    perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc2, split_part(k, ' ', 1), split_part(k, ' ', 2)));
    if pg_temp.f(org, loc2, r::date, split_part(k, ' ', 1)) !~ ('^' || split_part(k, ' ', 3)) then v := v || ' other chosen ' || k || pg_temp.f(org, loc2, r::date, split_part(k, ' ', 1)); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('F23' || v); end if;

  -- F24 gaps are looked for in each type of sales, on the weekdays it is normally sold
  v := '';
  insert into public.locations (organisation_id, name) values (org, 'Site Three') returning id into loc3;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc3, 'sales_spa', 'takings'));
  -- food every day from April; the spa from Tuesday to Saturday; a market stall ("other") twice in May; rooms once in June
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  select org, loc3, d, 'food_drink', 'manual', 100 from generate_series(date '2026-04-01', '2026-06-30', interval '1 day') d
  union all select org, loc3, d, 'spa', 'manual', 100 from generate_series(date '2026-04-01', '2026-06-30', interval '1 day') d where extract(isodow from d) between 2 and 6 and d <> '2026-06-10'
  union all select org, loc3, d, 'rooms', 'manual', 100 from unnest(array[date '2026-06-01']) d;
  r := pg_temp.as_user(uo, format('select count(*) || %L || count(*) filter (where %L = any (sales)) || %L || count(*) filter (where %L = any (sales)) || %L || string_agg(day::text, %L) filter (where %L = any (sales)) from public.fin_missing_days(%L, %L, %L)',
    ' ', 'sales_rooms', ' ', 'sales_food_drink', ' ', ',', 'sales_spa', org, loc3, '2026-06-01'));
  if r <> '29 29 0 2026-06-10' then v := v || ' June ' || r; end if;
  -- the spa's first month: the days it opened in four weeks or more are its pattern
  r := pg_temp.as_user(uo, format('select count(*) filter (where %L = any (sales)) from public.fin_missing_days(%L, %L, %L)', 'sales_spa', org, loc3, '2026-04-01')); if r <> '0' then v := v || ' first month ' || r; end if;
  -- a market stall on some Saturdays only (every other week): no day of the week is normal for it
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  select org, loc3, d::date, 'other', 'manual', 100 from unnest(array['2026-04-11', '2026-04-22', '2026-05-09', '2026-05-24', '2026-06-13']) d;
  r := pg_temp.as_user(uo, format('select count(*) filter (where %L = any (sales)) from public.fin_missing_days(%L, %L, %L)', 'sales_other', org, loc3, '2026-06-01')); if r <> '0' then v := v || ' now and then ' || r; end if;
  -- a type typed by the month has no days to miss
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc3, 'sales_rooms', 'typed'));
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_missing_days(%L, %L, %L)', org, loc3, '2026-06-01')); if r <> '1' then v := v || ' by month ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F24' || v); end if;

  -- F25 held by the business: a mark at the property, also beside a part of its own; and a line that is not used says nothing is missing
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, '{"supplier_name": "Broker", "bill_date": "2026-05-02", "line": "insurance", "net_pence": 5000}'));
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L)', org, l, 'insurance', 'business_wide')) from unnest(array[loc, loc3]) l;
  r := pg_temp.f(org, loc3, '2026-05-01', 'insurance'); if r <> 'null held_by_business' then v := v || ' mark ' || r; end if;
  r := pg_temp.f(org, loc, '2026-05-01', 'insurance') || ' ' || (select source from private.fin_month_rows where location_id = loc and month = '2026-05-01' and line = 'insurance');
  if r <> '100000 ok bills_partly_held_by_business' then v := v || ' its own part too ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, %L, %L)', org, loc3, 'stock_food', 'not_used', '2026-06-01'));
  r := pg_temp.f(org, loc3, '2026-05-01', 'stock_food') || ' ' || pg_temp.f(org, loc3, '2026-06-01', 'stock_food'); if r <> 'null missing none' then v := v || ' from June ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F25' || v); end if;

  -- F26 no stock at all: when Stock counts it, the gap is one for Stock. A bill would be refused there.
  v := '';
  delete from private.fin_sources where location_id = loc3;
  delete from private.fin_not_used where location_id = loc3;
  insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, loc3, 'sales_food_drink', 'typed');
  insert into private.fin_sales (organisation_id, location_id, figure, month, net_pence) values (org, loc3, 'sales_food_drink', '2026-04-01', 50000) on conflict do nothing;
  foreach k in array array['usual stock_not_entered', 'stock stock_not_entered', 'bills not_entered'] loop
    delete from private.fin_sources where location_id = loc3 and figure = 'stock';
    if k not like 'usual%' then insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, loc3, 'stock', split_part(k, ' ', 1)); end if;
    r := pg_temp.f(org, loc3, '2026-04-01', 'stock_food');
    r := r || ' ' || (select source from private.fin_month_rows where location_id = loc3 and month = '2026-04-01' and line = 'stock_food');
    if r is distinct from 'null missing ' || split_part(k, ' ', 2) then v := v || ' ' || k || ': ' || coalesce(r, 'none'); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('F26' || v); end if;

  -- F27 new takings, stock, events, treatments and repairs are seen at once; without any, a month is left alone for 15 minutes
  v := '';
  execute $f$
    create function pg_temp.again(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_refresh(%L, %L, %L)', p_org, p_loc, p_month)) $b$ $f$;
  perform pg_temp.again(uo, org, null, '2026-01-01');
  r := pg_temp.again(uo, org, loc, '2026-01-01') || ' ' || pg_temp.again(uo, org, null, '2026-01-01'); if r <> 'recent recent' then v := v || ' nothing new ' || r; end if;
  foreach k in array array[
    format('insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (%L, %L, %L, %L, %L, 4200)', org, loc, '2026-01-29', 'other', 'manual'),
    format('update public.sales_records set net_pence = 4300 where location_id = %L and day = %L and stream = %L', loc, '2026-01-29', 'other'),
    format('delete from public.sales_records where location_id = %L and day = %L and stream = %L', loc, '2026-01-29', 'other'),
    format('insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, occurred_at) select organisation_id, location_id, item_id, kind, 1, 1, 50, occurred_at from public.st_movements where location_id = %L and kind = %L and occurred_at between %L and %L limit 1', loc, 'delivery', '2026-01-02', '2026-01-30'),
    format('insert into public.ev_event_details as d (event_id, organisation_id, quoted_total_pence) select id, organisation_id, 700 from public.ev_events where location_id = %L and starts_at between %L and %L on conflict (event_id) do update set quoted_total_pence = coalesce(d.quoted_total_pence, 0) + 100', loc, '2026-01-02', '2026-01-30'),
    format('update public.spa_appointments set price_pence = coalesce(price_pence, 0) + 100 where location_id = %L and starts_at between %L and %L', loc, '2026-01-02', '2026-01-30'),
    format('update public.mt_job_costs c set cost_pence = c.cost_pence + 100 from public.mt_jobs j where j.id = c.job_id and j.location_id = %L and j.fixed_at between %L and %L', loc, '2026-01-02', '2026-01-30')] loop
    execute k;
    get diagnostics n = row_count;
    if n = 0 then v := v || ' touched nothing: ' || k; end if;
    r := pg_temp.again(uo, org, loc, '2026-01-01') || ' ' || pg_temp.again(uo, org, loc, '2026-01-01'); if r <> 'worked_out recent' then v := v || ' ' || left(k, 50) || ' ' || r; end if;
  end loop;
  -- another month is not worked out for it
  perform pg_temp.again(uo, org, loc, '2026-03-01');
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc, '2026-01-29', 'other', 'manual', 4200);
  r := pg_temp.again(uo, org, loc, '2026-03-01') || ' ' || pg_temp.again(uo, org, null, '2026-01-01') || ' ' || pg_temp.again(ug, org, loc, '2026-01-01'); if r <> 'recent worked_out recent' then v := v || ' months ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('F27' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE MONTH TESTS FAILED (%/27): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE MONTH TESTS PASSED (%/27)', passed;
end;
$t$;
