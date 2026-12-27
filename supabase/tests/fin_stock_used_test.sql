-- Taventra Hub · Finance Part 3, 7/8: what was used of the stock, and the gross profit of food and drink.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 6.
-- Self-rolling-back. success → "FINANCE STOCK USED TESTS PASSED (14/14)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc3 uuid; loc_b uuid; r_bills uuid; r_manage uuid; r_count uuid; j jsonb;
  beef uuid; fish uuid; wine uuid; cola uuid; boxes uuid; beef2 uuid; wine2 uuid; st uuid; m uuid; l uuid;
  v text; r text; k text; n bigint; sums record; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ubills uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
        get stacked diagnostics r = pg_exception_detail; return 'ERR:' || sqlstate || ':' || sqlerrm || r;
      end;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ubills, um, ub, uc, uc2]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.roles (organisation_id, key, name) values (org, 'fin_bills_' || sfx, 'Bills only') returning id into r_bills;
  insert into public.roles (organisation_id, key, name) values (org, 'fin_manage_' || sfx, 'Manages one property') returning id into r_manage;
  insert into public.roles (organisation_id, key, name) values (org, 'fin_count_' || sfx, 'Counts tills') returning id into r_count;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_bills, x from unnest(array['finance.view', 'finance.bills', 'locations.access_all']) x
  union all select org, r_manage, x from unnest(array['finance.view', 'finance.manage']) x
  union all select org, r_count, 'finance.count_till';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, ug, r2.id from public.roles r2 where r2.organisation_id = org and r2.key = 'general_manager' union all select org, ubills, r_bills union all select org, um, r_manage
  union all select org, uc, r_count union all select org, uc2, r_count;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id in (ug, um, uc, uc2);



  insert into public.locations (organisation_id, name) values (org, 'Site Three') returning id into loc3;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'stock', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'stock');
  execute $f$
    -- a month's line as Finance stores it: amount, status, source
    create function pg_temp.f(p_org uuid, p_loc uuid, p_month date, p_line text) returns text language plpgsql as $b$
      begin perform private.fin_work_out_month(p_org, p_loc, p_month);
        return coalesce((select string_agg(coalesce(y.amount_pence::text, 'null') || ' ' || y.status || ' ' || y.source, ', ' order by y.area) from private.fin_month_rows y
                         where y.organisation_id = p_org and y.location_id is not distinct from p_loc and y.month = p_month and y.line = p_line), 'none'); end $b$;
    create function pg_temp.item(p_org uuid, p_loc uuid, p_name text, p_cat text, p_cost numeric, p_made timestamptz default '2026-01-01') returns uuid language sql as $b$
      insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_exact, created_at) values (p_org, p_loc, p_name, p_cat, 'each', p_cost, p_made) returning id $b$;
    create function pg_temp.moves(p_item uuid, p_kind text, p_qty numeric, p_at timestamptz, p_reason text default null, p_cost numeric default null) returns uuid language sql as $b$
      insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_exact, reason, occurred_at, recorded_at)
      select i.organisation_id, i.location_id, i.id, p_kind, p_qty, 0, coalesce(p_cost, i.unit_cost_exact), p_reason, p_at, p_at from public.st_items i where i.id = p_item returning id $b$;
    -- a count by Stock's own functions, started, counted, handed in and signed as people do it; the clock is moved to p_at afterwards. Nobody named: an owner of the business
    create function pg_temp.counts(p_org uuid, p_loc uuid, p_cat text, p_at timestamptz, p_items jsonb, p_status text default 'approved', p_by uuid default null, p_signed uuid default null) returns uuid language plpgsql as $b$
      declare t uuid; e record; r text; q text; v_by uuid := coalesce(p_by, (select m.user_id from public.memberships m join public.roles x on x.id = m.role_id where m.organisation_id = p_org and x.key = 'owner' order by m.created_at limit 1));
      begin
        t := pg_temp.as_user(v_by, format('select public.st_start_stocktake(%L, %L, %L, gen_random_uuid())', p_org, p_loc, p_cat))::uuid;
        for e in select * from jsonb_each_text(p_items) loop
          r := pg_temp.as_user(v_by, format('select public.st_record_count(%L, %L, %L, %s, gen_random_uuid(), null)', p_org, t, e.key, e.value)); if r like 'ERR%' then raise exception 'count: %', r; end if;
        end loop;
        r := pg_temp.as_user(v_by, format('select public.st_submit_stocktake(%L, %L, null)', p_org, t)); if r like 'ERR%' then raise exception 'hand in: %', r; end if;
        if p_status = 'approved' then
          r := pg_temp.as_user(coalesce(p_signed, v_by), format('select public.st_approve_stocktake(%L, %L, null)', p_org, t)); if r like 'ERR%' then raise exception 'sign: %', r; end if;
        end if;
        update public.st_stocktakes set started_at = p_at, submitted_at = p_at, approved_at = case when p_status = 'approved' then p_at end where id = t;
        update public.st_stocktake_counts set counted_at = p_at, received_at = p_at where stocktake_id = t;
        update public.st_movements set occurred_at = p_at, recorded_at = p_at where stocktake_id = t;
        return t;
      end $b$;
    create function pg_temp.used(p_org uuid, p_loc uuid, p_month date, p_line text) returns jsonb language sql as $b$
      select private.fin_stock_month(p_org, p_loc, p_month) -> 'lines' -> p_line $b$;
    create function pg_temp.gp(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns jsonb language plpgsql as $b$
      declare r text := pg_temp.as_user(p_uid, format('select public.fin_gross_profit(%L, %L, %L)', p_org, p_loc, p_month));
      begin return case when r like 'ERR%' then jsonb_build_object('error', r) else r::jsonb end; end $b$ $f$;

  -- one pound a unit, so that a quantity is an amount in pounds
  beef := pg_temp.item(org, loc, 'Beef', 'food', 100); fish := pg_temp.item(org, loc, 'Fish', 'food', 100);
  wine := pg_temp.item(org, loc, 'Wine', 'alcohol', 100); cola := pg_temp.item(org, loc, 'Cola', 'soft_drinks', 100);
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 18000000)', org, loc, 'sales_food_drink', d)) from unnest(array['2026-10-01', '2026-11-01', '2026-12-01']::date[]) d;

  -- U1 the example: £9,400 + £33,900 − £400 − £8,900 = £34,000 of food; £14,200 + £14,300 − £13,000 = £15,500 of drink
  v := '';
  perform pg_temp.counts(org, loc, null, '2026-10-31 22:00+00', jsonb_build_object(beef, 9000, fish, 400, wine, 14000, cola, 200), 'approved', uo, ug);
  perform pg_temp.moves(beef, 'delivery', 30000, '2026-11-05 09:00+00'), pg_temp.moves(fish, 'delivery', 3900, '2026-11-12 09:00+00'), pg_temp.moves(beef, 'adjustment', -400, '2026-11-06 09:00+00', 'supplier_return');
  perform pg_temp.moves(wine, 'delivery', 14000, '2026-11-05 09:00+00'), pg_temp.moves(cola, 'delivery', 300, '2026-11-05 09:00+00');
  perform pg_temp.moves(beef, 'waste', -1150, '2026-11-10 09:00+00', 'spoiled'), pg_temp.moves(wine, 'waste', -240, '2026-11-10 09:00+00', 'damaged'), pg_temp.moves(fish, 'waste', -50, '2026-11-10 09:00+00', 'staff_meal'), pg_temp.moves(wine, 'waste', -20, '2026-11-10 09:00+00', 'free_item');
  if pg_temp.f(org, loc, '2026-11-01', 'stock_food') <> '3350000 estimate stock' then v := v || ' no end ' || pg_temp.f(org, loc, '2026-11-01', 'stock_food'); end if;
  st := pg_temp.counts(org, loc, null, '2026-11-30 22:00+00', jsonb_build_object(beef, 8000, fish, 900, wine, 12500, cola, 500), 'approved', uo, uo);
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ', ' || pg_temp.f(org, loc, '2026-11-01', 'stock_drink');
  if r <> '3400000 ok stock_counted, 1550000 ok stock_counted' then v := v || ' ' || r; end if;
  j := pg_temp.used(org, loc, '2026-11-01', 'stock_food');
  if (j ->> 'start_pence', j ->> 'bought_pence', j ->> 'returned_pence', j ->> 'moved_pence', j ->> 'end_pence', j ->> 'used_pence', j ->> 'start_state', j ->> 'end_state', j ->> 'start_on', j ->> 'end_on')
     is distinct from ('940000', '3390000', '40000', '0', '890000', '3400000', 'counted', 'counted', '2026-10-31', '2026-11-30') then v := v || ' ' || coalesce(j::text, 'nothing'); end if;
  if j ->> 'start_alone' <> 'false' or j ->> 'end_alone' <> 'true' then v := v || ' signed alone'; end if;
  j := pg_temp.used(org, loc, '2026-11-01', 'stock_food') || jsonb_build_object('drink', pg_temp.used(org, loc, '2026-11-01', 'stock_drink'));
  if (j ->> 'waste_pence', j ->> 'given_pence', j #>> '{drink,waste_pence}', j #>> '{drink,given_pence}') is distinct from ('115000', '5000', '24000', '2000') then v := v || ' inside ' || j; end if;
  if pg_temp.f(org, loc, '2026-11-01', 'memo_waste') <> '139000 estimate stock' then v := v || ' memo ' || pg_temp.f(org, loc, '2026-11-01', 'memo_waste'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U1' || v); end if;

  -- U2 without a count at the start it is what was bought, less what went back, and says which count is missing
  v := '';
  update public.st_stocktakes set status = 'cancelled', submitted_at = null, approved_at = null where organisation_id = org and submitted_at < '2026-11-10';
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food'); j := pg_temp.used(org, loc, '2026-11-01', 'stock_food');
  if r <> '3350000 estimate stock' or (j ->> 'start_state', j ->> 'end_state') is distinct from ('no_count', 'counted') or j ->> 'start_pence' is not null then v := v || ' ' || r || j; end if;
  update public.st_stocktakes set status = 'approved', submitted_at = started_at, approved_at = started_at where organisation_id = org and started_at < '2026-11-10';
  if v = '' then passed := passed + 1; else fails := fails || ('U2' || v); end if;

  -- U3 one item left out, or not signed: an estimate. What is left out of drink says nothing about food; a count of food alone is enough for food
  v := '';
  delete from public.st_stocktake_counts where stocktake_id = st and item_id = cola; delete from public.st_movements where stocktake_id = st and item_id = cola;
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ', ' || pg_temp.f(org, loc, '2026-11-01', 'stock_drink') || ', ' || (pg_temp.used(org, loc, '2026-11-01', 'stock_drink') ->> 'end_state');
  if r <> '3400000 ok stock_counted, 1430000 estimate stock, left_out' then v := v || ' left out ' || r; end if;
  update public.st_stocktakes set category = 'food' where id = st;
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ', ' || (pg_temp.used(org, loc, '2026-11-01', 'stock_drink') ->> 'end_state');
  if r <> '3400000 ok stock_counted, no_count' then v := v || ' food alone ' || r; end if;
  m := pg_temp.counts(org, loc, 'alcohol', '2026-11-30 21:00+00', jsonb_build_object(wine, 12500));
  if pg_temp.used(org, loc, '2026-11-01', 'stock_drink') ->> 'end_state' <> 'no_count' then v := v || ' wine alone'; end if;
  l := pg_temp.counts(org, loc, 'soft_drinks', '2026-12-01 08:00+00', jsonb_build_object(cola, 500));
  if pg_temp.f(org, loc, '2026-11-01', 'stock_drink') <> '1550000 ok stock_counted' then v := v || ' in two counts ' || pg_temp.f(org, loc, '2026-11-01', 'stock_drink'); end if;
  update public.st_stocktakes set status = 'submitted', approved_at = null, approved_by = null where id = st;
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ', ' || (pg_temp.used(org, loc, '2026-11-01', 'stock_food') ->> 'end_state');
  if r <> '3350000 estimate stock, not_signed' then v := v || ' not signed ' || r; end if;
  update public.st_stocktakes set status = 'approved', approved_at = submitted_at, approved_by = ug where id = st;
  if v = '' then passed := passed + 1; else fails := fails || ('U3' || v); end if;

  -- U4 counted on 01/12 after a delivery of £600 that morning: the value on 30/11 is without it. Waste, returns and moves after midnight are put back; what is dated after the count, and corrections, change nothing
  v := '';
  update public.st_stocktakes set submitted_at = '2026-12-01 11:00+00' where id = st;
  update public.st_stocktake_counts set quantity = 8570, counted_at = '2026-12-01 11:00+00', received_at = '2026-12-01 11:00+00' where stocktake_id = st and item_id = beef;
  update public.st_stocktake_counts set counted_at = '2026-12-01 11:00+00', received_at = '2026-12-01 11:00+00' where stocktake_id = st and item_id = fish;
  perform pg_temp.moves(beef, 'delivery', 600, '2026-12-01 08:00+00'), pg_temp.moves(beef, 'waste', -10, '2026-12-01 09:00+00', 'spoiled'), pg_temp.moves(beef, 'adjustment', -20, '2026-12-01 09:30+00', 'transfer'),
    pg_temp.moves(beef, 'delivery', 900, '2026-12-01 12:00+00'), pg_temp.moves(beef, 'adjustment', 77, '2026-12-01 10:00+00', 'correction');
  j := pg_temp.used(org, loc, '2026-11-01', 'stock_food');
  if (j ->> 'end_pence', j ->> 'end_on', j ->> 'used_pence') is distinct from ('890000', '2026-12-01', '3400000') then v := v || ' ' || j; end if;
  -- outside the days that the business allows
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"count_window_days": 0}'));
  if pg_temp.used(org, loc, '2026-11-01', 'stock_food') ->> 'end_state' <> 'no_count' then v := v || ' outside the days ' || pg_temp.used(org, loc, '2026-11-01', 'stock_food'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_close_setup(%L, %L, %L)', org, loc, '{"count_window_days": 1}'));
  if pg_temp.used(org, loc, '2026-11-01', 'stock_food') ->> 'end_state' <> 'counted' then v := v || ' inside the days'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U4' || v); end if;

  -- U5 a delivery typed late, and dated in time, is in its month, and the month knows that it has to be worked out again
  v := '';
  perform private.fin_work_out_month(org, loc, '2026-11-01');
  if not private.fin_is_fresh(org, loc, '2026-11-01', '15 minutes') then v := v || ' never fresh'; end if;
  m := pg_temp.moves(fish, 'delivery', 100, '2026-11-20 09:00+00'); update public.st_movements set recorded_at = now() where id = m;
  if private.fin_is_fresh(org, loc, '2026-11-01', '15 minutes') then v := v || ' still fresh after a delivery'; end if;
  if pg_temp.f(org, loc, '2026-11-01', 'stock_food') <> '3410000 ok stock_counted' then v := v || ' ' || pg_temp.f(org, loc, '2026-11-01', 'stock_food'); end if;
  update public.st_movements set occurred_at = '2026-12-20 09:00+00' where id = m;
  foreach k in array array['update public.st_stocktakes set status = ''submitted'', approved_at = null where id = %L', 'update public.st_stocktakes set status = ''approved'', approved_at = submitted_at where id = %L',
                           'update public.st_movements set unit_cost_exact = 100.2 where kind = ''count'' and stocktake_id = %L', 'update public.st_movements set unit_cost_exact = 100 where kind = ''count'' and stocktake_id = %L'] loop
    perform private.fin_work_out_month(org, loc, '2026-11-01'); execute format(k, st);
    if private.fin_is_fresh(org, loc, '2026-11-01', '15 minutes') then v := v || ' still fresh after ' || k; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('U5' || v); end if;

  -- U6 three months: what each used adds up to the first start, and everything bought, less the last end
  v := '';
  perform pg_temp.counts(org, loc, null, '2026-09-30 23:30+00', jsonb_build_object(beef, 5000, fish, 0, wine, 10000, cola, 0));
  perform pg_temp.moves(beef, 'delivery', 20000.5, '2026-10-05 09:00+00', null, 33.3333), pg_temp.moves(beef, 'delivery', 700, '2026-08-05 09:00+00');
  select sum((u ->> 'used_pence')::bigint) = max((u ->> 'start_pence')::bigint) filter (where q.no = 1) + sum((u ->> 'bought_pence')::bigint - (u ->> 'returned_pence')::bigint + (u ->> 'moved_pence')::bigint) - max((u ->> 'end_pence')::bigint) filter (where q.no = 2) as adds,
         bool_and(u ->> 'status' = 'ok') as counted, max(u ->> 'end_pence') filter (where q.no = 1) = max(u ->> 'start_pence') filter (where q.no = 2) as same, jsonb_agg(u) as all
    into sums from (values (1, date '2026-10-01'), (2, date '2026-11-01')) q(no, d) cross join lateral pg_temp.used(org, loc, q.d, 'stock_food') u;
  if sums.adds is not true or sums.counted is not true or sums.same is not true then v := v || ' ' || sums.all; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U6' || v); end if;

  -- U7 bills say what was bought, and somebody types what was there: a business without Stock. The bill of food for an event stays with the event
  v := '';
  perform pg_temp.as_user(ub, format('select public.fin_save_sales(%L, %L, %L, %L, 18000000)', org_b, loc_b, 'sales_food_drink', '2026-11-01'));
  r := pg_temp.as_user(ub, format('select public.fin_save_bill(%L, %L)', org_b, jsonb_build_object('location_id', loc_b, 'supplier_name', 'Butcher', 'bill_date', '2026-11-05', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 3390000)))
    || pg_temp.as_user(ub, format('select public.fin_save_bill(%L, %L)', org_b, jsonb_build_object('location_id', loc_b, 'supplier_name', 'Butcher', 'bill_date', '2026-11-09', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 40000, 'is_credit', true)))
    || pg_temp.as_user(ub, format('select public.fin_save_bill(%L, %L)', org_b, jsonb_build_object('location_id', loc_b, 'supplier_name', 'Butcher', 'bill_date', '2026-11-09', 'line', 'stock_food', 'area', 'events', 'net_pence', 7000)))
    || pg_temp.as_user(ub, format('select public.fin_save_bill(%L, %L)', org_b, jsonb_build_object('location_id', loc_b, 'supplier_name', 'Vintner', 'bill_date', '2026-11-09', 'line', 'stock_drink', 'area', 'food_drink', 'net_pence', 1234)));
  if r like '%ERR%' then v := v || r; end if;
  r := pg_temp.f(org_b, loc_b, '2026-11-01', 'stock_food'); if r <> '7000 estimate bills, 3350000 estimate bills' then v := v || ' bills alone ' || r; end if;
  if pg_temp.used(org_b, loc_b, '2026-11-01', 'stock_food') ->> 'start_state' <> 'not_typed' then v := v || ' not typed'; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_stock_value(%L, %L, %L, %L, 940000)', org_b, loc_b, 'stock_food', '2026-10-31')) || pg_temp.as_user(ub, format('select public.fin_save_stock_value(%L, %L, %L, %L, 890000)', org_b, loc_b, 'stock_food', '2026-11-30'));
  if r <> '' then v := v || r; end if;
  if private.fin_is_fresh(org_b, loc_b, '2026-11-01', null) then v := v || ' still fresh'; end if;
  r := pg_temp.f(org_b, loc_b, '2026-11-01', 'stock_food'); if r <> '7000 ok bills_counted, 3400000 ok bills_counted' then v := v || ' typed ' || r; end if;
  j := pg_temp.used(org_b, loc_b, '2026-11-01', 'stock_food');
  if (j ->> 'start_state', j ->> 'end_state', j ->> 'bought_pence', j ->> 'returned_pence') is distinct from ('typed', 'typed', '3390000', '40000') then v := v || ' ' || j; end if;
  if pg_temp.used(org_b, loc_b, '2026-12-01', 'stock_food') ->> 'start_pence' <> '890000' then v := v || ' next month'; end if;
  -- the amount that somebody had in front of them, a day that is no month end, one that is not over, a business where Stock counts, and taking it away
  foreach k in array array[format('%L, %L, %L, %L, 1, 5', org_b, loc_b, 'stock_food', '2026-11-30'), format('%L, %L, %L, %L, 1', org_b, loc_b, 'stock_food', '2026-11-29'), format('%L, %L, %L, %L, 1', org_b, loc_b, 'stock_food', '2030-11-30'),
      format('%L, %L, %L, %L, -1, 890000', org_b, loc_b, 'stock_food', '2026-11-30'), format('%L, %L, %L, %L, 1', org_b, loc_b, 'cleaning', '2026-11-30')] loop
    r := pg_temp.as_user(ub, 'select public.fin_save_stock_value(' || k || ')'); if r not like 'ERR:22023%' then v := v || ' took ' || k || r; end if;
  end loop;
  if pg_temp.as_user(uo, format('select public.fin_save_stock_value(%L, %L, %L, %L, 5)', org, loc, 'stock_food', '2026-11-30')) not like 'ERR:22023%Stock%' then v := v || ' typed beside Stock'; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_stock_value(%L, %L, %L, %L, null, 890000)', org_b, loc_b, 'stock_food', '2026-11-30')) || pg_temp.f(org_b, loc_b, '2026-11-01', 'stock_food');
  if r <> '7000 estimate bills, 3350000 estimate bills' then v := v || ' taken away ' || r; end if;
  perform pg_temp.as_user(ub, format('select public.fin_save_stock_value(%L, %L, %L, %L, 890000)', org_b, loc_b, 'stock_food', '2026-11-30'));
  if v = '' then passed := passed + 1; else fails := fails || ('U7' || v); end if;

  -- U8 an item without a cost, bought or counted, makes an estimate and never £0; an item that is all gone needs none
  v := '';
  m := pg_temp.moves(fish, 'delivery', 5, '2026-11-21 09:00+00', null, 0);
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food'); if r <> '3350000 estimate stock_some_costs_missing' then v := v || ' bought ' || r; end if;
  delete from public.st_movements where id = m;
  update public.st_movements set unit_cost_exact = 0 where stocktake_id = st and item_id = fish;
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ' ' || (pg_temp.used(org, loc, '2026-11-01', 'stock_food') ->> 'end_state'); if r <> '3350000 estimate stock no_cost' then v := v || ' counted ' || r; end if;
  update public.st_stocktake_counts set quantity = 0 where stocktake_id = st and item_id = fish;
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food'); if r <> '3490000 ok stock_counted' then v := v || ' all gone ' || r; end if;
  update public.st_stocktake_counts set quantity = 900 where stocktake_id = st and item_id = fish; update public.st_movements set unit_cost_exact = 100 where stocktake_id = st and item_id = fish;
  -- more at the end than there was to use: a delivery is missing, so it is no counted figure
  update public.st_stocktake_counts set quantity = 99999 where stocktake_id = st and item_id = fish;
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ' ' || (pg_temp.used(org, loc, '2026-11-01', 'stock_food') ->> 'below'); if r <> '3350000 estimate stock true' then v := v || ' below nothing ' || r; end if;
  update public.st_stocktake_counts set quantity = 900 where stocktake_id = st and item_id = fish;
  -- counted, and nothing bought by any route: what is missing is not free
  if pg_temp.used(org, loc, '2026-12-01', 'stock_food') ->> 'end_state' not in ('not_over', 'no_count') then v := v || ' a month that is not over'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U8' || v); end if;

  -- U9 goods moved from one property to another: less here, the same more there, and nothing for the business
  v := '';
  beef2 := pg_temp.item(org, loc2, 'Beef', 'food', 100);
  perform pg_temp.moves(beef2, 'delivery', 1000, '2026-11-05 09:00+00');
  n := split_part(pg_temp.f(org, loc, '2026-11-01', 'stock_food'), ' ', 1)::bigint + split_part(pg_temp.f(org, loc2, '2026-11-01', 'stock_food'), ' ', 1)::bigint;
  perform pg_temp.moves(beef, 'adjustment', -250, '2026-11-07 09:00+00', 'transfer'), pg_temp.moves(beef2, 'adjustment', 250, '2026-11-07 09:00+00', 'transfer');
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food') || ', ' || pg_temp.f(org, loc2, '2026-11-01', 'stock_food');
  if r <> '3375000 ok stock_counted, 125000 estimate stock' or n <> 3375000 + 125000 then v := v || ' ' || r || ' before ' || n; end if;
  if pg_temp.used(org, loc, '2026-11-01', 'stock_food') ->> 'moved_pence' <> '-25000' then v := v || ' moved'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U9' || v); end if;

  -- U10 a credit note for goods that Stock sent back is the same money; one for more takes the rest too
  v := '';
  foreach k in array array['10000 3375000', '60000 3355000'] loop
    r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Butcher', 'bill_date', '2026-11-09', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', split_part(k, ' ', 1)::int, 'is_credit', true)));
    if r like 'ERR%' then v := v || r; end if;
    r := pg_temp.f(org, loc, '2026-11-01', 'stock_food'); if r <> split_part(k, ' ', 2) || ' ok stock_counted' then v := v || ' ' || k || ' got ' || r; end if;
    delete from private.fin_bills where organisation_id = org and is_credit;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('U10' || v); end if;

  -- U11 a closed month keeps its numbers, how they were worked out too. What arrives later is listed, and the next month starts where this one ended
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, z.key)) from private.fin_lines z where z.section in ('wages', 'direct', 'shared', 'property');
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc, 'wages', 'bills'));
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Payroll', 'line', 'wages', 'area', 'shared', 'net_pence', 100000, 'from_month', '2026-01-01')));
  r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, ''done'', true, %L)', org, loc, '2026-11-01', 'locked', 'hidden people_not_typed')); if r <> '' then v := v || ' lock ' || r; end if;
  if exists (select 1 from pg_temp.as_user(uo, format('select bool_or(changed_since_lock) from public.fin_profit_and_loss(%L, %L, %L, %L)', org, loc, '2026-11-01', '2026-11-01')) c where c <> 'false') then v := v || ' changed at once'; end if;
  m := pg_temp.moves(beef, 'delivery', 40, '2026-11-28 09:00+00'); update public.st_movements set recorded_at = now() + interval '1 minute' where id = m;
  update public.st_stocktake_counts set quantity = quantity - 100 where stocktake_id = st and item_id = fish;
  j := pg_temp.gp(uo, org, loc, '2026-11-01');
  if (j #>> '{properties,0,locked}', j #>> '{properties,0,lines,stock_food,used_pence}', j #>> '{properties,0,lines,stock_food,end_pence}') is distinct from ('true', '3375000', '890000') then v := v || ' kept ' || j; end if;
  if (select string_agg(e ->> 'amount_pence', ',') from jsonb_array_elements(j #> '{properties,0,rows}') e where e ->> 'line' = 'stock_food') is distinct from '3375000' then v := v || ' rows'; end if;
  if (select string_agg((e ->> 'name') || ' ' || (e ->> 'pence') || ' ' || (e ->> 'day'), ',') from jsonb_array_elements(j #> '{properties,0,late}') e) is distinct from 'Beef 4000 2026-11-28' then v := v || ' late ' || (j #>> '{properties,0,late}'); end if;
  if pg_temp.used(org, loc, '2026-12-01', 'stock_food') ->> 'start_pence' <> '890000' then v := v || ' next start ' || pg_temp.used(org, loc, '2026-12-01', 'stock_food'); end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, ''again'', true, %L)', org, loc, '2026-11-01', 'open', 'hidden people_not_typed')); if r <> '' then v := v || ' reopen ' || r; end if;
  if pg_temp.used(org, loc, '2026-12-01', 'stock_food') ->> 'start_pence' <> '880000' or private.fin_is_fresh(org, loc, '2026-12-01', null) then v := v || ' reopened'; end if;
  update public.st_stocktake_counts set quantity = quantity + 100 where stocktake_id = st and item_id = fish; delete from public.st_movements where id = m;
  if v = '' then passed := passed + 1; else fails := fails || ('U11' || v); end if;

  -- U12 food and drink of the sales: from the days when every day says so, else typed for the month, and only when it adds up
  v := '';
  j := pg_temp.gp(uo, org, loc, '2026-11-01'); if j #>> '{properties,0,split}' is not null then v := v || ' from nowhere'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_food_split(%L, %L, %L, 11800000, 6200001)', org, loc, '2026-11-01')); if r not like 'ERR:22023%' then v := v || ' does not add up ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_food_split(%L, %L, %L, 11800000, 6200000)', org, loc, '2026-11-01')); if r <> '' then v := v || r; end if;
  j := pg_temp.gp(uo, org, loc, '2026-11-01') #> '{properties,0,split}'; if (j ->> 'food_pence', j ->> 'drink_pence', j ->> 'from') is distinct from ('11800000', '6200000', 'typed') then v := v || ' typed ' || coalesce(j::text, 'none'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 17000000, 18000000)', org, loc, 'sales_food_drink', '2026-11-01'));
  if pg_temp.gp(uo, org, loc, '2026-11-01') #>> '{properties,0,split}' is not null then v := v || ' kept after the sales changed'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 18000000, 17000000)', org, loc, 'sales_food_drink', '2026-11-01'));
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc2, '2026-11-03', 'food_drink', 'manual', 1000), (org, loc2, '2026-11-04', 'food_drink', 'manual', 2000);
  insert into private.fin_day_sales (organisation_id, location_id, day, stream, vat_pence, food_pence, drink_pence) values (org, loc2, '2026-11-03', 'food_drink', 0, 700, 300);
  perform pg_temp.f(org, loc2, '2026-11-01', 'stock_food');
  if pg_temp.gp(uo, org, loc2, '2026-11-01') #>> '{properties,0,split}' is not null then v := v || ' one day has none'; end if;
  insert into private.fin_day_sales (organisation_id, location_id, day, stream, vat_pence, food_pence, drink_pence) values (org, loc2, '2026-11-04', 'food_drink', 0, 1500, 500);
  j := pg_temp.gp(uo, org, loc2, '2026-11-01') #> '{properties,0,split}'; if (j ->> 'food_pence', j ->> 'drink_pence', j ->> 'from') is distinct from ('2200', '800', 'days') then v := v || ' days ' || coalesce(j::text, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U12' || v); end if;

  -- U13 what is due: only where the business counts its stock, only in the last five days of the month, until somebody has counted
  v := '';
  if private.fin_stock_due_on(org, loc, '2026-11-25') is not null then v := v || ' too early'; end if;
  update public.st_stocktakes set status = 'cancelled', submitted_at = null, approved_at = null where organisation_id = org and started_at > '2026-11-10';
  if private.fin_stock_due_on(org, loc, '2026-11-26') is distinct from date '2026-11-30' then v := v || ' the last five days'; end if;
  if private.fin_stock_due_on(org, loc2, '2026-11-26') is not null then v := v || ' never counted here'; end if;
  perform pg_temp.counts(org, loc, 'food', '2026-11-29 12:00+00', jsonb_build_object(beef, 1, fish, 1), 'submitted');
  if private.fin_stock_due_on(org, loc, '2026-11-30') is not null then v := v || ' counted'; end if;
  r := pg_temp.as_user(uo, format('select count(*) from public.fin_stock_due(%L)', org)); if r like 'ERR%' then v := v || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U13' || v); end if;

  -- U14 another business, another property, no second factor and nobody signed in: nothing
  v := '';
  foreach k in array array[format('select public.fin_gross_profit(%L, %L, %L)', org, loc, '2026-11-01'), format('select public.fin_gross_profit(%L, %L, %L)', org, null, '2026-11-01'), format('select public.fin_save_food_split(%L, %L, %L, 1, 1)', org, loc, '2026-11-01'),
      format('select public.fin_save_stock_value(%L, %L, %L, %L, 1)', org, loc, 'stock_food', '2026-11-30'), format('select count(*) from public.fin_stock_due(%L)', org)] loop
    if pg_temp.as_user(ub, k) not like 'ERR:42501%' then v := v || ' other business ' || k; end if;
    if pg_temp.as_user(uo, k, 'aal1') not like 'ERR:42501%' then v := v || ' aal1 ' || k; end if;
    if pg_temp.as_user(uc, k) not like 'ERR:42501%' then v := v || ' counter ' || k; end if;
    perform set_config('role', 'anon', true);
    begin execute k; v := v || ' anon ' || k; exception when insufficient_privilege then null; end;
    perform set_config('role', 'none', true);
  end loop;
  if pg_temp.as_user(um, format('select public.fin_gross_profit(%L, %L, %L)', org, loc2, '2026-11-01')) not like 'ERR:42501%' or pg_temp.as_user(um, format('select public.fin_gross_profit(%L, null, %L)', org, '2026-11-01')) not like 'ERR:42501%'
     or pg_temp.as_user(um, format('select public.fin_gross_profit(%L, %L, %L)', org, loc, '2026-11-01')) like 'ERR%' then v := v || ' one property'; end if;
  if pg_temp.as_user(um, format('select public.fin_save_food_split(%L, %L, %L, 1, 1)', org, loc, '2026-11-01')) not like 'ERR:42501%' then v := v || ' typed without the right to'; end if;
  if jsonb_array_length(pg_temp.gp(uo, org, null, '2026-11-01') -> 'properties') <> 4 then v := v || ' whole business ' || pg_temp.gp(uo, org, null, '2026-11-01'); end if;
  if pg_temp.gp(uo, org, loc_b, '2026-11-01') ->> 'error' not like 'ERR:42501%' then v := v || ' mixed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('U14' || v); end if;

  if passed = 14 then raise exception 'FINANCE STOCK USED TESTS PASSED (14/14)'; end if;
  raise exception 'FINANCE STOCK USED TESTS FAILED (%/14): %', passed, array_to_string(fails, ' | ');
end $t$;
