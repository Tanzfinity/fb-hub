-- Taventra Hub · Finance Part 2, 8/9: the low-cash warning.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 8.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE CASH ALERTS TESTS PASSED (6/7)". Local database only.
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
      r := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, '{"supplier_name": "Acme", "area": "shared", "line": "marketing", "net_pence": 100000, "vat_pence": 20000}'::jsonb || p));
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


  execute format($f$create function pg_temp.told(p_kind text) returns text language sql as $b$
    select coalesce(string_agg(case n.recipient_id when %L then 'owner' when %L then 'manager' else 'other' end || ' ' || case when p_kind = 'cash_low' then substring(n.body from '^[^.]*') else n.title end, '; ' order by n.created_at, n.title), '') from public.notifications n where n.organisation_id = %L and n.kind = 'finance.' || p_kind $b$ $f$, uo, ug, org);

  -- at night nobody is signed in
  execute 'create function pg_temp.night() returns void language plpgsql as $b$ begin perform set_config(''request.jwt.claims'', '''', true); perform private.fin_cash_check(); end $b$';
  update public.memberships q set status = 'suspended' where q.organisation_id = org and q.user_id = uc;
  -- W1 one notification for a week, and then none; an earlier week is news, a later one is not
  v := ''; perform pg_temp.start(today, 1000000);
  r := pg_temp.set(uo, org, co, '{"lowest_pence": 600000}'); if r <> '' then v := v || r; end if;
  perform pg_temp.night(); if pg_temp.told('cash_low') <> '' then v := v || ' nothing is low: ' || pg_temp.told('cash_low'); end if;
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-02-10", "repeats": "once", "amount_pence": 500000}'); if r like 'ERR%' then v := v || r; end if;
  perform pg_temp.night(), pg_temp.night(); perform pg_temp.night();
  if pg_temp.told('cash_low') <> 'owner Cash may go below your minimum in the week of 08/02/2027' then v := v || ' first: ' || pg_temp.told('cash_low'); end if;
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-01-20", "repeats": "once", "amount_pence": 450000}'); p := r::uuid;
  perform pg_temp.night(); perform pg_temp.night();
  if pg_temp.told('cash_low') not like '%08/02/2027; owner Cash may go below your minimum in the week of 18/01/2027' then v := v || ' earlier: ' || pg_temp.told('cash_low'); end if;
  r := pg_temp.as_user(uo, format('select public.fin_end_cash_plan(%L, %L)', org, p)); perform pg_temp.night();
  select count(*) into n from public.notifications q where q.organisation_id = org and q.kind = 'finance.cash_low'; if n <> 2 then v := v || ' told again ' || n; end if;
  -- the title shows on a locked phone
  if exists (select 1 from public.notifications q where q.organisation_id = org and q.kind = 'finance.cash_low' and q.title <> 'Look at your cash flow') then v := v || ' the title says it'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W1' || v); end if;

  -- W2 only people who may open it: the manager has the whole business without pay, and the cash permission is not enough
  v := '';
  if exists (select 1 from public.notifications q where q.organisation_id = org and q.recipient_id <> uo and q.kind like 'finance.cash%') then v := v || ' somebody else was told'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, kk from public.memberships m cross join unnest(array['finance.cash', 'locations.access_all']) kk where m.organisation_id = org and m.user_id = ug on conflict do nothing;
  if exists (select 1 from private.fin_cash_people(org) y(who) where y.who = ug) then v := v || ' without pay'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, m.role_id, 'pay.manage' from public.memberships m where m.organisation_id = org and m.user_id = ug on conflict do nothing;
  if not exists (select 1 from private.fin_cash_people(org) y(who) where y.who = ug) then v := v || ' with everything'; end if;
  delete from public.role_permissions q using public.memberships m where m.organisation_id = org and m.user_id = ug and q.role_id = m.role_id and q.permission_key in ('finance.cash', 'pay.manage');
  if v = '' then passed := passed + 1; else fails := fails || ('W2' || v); end if;

  -- W3 an old balance: asked once a week, and there is no forecast of it after two
  v := ''; delete from public.notifications q where q.organisation_id = org; update private.fin_cash_alerts q set told = '{}', low_week = null where q.organisation_id = org;
  perform set_config('test.today', '2027-01-11', true); perform pg_temp.night(); if pg_temp.told('cash_balance') <> '' then v := v || ' a week old is new enough'; end if;
  perform set_config('test.today', '2027-01-12', true); perform pg_temp.night(); perform pg_temp.night();
  if pg_temp.told('cash_balance') <> 'owner Enter your bank balance' then v := v || ' asked: ' || pg_temp.told('cash_balance'); end if;
  delete from public.notifications q where q.organisation_id = org; update private.fin_cash_alerts q set told = '{}', low_week = null where q.organisation_id = org;
  perform set_config('test.today', '2027-01-19', true); perform pg_temp.night(); if pg_temp.told('cash_balance') <> 'owner Enter your bank balance' or pg_temp.told('cash_low') <> '' then v := v || ' two weeks: ' || pg_temp.told('cash_balance') || pg_temp.told('cash_low'); end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('W3' || v); end if;

  -- W4 Finance off: nothing
  v := ''; delete from public.notifications q where q.organisation_id = org; update private.fin_cash_alerts q set told = '{}', low_week = null, asked_on = null where q.organisation_id = org;
  update public.organisation_modules q set disabled_at = now() where q.organisation_id = org and q.module_key = 'finance'; perform pg_temp.night();
  if exists (select 1 from public.notifications q where q.organisation_id = org) then v := v || ' told'; end if;
  update public.organisation_modules q set disabled_at = null where q.organisation_id = org and q.module_key = 'finance';
  if v = '' then passed := passed + 1; else fails := fails || ('W4' || v); end if;

  -- W5 no amount in the text; without a minimum it is zero, and the overdraft counts
  v := ''; perform pg_temp.night();
  if not exists (select 1 from public.notifications q where q.organisation_id = org) or exists (select 1 from public.notifications q where q.organisation_id = org and (q.title || q.body) ~ '£|[0-9],?[0-9]{3}(\D|$)' and (q.title || q.body) !~ '^[^£]*[0-9]{2}/[0-9]{2}/20[0-9]{2}[^£0-9]*$') then v := v || ' an amount'; end if;
  update private.fin_cash_settings q set lowest_pence = null where q.company_id = co; if private.fin_cash_low_week(org, co) is not null then v := v || ' above zero'; end if;
  update private.fin_cash_plans q set amount_pence = 1000001 where q.company_id = co and q.ended_at is null; if private.fin_cash_low_week(org, co) is distinct from '2027-02-08' then v := v || ' below zero'; end if;
  update private.fin_bank_accounts q set overdraft_pence = 1 where q.company_id = co; if private.fin_cash_low_week(org, co) is not null then v := v || ' the overdraft'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W5' || v); end if;

  -- W6 guests' money is not the business's: a deposit makes the week low until the event
  v := ''; update private.fin_cash_settings q set lowest_pence = 900000 where q.company_id = co; delete from private.fin_company_tips q where q.company_id = co; delete from private.fin_cash_plans q where q.organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'events', 'manual'); insert into public.organisation_modules (organisation_id, module_key) values (org, 'events');
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests, confirmed_at) values (org, loc, 'Wedding', 'wedding', 'confirmed', '2027-01-15 14:00+00', '2027-01-15 23:00+00', 80, now()) returning id into ev;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'deposit', 1, 'T-1', '{}', 100001, '2026-12-01', '2026-12-15') returning id into inv;
  insert into public.ev_invoice_payments (organisation_id, invoice_id, amount_pence, paid_on, method) values (org, inv, 100001, '2026-12-15', 'bank');
  if private.fin_cash_low_week(org, co) is distinct from '2027-01-04' then v := v || ' ' || coalesce(private.fin_cash_low_week(org, co)::text, 'not low'); end if;
  -- a day inside the week counts, though the week ends well
  update private.fin_cash_settings q set lowest_pence = 500000 where q.company_id = co; if private.fin_cash_low_week(org, co) is not null then v := v || ' low already'; end if;
  perform pg_temp.plan(uo, org, co, '{"first_on": "2027-01-19", "repeats": "once", "amount_pence": 700000}'), pg_temp.plan(uo, org, co, '{"first_on": "2027-01-21", "repeats": "once", "kind": "new_money", "money_in": true, "amount_pence": 700000}');
  if private.fin_cash_low_week(org, co) is distinct from '2027-01-18' then v := v || ' a day inside the week'; end if;
  delete from private.fin_cash_plans q where q.organisation_id = org;
  update private.fin_cash_settings q set lowest_pence = 899999 where q.company_id = co; if private.fin_cash_low_week(org, co) is not null then v := v || ' exactly the minimum is not below it'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W6' || v); end if;

  -- W7 a day that has passed is not a warning: £10,000 on Monday, £9,000 out on Tuesday, £50,000 in on Wednesday
  v := ''; delete from private.fin_cash_plans q where q.organisation_id = org; delete from public.ev_invoice_payments q where q.organisation_id = org; delete from public.ev_invoices q where q.organisation_id = org; delete from public.ev_events q where q.organisation_id = org;
  perform pg_temp.start(today, 1000000); update private.fin_cash_settings q set lowest_pence = 500000 where q.company_id = co;
  r := pg_temp.plan(uo, org, co, '{"first_on": "2027-01-05", "repeats": "once", "amount_pence": 900000}'); r := pg_temp.plan(uo, org, co, '{"first_on": "2027-01-06", "kind": "new_money", "money_in": true, "repeats": "once", "amount_pence": 5000000}');
  perform set_config('test.today', '2027-01-05', true); if private.fin_cash_low_week(org, co) is distinct from '2027-01-04' then v := v || ' on Tuesday'; end if;
  perform set_config('test.today', '2027-01-08', true); if private.fin_cash_low_week(org, co) is not null then v := v || ' on Friday'; end if;
  perform set_config('test.today', '2027-01-04', true);
  if v = '' then passed := passed + 1; else fails := fails || ('W7' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'FINANCE CASH ALERTS TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE CASH ALERTS TESTS PASSED (%/7)', passed;
end $t$;
