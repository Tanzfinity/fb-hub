-- Taventra Hub · Finance Part 2, 5/9: what the business owns, and its depreciation.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 4.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE ASSETS TESTS PASSED (13/13)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; j jsonb; m date; today date; b uuid; c uuid; x uuid; w uuid; p uuid; af date; n2 bigint; o1 uuid; o2 uuid; bud uuid; item uuid;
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
  execute $f$
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb) returns uuid language plpgsql as $b$
    declare r text;
    begin
      r := pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, '{"supplier_name": "Acme", "area": "shared", "line": "marketing", "net_pence": 100000, "vat_pence": 20000}'::jsonb || p));
      if r like 'ERR:%' then raise exception 'bill: %', r; end if;
      return r::uuid;
    end $b$;
    create function pg_temp.one(p_uid uuid, p_org uuid, p_id uuid) returns jsonb language sql as $b$
      select coalesce(pg_temp.as_user(p_uid, format('select to_jsonb(b) from public.fin_bills(%L, null, ''2000-01-01'', ''2030-01-01'') b where b.id = %L', p_org, p_id)), '')::text::jsonb $b$;
    create function pg_temp.item(p_uid uuid, p_org uuid, p_id uuid, p_pence bigint) returns jsonb language sql as $b$
      select jsonb_build_object('bill_id', p_id, 'amount_pence', p_pence, 'seen', (select u.updated_at::text from private.fin_bills u where u.id = p_id)) $b$;
    create function pg_temp.pay(p_uid uuid, p_org uuid, p_on date, p_items jsonb, p_method text default 'bank', p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_pay_bills(%L, %L, %L, %L, %L)', p_org, p_on, p_method, 'BACS 1', p_items), p_aal) $b$;
  $f$;
  execute $f$
    create function pg_temp.seen(p_id uuid) returns text language sql as $b$ select u.updated_at::text from private.fin_bills u where u.id = p_id $b$;
    create function pg_temp.use(p_uid uuid, p_org uuid, p_credit uuid, p_bill uuid, p_pence bigint) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_use_credit(%L, %L, %L, %L, %L, %L)', p_org, p_credit, p_bill, p_pence, pg_temp.seen(p_credit), pg_temp.seen(p_bill))) $b$;
    create function pg_temp.dues(p_id text) returns text language sql as $b$
      select string_agg(to_char(d.due, 'DD/MM') || ' ' || d.pence, ', ' order by d.due) from private.fin_regular_costs q cross join lateral private.fin_regular_due(q, '2026-01-01', '2026-12-31') d where q.id::text = p_id $b$;
  $f$;
  today := private.org_today(org);
  m := (date_trunc('month', today) - interval '2 months')::date;
  insert into private.fin_settings (organisation_id, payments_from) values (org, m), (org_b, m) on conflict (organisation_id) do update set payments_from = m;

  af := (date_trunc('month', today) - interval '4 months')::date;   -- the list starts four months ago
  execute $f$
    create function pg_temp.own(p_uid uuid, p_org uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_asset(%L, %L)', p_org, '{"name": "Oven", "area": "food_drink", "cost_pence": 1200000, "end_value_pence": 120000, "life_months": 96}'::jsonb || p)) $b$;
    create function pg_temp.a(p_id text, p_month date) returns bigint language sql as $b$ select private.fin_asset_month(q, p_month) from private.fin_assets q where q.id::text = p_id $b$;
    create function pg_temp.left_at(p_id text, p_month date) returns bigint language sql as $b$ select private.fin_asset_value(q, p_month) from private.fin_assets q where q.id::text = p_id $b$;
    create function pg_temp.aseen(p_id text) returns text language sql as $b$ select q.updated_at::text from private.fin_assets q where q.id::text = p_id $b$;
    create function pg_temp.gone(p_uid uuid, p_org uuid, p_id text, p_on date, p_pence bigint, p_how text) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_remove_asset(%L, %L, %L, %L, %L, %L)', p_org, p_id, p_on, p_pence, p_how, pg_temp.aseen(p_id))) $b$;
    -- one line of one place in the profit and loss
    create function pg_temp.pl(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_line text) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select string_agg(coalesce(amount_pence::text, status) || %L || source, %L) from public.fin_profit_and_loss(%L, null, %L, %L) where line = %L and location_id is not distinct from %L', ' ', ', ', p_org, p_month, p_month, p_line, p_loc)) $b$;
    create function pg_temp.mth(p_from date, p_n int) returns date language sql as $b$ select (p_from + make_interval(months => p_n))::date $b$;
  $f$;

  -- D0 nothing can be listed before the business chooses the month it starts, and that month is not a closed one
  v := '';
  r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'in_use_from', today)); if r not like 'ERR:22023%' then v := v || ' not started ' || r; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc, pg_temp.mth(af, 1), 1, 'locked', '[]', '{}', uo, 'Done');
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('assets_from', af))); if r not like 'ERR:22023%' then v := v || ' closed ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org;
  -- typed before: a monthly depreciation that nobody ended
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Depreciation', 'line', 'depreciation', 'area', 'shared', 'net_pence', 777, 'from_month', pg_temp.mth(af, -1)))); if r like 'ERR%' then v := v || ' typed before ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, jsonb_build_object('assets_from', af))); if r <> '' then v := v || ' start ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D0' || v); end if;

  -- D1 £12,000, worth £1,200 at the end, 96 months: £112.50 a month, £9,300 left after 24 months
  v := '';
  k := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'in_use_from', af + 9, 'bought_on', af + 2));
  if pg_temp.a(k, af) <> 11250 or pg_temp.a(k, pg_temp.mth(af, 95)) <> 11250 or pg_temp.a(k, pg_temp.mth(af, 96)) <> 0 or pg_temp.a(k, pg_temp.mth(af, -1)) <> 0 then v := v || format(' months %s %s %s', pg_temp.a(k, af), pg_temp.a(k, pg_temp.mth(af, 95)), pg_temp.a(k, pg_temp.mth(af, 96))); end if;
  if pg_temp.left_at(k, pg_temp.mth(af, 23)) <> 930000 or pg_temp.left_at(k, pg_temp.mth(af, 200)) <> 120000 then v := v || ' left ' || pg_temp.left_at(k, pg_temp.mth(af, 23)); end if;
  j := pg_temp.as_user(uo, format('select to_jsonb(q) from public.fin_assets(%L, null) q', org))::jsonb;
  if (j ->> 'value_pence')::bigint is distinct from 1200000 - 5 * 11250 or (j ->> 'months_left')::int is distinct from 91 or (j ->> 'month_pence')::bigint is distinct from 11250 then v := v || ' list ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D1' || v); end if;

  -- D2 £1,000 over 36 months adds back to exactly £1,000
  v := '';
  x := pg_temp.own(uo, org, jsonb_build_object('name', 'Till', 'in_use_from', af, 'cost_pence', 100000, 'end_value_pence', 0, 'life_months', 36))::uuid;
  select sum(pg_temp.a(x::text, pg_temp.mth(af, i))), count(distinct pg_temp.a(x::text, pg_temp.mth(af, i))) into n, n2 from generate_series(0, 40) i;
  if n <> 100000 or n2 <> 3 then v := v || format(' sum %s, %s amounts', n, n2); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D2' || v); end if;

  -- D3 in the profit and loss: the list counts, what was typed does not, and nothing above EBITDA moves
  v := '';
  r := pg_temp.pl(uo, org, loc, af, 'depreciation'); if r <> '11250 assets' then v := v || ' property ' || r; end if;
  r := pg_temp.pl(uo, org, null, af, 'depreciation'); if r <> '2778 assets' then v := v || ' business ' || r; end if;
  r := pg_temp.pl(uo, org, loc, pg_temp.mth(af, -1), 'depreciation'); if r <> '777 regular' then v := v || ' before ' || r; end if;
  -- a property without items has none: £0, nothing is missing
  r := pg_temp.pl(uo, org, loc2, af, 'depreciation'); if r <> '0 assets' then v := v || ' empty ' || r; end if;
  foreach r in array array[
    pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'More', 'line', 'depreciation', 'area', 'shared', 'net_pence', 5, 'from_month', pg_temp.mth(af, 1)))),
    pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Acme', 'line', 'amortisation', 'area', 'shared', 'net_pence', 5, 'bill_date', today))),
    pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('supplier_name', 'Acme', 'line', 'asset_sales', 'area', 'shared', 'net_pence', 5, 'bill_date', today)))] loop
    if r not like 'ERR:22023%' then v := v || ' typed ' || r; end if;
  end loop;
  -- what was typed can still be ended
  r := pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, (select id from private.fin_regular_costs where organisation_id = %L), %L)', org, org, pg_temp.mth(af, -1))); if r like 'ERR:42501%permission denied%' then
    r := pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, %L, %L)', org, (select q.id from private.fin_regular_costs q where q.organisation_id = org), pg_temp.mth(af, -1))); end if;
  if r <> '' then v := v || ' end ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D3' || v); end if;

  -- D4 sold for £7,000 at £9,300: £2,300 lost on its own line below EBITDA, and no more depreciation from that month
  v := '';
  c := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'name', 'Old boiler', 'in_use_from', pg_temp.mth(af, -22)))::uuid;   -- 22 months were before the list
  if (select q.written_down_pence from private.fin_assets q where q.id = c) <> 22 * 11250 or pg_temp.a(c::text, af) <> 11250 or pg_temp.a(c::text, pg_temp.mth(af, 74)) <> 0 then v := v || ' before the list'; end if;
  r := pg_temp.gone(uo, org, c::text, pg_temp.mth(af, 2) + 3, 700000, 'sold'); if r <> '' then v := v || ' sell ' || r; end if;
  r := pg_temp.pl(uo, org, loc, pg_temp.mth(af, 2), 'asset_sales'); if r <> '-230000 assets' then v := v || ' result ' || r; end if;
  if exists (select 1 from private.fin_budget_records(org, loc, pg_temp.mth(af, 2)) q where q.line = 'asset_sales') or not exists (select 1 from private.fin_budget_records(org, loc, pg_temp.mth(af, 2)) q where q.line = 'depreciation') then v := v || ' in next year''s budget'; end if;
  if pg_temp.a(c::text, pg_temp.mth(af, 2)) <> 0 or pg_temp.a(c::text, pg_temp.mth(af, 1)) <> 11250 or pg_temp.left_at(c::text, pg_temp.mth(af, 2)) <> 0 then v := v || ' after'; end if;
  r := pg_temp.gone(uo, org, c::text, today, 1, 'sold'); if r not like 'ERR:22023%' then v := v || ' twice ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_keep_asset(%L, %L)', org, c)); if r <> '' then v := v || ' undo ' || r; end if;
  r := pg_temp.pl(uo, org, loc, pg_temp.mth(af, 2), 'asset_sales'); if r <> '' then v := v || ' undone ' || r; end if;
  r := pg_temp.gone(uo, org, c::text, today + 1, 0, 'lost'); if r not like 'ERR:22023%' then v := v || ' tomorrow ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D4' || v); end if;

  -- D5 put to use in months that are closed since: what was due then is in the first open month, and closed months stay as they are
  v := '';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason)
  select org, loc, pg_temp.mth(af, i), 1, 'locked', '[]', '{}', uo, 'Done' from generate_series(0, 1) i;
  select md5(string_agg(q::text, '|' order by q.month)) into k from private.fin_months q where q.organisation_id = org;
  w := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'name', 'Late', 'in_use_from', af))::uuid;
  if pg_temp.a(w::text, af) <> 0 or pg_temp.a(w::text, pg_temp.mth(af, 1)) <> 0 or pg_temp.a(w::text, pg_temp.mth(af, 2)) <> 33750 or pg_temp.a(w::text, pg_temp.mth(af, 3)) <> 11250 then v := v || ' catch-up ' || pg_temp.a(w::text, pg_temp.mth(af, 2)); end if;
  if k is distinct from (select md5(string_agg(q::text, '|' order by q.month)) from private.fin_months q where q.organisation_id = org) then v := v || ' a closed month changed'; end if;
  -- amounts that a closed month counted don't change any more; its name does
  select q.id into c from private.fin_assets q where q.organisation_id = org and q.name = 'Oven';
  r := pg_temp.own(uo, org, jsonb_build_object('id', c, 'seen', pg_temp.aseen(c::text), 'location_id', loc, 'in_use_from', af + 9, 'bought_on', af + 2, 'cost_pence', 1300000)); if r not like 'ERR:22023%' then v := v || ' cost ' || r; end if;
  r := pg_temp.own(uo, org, jsonb_build_object('id', c, 'seen', pg_temp.aseen(c::text), 'location_id', loc, 'in_use_from', af + 9, 'bought_on', af + 2, 'name', 'Big oven')); if r <> c::text then v := v || ' name ' || r; end if;
  r := pg_temp.gone(uo, org, c::text, af + 20, 0, 'lost'); if r not like 'ERR:22023%' then v := v || ' gone in a closed month ' || r; end if;
  r := pg_temp.gone(uo, org, c::text, today, null, 'mistake'); if r not like 'ERR:22023%' then v := v || ' deleted ' || r; end if;
  r := pg_temp.gone(uo, org, w::text, today, null, 'mistake'); if r <> '' or exists (select 1 from private.fin_assets q where q.id = w) then v := v || ' mistake ' || r; end if;
  delete from private.fin_months q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('D5' || v); end if;

  -- D6 agreeing with the accounts: £505,000 − £500,000 + £90,000 + £0 = £95,000
  v := '';
  select q.id into c from private.fin_companies q where q.organisation_id = org;
  r := pg_temp.as_user(uo, format('select public.fin_save_capex_check(%L, %L, %L, 50000000, 50500000, 9000000, 0)', org, c, af)); if r <> '' then v := v || ' save ' || r; end if;
  x := pg_temp.own(uo, org, jsonb_build_object('name', 'Kitchen', 'in_use_from', af, 'bought_on', af, 'cost_pence', 9500000 - 1200000 - 100000, 'end_value_pence', 0))::uuid;
  j := pg_temp.as_user(uo, format('select public.fin_capex_check(%L, %L, %L)', org, c, af))::jsonb;
  -- the till and the old boiler have no day they were bought: left out, and counted, so that the difference can be understood
  if (j ->> 'from_accounts')::bigint is distinct from 9500000 or (j ->> 'purchases')::bigint is distinct from 9400000 or (j ->> 'without_day')::int is distinct from 2 or (j ->> 'difference')::bigint is distinct from -100000 then v := v || ' sum ' || j::text; end if;
  r := pg_temp.own(uo, org, jsonb_build_object('name', 'Till 2', 'in_use_from', af, 'bought_on', af + 1, 'cost_pence', 100000, 'end_value_pence', 0));
  j := pg_temp.as_user(uo, format('select public.fin_capex_check(%L, %L, %L)', org, c, af))::jsonb; if (j ->> 'difference')::bigint is distinct from 0 then v := v || ' agrees ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D6' || v); end if;

  -- D7 one property only, and another business: nothing
  v := '';
  r := pg_temp.as_user(ug, format('select string_agg(distinct coalesce(q.location_id::text, %L), %L) from public.fin_assets(%L, null) q', 'business', ' ', org)); if r <> loc::text then v := v || ' saw ' || r; end if;
  r := pg_temp.own(ug, org, jsonb_build_object('in_use_from', today)); if r not like 'ERR:42501%' then v := v || ' whole ' || r; end if;
  r := pg_temp.own(ug, org, jsonb_build_object('in_use_from', today, 'location_id', loc2)); if r not like 'ERR:42501%' then v := v || ' two ' || r; end if;
  r := pg_temp.gone(ug, org, x::text, today, 0, 'lost'); if r not like 'ERR:22023%' then v := v || ' removed ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_capex_check(%L, %L, %L)', org, c, af)); if r not like 'ERR:42501%' then v := v || ' check ' || r; end if;
  r := pg_temp.as_user(ub, format('select count(*) from public.fin_assets(%L, null)', org)); if r not like 'ERR:42501%' then v := v || ' other business ' || r; end if;
  r := pg_temp.gone(ub, org_b, x::text, today, 0, 'lost'); if r not like 'ERR:22023%' then v := v || ' other removed ' || r; end if;
  if exists (select 1 from public.audit_logs l where l.organisation_id = org and l.entity_type = 'fin_assets' and l.changes::text ~ '[0-9]{4,}') then v := v || ' amount in the audit'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D7' || v); end if;

  -- D8 from a purchase that is in use, at its own property
  v := '';
  insert into private.fin_purchases (organisation_id, location_id, name, kind, planned_month, cost_pence, stage, approved_pence, authors, in_use_from) values (org, loc, 'Beds', 'upkeep', af, 1000000, 'in_use', 1000000, array[uo], af) returning id into p;
  r := pg_temp.own(ug, org, jsonb_build_object('location_id', loc, 'name', 'Beds', 'in_use_from', af, 'purchase_id', p, 'intangible', true)); if r like 'ERR%' then v := v || ' save ' || r; end if;
  r := pg_temp.pl(uo, org, loc, af, 'amortisation'); if r <> '11250 assets' then v := v || ' software ' || r; end if;
  r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc2, 'name', 'Beds', 'in_use_from', af, 'purchase_id', p)); if r not like 'ERR:22023%' then v := v || ' other property ' || r; end if;
  r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'name', 'Beds again', 'in_use_from', af, 'purchase_id', p)); if r not like 'ERR:22023:%already%' then v := v || ' twice ' || r; end if;
  delete from private.fin_assets q where q.purchase_id = p;
  update private.fin_purchases q set stage = 'ordered' where q.id = p;
  r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'name', 'Beds', 'in_use_from', af, 'purchase_id', p)); if r not like 'ERR:22023%' then v := v || ' not in use yet ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D8' || v); end if;

  -- D9 a sensible item only
  v := '';
  foreach j in array array['{"life_months": 0}', '{"life_months": 601}', '{"end_value_pence": 1200001}', '{"cost_pence": 0}', '{"name": " "}', '{"written_down_pence": 1080001}', '{"colour": "red"}', '{"in_use_from": "1990-01-01"}']::jsonb[] loop
    r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'in_use_from', af) || j); if r not like 'ERR:22023%' then v := v || format(' %s %s', j, r); end if;
  end loop;
  -- in use longer than it was meant to last: nothing is left to write off
  r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc, 'name', 'Ancient', 'in_use_from', pg_temp.mth(af, -100)));
  if pg_temp.a(r, af) <> 0 or pg_temp.left_at(r, af) <> 120000 then v := v || ' ancient ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D9' || v); end if;

  -- D10 in a month from the accounts, a profit on selling something adds and a loss takes away; the list is not counted there
  v := '';
  insert into private.fin_imports (organisation_id, location_id, month, file_name) values (org, loc, pg_temp.mth(af, 2), 'june.csv') returning id into w;
  insert into private.fin_import_rows (import_id, account_key, name, amount_pence) values (w, 'p', 'Profit on disposal', 50000), (w, 'l', 'Loss on disposal', -80000), (w, 'd', 'Depreciation', -900);
  insert into private.fin_account_map (organisation_id, location_id, account_key, line, area) values (org, loc, 'p', 'asset_sales', 'shared'), (org, loc, 'l', 'asset_sales', 'shared'), (org, loc, 'd', 'depreciation', 'shared');
  perform private.fin_mark_stale(org, true, null, af, null);
  r := pg_temp.pl(uo, org, loc, pg_temp.mth(af, 2), 'asset_sales'); if r <> '-30000 accounts' then v := v || ' result ' || r; end if;
  r := pg_temp.pl(uo, org, loc, pg_temp.mth(af, 2), 'depreciation'); if r <> '900 accounts' then v := v || ' depreciation ' || r; end if;
  -- one property's accounts have depreciation: the list of another, and a business that has none itself, are not asked which one counts
  delete from private.fin_assets q where q.organisation_id = org and q.location_id is null;
  perform private.fin_mark_stale(org, true, null, af, null);
  r := pg_temp.pl(uo, org, null, pg_temp.mth(af, 2), 'depreciation'); if r <> '' then v := v || ' clash that is none ' || r; end if;
  r := pg_temp.pl(uo, org, loc2, pg_temp.mth(af, 2), 'depreciation'); if r <> '0 assets' then v := v || ' other property ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('D10' || v); end if;

  -- D11 closed months that came from the accounts had their depreciation there: the list does not charge them again
  v := '';
  delete from private.fin_imports q where q.organisation_id = org; delete from private.fin_months q where q.organisation_id = org;
  insert into private.fin_imports (organisation_id, location_id, month, file_name) select org, loc2, pg_temp.mth(af, i), 'a.csv' from generate_series(0, 1) i;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason)
  select org, loc2, pg_temp.mth(af, i), 1, 'locked', '[]', '{}', uo, 'Done' from generate_series(0, 2) i;
  w := pg_temp.own(uo, org, jsonb_build_object('location_id', loc2, 'name', 'Late two', 'in_use_from', af))::uuid;
  -- of the three closed months, only the third was not in the accounts
  if pg_temp.a(w::text, pg_temp.mth(af, 3)) <> 22500 or pg_temp.a(w::text, pg_temp.mth(af, 4)) <> 11250 or pg_temp.left_at(w::text, pg_temp.mth(af, 3)) <> 1200000 - 45000 then v := v || format(' catch-up %s, left %s', pg_temp.a(w::text, pg_temp.mth(af, 3)), pg_temp.left_at(w::text, pg_temp.mth(af, 3))); end if;
  delete from private.fin_months q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('D11' || v); end if;

  -- D12 nothing counts at a property after it closed, so nothing is sold there later; and a company of another business is refused
  v := '';
  w := pg_temp.own(uo, org, jsonb_build_object('location_id', loc2, 'name', 'Range two', 'in_use_from', af))::uuid;
  update public.locations q set archived_at = pg_temp.mth(af, 2) + 10 where q.id = loc2;
  r := pg_temp.gone(uo, org, w::text, pg_temp.mth(af, 3) + 1, 100000, 'sold'); if r not like 'ERR:22023%closed in%' then v := v || ' sold after it closed ' || r; end if;
  r := pg_temp.gone(uo, org, w::text, pg_temp.mth(af, 2) + 1, 100000, 'sold'); if r <> '' then v := v || ' sold before ' || r; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason)
  select org, loc2, pg_temp.mth(af, i), 1, 'locked', '[]', '{}', uo, 'Done' from generate_series(0, 2) i;
  r := pg_temp.own(uo, org, jsonb_build_object('location_id', loc2, 'name', 'Too late', 'in_use_from', af)); if r not like 'ERR:22023%closed in%' then v := v || ' never charged ' || r; end if;
  select q.id into c from private.fin_companies q where q.organisation_id = org;
  r := pg_temp.as_user(ub, format('select public.fin_save_capex_check(%L, %L, %L, 1, 1, 1, 1)', org_b, c, af)); if r not like 'ERR:22023%' then v := v || ' other company ' || r; end if;
  begin delete from public.organisations q where q.id = org; exception when others then v := v || ' delete the business ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('D12' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'FINANCE ASSETS TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'FINANCE ASSETS TESTS PASSED (%/13)', passed;
end $t$;
