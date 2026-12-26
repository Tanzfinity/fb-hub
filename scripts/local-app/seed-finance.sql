-- Taventra Hub · local app · a complete example business for Finance. LOCAL TEST ONLY (run by seed-finance.sh).
--
-- Fernhill Hotels: Fernhill House (40 rooms, a restaurant and events) and Fernhill Kitchen (a restaurant). November 2026 is worked
-- out by hand in docs/FINANCE_EXAMPLE_MONTH.md, and its amounts are in finance-example.json. At the end the database works the month
-- out from the takings, bills, monthly costs, hours and pay below, and this file fails unless every line is the same to the penny and
-- EBITDA is the same from the sales down and from the net profit up.
-- Variables: sheet (the JSON), pw (a password for the two sign-ins), policy_version.
\set ON_ERROR_STOP on
select set_config('taventra.sheet', :'sheet', false) \g /dev/null
set client_min_messages = warning;
begin;
create temporary table ex (k text primary key, id uuid) on commit drop;
create function pg_temp.id(p text) returns uuid language sql as $$ select id from ex where k = p $$;
create function pg_temp.add_user(p_key text, p_email text, p_name text) returns void language sql as $$
  with u as (
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now()) returning id)
  insert into ex select p_key, id from u;
$$;
create function pg_temp.sign_in(p_key text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_key), 'role', 'authenticated', 'aal', 'aal2')::text, true);
$$;

-- The business -------------------------------------------------------------------------------------------------------------
select pg_temp.add_user('owner', 'owner@fernhill.test', 'Robin Ashe'), pg_temp.add_user('manager', 'manager@fernhill.test', 'Sam Lindley') \g /dev/null
update auth.users set encrypted_password = extensions.crypt(:'pw', extensions.gen_salt('bf', 6)) where id in (select id from ex);
insert into public.legal_acceptances (user_id, organisation_id, document, version)
select id, null, 'acceptable-use-policy', :'policy_version' from ex;
insert into public.access_grants (email) values ('owner@fernhill.test') on conflict do nothing;
select pg_temp.sign_in('owner') \g /dev/null
set local role authenticated;
select id as org from public.create_organisation('Fernhill Hotels', 'fernhill', '{hotel}', 'Fernhill House') \gset
reset role;
insert into ex values ('org', :'org');
insert into ex select 'house', id from public.locations where organisation_id = :'org';
with l as (insert into public.locations (organisation_id, name) values (:'org', 'Fernhill Kitchen') returning id) insert into ex select 'kitchen', id from l;
insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
select :'org', 'module', k, 'manual' from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'pms', 'finance']) k;
insert into public.organisation_modules (organisation_id, module_key)
select :'org', k from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'pms', 'finance']) k on conflict do nothing;
insert into public.memberships (organisation_id, user_id, role_id)
select :'org', pg_temp.id('manager'), id from public.roles where organisation_id = :'org' and key = 'general_manager';
insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
select :'org', m.id, l.id, l.k = 'house' from public.memberships m cross join (select * from ex where k in ('house', 'kitchen')) l
where m.organisation_id = :'org' and m.user_id = pg_temp.id('manager');

-- 40 people: each works 20 shifts of 7 hours with half an hour unpaid, 130 hours at £13.00 -------------------------------------
delete from public.departments where organisation_id = :'org';
insert into public.departments (organisation_id, location_id, name, kind)
select :'org', pg_temp.id(x.place), x.name, x.kind from (values
  ('house', 'Housekeeping', 'housekeeping'), ('house', 'Restaurant', 'foh'), ('house', 'Office', 'other'), ('kitchen', 'Kitchen', 'kitchen')) x(place, name, kind);
