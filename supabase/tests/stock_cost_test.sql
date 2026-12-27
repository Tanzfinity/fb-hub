-- Taventra Hub · Finance Part 3, stage 3B: exact stock costs, goods sent back, staff meals and free items.
-- An item keeps its cost to a ten-thousandth of a penny (st_items.unit_cost_exact); the whole-pence cost is always that, rounded. Self-rolling-back.
-- success → "STOCK COST TESTS PASSED (6/6)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; ms uuid; sup uuid;
  herbs uuid; milk uuid; beans uuid; oil uuid; w uuid;
  passed int := 0; r jsonb; p jsonb; v numeric; n int; ok boolean; v_says text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  d0 date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org from public.create_organisation('Cost A', 'sc-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select org, k from unnest(array['stock', 'reporting', 'allergens']) k on conflict do nothing;
  select id into loc from public.locations where organisation_id = org;
  insert into public.memberships (organisation_id, user_id, role_id) select org, us, id from public.roles where organisation_id = org and key = 'team_member' returning id into ms;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, ms, loc);

  -- X1 £4.00 for 1,000 g is 0.4p a gram: it is kept, and 500 g is worth £2.00 everywhere
  set local role authenticated;
  sup := public.st_save_supplier(org, null, 'Dry goods', null, null, null, null, null, null);
  herbs := public.st_save_item(org, null, loc, 'Dried herbs', 'food', 'g', null, sup, null, 0, null, null, 1000, 0.4);
  select c.unit_cost_exact into v from public.st_item_costs(org, loc) c where c.item_id = herbs;
  reset role;
  if v is distinct from 0.4 then raise exception 'STOCK COST TEST FAILED: X1 cost % kept', v; end if;
  if exists (select 1 from public.st_items where id = herbs and unit_cost_pence <> 0) then raise exception 'STOCK COST TEST FAILED: X1 whole pence is not the rounded cost'; end if;
  set local role authenticated;
  w := public.st_record_waste(org, herbs, 500, 'spoiled', null, gen_random_uuid());
  p := public.report_stock(org, d0, d0, loc) -> 'properties' -> 0;
  if (p ->> 'waste_pence')::int <> 200 or (p ->> 'stock_value_pence')::int <> 200 then reset role; raise exception 'STOCK COST TEST FAILED: X1 report %', p; end if;
  select value_pence into n from public.st_waste_week(org, loc, date_trunc('week', d0)::date) where item_id = herbs;
  if n is distinct from 200 then reset role; raise exception 'STOCK COST TEST FAILED: X1 waste week %', n; end if;
  if (select (x.waste_pence, x.waste_uncosted)::text from public.performance_summary(org, d0, d0) x where x.location_id = loc) is distinct from '(200,0)' then
    reset role; raise exception 'STOCK COST TEST FAILED: X1 performance summary'; end if;
  -- saving the item again without a new cost keeps the exact one, also from a page that only knows whole pence
  perform public.st_save_item(org, herbs, null, 'Dried herbs, mixed', 'food', 'g', null, sup, null, 0, null, null);
  reset role;
  if (select unit_cost_exact from public.st_items where id = herbs) <> 0.4 then raise exception 'STOCK COST TEST FAILED: X1 exact cost lost on save'; end if;
  -- the change is in the audit log although the whole pence did not move
  set local role authenticated;
  perform public.st_save_item(org, herbs, null, 'Dried herbs, mixed', 'food', 'g', null, sup, null, null, null, null, null, 0.3);
  reset role;
  if not exists (select 1 from public.audit_logs a where a.entity_id = herbs and a.action = 'update' and a.changes ? 'unit_cost_exact' and not a.changes ? 'name') then raise exception 'STOCK COST TEST FAILED: X1 not audited'; end if;
  -- a cost above nothing that is too small to keep is refused, never kept as nothing
  set local role authenticated;
  ok := false;
  begin perform public.st_save_item(org, herbs, null, 'Dried herbs, mixed', 'food', 'g', null, sup, null, null, null, null, null, 0.00001);
  exception when others then ok := sqlerrm ~ 'too small'; end;
  reset role;
  if not ok then raise exception 'STOCK COST TEST FAILED: X1 a tiny cost became nothing'; end if;
  passed := passed + 1;

  -- X2 whole-pence costs: every figure is what it was
  set local role authenticated;
  milk := public.st_save_item(org, null, loc, 'Oat milk', 'soft_drinks', 'litre', null, null, null, 180, null, null, 50);
  beans := public.st_save_item(org, null, loc, 'Coffee beans', 'food', 'kg', null, null, null, 1501, null, null, 20.5);
  w := public.st_record_waste(org, beans, 0.333, 'damaged', null, gen_random_uuid());
  perform public.st_book_delivery(org, loc, sup, 'A1', jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', 2.5, 'unit_cost_pence', 199)), gen_random_uuid());
  r := public.report_stock(org, d0, d0, loc);
  reset role;
  if exists (select 1 from public.st_items i where i.unit_cost_pence <> round(i.unit_cost_exact)) or exists (select 1 from public.st_movements m where m.unit_cost_pence <> round(m.unit_cost_exact)) then
    raise exception 'STOCK COST TEST FAILED: X2 whole pence is not the rounded exact cost'; end if;
  if (select unit_cost_exact from public.st_items where id = milk) <> 199 then raise exception 'STOCK COST TEST FAILED: X2 whole-pence delivery cost'; end if;
  p := r -> 'properties' -> 0;
  -- 0.333 × 1501 = 500 waste; 2.5 × 199 = 498 delivered; on hand 500 × 0.3 + 52.5 × 199 + 20.167 × 1501
  if (p ->> 'waste_pence')::int <> 700 or (p ->> 'delivered_pence')::int <> 498 or (p ->> 'stock_value_pence')::int <> 150 + 10448 + 30271 then raise exception 'STOCK COST TEST FAILED: X2 %', p; end if;
  -- a cost set outside the functions stays in step, both ways
  update public.st_items set unit_cost_pence = 210 where id = milk;
  if (select unit_cost_exact from public.st_items where id = milk) <> 210 then raise exception 'STOCK COST TEST FAILED: X2 whole pence set'; end if;
  passed := passed + 1;

  -- X3 goods sent back to a supplier lower the stock and what was bought, and are not waste
  set local role authenticated;
  ok := false;
  begin perform public.st_adjust(org, milk, 2, 'supplier_return', 'Sent back', gen_random_uuid()); exception when others then ok := sqlerrm ~ 'taken off'; end;
  if not ok then reset role; raise exception 'STOCK COST TEST FAILED: X3 a return added stock'; end if;
  perform public.st_adjust(org, milk, -2, 'supplier_return', 'Split cartons', gen_random_uuid());
  p := public.report_stock(org, d0, d0, loc) -> 'properties' -> 0;
  reset role;
  if (select on_hand from public.st_items where id = milk) <> 50.5 then raise exception 'STOCK COST TEST FAILED: X3 on hand'; end if;
  if (p ->> 'returned_pence')::int <> 420 or (p ->> 'bought_pence')::int <> 498 - 420 or (p ->> 'delivered_pence')::int <> 498 or (p ->> 'waste_pence')::int <> 700 then raise exception 'STOCK COST TEST FAILED: X3 %', p; end if;
  passed := passed + 1;

  -- X4 staff meals and free items come off the stock, are shown apart, and are in no waste figure
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.st_record_waste(org, beans, 1, 'staff_meal', null, gen_random_uuid());
  perform public.st_record_waste(org, milk, 1, 'free_item', 'For a guest who waited', gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r := public.report_stock(org, d0, d0, loc);
  select sum(value_pence) into n from public.st_waste_week(org, loc, date_trunc('week', d0)::date);
  reset role;
  p := r -> 'properties' -> 0;
  if (p ->> 'waste_pence')::int <> 700 or (p ->> 'waste_records')::int <> 2 or n <> 700 then raise exception 'STOCK COST TEST FAILED: X4 in waste % %', p, n; end if;
  if (p ->> 'staff_meal_pence')::int <> 1501 or (p ->> 'free_item_pence')::int <> 210 then raise exception 'STOCK COST TEST FAILED: X4 not shown apart %', p; end if;
  if (r -> 'reasons')::text ~ 'staff_meal|free_item' or jsonb_array_length(r -> 'top_waste') <> 2 then raise exception 'STOCK COST TEST FAILED: X4 in the reasons %', r; end if;
  set local role authenticated;
  n := (select x.waste_pence from public.performance_summary(org, d0, d0) x where x.location_id = loc);
  reset role;
  if n <> 700 then raise exception 'STOCK COST TEST FAILED: X4 performance summary %', n; end if;
  passed := passed + 1;

  -- X5 a person who may only count cannot change or see a cost
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.st_book_delivery(org, loc, null, null, jsonb_build_array(jsonb_build_object('item_id', herbs, 'quantity', 100, 'unit_cost_exact', 9.25)), gen_random_uuid());
  select count(*) into n from public.st_item_costs(org, loc);
  ok := n = 0;
  begin perform unit_cost_exact from public.st_items where id = herbs; ok := false; exception when insufficient_privilege then null; end;
  begin perform unit_cost_exact from public.st_movements where item_id = herbs; ok := false; exception when insufficient_privilege then null; end;
  begin perform public.st_save_item(org, herbs, null, 'Dried herbs', 'food', 'g', null, null, null, null, null, null, null, 5); ok := false; exception when insufficient_privilege then null; end;
  begin perform public.st_adjust(org, herbs, -1, 'supplier_return', 'Sent back', gen_random_uuid()); ok := false; exception when insufficient_privilege then null; end;
  reset role;
  if not ok or (select unit_cost_exact from public.st_items where id = herbs) <> 0.3 then raise exception 'STOCK COST TEST FAILED: X5'; end if;
  -- a manager's exact cost on a delivery becomes the item's cost, and the delivery keeps it
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.st_book_delivery(org, loc, null, null, jsonb_build_array(jsonb_build_object('item_id', herbs, 'quantity', 100, 'unit_cost_exact', 0.45)), gen_random_uuid());
  reset role;
  if (select unit_cost_exact from public.st_items where id = herbs) <> 0.45 or not exists (select 1 from public.st_movements where item_id = herbs and unit_cost_exact = 0.45 and kind = 'delivery') then raise exception 'STOCK COST TEST FAILED: X5 manager cost'; end if;
  passed := passed + 1;

  -- X6 a dish uses the exact cost: 250 g at 0.45p is £1.125, not nothing
  insert into public.allergen_recipes (organisation_id, name) values (org, 'Herb butter') returning id into w;
  insert into public.rc_costings (recipe_id, organisation_id, yield_portions) values (w, org, 1);
  insert into public.rc_lines (organisation_id, recipe_id, st_item_id, quantity, unit) values (org, w, herbs, 250, 'g');
  if (select x.portion_cost from private.rc_recipe_cost(org, w, loc, '{}') x) <> 112.5 then raise exception 'STOCK COST TEST FAILED: X6 recipe cost'; end if;
  set local role authenticated;
  select unit_cost_pence, line_cost_pence::text into v, v_says from public.rc_dish_lines(org, w, loc);
  reset role;
  if v <> 0.45 or v_says::numeric <> 112.5 then raise exception 'STOCK COST TEST FAILED: X6 dish line % %', v, v_says; end if;
  passed := passed + 1;

  raise exception 'STOCK COST TESTS PASSED (%/6)', passed;
end $t$;
