-- Taventra Hub · Finance Part 2, 7/9: the 13 weeks.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 7.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE CASH FLOW TESTS PASSED (24/30)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; j jsonb; m date; today date; b uuid; c uuid; p uuid; co uuid; co2 uuid; ev uuid; inv uuid; a1 uuid; a2 uuid; x uuid; w uuid; other uuid;
  v text; r text; k text; n bigint; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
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
  $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, uc, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, r.id from public.roles r where r.organisation_id = org and r.key = 'general_manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, x.id, loc from public.memberships x where x.organisation_id = org and x.user_id = ug;
  insert into public.memberships (organisation_id, user_id, role_id) select org, uc, r.id from public.roles r where r.organisation_id = org and r.key = 'admin';
  -- the worked example has fixed days: today is Monday 04/01/2027 inside this transaction only
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, current_date) $b$;
  perform set_config('test.today', '2027-01-04', true);
  today := private.org_today(org);
  insert into public.bank_holidays (organisation_id, holiday_on, name) select org, d::date, 'Bank holiday' from unnest(array['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29']) d on conflict do nothing;
  perform private.fin_ensure_company(org); perform private.fin_ensure_company(org_b);
  select q.id into co from private.fin_companies q where q.organisation_id = org;
  insert into private.fin_companies (organisation_id, name) values (org, 'Second Ltd') returning id into co2;
  execute $f$
    create function pg_temp.setup(p_uid uuid, p_org uuid, p_co uuid) returns jsonb language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_cash_setup(%L, %L)', p_org, p_co));
    begin return case when r like 'ERR:%' then jsonb_build_object('error', r) else r::jsonb end; end $b$;
    create function pg_temp.set(p_uid uuid, p_org uuid, p_co uuid, p jsonb) returns text language sql as $b$ select pg_temp.as_user(p_uid, format('select public.fin_save_cash_settings(%L, %L, %L)', p_org, p_co, p)) $b$;
    create function pg_temp.acc(p_uid uuid, p_org uuid, p_co uuid, p_name text, p_over bigint default 0) returns text language sql as $b$ select pg_temp.as_user(p_uid, format('select public.fin_save_bank_account(%L, %L, null, %L, %L)', p_org, p_co, p_name, p_over)) $b$;
    create function pg_temp.bal(p_uid uuid, p_org uuid, p_co uuid, p_day date, p jsonb) returns text language sql as $b$ select pg_temp.as_user(p_uid, format('select public.fin_save_balances(%L, %L, %L, %L, true)', p_org, p_co, p_day, p)) $b$;
    create function pg_temp.plan(p_uid uuid, p_org uuid, p_co uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_cash_plan(%L, %L, %L)', p_org, p_co, '{"name": "Bank loan", "kind": "loan", "money_in": false, "amount_pence": 250000, "repeats": "month"}'::jsonb || p)) $b$;
  $f$;


  execute $f$
    create function pg_temp.flow(p_uid uuid, p_org uuid, p_co uuid) returns jsonb language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, format('select public.fin_cash_flow(%L, %L)', p_org, p_co));
    begin return case when r like 'ERR:%' or r = '' then jsonb_build_object('error', r) else r::jsonb end; end $b$;
    -- one part of the forecast: day amount, day amount
    create function pg_temp.part(p jsonb, p_part text, p_kind text default null) returns text language sql as $b$
      select coalesce(string_agg(to_char((m ->> 'on_day')::date, 'DD/MM') || ' ' || (m ->> 'pence'), ', ' order by m ->> 'on_day', (m ->> 'pence')::bigint), '')
      from jsonb_array_elements(p -> 'moves') m where m ->> 'part' = p_part and m ->> 'state' <> 'left' and (p_kind is null or m ->> 'source_kind' = p_kind) $b$;
    create function pg_temp.gap(p jsonb, p_gap text) returns boolean language sql as $b$ select exists (select 1 from jsonb_array_elements(p -> 'gaps') g where g ->> 'gap' = p_gap) $b$;
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb) returns uuid language plpgsql as $b$
    declare r text;
    begin
      r := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, '{"supplier_name": "Acme", "area": "shared", "line": "marketing", "net_pence": 100000, "vat_pence": 20000, "same_ok": true}'::jsonb || p));
      if r like 'ERR:%' then raise exception 'bill: %', r; end if;
      return r::uuid;
    end $b$;
    create function pg_temp.pay(p_uid uuid, p_org uuid, p_on date, p_id uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_pay_bills(%L, %L, %L, %L, %L)', p_org, p_on, 'bank', 'BACS 1',
        jsonb_build_array(jsonb_build_object('bill_id', p_id, 'amount_pence', p_pence, 'seen', (select u.updated_at::text from private.fin_bills u where u.id = p_id))))) $b$;
    create function pg_temp.budget(p_org uuid, p_loc uuid, p_month date, p_area text, p_line text, p_pence bigint) returns void language plpgsql as $b$
    declare i uuid := private.fin_budget_of(p_org, p_loc, p_month);
    begin
      if i is null then
        insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at)
        values (p_org, p_loc, date_trunc('year', p_month)::date, 'Year', 1, 'approved', 'empty', now()) returning id into i;
      end if;
      insert into private.fin_budget_lines (budget_id, month, area, line, how, base_pence, amount_pence) values (i, p_month, p_area, p_line, 'typed', p_pence, p_pence);
    end $b$;
    create function pg_temp.clear(p_org uuid) returns void language sql as $b$
      delete from private.fin_budgets q where q.organisation_id = p_org;
      delete from private.fin_bills q where q.organisation_id = p_org;
      delete from private.fin_regular_costs q where q.organisation_id = p_org;
      delete from private.fin_cash_plans q where q.organisation_id = p_org;
      delete from private.fin_purchases q where q.organisation_id = p_org;
      delete from private.fin_cash_ticks q where q.organisation_id = p_org;
      delete from private.fin_bank_balances q using private.fin_bank_accounts a where a.id = q.account_id and a.organisation_id = p_org;
      delete from private.fin_cash_settings q where q.organisation_id = p_org;
      select private.fin_mark_stale(p_org, true, null, '2026-01-01', null) $b$;
  $f$;
  update private.fin_companies q set archived_at = now() where q.id = co2;
  insert into private.fin_settings (organisation_id, payments_from) values (org, '2026-10-01') on conflict (organisation_id) do update set payments_from = '2026-10-01';
  a1 := pg_temp.acc(uo, org, co, 'Main account', 0)::uuid;
  execute format($f$create function pg_temp.start(p_day date, p_pence bigint, p_has boolean default true) returns void language sql as $b$
    insert into private.fin_bank_balances (account_id, on_day, amount_pence, has_day) values (%L, p_day, p_pence, p_has) $b$ $f$, a1);

  -- K1a nothing set up: a forecast needs a balance, and what is not known is named
  v := '';
  j := pg_temp.flow(uo, org, co);
  if j ->> 'balance' is not null or not pg_temp.gap(j, 'balance') or not pg_temp.gap(j, 'sales') or not pg_temp.gap(j, 'vat') or not pg_temp.gap(j, 'pay_day') or not pg_temp.gap(j, 'lowest') then v := v || ' ' || (j -> 'gaps')::text || coalesce(j ->> 'error', ''); end if;
  if j -> 'moves' <> '[]' then v := v || ' made up ' || (j -> 'moves')::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K1a' || v); end if;

  -- K1b sales of the budget: shared over the days of the month, with VAT, two days later; a weekend waits for Monday. Budgeted event sales are never added
  v := ''; perform pg_temp.start(today, 8400000);
  r := pg_temp.set(uo, org, co, '{"sales_from": "budget", "sales_vat_bp": {"sales_food_drink": 2000, "sales_rooms": 2000, "sales_other": 0}}'); if r <> '' then v := v || r; end if;
  perform pg_temp.budget(org, loc, '2027-01-01', 'food_drink', 'sales_food_drink', 310000), pg_temp.budget(org, loc, '2027-02-01', 'rooms', 'sales_rooms', 280000), pg_temp.budget(org, loc, '2027-01-01', 'events', 'sales_events', 999999);
  j := pg_temp.flow(uo, org, co);
  -- 03/01 arrives on 05/01 at 12000; 07, 08 and 09/01 arrive on Monday 11/01
  r := pg_temp.part(j, 'sales_food_drink'); if r !~ '^05/01 12000, 06/01 12000, 07/01 12000, 08/01 12000, 11/01 36000, 12/01 12000' then v := v || ' food ' || r; end if;
  if (select sum((mv ->> 'pence')::bigint) from jsonb_array_elements(j -> 'moves') mv where mv ->> 'part' = 'sales_rooms') <> 336000 then v := v || ' rooms ' || pg_temp.part(j, 'sales_rooms'); end if;
  if j::text like '%sales_events%' then v := v || ' budgeted events'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K1b' || v); end if;

  -- K1c plans, orders and approved purchases; money out moves before a weekend, money in after it
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 8400000);
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-01-31"}'); if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-01-31", "kind": "new_money", "money_in": true, "repeats": "once", "amount_pence": 700}'); if r like 'ERR%' then v := v || r; end if;
  insert into private.fin_purchases (organisation_id, location_id, name, kind, planned_month, cost_pence, vat_pence, stage, approved_pence, authors) values
    (org, loc, 'Chairs', 'growth', '2027-02-01', 100000, 20000, 'approved', 100000, array[uo]), (org, loc, 'Not approved', 'growth', '2027-02-01', 555, 0, 'asked', null, array[uo]);
  j := pg_temp.flow(uo, org, co);
  r := pg_temp.part(j, 'loans'); if r <> '29/01 -250000, 26/02 -250000, 31/03 -250000' then v := v || ' loan ' || r; end if;
  r := pg_temp.part(j, 'owner'); if r <> '01/02 700' then v := v || ' new money ' || r; end if;
  r := pg_temp.part(j, 'purchases'); if r <> '01/02 -120000' then v := v || ' purchase ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K1c' || v); end if;

  -- K2 the VAT of October to December: £2,000 on sales less £600 on bills, on the working day before 07/02; by Direct Debit three working days after it
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 8400000);
  r := pg_temp.set(uo, org, co, '{"sales_from": "budget", "vat_scheme": "standard", "vat_quarter": 3, "vat_paid_by": "transfer"}'); if r <> '' then v := v || r; end if;
  perform pg_temp.budget(org, loc, '2026-11-01', 'rooms', 'sales_rooms', 1000000);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 300000, 'vat_pence', 60000, 'bill_date', '2026-11-10', 'due_date', '2026-12-01')); r := pg_temp.pay(uo, org, '2026-12-01', b, 360000); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '05/02 -140000' then v := v || ' transfer ' || r; end if;
  r := pg_temp.set(uo, org, co, '{"vat_paid_by": "direct_debit"}'); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '10/02 -140000' then v := v || ' direct debit ' || r; end if;
  r := pg_temp.set(uo, org, co, '{"vat_scheme": "cash", "vat_quarter": 3}'); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '10/02 -140000' then v := v || ' by payments ' || r; end if;
  -- the return itself takes the place of the estimate; money back is said and not added
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-02-05", "kind": "vat_return", "repeats": "once", "amount_pence": 123400, "vat_period": "2026-12-01"}'); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '05/02 -123400' then v := v || ' return ' || r; end if;
  delete from private.fin_cash_plans q where q.organisation_id = org; delete from private.fin_budgets q where q.organisation_id = org;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '' or not pg_temp.gap(j, 'vat_back') then v := v || ' money back ' || r; end if;
  r := pg_temp.set(uo, org, co, '{"vat_scheme": "other"}'); j := pg_temp.flow(uo, org, co); if pg_temp.part(j, 'vat') <> '' or not pg_temp.gap(j, 'vat_other') then v := v || ' another scheme'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K2' || v); end if;

  -- K3 October's £30,000: £22,500 on 28/10 and £7,500 on 20/11, because 22/11/2026 is a Sunday; quarterly on 22/01
  v := ''; perform set_config('test.today', '2026-10-05', true); perform pg_temp.clear(org), pg_temp.start('2026-10-05', 8400000);
  r := pg_temp.set(uo, org, co, '{"pay_every": "month", "pay_day": 28, "hmrc_share_bp": 2500}'); if r <> '' then v := v || r; end if;
  perform pg_temp.budget(org, loc, '2026-10-01', 'shared', 'wages', 2700000), pg_temp.budget(org, loc, '2026-10-01', 'shared', 'employer_costs', 300000);
  j := pg_temp.flow(uo, org, co);
  if pg_temp.part(j, 'wages') !~ '^28/10 -2250000' then v := v || ' pay ' || pg_temp.part(j, 'wages'); end if;
  if pg_temp.part(j, 'hmrc') !~ '^20/11 -750000' then v := v || ' tax ' || pg_temp.part(j, 'hmrc'); end if;
  if j::text ~ 'employer_costs' then v := v || ' the parts of pay'; end if;
  -- K16 four times a year: the tax quarter to 05/01 is due on 22/01
  r := pg_temp.set(uo, org, co, '{"hmrc_every": "quarter"}'); if r <> '' then v := v || r; end if;
  perform set_config('test.today', '2026-11-02', true); perform pg_temp.start('2026-11-02', 100);
  j := pg_temp.flow(uo, org, co); if pg_temp.part(j, 'hmrc') !~ '^22/01 -750000' then v := v || ' quarter ' || pg_temp.part(j, 'hmrc'); end if;
  -- paid every two weeks: fourteen days of the month each time
  r := pg_temp.set(uo, org, co, '{"pay_every": "two_weeks", "pay_start": "2026-10-16", "hmrc_share_bp": null}'); if r <> '' then v := v || r; end if;
  perform set_config('test.today', '2026-10-05', true); delete from private.fin_bank_balances q where q.account_id = a1; perform pg_temp.start('2026-10-05', 100);
  -- the two days of October in the pay day of 02/10 are asked about, and the last day of October comes on 13/11; November has no wages yet, and that is said
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r <> '05/10 -193548, 16/10 -1354839, 30/10 -1354839, 13/11 -96774' or not pg_temp.gap(j, 'wages') then v := v || ' two weeks ' || r; end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K3' || v); end if;

  -- K4 the budget for food less the bills that came: only the rest is still expected, at the end of the month and 30 days
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 8400000);
  perform pg_temp.budget(org, loc, '2027-01-01', 'food_drink', 'stock_food', 400000);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 250000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'suppliers'); if r <> '20/01 -250000, 02/03 -150000' then v := v || ' rest ' || r; end if;
  c := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 180000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-21'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'suppliers'); if r <> '20/01 -250000, 21/01 -180000' then v := v || ' over the budget ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K4' || v); end if;

  -- K5 a part-paid bill counts what is left; a late one this week; a credit note is said, not added; a void one is gone (K8)
  v := '';
  r := pg_temp.pay(uo, org, today, b, 100000); if r like 'ERR%' then v := v || r; end if;
  update private.fin_bills q set due_date = '2026-12-20' where q.id = c;
  x := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 5000, 'vat_pence', 0, 'is_credit', true, 'bill_date', '2027-01-04'));
  w := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 6000, 'vat_pence', 0, 'bill_date', '2027-01-04'));
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, w, 'Typed twice')); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'suppliers') || pg_temp.part(j, 'overheads'); if r <> '04/01 -180000, 20/01 -150000' then v := v || ' ' || r; end if;
  if not pg_temp.gap(j, 'credits') then v := v || ' credit not named'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K5' || v); end if;

  -- K12 a bill paid after the balance is still money out, and it is gone with a new balance
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 500000, 'vat_pence', 0, 'bill_date', '2027-01-02', 'due_date', '2027-01-15'));
  perform set_config('test.today', '2027-01-06', true);
  r := pg_temp.pay(uo, org, '2027-01-06', b, 500000); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'overheads'); if r <> '06/01 -500000' then v := v || ' paid ' || r; end if;
  perform pg_temp.start('2027-01-06', 4500000); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'overheads'); if r <> '' then v := v || ' new balance ' || r; end if;
  perform pg_temp.start('2027-01-06', 5000000, false); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'overheads'); if r <> '06/01 -500000' then v := v || ' the balance was before it ' || r; end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K12' || v); end if;

  -- K13 rent that was due before the balance stays in this week until somebody says that it has left
  v := ''; perform pg_temp.clear(org), pg_temp.start('2026-12-28', 1), pg_temp.start(today, 5000000);
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Rent', 'line', 'rent', 'area', 'shared', 'net_pence', 750000, 'vat_pence', 150000, 'pay_day', 3, 'from_month', '2027-01-01'))); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'overheads'); if r !~ '^04/01 -900000, 03/02 -900000' then v := v || ' not asked ' || r; end if;
  select mv into j from jsonb_array_elements(j -> 'moves') mv where mv ->> 'state' = 'ask'; if j is null or j ->> 'due_on' <> '2026-12-31' then v := v || ' ask ' || coalesce(j::text, 'nothing'); end if;
  r := pg_temp.as_user(uo, format('select public.fin_tick_cash(%L, %L, %L, %L, true)', org, co, j ->> 'item_key', j ->> 'due_on')); if r <> '' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'overheads'); if r !~ '^03/02 -900000' then v := v || ' has left ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K13' || v); end if;

  -- K6 a wedding: the deposit is paid, the balance is invoiced, and the rest of the quote comes on the day. Nothing twice, and nothing of the budget
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'events', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org, 'events');
  perform pg_temp.budget(org, loc, '2027-02-01', 'events', 'sales_events', 5000000);
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at) values (org, loc, 'Smith wedding', 'wedding', 'confirmed', '2027-02-20 14:00+00', '2027-02-20 23:00+00', 80, now()) returning id into ev;
  insert into public.ev_event_details (event_id, organisation_id, quoted_total_pence) values (ev, org, 1200000) on conflict (event_id) do update set quoted_total_pence = 1200000;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'deposit', 1, 'T-1', '{"vat": {"net_pence": 250000}}', 300000, '2026-12-01', '2026-12-15') returning id into inv;
  insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values (org, inv, 300000, '2026-12-15', 'bank');
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'interim', 2, 'T-2', '{"vat": {"net_pence": 500000}}', 600000, '2027-01-02', '2027-01-30') returning id into inv;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '01/02 600000, 22/02 300000' then v := v || ' ' || r; end if;
  if (j -> 'deposits' -> 0 ->> 'pence')::bigint is distinct from 300000 or j -> 'deposits' -> 0 ->> 'event_day' <> '2027-02-20' then v := v || ' held ' || (j -> 'deposits')::text; end if;
  if j::text like '%Smith%' then v := v || ' the client''s name'; end if;
  -- the VAT of what is still to be invoiced: monthly returns, February's on 07/04 is after the 13 weeks, so the event is moved to January
  update public.ev_events q set starts_at = '2027-01-20 14:00+00', ends_at = '2027-01-20 23:00+00' where q.id = ev;
  r := pg_temp.set(uo, org, co, '{"vat_scheme": "standard", "vat_every": 1, "vat_quarter": null, "vat_paid_by": "transfer", "sales_vat_bp": {"sales_events": 2000}}'); if r <> '' then v := v || r; end if;
  -- invoiced in January £6,000 (£1,000 VAT) and £3,000 to come (£500)
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r !~ '05/03 -150000$' then v := v || ' its VAT ' || r; end if;
  update public.ev_events q set starts_at = '2027-02-20 14:00+00', ends_at = '2027-02-20 23:00+00' where q.id = ev; delete from private.fin_cash_settings q where q.organisation_id = org;
  -- late: only from the day that somebody expects it
  perform set_config('test.today', '2027-02-03', true); perform pg_temp.start('2027-02-03', 1);
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '22/02 300000' or not pg_temp.gap(j, 'late_invoices') then v := v || ' late ' || r; end if;
  if jsonb_array_length(j -> 'late') <> 1 or j -> 'late' -> 0 ->> 'number' <> 'T-2' or j -> 'late' -> 0 ->> 'pence' <> '600000' or j -> 'late' -> 0 ->> 'on_day' is not null then v := v || ' the late one ' || (j -> 'late')::text; end if;
  r := pg_temp.as_user(uo, format('select public.fin_expect_invoice(%L, %L, %L)', org, inv, '2027-02-10')); j := pg_temp.flow(uo, org, co); r := r || pg_temp.part(j, 'events'); if r <> '10/02 600000, 22/02 300000' then v := v || ' expected ' || r; end if;
  if j -> 'late' -> 0 ->> 'on_day' <> '2027-02-10' then v := v || ' its day'; end if;
  -- K8 cancelled: what was still to come is gone
  update public.ev_events q set status = 'cancelled', cancelled_at = now() where q.id = ev; j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '' then v := v || ' cancelled ' || r; end if;
  delete from public.ev_invoice_payments q where q.organisation_id = org; delete from public.ev_invoices q where q.organisation_id = org; delete from public.ev_events q where q.organisation_id = org;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K6' || v); end if;

  -- K7 a big purchase that is ordered, then billed, then paid is there once
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into private.fin_purchases (organisation_id, location_id, name, kind, planned_month, cost_pence, vat_pence, stage, approved_pence, authors) values (org, loc, 'Oven', 'upkeep', '2027-01-01', 1000000, 200000, 'ordered', 1000000, array[uo]) returning id into p;
  insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on) values (p, 'Acme', 1000000, 200000, '2026-12-20', '2027-01-22') returning id into x;
  insert into private.fin_purchases (organisation_id, location_id, name, kind, planned_month, cost_pence, vat_pence, stage, authors) values (org, loc, 'Seating', 'growth', '2027-01-01', 500000, null, 'asked', array[uo]);
  j := pg_temp.flow(uo, org, co); if j -> 'asked' -> 0 ->> 'name' <> 'Seating' or j -> 'asked' -> 0 ->> 'pence' <> '600000' or jsonb_array_length(j -> 'asked') <> 1 then v := v || ' asked ' || (j -> 'asked')::text; end if;
  r := pg_temp.part(j, 'purchases'); if r <> '22/01 -1200000' then v := v || ' ordered ' || r; end if;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 400000, 'vat_pence', 80000, 'is_capital', true, 'line', 'other_shared', 'bill_date', '2027-01-04', 'due_date', '2027-01-13'));
  r := pg_temp.as_user(uo, format('select public.fin_link_bill(%L, %L, %L, %L)', org, b, p, x)); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'purchases'); if r <> '13/01 -480000, 22/01 -720000' then v := v || ' billed ' || r; end if;
  perform set_config('test.today', '2027-01-13', true); r := pg_temp.pay(uo, org, '2027-01-13', b, 480000); if r like 'ERR%' then v := v || r; end if; perform pg_temp.start('2027-01-13', 1);
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'purchases'); if r <> '22/01 -720000' then v := v || ' paid ' || r; end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K7' || v); end if;

  -- K14 sales like last year's: December is busy, and January doesn't take that over
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  r := pg_temp.set(uo, org, co, '{"sales_from": "recent", "sales_vat_bp": {"sales_food_drink": 0}}'); if r <> '' then v := v || r; end if;
  -- last year £100 a day until 4 January and £40 after; this year everything is 10% more
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) select org, loc, d::date, 'food_drink', 'manual', case when d < '2026-01-05' then 10000 when d < '2026-11-01' then 4000 else 11000 end from generate_series('2025-11-01'::date, '2027-01-03'::date, interval '1 day') d;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'sales_food_drink'); if r !~ '^05/01 11000, 06/01 4400, 07/01 4400, 08/01 4400, 11/01 13200' then v := v || ' ' || left(r, 200); end if;
  delete from public.sales_records q where q.organisation_id = org and q.day < '2026-10-01';
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'sales_food_drink'); if r !~ '^05/01 11000, 06/01 11000' or not pg_temp.gap(j, 'no_last_year') then v := v || ' no last year ' || left(r, 200); end if;
  delete from public.sales_records q where q.organisation_id = org;
  j := pg_temp.flow(uo, org, co); if pg_temp.part(j, 'sales_food_drink') <> '' or not pg_temp.gap(j, 'sales') then v := v || ' nothing at all'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K14' || v); end if;

  -- K9 nobody without all three, and the refusal says nothing about pay; other businesses nothing at all
  v := '';
  foreach r in array array[pg_temp.flow(ug, org, co) ->> 'error', pg_temp.flow(ub, org, co) ->> 'error', pg_temp.as_user(uo, format('select public.fin_cash_flow(%L, %L)', org, co), 'aal1')] loop
    if r is null or r not like 'ERR:42501%' or r ~* 'pay|wage' then v := v || ' ' || coalesce(r, 'opened'); end if;
  end loop;
  r := pg_temp.flow(ub, org_b, co) ->> 'error'; if r is null or r not like 'ERR:22023%' then v := v || ' the company of another business ' || coalesce(r, 'opened'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K9' || v); end if;

  -- K10 two companies: the budget and the costs of the whole business are not guessed into one of them, but named
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  -- a bill from when there was one company
  b := pg_temp.bill(uo, org, jsonb_build_object('net_pence', 5000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  insert into private.fin_companies (organisation_id, name) values (org, 'Fourth Ltd') returning id into co2;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (loc, org, co), (loc2, org, co2) on conflict (location_id) do update set company_id = excluded.company_id;
  perform pg_temp.budget(org, null, '2027-01-01', 'business', 'marketing', 70000);
  update private.fin_bills q set company_id = null where q.id = b;
  w := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'net_pence', 7700, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  j := pg_temp.flow(uo, org, co); if pg_temp.part(j, 'overheads') <> '' or not pg_temp.gap(j, 'no_company') or not pg_temp.gap(j, 'whole_budget') then v := v || ' first ' || pg_temp.part(j, 'overheads') || (j -> 'gaps')::text; end if;
  j := pg_temp.flow(uo, org, co2); if pg_temp.part(j, 'overheads') <> '20/01 -7700' then v := v || ' second ' || pg_temp.part(j, 'overheads'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K10' || v); end if;

  -- K17 what was expected is kept with each balance, so the next one can be compared with it
  v := ''; perform pg_temp.clear(org); delete from private.fin_location_companies q where q.organisation_id = org; delete from private.fin_companies q where q.id = co2;
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 5000000))); if r <> '' then v := v || r; end if;
  delete from private.fin_cash_copies q where q.organisation_id = org;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 30000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-08'));
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 5000000))); if r <> '' then v := v || r; end if;
  perform set_config('test.today', '2027-01-11', true);
  r := pg_temp.bal(uo, org, co, '2027-01-11', jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 4900000))); if r <> '' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co) -> 'last'; if (j ->> 'expected')::bigint is distinct from 4970000 or (j ->> 'entered')::bigint is distinct from 4900000 or j ->> 'made_on' <> '2027-01-04' then v := v || ' ' || coalesce(j::text, 'nothing'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K17' || v); end if;

  -- K18 one small monthly wage cost doesn't take the place of the whole wage budget
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  r := pg_temp.set(uo, org, co, '{"pay_every": "month", "pay_day": 28}');
  perform pg_temp.budget(org, loc, g::date, 'shared', 'wages', 4000000), pg_temp.budget(org, loc2, g::date, 'shared', 'wages', 1000000) from generate_series('2027-01-01'::timestamp, '2027-03-01', '1 month') g;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Director', 'line', 'wages', 'area', 'shared', 'net_pence', 300000, 'from_month', '2027-01-01'))); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r <> '28/01 -5000000, 26/02 -5000000, 25/03 -5000000' then v := v || ' ' || r; end if;
  -- the payroll of the month itself, typed as a bill, is what counts
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'shared', 'net_pence', 4300000, 'vat_pence', 0, 'bill_date', '2027-01-04')); c := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'line', 'wages', 'area', 'shared', 'net_pence', 900000, 'vat_pence', 0, 'bill_date', '2027-01-04'));
  perform private.fin_ensure(org, null, '2027-01-01', '2027-01-04', null);
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r !~ '^28/01 -(5500000|5200000), 26/02 -5000000' then v := v || ' typed ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K18' || v); end if;

  -- K19 money in that was due before the balance is in it, unless somebody says no; and a question stays, whatever balances come after it
  v := ''; perform pg_temp.clear(org), pg_temp.start('2026-12-28', 1), pg_temp.start(today, 5000000);
  r := pg_temp.plan(uo, org, co, '{"first_on": "2026-12-30", "kind": "new_money", "money_in": true, "repeats": "once", "amount_pence": 2000000}');
  r := pg_temp.plan(uo, org, co, '{"first_on": "2026-12-30", "kind": "loan", "repeats": "once", "amount_pence": 900000}');
  j := pg_temp.flow(uo, org, co);
  if (select mv ->> 'state' from jsonb_array_elements(j -> 'moves') mv where mv ->> 'part' = 'owner') is distinct from 'unsure' then v := v || ' money in ' || pg_temp.part(j, 'owner'); end if;
  perform set_config('test.today', '2027-01-05', true); perform pg_temp.start('2027-01-05', 5000000);
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'loans'); if r <> '05/01 -900000' then v := v || ' forgotten ' || r; end if;
  select mv into j from jsonb_array_elements(j -> 'moves') mv where mv ->> 'part' = 'owner';
  r := pg_temp.as_user(uo, format('select public.fin_tick_cash(%L, %L, %L, %L, false)', org, co, j ->> 'item_key', j ->> 'due_on')); j := pg_temp.flow(uo, org, co);
  if (select mv ->> 'state' from jsonb_array_elements(j -> 'moves') mv where mv ->> 'part' = 'owner') is distinct from 'kept' then v := v || ' still to come ' || r || pg_temp.part(j, 'owner'); end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K19' || v); end if;

  -- K20 an event's final invoice is all that it owes; a credit note doesn't bring the quote back
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at) values (org, loc, 'Party', 'party', 'confirmed', '2027-01-20 14:00+00', '2027-01-20 23:00+00', 80, now()) returning id into ev;
  insert into public.ev_event_details (event_id, organisation_id, quoted_total_pence) values (ev, org, 1000000) on conflict (event_id) do update set quoted_total_pence = 1000000;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'final', 1, 'F-1', '{"vat": {"net_pence": 750000}}', 900000, '2027-01-02', '2027-01-15') returning id into inv;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '15/01 900000' then v := v || ' final ' || r; end if;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on, credits_id) values (org, loc, ev, 'credit', 2, 'F-2', '{"vat": {"net_pence": 83333}}', 100000, '2027-01-03', null, inv);
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '15/01 800000' then v := v || ' credited ' || r; end if;
  -- paid in cash after the balance: not in the bank yet, but the guests' money, as Money held says
  insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values (org, inv, 800000, '2027-01-05', 'cash');
  perform set_config('test.today', '2027-01-06', true); j := pg_temp.flow(uo, org, co); if j -> 'deposits' <> '[{"pence": 800000, "event_day": "2027-01-20"}]' then v := v || ' cash ' || (j -> 'deposits')::text; end if;
  delete from public.ev_invoice_payments q where q.organisation_id = org; delete from public.ev_invoices q where q.organisation_id = org;
  -- K21 an event that took place without an invoice for all of it is named
  perform set_config('test.today', '2027-01-20', true); perform pg_temp.start('2027-01-20', 1); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '20/01 1000000' or pg_temp.gap(j, 'not_invoiced') then v := v || ' on the day ' || r; end if;
  perform set_config('test.today', '2027-01-21', true); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events'); if r <> '' or not pg_temp.gap(j, 'not_invoiced') then v := v || ' the day after ' || r; end if;
  delete from public.ev_events q where q.organisation_id = org; perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K20' || v); end if;

  -- K22 a bill covers the budget of its line, whichever part of the business it is for; one of the whole business covers what is left of the properties
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  perform pg_temp.budget(org, loc, '2027-01-01', 'food_drink', 'stock_food', 400000), pg_temp.budget(org, loc2, '2027-01-01', 'food_drink', 'stock_food', 100000);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'area', 'events', 'line', 'stock_food', 'net_pence', 300000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'suppliers'); if r <> '20/01 -300000, 02/03 -200000' then v := v || ' another part ' || r; end if;
  b := pg_temp.bill(uo, org, jsonb_build_object('area', 'food_drink', 'line', 'stock_food', 'net_pence', 150000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'suppliers'); if r <> '20/01 -300000, 20/01 -150000, 02/03 -50000' then v := v || ' the whole business ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K22' || v); end if;

  -- K23 a purchase: a credit note takes off, and never puts back; a bill of the order's supplier is the order's, also when nobody linked it to the order
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into private.fin_purchases (organisation_id, location_id, name, kind, planned_month, cost_pence, vat_pence, stage, approved_pence, authors) values (org, loc, 'Oven', 'upkeep', '2027-01-01', 1000000, 200000, 'ordered', 1000000, array[uo]) returning id into p;
  insert into private.fin_purchase_orders (purchase_id, supplier_name, net_pence, vat_pence, ordered_on, pay_on) values (p, 'Acme', 1000000, 200000, '2026-12-20', '2027-01-22') returning id into x;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 1000000, 'vat_pence', 200000, 'is_capital', true, 'line', 'other_shared', 'bill_date', '2027-01-04', 'due_date', '2027-01-13'));
  r := pg_temp.as_user(uo, format('select public.fin_link_bill(%L, %L, %L, null)', org, b, p)); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'purchases'); if r <> '13/01 -1200000' then v := v || ' not linked to its order ' || r; end if;
  c := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 100000, 'vat_pence', 20000, 'is_credit', true, 'is_capital', true, 'line', 'other_shared', 'bill_date', '2027-01-04'));
  r := pg_temp.as_user(uo, format('select public.fin_link_bill(%L, %L, %L, %L)', org, c, p, x)); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'purchases'); if r <> '13/01 -1200000' then v := v || ' credited ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K23' || v); end if;

  -- K24 the VAT estimate: takings that are missing in a past month come from the budget; a return for any month of the quarter takes its place; by payments, a bill still to pay counts when it is paid
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  r := pg_temp.set(uo, org, co, '{"sales_from": "budget", "vat_scheme": "standard", "vat_quarter": 3, "vat_paid_by": "transfer"}'); if r <> '' then v := v || r; end if;
  perform pg_temp.budget(org, loc, '2026-12-01', 'rooms', 'sales_rooms', 5000000);
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 310000)', org, loc, 'sales_food_drink', '2026-12-01')); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '05/02 -1062000' then v := v || ' missing takings ' || r; end if;
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-02-05", "kind": "vat_return", "repeats": "once", "amount_pence": 1000000, "vat_period": "2026-11-01"}'); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '05/02 -1000000' then v := v || ' another month of the quarter ' || r; end if;
  perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  r := pg_temp.set(uo, org, co, '{"sales_from": "budget", "vat_scheme": "cash", "vat_every": 1, "vat_quarter": null, "vat_paid_by": "transfer"}'); if r <> '' then v := v || r; end if;
  perform pg_temp.budget(org, loc, '2027-01-01', 'rooms', 'sales_rooms', 5000000);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 1000000, 'vat_pence', 200000, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r !~ '05/03 -800000' then v := v || ' a bill still to pay ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K24' || v); end if;

  -- K25 a balance from before that day's payments: that day's card money is still to come, and the comparison is with the evening before
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000, false);
  r := pg_temp.set(uo, org, co, '{"sales_from": "budget", "sales_vat_bp": {"sales_rooms": 0}}');
  perform pg_temp.budget(org, loc, '2027-01-01', 'rooms', 'sales_rooms', 3100000), pg_temp.budget(org, loc, '2026-12-01', 'rooms', 'sales_rooms', 3100000);
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'sales_rooms'); if r !~ '^04/01 (300000|400000), 05/01 100000' then v := v || ' that day ' || left(r, 60); end if;
  perform pg_temp.clear(org); delete from private.fin_cash_copies q where q.organisation_id = org;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 3000000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-11'));
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 5000000)));
  perform set_config('test.today', '2027-01-11', true); perform pg_temp.start('2027-01-11', 5000000, false);
  j := pg_temp.flow(uo, org, co) -> 'last'; if (j ->> 'expected')::bigint is distinct from 5000000 then v := v || ' compared with ' || coalesce(j::text, 'nothing'); end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K25' || v); end if;

  -- K26 a month that was closed on uploaded accounts has bills that are still to be paid: its budget stays
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  perform pg_temp.budget(org, loc, '2026-12-01', 'food_drink', 'stock_food', 3000000);
  insert into private.fin_months (organisation_id, location_id, month, status, version, rows) values (org, loc, '2026-12-01', 'locked', 1, jsonb_build_array(jsonb_build_object('organisation_id', org, 'location_id', loc, 'month', '2026-12-01', 'area', 'food_drink', 'line', 'stock_food', 'amount_pence', 2900000, 'source', 'accounts', 'status', 'complete')));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'suppliers'); if r <> '29/01 -3000000' then v := v || ' ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('K26' || v); end if;

  -- K28 two companies: what a company pays for itself, without a property, is its own: wages, and a bill that covers the budget of its properties
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into private.fin_companies (organisation_id, name) values (org, 'Fourth Ltd') returning id into co2;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (loc, org, co), (loc2, org, co2) on conflict (location_id) do update set company_id = excluded.company_id;
  r := pg_temp.set(uo, org, co, '{"pay_every": "month", "pay_day": 28}');
  perform pg_temp.budget(org, loc, g::date, 'shared', 'wages', 1000000), pg_temp.budget(org, loc, g::date, 'shared', 'marketing', 100000), pg_temp.budget(org, loc2, g::date, 'shared', 'wages', 1000000) from generate_series('2027-01-01'::timestamp, '2027-04-01', '1 month') g;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('company_id', co, 'name', 'Directors', 'line', 'wages', 'area', 'shared', 'net_pence', 800000, 'from_month', '2027-01-01'))); if r like 'ERR%' then v := v || r; end if;
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r <> '28/01 -1800000, 26/02 -1800000, 25/03 -1800000' then v := v || ' the directors ' || r; end if;
  b := pg_temp.bill(uo, org, jsonb_build_object('company_id', co, 'line', 'wages', 'net_pence', 200000, 'vat_pence', 0, 'bill_date', '2027-01-04'));
  b := pg_temp.bill(uo, org, jsonb_build_object('company_id', co, 'line', 'marketing', 'net_pence', 100000, 'vat_pence', 0, 'bill_date', '2027-01-04', 'due_date', '2027-01-20'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r <> '28/01 -1800000, 26/02 -1800000, 25/03 -1800000' then v := v || ' a wages bill ' || r; end if;
  r := pg_temp.part(j, 'overheads'); if r <> '20/01 -100000, 30/03 -100000' then v := v || ' its bill ' || r; end if;
  r := pg_temp.part(pg_temp.flow(uo, org, co2), 'wages'); if r !~ ' -1000000(,|$)' or r ~ '00000[1-9]|-[02-9]' then v := v || ' the other company ' || r; end if;
  delete from private.fin_regular_costs q where q.organisation_id = org; delete from private.fin_bills q where q.organisation_id = org;
  delete from private.fin_location_companies q where q.organisation_id = org; update private.fin_companies q set archived_at = now() where q.id = co2;
  if v = '' then passed := passed + 1; else fails := fails || ('K28' || v); end if;

  -- K29 a month where only a part of the payroll is typed: the rest comes from the budget, line by line and property by property
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  r := pg_temp.set(uo, org, co, '{"pay_every": "month", "pay_day": 28}');
  perform pg_temp.budget(org, loc, g::date, 'shared', 'wages', 4000000), pg_temp.budget(org, loc, g::date, 'shared', 'employer_costs', 500000), pg_temp.budget(org, loc2, g::date, 'shared', 'wages', 1000000) from generate_series('2027-01-01'::timestamp, '2027-03-01', '1 month') g;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'net_pence', 3900000, 'vat_pence', 0, 'bill_date', '2027-01-04'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r !~ '^28/01 -5400000, 26/02 -5500000' then v := v || ' ' || r; end if;
  -- the employer costs are typed too: nothing is added
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'employer_costs', 'net_pence', 400000, 'vat_pence', 0, 'bill_date', '2027-01-04'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'wages'); if r !~ '^28/01 -5300000, 26/02 -5500000' then v := v || ' both ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K29' || v); end if;

  -- K30 an event invoice that is due on a Saturday is expected on the Monday, also when it is looked at on the Sunday or the Monday; it is late after that
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at) values (org, loc, 'Wedding', 'wedding', 'confirmed', '2027-02-20 14:00+00', '2027-02-20 23:00+00', 80, now()) returning id into ev;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'final', 1, 'T-1', '{"vat": {"net_pence": 500000}}', 600000, '2027-01-02', '2027-01-30');
  foreach k in array array['2027-01-29', '2027-01-30', '2027-01-31', '2027-02-01'] loop
    perform set_config('test.today', k, true); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events');
    if r <> '01/02 600000' or j -> 'late' <> '[]' or pg_temp.gap(j, 'late_invoices') then v := v || ' ' || k || ' ' || r || ' ' || (j ->> 'late'); end if;
  end loop;
  perform set_config('test.today', '2027-02-02', true); j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'events');
  if r <> '' or j -> 'late' = '[]' or not pg_temp.gap(j, 'late_invoices') then v := v || ' late ' || r; end if;
  delete from public.ev_invoices q where q.organisation_id = org; delete from public.ev_events q where q.organisation_id = org; perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K30' || v); end if;

  -- K31 the VAT of budgeted costs is in the estimate, also when the supplier is paid after the 13 weeks. £620 of it is of December's food sales, from K24
  v := ''; perform set_config('test.today', '2027-01-11', true); perform pg_temp.clear(org), pg_temp.start('2027-01-11', 1000000);
  perform pg_temp.budget(org, loc, g::date, 'rooms', 'sales_rooms', 10000000), pg_temp.budget(org, loc, g::date, 'shared', 'marketing', 5000000) from unnest(array['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01']) g;
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 5000000, 'vat_pence', 1000000, 'bill_date', '2026-12-02', 'due_date', '2026-12-30')); r := pg_temp.pay(uo, org, '2026-12-30', b, 6000000);
  foreach n in array array[30, 45, 60] loop
    r := pg_temp.set(uo, org, co, jsonb_build_object('sales_from', 'budget', 'sales_vat_bp', '{"sales_rooms": 2000}'::jsonb, 'vat_scheme', 'standard', 'vat_every', 3, 'vat_quarter', 2, 'vat_paid_by', 'transfer', 'supplier_days', n)); if r <> '' then v := v || r; end if;
    j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r <> '07/04 -3062000' then v := v || ' ' || n || ' days ' || r; end if;
    if exists (select 1 from jsonb_array_elements(j -> 'moves') q where q ->> 'on_day' > '2027-04-11') then v := v || ' after the end'; end if;
  end loop;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('K31' || v); end if;

  -- K32 VAT by payments: a bill from before payments were recorded counts on the day it was due. And takings that nobody has entered for days are named
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  update private.fin_settings q set payments_from = '2027-01-01' where q.organisation_id = org;
  r := pg_temp.set(uo, org, co, '{"sales_from": "budget", "vat_scheme": "cash", "vat_every": 3, "vat_quarter": 3, "vat_paid_by": "transfer"}'); if r <> '' then v := v || r; end if;
  perform pg_temp.budget(org, loc, '2026-12-01', 'rooms', 'sales_rooms', 5000000);
  b := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 1000000, 'vat_pence', 200000, 'bill_date', '2026-12-01', 'due_date', '2026-12-21'));
  j := pg_temp.flow(uo, org, co); r := pg_temp.part(j, 'vat'); if r !~ '^05/02 -862000' then v := v || ' before payments ' || r; end if;
  perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  r := pg_temp.set(uo, org, co, '{"sales_from": "recent"}');
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) select org, loc, d::date, 'food_drink', 'manual', 10000 from generate_series('2026-10-01'::date, '2027-01-03'::date, interval '1 day') d;
  delete from public.sales_records q where q.organisation_id = org and q.day > '2026-12-31'; j := pg_temp.flow(uo, org, co); if pg_temp.gap(j, 'sales_old') then v := v || ' three days'; end if;
  delete from public.sales_records q where q.organisation_id = org and q.day > '2026-12-27'; j := pg_temp.flow(uo, org, co);
  if (select g ->> 'n' from jsonb_array_elements(j -> 'gaps') g where g ->> 'gap' = 'sales_old') is distinct from '7' then v := v || ' a week without takings ' || (j ->> 'gaps'); end if;
  delete from public.sales_records q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('K32' || v); end if;

  -- K33 the wages of one month, worked out by hand: monthly costs, bills, budgets, clocks, closed months and what is of the whole business
  v := ''; perform pg_temp.clear(org);
  execute $f$
    create function pg_temp.wages(p_org uuid, p_co uuid, p_month date) returns text language plpgsql as $b$ begin
      perform private.fin_ensure(p_org, null, '2026-09-01', private.org_today(p_org), null);
      return coalesce((select w.pence::text from private.fin_cash_wages(p_org, p_co, '2026-10-01', p_month) w where w.month = p_month), 'unknown'); end $b$;
    create function pg_temp.close(p_org uuid, p_month date) returns void language sql as $b$
      insert into private.fin_months (organisation_id, location_id, month, status, version, rows) select p_org, l.id, p_month, 'locked', 1, (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from private.fin_rows_of(p_org, l.id, p_month) q)
      from (select q.id from public.locations q where q.organisation_id = p_org union all select null) l $b$;
    create function pg_temp.pay_bill(p_uid uuid, p_org uuid, p_loc uuid, p_line text, p_pence bigint, p_day date) returns uuid language sql as $b$
      select pg_temp.bill(p_uid, p_org, jsonb_build_object('location_id', p_loc, 'line', p_line, 'net_pence', p_pence, 'vat_pence', 0, 'bill_date', p_day)) $b$;
    create function pg_temp.salary(p_uid uuid, p_org uuid, p_loc uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_regular_cost(%L, %L)', p_org, jsonb_build_object('location_id', p_loc, 'name', 'Directors', 'line', 'wages', 'area', 'shared', 'net_pence', p_pence, 'from_month', '2026-11-01'))) $b$;
  $f$;
  -- a month without a record, a budget or a month before it is unknown, never £0
  perform pg_temp.budget(org, loc, '2027-02-01', 'shared', 'wages', 1000000);
  r := pg_temp.wages(org, co, '2027-01-01'); if r <> 'unknown' then v := v || ' unknown ' || r; end if;
  -- one monthly salary doesn't put a finished month back to the month before it
  perform pg_temp.clear(org), pg_temp.salary(uo, org, null, 800000);
  perform pg_temp.pay_bill(uo, org, l.id, 'wages', 2500000, '2026-11-10'), pg_temp.pay_bill(uo, org, l.id, 'wages', 1500000, '2026-12-10') from unnest(array[loc, loc2]) l(id);
  r := pg_temp.wages(org, co, '2026-12-01'); if r <> '3800000' then v := v || ' a finished month ' || r; end if;
  r := pg_temp.wages(org, co, '2027-01-01'); if r <> '3800000' then v := v || ' the month after ' || r; end if;
  -- a closed month is what it says: no budget is added, and a bill of the business takes nothing off
  perform pg_temp.clear(org);
  perform pg_temp.budget(org, l.id, '2026-12-01', 'shared', 'wages', 1000000), pg_temp.budget(org, l.id, '2026-12-01', 'shared', 'employer_costs', 100000), pg_temp.pay_bill(uo, org, l.id, 'wages', 900000, '2026-12-10') from unnest(array[loc, loc2]) l(id);
  perform pg_temp.pay_bill(uo, org, null, 'employer_costs', 180000, '2026-12-10');
  r := pg_temp.wages(org, co, '2026-12-01'); if r <> '2000000' then v := v || ' still open ' || r; end if;
  perform pg_temp.close(org, '2026-12-01'); r := pg_temp.wages(org, co, '2026-12-01'); if r <> '1980000' then v := v || ' closed ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org; perform pg_temp.clear(org), pg_temp.salary(uo, org, loc, 800000), pg_temp.budget(org, loc, '2026-12-01', 'shared', 'wages', 1000000);
  r := pg_temp.wages(org, co, '2026-12-01'); if r <> '1000000' then v := v || ' monthly costs ' || r; end if;
  perform pg_temp.close(org, '2026-12-01'); r := pg_temp.wages(org, co, '2026-12-01'); if r <> '800000' then v := v || ' monthly costs closed ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org; perform pg_temp.clear(org);
  -- a bill of the whole business covers a budget, also of a property where something small is recorded
  perform pg_temp.budget(org, loc, '2027-01-01', 'shared', 'wages', 1000000), pg_temp.pay_bill(uo, org, null, 'wages', 700000, '2027-01-04');
  r := pg_temp.wages(org, co, '2027-01-01'); if r <> '1000000' then v := v || ' the business ' || r; end if;
  perform pg_temp.salary(uo, org, loc, 1); r := pg_temp.wages(org, co, '2027-01-01'); if r <> '1000000' then v := v || ' and a penny ' || r; end if;
  -- wages of the whole business: the properties have none of their own
  perform pg_temp.clear(org); insert into private.fin_not_used (organisation_id, location_id, line, state) select org, l, q, 'business_wide' from unnest(array[loc, loc2]) l, unnest(array['wages', 'employer_costs']) q;
  perform pg_temp.budget(org, l, '2026-12-01', 'shared', 'wages', 1000000) from unnest(array[loc, loc2]) l; perform pg_temp.pay_bill(uo, org, null, 'wages', 1600000, '2026-12-10');
  r := pg_temp.wages(org, co, '2026-12-01'); perform pg_temp.close(org, '2026-12-01'); r := pg_temp.wages(org, co, '2026-12-01'); if r <> '1600000' then v := v || ' business-wide ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org; delete from private.fin_not_used q where q.organisation_id = org; perform pg_temp.clear(org);
  -- nothing was spent on wages: nor on what the employer adds to them
  perform pg_temp.budget(org, loc, '2026-12-01', 'shared', 'wages', 1000000), pg_temp.budget(org, loc, '2026-12-01', 'shared', 'employer_costs', 100000);
  r := pg_temp.as_user(uo, format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, loc, 'wages', '2026-12-01')); if r like 'ERR%' then v := v || r; end if;
  r := pg_temp.wages(org, co, '2026-12-01'); if r <> '0' then v := v || ' nothing spent ' || r; end if;
  delete from private.fin_not_used q where q.organisation_id = org; perform pg_temp.clear(org);
  -- a payroll bill that was typed before the clock was used, and nobody has chosen between them: the larger one, whether the bill is of the property or of the business
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay'] loop
    insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', k, 'manual') on conflict do nothing;
    insert into public.organisation_modules (organisation_id, module_key) values (org, k) on conflict do nothing;
  end loop;
  w := gen_random_uuid(); insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values (w, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finp-' || sfx || '@example.test', now(), now(), now());
  insert into public.memberships (organisation_id, user_id, role_id) select org, w, q.id from public.roles q where q.organisation_id = org and q.key = 'team_member' returning id into x;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary) values (org, x, loc, true);
  insert into public.staff_profiles (membership_id, organisation_id, employment_type) values (x, org, 'full_time') on conflict (membership_id) do nothing;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, x, 'hourly', 2000, '2024-01-01');
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method) select org, loc, x, d + interval '9 hours', d + interval '17 hours', 'approved', 'manager' from generate_series('2026-12-01'::timestamptz, '2026-12-20', '1 day') d;
  perform private.fin_mark_stale(org, true, null, '2026-01-01', null);
  insert into private.fin_bills (organisation_id, location_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, vat_pence) values (org, loc, 'Payroll', '2026-12-10', '2026-12-01', '2026-12-01', 'wages', 'shared', 3900000, 0); perform private.fin_mark_stale(org, true, null, '2026-01-01', null); r := pg_temp.wages(org, co, '2026-12-01'); if r <> '3900000' then v := v || ' the clock and a bill ' || r; end if;
  perform pg_temp.clear(org); insert into private.fin_bills (organisation_id, location_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence, vat_pence) values (org, null, 'Payroll', '2026-12-10', '2026-12-01', '2026-12-01', 'wages', 'shared', 3900000, 0); perform private.fin_mark_stale(org, true, null, '2026-01-01', null); r := pg_temp.wages(org, co, '2026-12-01'); if r <> '3900000' then v := v || ' the clock and a bill of the business ' || r; end if;
  perform pg_temp.clear(org); delete from public.time_entries q where q.organisation_id = org; delete from public.organisation_modules q where q.organisation_id = org and q.module_key in ('staff', 'rota', 'time_attendance', 'hr_pay'); perform private.fin_mark_stale(org, true, null, '2026-01-01', null);
  if v = '' then passed := passed + 1; else fails := fails || ('K33' || v); end if;

  -- K27 two companies: a property without one, and its purchases, are named
  v := ''; perform pg_temp.clear(org), pg_temp.start(today, 5000000);
  insert into private.fin_companies (organisation_id, name) values (org, 'Third Ltd') returning id into co2;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (loc, org, co) on conflict (location_id) do update set company_id = excluded.company_id;
  j := pg_temp.flow(uo, org, co); if not pg_temp.gap(j, 'no_company') then v := v || ' the property'; end if;
  insert into private.fin_location_companies (location_id, organisation_id, company_id) values (loc2, org, co2) on conflict (location_id) do update set company_id = excluded.company_id;
  j := pg_temp.flow(uo, org, co); if pg_temp.gap(j, 'no_company') then v := v || ' named without a reason'; end if;
  insert into private.fin_purchases (organisation_id, name, kind, planned_month, cost_pence, stage, approved_pence, authors) values (org, 'Van', 'growth', '2027-02-01', 9000000, 'approved', 9000000, array[uo]);
  j := pg_temp.flow(uo, org, co); if not pg_temp.gap(j, 'no_company') then v := v || ' the purchase'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K27' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'FINANCE CASH FLOW TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE CASH FLOW TESTS PASSED (%/30)', passed;
end $t$;