do $people$
declare d record; m uuid; u uuid;
begin
  for d in select dep.id, dep.location_id, dep.organisation_id as org, x.area, n
           from (values ('Housekeeping', 'rooms', 11), ('Restaurant', 'food_drink', 10), ('Office', 'shared', 5), ('Kitchen', 'food_drink', 14)) x(name, area, many)
           join public.departments dep on dep.name = x.name and dep.organisation_id = pg_temp.id('org') cross join lateral generate_series(1, x.many) n loop
    if d.n = 1 then perform public.fin_set_department_area(d.org, d.id, d.area); end if;
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_user_meta_data, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'staff-' || substr(u::text, 1, 8) || '@fernhill.test', now(),
            jsonb_build_object('full_name', 'Person ' || upper(substr(u::text, 1, 4))), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id) select d.org, u, r.id from public.roles r where r.organisation_id = d.org and r.key = 'team_member' returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary, is_main_department) values (d.org, m, d.location_id, d.id, true, true);
    insert into public.staff_profiles (membership_id, organisation_id, employment_type, start_date) values (m, d.org, 'full_time', '2025-01-06')
    on conflict (membership_id) do update set employment_type = excluded.employment_type, start_date = excluded.start_date;
    insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (d.org, m, 'hourly', 1300, '2025-01-06');
    insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method, break_minutes_override)
    select d.org, d.location_id, m, (g::date + time '10:00') at time zone 'Europe/London', (g::date + time '17:00') at time zone 'Europe/London', 'approved', 'manager', 30
    from generate_series('2026-11-02'::timestamp, '2026-11-21', '1 day') g;
  end loop;
end;
$people$;

-- Takings, rooms and covers, every day from 1 November to yesterday --------------------------------------------------------------
insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence, covers)
select :'org', pg_temp.id(x.place), g::date, x.stream, 'manual', x.pence, x.covers
from generate_series('2026-11-01'::timestamp, least('2026-12-31', private.org_today(:'org') - 1), '1 day') g
cross join (values ('house', 'rooms', 294000, null), ('house', 'food_drink', 155050, 50), ('kitchen', 'food_drink', 198000, 66)) x(place, stream, pence, covers);
insert into public.pms_connections (organisation_id, location_id, mode, site_id, interface_id, operator_code, endpoint_key, rooms_to_sell, enabled)
select :'org', pg_temp.id('house'), 'live', 'example', 1, 'example', e.key, 40, false from private.pms_endpoints e order by e.key limit 1;
insert into public.pms_daily_figures (organisation_id, location_id, day, inhouse_rooms, inhouse_guests, source)
select :'org', pg_temp.id('house'), g::date, 28, 45, 'rezlynx' from generate_series('2026-11-01'::timestamp, least('2026-12-31', private.org_today(:'org') - 1), '1 day') g;

-- Set-up, monthly costs and bills, typed by the owner ---------------------------------------------------------------------------
create function pg_temp.monthly(p_place text, p_name text, p_line text, p_area text, p_pence integer) returns void language sql as $$
  select public.fin_save_regular_cost(pg_temp.id('org'), jsonb_build_object('location_id', case when p_place <> 'business' then pg_temp.id(p_place) end,
    'name', p_name, 'line', p_line, 'area', p_area, 'net_pence', p_pence, 'from_month', '2026-11-01'));
$$;
create function pg_temp.bill(p_place text, p_supplier text, p_line text, p_area text, p_pence integer, p_day date) returns void language sql as $$
  select public.fin_save_bill(pg_temp.id('org'), jsonb_build_object('location_id', pg_temp.id(p_place), 'supplier_name', p_supplier, 'line', p_line, 'area', p_area,
    'net_pence', p_pence, 'bill_date', p_day, 'due_date', p_day + 45));
$$;
-- two events at £3,200.00, typed for the month
select public.fin_set_source(pg_temp.id('org'), pg_temp.id('house'), 'sales_events', 'typed', null) \g /dev/null
select public.fin_save_sales(pg_temp.id('org'), pg_temp.id('house'), 'sales_events', '2026-11-01', 640000) \g /dev/null
select public.fin_save_settings(pg_temp.id('org'), '{"set_up": true}') \g /dev/null
select pg_temp.monthly(x.place, x.name, x.line, x.area, x.pence) from (values
  ('house', 'Laundry contract', 'laundry', 'rooms', 296000), ('house', 'Marketing', 'marketing', 'shared', 190000), ('house', 'Software', 'it', 'shared', 62000),
  ('house', 'Cleaning', 'cleaning', 'shared', 84000), ('house', 'Rent', 'rent', 'shared', 950000), ('house', 'Business rates', 'business_rates', 'shared', 325000),
  ('house', 'Insurance', 'insurance', 'shared', 98000),
  ('kitchen', 'Marketing', 'marketing', 'shared', 31000), ('kitchen', 'Rent', 'rent', 'shared', 520000), ('kitchen', 'Business rates', 'business_rates', 'shared', 148000),
  ('kitchen', 'Insurance', 'insurance', 'shared', 41000),
  ('business', 'Accountant', 'professional_fees', 'shared', 240000), ('business', 'Depreciation', 'depreciation', 'shared', 625000),
  ('business', 'Loan interest', 'interest_paid', 'shared', 187550), ('business', 'Company tax', 'tax', 'shared', 400000)) x(place, name, line, area, pence) \g /dev/null
