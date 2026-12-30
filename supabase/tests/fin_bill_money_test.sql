-- Taventra Hub · Finance Part 4, money review: figures of joined bills, worked out by hand.
-- Migrations 20270119140010 to 20270119140100. Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL MONEY TESTS PASSED (12/12)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; v text; r text; s1 uuid; s2 uuid; beef uuid; chicken uuid; lamb uuid; milk uuid; ord uuid; d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; b uuid; b2 uuid; b3 uuid; cn uuid; cid uuid; cid2 uuid; j jsonb; x jsonb; l jsonb; job uuid;
  co uuid; dec constant date := '2026-12-01'; jan constant date := '2027-01-01';
  passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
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
    create function pg_temp.open(p_uid uuid, p_org uuid, p_loc uuid, p_sup text default null) returns jsonb language sql as $b$
      select pg_temp.js(pg_temp.as_user(p_uid, format('select public.fin_open_deliveries(%L, %L, %L)', p_org, p_loc, p_sup))) $b$;
    create function pg_temp.line(j jsonb, p_name text) returns jsonb language sql as $b$ select q from jsonb_array_elements(j -> 'lines') q where q ->> 'name' = p_name limit 1 $b$;
    create function pg_temp.lines(j jsonb) returns jsonb language sql as $b$ select jsonb_agg(jsonb_build_object('movement_id', q ->> 'movement_id', 'quantity', q #>> '{quantities,2}', 'unit_cost_exact', q #>> '{prices,1}')) from jsonb_array_elements(j -> 'lines') q $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bk-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uc, ug, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org A', 'bk-a-' || sfx, '{hotel}', 'Site A'));
  select id into org from public.organisations where slug = 'bk-a-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', k, 'manual' from unnest(array['finance', 'stock', 'maintenance']) k;
  insert into public.organisation_modules (organisation_id, module_key) select org, k from unnest(array['finance', 'stock', 'maintenance']) k;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, u.u, r.id from (values (uc, 'head_chef'), (ug, 'general_manager')) u(u, k) join public.roles r on r.organisation_id = org and r.key = u.k;
  delete from public.role_permissions rp using public.roles r where r.id = rp.role_id and r.organisation_id = org and r.key = 'general_manager' and rp.permission_key = 'locations.access_all';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, case when m.user_id = ug then loc2 else loc end from public.memberships m where m.organisation_id = org and m.user_id in (uc, ug);
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Org B', 'bk-b-' || sfx, '{hotel}', 'Site B'));
  insert into public.suppliers (organisation_id, name) values (org, 'Marlow Butchers') returning id into s1;
  insert into public.suppliers (organisation_id, name) values (org, 'Dale Dairy') returning id into s2;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Beef sirloin', 'food', 'kg', s1, 2400) returning id into beef;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Chicken breast', 'food', 'kg', s1, 650) returning id into chicken;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Lamb shoulder', 'food', 'kg', s1, 1300) returning id into lamb;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Milk', 'food', 'litre', s2, 100) returning id into milk;
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select date '2027-01-10' $b$;
  select id into co from private.fin_companies c where c.organisation_id = org; if co is null then perform private.fin_ensure_company(org); select id into co from private.fin_companies c where c.organisation_id = org; end if;
  d1 := pg_temp.got(org, loc, s1, '2026-12-20 07:40+00', jsonb_build_array(jsonb_build_array(beef, 10, 2400), jsonb_build_array(chicken, 18, 650), jsonb_build_array(lamb, 8, 1300)));
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', '4821', 'bill_date', '2027-01-03', 'due_date', '2027-02-02', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 48040, 'vat_pence', 0, 'deliveries', jsonb_build_array(d1));

  declare a uuid; t uuid; cnt uuid; po uuid; base jsonb; it uuid; was text;
  begin
  base := x - 'deliveries' - 'reference';
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Eggs', 'food', 'each', s1, 33.5) returning id into it;

  -- M1 rounded once: 3 at 33.5p is £1.005, billed £1.01. Two such lines come to £2.01, and £2.02 when each is rounded
  v := '';
  d2 := pg_temp.got(org, loc, s1, '2026-11-05 08:00+00', jsonb_build_array(jsonb_build_array(it, 3, 33.5)));
  if pg_temp.cost(org, loc, '2026-11-01', 'stock_food') is distinct from '101 estimate' then v := v || ' before ' || pg_temp.cost(org, loc, '2026-11-01', 'stock_food'); end if;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'M1', 'bill_date', '2026-11-06', 'net_pence', 101, 'deliveries', jsonb_build_array(d2))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, '2026-11-01', 'stock_food') is distinct from '101 estimate' then v := v || ' after ' || pg_temp.cost(org, loc, '2026-11-01', 'stock_food'); end if;
  d2 := pg_temp.got(org, loc, s1, '2026-10-05 08:00+00', jsonb_build_array(jsonb_build_array(it, 3, 33.5), jsonb_build_array(chicken, 1, 100.5)));
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'M1b', 'bill_date', '2026-10-06', 'net_pence', 201, 'deliveries', jsonb_build_array(d2))); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', pg_temp.lines(pg_temp.read(uo, org, b)))); if r <> '' then v := v || ' lines ' || r; end if; end if;
  if pg_temp.cost(org, loc, '2026-10-01', 'stock_food') is distinct from '201 estimate' then v := v || ' two ' || pg_temp.cost(org, loc, '2026-10-01', 'stock_food'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M1' || v); end if;

  -- M2 a bill for less than its delivery, £450.00 for £461.00: it can be saved, costs what it says, and isn't settled before its lines are right
  v := '';
  r := pg_temp.bill(uo, org, x || '{"reference": "M2", "net_pence": 45000, "bill_date": "2026-12-28"}'); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '45000 estimate' then v := v || ' cost ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  l := pg_temp.lines(pg_temp.read(uo, org, b));
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', l)); if r not like 'ERR:22023:The lines come to £461.00%' then v := v || ' over ' || r; end if;
  r := pg_temp.bill(uo, org, x - 'deliveries' || jsonb_build_object('id', b, 'seen', pg_temp.seen(b), 'reference', 'M2', 'net_pence', 45000, 'bill_date', '2026-12-28', 'note', 'Asked')); if r like 'ERR%' then v := v || ' note ' || r; end if;
  -- the beef at 22.90 a kg: 229.00 + 117.00 + 104.00 = 450.00
  select jsonb_agg(case when q ->> 'unit_cost_exact' = '2400.0000' then q || '{"unit_cost_exact": "2290"}' else q end) into l from jsonb_array_elements(l) q;
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', l)); if r <> '' then v := v || ' cheaper ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '45000 estimate' then v := v || ' cost after ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Test')); if r <> '' then v := v || ' ' || r; end if;
  -- a bill for the chicken alone, and one for the rest: 117.00 + 344.00
  r := pg_temp.bill(uo, org, x || '{"reference": "M2a", "net_pence": 11700}'); if r like 'ERR%' then v := v || ' part ' || r; else b := r::uuid; end if;
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', (select jsonb_agg(q) from jsonb_array_elements(pg_temp.lines(pg_temp.read(uo, org, b))) q where q ->> 'unit_cost_exact' = '650.0000'))); if r <> '' then v := v || ' chicken ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46100 estimate' then v := v || ' part cost ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  if pg_temp.moves(uo, org, co, 'delivery') is distinct from '19/01 -34400' then v := v || ' rest expected ' || pg_temp.moves(uo, org, co, 'delivery'); end if;
  r := pg_temp.bill(uo, org, x || '{"reference": "M2b", "net_pence": 34400}'); if r like 'ERR%' then v := v || ' rest ' || r; else b2 := r::uuid; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46100 estimate' or pg_temp.moves(uo, org, co, 'delivery') <> '' or jsonb_array_length(pg_temp.read(uo, org, b2) -> 'lines') <> 2 then v := v || ' both ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, u, 'Test')) from unnest(array[b, b2]) u;
  if v = '' then passed := passed + 1; else fails := fails || ('M2' || v); end if;

  -- M3 a credit that comes in part: 13.00 asked, a note of 10.00 and then one of 5.00 for the last 3.00 and 2.00 more
  v := '';
  b := pg_temp.bill(uo, org, x)::uuid; r := pg_temp.billed(uo, org, b); if r <> '' then v := v || ' ' || r; end if;
  j := pg_temp.read(uo, org, b); r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r <> '' then v := v || ' ask ' || r; end if;
  select q.id into cid from private.fin_credits_asked q where q.bill_id = b;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'CNa', 'is_credit', true, 'net_pence', 1000, 'closes', jsonb_build_array(cid))); if r like 'ERR%' then v := v || ' part ' || r; else cn := r::uuid; end if;
  if (select string_agg(q ->> 'pence', ',') from jsonb_array_elements(pg_temp.as_user(uo, format('select public.fin_credits_to_chase(%L)', org))::jsonb) q) is distinct from '300' then v := v || ' chase'; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46740 estimate' or pg_temp.cost(org, loc, jan, 'stock_food') <> 'none' then v := v || ' cost ' || pg_temp.cost(org, loc, dec, 'stock_food') || ' ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  select q.id into cid2 from private.fin_credits_asked q where q.bill_id = b and q.credit_bill_id is null;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'CNb', 'is_credit', true, 'net_pence', 500, 'closes', jsonb_build_array(cid2))); if r like 'ERR%' then v := v || ' rest ' || r; else b3 := r::uuid; end if;
  if (select sum(k.pence) from private.fin_cost_rows(org, loc, jan) k) is distinct from -200 then v := v || ' more than asked ' || coalesce((select sum(k.pence)::text from private.fin_cost_rows(org, loc, jan) k), 'none'); end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r not like 'ERR:22023:%in already%' then v := v || ' again ' || r; end if;
  -- the first note is wrong: its 10.00 is asked for again, once
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, cn, 'Test')); if r <> '' then v := v || ' void ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b3, 'Test')); if r <> '' then v := v || ' void ' || r; end if;
  if (select string_agg(q.pence || coalesce(' joined ' || q.credit_bill_id, ''), ',') from private.fin_credits_asked q where q.bill_id = b) is distinct from '1300' then v := v || ' back ' || (select string_agg(q.pence::text, ',') from private.fin_credits_asked q where q.bill_id = b); end if;
  -- 10.00 comes, and nobody asks for the last 3.00: that is a cost
  select q.id into cid from private.fin_credits_asked q where q.bill_id = b;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'CNc', 'is_credit', true, 'net_pence', 1000, 'closes', jsonb_build_array(cid))); if r like 'ERR%' then v := v || ' ' || r; else cn := r::uuid; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'drop', 'Too small'); if r <> '' then v := v || ' drop ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '47040 estimate' then v := v || ' dropped ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  -- 480.40 billed, 10.00 back: 470.40 to pay and 470.40 of cost
  if (select sum(case when f.is_credit then -1 else 1 end * (f.net_pence + f.vat_pence)) from private.fin_bills f where f.id in (b, cn)) <> 47040 then v := v || ' owed'; end if;
  -- two credits, and a note that covers the first only: choose fewer
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Lamb shoulder') ->> 'line_id', 'price', 'credit'); if r <> '' then v := v || ' ' || r; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r <> '' then v := v || ' ask again ' || r; end if;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'CNd', 'is_credit', true, 'net_pence', 200, 'closes', (select jsonb_agg(q.id) from private.fin_credits_asked q where q.bill_id = b and q.credit_bill_id is null))); if r not like 'ERR:22023:%Choose fewer%' then v := v || ' fewer ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, u, 'Test')) from unnest(array[cn, b]) u;
  if v = '' then passed := passed + 1; else fails := fails || ('M3' || v); end if;

  -- M4 goods that went back, billed dearer than they were booked: 2 kg of lamb. Stock takes 26.00 off, the credit note is 27.60, so 1.60 is left
  v := '';
  b := pg_temp.bill(uo, org, x || '{"reference": "M4"}')::uuid; r := pg_temp.billed(uo, org, b);
  insert into public.st_movements (organisation_id, location_id, item_id, kind, reason, quantity_change, quantity_after, unit_cost_pence, unit_cost_exact, supplier_id, occurred_at)
  values (org, loc, lamb, 'adjustment', 'supplier_return', -2, 0, 1300, 1300, s1, '2026-12-21 09:00+00') returning id into a;
  j := pg_temp.read(uo, org, b);
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Lamb shoulder') ->> 'line_id', 'short', 'credit') || pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r <> '' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '44140 estimate' then v := v || ' returned ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'CNe', 'is_credit', true, 'net_pence', 4060, 'closes', (select jsonb_agg(q.id) from private.fin_credits_asked q where q.bill_id = b))); if r like 'ERR%' then v := v || ' ' || r; else cn := r::uuid; end if;
  if (select string_agg(k.line || k.pence, ',') from private.fin_credit_left(org, loc, jan) k) is distinct from 'stock_food160' then v := v || ' left'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, u, 'Test')) from unnest(array[cn, b]) u;
  delete from public.st_movements m where m.id = a;
  if v = '' then passed := passed + 1; else fails := fails || ('M4' || v); end if;

  -- M5 less than the business asks about, and never delivered: it is paid, so it is a cost
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, '{"ask_over_pence": 1500}')); if r <> '' then v := v || ' ' || r; end if;
  b := pg_temp.bill(uo, org, x || '{"reference": "M5"}')::uuid; r := pg_temp.billed(uo, org, b);
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '48040 estimate' then v := v || ' small ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(pg_temp.read(uo, org, b), 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r <> '' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46740 estimate' then v := v || ' asked after all ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, '{"ask_over_pence": 0}'));
  if v = '' then passed := passed + 1; else fails := fails || ('M5' || v); end if;

  -- M6 a bill that is joined to its delivery is not a purchase as well
  v := '';
  insert into private.fin_purchases (organisation_id, location_id, name, kind, stage, approved_pence, cost_pence, created_by, planned_month) values (org, loc, 'Oven', 'upkeep', 'approved', 100000, 100000, uo, '2027-01-01') returning id into a;
  r := pg_temp.as_user(uo, format('select public.fin_link_bill(%L, %L, %L)', org, b, a)); if r not like 'ERR:22023:%joined to a delivery%' then v := v || ' linked ' || r; end if;
  if (select f.is_capital from private.fin_bills f where f.id = b) then v := v || ' twice'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Test'));
  if v = '' then passed := passed + 1; else fails := fails || ('M6' || v); end if;

  -- M7 a repair where bills count the repairs, and where Maintenance counts them from January: 235.00 once, never nowhere
  v := '';
  insert into public.mt_jobs (organisation_id, location_id, title, status, fixed_at, reported_by, fixed_by) values (org, loc2, 'Boiler', 'fixed', '2026-12-15 10:00+00', uo, uo) returning id into job;
  update public.mt_jobs q set status = 'fixed', fixed_at = '2026-12-15 10:00+00' where q.id = job;
  insert into public.mt_job_costs (organisation_id, location_id, job_id, cost_pence) values (org, loc2, job, 20000);
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) values (org, loc2, 'repairs', 'bills', '2026-01-01');
  l := jsonb_build_object('location_id', loc2, 'supplier_name', 'Cool Co', 'reference', 'M7', 'bill_date', '2027-01-04', 'line', 'repairs', 'area', 'shared', 'net_pence', 23500, 'vat_pence', 4700, 'repair', job);
  r := pg_temp.bill(uo, org, l); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if (pg_temp.cost(org, loc2, dec, 'repairs'), pg_temp.cost(org, loc2, jan, 'repairs')) is distinct from ('none', '23500 ok') then v := v || ' bills ' || pg_temp.cost(org, loc2, dec, 'repairs') || ' / ' || pg_temp.cost(org, loc2, jan, 'repairs'); end if;
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) values (org, loc2, 'repairs', 'maintenance', '2027-01-01');
  if (pg_temp.cost(org, loc2, dec, 'repairs'), pg_temp.cost(org, loc2, jan, 'repairs')) is distinct from ('none', '23500 ok') then v := v || ' from January ' || pg_temp.cost(org, loc2, dec, 'repairs') || ' / ' || pg_temp.cost(org, loc2, jan, 'repairs'); end if;
  -- the other way round, and December is closed with the estimate of 200.00: 35.00 is left for January
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Test'));
  update private.fin_sources s set owner = case s.owner when 'bills' then 'maintenance' else 'bills' end where s.location_id = loc2 and s.figure = 'repairs';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc2, dec, 1, 'locked', '[]', '{}', uo, 'Done');
  r := pg_temp.bill(uo, org, l); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if (pg_temp.cost(org, loc2, dec, 'repairs'), pg_temp.cost(org, loc2, jan, 'repairs')) is distinct from ('20000 estimate', '3500 ok') then v := v || ' to December ' || pg_temp.cost(org, loc2, dec, 'repairs') || ' / ' || pg_temp.cost(org, loc2, jan, 'repairs'); end if;
  delete from private.fin_months q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('M7' || v); end if;

  -- M8 the same for goods: Stock counts December, bills count January, December is closed with 461.00, the bill is 480.40 with 13.00 missing
  v := '';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc, dec, 1, 'locked', '[]', '{}', uo, 'Done');
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) values (org, loc, 'stock', 'bills', '2027-01-01');
  b := pg_temp.bill(uo, org, x || '{"reference": "M8"}')::uuid; r := pg_temp.billed(uo, org, b); if r <> '' then v := v || ' ' || r; end if;
  if (pg_temp.cost(org, loc, dec, 'stock_food'), pg_temp.cost(org, loc, jan, 'stock_food')) is distinct from ('46100 estimate', '640 estimate') then v := v || ' ' || pg_temp.cost(org, loc, dec, 'stock_food') || ' / ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(pg_temp.read(uo, org, b), 'Chicken breast') ->> 'line_id', 'short', 'drop', 'Too small'); if r <> '' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, jan, 'stock_food') is distinct from '1940 estimate' then v := v || ' dropped ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Test'));
  delete from private.fin_months q where q.organisation_id = org; delete from private.fin_sources q where q.location_id = loc;
  if v = '' then passed := passed + 1; else fails := fails || ('M8' || v); end if;

  -- M9 credit notes of a repair and of cleaning goods; without such a bill they are refused as before
  v := '';
  insert into public.mt_jobs (organisation_id, location_id, title, status, fixed_at, reported_by, fixed_by) values (org, loc, 'Fridge', 'fixed', '2026-12-15 10:00+00', uo, uo) returning id into job;
  update public.mt_jobs q set status = 'fixed', fixed_at = '2026-12-15 10:00+00' where q.id = job;
  l := l || jsonb_build_object('location_id', loc, 'reference', 'M9');
  was := (l - 'repair' || '{"reference": "M9c", "is_credit": true, "net_pence": 3500, "vat_pence": 700}')::text;
  r := pg_temp.bill(uo, org, was::jsonb); if r not like 'ERR:22023:Repairs%' then v := v || ' too early ' || r; end if;
  r := pg_temp.bill(uo, org, l || jsonb_build_object('repair', job)); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, was::jsonb); if r like 'ERR%' then v := v || ' ' || r; end if;
  if (pg_temp.cost(org, loc, dec, 'repairs'), pg_temp.cost(org, loc, jan, 'repairs')) is distinct from ('23500 ok', '-3500 estimate') then v := v || ' repairs ' || pg_temp.cost(org, loc, dec, 'repairs') || ' / ' || pg_temp.cost(org, loc, jan, 'repairs'); end if;
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) select org, loc, f, o, '2026-01-01' from (values ('repairs', 'maintenance'), ('cleaning', 'stock')) k(f, o);
  if pg_temp.cost(org, loc, jan, 'repairs') is distinct from '-3500 estimate' then v := v || ' chosen ' || pg_temp.cost(org, loc, jan, 'repairs'); end if;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc, 'Bleach', 'cleaning', 'each', s2, 200) returning id into it;
  d3 := pg_temp.got(org, loc, s2, '2027-01-05 08:00+00', jsonb_build_array(jsonb_build_array(it, 10, 200)));
  l := jsonb_build_object('location_id', loc, 'supplier_name', 'Dale Dairy', 'reference', 'M9d', 'bill_date', '2027-01-06', 'line', 'cleaning', 'area', 'shared', 'net_pence', 2100, 'vat_pence', 420);
  r := pg_temp.bill(uo, org, l || jsonb_build_object('deliveries', jsonb_build_array(d3))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, jan, 'cleaning') is distinct from '2100 estimate' then v := v || ' cleaning ' || pg_temp.cost(org, loc, jan, 'cleaning'); end if;
  r := pg_temp.bill(uo, org, l || '{"reference": "M9e", "is_credit": true, "net_pence": 100, "vat_pence": 20}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, jan, 'cleaning') is distinct from '2000 estimate' then v := v || ' cleaning less ' || pg_temp.cost(org, loc, jan, 'cleaning'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M9' || v); end if;

  -- M10 the same bill twice: after the supplier got another name, and with a space that does not break
  v := '';
  l := jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', 'INV 77', 'bill_date', '2027-01-06', 'line', 'laundry', 'area', 'shared', 'net_pence', 2100, 'vat_pence', 420);
  r := pg_temp.bill(uo, org, l); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, l || jsonb_build_object('reference', 'inv' || chr(160) || '77')); if r not like 'ERR:22023:This bill is already entered%' then v := v || ' space ' || r; end if;
  update public.suppliers q set name = 'Marlow and Sons' where q.id = s1;
  r := pg_temp.bill(uo, org, l || jsonb_build_object('supplier_name', 'Marlow and Sons')); if r not like 'ERR:22023:This bill is already entered%' then v := v || ' name ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M10' || v); end if;

  -- M11 cash from the till whose bill no longer waits: paid on the day of the till, once
  v := '';
  update private.fin_settings q set payments_from = '2026-12-01' where q.organisation_id = org; if not found then insert into private.fin_settings (organisation_id, payments_from) values (org, '2026-12-01'); end if;
  insert into private.fin_tills (organisation_id, location_id, name) values (org, loc, 'Bar') returning id into t;
  insert into private.fin_till_counts (organisation_id, location_id, till_id, day, version, notes, coins_pence, counted_pence, float_pence, client_id, counted_at) values (org, loc, t, '2027-01-08', 1, '{}', 0, 0, 0, gen_random_uuid(), now()) returning id into cnt;
  for i in 1..2 loop
    r := pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, '{"approve_from": "2027-01-10", "needs_photo": false, "small_pence": 1000}')); if r <> '' then v := v || ' ' || r; end if;
    insert into private.fin_paid_out (organisation_id, location_id, count_id, what, pence) values (org, loc, cnt, 'Ice', 2500) returning id into po;
    r := pg_temp.as_user(uo, format('select public.fin_bill_paid_out(%L, %L, %L)', org, po, jsonb_build_object('supplier_name', 'Ice Co ' || i, 'line', 'laundry', 'area', 'shared', 'net_pence', 2500, 'vat_pence', 0))); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
    if private.fin_bill_paid(b) <> 0 then v := v || ' too early'; end if;
    if i = 1 then r := pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, '{"approve_from": null}'));
    else r := pg_temp.as_user(uo, format('select public.fin_decide_bill(%L, %L, %L, %L)', org, b, pg_temp.seen(b), 'approve')); end if;
    if r <> '' then v := v || ' ' || r; end if;
    if (select string_agg(q.paid_on || ':' || q.amount_pence || ':' || q.method, ' ') from private.fin_bill_payments q where q.bill_id = b) is distinct from '2027-01-08:2500:cash' then v := v || ' payment ' || i; end if;
    if pg_temp.read(uo, org, b) ->> 'left_pence' is distinct from '0' then v := v || ' owed ' || i; end if;
  end loop;
  -- somebody undoes that payment, and the bill waits again and is approved again: it is not recorded behind their back
  select q.id into a from private.fin_bill_payments q where q.bill_id = b;
  r := pg_temp.as_user(uo, format('select public.fin_reverse_payment(%L, %L, %L)', org, a, 'Not this bill')); if r <> '' then v := v || ' undo ' || r; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('id', b, 'seen', pg_temp.seen(b), 'location_id', loc, 'supplier_name', 'Ice Co 2', 'bill_date', '2027-01-08', 'line', 'laundry', 'area', 'shared', 'net_pence', 2600, 'vat_pence', 0)); if r like 'ERR%' then v := v || ' ' || r; end if;
  if (select f.approval from private.fin_bills f where f.id = b) <> 'waiting' then v := v || ' does not wait'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_decide_bill(%L, %L, %L, %L)', org, b, pg_temp.seen(b), 'approve')); if r <> '' then v := v || ' ' || r; end if;
  if private.fin_bill_paid(b) <> 0 then v := v || ' recorded again'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M11' || v); end if;

  -- M12 VAT of two rates, bought by the case, and used credit: 40.00 at nothing and 25.00 at 20% are 65.00, 5.00 and 70.00
  v := '';
  update public.suppliers q set name = 'Marlow Butchers' where q.id = s1;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill_setup(%L, %L)', org, '{"approve_from": null}'));
  d4 := pg_temp.got(org, loc, s1, '2027-01-07 08:00+00', jsonb_build_array(jsonb_build_array(beef, 1, 4000), jsonb_build_array(it, 10, 250)));
  was := pg_temp.cost(org, loc, jan, 'stock_food') || pg_temp.cost(org, loc, jan, 'cleaning');
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'M12', 'bill_date', '2027-01-08', 'net_pence', 6500, 'vat_pence', 500, 'deliveries', jsonb_build_array(d4))); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if was is distinct from pg_temp.cost(org, loc, jan, 'stock_food') || pg_temp.cost(org, loc, jan, 'cleaning') then v := v || ' cost ' || was || ' / ' || pg_temp.cost(org, loc, jan, 'stock_food') || pg_temp.cost(org, loc, jan, 'cleaning'); end if;
  if pg_temp.read(uo, org, b) ->> 'left_pence' is distinct from '7000' then v := v || ' owed'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_pay_bills(%L, %L, %L, null, %L)', org, '2027-01-09', 'bank', jsonb_build_array(jsonb_build_object('bill_id', b, 'amount_pence', 6000, 'seen', pg_temp.seen(b))))); if r <> '1' then v := v || ' pay ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_pay_bills(%L, %L, %L, null, %L)', org, '2027-01-09', 'bank', jsonb_build_array(jsonb_build_object('bill_id', b, 'amount_pence', 1001, 'seen', pg_temp.seen(b))))); if r not like 'ERR:22023:%10.00 left%' then v := v || ' over ' || r; end if;
  r := pg_temp.bill(uo, org, base || jsonb_build_object('reference', 'M12c', 'bill_date', '2027-01-09', 'net_pence', 1500, 'vat_pence', 300, 'is_credit', true)); if r like 'ERR%' then v := v || ' ' || r; else cn := r::uuid; end if;
  r := pg_temp.as_user(uo, format('select public.fin_use_credit(%L, %L, %L, 1001, %L, %L)', org, cn, b, pg_temp.seen(cn), pg_temp.seen(b))); if r not like 'ERR:22023:Up to £10.00%' then v := v || ' credit over ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_use_credit(%L, %L, %L, 1000, %L, %L)', org, cn, b, pg_temp.seen(cn), pg_temp.seen(b))); if r like 'ERR%' then v := v || ' credit ' || r; end if;
  if (pg_temp.read(uo, org, b) ->> 'left_pence', pg_temp.read(uo, org, cn) ->> 'left_pence') is distinct from ('0', '800') then v := v || ' left'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M12' || v); end if;
  end;

  if cardinality(fails) = 0 then raise exception 'FINANCE BILL MONEY TESTS PASSED (%/12)', passed; end if;
  raise exception 'FINANCE BILL MONEY TESTS FAILED (%/12): %', passed, array_to_string(fails, '; ');
end
$t$;
