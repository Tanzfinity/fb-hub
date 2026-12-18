-- Taventra Hub · Recipe costing and gross profit per dish tests.
-- Design: docs/superpowers/specs/2026-12-18-recipe-costing-design.md (owner approved 18/12/2026).
-- Cost of each Allergens dish from current stock prices, per site; selling price per site; GP % against
-- a target; sub-recipes; other sites matched by stock item name; the allergen records are never touched.
-- Self-rolling-back. success → "RECIPE COSTING TESTS PASSED (16/16)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; mm uuid; mt uuid;
  beef uuid; bun uuid; cream uuid; beef2 uuid;
  burger uuid; pasta uuid; sauce uuid; base uuid;
  n int; i int; passed int := 0; rec record; ok boolean; rs timestamptz; ri int;
  lines jsonb;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  fns text[] := array[
    'public.rc_save_costing(uuid, uuid, integer, numeric, jsonb)',
    'public.rc_save_price(uuid, uuid, uuid, integer, smallint)',
    'public.rc_costing(uuid, uuid)',
    'public.rc_dish_lines(uuid, uuid, uuid)'];
  tbls text[] := array['public.rc_costings', 'public.rc_lines', 'public.rc_prices'];
  f text;
begin
  -- R1 Functions and tables exist; signed-in users can call, anonymous visitors cannot call or read
  foreach f in array fns loop
    if to_regprocedure(f) is null then
      raise exception 'RECIPE COSTING TEST FAILED: R1 % does not exist', f;
    end if;
    if has_function_privilege('anon', f, 'execute') or not has_function_privilege('authenticated', f, 'execute') then
      raise exception 'RECIPE COSTING TEST FAILED: R1 wrong grants on %', f;
    end if;
  end loop;
  foreach f in array tbls loop
    if to_regclass(f) is null then raise exception 'RECIPE COSTING TEST FAILED: R1 % missing', f; end if;
    if has_table_privilege('anon', f, 'select') then raise exception 'RECIPE COSTING TEST FAILED: R1 anon can read %', f; end if;
  end loop;
  passed := passed + 1;

  -- Fixtures: org A (owner O; manager M and team member T assigned to Site A only), Site A2,
  -- org B (owner B). Stock and Allergens on for both.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Costing A', 'rc-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Costing B', 'rc-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['stock', 'allergens']) m on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id
  from (values (um, 'manager'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  values (org_a, mm, loc, true), (org_a, mt, loc, true);

  -- Stock items (as the database owner): Site A beef mince £10/kg, bun 40p each, cream £3/litre;
  -- Site A2 has "beef mince " (other case and a space) but no bun.
  insert into public.st_items (organisation_id, location_id, name, unit, unit_cost_pence)
  values (org_a, loc, 'Beef mince', 'kg', 1000) returning id into beef;
  insert into public.st_items (organisation_id, location_id, name, unit, unit_cost_pence)
  values (org_a, loc, 'Bun', 'each', 40) returning id into bun;
  insert into public.st_items (organisation_id, location_id, name, unit, unit_cost_pence)
  values (org_a, loc, 'Cream', 'litre', 300) returning id into cream;
  insert into public.st_items (organisation_id, location_id, name, unit, unit_cost_pence)
  values (org_a, loc2, 'beef mince ', 'kg', 1000) returning id into beef2;
  -- Recipes (Allergens): dishes Burger and Pasta, sub-recipes Sauce and Base.
  insert into public.allergen_recipes (organisation_id, name) values (org_a, 'Burger') returning id into burger;
  insert into public.allergen_recipes (organisation_id, name) values (org_a, 'Pasta') returning id into pasta;
  insert into public.allergen_recipes (organisation_id, name, is_sub_recipe) values (org_a, 'Sauce', true) returning id into sauce;
  insert into public.allergen_recipes (organisation_id, name, is_sub_recipe) values (org_a, 'Base', true) returning id into base;
  update public.allergen_recipes set review_since = now() - interval '2 days', review_reason = 'recipe_details' where id = burger;
  select review_since into rs from public.allergen_recipes where id = burger;
  select count(*) into ri from public.allergen_recipe_items where organisation_id = org_a;

  -- R5 The manager costs the Burger: 180 g of beef mince (£10/kg) and 1 bun (40p) → 220p
  lines := jsonb_build_array(
    jsonb_build_object('item_id', beef, 'quantity', 180, 'unit', 'g', 'note', 'Patty'),
    jsonb_build_object('item_id', bun, 'quantity', 1, 'unit', 'each'));
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.rc_save_costing(org_a, burger, 1, 70, lines);
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  reset role;
  if rec.cost_pence is distinct from 220 or not rec.complete or rec.unmatched <> 0 or rec.price_pence is not null
     or rec.gp_pct is not null or rec.target_gp_pct <> 70 then
    raise exception 'RECIPE COSTING TEST FAILED: R5 Burger cost % complete % unmatched %', rec.cost_pence, rec.complete, rec.unmatched;
  end if;
  passed := passed + 1;

  -- R6 Bad input is refused with 22023: unit that does not convert, 61 lines, quantity 0, target 96
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.rc_save_costing(org_a, burger, 1, 70,
    jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 180, 'unit', 'ml')));
  exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'RECIPE COSTING TEST FAILED: R6 ml on a kg item accepted'; end if;
  ok := false;
  begin perform public.rc_save_costing(org_a, burger, 1, 70,
    (select jsonb_agg(jsonb_build_object('item_id', bun, 'quantity', 1, 'unit', 'each')) from generate_series(1, 61)));
  exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'RECIPE COSTING TEST FAILED: R6 61 lines accepted'; end if;
  ok := false;
  begin perform public.rc_save_costing(org_a, burger, 1, 70,
    jsonb_build_array(jsonb_build_object('item_id', bun, 'quantity', 0, 'unit', 'each')));
  exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'RECIPE COSTING TEST FAILED: R6 quantity 0 accepted'; end if;
  ok := false;
  begin perform public.rc_save_costing(org_a, burger, 1, 96, lines);
  exception when sqlstate '22023' then ok := true; end;
  reset role;
  if not ok then raise exception 'RECIPE COSTING TEST FAILED: R6 target 96 accepted'; end if;
  passed := passed + 1;

  -- R7 £12.00 including 20% VAT → net £10.00, GP 78.0%, food cost 22.0%; below target only at 80%
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.rc_save_price(org_a, burger, loc, 1200, 20::smallint);
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  if rec.price_pence <> 1200 or rec.vat_rate <> 20 or rec.gp_pct <> 78.0 or rec.food_cost_pct <> 22.0 or rec.below_target then
    reset role; raise exception 'RECIPE COSTING TEST FAILED: R7 GP % food cost % below %', rec.gp_pct, rec.food_cost_pct, rec.below_target;
  end if;
  perform public.rc_save_costing(org_a, burger, 1, 80, lines);
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  reset role;
  if not rec.below_target or rec.target_gp_pct <> 80 then
    raise exception 'RECIPE COSTING TEST FAILED: R7 not below target 80 (GP %)', rec.gp_pct;
  end if;
  passed := passed + 1;

  -- R8 The same price with no VAT → GP 81.7%
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.rc_save_price(org_a, burger, loc, 1200, 0::smallint);
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  perform public.rc_save_price(org_a, burger, loc, 1200, 20::smallint);
  reset role;
  if rec.gp_pct <> 81.7 or rec.vat_rate <> 0 then
    raise exception 'RECIPE COSTING TEST FAILED: R8 VAT 0 GP %', rec.gp_pct;
  end if;
  passed := passed + 1;

  -- R9 Site A2 has "beef mince " but no bun: the dish is incomplete there, with no GP and no flag
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.rc_save_price(org_a, burger, loc2, 1200, 20::smallint);
  select * into rec from public.rc_costing(org_a, loc2) where recipe_id = burger;
  select count(*) into n from public.rc_dish_lines(org_a, burger, loc2) where matched;
  reset role;
  if rec.complete or rec.unmatched <> 1 or rec.gp_pct is not null or rec.below_target or rec.price_pence <> 1200 or n <> 1 then
    raise exception 'RECIPE COSTING TEST FAILED: R9 A2 complete % unmatched % gp % matched lines %', rec.complete, rec.unmatched, rec.gp_pct, n;
  end if;
  passed := passed + 1;

  -- R9b Archiving the bun at Site A makes the dish incomplete there too (not an error, not £0)
  update public.st_items set archived_at = now() where id = bun;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  reset role;
  update public.st_items set archived_at = null where id = bun;
  if rec.complete or rec.unmatched <> 1 or rec.gp_pct is not null then
    raise exception 'RECIPE COSTING TEST FAILED: R9b archived bun complete % unmatched %', rec.complete, rec.unmatched;
  end if;

  -- R10 Sub-recipes: Sauce (makes 4, 200 ml cream at £3/litre = 60p, 15p a portion); Pasta uses 2 portions → 30p.
  -- A loop (Sauce uses Base, Base uses Sauce) makes Sauce and Pasta incomplete, without an error; Burger is unchanged.
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.rc_save_costing(org_a, sauce, 4, 70,
    jsonb_build_array(jsonb_build_object('item_id', cream, 'quantity', 200, 'unit', 'ml')));
  perform public.rc_save_costing(org_a, pasta, 1, 70,
    jsonb_build_array(jsonb_build_object('sub_recipe_id', sauce, 'quantity', 2, 'unit', 'portion')));
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = pasta;
  if rec.cost_pence is distinct from 30 or not rec.complete then
    reset role; raise exception 'RECIPE COSTING TEST FAILED: R10 Pasta cost % complete %', rec.cost_pence, rec.complete;
  end if;
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = sauce;
  if rec.cost_pence is distinct from 15 or not rec.is_sub_recipe then
    reset role; raise exception 'RECIPE COSTING TEST FAILED: R10 Sauce portion cost %', rec.cost_pence;
  end if;
  perform public.rc_save_costing(org_a, base, 1, 70,
    jsonb_build_array(jsonb_build_object('sub_recipe_id', sauce, 'quantity', 1, 'unit', 'portion')));
  perform public.rc_save_costing(org_a, sauce, 4, 70,
    jsonb_build_array(jsonb_build_object('item_id', cream, 'quantity', 200, 'unit', 'ml'),
                      jsonb_build_object('sub_recipe_id', base, 'quantity', 1, 'unit', 'portion')));
  select count(*) into n from public.rc_costing(org_a, loc) where recipe_id in (pasta, sauce, base) and not complete;
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  reset role;
  if n <> 3 or rec.cost_pence is distinct from 220 then
    raise exception 'RECIPE COSTING TEST FAILED: R10 loop incomplete % Burger %', n, rec.cost_pence;
  end if;
  passed := passed + 1;

  -- R11 The price remembers the cost when it was set; beef mince up to £12/kg → cost moved 16.4%
  update public.st_items set unit_cost_pence = 1200 where id = beef;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.rc_costing(org_a, loc) where recipe_id = burger;
  reset role;
  if (select cost_at_set from public.rc_prices where recipe_id = burger and location_id = loc) <> 220
     or rec.cost_pence <> 256 or rec.cost_moved_pct <> 16.4 then
    raise exception 'RECIPE COSTING TEST FAILED: R11 cost % moved %', rec.cost_pence, rec.cost_moved_pct;
  end if;
  passed := passed + 1;

  -- R12 The manager has no access to Site A2: no price there and no costing for it
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.rc_save_price(org_a, burger, loc2, 1000, 20::smallint); exception when sqlstate '42501' then ok := true; end;
  if ok then
    ok := false;
    begin perform * from public.rc_costing(org_a, loc2); exception when sqlstate '42501' then ok := true; end;
  end if;
  select count(*) into n from public.rc_prices where location_id = loc2;
  reset role;
  if not ok or n <> 0 then raise exception 'RECIPE COSTING TEST FAILED: R12 manager reached Site A2 (rows %)', n; end if;
  passed := passed + 1;

  -- R2 Org B's owner sees nothing of org A and cannot save there
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.rc_costings) + (select count(*) from public.rc_lines) + (select count(*) from public.rc_prices) into n;
  ok := false;
  begin perform public.rc_save_costing(org_a, burger, 1, 70, lines); exception when sqlstate '42501' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.rc_save_price(org_a, burger, loc, 900, 20::smallint); exception when sqlstate '42501' then ok := true; end;
  end if;
  if ok then
    ok := false;
    begin perform * from public.rc_costing(org_a, loc); exception when sqlstate '42501' then ok := true; end;
  end if;
  reset role;
  if n <> 0 or not ok then raise exception 'RECIPE COSTING TEST FAILED: R2 org B read % rows or was not refused', n; end if;
  passed := passed + 1;

  -- R3 A team member (no stock.manage) reads nothing and cannot cost or save
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select (select count(*) from public.rc_costings) + (select count(*) from public.rc_lines) + (select count(*) from public.rc_prices) into n;
  ok := false;
  begin perform * from public.rc_costing(org_a, loc); exception when sqlstate '42501' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.rc_save_costing(org_a, burger, 1, 70, lines); exception when sqlstate '42501' then ok := true; end;
  end if;
  if ok then
    ok := false;
    begin perform * from public.rc_dish_lines(org_a, burger, loc); exception when sqlstate '42501' then ok := true; end;
  end if;
  reset role;
  if n <> 0 or not ok then raise exception 'RECIPE COSTING TEST FAILED: R3 team member read % rows or was not refused', n; end if;
  passed := passed + 1;

  -- R4 Nobody writes the tables directly, not even the owner
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rc_costings (recipe_id, organisation_id) values (pasta, org_a);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin insert into public.rc_lines (organisation_id, recipe_id, st_item_id, quantity, unit) values (org_a, burger, bun, 1, 'each');
    exception when insufficient_privilege then ok := true; end;
  end if;
  if ok then
    ok := false;
    begin update public.rc_prices set price_pence = 1 where recipe_id = burger;
    exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'RECIPE COSTING TEST FAILED: R4 direct write allowed'; end if;
  passed := passed + 1;

  -- R13 With the Allergens module off, costing is refused
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'allergens';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.rc_costing(org_a, loc); exception when sqlstate '42501' then ok := true; end;
  select count(*) into n from public.rc_costings;
  reset role;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'allergens');
  if not ok or n <> 0 then raise exception 'RECIPE COSTING TEST FAILED: R13 allergens off not refused (rows %)', n; end if;
  passed := passed + 1;

  -- R14 Costing never touches the allergen records: the review mark and the recipe items are unchanged
  if (select review_since from public.allergen_recipes where id = burger) is distinct from rs
     or (select review_reason from public.allergen_recipes where id = burger) is distinct from 'recipe_details'
     or (select count(*) from public.allergen_recipe_items where organisation_id = org_a) <> ri then
    raise exception 'RECIPE COSTING TEST FAILED: R14 allergen records changed';
  end if;
  passed := passed + 1;

  -- R15 Action Centre: the Burger is below its 80% target at Site A (beef now £12/kg → GP 74.4%).
  -- Give Site A2 a bun too, so it is below target there as well: the owner sees one item per site with
  -- its own id; the manager (Site A only) sees one; the team member none; incomplete Pasta none.
  insert into public.st_items (organisation_id, location_id, name, unit, unit_cost_pence)
  values (org_a, loc2, 'BUN', 'each', 40);
  perform set_config('request.jwt.claims', c_o, true);
  select count(*), count(distinct a.ref_id) into n, i from private.action_items_for(org_a, array['dish_gp_below_target']) a
  where a.kind = 'dish_gp_below_target' and a.ref_id is not null;
  if n <> 2 or i <> 2 then raise exception 'RECIPE COSTING TEST FAILED: R15 owner items % ids %', n, i; end if;
  perform set_config('request.jwt.claims', c_m, true);
  select * into rec from private.action_items_for(org_a, array['dish_gp_below_target']) a where a.kind = 'dish_gp_below_target';
  get diagnostics n = row_count;
  if n <> 1 or rec.location_id <> loc or rec.title <> 'Dish below target GP: Burger'
     or rec.link <> '/stock/costing?site=' || loc or rec.severity <> 3 then
    raise exception 'RECIPE COSTING TEST FAILED: R15 manager items % (% / % / %)', n, rec.title, rec.link, rec.detail;
  end if;
  perform set_config('request.jwt.claims', c_t, true);
  select count(*) into n from private.action_items_for(org_a, null) a where a.kind = 'dish_gp_below_target';
  if n <> 0 then raise exception 'RECIPE COSTING TEST FAILED: R15 team member sees % items', n; end if;
  passed := passed + 1;

  -- R16 The Dish costing report's downloads are logged for stock managers only
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.log_export(org_a, 'dish_costing', jsonb_build_object('format', 'csv', 'rows', 2, 'location_id', loc));
  reset role;
  select count(*) into n from public.audit_logs
  where organisation_id = org_a and entity_type = 'export' and changes ->> 'kind' = 'dish_costing' and actor_id = um;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.log_export(org_a, 'dish_costing', '{}'::jsonb); exception when sqlstate '42501' then ok := true; end;
  reset role;
  if n <> 1 or not ok then raise exception 'RECIPE COSTING TEST FAILED: R16 logged % / team member refused %', n, ok; end if;
  passed := passed + 1;

  raise exception 'RECIPE COSTING TESTS PASSED (%/16)', passed;
end
$t$;
