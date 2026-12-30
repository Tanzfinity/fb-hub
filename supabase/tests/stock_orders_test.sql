-- Taventra Hub · Finance Part 4, 3/8: orders that are written down before the goods come.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 3.
-- Every check runs; the message lists all that fail. O5 (stock_test and stock_cost_test unchanged) is those two suites.
-- Self-rolling-back. success → "STOCK ORDERS TESTS PASSED (7/7)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; sup uuid; sup2 uuid; beef uuid; hen uuid; far uuid; v text; r text; o uuid; o2 uuid; c uuid := gen_random_uuid(); d uuid; j jsonb;
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$;
    create function pg_temp.save(p_uid uuid, p_org uuid, p_loc uuid, p_sup uuid, p_lines jsonb, p_client uuid default gen_random_uuid()) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.st_save_order(%L, %L, %L, %L, null, %L)', p_org, p_loc, p_sup, p_lines, p_client)) $b$;
    create function pg_temp.book(p_uid uuid, p_org uuid, p_loc uuid, p_sup uuid, p_lines jsonb, p_order uuid, p_client uuid default gen_random_uuid()) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.st_book_delivery(%L, %L, %L, null, %L, %L, null, %L)', p_org, p_loc, p_sup, p_lines, p_client, p_order)) $b$;
    create function pg_temp.open(p_uid uuid, p_org uuid, p_loc uuid) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.st_open_orders(%L, %L)', p_org, p_loc)) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'so-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, um, us, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'so-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org B', 'so-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'so-a-' || sfx; select id into org_b from public.organisations where slug = 'so-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'stock', 'manual'), (org_b, 'module', 'stock', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'stock'), (org_b, 'stock');
  insert into public.suppliers (organisation_id, name) values (org, 'Marlow Butchers') returning id into sup;
  insert into public.suppliers (organisation_id, name) values (org, 'Harbour Fish') returning id into sup2;
  -- a general manager of Site Two only, and a team member at Site A who counts
  insert into public.memberships (organisation_id, user_id, role_id) select org, u.u, r.id from (values (um, 'general_manager'), (us, 'team_member')) u(u, k) join public.roles r on r.organisation_id = org and r.key = u.k;
  delete from public.role_permissions rp using public.roles q where q.id = rp.role_id and q.organisation_id = org and q.key = 'general_manager' and rp.permission_key = 'locations.access_all';
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, q.id, p from public.roles q cross join unnest(array['stock.count', 'stock.manage']) p where q.organisation_id = org and (q.key = 'general_manager' or q.key = 'team_member' and p = 'stock.count') on conflict do nothing;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, case when m.user_id = um then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (um, us);
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Beef sirloin', 'food', 'kg', sup, 2400) returning id into beef;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Chicken breast', 'food', 'kg', sup, 650.5) returning id into hen;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc2, 'Far item', 'food', 'kg', sup, 100) returning id into far;

  -- O1 another property, another business, and a line from elsewhere
  v := '';
  r := pg_temp.save(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 10), jsonb_build_object('item_id', hen, 'quantity', 20, 'unit_cost_exact', 650)), c);
  if r like 'ERR%' then v := v || ' save ' || r; else o := r::uuid; end if;
  if pg_temp.save(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 10)), c) <> r then v := v || ' twice'; end if;
  if pg_temp.save(um, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 1))) not like 'ERR:42501%' then v := v || ' Site Two saves'; end if;
  if pg_temp.save(us, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 1))) not like 'ERR:42501%' then v := v || ' a counter saves'; end if;
  if pg_temp.save(ub, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 1))) not like 'ERR:42501%' then v := v || ' another business saves'; end if;
  if pg_temp.save(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', far, 'quantity', 1))) not like 'ERR:P0001%' then v := v || ' item of Site Two'; end if;
  foreach j in array array['[]', '[{"quantity": 1}]', '{}', jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 0)), jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 'x'))]::jsonb[] loop
    if pg_temp.save(uo, org, loc, sup, j) not like 'ERR:P0001%' then v := v || ' ' || j::text; end if;
  end loop;
  if pg_temp.as_user(um, 'select count(*) from public.st_orders') <> '0' or pg_temp.as_user(ub, 'select count(*) from public.st_order_lines') <> '0' or pg_temp.as_user(uo, 'select count(*) from public.st_order_lines') <> '2' then v := v || ' rows'; end if;
  if pg_temp.open(um, org, loc) not like 'ERR:42501%' or pg_temp.open(ub, org, loc) not like 'ERR:42501%' then v := v || ' list'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('O1' || v); end if;

  -- O2 somebody who only counts sees what was ordered, and no cost
  v := '';
  j := pg_temp.open(us, org, loc)::jsonb; if jsonb_array_length(j) <> 1 or j::text like '%cost%' then v := v || ' ' || j::text; end if;
  if pg_temp.as_user(us, 'select unit_cost_exact from public.st_order_lines limit 1') not like 'ERR:42501%' then v := v || ' column'; end if;
  j := pg_temp.open(uo, org, loc)::jsonb; if (select string_agg(l ->> 'unit_cost_exact', ' ' order by l ->> 'name') from jsonb_array_elements(j #> '{0,lines}') l) <> '2400.0000 650.0000' then v := v || ' manager ' || j::text; end if;
  foreach r in array array['insert into public.st_orders (organisation_id) values (null)', 'update public.st_orders set status = ''cancelled''', 'delete from public.st_order_lines'] loop
    if pg_temp.as_user(uo, 'with x as (' || r || ' returning 1) select 1 from x') not like 'ERR:42501%' then v := v || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('O2' || v); end if;

  -- O3 it comes in two deliveries, and is done when everything is there
  v := '';
  r := pg_temp.book(us, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 10), jsonb_build_object('item_id', hen, 'quantity', 18)), o, c); if r like 'ERR%' then v := v || ' first ' || r; end if;
  if pg_temp.book(us, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 10)), o, c) <> c::text then v := v || ' retry'; end if;
  j := pg_temp.open(us, org, loc)::jsonb; if (select string_agg((l ->> 'arrived')::numeric::text, ' ' order by l ->> 'name') from jsonb_array_elements(j #> '{0,lines}') l) <> '10.000 18.000' then v := v || ' half ' || j::text; end if;
  if (select unit_cost_exact from public.st_movements where item_id = hen and kind = 'delivery') <> 650 then v := v || ' price'; end if;
  r := pg_temp.book(us, org, loc, null, jsonb_build_array(jsonb_build_object('item_id', hen, 'quantity', 2)), o); if r like 'ERR%' then v := v || ' second ' || r; end if;
  if (select s.status from public.st_orders s where s.id = o) <> 'arrived' or pg_temp.open(uo, org, loc) <> '[]' then v := v || ' not done'; end if;
  if (select count(*) from public.st_movements m where m.item_id = hen and m.kind = 'delivery' and m.supplier_id = sup) <> 2 then v := v || ' supplier'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('O3' || v); end if;

  -- O4 a cancelled order takes no delivery; one that came in part is ended, and keeps what came
  v := '';
  o2 := pg_temp.save(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 5)))::uuid;
  if pg_temp.book(uo, org, loc, sup2, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 5)), o2) not like 'ERR:P0001%' then v := v || ' another supplier'; end if;
  if pg_temp.as_user(us, format('select public.st_cancel_order(%L, %L)', org, o2)) not like 'ERR:42501%' then v := v || ' a counter cancels'; end if;
  r := pg_temp.as_user(uo, format('select public.st_cancel_order(%L, %L)', org, o2)); if r <> 'cancelled' then v := v || ' ' || r; end if;
  if pg_temp.book(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 5)), o2) not like 'ERR:P0001%cancelled%' then v := v || ' delivered anyway'; end if;
  if pg_temp.as_user(uo, format('select public.st_cancel_order(%L, %L)', org, o)) not like 'ERR:P0001%' then v := v || ' ended twice'; end if;
  o2 := pg_temp.save(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 5)))::uuid;
  perform pg_temp.book(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 3)), o2);
  r := pg_temp.as_user(uo, format('select public.st_cancel_order(%L, %L)', org, o2)); if r <> 'arrived' then v := v || ' ended ' || r; end if;
  if pg_temp.as_user(ub, format('select public.st_cancel_order(%L, %L)', org, o2)) not like 'ERR:42501%' then v := v || ' another business'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('O4' || v); end if;

  -- O6 what is still to come is told per item, and is never below nothing
  v := '';
  perform pg_temp.save(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 6), jsonb_build_object('item_id', hen, 'quantity', 4)));
  o2 := (pg_temp.open(uo, org, loc)::jsonb #>> '{0,id}')::uuid;
  perform pg_temp.book(uo, org, loc, sup, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 9)), o2);
  j := pg_temp.open(uo, org, loc)::jsonb;
  if (select string_agg(round((l ->> 'to_come')::numeric)::text, ' ' order by l ->> 'name') from jsonb_array_elements(j #> '{0,lines}') l) <> '0 4' then v := v || ' ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('O6' || v); end if;

  -- O7 a delivery without an order works as it did, by position and by name
  v := '';
  r := pg_temp.as_user(us, format('select public.st_book_delivery(%L, %L, null, null, %L, gen_random_uuid())', org, loc, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 1)))); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.as_user(us, format('select public.st_book_delivery(p_organisation_id => %L, p_location_id => %L, p_supplier_id => null, p_reference => null, p_lines => %L, p_client_id => gen_random_uuid())', org, loc, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 1)))); if r like 'ERR%' then v := v || ' by name ' || r; end if;
  if (select count(*) from pg_proc where proname = 'st_book_delivery') <> 1 then v := v || ' two versions'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('O7' || v); end if;

  -- O8 nothing for anonymous visitors
  v := '';
  if has_function_privilege('anon', 'public.st_save_order(uuid,uuid,uuid,jsonb,date,uuid)', 'execute') or has_function_privilege('anon', 'public.st_cancel_order(uuid,uuid)', 'execute') or has_function_privilege('anon', 'public.st_open_orders(uuid,uuid)', 'execute')
     or has_table_privilege('anon', 'public.st_orders', 'select') or has_table_privilege('anon', 'public.st_order_lines', 'select') then v := v || ' anon'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('O8' || v); end if;

  if cardinality(fails) > 0 then raise exception 'STOCK ORDERS TESTS FAILED (%/7): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'STOCK ORDERS TESTS PASSED (%/7)', passed;
end;
$t$;