select pg_temp.bill(x.place, x.supplier, x.line, x.area, x.pence, x.day) from (values
  ('house', 'Dale Foods', 'stock_food', 'food_drink', 624035, '2026-11-13'::date), ('house', 'Dale Foods', 'stock_food', 'food_drink', 500000, '2026-11-27'),
  ('house', 'North Cellars', 'stock_drink', 'food_drink', 310590, '2026-11-20'), ('house', 'Room Supplies', 'guest_supplies', 'rooms', 126000, '2026-11-06'),
  ('house', 'Booking site', 'commissions', 'rooms', 970200, '2026-11-30'), ('house', 'Card payments', 'card_fees', 'food_drink', 198045, '2026-11-30'),
  ('house', 'Boiler repair', 'repairs', 'shared', 131540, '2026-11-18'), ('house', 'Power and gas', 'energy', 'shared', 548020, '2026-11-30'),
  ('kitchen', 'Dale Foods', 'stock_food', 'food_drink', 1485000, '2026-11-24'), ('kitchen', 'North Cellars', 'stock_drink', 'food_drink', 445500, '2026-11-24'),
  ('kitchen', 'Card payments', 'card_fees', 'food_drink', 71280, '2026-11-30'), ('kitchen', 'Power and gas', 'energy', 'shared', 169000, '2026-11-30')) x(place, supplier, line, area, pence, day) \g /dev/null

-- An approved budget of 2026 for each property and for the business ---------------------------------------------------------------
create function pg_temp.months(p integer) returns jsonb language sql as $$ select jsonb_agg(p) from generate_series(1, 12) $$;
do $budgets$
declare
  o constant uuid := pg_temp.id('org');
  b uuid; p record;
begin
  for p in select * from (values ('house', 1), ('kitchen', 2), ('business', 3)) v(place, n) order by n loop
    b := public.fin_start_budget(o, jsonb_build_object('location_id', case when p.place <> 'business' then pg_temp.id(p.place) end, 'year', 2026,
      'name', 'Budget 2026', 'from', case when p.place = 'business' then 'properties' else 'empty' end));
    perform public.fin_save_budget_lines(o, b, (select jsonb_agg(jsonb_build_object('area', v.area, 'line', v.line, 'seen',
        (select max(l.revision) from private.fin_budget_lines l where l.budget_id = b and l.area = v.area and l.line = v.line)) || case
        when v.line = 'sales_rooms' then jsonb_build_object('how', 'drivers', 'drivers', jsonb_build_object(
          'rooms_available', pg_temp.months(40), 'rooms_sold_bp', pg_temp.months(6800), 'room_rate', pg_temp.months(10400)))
        when v.line = 'sales_food_drink' then jsonb_build_object('how', 'drivers', 'drivers', jsonb_build_object(
          'covers', pg_temp.months(case p.place when 'house' then 1450 else 2000 end), 'spend_per_head', pg_temp.months(3050)))
        else jsonb_build_object('how', 'typed', 'months', pg_temp.months(v.pence)) end)
      from (values
        ('house', 'rooms', 'sales_rooms', 0), ('house', 'food_drink', 'sales_food_drink', 0), ('house', 'events', 'sales_events', 600000),
        ('house', 'food_drink', 'stock_food', 1080000), ('house', 'food_drink', 'stock_drink', 300000),
        ('house', 'rooms', 'wages', 1800000), ('house', 'food_drink', 'wages', 1650000), ('house', 'shared', 'wages', 850000),
        ('house', 'rooms', 'employer_costs', 240000), ('house', 'food_drink', 'employer_costs', 220000), ('house', 'shared', 'employer_costs', 113000),
        ('house', 'rooms', 'laundry', 300000), ('house', 'rooms', 'guest_supplies', 120000), ('house', 'rooms', 'commissions', 930000), ('house', 'food_drink', 'card_fees', 195000),
        ('house', 'shared', 'marketing', 190000), ('house', 'shared', 'it', 62000), ('house', 'shared', 'cleaning', 84000), ('house', 'shared', 'repairs', 100000), ('house', 'shared', 'energy', 520000),
        ('house', 'shared', 'rent', 950000), ('house', 'shared', 'business_rates', 325000), ('house', 'shared', 'insurance', 98000),
        ('kitchen', 'food_drink', 'sales_food_drink', 0), ('kitchen', 'food_drink', 'stock_food', 1500000), ('kitchen', 'food_drink', 'stock_drink', 460000),
        ('kitchen', 'food_drink', 'wages', 2200000), ('kitchen', 'food_drink', 'employer_costs', 290000), ('kitchen', 'food_drink', 'card_fees', 75000),
        ('kitchen', 'shared', 'marketing', 31000), ('kitchen', 'shared', 'energy', 165000), ('kitchen', 'shared', 'rent', 520000), ('kitchen', 'shared', 'business_rates', 148000), ('kitchen', 'shared', 'insurance', 41000),
        ('business', 'shared', 'professional_fees', 240000), ('business', 'shared', 'depreciation', 625000), ('business', 'shared', 'interest_paid', 190000), ('business', 'shared', 'tax', 400000)
      ) v(place, area, line, pence) where v.place = p.place));
    -- types of sales and costs that this place does not have
    delete from private.fin_budget_lines l where l.budget_id = b and l.amount_pence is null;
    perform public.fin_move_budget(o, b, 'sent', null, false, (select f.revision from private.fin_budgets f where f.id = b));
    perform public.fin_move_budget(o, b, 'approved', null, true, (select f.revision from private.fin_budgets f where f.id = b));
  end loop;
