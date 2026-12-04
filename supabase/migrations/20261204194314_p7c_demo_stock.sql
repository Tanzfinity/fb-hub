-- Phase 7C: stock in the Oakmere showcase demo (step 20 of the builder).
-- Suppliers, items at both properties (a few running low or out), deliveries and waste
-- over the past week, a signed-off stocktake at the Brasserie and one waiting for sign-off
-- at the House. All written through the same functions the app uses.

create or replace function private.demo_stock(p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
  v_gm uuid := coalesce(p_users ->> 'gm', p_users ->> 'login')::uuid;
  v_bmgr uuid := coalesce(p_users ->> 'bmgr', p_users ->> 'login')::uuid;
  v_chef uuid := coalesce(p_users ->> 'chef', p_users ->> 'login')::uuid;
  v_bsup uuid := coalesce(p_users ->> 'bsup', p_users ->> 'login')::uuid;
  v_fresh uuid; v_fish uuid; v_drinks uuid; v_clean uuid; v_dairy uuid;
  v_item jsonb;
  v_ids jsonb := '{}'::jsonb;
  v_take uuid;
  r record;
  -- [key, property (a/b), name, category, unit, area, supplier key, code, cost pence, par, reorder, opening]
  c_items constant jsonb := $j$[
    ["a_beef", "a", "Beef rump (dry-aged)", "food", "kg", "Walk-in fridge", "fresh", "BR-28", 2450, 12, 5, 9.4],
    ["a_salmon", "a", "Salmon fillet", "food", "kg", "Walk-in fridge", "fish", "SF-1", 1890, 8, 3, 2.2],
    ["a_cream", "a", "Double cream", "food", "litre", "Walk-in fridge", "dairy", "DC-2L", 420, 12, 4, 9],
    ["a_butter", "a", "Unsalted butter", "food", "kg", "Walk-in fridge", "dairy", "UB-250", 880, 6, 2, 4.5],
    ["a_eggs", "a", "Free-range eggs (tray of 30)", "food", "each", "Dry store", "dairy", "EG-30", 690, 8, 3, 6],
    ["a_flour", "a", "Plain flour", "food", "kg", "Dry store", "fresh", "PF-16", 95, 32, 10, 24],
    ["a_potato", "a", "Maris Piper potatoes", "food", "kg", "Veg store", "fresh", "MP-25", 78, 50, 20, 14],
    ["a_shallot", "a", "Banana shallots", "food", "kg", "Veg store", "fresh", "BS-5", 310, 6, 2, 3.5],
    ["a_house_red", "a", "House red (Merlot)", "alcohol", "bottle", "Cellar", "drinks", "HR-75", 640, 36, 12, 30],
    ["a_prosecco", "a", "Prosecco DOC", "alcohol", "bottle", "Cellar", "drinks", "PR-75", 780, 24, 8, 7],
    ["a_tonic", "a", "Premium tonic (200ml)", "soft_drinks", "case", "Bar store", "drinks", "TN-24", 1650, 6, 2, 3],
    ["a_blue_roll", "a", "Blue roll", "cleaning", "pack", "Chemical store", "clean", "BL-6", 1150, 4, 1, 0],
    ["a_sanitiser", "a", "Food-safe sanitiser (5 litres)", "cleaning", "each", "Chemical store", "clean", "SN-5", 1495, 4, 1, 3],
    ["b_chicken", "b", "Chicken thighs (boneless)", "food", "kg", "Kitchen fridge", "fresh", "CT-5", 690, 15, 6, 11],
    ["b_burger", "b", "Burger patties (6oz)", "food", "each", "Freezer", "fresh", "BP-6", 145, 120, 40, 96],
    ["b_brioche", "b", "Brioche buns", "food", "each", "Dry store", "fresh", "BB-12", 38, 120, 40, 35],
    ["b_fries", "b", "Skin-on fries (2.5kg)", "food", "pack", "Freezer", "fresh", "FR-25", 520, 16, 6, 12],
    ["b_lager", "b", "Draught lager (50 litre keg)", "alcohol", "each", "Cellar", "drinks", "LG-50", 11800, 6, 2, 4],
    ["b_gin", "b", "London dry gin (70cl)", "alcohol", "bottle", "Back bar", "drinks", "GN-70", 1680, 6, 2, 5],
    ["b_cola", "b", "Cola (330ml)", "soft_drinks", "case", "Bar store", "drinks", "CL-24", 1290, 8, 3, 6],
    ["b_takeaway", "b", "Takeaway boxes (medium)", "packaging", "box", "Dry store", "clean", "TB-M", 2850, 4, 1, 1],
    ["b_degreaser", "b", "Kitchen degreaser (5 litres)", "cleaning", "each", "Chemical store", "clean", "DG-5", 1375, 3, 1, 2]
  ]$j$::jsonb;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'stock') on conflict do nothing;

  -- Suppliers and items (as the owner).
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  v_fresh := public.st_save_supplier(p_org, null, 'Fenland Fresh Foods', 'Priya Shah', '01632 960 118',
    'orders@fenlandfresh.example', 'OAK-2210', 'Order by 2pm for next-day delivery, Monday to Saturday', null);
  v_fish := public.st_save_supplier(p_org, null, 'Harbourside Fish', 'Tom Ellery', '01632 960 442',
    null, 'OAKM01', 'Order by 11am. Delivers Tuesday, Thursday and Saturday', 'Ask for the day-boat list on Mondays.');
  v_dairy := public.st_save_supplier(p_org, null, 'Meadow Dairy', null, '01632 960 905',
    'hello@meadowdairy.example', null, 'Delivers daily before 8am', null);
  v_drinks := public.st_save_supplier(p_org, null, 'Northgate Drinks', 'Lewis Grant', '01632 960 377',
    'trade@northgatedrinks.example', 'NG-48817', 'Order by Wednesday for Friday delivery', null);
  v_clean := public.st_save_supplier(p_org, null, 'CleanLine Supplies', null, '01632 960 610',
    'sales@cleanline.example', 'CL-0193', 'Fortnightly, Mondays', null);

  for v_item in select value from jsonb_array_elements(c_items) loop
    v_ids := v_ids || jsonb_build_object(v_item ->> 0, public.st_save_item(
      p_org, null, case v_item ->> 1 when 'a' then p_a else p_b end,
      v_item ->> 2, v_item ->> 3, v_item ->> 4, v_item ->> 5,
      case v_item ->> 6 when 'fresh' then v_fresh when 'fish' then v_fish when 'dairy' then v_dairy
                        when 'drinks' then v_drinks else v_clean end,
      v_item ->> 7, (v_item ->> 8)::integer, (v_item ->> 9)::numeric, (v_item ->> 10)::numeric,
      (v_item ->> 11)::numeric));
  end loop;

  -- Deliveries over the past week (managers book them in, with costs).
  perform set_config('request.jwt.claims', json_build_object('sub', v_gm, 'role', 'authenticated')::text, true);
  perform public.st_book_delivery(p_org, p_a, v_fresh, 'INV-58841', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'a_beef', 'quantity', 4),
      jsonb_build_object('item_id', v_ids ->> 'a_potato', 'quantity', 25),
      jsonb_build_object('item_id', v_ids ->> 'a_flour', 'quantity', 16)),
    gen_random_uuid(), now() - interval '5 days');
  perform public.st_book_delivery(p_org, p_a, v_dairy, 'DN-2231', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'a_cream', 'quantity', 6),
      jsonb_build_object('item_id', v_ids ->> 'a_butter', 'quantity', 2, 'unit_cost_pence', 920)),
    gen_random_uuid(), now() - interval '2 days');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  perform public.st_book_delivery(p_org, p_b, v_drinks, 'NG-771204', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'b_lager', 'quantity', 2),
      jsonb_build_object('item_id', v_ids ->> 'b_cola', 'quantity', 4),
      jsonb_build_object('item_id', v_ids ->> 'b_gin', 'quantity', 3)),
    gen_random_uuid(), now() - interval '4 days');
  perform public.st_book_delivery(p_org, p_b, v_fresh, 'INV-58902', jsonb_build_array(
      jsonb_build_object('item_id', v_ids ->> 'b_burger', 'quantity', 48),
      jsonb_build_object('item_id', v_ids ->> 'b_chicken', 'quantity', 5)),
    gen_random_uuid(), now() - interval '1 day');

  -- Waste recorded by the teams.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  perform public.st_record_waste(p_org, (v_ids ->> 'a_salmon')::uuid, 0.8, 'out_of_date', null, gen_random_uuid(), now() - interval '4 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'a_cream')::uuid, 2, 'spoiled', 'Fridge door left ajar overnight', gen_random_uuid(), now() - interval '3 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'a_potato')::uuid, 4, 'over_production', null, gen_random_uuid(), now() - interval '1 day');
  perform public.st_record_waste(p_org, (v_ids ->> 'a_eggs')::uuid, 1, 'damaged', null, gen_random_uuid(), now() - interval '6 hours');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bsup, 'role', 'authenticated')::text, true);
  perform public.st_record_waste(p_org, (v_ids ->> 'b_brioche')::uuid, 12, 'out_of_date', null, gen_random_uuid(), now() - interval '3 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'b_fries')::uuid, 1, 'over_production', null, gen_random_uuid(), now() - interval '2 days');
  perform public.st_record_waste(p_org, (v_ids ->> 'b_gin')::uuid, 1, 'damaged', 'Bottle dropped during the Friday rush', gen_random_uuid(), now() - interval '1 day');
  perform public.st_record_waste(p_org, (v_ids ->> 'b_burger')::uuid, 6, 'returned', null, gen_random_uuid(), now() - interval '5 hours');

  -- A bar stocktake at the Brasserie: counted by the supervisor, signed off by the manager.
  v_take := public.st_start_stocktake(p_org, p_b, 'alcohol', gen_random_uuid());
  for r in select * from (values ('b_lager', 5::numeric), ('b_gin', 6::numeric)) as x(k, q) loop
    perform public.st_record_count(p_org, v_take, (v_ids ->> r.k)::uuid, r.q, gen_random_uuid(), now() - interval '20 hours');
  end loop;
  perform public.st_submit_stocktake(p_org, v_take, 'Gin count includes the open bottle on the back bar.');
  perform set_config('request.jwt.claims', json_build_object('sub', v_bmgr, 'role', 'authenticated')::text, true);
  perform public.st_approve_stocktake(p_org, v_take, 'Lager is one keg under. Checked the cellar log: no returns booked.');

  -- A dry-store and fridge count at the House, waiting for sign-off.
  perform set_config('request.jwt.claims', json_build_object('sub', v_chef, 'role', 'authenticated')::text, true);
  v_take := public.st_start_stocktake(p_org, p_a, 'food', gen_random_uuid());
  for r in select * from (values ('a_beef', 12.6::numeric), ('a_salmon', 1.2::numeric), ('a_cream', 12::numeric),
                                 ('a_butter', 6::numeric), ('a_eggs', 5::numeric), ('a_flour', 39::numeric),
                                 ('a_potato', 33::numeric)) as x(k, q) loop
    perform public.st_record_count(p_org, v_take, (v_ids ->> r.k)::uuid, r.q, gen_random_uuid(), now() - interval '3 hours');
  end loop;
  perform public.st_submit_stocktake(p_org, v_take, 'Shallots not counted: delivery still being put away.');
end;
$$;
revoke all on function private.demo_stock(uuid, uuid, uuid, jsonb, date) from public, anon, authenticated;

-- Step 20 of the builder.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform private.demo_audits(v_org, v_a, v_b, v_users, v_today);\n';
  v_new text := E'  perform private.demo_audits(v_org, v_a, v_b, v_users, v_today);\n\n'
    || E'  -- 20. Stock (Phase 7C, 04/12/2026).\n'
    || E'  perform private.demo_stock(v_org, v_a, v_b, v_users, v_today);\n';
begin
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: audits step not found';
  end if;
  if position('demo_stock' in v_def) = 0 then
    execute replace(v_def, v_old, v_new);
  end if;
end;
$$;
