-- Taventra Hub · Finance in the example demo (27/12/2026).
-- Until now Finance was filled in by hand in the running demo, so a rebuild would have lost it. This step adds it to the builder:
-- twelve months that end with the current one, budgets, bills and payments, big purchases, what the business owns and the cash flow.
-- Everything is made up and typed in Finance, so nothing else in the demo changes. It runs with the last step of the builder; if it
-- fails, it is left out with a warning and the rest of the rebuild carries on. Nothing changes until the demo is rebuilt.

create function private.demo_finance(p_org uuid, p_login uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  o constant uuid := p_org;
  a uuid; b uuid; v_other uuid; v_company uuid; v_place uuid; bid uuid; pid uuid;
  v_today constant date := private.org_today(p_org);
  m1 constant date := date_trunc('month', v_today)::date;
  m0 constant date := (m1 - interval '11 months')::date;
  m date; n int; i int; f numeric; w numeric; r record; v_pence bigint; v_item text; v_items jsonb := '[]';
  season constant numeric[] := array[0.78,0.83,0.91,0.98,1.05,1.09,1.13,1.15,1.06,1.01,0.94,0.99];
  wob constant numeric[] := array[1.02,0.99,1.01,0.98,1.00,1.03,0.99,1.01,0.97,1.02,1.00,1.01];
begin
  select l.id into strict a from public.locations l where l.organisation_id = o and l.name = 'Oakmere House';
  select l.id into strict b from public.locations l where l.organisation_id = o and l.name = 'Oakmere Brasserie';
  if not exists (select 1 from public.organisations g where g.id = o and g.is_demo) then raise exception 'Only for the demo'; end if;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source, note) values (o, 'module', 'finance', 'trial', 'Demo') on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key) values (o, 'finance') on conflict do nothing;
  -- only for this step: Finance is filled in as the demo's owner, with two-step sign-in
  perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  -- Set-up: everything typed in Finance, so nothing else in the demo changes
  perform public.fin_save_settings(o, jsonb_build_object('year_start_month', 1, 'payments_from', m1 - interval '1 month', 'assets_from', m0, 'capex_min_pence', 50000));
  for r in select l, k, case when k like 'sales%' then 'typed' else 'bills' end as own from unnest(array[a, b]) l
           cross join unnest(array['sales_rooms','sales_food_drink','sales_events','sales_spa','sales_other','stock','cleaning','repairs','wages','agency']) k loop
    perform public.fin_set_source(o, r.l, r.k, case when r.k = 'sales_other' or (r.l = b and r.k in ('sales_rooms','sales_events','sales_spa')) then 'none' else r.own end, null, null, true);
  end loop;
  for r in select d.id, case when d.name = 'Events' then 'events' when d.name = 'Spa' then 'spa' when d.name in ('Housekeeping','Reception') then 'rooms'
                             when d.name = 'Maintenance' then 'shared' else 'food_drink' end as area
           from public.departments d where d.organisation_id = o and d.archived_at is null loop
    perform public.fin_set_department_area(o, r.id, r.area);
  end loop;

  -- The same every month
  for r in select * from (values
    ('a','Rent','rent',3800000), ('a','Business rates','business_rates',1400000), ('a','Buildings and liability insurance','insurance',360000),
    ('a','Booking, till and phone systems','it',320000), ('a','Office and telephone','admin',250000),
    ('b','Rent','rent',850000), ('b','Business rates','business_rates',320000), ('b','Insurance','insurance',90000), ('b','Till and phone systems','it',90000),
    ('w','Accountant and payroll bureau','professional_fees',450000), ('w','Head office','admin',300000),
    ('w','Loan interest','interest_paid',620000), ('w','Company tax set aside','tax',900000)) v(p, name, line, pence) loop
    perform public.fin_save_regular_cost(o, jsonb_build_object('location_id', case r.p when 'a' then a when 'b' then b end, 'name', r.name, 'line', r.line,
      'area', 'shared', 'net_pence', r.pence, 'from_month', m0, 'vat_pence', case when r.line in ('it', 'admin', 'professional_fees') then r.pence / 5 else 0 end,
      'pay_day', case when r.line in ('depreciation', 'tax') then null else 1 end, 'pay_every', case when r.line in ('depreciation', 'tax') then null else 1 end));
  end loop;

  -- Month by month
  for n in 0..11 loop
    m := (m0 + make_interval(months => n))::date; i := extract(month from m)::int; f := season[i]; w := 0.72 + 0.28 * f;
    perform public.fin_save_sales(o, a, 'sales_rooms', m, round(14780000 * f * wob[i])::bigint);
    perform public.fin_save_sales(o, a, 'sales_food_drink', m, round(16540000 * f * wob[13 - i])::bigint);
    perform public.fin_save_sales(o, a, 'sales_events', m, round(3860000 * f * wob[1 + (i * 5) % 12] * wob[i])::bigint);
    perform public.fin_save_sales(o, a, 'sales_spa', m, round(4190000 * f * wob[1 + (i * 7) % 12])::bigint);
    perform public.fin_save_sales(o, b, 'sales_food_drink', m, round(9830000 * (0.35 + 0.65 * f) * wob[1 + (i * 5) % 12])::bigint);
    for r in select * from (values
      ('a','Payroll','wages','rooms',3040000,'w',15), ('a','Payroll','wages','food_drink',5230000,'w',24), ('a','Payroll','wages','events',930000,'w',6),
      ('a','Payroll','wages','spa',1420000,'w',8), ('a','Payroll','wages','shared',2180000,'w',7),
      ('a','HMRC and pension','employer_costs','rooms',350000,'w',15), ('a','HMRC and pension','employer_costs','food_drink',602000,'w',24), ('a','HMRC and pension','employer_costs','events',107000,'w',6),
      ('a','HMRC and pension','employer_costs','spa',163000,'w',8), ('a','HMRC and pension','employer_costs','shared',251000,'w',7),
      ('a','Food suppliers','stock_food','food_drink',4060000,'f',null), ('a','Wine and bar suppliers','stock_drink','food_drink',1690000,'f',null),
      ('a','Spa products','stock_other','spa',310000,'f',null), ('a','Laundry service','laundry','rooms',690000,'f',null), ('a','Guest supplies','guest_supplies','rooms',410000,'f',null),
      ('a','Booking site commission','commissions','rooms',1470000,'f',null), ('a','Card fees','card_fees','food_drink',330000,'f',null), ('a','Card fees','card_fees','rooms',220000,'f',null),
      ('a','Advertising and website','marketing','shared',610000,'w',null), ('a','Repairs and servicing','repairs','shared',480000,'w',null),
      ('a','Gas, electricity and water','energy','shared',1610000,'e',null), ('a','Cleaning materials','cleaning','shared',290000,'f',null), ('a','Staff courses','training','shared',85000,'w',null),
      ('b','Payroll','wages','food_drink',3110000,'w',15), ('b','HMRC and pension','employer_costs','food_drink',338000,'w',15),
      ('b','Food suppliers','stock_food','food_drink',2230000,'f',null), ('b','Wine and bar suppliers','stock_drink','food_drink',910000,'f',null), ('b','Card fees','card_fees','food_drink',148000,'f',null),
      ('b','Live music','music_entertainment','food_drink',60000,'n',null), ('b','Advertising','marketing','shared',150000,'n',null), ('b','Repairs and servicing','repairs','shared',138000,'w',null),
      ('b','Gas, electricity and water','energy','shared',420000,'e',null), ('b','Cleaning materials','cleaning','shared',96000,'f',null)) v(p, sup, line, area, pence, kind, people) loop
      v_pence := round(r.pence * case r.kind when 'f' then f * wob[1 + (i * 7 + length(r.sup)) % 12] when 'w' then w
        when 'e' then (array[1.35,1.3,1.18,1.0,0.86,0.78,0.76,0.78,0.86,0.98,1.15,1.28])[i] else 1 end)::bigint;
      perform public.fin_save_bill(o, jsonb_strip_nulls(jsonb_build_object('location_id', case r.p when 'a' then a else b end, 'supplier_name', r.sup, 'line', r.line, 'area', r.area,
        'net_pence', v_pence,
        'vat_pence', case when r.line in ('stock_drink', 'stock_other', 'laundry', 'guest_supplies', 'commissions', 'marketing', 'repairs', 'energy', 'cleaning') then round(v_pence / 5.0)::bigint else 0 end,
        'bill_date', least((m + interval '1 month - 1 day')::date, v_today),
        'due_date', case when r.line = 'wages' then m + 27 when r.line = 'employer_costs' then (m + interval '1 month')::date + 21 else (m + interval '2 months - 1 day')::date end, 'people', r.people)));
    end loop;
  end loop;
  m := (m1 - interval '1 month')::date;
  perform public.fin_save_bill(o, jsonb_build_object('location_id', a, 'supplier_name', 'Boiler replacement part', 'line', 'repairs', 'area', 'shared', 'net_pence', 640000, 'vat_pence', 128000,
    'bill_date', m + 16, 'due_date', (m + interval '1 month')::date + 16, 'one_off', true, 'one_off_reason', 'The boiler failed'));
  perform public.fin_save_settings(o, '{"set_up": true}');

  -- What the business owns; depreciation comes from this list
  for r in select * from (values
    (a, 'Bedroom refurbishment', 'rooms', 48000000, 120, 30), (a, 'Kitchen and restaurant fit-out', 'food_drink', 36000000, 120, 40), (a, 'Spa and thermal suite', 'spa', 54000000, 180, 50),
    (a, 'Lift', 'shared', 9600000, 240, 90), (a, 'Booking software', 'rooms', 2700000, 36, 14), (b, 'Brasserie fit-out', 'food_drink', 24000000, 96, 26),
    (b, 'Coffee machine', 'food_drink', 620000, 60, 20)) v(loc, name, area, pence, life, ago) loop
    perform public.fin_save_asset(o, jsonb_build_object('location_id', r.loc, 'name', r.name, 'area', r.area, 'bought_on', (m1 - make_interval(months => r.ago))::date,
      'in_use_from', (m1 - make_interval(months => r.ago))::date, 'cost_pence', r.pence, 'life_months', r.life, 'intangible', r.name like '%software'));
  end loop;

  -- A budget for every year that the figures and the 13 weeks of the cash flow touch, for each property and then the business;
  -- approved, except the year after that, which is still a draft
  for r in select y, rise, v.n, v.loc, y <= extract(year from v_today + 91) as approved
           from (select g as y, power(1.03, g - extract(year from m0)::int) as rise from generate_series(extract(year from m0)::int, extract(year from v_today)::int + 1) g) q
           cross join (values (1, a), (2, b), (3, null::uuid)) v(n, loc) order by y, v.n loop
    bid := public.fin_start_budget(o, jsonb_build_object('location_id', r.loc, 'year', r.y, 'name', 'Budget ' || r.y, 'from', case when r.n = 3 and r.approved then 'properties' else 'empty' end));
    perform public.fin_save_budget_lines(o, bid, (
      select jsonb_agg(jsonb_build_object('area', v.area, 'line', v.line, 'seen', (select max(l.revision) from private.fin_budget_lines l where l.budget_id = bid and l.area = v.area and l.line = v.line))
        || case when v.line = 'sales_rooms' then jsonb_build_object('how', 'drivers', 'drivers', jsonb_build_object(
             'rooms_available', (select jsonb_agg(48) from generate_series(1, 12)),
             'rooms_sold_bp', to_jsonb(array[5900,6300,6900,7400,7900,8200,8500,8600,8000,7600,7000,7200]),
             'room_rate', to_jsonb(array[12900,12900,13200,13500,13800,14100,14300,14300,13800,13400,13000,13900])))
           else jsonb_build_object('how', 'typed', 'months', (select jsonb_agg(round(v.pence * r.rise * case v.kind when 'f' then season[g] when 'w' then 0.72 + 0.28 * season[g]
             when 'e' then (array[1.3,1.25,1.15,1.0,0.87,0.8,0.78,0.8,0.87,1.0,1.15,1.25])[g] else 1 end / 1000) * 1000 order by g) from generate_series(1, 12) g)) end)
      from (values
        (1,'rooms','sales_rooms',0,'n'), (1,'food_drink','sales_food_drink',16200000,'f'), (1,'events','sales_events',4100000,'f'), (1,'spa','sales_spa',4000000,'f'),
        (1,'food_drink','stock_food',3900000,'f'), (1,'food_drink','stock_drink',1700000,'f'), (1,'spa','stock_other',300000,'f'),
        (1,'rooms','wages',3000000,'w'), (1,'food_drink','wages',5100000,'w'), (1,'events','wages',950000,'w'), (1,'spa','wages',1400000,'w'), (1,'shared','wages',2150000,'w'),
        (1,'rooms','employer_costs',345000,'w'), (1,'food_drink','employer_costs',587000,'w'), (1,'events','employer_costs',109000,'w'), (1,'spa','employer_costs',161000,'w'), (1,'shared','employer_costs',247000,'w'),
        (1,'rooms','laundry',680000,'f'), (1,'rooms','guest_supplies',400000,'f'), (1,'rooms','commissions',1400000,'f'), (1,'food_drink','card_fees',325000,'f'), (1,'rooms','card_fees',215000,'f'),
        (1,'shared','admin',250000,'n'), (1,'shared','it',320000,'n'), (1,'shared','marketing',600000,'n'), (1,'shared','repairs',450000,'n'), (1,'shared','energy',1500000,'e'),
        (1,'shared','cleaning',280000,'f'), (1,'shared','training',90000,'n'), (1,'shared','rent',3800000,'n'), (1,'shared','business_rates',1400000,'n'), (1,'shared','insurance',360000,'n'),
        (2,'food_drink','sales_food_drink',10100000,'w'), (2,'food_drink','stock_food',2250000,'w'), (2,'food_drink','stock_drink',950000,'w'),
        (2,'food_drink','wages',3050000,'w'), (2,'food_drink','employer_costs',331000,'w'), (2,'food_drink','card_fees',150000,'w'), (2,'food_drink','music_entertainment',60000,'n'),
        (2,'shared','it',90000,'n'), (2,'shared','marketing',150000,'n'), (2,'shared','repairs',130000,'n'), (2,'shared','energy',400000,'e'), (2,'shared','cleaning',95000,'n'),
        (2,'shared','rent',850000,'n'), (2,'shared','business_rates',320000,'n'), (2,'shared','insurance',90000,'n'),
        (3,'business','professional_fees',450000,'n'), (3,'business','admin',300000,'n'), (3,'business','depreciation',1400000,'n'), (3,'business','interest_paid',620000,'n'), (3,'business','tax',850000,'n')
      ) v(n, area, line, pence, kind) where v.n = r.n));
    delete from private.fin_budget_lines l where l.budget_id = bid and l.amount_pence is null;
    if r.y = extract(year from v_today) and r.n < 3 then
      foreach v_item in array case r.n when 1 then array['Combination oven', 'New beds for 12 rooms', 'Spa treatment room refit'] else array['Terrace furniture'] end loop
        perform public.fin_save_budget_purchase(o, bid, jsonb_build_object('name', v_item, 'month', m1, 'area', case when v_item like '%beds%' then 'rooms' when v_item like 'Spa%' then 'spa' else 'food_drink' end,
          'amount_pence', case v_item when 'Combination oven' then 1400000 when 'New beds for 12 rooms' then 1080000 when 'Spa treatment room refit' then 2650000 else 850000 end));
      end loop;
    end if;
    continue when not r.approved;
    perform public.fin_move_budget(o, bid, 'sent', null, false, (select x.revision from private.fin_budgets x where x.id = bid));
    -- somebody else approves it when the demo has another approver
    select x.user_id into v_other from public.memberships x where x.organisation_id = o and x.status = 'active' and x.user_id <> p_login
      and exists (select 1 from public.role_permissions rp where rp.role_id = x.role_id and rp.permission_key = 'finance.approve_budget')
      and exists (select 1 from public.role_permissions rp where rp.role_id = x.role_id and rp.permission_key = 'locations.access_all') order by x.created_at limit 1;
    if v_other is not null then perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated', 'aal', 'aal2')::text, true); end if;
    perform public.fin_move_budget(o, bid, 'approved', null, true, (select x.revision from private.fin_budgets x where x.id = bid));
    perform set_config('request.jwt.claims', json_build_object('sub', p_login, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  end loop;

  -- Every month but the last two is closed; last month is provisional and this one is open
  for n in 0..9 loop
    foreach v_place in array array[a, b, null]::uuid[] loop
      perform public.fin_set_month_status(o, v_place, (m0 + make_interval(months => n))::date, 'locked', null, true);
    end loop;
  end loop;
  foreach v_place in array array[a, b, null]::uuid[] loop
    perform public.fin_set_month_status(o, v_place, (m1 - interval '1 month')::date, 'provisional', null);
  end loop;


  -- Big purchases: one being paid for, one approved, one waiting and one still a draft
  for r in select * from (values
    (1, b, 'Terrace furniture', 'food_drink', 'growth', 'The old tables are worn and we lose covers on warm evenings.', 820000, 260000, 'Twelve more covers on 60 evenings', 'agreed'),
    (2, a, 'Combination oven', 'food_drink', 'upkeep', 'The old oven failed three times this year.', 1450000, null, null, 'ordered'),
    (3, a, 'New beds for 12 rooms', 'rooms', 'upkeep', 'Guests mention the beds in reviews of the second floor.', 1080000, null, null, 'asked'),
    (4, a, 'Spa treatment room refit', 'spa', 'growth', 'The waiting list for treatments is two weeks at weekends.', 2650000, 900000, 'Four more treatments on each Saturday', 'draft')) v(n, loc, name, area, kind, why, pence, benefit, how, state) order by n loop
    pid := public.fin_save_purchase(o, jsonb_strip_nulls(jsonb_build_object('location_id', r.loc, 'name', r.name, 'area', r.area, 'kind', r.kind, 'reason', r.why, 'planned_month', m1,
      'cost_pence', r.pence, 'contingency_pence', 0, 'yearly_benefit_pence', r.benefit, 'benefit_how', r.how, 'life_months', 96,
      'budget_item_id', (select c.id from private.fin_budget_capital c join private.fin_budgets y on y.id = c.budget_id where y.organisation_id = o and y.location_id = r.loc and c.name = r.name),
      'repair_choice_reason', 'A whole new item, not a like-for-like repair', 'repair_answers', '{"lasting": true, "whole": true, "better": true, "back": false, "half": true}'::jsonb,
      'quotes', jsonb_build_array(jsonb_build_object('supplier_name', 'Example Supplies Ltd', 'net_pence', r.pence, 'chosen', true)))));
    continue when r.state = 'draft';
    perform public.fin_move_purchase(o, pid, 'asked', null, (select x.revision from private.fin_purchases x where x.id = pid));
    continue when r.state = 'asked';
    perform public.fin_move_purchase(o, pid, 'approved', null, (select x.revision from private.fin_purchases x where x.id = pid), true);
    continue when r.state = 'agreed';
    perform public.fin_save_order(o, pid, jsonb_build_object('supplier_name', 'Example Supplies Ltd', 'net_pence', r.pence, 'vat_pence', r.pence / 5, 'ordered_on', v_today - 9, 'pay_on', v_today + 30,
      'seen', (select x.revision from private.fin_purchases x where x.id = pid)));
    bid := public.fin_save_bill(o, jsonb_build_object('location_id', r.loc, 'supplier_name', 'Example Supplies Ltd', 'reference', 'Deposit', 'bill_date', v_today - 7, 'due_date', v_today + 7,
      'net_pence', 500000, 'vat_pence', 100000, 'area', 'shared', 'line', 'repairs', 'is_capital', true));
    perform public.fin_link_bill(o, bid, pid, (select x.id from private.fin_purchase_orders x where x.purchase_id = pid));
  end loop;

  -- What was due by last week is paid; two small ones are late, and the rest is still to pay
  for r in select jsonb_agg(jsonb_build_object('bill_id', q.id, 'amount_pence', q.pence, 'seen', q.seen)) as items, q.due_date
           from (select x.id, x.net_pence + x.vat_pence as pence, x.updated_at::text as seen, x.due_date from private.fin_bills x
                 where x.organisation_id = o and x.due_date between (m1 - interval '1 month')::date and v_today - 5 and x.supplier_name not in ('Live music', 'Guest supplies')) q
           group by q.due_date order by q.due_date loop
    perform public.fin_pay_bills(o, r.due_date, 'bank', null, r.items);
  end loop;

  -- The cash flow
  select s.id into strict v_company from private.fin_companies s where s.organisation_id = o and s.archived_at is null order by s.created_at, s.id limit 1;
  perform public.fin_save_cash_settings(o, v_company, jsonb_build_object('lowest_pence', 10000000, 'card_days', 2, 'supplier_days', 30, 'pay_every', 'month', 'pay_day', 28, 'hmrc_share_bp', 2400,
    'hmrc_every', 'month', 'vat_scheme', 'standard', 'vat_every', 3, 'vat_quarter', 3, 'vat_paid_by', 'direct_debit', 'sales_from', 'budget', 'tips_owed_pence', 184000, 'tips_on', v_today,
    'sales_vat_bp', '{"sales_rooms": 2000, "sales_food_drink": 2000, "sales_events": 2000, "sales_spa": 2000, "sales_other": 2000}'::jsonb));
  for r in select * from (values ('Main account', 58500000), ('Reserve account', 9500000)) v(name, pence) loop
    v_items := v_items || jsonb_build_object('account_id', public.fin_save_bank_account(o, v_company, null, r.name, 0), 'amount_pence', r.pence);
  end loop;
  perform public.fin_save_balances(o, v_company, v_today, v_items, true);
  perform public.fin_save_cash_plan(o, v_company, jsonb_build_object('name', 'Bank loan', 'kind', 'loan', 'money_in', false, 'amount_pence', 1180000, 'first_on', m1 + 4, 'repeats', 'month'));
end;
$$;
revoke all on function private.demo_finance(uuid, uuid) from public, anon, authenticated;

alter function private.demo_checklist_departments(uuid, uuid) rename to demo_checklist_tags;
create function private.demo_checklist_departments(p_org uuid, p_a uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_login uuid;
begin
  perform private.demo_checklist_tags(p_org, p_a);
  select d.login_user_id into v_login from private.showcase_demo d;
  begin
    perform private.demo_finance(p_org, v_login);
  exception when others then
    raise warning 'demo finance skipped: %', sqlerrm;
  end;
end;
$$;
revoke all on function private.demo_checklist_departments(uuid, uuid) from public, anon, authenticated;
