-- Taventra Hub · Finance Part 2, 6/9: setting up the cash flow.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 6.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE CASH SETUP TESTS PASSED (9/9)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; j jsonb; m date; today date; b uuid; c uuid; co uuid; co2 uuid; ev uuid; inv uuid; a1 uuid; a2 uuid; x uuid; w uuid; other uuid;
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
  today := private.org_today(org);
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

  -- B1 only somebody with the cash flow, the whole business and pay; with two-step sign-in
  v := '';
  a1 := pg_temp.acc(uo, org, co, 'Main account', 500000)::uuid;
  r := pg_temp.acc(uo, org, co, 'Main 20-45-12 1234 5678'); if r not like 'ERR:22023%number%' then v := v || ' an account number ' || r; end if;
  foreach r in array array[
    pg_temp.setup(ug, org, co) ->> 'error', pg_temp.set(ug, org, co, '{"card_days": 1}'), pg_temp.acc(ug, org, co, 'Mine'), pg_temp.bal(ug, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 1))),
    pg_temp.plan(ug, org, co, jsonb_build_object('first_on', today)), pg_temp.as_user(uo, format('select public.fin_cash_setup(%L, %L)', org, co), 'aal1')] loop
    if r not like 'ERR:42501%' or r is null then v := v || ' ' || coalesce(r, 'nothing'); end if;
  end loop;
  delete from public.role_permissions q using public.roles z where z.id = q.role_id and z.organisation_id = org and z.key = 'admin' and q.permission_key = 'pay.manage';
  r := pg_temp.setup(uc, org, co) ->> 'error'; if r is null or r not like 'ERR:42501%' then v := v || ' without pay ' || coalesce(r, 'opened'); end if;
  if r ~* 'pay|wage' then v := v || ' says why: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B1' || v); end if;

  -- B2 two companies of one business stay apart, and with two of them one has to be chosen
  v := '';
  a2 := pg_temp.acc(uo, org, co2, 'Second account')::uuid;
  j := pg_temp.setup(uo, org, co); if jsonb_array_length(j -> 'accounts') <> 1 or j -> 'accounts' -> 0 ->> 'id' <> a1::text or jsonb_array_length(j -> 'companies') <> 2 then v := v || ' first ' || j::text; end if;
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a2, 'amount_pence', 1))); if r not like 'ERR:22023%' then v := v || ' the other one''s account ' || r; end if;
  r := pg_temp.set(uo, org, co2, '{"lowest_pence": 100}'); if r <> '' then v := v || ' set ' || r; end if;
  if pg_temp.setup(uo, org, co) -> 'settings' ->> 'lowest_pence' is not null or pg_temp.setup(uo, org, co2) -> 'settings' ->> 'lowest_pence' <> '100' then v := v || ' mixed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B2' || v); end if;

  -- B3 balances: never of the future, all the accounts of one day together, the last one entered for a day counts, and nothing is changed
  v := '';
  r := pg_temp.bal(uo, org, co, today + 1, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 8400000))); if r not like 'ERR:22023%' then v := v || ' future ' || r; end if;
  r := pg_temp.bal(uo, org, co, today, '[]'); if r not like 'ERR:22023%' then v := v || ' none ' || r; end if;
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 8400000))); if r <> '' then v := v || ' save ' || r; end if;
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', -1200))); if r <> '' then v := v || ' again ' || r; end if;
  r := pg_temp.bal(uo, org, co, today - 5, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 777))); if r <> '' then v := v || ' an older day ' || r; end if;
  j := pg_temp.setup(uo, org, co) -> 'balance';
  if (j ->> 'pence')::bigint is distinct from -1200 or (j ->> 'on_day')::date is distinct from today then v := v || ' newest ' || j::text; end if;
  if (select count(*) from private.fin_bank_balances q where q.account_id = a1) <> 3 then v := v || ' rows'; end if;
  begin update private.fin_bank_balances q set amount_pence = 5 where q.account_id = a1; v := v || ' changed'; exception when others then if sqlstate <> '22023' then v := v || sqlerrm; end if; end;
  x := pg_temp.acc(uo, org, co, 'Savings')::uuid;
  j := pg_temp.setup(uo, org, co); if j ->> 'balance' is not null then v := v || ' half a balance ' || j::text; end if;
  r := pg_temp.bal(uo, org, co, today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 5))); if r not like 'ERR:22023%' then v := v || ' one of two ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_bank_account(%L, %L, %L, %L, 0, true)', org, co, x, 'Savings')); if r <> x::text then v := v || ' close ' || r; end if;
  if (pg_temp.setup(uo, org, co) -> 'balance' ->> 'pence')::bigint is distinct from -1200 then v := v || ' after closing one'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B3' || v); end if;

  -- B4 what nobody has answered is empty, never a made-up answer; an unknown scheme makes no estimate
  v := '';
  j := pg_temp.setup(uo, org, co) -> 'settings';
  foreach k in array array['lowest_pence', 'pay_every', 'pay_day', 'pay_start', 'hmrc_share_bp', 'vat_scheme', 'vat_quarter', 'sales_from', 'vat_paid_by', 'hmrc_paid_by', 'tips_owed_pence'] loop
    if j -> k <> 'null' or not j ? k then v := v || ' ' || k || ' ' || coalesce(j ->> k, 'gone'); end if;
  end loop;
  if (j ->> 'card_days')::int <> 2 or (j ->> 'supplier_days')::int <> 30 or j -> 'sales_vat_bp' <> '{}' then v := v || ' starts with ' || j::text; end if;
  r := pg_temp.set(uo, org, co, '{"vat_scheme": "other", "vat_quarter": 2}'); if r <> '' then v := v || ' other ' || r; end if;
  if pg_temp.setup(uo, org, co) -> 'settings' ->> 'vat_quarter' is not null then v := v || ' a quarter of an unknown scheme'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B4' || v); end if;

  -- B5 answers that belong together, and sensible ones only
  v := '';
  foreach j in array array['{"vat_scheme": "standard"}', '{"vat_scheme": "standard", "vat_quarter": 4}', '{"pay_every": "month"}', '{"pay_every": "two_weeks"}', '{"pay_every": "month", "pay_day": 32}', '{"card_days": 15}', '{"supplier_days": 121}',
      '{"lowest_pence": -1}', '{"hmrc_share_bp": 10001}', '{"sales_vat_bp": {"wages": 2000}}', '{"sales_vat_bp": {"sales_rooms": 10001}}', '{"sales_vat_bp": {"sales_rooms": "x"}}', '{"sales_vat_bp": []}', '{"tips_owed_pence": 100}', '{"colour": 1}', '[]', '{"sales_from": "hope"}']::jsonb[] loop
    r := pg_temp.set(uo, org, co, j); if r not like 'ERR:22023%' then v := v || format(' %s %s', j, r); end if;
  end loop;
  r := pg_temp.set(uo, org, co, '{"vat_scheme": "standard", "vat_quarter": 3, "vat_paid_by": "direct_debit", "sales_vat_bp": {"sales_rooms": 2000, "sales_other": 0}, "lowest_pence": 6000000}'); if r <> '' then v := v || ' quarter ' || r; end if;
  r := pg_temp.set(uo, org, co, '{"pay_every": "month", "pay_day": 31, "hmrc_share_bp": 2500}'); if r <> '' then v := v || ' pay day ' || r; end if;
  r := pg_temp.set(uo, org, co, jsonb_build_object('pay_every', 'week', 'pay_start', today)); if r <> '' then v := v || ' weekly ' || r; end if;
  j := pg_temp.setup(uo, org, co) -> 'settings';
  if j ->> 'pay_day' is not null or (j ->> 'vat_quarter')::int <> 3 or (j ->> 'lowest_pence')::bigint <> 6000000 or (j ->> 'hmrc_share_bp')::int <> 2500 then v := v || ' kept ' || j::text; end if;
  r := pg_temp.set(uo, org, co, '{"vat_every": 1}'); if r <> '' or pg_temp.setup(uo, org, co) -> 'settings' ->> 'vat_quarter' is not null then v := v || ' monthly ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B5' || v); end if;

  -- B6 planned money: a loan leaves, new money arrives, a VAT return says which one
  v := '';
  w := pg_temp.plan(uo, org, co, jsonb_build_object('first_on', today + 10))::uuid;
  foreach j in array array['{"money_in": true}', '{"kind": "new_money"}', '{"kind": "vat_return", "repeats": "once"}', '{"kind": "vat_return", "vat_period": "2026-12-01"}', '{"amount_pence": 0}', '{"name": " "}', '{"first_on": null}', '{"first_on": "2199-01-01"}', '{"repeats": "day"}', '{"kind": "gift"}', '{"last_on": "2001-01-01"}', '{"vat_period": "2026-12-01"}']::jsonb[] loop
    r := pg_temp.plan(uo, org, co, jsonb_build_object('first_on', today + 10) || j); if r not like 'ERR:22023%' then v := v || format(' %s %s', j, r); end if;
  end loop;
  r := pg_temp.plan(uo, org, co, jsonb_build_object('first_on', today + 10, 'kind', 'vat_return', 'repeats', 'once', 'vat_period', '2026-12-01', 'money_in', true)); if r like 'ERR%' then v := v || ' money back ' || r; end if;
  r := pg_temp.plan(uo, org, co, jsonb_build_object('first_on', today + 11, 'kind', 'vat_return', 'repeats', 'once', 'vat_period', '2026-12-01')); if r not like 'ERR:22023%' then v := v || ' two returns of one period ' || r; end if;
  r := pg_temp.plan(uo, org, co, jsonb_build_object('id', w, 'first_on', today + 12, 'amount_pence', 260000)); if r <> w::text then v := v || ' change ' || r; end if;
  if (select count(*) from jsonb_array_elements(pg_temp.setup(uo, org, co) -> 'plans')) <> 2 then v := v || ' plans'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_end_cash_plan(%L, %L)', org, w)); if r <> '' then v := v || ' take away ' || r; end if;
  if (select count(*) from jsonb_array_elements(pg_temp.setup(uo, org, co) -> 'plans')) <> 1 then v := v || ' still there'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B6' || v); end if;

  -- B7 another business sees and changes nothing
  v := '';
  foreach r in array array[
    pg_temp.setup(ub, org, co) ->> 'error', pg_temp.setup(ub, org_b, co) ->> 'error', pg_temp.set(ub, org_b, co, '{"card_days": 1}'), pg_temp.acc(ub, org_b, co, 'Mine'),
    pg_temp.bal(ub, org_b, (select q.id from private.fin_companies q where q.organisation_id = org_b), today, jsonb_build_array(jsonb_build_object('account_id', a1, 'amount_pence', 1))),
    pg_temp.as_user(ub, format('select public.fin_save_bank_account(%L, %L, %L, %L, 0)', org_b, (select q.id from private.fin_companies q where q.organisation_id = org_b), a1, 'Taken')),
    pg_temp.plan(ub, org_b, (select q.id from private.fin_companies q where q.organisation_id = org_b), jsonb_build_object('id', w, 'first_on', today)), pg_temp.as_user(ub, format('select public.fin_end_cash_plan(%L, %L)', org_b, w))] loop
    if r is null or r not like 'ERR:%' then v := v || ' ' || coalesce(r, 'nothing'); end if;
  end loop;
  if (select q.name from private.fin_bank_accounts q where q.id = a1) <> 'Main account' then v := v || ' renamed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B7' || v); end if;

  -- B8 when a late event invoice is expected; and what has left the bank
  v := '';
  insert into public.ev_events (organisation_id, location_id, title, event_type, status, starts_at, ends_at, guests) values (org, loc, 'Wedding', 'wedding', 'enquiry', now() + interval '30 days', now() + interval '30 days 5 hours', 80) returning id into ev;
  insert into public.ev_invoices (organisation_id, location_id, event_id, kind, seq, number, content, total_pence, issued_on, due_on) values (org, loc, ev, 'deposit', 1, 'T-1', '{}', 120000, today - 40, today - 10) returning id into inv;
  r := pg_temp.as_user(uo, format('select public.fin_expect_invoice(%L, %L, %L)', org, inv, today - 1)); if r not like 'ERR:22023%' then v := v || ' yesterday ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_expect_invoice(%L, %L, %L)', org, inv, today + 9)); if r <> '' then v := v || ' expect ' || r; end if;
  if (select q.on_day from private.fin_expected_on q where q.invoice_id = inv) is distinct from today + 9 then v := v || ' day'; end if;
  r := pg_temp.as_user(ub, format('select public.fin_expect_invoice(%L, %L, %L)', org_b, inv, today + 9)); if r not like 'ERR:22023%' then v := v || ' other business ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_expect_invoice(%L, %L, %L)', org, inv, today + 8)); if r not like 'ERR:42501%' then v := v || ' no cash ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_expect_invoice(%L, %L, null)', org, inv)); if r <> '' or exists (select 1 from private.fin_expected_on q where q.invoice_id = inv) then v := v || ' not known any more ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_tick_cash(%L, %L, %L, %L, true)', org, co, 'wages', today - 1)); if r <> '' then v := v || ' tick ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_tick_cash(%L, %L, %L, %L, false)', org, co, 'wages', today - 1)); if r <> '' or (select q.left_bank from private.fin_cash_ticks q where q.company_id = co) then v := v || ' no after all ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_tick_cash(%L, %L, %L, %L, true)', org, co, 'wages', today + 3)); if r not like 'ERR:22023%' then v := v || ' left tomorrow ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_tick_cash(%L, %L, %L, %L, true)', org, co, '<b>', today)); if r not like 'ERR:22023%' then v := v || ' key ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B8' || v); end if;

  -- B9 no amount in the audit log, no way in beside the functions, and the business can still be deleted
  v := '';
  if exists (select 1 from public.audit_logs l where l.organisation_id = org and l.entity_type ~ '^fin_(cash|bank|expected)' and l.changes::text ~ '[0-9]{3,}') then v := v || ' amount in the audit'; end if;
  if (select count(distinct l.entity_type) from public.audit_logs l where l.organisation_id = org and l.entity_type ~ '^fin_(cash|bank|expected)') < 5 then v := v || ' not all in the audit'; end if;
  r := pg_temp.as_user(uo, 'select count(*) from private.fin_bank_balances'); if r not like 'ERR:42501%' then v := v || ' table ' || r; end if;
  begin delete from public.organisations q where q.id = org; exception when others then v := v || ' delete the business ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('B9' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'FINANCE CASH SETUP TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE CASH SETUP TESTS PASSED (%/9)', passed;
end $t$;