end;
$budgets$;

-- The check against the sheet -----------------------------------------------------------------------------------------------------
do $check$
declare
  o constant uuid := pg_temp.id('org');
  j constant jsonb := current_setting('taventra.sheet')::jsonb;
  v text; down bigint; up bigint; r record;
begin
  perform pg_temp.sign_in('owner');
  create temporary table was on commit drop as
    select coalesce(e.k, 'business') as place, p.area, p.line, p.amount_pence, p.status, l.section
    from public.fin_profit_and_loss(o, null, '2026-11-01', '2026-11-01') p left join ex e on e.id = p.location_id and e.k <> 'org' join private.fin_lines l on l.key = p.line;
  select string_agg(format('%s %s %s: sheet %s, Taventra Hub %s', coalesce(s.place, w.place), coalesce(s.area, w.area), coalesce(s.line, w.line), s.pence, coalesce(w.amount_pence::text, w.status)), '; ')
    into v from (select x ->> 0 as place, x ->> 1 as area, x ->> 2 as line, (x ->> 3)::bigint as pence from jsonb_array_elements(j -> 'rows') x) s
    full join was w on w.place = s.place and w.area = s.area and w.line = s.line where s.pence is distinct from w.amount_pence or w.status is null;
  if v is not null then raise exception 'finance example: %', v; end if;
  -- from the sales down, and from the net profit up
  select sum(case when section = 'sales' then amount_pence else -amount_pence end) into down from was where section in ('sales', 'stock', 'wages', 'direct', 'shared', 'property');
  select (j #>> '{figures,business,netProfit}')::bigint + sum(amount_pence) into up from was where section = 'below';
  if down <> up or down <> (j #>> '{figures,business,ebitda}')::bigint then raise exception 'finance example: EBITDA is % from the sales down and % from the net profit up', down, up; end if;
  for r in select c.*, e.k, j -> 'counts' -> e.k as s from public.fin_key_counts(o, null, '2026-11-01') c join ex e on e.id = c.location_id loop
    if r.covers <> (r.s ->> 'covers')::bigint or r.covers_missing <> 0 or r.minutes <> (r.s ->> 'hours')::bigint * 60 or r.rooms_sold is distinct from (r.s ->> 'roomsSold')::bigint
       or r.rooms_available is distinct from (r.s ->> 'roomsToSell')::integer * 30 or coalesce(r.rooms_missing, 0) <> 0 then raise exception 'finance example: the counts of % are %', r.k, to_jsonb(r); end if;
  end loop;
end;
$check$;
commit;
select 'finance example: November 2026 is the same as the sheet to the penny, from the sales down and from the net profit up';
