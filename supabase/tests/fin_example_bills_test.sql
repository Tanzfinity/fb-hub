-- Taventra Hub · Finance Part 4: the order, deliveries, bills and credit note of docs/FINANCE_EXAMPLE_MONTH.md.
-- The amounts here were worked out by hand in that document first. If this suite fails, find out which of the two is wrong: never copy an amount from the code into the document.
-- Self-rolling-back. success → "FINANCE EXAMPLE BILLS TESTS PASSED (5/5)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; co uuid; v text; r text; s1 uuid; beef uuid; chicken uuid; lamb uuid; ord uuid; d1 uuid; d2 uuid; d3 uuid; b uuid; b2 uuid; cn uuid; cid uuid; j jsonb; k uuid; r_gm uuid; r_acc uuid;
  dec constant date := '2026-12-01'; jan constant date := '2027-01-01'; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text; d text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        get stacked diagnostics d = pg_exception_detail;
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm || coalesce(' [' || nullif(d, '') || ']', '');
      end;
    end $b$;
    create function pg_temp.js(p text) returns jsonb language plpgsql as $b$ begin if p like 'ERR%' then raise exception '%', p; end if; return p::jsonb; end $b$;
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org, p)) $b$;
    create function pg_temp.read(p_uid uuid, p_org uuid, p_id uuid) returns jsonb language sql as $b$
      select pg_temp.js(pg_temp.as_user(p_uid, format('select public.fin_bill(%L, %L)', p_org, p_id))) $b$;
    create function pg_temp.seen(p_id uuid) returns text language sql as $b$ select b.updated_at::text from private.fin_bills b where b.id = p_id $b$;
    create function pg_temp.chk(p_uid uuid, p_org uuid, p_id uuid, p jsonb) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_check_bill(%L, %L, %L, %L)', p_org, p_id, pg_temp.seen(p_id), p)) $b$;
    create function pg_temp.decide(p_uid uuid, p_org uuid, p_id uuid, p_line text, p_part text, p_what text, p_why text default null, p_cost boolean default false) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_decide_line(%L, %L, %L, %L, %L, %L, %L, %L)', p_org, p_id, pg_temp.seen(p_id), p_line, p_part, p_what, p_why, p_cost)) $b$;
    -- a delivery as Stock keeps it: item, quantity, price
    create function pg_temp.got(p_org uuid, p_loc uuid, p_sup uuid, p_at timestamptz, p_lines jsonb) returns uuid language plpgsql as $b$
    declare b uuid := gen_random_uuid(); q jsonb; begin
      for q in select * from jsonb_array_elements(p_lines) loop
        insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, supplier_id, batch_id, occurred_at)
        values (p_org, p_loc, (q ->> 0)::uuid, 'delivery', (q ->> 1)::numeric, (q ->> 1)::numeric, round((q ->> 2)::numeric), (q ->> 2)::numeric, p_sup, b, p_at);
      end loop; return b; end $b$;
    create function pg_temp.cost(p_org uuid, p_loc uuid, p_month date, p_line text) returns text language plpgsql as $b$
    begin
      perform private.fin_work_out_month(p_org, p_loc, p_month);
      return (select coalesce(string_agg(coalesce(r.amount_pence::text, '-') || ' ' || r.status, ', '), 'none') from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_loc and r.month = p_month and r.line = p_line);
    end $b$;
    create function pg_temp.moves(p_uid uuid, p_org uuid, p_co uuid, p_kind text) returns text language sql as $b$
      select coalesce(string_agg(to_char((m ->> 'due_on')::date, 'DD/MM') || ' ' || (m ->> 'pence'), ', ' order by m ->> 'due_on', (m ->> 'pence')::bigint), '')
      from jsonb_array_elements(pg_temp.js(pg_temp.as_user(p_uid, format('select public.fin_cash_flow(%L, %L)', p_org, p_co))) -> 'moves') m where m ->> 'source_kind' = p_kind $b$;
    -- the drawing's bill: 20 kg of chicken billed, lamb at 13.80
    create function pg_temp.billed(p_uid uuid, p_org uuid, p_id uuid) returns text language sql as $b$
      select pg_temp.chk(p_uid, p_org, p_id, jsonb_build_object('lines', (select jsonb_agg(jsonb_build_object('movement_id', q ->> 'movement_id', 'quantity', case q ->> 'name' when 'Chicken breast' then '20' else q #>> '{quantities,1}' end, 'unit_cost_exact', case q ->> 'name' when 'Lamb shoulder' then '1380' else q #>> '{prices,0}' end))
        from jsonb_array_elements(pg_temp.read(p_uid, p_org, p_id) -> 'lines') q))) $b$;
    create function pg_temp.line(j jsonb, p_name text) returns jsonb language sql as $b$ select q from jsonb_array_elements(j -> 'lines') q where q ->> 'name' = p_name limit 1 $b$;
    create function pg_temp.approve(p_uid uuid, p_org uuid, p_id uuid) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_decide_bill(%L, %L, %L, ''approve'')', p_org, p_id, pg_temp.seen(p_id))) $b$;
    create function pg_temp.owed(p_uid uuid, p_org uuid) returns bigint language sql as $b$
      select pg_temp.as_user(p_uid, format('select sum(case when is_credit then -left_pence else left_pence end) from public.fin_bills(%L, null, null, null, ''owed'')', p_org))::bigint $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eb-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, ug, ut]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Example', 'eb-' || sfx, '{hotel}', 'House'));
  select id into org from public.organisations where slug = 'eb-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', q, 'manual' from unnest(array['finance', 'stock']) q;
  insert into public.organisation_modules (organisation_id, module_key) select org, q from unnest(array['finance', 'stock']) q;
  select id into r_gm from public.roles where organisation_id = org and key = 'general_manager';
  insert into public.roles (organisation_id, key, name) values (org, 'bookkeeper', 'Bookkeeper') returning id into r_acc;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r_acc, q from unnest(array['finance.view', 'finance.bills', 'locations.access_all', 'departments.access_all']) q;
  insert into public.memberships (organisation_id, user_id, role_id) values (org, ug, r_gm), (org, ut, r_acc);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m.id, loc from public.memberships m where m.organisation_id = org and m.user_id = ug;
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select date '2026-12-31' $b$;
  perform private.fin_ensure_company(org); select c.id into co from private.fin_companies c where c.organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, ''{"payments_from": "2026-12-01"}'')', org));
  insert into private.fin_bill_settings (organisation_id, approve_from, needs_photo) values (org, dec, false) on conflict (organisation_id) do update set approve_from = dec, needs_photo = false;
  insert into private.fin_bill_limits (organisation_id, role_id, max_pence) values (org, r_gm, 50000);
  insert into public.suppliers (organisation_id, name) values (org, 'Marlow Butchers') returning id into s1;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Beef sirloin', 'food', 'kg', s1, 2400) returning id into beef;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Chicken breast', 'food', 'kg', s1, 650) returning id into chicken;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Lamb shoulder', 'food', 'kg', s1, 1300) returning id into lamb;
  insert into public.st_orders (organisation_id, location_id, supplier_id, ordered_on, client_id, created_by) values (org, loc, s1, '2026-12-02', gen_random_uuid(), uo) returning id into ord;
  insert into public.st_order_lines (organisation_id, location_id, order_id, item_id, quantity, unit_cost_exact) values (org, loc, ord, beef, 10, 2400), (org, loc, ord, chicken, 20, 650), (org, loc, ord, lamb, 8, 1300);

  -- B1 three deliveries and no bill: food at the prices of the order
  v := '';
  d1 := pg_temp.got(org, loc, s1, '2026-12-03 07:40+00', jsonb_build_array(jsonb_build_array(beef, 10, 2400), jsonb_build_array(chicken, 18, 650), jsonb_build_array(lamb, 8, 1300)));
  insert into public.st_order_deliveries (organisation_id, order_id, batch_id) values (org, ord, d1);
  d2 := pg_temp.got(org, loc, s1, '2026-12-10 07:30+00', jsonb_build_array(jsonb_build_array(chicken, 10, 650)));
  d3 := pg_temp.got(org, loc, s1, '2026-12-17 07:35+00', jsonb_build_array(jsonb_build_array(beef, 6, 2400)));
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '67000 estimate' then v := v || ' food ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B1' || v); end if;

  -- B2 bill 4821 beside the order and the delivery
  v := '';
  r := pg_temp.bill(ut, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', '4821', 'bill_date', '2026-12-03', 'due_date', '2027-01-02', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 48040, 'vat_pence', 0, 'deliveries', jsonb_build_array(d1)));
  if r like 'ERR%' then raise exception '%', r; end if; b := r::uuid;
  r := pg_temp.billed(ut, org, b); if r like 'ERR%' then v := v || ' ' || r; end if;
  j := pg_temp.read(ut, org, b);
  select string_agg((q ->> 'name') || ' ' || concat_ws('/', (q #>> '{quantities,0}')::numeric::float, (q #>> '{quantities,1}')::numeric::float, (q #>> '{quantities,2}')::numeric::float) || ' ' || (q ->> 'net_pence') || ' ' || (q ->> 'short_pence') || ' ' || (q ->> 'price_pence'), ', ' order by q ->> 'name') into r from jsonb_array_elements(j -> 'lines') q;
  if r is distinct from 'Beef sirloin 10/10/10 24000 0 0, Chicken breast 20/18/20 13000 1300 0, Lamb shoulder 8/8/8 11040 0 640' then v := v || ' ' || r; end if;
  r := pg_temp.decide(ut, org, b, pg_temp.line(j, 'Lamb shoulder') ->> 'line_id', 'price', 'accept'); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.decide(ut, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r like 'ERR%' then v := v || ' ' || r; end if;
  select a.id into cid from private.fin_credits_asked a where a.bill_id = b;
  if (select a.pence from private.fin_credits_asked a where a.id = cid) is distinct from 1300 then v := v || ' asked'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B2' || v); end if;

  -- B3 bill 4907 and the credit note; who approves
  v := '';
  r := pg_temp.bill(ut, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', '4907', 'bill_date', '2026-12-10', 'due_date', '2027-01-09', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 6500, 'vat_pence', 0, 'deliveries', jsonb_build_array(d2)));
  if r like 'ERR%' then raise exception '%', r; end if; b2 := r::uuid;
  r := pg_temp.bill(ut, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', 'CN118', 'bill_date', '2026-12-21', 'due_date', null, 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 1300, 'vat_pence', 0, 'is_credit', true, 'closes', jsonb_build_array(cid)));
  if r like 'ERR%' then raise exception '%', r; end if; cn := r::uuid;
  if pg_temp.read(ug, org, b) ->> 'together_pence' <> '54540' then v := v || ' together ' || (pg_temp.read(ug, org, b) ->> 'together_pence'); end if;
  if pg_temp.approve(ug, org, b) not like 'ERR:22023:%limit is £500.00%' or pg_temp.approve(ug, org, b2) not like 'ERR:22023:%limit is £500.00%' then v := v || ' the manager can'; end if;
  foreach k in array array[b, b2] loop r := pg_temp.approve(uo, org, k); if r <> '' then v := v || ' owner ' || r; end if; end loop;
  r := pg_temp.approve(ug, org, cn); if r <> '' then v := v || ' credit note ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B3' || v); end if;

  -- B4 what December comes to: each delivery once
  v := '';
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '67640 estimate' then v := v || ' food ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  if pg_temp.cost(org, loc, jan, 'stock_food') <> 'none' then v := v || ' January'; end if;
  if pg_temp.owed(uo, org) <> 53240 then v := v || ' owed ' || pg_temp.owed(uo, org); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B4' || v); end if;

  -- B5 the credit note is used, the rest is paid, and what is left for January
  v := '';
  r := pg_temp.as_user(ut, format('select public.fin_use_credit(%L, %L, %L, 1300, %L, %L)', org, cn, b, pg_temp.seen(cn), pg_temp.seen(b))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.as_user(ut, format('select public.fin_pay_bills(%L, ''2026-12-31'', ''bank'', null, %L)', org, jsonb_build_array(jsonb_build_object('bill_id', b, 'amount_pence', 46741, 'seen', pg_temp.seen(b))))) not like 'ERR:22023%' then v := v || ' a penny too much'; end if;
  r := pg_temp.as_user(ut, format('select public.fin_pay_bills(%L, ''2026-12-31'', ''bank'', null, %L)', org, jsonb_build_array(jsonb_build_object('bill_id', b, 'amount_pence', 46740, 'seen', pg_temp.seen(b))))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.owed(uo, org) <> 6500 then v := v || ' left ' || pg_temp.owed(uo, org); end if;
  if pg_temp.moves(uo, org, co, 'bill') is distinct from '08/01 -6500' or pg_temp.moves(uo, org, co, 'delivery') is distinct from '15/01 -14400' then v := v || ' cash ' || pg_temp.moves(uo, org, co, 'bill') || ' and ' || pg_temp.moves(uo, org, co, 'delivery'); end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '67640 estimate' then v := v || ' food changed'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('B5' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE EXAMPLE BILLS TESTS FAILED (%/5): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE EXAMPLE BILLS TESTS PASSED (%/5)', passed;
end $t$;
