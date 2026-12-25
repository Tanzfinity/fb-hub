-- Taventra Hub · Phase 7C tests: stock (basic, no till link). Module gating, who sets up
-- items and suppliers, hidden costs, the append-only movement ledger (opening, waste,
-- deliveries, adjustments) with safe retries, stocktakes (counts, submit, sign-off),
-- property scoping, the Action Centre, the report and isolation between organisations.
-- Self-rolling-back. success → "STOCK TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; uv: supervisor at site 1; us: team member at
  -- site 1; us2: team member at site 1; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mv uuid; ms uuid; ms2 uuid;
  sup uuid; milk uuid; beans uuid; gin uuid; far uuid; st uuid; st2 uuid; w1 uuid; cid uuid;
  n int; ok boolean; npass int := 0; q numeric; v bigint; rep jsonb; s13 text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s2 text := json_build_object('sub', us2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'st-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uv, us, us2, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('ST Org A', 'st-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('ST Org B', 'st-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (uv, 'supervisor'), (us, 'team_member'), (us2, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ms2 from public.memberships where organisation_id = org_a and user_id = us2;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, mv, loc), (org_a, ms, loc), (org_a, ms2, loc);
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'stock';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'reporting' from unnest(array[org_a, org_b]) o on conflict do nothing;

  -- S1 With the module off nobody can set up stock
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.st_save_item(org_a, null, loc, 'Oat milk', 'soft_drinks', 'litre', null, null, null, 180, 12, 4, 10);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S1 item saved with the module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'stock' from unnest(array[org_a, org_b]) o on conflict do nothing;
  npass := npass + 1;

  -- S2 Managers set up suppliers and items; an opening quantity is a movement; checks on
  -- names and levels; supervisors and team members cannot set up items
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  sup := public.st_save_supplier(org_a, null, 'Dairy Direct', 'Sam', '01234 567890', 'orders@dairy.example', 'ACC1', 'Mon, Thu', null);
  milk := public.st_save_item(org_a, null, loc, 'Oat milk', 'soft_drinks', 'litre', 'Bar fridge', sup, 'OM1', 180, 12, 4, 10);
  beans := public.st_save_item(org_a, null, loc, 'Coffee beans', 'food', 'kg', 'Dry store', null, null, 1500, 10, 3, 6);
  gin := public.st_save_item(org_a, null, loc, 'London dry gin', 'alcohol', 'bottle', 'Bar', null, null, 2200, 6, 2, 1);
  far := public.st_save_item(org_a, null, loc2, 'Flour', 'food', 'kg', null, null, null, 90, 25, 10, 20);
  select on_hand into q from public.st_items where id = milk;
  if q <> 10 then reset role; raise exception 'STOCK TEST FAILED: S2 opening quantity %', q; end if;
  select count(*) into n from public.st_movements where item_id = milk and kind = 'opening' and quantity_after = 10;
  if n <> 1 then reset role; raise exception 'STOCK TEST FAILED: S2 no opening movement'; end if;
  ok := false;
  begin perform public.st_save_item(org_a, null, loc, ' oat MILK ', 'soft_drinks', 'litre', null, null, null, 0, null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S2 duplicate name accepted'; end if;
  ok := false;
  begin perform public.st_save_item(org_a, null, loc, 'Sugar', 'food', 'kg', null, null, null, 0, 2, 5, null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S2 reorder level above par accepted'; end if;
  foreach c_o in array array[c_v, c_s] loop
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    ok := false;
    begin perform public.st_save_item(org_a, null, loc, 'Sugar', 'food', 'kg', null, null, null, 0, null, null, null);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'STOCK TEST FAILED: S2 non-manager set up an item'; end if;
  end loop;
  c_o := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  npass := npass + 1;

  -- S3 Nobody writes the tables directly; team members see quantities but not costs
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.st_items set on_hand = 99 where id = milk;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S3 direct update allowed'; end if;
  ok := false;
  begin insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after)
        values (org_a, loc, milk, 'opening', 1, 11);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S3 direct insert allowed'; end if;
  select count(*) into n from public.st_item_costs(org_a, loc);
  if n <> 3 then reset role; raise exception 'STOCK TEST FAILED: S3 manager sees % costs', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 3 then reset role; raise exception 'STOCK TEST FAILED: S3 team member sees % items (expected 3 at their site)', n; end if;
  ok := false;
  begin perform unit_cost_pence from public.st_items where id = milk;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S3 team member read the cost column'; end if;
  ok := false;
  begin perform unit_cost_pence from public.st_movements where item_id = milk;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S3 team member read movement costs'; end if;
  select count(*) into n from public.st_item_costs(org_a, null);
  reset role;
  if n <> 0 then raise exception 'STOCK TEST FAILED: S3 team member got costs from st_item_costs'; end if;
  npass := npass + 1;

  -- S4 Waste: team members record it with a reason; "other" needs a note; a retry from
  -- the device is not counted twice; another property's item is refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  cid := gen_random_uuid();
  w1 := public.st_record_waste(org_a, milk, 2, 'out_of_date', null, cid, now() - interval '1 hour');
  if public.st_record_waste(org_a, milk, 2, 'out_of_date', null, cid, null) <> w1 then
    reset role; raise exception 'STOCK TEST FAILED: S4 retry made a new movement';
  end if;
  select on_hand into q from public.st_items where id = milk;
  if q <> 8 then reset role; raise exception 'STOCK TEST FAILED: S4 on hand after waste %', q; end if;
  ok := false;
  begin perform public.st_record_waste(org_a, milk, 1, 'other', '', gen_random_uuid(), null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S4 "other" without a note accepted'; end if;
  ok := false;
  begin perform public.st_record_waste(org_a, milk, 0, 'spoiled', null, gen_random_uuid(), null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S4 zero waste accepted'; end if;
  ok := false;
  begin perform public.st_record_waste(org_a, far, 1, 'spoiled', null, gen_random_uuid(), null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S4 waste at another property accepted'; end if;
  npass := npass + 1;

  -- S5 Deliveries: several lines at once; a team member's cost is ignored, a manager's
  -- updates the item; retries are safe; items from another property are refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  cid := gen_random_uuid();
  perform public.st_book_delivery(org_a, loc, sup, 'INV-1',
    jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', 6, 'unit_cost_pence', 1),
                      jsonb_build_object('item_id', beans, 'quantity', 2)), cid, null);
  perform public.st_book_delivery(org_a, loc, sup, 'INV-1',
    jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', 6)), cid, null);
  select on_hand into q from public.st_items where id = milk;
  if q <> 14 then reset role; raise exception 'STOCK TEST FAILED: S5 on hand after delivery %', q; end if;
  ok := false;
  begin perform public.st_book_delivery(org_a, loc, sup, null,
    jsonb_build_array(jsonb_build_object('item_id', far, 'quantity', 5)), gen_random_uuid(), null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S5 other property item booked in'; end if;
  if (select unit_cost_pence from public.st_items where id = milk) <> 180 then
    raise exception 'STOCK TEST FAILED: S5 team member changed a cost';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.st_book_delivery(org_a, loc, sup, 'INV-2',
    jsonb_build_array(jsonb_build_object('item_id', gin, 'quantity', 3, 'unit_cost_pence', 2400)), gen_random_uuid(), null);
  reset role;
  if (select unit_cost_pence from public.st_items where id = gin) <> 2400 then
    raise exception 'STOCK TEST FAILED: S5 manager cost not saved';
  end if;
  npass := npass + 1;

  -- S6 Adjustments: managers only, with a reason and a note
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.st_adjust(org_a, beans, -1, 'correction', 'Miscounted', gen_random_uuid());
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S6 team member adjusted stock'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.st_adjust(org_a, beans, -1, 'correction', '', gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S6 adjustment without a note'; end if;
  perform public.st_adjust(org_a, beans, -1, 'transfer', 'Sent 1 kg to Site A2', gen_random_uuid());
  reset role;
  if (select on_hand from public.st_items where id = beans) <> 7 then
    raise exception 'STOCK TEST FAILED: S6 adjustment not applied';
  end if;
  npass := npass + 1;

  -- S7 Stocktakes: a second start joins the first; the latest count per item counts;
  -- submitting sets on hand to the count; nothing more can be counted afterwards
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st := public.st_start_stocktake(org_a, loc, null, gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_s2, true);
  set local role authenticated;
  st2 := public.st_start_stocktake(org_a, loc, 'food', gen_random_uuid());
  if st2 <> st then reset role; raise exception 'STOCK TEST FAILED: S7 second stocktake started'; end if;
  perform public.st_record_count(org_a, st, milk, 11, gen_random_uuid(), now() - interval '2 minutes');
  perform public.st_record_count(org_a, st, milk, 12, gen_random_uuid(), now());
  perform public.st_record_count(org_a, st, beans, 7, gen_random_uuid(), null);
  ok := false;
  begin perform public.st_record_count(org_a, st, far, 3, gen_random_uuid(), null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S7 counted an item from another property'; end if;
  perform public.st_submit_stocktake(org_a, st, 'Bar and dry store');
  ok := false;
  begin perform public.st_record_count(org_a, st, gin, 4, gen_random_uuid(), null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S7 counted after submit'; end if;
  select count(*) into n from public.st_stocktake_lines(org_a, st) where value_pence is null;
  reset role;
  if n <> 2 then raise exception 'STOCK TEST FAILED: S7 team member saw variance values (% lines without)', n; end if;
  if (select on_hand from public.st_items where id = milk) <> 12 or (select on_hand from public.st_items where id = gin) <> 4 then
    raise exception 'STOCK TEST FAILED: S7 counts not applied correctly';
  end if;
  if (select items_counted from public.st_stocktakes where id = st) <> 2
     or (select items_not_counted from public.st_stocktakes where id = st) <> 1 then
    raise exception 'STOCK TEST FAILED: S7 counted / not counted totals';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select value_pence into v from public.st_stocktake_lines(org_a, st) where item_id = milk;
  reset role;
  if v <> -360 then raise exception 'STOCK TEST FAILED: S7 manager variance value % (expected -360)', v; end if;
  npass := npass + 1;

  -- S8 Sign-off: team members cannot sign off; managers can, and the submitter is told.
  -- Only the starter or a manager can cancel a stocktake in progress.
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.st_approve_stocktake(org_a, st, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S8 team member signed off'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.st_approve_stocktake(org_a, st, 'Checked');
  reset role;
  if (select status from public.st_stocktakes where id = st) <> 'approved' then
    raise exception 'STOCK TEST FAILED: S8 not approved';
  end if;
  select count(*) into n from public.notifications where recipient_id = us2 and kind = 'stock.stocktake_approved';
  if n <> 1 then raise exception 'STOCK TEST FAILED: S8 submitter not told'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  st2 := public.st_start_stocktake(org_a, loc, 'alcohol', gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_s2, true);
  set local role authenticated;
  ok := false;
  begin perform public.st_cancel_stocktake(org_a, st2);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S8 someone else cancelled the stocktake'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.st_cancel_stocktake(org_a, st2);
  reset role;
  npass := npass + 1;

  -- S9 Property scoping: team members at site 1 see nothing of site 2
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.st_movements where location_id = loc2;
  if n <> 0 then reset role; raise exception 'STOCK TEST FAILED: S9 team member sees site 2 movements'; end if;
  select count(*) into n from public.st_items where location_id = loc2;
  reset role;
  if n <> 0 then raise exception 'STOCK TEST FAILED: S9 team member sees site 2 items'; end if;
  npass := npass + 1;

  -- S10 Action Centre: managers see stock running low; team members do not
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.st_record_waste(org_a, gin, 3, 'damaged', 'Dropped a box', gen_random_uuid(), null); -- 4 → 1, below 2
  select count(*) into n from public.action_items(org_a) where kind = 'stock_low' and location_id = loc and detail = '1';
  reset role;
  if n <> 1 then raise exception 'STOCK TEST FAILED: S10 manager has no low-stock item'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind like 'stock%';
  reset role;
  if n <> 0 then raise exception 'STOCK TEST FAILED: S10 team member sees stock items'; end if;
  npass := npass + 1;

  -- S11 Report: values for managers (waste at the cost at the time)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  rep := public.report_stock(org_a, private.org_today(org_a) - 1, private.org_today(org_a), loc);
  reset role;
  -- waste: 2 × 180 (milk) + 3 × 2400 (gin) = 7,560
  if (rep -> 'properties' -> 0 ->> 'waste_pence')::bigint <> 7560 then
    raise exception 'STOCK TEST FAILED: S11 waste value %', rep -> 'properties' -> 0 ->> 'waste_pence';
  end if;
  if jsonb_array_length(rep -> 'reasons') <> 2 or (rep -> 'top_waste' -> 0 ->> 'name') <> 'London dry gin' then
    raise exception 'STOCK TEST FAILED: S11 reasons or top waste %', rep;
  end if;
  npass := npass + 1;

  -- S12 Isolation: another organisation sees nothing and cannot write
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'STOCK TEST FAILED: S12 other organisation sees items'; end if;
  select count(*) into n from public.suppliers where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'STOCK TEST FAILED: S12 other organisation sees suppliers'; end if;
  ok := false;
  begin perform public.st_record_waste(org_a, milk, 1, 'spoiled', null, gen_random_uuid(), null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'STOCK TEST FAILED: S12 other organisation recorded waste'; end if;
  ok := false;
  begin perform public.st_record_waste(org_b, milk, 1, 'spoiled', null, gen_random_uuid(), null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'STOCK TEST FAILED: S12 cross-organisation item accepted'; end if;
  npass := npass + 1;

  -- S13 Stock that moves while people are counting is kept: the result is the count plus what moved after that line was
  --     counted, and the difference is against what was expected at that moment. A delivery dated before the count was
  --     already on the shelf; a "Correction" puts the record right and moves nothing; a count from a phone whose clock
  --     runs fast is never later than when it arrived.
  select on_hand into q from public.st_items where id = milk;
  -- (everything above happened in this same moment; put it before today's counts)
  update public.st_movements set occurred_at = now() - interval '1 day' where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  st2 := public.st_start_stocktake(org_a, loc, null, gen_random_uuid());
  perform public.st_record_count(org_a, st2, milk, 9, gen_random_uuid(), now() - interval '2 hours');
  perform public.st_record_count(org_a, st2, beans, 6, gen_random_uuid(), now() - interval '2 hours');
  perform public.st_record_count(org_a, st2, gin, 4, gen_random_uuid(), now() + interval '4 minutes');
  -- milk: 6 delivered 3 hours ago (before the count) and booked now, 10 delivered and 1 wasted after the count
  perform public.st_book_delivery(org_a, loc, null, null, jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', 6)),
                                  gen_random_uuid(), now() - interval '3 hours');
  perform public.st_book_delivery(org_a, loc, null, null, jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', 10)),
                                  gen_random_uuid(), now() - interval '1 hour');
  perform public.st_record_waste(org_a, milk, 1, 'spoiled', null, gen_random_uuid(), now() - interval '30 minutes');
  -- beans: corrected by hand to the count
  perform public.st_adjust(org_a, beans, -1, 'correction', 'Counted 6', gen_random_uuid());
  reset role;
  -- gin: a delivery a minute after the count arrived, while the phone's clock says it was before
  update public.st_stocktake_counts set received_at = now() - interval '2 minutes' where stocktake_id = st2 and item_id = gin;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.st_book_delivery(org_a, loc, null, null, jsonb_build_array(jsonb_build_object('item_id', gin, 'quantity', 2)),
                                  gen_random_uuid(), now() - interval '1 minute');
  perform public.st_submit_stocktake(org_a, st2, null);
  select string_agg(concat_ws('/', i.name, trim_scale(i.on_hand), trim_scale(l.expected), trim_scale(l.counted),
                              trim_scale(l.difference), trim_scale(l.moved)), ', ' order by i.name) into s13
  from public.st_stocktake_lines(org_a, st2) l join public.st_items i on i.id = l.item_id;
  select value_pence into v from public.st_stocktake_lines(org_a, st2) where item_id = milk;
  reset role;
  if (select count(*) from public.st_items i where (i.id = milk and i.on_hand = 18) or (i.id = beans and i.on_hand = 6)
                                                 or (i.id = gin and i.on_hand = 6)) <> 3 then
    raise exception 'STOCK TEST FAILED: S13 stock on hand (item/on hand/expected/counted/difference/moved): %', s13;
  end if;
  if not exists (select 1 from public.st_movements m where m.stocktake_id = st2 and m.item_id = milk
                 and m.quantity_change = 9 - (q + 6)) or s13 not like '%/18/' || trim_scale(q + 6) || '/9/%/9%'
     or v <> round((9 - (q + 6)) * (select unit_cost_pence from public.st_items where id = milk)) then
    raise exception 'STOCK TEST FAILED: S13 difference (item/on hand/expected/counted/difference/moved): %, value %', s13, v;
  end if;
  npass := npass + 1;

  raise exception 'STOCK TESTS PASSED (%/13)', npass;
end;
$t$;
