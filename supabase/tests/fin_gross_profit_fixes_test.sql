-- Taventra Hub · Finance Part 3, review of the stock used and the gross profit (migration 20270113100090).
-- Every item, delivery, return, count, hand-in and sign-off is made by the functions of Stock, as the person who does it; only the clock is moved afterwards.
-- Self-rolling-back. success → "FINANCE GROSS PROFIT FIXES TESTS PASSED (13/13)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; loc3 uuid; loc4 uuid; loc5 uuid; loc6 uuid; loc7 uuid; loc8 uuid; loc9 uuid; loc10 uuid; j jsonb; a record;
  beef uuid; fish uuid; wine uuid; herbs uuid; st uuid; sup uuid; v text; r text; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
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
    -- does something in Stock as a person, and then says that it happened at p_at
    create function pg_temp.at(p_at timestamptz, p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, 'select ' || p_sql);
    begin
      if r like 'ERR%' then raise exception '% in %', r, p_sql; end if;
      update public.st_movements set occurred_at = p_at, recorded_at = p_at where recorded_at = now();
      update public.st_items set created_at = p_at where created_at = now();
      update public.st_stocktake_counts set counted_at = p_at, received_at = p_at where received_at = now();
      update public.st_stocktakes set started_at = p_at where started_at = now();
      update public.st_stocktakes set submitted_at = p_at where submitted_at = now();
      update public.st_stocktakes set approved_at = p_at where approved_at = now();
      if to_regclass('private.st_item_categories') is not null then execute 'update private.st_item_categories set until = $1 where until = now()' using p_at; end if;
      return r;
    end $b$;
    create function pg_temp.item(p_uid uuid, p_loc uuid, p_name text, p_cat text, p_at timestamptz, p_opening numeric default null, p_cost integer default 100) returns uuid language sql as $b$
      select pg_temp.at(p_at, p_uid, format('public.st_save_item(%L, null, %L, %L, %L, ''each'', null, null, null, %s, null, null, %L)', l.organisation_id, l.id, p_name, p_cat, p_cost, p_opening))::uuid from public.locations l where l.id = p_loc $b$;
    create function pg_temp.adjust(p_uid uuid, p_item uuid, p_qty numeric, p_reason text, p_at timestamptz) returns text language sql as $b$
      select pg_temp.at(p_at, p_uid, format('public.st_adjust(%L, %L, %s, %L, %L, gen_random_uuid())', i.organisation_id, i.id, p_qty, p_reason, 'As agreed')) from public.st_items i where i.id = p_item $b$;
    create function pg_temp.deliver(p_uid uuid, p_item uuid, p_qty numeric, p_at timestamptz) returns text language sql as $b$
      select pg_temp.at(p_at, p_uid, format('public.st_book_delivery(%L, %L, null, null, %L, gen_random_uuid())', i.organisation_id, i.location_id, jsonb_build_array(jsonb_build_object('item_id', i.id, 'quantity', p_qty, 'unit_cost_pence', i.unit_cost_pence)))) from public.st_items i where i.id = p_item $b$;
    -- started and counted at p_at; handed in at p_in, signed at the same time by p_sign
    create function pg_temp.start(p_uid uuid, p_loc uuid, p_items jsonb, p_at timestamptz) returns uuid language plpgsql as $b$
    declare t uuid; e record; o uuid;
    begin
      select organisation_id into o from public.locations where id = p_loc;
      t := pg_temp.at(p_at, p_uid, format('public.st_start_stocktake(%L, %L, null, gen_random_uuid())', o, p_loc));
      for e in select * from jsonb_each_text(p_items) loop
        perform pg_temp.at(p_at, p_uid, format('public.st_record_count(%L, %L, %L, %s, gen_random_uuid(), null)', o, t, e.key, e.value));
      end loop;
      return t;
    end $b$;
    create function pg_temp.hand_in(p_uid uuid, p_sign uuid, p_take uuid, p_at timestamptz) returns void language plpgsql as $b$
    declare o uuid;
    begin
      select organisation_id into o from public.st_stocktakes where id = p_take;
      perform pg_temp.at(p_at, p_uid, format('public.st_submit_stocktake(%L, %L, null)', o, p_take));
      perform pg_temp.at(p_at, p_sign, format('public.st_approve_stocktake(%L, %L, null)', o, p_take));
    end $b$;
    create function pg_temp.f(p_org uuid, p_loc uuid, p_month date, p_line text) returns text language plpgsql as $b$
      begin perform private.fin_work_out_month(p_org, p_loc, p_month);
        return coalesce((select string_agg(coalesce(y.amount_pence::text, 'null') || ' ' || y.status || ' ' || y.source, ', ' order by y.area) from private.fin_month_rows y
                         where y.organisation_id = p_org and y.location_id is not distinct from p_loc and y.month = p_month and y.line = p_line), 'none'); end $b$;
    create function pg_temp.used(p_org uuid, p_loc uuid, p_month date, p_line text) returns jsonb language sql as $b$ select private.fin_stock_month(p_org, p_loc, p_month) -> 'lines' -> p_line $b$;
    create function pg_temp.gp(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns jsonb language plpgsql as $b$
      declare r text := pg_temp.as_user(p_uid, format('select public.fin_gross_profit(%L, %L, %L)', p_org, p_loc, p_month));
      begin return case when r like 'ERR%' then jsonb_build_object('error', r) else r::jsonb end; end $b$;
    -- food and drink of the two pages for one month: sales and stock, with how many amounts are not there
    create function pg_temp.pages(p_uid uuid, p_org uuid, p_month date, out pl text, out gp text) language plpgsql as $b$
    begin
      pl := pg_temp.as_user(p_uid, format('select string_agg(x.what || '' '' || x.pence || '' '' || x.gaps, '', '' order by x.what) from (select left(p.line, 5) as what, coalesce(sum(p.amount_pence), 0) as pence, count(*) filter (where p.amount_pence is null) as gaps
              from public.fin_profit_and_loss(%L, null, %L, %L) p where p.line = ''sales_food_drink'' or p.line like ''stock\_%%'' group by 1) x', p_org, p_month, p_month));
      select string_agg(x.what || ' ' || x.pence || ' ' || x.gaps, ', ' order by x.what) into gp from (
        select left(e ->> 'line', 5) as what, coalesce(sum((e ->> 'amount_pence')::bigint), 0) as pence, count(*) filter (where e ->> 'amount_pence' is null) as gaps
        from jsonb_array_elements(pg_temp.gp(p_uid, p_org, null, p_month) -> 'properties') p cross join jsonb_array_elements(p -> 'rows') e group by 1) x;
    end $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ug]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org', 'fin-' || sfx, '{hotel}', 'One'));
  select id into org from public.organisations where slug = 'fin-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org, 'module', 'stock', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org, 'stock');
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, x.id from public.roles x where x.organisation_id = org and x.key = 'owner';
  foreach k in array array['2', '3', '4', '5', '6', '7', '8', '9', '10'] loop
    insert into public.locations (organisation_id, name) values (org, 'Site ' || k);
  end loop;
  select max(id::text) filter (where name = 'Site 2')::uuid, max(id::text) filter (where name = 'Site 3')::uuid, max(id::text) filter (where name = 'Site 4')::uuid, max(id::text) filter (where name = 'Site 5')::uuid, max(id::text) filter (where name = 'Site 6')::uuid,
         max(id::text) filter (where name = 'Site 7')::uuid, max(id::text) filter (where name = 'Site 8')::uuid, max(id::text) filter (where name = 'Site 9')::uuid, max(id::text) filter (where name = 'Site 10')::uuid
    into loc2, loc3, loc4, loc5, loc6, loc7, loc8, loc9, loc10 from public.locations where organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 1000000)', org, l.id, 'sales_food_drink', d)) from public.locations l cross join unnest(array['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']::date[]) d
  where l.organisation_id = org;

  -- G1 £400 sent back in October and credited in November: £2,600 and £3,000. A second credit note finds nothing left to settle
  v := '';
  beef := pg_temp.item(uo, loc, 'Beef', 'food', '2026-07-01 09:00+00');
  perform pg_temp.deliver(uo, beef, 3000, '2026-10-05 09:00+00'), pg_temp.adjust(uo, beef, -400, 'supplier_return', '2026-10-28 09:00+00'), pg_temp.deliver(uo, beef, 3000, '2026-11-05 09:00+00');
  perform private.fin_work_out_month(org, loc, '2026-11-01');
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Butcher', 'bill_date', '2026-11-03', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 40000, 'is_credit', true)));
  if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.f(org, loc, '2026-10-01', 'stock_food') || ', ' || pg_temp.f(org, loc, '2026-11-01', 'stock_food'); if r <> '260000 estimate stock, 300000 estimate stock' then v := v || ' ' || r; end if;
  -- £500 more in November: only that is left over
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Butcher', 'bill_date', '2026-11-20', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 50000, 'is_credit', true)));
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food'); if r <> '250000 estimate stock' then v := v || ' left over ' || r; end if;
  -- sent back later on in the month of the credit note: the larger of the two
  perform pg_temp.adjust(uo, beef, -600, 'supplier_return', '2026-11-25 09:00+00');
  r := pg_temp.f(org, loc, '2026-11-01', 'stock_food'); if r <> '240000 estimate stock' then v := v || ' same month ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G1' || v); end if;

  -- G2 oldest first, from three months before and no further; and the month knows that an earlier return changes it
  v := '';
  beef := pg_temp.item(uo, loc2, 'Beef', 'food', '2026-07-01 09:00+00');
  perform pg_temp.deliver(uo, beef, 3000, d) from unnest(array['2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05']::timestamptz[]) d;
  perform pg_temp.adjust(uo, beef, -100, 'supplier_return', '2026-07-20 09:00+00'), pg_temp.adjust(uo, beef, -200, 'supplier_return', '2026-08-20 09:00+00');
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Butcher', 'bill_date', d, 'line', 'stock_food', 'area', 'food_drink', 'net_pence', p, 'is_credit', true)))
  from (values ('2026-10-09'::date, 15000), ('2026-11-09', 30000)) x(d, p);
  -- October: July 100 + August 50. November: August 150 and 150 left over
  r := pg_temp.f(org, loc2, '2026-10-01', 'stock_food') || ', ' || pg_temp.f(org, loc2, '2026-11-01', 'stock_food'); if r <> '300000 estimate stock, 285000 estimate stock' then v := v || ' ' || r; end if;
  if not private.fin_is_fresh(org, loc2, '2026-11-01', '15 minutes') then v := v || ' never fresh'; end if;
  perform pg_temp.adjust(uo, beef, -150, 'supplier_return', '2026-09-20 09:00+00');
  if private.fin_is_fresh(org, loc2, '2026-11-01', '15 minutes') then v := v || ' still fresh'; end if;
  r := pg_temp.f(org, loc2, '2026-11-01', 'stock_food'); if r <> '300000 estimate stock' then v := v || ' later return ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Butcher', 'bill_date', '2026-12-09', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 10000, 'is_credit', true)));
  perform pg_temp.deliver(uo, beef, 3000, '2026-12-05 09:00+00');
  if pg_temp.f(org, loc2, '2026-12-01', 'stock_food') not like '290000 estimate stock%' then v := v || ' settled twice ' || pg_temp.f(org, loc2, '2026-12-01', 'stock_food'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G2' || v); end if;

  -- G3 bills say what was bought: goods sent back in Stock and not yet credited come off too, and the credit note doesn't take them off again
  v := '';
  beef := pg_temp.item(uo, loc3, 'Beef', 'food', '2026-07-01 09:00+00', 5000);
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc3, 'stock', 'bills'));
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc3, 'supplier_name', 'Butcher', 'bill_date', d, 'line', 'stock_food', 'area', 'food_drink', 'net_pence', p, 'is_credit', c)))
  from (values ('2026-10-05'::date, 300000, false), ('2026-11-05', 300000, false), ('2026-11-09', 40000, true)) x(d, p, c);
  perform pg_temp.adjust(uo, beef, -400, 'supplier_return', '2026-10-28 09:00+00');
  r := pg_temp.f(org, loc3, '2026-10-01', 'stock_food') || ', ' || pg_temp.f(org, loc3, '2026-11-01', 'stock_food'); if r <> '260000 estimate bills, 300000 estimate bills' then v := v || ' ' || r; end if;
  if pg_temp.used(org, loc3, '2026-10-01', 'stock_food') ->> 'returned_pence' <> '40000' then v := v || ' not shown'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G3' || v); end if;

  -- G4 an item added on 10/11 with 500 on hand: beside deliveries it is used stock of its own, beside bills it isn't added. An estimate both times
  v := '';
  beef := pg_temp.item(uo, loc4, 'Beef', 'food', '2026-07-01 09:00+00', 1000);
  st := pg_temp.start(uo, loc4, jsonb_build_object(beef, 1000), '2026-10-31 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-10-31 23:00+00');
  perform pg_temp.deliver(uo, beef, 3000, '2026-11-05 09:00+00');
  fish := pg_temp.item(uo, loc4, 'Fish', 'food', '2026-11-10 09:00+00', 500);
  st := pg_temp.start(uo, loc4, jsonb_build_object(beef, 1000, fish, 500), '2026-11-30 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-11-30 23:00+00');
  j := pg_temp.used(org, loc4, '2026-11-01', 'stock_food');
  r := pg_temp.f(org, loc4, '2026-11-01', 'stock_food'); if r <> '300000 estimate stock_added' or (j ->> 'added_pence', j ->> 'by_counts') is distinct from ('50000', 'true') then v := v || ' ' || r || j; end if;
  if (j ->> 'start_pence')::int + (j ->> 'added_pence')::int + (j ->> 'bought_pence')::int - (j ->> 'returned_pence')::int + (j ->> 'moved_pence')::int - (j ->> 'end_pence')::int <> 300000 then v := v || ' does not add up'; end if;
  -- one with 200 added on 01/12 before a count of that day is in the end of November and not added again in December
  herbs := pg_temp.item(uo, loc4, 'Herbs', 'food', '2026-12-01 07:00+00', 200);
  update public.st_stocktakes set status = 'cancelled', submitted_at = null, approved_at = null where id = st;
  st := pg_temp.start(uo, loc4, jsonb_build_object(beef, 1000, fish, 500, herbs, 200), '2026-12-01 10:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-12-01 11:00+00');
  j := pg_temp.used(org, loc4, '2026-11-01', 'stock_food'); if (j ->> 'used_pence', j ->> 'added_pence', j ->> 'end_pence') is distinct from ('300000', '70000', '170000') then v := v || ' next morning ' || j; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc4, 'stock', 'bills'));
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc4, 'supplier_name', 'Butcher', 'bill_date', '2026-11-05', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 350000)));
  j := pg_temp.used(org, loc4, '2026-11-01', 'stock_food');
  r := pg_temp.f(org, loc4, '2026-11-01', 'stock_food'); if r <> '280000 estimate bills_added' or (j ->> 'added_pence', j ->> 'items_added') is distinct from ('0', 'true') then v := v || ' bills ' || r || j; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G4' || v); end if;

  -- G5 moved in or sent back without a cost: an estimate that says which. An item added without a cost too
  v := '';
  beef := pg_temp.item(uo, loc5, 'Beef', 'food', '2026-07-01 09:00+00', 1000); fish := pg_temp.item(uo, loc5, 'Fish', 'food', '2026-07-01 09:00+00', 300, 0);
  st := pg_temp.start(uo, loc5, jsonb_build_object(beef, 1000, fish, 0), '2026-10-31 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-10-31 23:00+00');
  perform pg_temp.deliver(uo, beef, 3000, '2026-11-05 09:00+00'), pg_temp.adjust(uo, fish, 700, 'transfer', '2026-11-12 09:00+00');
  st := pg_temp.start(uo, loc5, jsonb_build_object(beef, 500, fish, 0), '2026-11-30 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-11-30 23:00+00');
  r := pg_temp.f(org, loc5, '2026-11-01', 'stock_food') || ' ' || coalesce(pg_temp.used(org, loc5, '2026-11-01', 'stock_food') ->> 'no_cost', '-'); if r <> '300000 estimate stock_some_costs_missing ["moved"]' then v := v || ' moved ' || r; end if;
  perform pg_temp.adjust(uo, fish, -20, 'supplier_return', '2026-11-13 09:00+00');
  if pg_temp.used(org, loc5, '2026-11-01', 'stock_food') ->> 'no_cost' is distinct from '["returned", "moved"]' then v := v || ' returned ' || coalesce(pg_temp.used(org, loc5, '2026-11-01', 'stock_food') ->> 'no_cost', '-'); end if;
  -- nothing else happened: not £0 and counted
  beef := pg_temp.item(uo, loc6, 'Beef', 'food', '2026-07-01 09:00+00', 10, 0);
  st := pg_temp.start(uo, loc6, jsonb_build_object(beef, 0), '2026-10-31 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-10-31 23:00+00');
  perform pg_temp.adjust(uo, beef, 5, 'transfer', '2026-11-12 09:00+00');
  st := pg_temp.start(uo, loc6, jsonb_build_object(beef, 0), '2026-11-30 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-11-30 23:00+00');
  r := pg_temp.f(org, loc6, '2026-11-01', 'stock_food'); if r not like 'null %' then v := v || ' alone ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G5' || v); end if;

  -- G6 an item added after the count and before it was handed in leaves nothing out; a count of 30/11 handed in on 11/12 is the count of 30/11
  v := '';
  beef := pg_temp.item(uo, loc7, 'Beef', 'food', '2026-07-01 09:00+00', 1000);
  st := pg_temp.start(uo, loc7, jsonb_build_object(beef, 1000), '2026-10-31 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-10-31 23:00+00');
  perform pg_temp.deliver(uo, beef, 3000, '2026-11-05 09:00+00');
  st := pg_temp.start(uo, loc7, jsonb_build_object(beef, 1200), '2026-11-30 22:00+00');
  perform private.fin_work_out_month(org, loc7, '2026-11-01');
  herbs := pg_temp.item(uo, loc7, 'Herbs', 'food', '2026-12-01 09:00+00', 50); wine := pg_temp.item(uo, loc7, 'Wine', 'alcohol', '2026-12-01 09:00+00', 50);
  perform pg_temp.hand_in(uo, ug, st, '2026-12-11 12:00+00');
  if private.fin_is_fresh(org, loc7, '2026-11-01', '15 minutes') then v := v || ' still fresh'; end if;
  r := pg_temp.f(org, loc7, '2026-11-01', 'stock_food') || ' ' || coalesce(pg_temp.used(org, loc7, '2026-11-01', 'stock_food') ->> 'end_on', '-'); if r <> '280000 ok stock_counted 2026-11-30' then v := v || ' ' || r || pg_temp.used(org, loc7, '2026-11-01', 'stock_food'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G6' || v); end if;

  -- G7 nothing bought, and goods moved out or sent back: not known, and never minus. The month can be closed when somebody says that nothing was spent
  v := '';
  beef := pg_temp.item(uo, loc8, 'Beef', 'food', '2026-07-01 09:00+00', 1000); wine := pg_temp.item(uo, loc8, 'Wine', 'alcohol', '2026-07-01 09:00+00', 1000);
  perform pg_temp.deliver(uo, beef, 3000, '2026-10-05 09:00+00'), pg_temp.adjust(uo, wine, -200, 'transfer', '2026-10-12 09:00+00'), pg_temp.adjust(uo, beef, -50, 'supplier_return', '2026-11-12 09:00+00');
  r := pg_temp.f(org, loc8, '2026-10-01', 'stock_drink') || ', ' || pg_temp.f(org, loc8, '2026-10-01', 'stock_food') || ', ' || pg_temp.f(org, loc8, '2026-11-01', 'stock_food');
  if r <> 'null not_known stock, 300000 estimate stock, null missing stock_not_entered' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, loc8, 'stock_food', '2026-11-01')) || pg_temp.f(org, loc8, '2026-11-01', 'stock_food'); if r <> '0 ok nothing_spent' then v := v || ' nothing spent ' || r; end if;
  -- counted at one end, and nothing bought: not known either, in the rows that every page reads
  st := pg_temp.start(uo, loc8, jsonb_build_object(beef, 1000, wine, 800), '2026-08-31 20:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-08-31 21:00+00');
  perform pg_temp.deliver(uo, beef, 100, '2026-09-05 09:00+00');
  r := pg_temp.f(org, loc8, '2026-09-01', 'stock_drink'); if r <> 'null not_known stock' then v := v || ' held ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G7' || v); end if;

  -- G8 an item that became alcohol on 15/11: October keeps it as food, November starts with it as food and ends with it as drink, and both months agree
  v := '';
  beef := pg_temp.item(uo, loc9, 'Beef', 'food', '2026-07-01 09:00+00', 1000); fish := pg_temp.item(uo, loc9, 'Cooking wine', 'food', '2026-07-01 09:00+00', 500); wine := pg_temp.item(uo, loc9, 'Wine', 'alcohol', '2026-07-01 09:00+00', 800);
  st := pg_temp.start(uo, loc9, jsonb_build_object(beef, 1000, fish, 500, wine, 800), '2026-09-30 20:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-09-30 21:00+00');
  st := pg_temp.start(uo, loc9, jsonb_build_object(beef, 1000, fish, 500, wine, 800), '2026-10-31 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-10-31 23:00+00');
  perform pg_temp.deliver(uo, beef, 3000, d), pg_temp.deliver(uo, wine, 900, d) from unnest(array['2026-10-05', '2026-11-05']::timestamptz[]) d;
  perform pg_temp.at('2026-11-15 09:00+00', uo, format('public.st_save_item(%L, %L, null, %L, %L, ''each'', null, null, null, 100, null, null)', org, fish, 'Cooking wine', 'alcohol'));
  st := pg_temp.start(uo, loc9, jsonb_build_object(beef, 1000, fish, 500, wine, 800), '2026-11-30 22:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-11-30 23:00+00');
  select string_agg(concat_ws(' ', x.u ->> 'start_pence', x.u ->> 'end_pence', x.u ->> 'used_pence', x.u ->> 'status'), ', ' order by d, l) into r
  from unnest(array['2026-10-01', '2026-11-01']::date[]) d cross join unnest(array['stock_drink', 'stock_food']) l cross join lateral (select pg_temp.used(org, loc9, d, l) as u) x;
  if r <> '80000 80000 90000 ok, 150000 150000 300000 ok, 80000 130000 90000 ok, 150000 100000 300000 ok' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G8' || v); end if;

  -- G9 closed in one statement: what is kept makes up the amounts that are kept, and a count made after the month was closed doesn't move it
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, l.id, z.key)) from private.fin_lines z cross join public.locations l where z.section in ('wages', 'direct', 'shared', 'property') and l.organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, l.id, 'wages', 'none')) from public.locations l where l.organisation_id = org;
  foreach k in array array[loc4::text, loc10::text] loop
    if k = loc10::text then beef := pg_temp.item(uo, loc10, 'Beef', 'food', '2026-07-01 09:00+00', 1000); perform pg_temp.deliver(uo, beef, 3000, '2026-11-05 09:00+00'); end if;
    r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, ''done'', true)', org, k, '2026-11-01', 'locked')); if r <> '' then v := v || ' lock ' || r; end if;
    if (select m.stock #>> '{lines,stock_food,used_pence}' is distinct from e.amount_pence::text from private.fin_latest_months(org) m cross join lateral jsonb_populate_recordset(null::private.fin_row, m.rows) e where m.location_id = k::uuid and m.month = '2026-11-01' and e.line = 'stock_food') then v := v || ' kept'; end if;
  end loop;
  st := pg_temp.start(uo, loc10, jsonb_build_object(beef, 700), '2026-12-01 10:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-12-05 10:00+00');
  j := pg_temp.gp(uo, org, loc10, '2026-11-01') #> '{properties,0,lines,stock_food}'; if (j ->> 'used_pence', j ->> 'end_state') is distinct from ('300000', 'no_count') then v := v || ' moved ' || coalesce(j::text, 'nothing'); end if;
  if pg_get_functiondef('public.fin_set_month_status'::regproc) !~ 'fin_stock_month' then v := v || ' read apart'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G9' || v); end if;

  -- G10 an open month: the rows and how they were worked out are of the same moment, also when a delivery came in after the month was worked out
  v := '';
  perform private.fin_work_out_month(org, loc7, '2026-11-01');
  select i.id into beef from public.st_items i where i.location_id = loc7 and i.name = 'Beef'; perform pg_temp.deliver(uo, beef, 77, '2026-11-20 09:00+00');
  j := pg_temp.gp(uo, org, loc7, '2026-11-01');
  if (select string_agg(e ->> 'amount_pence', ',') from jsonb_array_elements(j #> '{properties,0,rows}') e where e ->> 'line' = 'stock_food') is distinct from j #>> '{properties,0,lines,stock_food,used_pence}' then v := v || ' ' || j; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G10' || v); end if;

  -- G11 a month closed before stock was counted: the new way of working it out is no change; an amount is
  v := '';
  beef := pg_temp.item(uo, loc6, 'Pork', 'food', '2026-07-01 09:00+00', 0, 100); wine := pg_temp.item(uo, loc6, 'Wine', 'alcohol', '2026-07-01 09:00+00', 100);
  st := pg_temp.start(uo, loc6, (select jsonb_object_agg(i.id, 100) from public.st_items i where i.location_id = loc6), '2026-07-31 20:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-07-31 21:00+00');
  perform pg_temp.deliver(uo, beef, 3000, '2026-08-05 09:00+00'), pg_temp.adjust(uo, beef, -100, 'supplier_return', '2026-08-09 09:00+00');
  update public.st_movements set unit_cost_exact = 100.3333 where item_id = beef and kind = 'delivery';
  st := pg_temp.start(uo, loc6, (select jsonb_object_agg(i.id, 600) from public.st_items i where i.location_id = loc6), '2026-08-31 20:00+00'); perform pg_temp.hand_in(uo, ug, st, '2026-08-31 21:00+00');
  perform pg_temp.at('2026-08-12 09:00+00', uo, format('public.st_record_waste(%L, %L, 30, ''spoiled'', null, gen_random_uuid(), null)', org, beef));
  r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, ''done'', true)', org, loc6, '2026-08-01', 'locked')); if r <> '' then v := v || ' lock ' || r; end if;
  -- as it was kept then: what was delivered, in whole pence for one unit, and no row for a drink that was only counted
  update private.fin_months m set stock = null, rows = (select jsonb_agg(case when e ->> 'line' = 'stock_food' then e || '{"amount_pence": 300000, "status": "estimate", "source": "stock"}' when e ->> 'line' = 'memo_waste' then e || '{"amount_pence": 3000}' else e end)
                                                        from jsonb_array_elements(m.rows) e where e ->> 'line' <> 'stock_drink')
  where m.location_id = loc6 and m.month = '2026-08-01';
  k := format('select bool_or(changed_since_lock)::text from public.fin_profit_and_loss(%L, %L, %L, %L)', org, loc6, '2026-08-01', '2026-08-01');
  if pg_temp.as_user(uo, k) <> 'false' then v := v || ' the method'; end if;
  perform pg_temp.deliver(uo, beef, 5, '2026-08-06 09:00+00'); perform private.fin_work_out_month(org, loc6, '2026-08-01');
  if pg_temp.as_user(uo, k) <> 'true' then v := v || ' the amount'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G11' || v); end if;

  -- G12 the two pages for one month of the whole business: the same sales and the same stock. With a property that has no sales figure, and with the business's own accounts
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, null, 1000000)', org, loc9, 'sales_food_drink', '2026-10-01'));
  a := pg_temp.pages(uo, org, '2026-10-01'); if a.pl is distinct from a.gp or a.pl not like 'sales 9000000 1,%' then v := v || ' properties ' || coalesce(a.pl, 'none') || ' / ' || coalesce(a.gp, 'none'); end if;
  insert into private.fin_imports (organisation_id, month, file_name) values (org, '2026-10-01', 'all.csv') returning id into st;
  insert into private.fin_import_rows (import_id, account_key, name, amount_pence) values (st, 'sales', 'Sales', 5000000), (st, 'cogs', 'Food', -1500000);
  insert into private.fin_account_map (organisation_id, account_key, line, area) values (org, 'sales', 'sales_food_drink', 'food_drink'), (org, 'cogs', 'stock_food', 'food_drink');
  perform private.fin_mark_stale(org, true, null, '2026-10-01', '2026-10-01');
  a := pg_temp.pages(uo, org, '2026-10-01'); if a.pl is distinct from a.gp or a.pl <> 'sales 5000000 0, stock 1500000 0' then v := v || ' own accounts ' || coalesce(a.pl, 'none') || ' / ' || coalesce(a.gp, 'none'); end if;
  -- one property alone still has its own
  if jsonb_array_length(pg_temp.gp(uo, org, loc, '2026-10-01') #> '{properties,0,rows}') = 0 then v := v || ' one property'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G12' || v); end if;

  -- G13 the past of a category is nobody's to read or write
  v := '';
  if to_regclass('private.st_item_categories') is null then v := v || ' no history';
  else execute 'select count(*) from private.st_item_categories h join public.st_items i on i.id = h.item_id where i.organisation_id = $1' into r using org; if r <> '1' then v := v || ' history ' || r; end if; end if;
  if pg_temp.as_user(uo, 'select count(*) from private.st_item_categories') not like 'ERR:42501%' then v := v || ' readable'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('G13' || v); end if;

  if passed = 13 then raise exception 'FINANCE GROSS PROFIT FIXES TESTS PASSED (13/13)'; end if;
  raise exception 'FINANCE GROSS PROFIT FIXES TESTS FAILED (%/13): %', passed, array_to_string(fails, ' | ');
end $t$;
