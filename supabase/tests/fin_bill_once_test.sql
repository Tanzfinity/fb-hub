-- Taventra Hub · Finance Part 4, 5/8: a delivery and its bill are counted once.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 5.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL ONCE TESTS PASSED (9/9)". Local database only.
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
    -- a delivery in the cash flow of a day: when it was due, when it is counted, its amount and where it stands
    create function pg_temp.still(p_org uuid, p_co uuid, p_today date) returns text language plpgsql as $b$
    begin
      perform set_config('test.today', p_today::text, true);
      return (select coalesce(string_agg(to_char(m.due_on, 'DD/MM') || ' ' || to_char(m.on_day, 'DD/MM') || ' ' || m.pence || ' ' || m.state, ', ' order by m.due_on, m.pence), '') from private.fin_cash_moves(p_org, p_co) m where m.source_kind = 'delivery');
    end $b$;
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
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select coalesce(nullif(current_setting('test.today', true), '')::date, date '2027-01-10') $b$;
  select id into co from private.fin_companies c where c.organisation_id = org; if co is null then perform private.fin_ensure_company(org); select id into co from private.fin_companies c where c.organisation_id = org; end if;
  d1 := pg_temp.got(org, loc, s1, '2026-12-20 07:40+00', jsonb_build_array(jsonb_build_array(beef, 10, 2400), jsonb_build_array(chicken, 18, 650), jsonb_build_array(lamb, 8, 1300)));
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', '4821', 'bill_date', '2027-01-03', 'due_date', '2027-02-02', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 48040, 'vat_pence', 0, 'deliveries', jsonb_build_array(d1));

  -- N2 before the bill the delivery is a cost, and expected cash at 30 days
  v := '';
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46100 estimate' then v := v || ' cost ' || coalesce(pg_temp.cost(org, loc, dec, 'stock_food'), 'none'); end if;
  if pg_temp.moves(uo, org, co, 'delivery') is distinct from '19/01 -46100' then v := v || ' cash ' || pg_temp.moves(uo, org, co, 'delivery'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('N2' || v); end if;

  -- N1 N3 the bill of January replaces both: the cost stays in December, what is owed is the bill's
  v := '';
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  r := pg_temp.billed(uo, org, b); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46740 estimate' then v := v || ' cost ' || coalesce(pg_temp.cost(org, loc, dec, 'stock_food'), 'none'); end if;
  if pg_temp.cost(org, loc, jan, 'stock_food') <> 'none' then v := v || ' January ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  if pg_temp.moves(uo, org, co, 'delivery') <> '' or pg_temp.moves(uo, org, co, 'bill') is distinct from '02/02 -48040' then v := v || ' cash ' || pg_temp.moves(uo, org, co, 'delivery') || ' and ' || pg_temp.moves(uo, org, co, 'bill'); end if;
  j := pg_temp.read(uo, org, b); if (j ->> 'counted', j ->> 'late') is distinct from ('true', '[]') then v := v || ' says ' || (j - 'lines')::text; end if;
  -- asked for, it changes nothing until the credit note is in; the credit note lowers what is owed and not the cost
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46740 estimate' then v := v || ' asked'; end if;
  select a.id into cid from private.fin_credits_asked a where a.bill_id = b;
  r := pg_temp.bill(uo, org, x - 'deliveries' || jsonb_build_object('reference', 'CN1', 'is_credit', true, 'net_pence', 1300, 'closes', jsonb_build_array(cid))); if r like 'ERR%' then v := v || ' ' || r; else cn := r::uuid; end if;
  if pg_temp.cost(org, loc, jan, 'stock_food') <> 'none' then v := v || ' credit counted ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  -- a credit note that nobody joined is a cost less, as before
  perform pg_temp.as_user(uo, format('select public.fin_join_credit(%L, %L, %L, null)', org, cn, pg_temp.seen(cn)));
  if (select sum(k.pence) from private.fin_cost_rows(org, loc, jan) k) is distinct from -1300 then v := v || ' unjoined'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, cn, 'Test'));
  if v = '' then passed := passed + 1; else fails := fails || ('N1' || v); end if;

  -- N1b nobody asks for the credit: then what was paid for nothing is a cost
  v := '';
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'drop', 'Not worth it'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '48040 estimate' then v := v || ' dropped ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  -- the budget is not expected on top
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, status, started_from, approved_at) values (org, loc, '2026-01-01', 'Year', 1, 'approved', 'empty', now()) returning id into cid;
  insert into private.fin_budget_lines (budget_id, month, area, line, how, base_pence, amount_pence) values (cid, dec, 'food_drink', 'stock_food', 'typed', 60000, 60000);
  if pg_temp.moves(uo, org, co, 'budget') is distinct from '29/01 -11960' then v := v || ' budget ' || pg_temp.moves(uo, org, co, 'budget'); end if;
  delete from private.fin_budgets q where q.id = cid;
  if v = '' then passed := passed + 1; else fails := fails || ('N1b' || v); end if;

  -- N7 voided: the delivery's own value is back, as a cost and as expected cash
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Test')); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46100 estimate' or pg_temp.moves(uo, org, co, 'delivery') is distinct from '19/01 -46100' or pg_temp.moves(uo, org, co, 'bill') <> '' then
    v := v || ' ' || coalesce(pg_temp.cost(org, loc, dec, 'stock_food'), 'none') || pg_temp.moves(uo, org, co, 'delivery') || pg_temp.moves(uo, org, co, 'bill'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('N7' || v); end if;

  -- N3b December is closed: it keeps its figure, and the difference counts in January and is said
  v := '';
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc, dec, 1, 'locked', '[]', '{}', uo, 'Done');
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  r := pg_temp.billed(uo, org, b); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, jan, 'stock_food') is distinct from '640 estimate' then v := v || ' January ' || coalesce(pg_temp.cost(org, loc, jan, 'stock_food'), 'none'); end if;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46100 estimate' then v := v || ' December ' || pg_temp.cost(org, loc, dec, 'stock_food'); end if;
  if pg_temp.read(uo, org, b) -> 'late' is distinct from '[{"month": "2027-01-01", "pence": 640, "delivered_in": "2026-12-01"}]' then v := v || ' late ' || (pg_temp.read(uo, org, b) ->> 'late'); end if;
  if private.fin_stock_month(org, loc, jan) #>> '{lines,stock_food,late_bills_pence}' is distinct from '640' then v := v || ' month says ' || coalesce(private.fin_stock_month(org, loc, jan) #>> '{lines,stock_food,late_bills_pence}', 'nothing'); end if;
  -- opened again afterwards, nothing is counted twice
  delete from private.fin_months q where q.organisation_id = org;
  if pg_temp.cost(org, loc, dec, 'stock_food') is distinct from '46100 estimate' or pg_temp.cost(org, loc, jan, 'stock_food') is distinct from '640 estimate' then v := v || ' reopened'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('N3' || v); end if;

  -- N4 a repair: the bill instead of the estimate, two bills add up, and when its month is closed only the rest counts later
  v := '';
  insert into public.mt_jobs (organisation_id, location_id, title, status, fixed_at, reported_by, fixed_by) values (org, loc, 'Walk-in fridge', 'fixed', '2026-12-15 10:00+00', uo, uo) returning id into job;
  update public.mt_jobs q set status = 'fixed', fixed_at = '2026-12-15 10:00+00' where q.id = job;
  insert into public.mt_job_costs (organisation_id, location_id, job_id, cost_pence) values (org, loc, job, 20000);
  if pg_temp.cost(org, loc, dec, 'repairs') is distinct from '20000 estimate' then v := v || ' before ' || coalesce(pg_temp.cost(org, loc, dec, 'repairs'), 'none'); end if;
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'Cool Co', 'reference', 'R1', 'bill_date', '2027-01-04', 'line', 'repairs', 'area', 'shared', 'net_pence', 23500, 'vat_pence', 4700, 'repair', job);
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' ' || r; else b2 := r::uuid; end if;
  if pg_temp.cost(org, loc, dec, 'repairs') is distinct from '23500 ok' or pg_temp.cost(org, loc, jan, 'repairs') not in ('- missing', 'none') then v := v || ' after ' || coalesce(pg_temp.cost(org, loc, dec, 'repairs'), 'none') || ' / ' || coalesce(pg_temp.cost(org, loc, jan, 'repairs'), 'none'); end if;
  r := pg_temp.bill(uo, org, x || '{"reference": "R2", "net_pence": 1000}'); if r like 'ERR%' then v := v || ' ' || r; else b3 := r::uuid; end if;
  if pg_temp.cost(org, loc, dec, 'repairs') is distinct from '24500 ok' then v := v || ' two ' || pg_temp.cost(org, loc, dec, 'repairs'); end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('id', b2, 'seen', pg_temp.seen(b2), 'line', 'cleaning') - 'repair'); if r not like 'ERR:22023:%joined to a repair%' then v := v || ' other line ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b2, 'Test')); perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b3, 'Test'));
  if pg_temp.cost(org, loc, dec, 'repairs') is distinct from '20000 estimate' then v := v || ' voided'; end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc, dec, 1, 'locked', '[]', '{}', uo, 'Done');
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' closed ' || r; else b2 := r::uuid; end if;
  r := pg_temp.bill(uo, org, x || '{"reference": "R2", "net_pence": 1000}'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, jan, 'repairs') is distinct from '4500 ok' then v := v || ' closed ' || coalesce(pg_temp.cost(org, loc, jan, 'repairs'), 'none'); end if;
  perform pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b2, 'Test'));
  if pg_temp.cost(org, loc, jan, 'repairs') is distinct from '-19000 ok' then v := v || ' first voided ' || coalesce(pg_temp.cost(org, loc, jan, 'repairs'), 'none'); end if;
  delete from private.fin_months q where q.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('N4' || v); end if;

  -- N5 where bills are counted, a joined bill is the cost it always was, and a delivery is not expected
  v := '';
  insert into private.fin_sources (organisation_id, location_id, figure, owner, from_day) select org, loc2, f, 'bills', '2026-01-01' from unnest(array['stock', 'cleaning']) f;
  insert into public.st_items (organisation_id, location_id, name, category, unit, supplier_id, unit_cost_exact) values (org, loc2, 'Beef sirloin', 'food', 'kg', s1, 2400) returning id into milk;
  d2 := pg_temp.got(org, loc2, s1, '2026-12-21 08:00+00', jsonb_build_array(jsonb_build_array(milk, 2, 2400)));
  if coalesce(pg_temp.cost(org, loc2, dec, 'stock_food'), 'none') not in ('none', '- missing') or pg_temp.moves(uo, org, co, 'delivery') <> '' then v := v || ' before ' || pg_temp.cost(org, loc2, dec, 'stock_food') || pg_temp.moves(uo, org, co, 'delivery'); end if;
  x := jsonb_build_object('location_id', loc2, 'supplier_name', 'Marlow Butchers', 'reference', '5000', 'bill_date', '2027-01-05', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 5000, 'vat_pence', 0);
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  l := to_jsonb(pg_temp.cost(org, loc2, jan, 'stock_food'));
  r := pg_temp.chk(uo, org, b, jsonb_build_object('deliveries', jsonb_build_array(d2))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if l is distinct from to_jsonb(pg_temp.cost(org, loc2, jan, 'stock_food')) or l <> '"5000 estimate"' or pg_temp.cost(org, loc2, dec, 'stock_food') like '%4800%' then v := v || ' changed ' || l || ' ' || pg_temp.cost(org, loc2, jan, 'stock_food'); end if;
  if pg_temp.read(uo, org, b) ->> 'counted' <> 'false' then v := v || ' says counted'; end if;
  r := pg_temp.chk(uo, org, b, '{"lines": []}'); if r like 'ERR%' then v := v || ' let go ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('N5' || v); end if;

  -- N8 carriage on the bill, and a delivery that had no price, are in the cost once the bill is in
  v := '';
  d3 := pg_temp.got(org, loc, s2, '2027-01-06 08:00+00', jsonb_build_array(jsonb_build_array((select id from public.st_items i where i.organisation_id = org and i.name = 'Milk'), 30, 0)));
  if pg_temp.cost(org, loc, jan, 'stock_food') not like '%missing%' and pg_temp.cost(org, loc, jan, 'stock_food') not like '640 %' then v := v || ' before ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'Dale Dairy', 'reference', 'D7', 'bill_date', '2027-01-07', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 3500, 'vat_pence', 0, 'deliveries', jsonb_build_array(d3));
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', (select jsonb_agg(q || '{"unit_cost_exact": "100"}') from jsonb_array_elements(pg_temp.lines(pg_temp.read(uo, org, b))) q))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, jan, 'stock_food') is distinct from '4140 estimate' then v := v || ' after ' || pg_temp.cost(org, loc, jan, 'stock_food'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('N8' || v); end if;

  -- N9 a delivery without a bill stays in the cash flow after the supplier's days, where payments are recorded: until its bill is in, or for the 90 days that Bills lists it
  v := '';
  d4 := pg_temp.got(org, loc, s1, '2026-12-20 08:00+00', jsonb_build_array(jsonb_build_array(beef, 10, 5600)));
  insert into private.fin_settings (organisation_id) values (org) on conflict do nothing;
  update private.fin_settings q set payments_from = null where q.organisation_id = org;
  r := pg_temp.still(org, co, '2027-01-19'); if r <> '19/01 19/01 -56000 ahead' then v := v || ' on the day ' || r; end if;
  -- nobody records payments: what was due was probably paid, as with a bill
  r := pg_temp.still(org, co, '2027-01-25'); if r <> '' then v := v || ' no payments ' || r; end if;
  update private.fin_settings q set payments_from = '2026-12-01' where q.organisation_id = org;
  r := pg_temp.still(org, co, '2027-01-20'); if r <> '19/01 20/01 -56000 ahead' then v := v || ' the day after [' || r || ']'; end if;
  r := pg_temp.still(org, co, '2027-01-25'); if r <> '19/01 25/01 -56000 ahead' then v := v || ' the week after [' || r || ']'; end if;
  -- a newer bank balance doesn't make it go
  insert into private.fin_bank_accounts (organisation_id, company_id, name) values (org, co, 'Current') returning id into cid2;
  insert into private.fin_bank_balances (account_id, on_day, amount_pence, has_day) values (cid2, '2027-01-24', 100000, true);
  r := pg_temp.still(org, co, '2027-01-25'); if r <> '19/01 25/01 -56000 ahead' then v := v || ' after the balance [' || r || ']'; end if;
  -- due before payments were recorded: taken as paid, as a bill of then is. Due on the first day: still to pay, also where that day is a holiday and the money leaves before it
  update private.fin_settings q set payments_from = '2027-02-01' where q.organisation_id = org;
  r := pg_temp.still(org, co, '2027-02-03'); if r <> '' then v := v || ' due before payments ' || r; end if;
  update private.fin_settings q set payments_from = '2027-01-01' where q.organisation_id = org;
  insert into public.bank_holidays (organisation_id, holiday_on, name) values (org, '2027-01-01', 'Bank holiday') on conflict do nothing;
  insert into private.fin_cash_settings (company_id, organisation_id, supplier_days) values (co, org, 12) on conflict (company_id) do update set supplier_days = 12;
  r := pg_temp.still(org, co, '2027-01-25'); if r <> '31/12 25/01 -56000 ahead' then v := v || ' due on the first day [' || r || ']'; end if;
  update private.fin_cash_settings q set supplier_days = 11 where q.company_id = co;
  r := pg_temp.still(org, co, '2027-01-25'); if r <> '' then v := v || ' due the day before ' || r; end if;
  update private.fin_cash_settings q set supplier_days = 30 where q.company_id = co;
  -- as long as Bills lists it: 90 days after it came
  r := pg_temp.still(org, co, '2027-03-20'); if r <> '19/01 20/03 -56000 ahead' or jsonb_array_length(pg_temp.open(uo, org, loc)) <> 1 then v := v || ' 90 days [' || r || ']'; end if;
  r := pg_temp.still(org, co, '2027-03-21'); if r <> '' or jsonb_array_length(pg_temp.open(uo, org, loc)) <> 0 then v := v || ' 91 days ' || r; end if;
  -- paid by card on the day: the receipt is its bill, and takes it out
  update private.fin_cash_settings q set supplier_days = 0 where q.company_id = co;
  update private.fin_settings q set payments_from = '2026-12-01' where q.organisation_id = org;
  r := pg_temp.still(org, co, '2027-01-25'); if r <> '18/12 25/01 -56000 ahead' then v := v || ' no supplier days [' || r || ']'; end if;
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'Marlow Butchers', 'reference', '5100', 'bill_date', '2026-12-20', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 56000, 'vat_pence', 0, 'deliveries', jsonb_build_array(d4));
  r := pg_temp.bill(uo, org, x); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', pg_temp.lines(pg_temp.read(uo, org, b)))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.still(org, co, '2027-01-25') <> '' or (select sum(m.pence) from private.fin_cash_moves(org, co) m where m.source_id = b) is distinct from -56000 then v := v || ' billed ' || pg_temp.still(org, co, '2027-01-25'); end if;
  r := pg_temp.as_user(uo, format('select public.fin_pay_bills(%L, ''2026-12-20'', ''card'', null, %L)', org, jsonb_build_array(jsonb_build_object('bill_id', b, 'amount_pence', 56000, 'seen', pg_temp.seen(b))))); if r like 'ERR%' then v := v || ' ' || r; end if;
  if exists (select 1 from private.fin_cash_moves(org, co) m where m.source_id in (b, d4)) then v := v || ' paid and still there'; end if;
  perform set_config('test.today', '', true);
  if v = '' then passed := passed + 1; else fails := fails || ('N9' || v); end if;

  if cardinality(fails) = 0 then raise exception 'FINANCE BILL ONCE TESTS PASSED (%/9)', passed; end if;
  raise exception 'FINANCE BILL ONCE TESTS FAILED (%/9): %', passed, array_to_string(fails, '; ');
end
$t$;
