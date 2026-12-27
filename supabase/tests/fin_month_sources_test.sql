-- Taventra Hub · Finance Part 3: a module switched on or off, an item archived part way through a month, and the same figures however movements lie (migration 20270113100100).
-- Every item, delivery, count and sign-off is made by the functions of Stock, as the person who does it; only the clock is moved afterwards.
-- Self-rolling-back. success → "FINANCE MONTH SOURCES TESTS PASSED (5/5)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; loc3 uuid; loc4 uuid; j jsonb; a record;
  beef uuid; wine uuid; beer uuid; st uuid; v text; r text; k text; passed int := 0; fails text[] := '{}';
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
    create function pg_temp.count_all(p_uid uuid, p_sign uuid, p_loc uuid, p_items jsonb, p_at timestamptz) returns void language plpgsql as $b$
    begin perform pg_temp.hand_in(p_uid, p_sign, pg_temp.start(p_uid, p_loc, p_items, p_at), p_at + interval '1 hour'); end $b$;
    create function pg_temp.archive(p_uid uuid, p_item uuid, p_at timestamptz) returns void language plpgsql as $b$
    begin
      if pg_temp.as_user(p_uid, format('select public.st_set_item_archived(%L, %L, true)', (select organisation_id from public.st_items where id = p_item), p_item)) like 'ERR%' then raise exception 'archive'; end if;
      update public.st_items set archived_at = p_at where id = p_item;
    end $b$;
    -- the stock rows of a month as Profit and loss gives them, and whether it says that a closed month has changed
    create function pg_temp.pl(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select string_agg(concat_ws('' '', p.line, coalesce(p.amount_pence::text, ''null''), p.status, p.source, p.changed_since_lock), '', '' order by p.line) from public.fin_profit_and_loss(%L, %L, %L, %L) p where p.line like ''stock%%''', p_org, p_loc, p_month, p_month)) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ug]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org', 'fin-' || sfx, '{hotel}', 'One'));
  select id into org from public.organisations where slug = 'fin-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', m, 'manual' from unnest(array['finance', 'staff', 'rota', 'time_attendance', 'hr_pay', 'stock', 'events', 'spa', 'maintenance']) m;
  insert into public.organisation_modules (organisation_id, module_key) select org, m from unnest(array['finance', 'staff', 'rota', 'time_attendance', 'hr_pay', 'stock', 'events', 'spa', 'maintenance']) with ordinality u(m, n) order by n on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, x.id from public.roles x where x.organisation_id = org and x.key = 'owner';
  foreach k in array array['2', '3', '4'] loop insert into public.locations (organisation_id, name) values (org, 'Site ' || k); end loop;
  select max(id::text) filter (where name = 'Site 2')::uuid, max(id::text) filter (where name = 'Site 3')::uuid, max(id::text) filter (where name = 'Site 4')::uuid into loc2, loc3, loc4 from public.locations where organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, l.id, z.key)) from private.fin_lines z cross join public.locations l where z.section in ('wages', 'direct', 'shared', 'property') and l.organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, l.id, 'wages', 'none')) from public.locations l where l.organisation_id = org;

  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, l.id, x.f, x.o)) from public.locations l cross join (values ('sales_food_drink', 'typed'), ('sales_rooms', 'none'), ('sales_events', 'none'), ('sales_spa', 'none'), ('sales_other', 'none')) x(f, o) where l.organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 1000000)', org, loc, 'sales_food_drink', d)) from unnest(array['2026-09-01', '2026-10-01']::date[]) d;

  -- S1 Stock switched off: an open month is worked out again and says so; a closed month keeps its rows and isn't called changed. Switched on: as before
  v := '';
  beef := pg_temp.item(uo, loc, 'Beef', 'food', '2026-07-01 09:00+00', 1000);
  perform pg_temp.count_all(uo, ug, loc, jsonb_build_object(beef, 1000), d) from unnest(array['2026-08-31 20:00+00', '2026-09-30 20:00+00', '2026-10-31 22:00+00']::timestamptz[]) d;
  perform pg_temp.deliver(uo, beef, 3000, d) from unnest(array['2026-09-05', '2026-10-05']::timestamptz[]) d;
  r := pg_temp.as_user(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, ''done'', true)', org, loc, '2026-09-01', 'locked')); if r <> '' then v := v || ' lock ' || r; end if;
  k := pg_temp.pl(uo, org, loc, '2026-09-01') || ' / ' || pg_temp.pl(uo, org, loc, '2026-10-01');
  if k <> 'stock_food 300000 ok stock_counted f / stock_food 300000 ok stock_counted f' then v := v || ' before ' || k; end if;
  update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = 'stock';
  r := pg_temp.pl(uo, org, loc, '2026-09-01') || ' / ' || pg_temp.pl(uo, org, loc, '2026-10-01'); if r <> 'stock_food 300000 ok stock_counted f / stock_food null missing not_entered f' then v := v || ' off ' || r; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = 'stock';
  r := pg_temp.pl(uo, org, loc, '2026-09-01') || ' / ' || pg_temp.pl(uo, org, loc, '2026-10-01'); if r <> k then v := v || ' on ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S1' || v); end if;

  -- S2 every module that Finance reads from, and one whose plan ran out by itself. Another module changes nothing
  v := '';
  foreach k in array array['stock', 'events', 'spa', 'maintenance', 'time_attendance', 'rota', 'hr_pay'] loop
    perform private.fin_work_out_month(org, loc, d) from unnest(array['2026-09-01', '2026-10-01']::date[]) d;
    if not private.fin_is_fresh(org, loc, '2026-10-01', null) then v := v || ' never fresh'; end if;
    update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = k;
    if private.fin_is_fresh(org, loc, '2026-10-01', null) then v := v || ' ' || k; end if;
    if not private.fin_is_fresh(org, loc, '2026-09-01', null) then v := v || ' closed month ' || k; end if;
  end loop;
  foreach k in array array['rota', 'time_attendance', 'hr_pay', 'stock', 'events', 'spa', 'maintenance'] loop update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = k; end loop;
  perform private.fin_work_out_month(org, loc, '2026-10-01');
  update public.subscription_entitlements set valid_from = now() - interval '9 days', valid_to = now() - interval '1 day' where organisation_id = org and module_key = 'stock';
  if private.fin_is_fresh(org, loc, '2026-10-01', null) then v := v || ' plan'; end if;
  update public.subscription_entitlements set valid_to = null where organisation_id = org and module_key = 'stock';
  if not private.fin_is_fresh(org, loc, '2026-10-01', null) then v := v || ' plan again'; end if;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'allergens', 'manual') on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'allergens') on conflict do nothing;
  if not private.fin_is_fresh(org, loc, '2026-10-01', null) then v := v || ' allergens'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S2' || v); end if;

  -- S3 the only drink is archived on 15/11: nothing was left at the end, so £800 + £300 − £0 was used, and counted
  v := '';
  beef := pg_temp.item(uo, loc2, 'Beef', 'food', '2026-07-01 09:00+00', 1000); wine := pg_temp.item(uo, loc2, 'Wine', 'alcohol', '2026-07-01 09:00+00', 800);
  perform pg_temp.count_all(uo, ug, loc2, jsonb_build_object(beef, 1000, wine, 800), '2026-10-31 22:00+00');
  perform pg_temp.deliver(uo, wine, 300, '2026-11-05 09:00+00'), pg_temp.deliver(uo, beef, 500, '2026-11-05 09:00+00');
  perform private.fin_work_out_month(org, loc2, '2026-11-01');
  perform pg_temp.archive(uo, wine, '2026-11-15 09:00+00');
  if private.fin_is_fresh(org, loc2, '2026-11-01', '15 minutes') then v := v || ' still fresh'; end if;
  perform pg_temp.count_all(uo, ug, loc2, jsonb_build_object(beef, 700), '2026-11-30 22:00+00');
  r := pg_temp.f(org, loc2, '2026-11-01', 'stock_drink') || ', ' || pg_temp.f(org, loc2, '2026-11-01', 'stock_food'); if r <> '110000 ok stock_counted, 80000 ok stock_counted' then v := v || ' ' || r; end if;
  select concat_ws(' ', u ->> 'end_pence', u ->> 'end_state', u ->> 'end_on') into r from pg_temp.used(org, loc2, '2026-11-01', 'stock_drink') u; if r <> '0 counted 2026-11-30' then v := v || ' end ' || r; end if;
  -- the month after starts with nothing, and a new drink without a count is an estimate again
  r := pg_temp.f(org, loc2, '2026-12-01', 'stock_drink'); if r <> 'none' then v := v || ' after ' || r; end if;
  beer := pg_temp.item(uo, loc2, 'Beer', 'alcohol', '2026-12-02 09:00+00', 0); perform pg_temp.deliver(uo, beer, 100, '2026-12-03 09:00+00');
  r := pg_temp.f(org, loc2, '2026-12-01', 'stock_drink'); if r <> '10000 estimate stock' then v := v || ' new drink ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S3' || v); end if;

  -- S4 nothing is called counted that never was: archived without ever being in a count, or in an earlier month
  v := '';
  wine := pg_temp.item(uo, loc3, 'Wine', 'alcohol', '2026-07-01 09:00+00', 800); perform pg_temp.deliver(uo, wine, 300, '2026-11-05 09:00+00'), pg_temp.archive(uo, wine, '2026-11-15 09:00+00');
  r := pg_temp.used(org, loc3, '2026-11-01', 'stock_drink') ->> 'end_state' || ' ' || pg_temp.f(org, loc3, '2026-11-01', 'stock_drink'); if r <> 'no_count 30000 estimate stock' then v := v || ' ' || r; end if;
  beef := pg_temp.item(uo, loc4, 'Beef', 'food', '2026-07-01 09:00+00', 800); perform pg_temp.count_all(uo, ug, loc4, jsonb_build_object(beef, 800), '2026-07-31 20:00+00'); perform pg_temp.archive(uo, beef, '2026-08-15 09:00+00');
  select string_agg(s.state || ' ' || coalesce(s.pence::text, '-'), ', ' order by d) into r from unnest(array['2026-07-31', '2026-08-31', '2026-09-30', '2026-10-31']::date[]) d cross join lateral private.fin_stock_ends(org, loc4, 'stock_food', d) s;
  if r <> 'counted 80000, counted 0, no_count -, no_count -' then v := v || ' later ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S4' || v); end if;

  -- S5 movements added up by item: each belongs to the category that the item had at that moment, to the second
  v := '';
  wine := pg_temp.item(uo, loc4, 'Cooking wine', 'food', '2026-07-01 09:00+00', 0);
  perform pg_temp.deliver(uo, wine, 100, '2026-10-05 09:00+00');
  perform pg_temp.at('2026-10-10 09:00+00', uo, format('public.st_save_item(%L, %L, null, %L, %L, ''each'', null, null, null, 100, null, null)', org, wine, 'Cooking wine', 'alcohol'));
  perform pg_temp.deliver(uo, wine, 20, '2026-10-10 09:00+00'), pg_temp.deliver(uo, wine, 3, '2026-10-12 09:00+00');
  perform pg_temp.at('2026-10-20 09:00+00', uo, format('public.st_save_item(%L, %L, null, %L, %L, ''each'', null, null, null, 100, null, null)', org, wine, 'Cooking wine', 'food'));
  perform pg_temp.deliver(uo, wine, 5000, '2026-10-25 09:00+00'), pg_temp.adjust(uo, wine, -40, 'supplier_return', '2026-10-26 09:00+00');
  r := pg_temp.f(org, loc4, '2026-10-01', 'stock_food') || ', ' || pg_temp.f(org, loc4, '2026-10-01', 'stock_drink'); if r <> '506000 estimate stock, 2300 estimate stock' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S5' || v); end if;

  if passed = 5 then raise exception 'FINANCE MONTH SOURCES TESTS PASSED (5/5)'; end if;
  raise exception 'FINANCE MONTH SOURCES TESTS FAILED (%/5): %', passed, array_to_string(fails, ' | ');
end $t$;
