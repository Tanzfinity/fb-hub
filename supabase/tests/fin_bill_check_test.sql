-- Taventra Hub · Finance Part 4, 4/8: a bill beside its deliveries.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 4.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE BILL CHECK TESTS PASSED (11/11)". Local database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; v text; r text; s1 uuid; s2 uuid; beef uuid; chicken uuid; lamb uuid; milk uuid; ord uuid; d1 uuid; d2 uuid; d3 uuid; d4 uuid; d5 uuid; b uuid; b2 uuid; b3 uuid; cn uuid; cid uuid; cid2 uuid; j jsonb; x jsonb; l jsonb; job uuid;
  t0 constant timestamptz := now() - interval '2 days'; day0 constant date := (now() at time zone 'Europe/London')::date - 1;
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
    create function pg_temp.book(p_uid uuid, p_org uuid, p_loc uuid, p_sup uuid, p_lines jsonb, p_at timestamptz, p_order uuid default null) returns uuid language plpgsql as $b$
    declare c uuid := gen_random_uuid(); r text; begin
      r := pg_temp.as_user(p_uid, format('select public.st_book_delivery(%L, %L, %L, null, %L, %L, %L, %L)', p_org, p_loc, p_sup, p_lines, c, p_at, p_order));
      if r like 'ERR%' then raise exception 'book %', r; end if;
      return (select m.batch_id from public.st_movements m where m.organisation_id = p_org and m.kind = 'delivery' and m.occurred_at = p_at order by m.recorded_at desc limit 1);
    end $b$;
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
  ord := pg_temp.as_user(uo, format('select public.st_save_order(%L, %L, %L, %L, null, gen_random_uuid())', org, loc, s1, jsonb_build_array(
    jsonb_build_object('item_id', beef, 'quantity', 10, 'unit_cost_exact', 2400), jsonb_build_object('item_id', chicken, 'quantity', 20, 'unit_cost_exact', 650), jsonb_build_object('item_id', lamb, 'quantity', 8, 'unit_cost_exact', 1300))))::uuid;
  d1 := pg_temp.book(uo, org, loc, s1, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 10), jsonb_build_object('item_id', chicken, 'quantity', 18), jsonb_build_object('item_id', lamb, 'quantity', 8)), t0, ord);
  d2 := pg_temp.book(uo, org, loc, s1, jsonb_build_array(jsonb_build_object('item_id', beef, 'quantity', 2)), t0 + interval '1 hour');
  d3 := pg_temp.book(uo, org, loc, s1, jsonb_build_array(jsonb_build_object('item_id', lamb, 'quantity', 3)), t0 + interval '2 hours');
  d4 := pg_temp.book(uo, org, loc, s2, jsonb_build_array(jsonb_build_object('item_id', milk, 'quantity', 30)), t0 + interval '3 hours');
  d5 := pg_temp.book(uo, org, loc, s1, jsonb_build_array(jsonb_build_object('item_id', chicken, 'quantity', 4), jsonb_build_object('item_id', beef, 'quantity', 1)), t0 + interval '4 hours');
  x := jsonb_build_object('location_id', loc, 'supplier_name', 'marlow  butchers', 'bill_date', day0, 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 48040, 'vat_pence', 0);

  -- K6 where Stock counts the purchases, a bill with no delivery is refused, and says what to do
  v := '';
  r := pg_temp.bill(uo, org, x || '{"reference": "none"}'); if r not like 'ERR:22023:%Choose its delivery%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, x || '{"reference": "none", "deliveries": []}'); if r not like 'ERR:22023:%Choose its delivery%' then v := v || ' empty ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'none', 'line', 'repairs', 'area', 'shared')); if r not like 'ERR:22023:%Choose its repair%' then v := v || ' repair ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'none', 'line', 'repairs', 'area', 'shared', 'deliveries', jsonb_build_array(d1))); if r not like 'ERR:22023%' then v := v || ' delivery on repairs ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K6' || v); end if;

  -- K0 the drawing: ordered 474.00, arrived 461.00, billed 480.40; 13.00 short and 6.40 dearer
  v := '';
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '4821', 'deliveries', jsonb_build_array(d1))); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if (select f.supplier_id from private.fin_bills f where f.id = b) is distinct from s1 then v := v || ' supplier'; end if;
  j := pg_temp.read(uo, org, b);
  l := pg_temp.line(j, 'Chicken breast'); if l -> 'quantities' <> '["20.000", "18.000", "18.000"]' then v := v || ' starts ' || l; end if;
  if (select sum((q ->> 'net_pence')::bigint) from jsonb_array_elements(j -> 'lines') q) <> 46100 then v := v || ' starts at what arrived'; end if;
  l := pg_temp.lines(j);
  select jsonb_agg(case q ->> 'movement_id' when pg_temp.line(j, 'Chicken breast') ->> 'movement_id' then q || '{"quantity": "20"}' when pg_temp.line(j, 'Lamb shoulder') ->> 'movement_id' then q || '{"unit_cost_exact": "1380"}' else q end) into l from jsonb_array_elements(l) q;
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', l)); if r like 'ERR%' then v := v || ' ' || r; end if;
  j := pg_temp.read(uo, org, b);
  if (pg_temp.line(j, 'Chicken breast') ->> 'short_pence', pg_temp.line(j, 'Chicken breast') ->> 'price_pence', pg_temp.line(j, 'Lamb shoulder') ->> 'short_pence', pg_temp.line(j, 'Lamb shoulder') ->> 'price_pence', pg_temp.line(j, 'Beef sirloin') ->> 'price_pence')
     is distinct from ('1300', '0', '0', '640', '0') then v := v || ' ' || (j -> 'lines')::text; end if;
  if (select sum(q.missing_pence) from private.fin_bill_lines q where q.bill_id = b) <> 1300 then v := v || ' missing'; end if;
  r := pg_temp.chk(uo, org, b, jsonb_build_object('lines', (select jsonb_agg(q || '{"unit_cost_exact": "3000"}') from jsonb_array_elements(l) q))); if r not like 'ERR:22023:%come to £%480.40%' then v := v || ' over ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_check_bill(%L, %L, %L, %L)', org, b, 'old', '{"lines": []}')); if r not like 'ERR:22023:Someone changed%' then v := v || ' old ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K0' || v); end if;

  -- K2 one delivery line is on one bill; the unique index is what stops two at once
  v := '';
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '4822', 'deliveries', jsonb_build_array(d1))); if r not like 'ERR:22023:%another bill already%' then v := v || ' ' || r; end if;
  begin
    insert into private.fin_bill_lines (organisation_id, bill_id, movement_id, item_id, quantity, unit_cost_exact, net_pence, counts_in) select organisation_id, bill_id, movement_id, item_id, 1, 1, 1, counts_in from private.fin_bill_lines where bill_id = b limit 1;
    v := v || ' index';
  exception when unique_violation then null; end;
  if v = '' then passed := passed + 1; else fails := fails || ('K2' || v); end if;

  -- K1 one bill for several deliveries; K3 a delivery that is billed in part stays in the list with the rest
  v := '';
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '4830', 'net_pence', 20000, 'deliveries', jsonb_build_array(d2, d3, d5))); if r like 'ERR%' then v := v || ' ' || r; else b2 := r::uuid; end if;
  j := pg_temp.read(uo, org, b2); if jsonb_array_length(j -> 'deliveries') <> 3 or jsonb_array_length(j -> 'lines') <> 4 then v := v || ' three ' || (j -> 'deliveries')::text; end if;
  if exists (select 1 from jsonb_array_elements(pg_temp.open(uo, org, loc, 'Marlow Butchers')) q where q ->> 'supplier' is not null) then v := v || ' still open'; end if;
  -- only the chicken of the last delivery is on it
  select jsonb_agg(q) into l from jsonb_array_elements(pg_temp.lines(j)) q where not exists (select 1 from public.st_movements m where m.id = (q ->> 'movement_id')::uuid and m.batch_id = d5 and m.item_id = beef);
  r := pg_temp.chk(uo, org, b2, jsonb_build_object('lines', l)); if r like 'ERR%' then v := v || ' ' || r; end if;
  select q into j from jsonb_array_elements(pg_temp.open(uo, org, loc, 'MARLOW butchers')) q where q ->> 'batch_id' = d5::text;
  if (j ->> 'pence', j ->> 'billed', j ->> 'lines', j ->> 'counted') is distinct from ('2400', '1', '2', 'true') then v := v || ' rest ' || coalesce(j::text, 'none'); end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '4831', 'net_pence', 2400, 'deliveries', jsonb_build_array(d5))); if r like 'ERR%' then v := v || ' ' || r; else b3 := r::uuid; end if;
  if (select count(*) from private.fin_bill_links k where k.batch_id = d5 and k.live) <> 2 then v := v || ' two bills'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K1' || v); end if;

  -- K4 another supplier's or another property's delivery
  v := '';
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '1', 'deliveries', jsonb_build_array(d4))); if r not like 'ERR:22023:%another supplier%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '2', 'location_id', loc2, 'supplier_name', 'Dale Dairy', 'deliveries', jsonb_build_array(d4))); if r not like 'ERR:22023%' then v := v || ' property ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '3', 'is_credit', true, 'deliveries', jsonb_build_array(d4))); if r not like 'ERR:22023%' then v := v || ' credit ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K4' || v); end if;

  -- K5 what went back to the supplier lowers what arrived
  v := '';
  r := pg_temp.as_user(uo, format('select public.st_adjust(%L, %L, -5, %L, ''Went back'', gen_random_uuid())', org, milk, 'supplier_return')); if r like 'ERR%' then v := v || ' ' || r; end if;
  if (select q ->> 'pence' from jsonb_array_elements(pg_temp.open(uo, org, loc, 'Dale Dairy')) q) is distinct from '2500' then v := v || ' open ' || pg_temp.open(uo, org, loc, 'Dale Dairy')::text; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'D1', 'supplier_name', 'Dale Dairy', 'net_pence', 3000, 'deliveries', jsonb_build_array(d4))); if r like 'ERR%' then v := v || ' ' || r; else cn := r::uuid; end if;
  j := pg_temp.read(uo, org, cn); l := pg_temp.lines(j); r := pg_temp.chk(uo, org, cn, jsonb_build_object('lines', jsonb_build_array((l -> 0) || '{"quantity": "30"}')));
  if r like 'ERR%' then v := v || ' ' || r; end if;
  j := pg_temp.line(pg_temp.read(uo, org, cn), 'Milk'); if (j ->> 'short_pence', j ->> 'price_pence', j ->> 'by_order') is distinct from ('500', '0', 'false') or (select q.missing_pence from private.fin_bill_lines q where q.bill_id = cn) <> 0 then v := v || ' ' || j::text; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K5' || v); end if;

  -- K7 a credit that was asked for is closed once, by the credit note
  v := ''; j := pg_temp.read(uo, org, b);
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'credit'); if r like 'ERR%' then v := v || ' ' || r; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Beef sirloin') ->> 'line_id', 'short', 'credit'); if r not like 'ERR:22023:There is nothing%' then v := v || ' nothing ' || r; end if;
  j := pg_temp.as_user(uo, format('select public.fin_credits_to_chase(%L)', org))::jsonb; if jsonb_array_length(j) <> 1 or j #>> '{0,pence}' <> '1300' or (j #>> '{0,quantity}')::numeric <> 2 then v := v || ' chase ' || j::text; end if; cid := (j #>> '{0,id}')::uuid;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'CN0', 'is_credit', true, 'net_pence', 1000, 'closes', jsonb_build_array(cid))); if r like 'ERR%' then v := v || ' in part ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, r, 'Wrong')); if r <> '' then v := v || ' part back ' || r; end if;
  select q.id into cid from private.fin_credits_asked q where q.bill_id = b and q.pence = 1300;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'CN1', 'is_credit', true, 'net_pence', 1300, 'closes', jsonb_build_array(cid))); if r like 'ERR%' then v := v || ' ' || r; else cn := r::uuid; end if;
  if pg_temp.as_user(uo, format('select public.fin_credits_to_chase(%L)', org)) <> '[]' then v := v || ' still chased'; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'CN2', 'is_credit', true, 'net_pence', 1300, 'closes', jsonb_build_array(cid))); if r not like 'ERR:22023%' then v := v || ' twice ' || r; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(pg_temp.read(uo, org, b), 'Chicken breast') ->> 'line_id', 'short', 'drop', 'No need'); if r not like 'ERR:22023:%in already%' then v := v || ' drop ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Wrong')); if r not like 'ERR:22023:%credit note off first%' then v := v || ' void ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, cn, 'Wrong')); if r like 'ERR%' then v := v || ' ' || r; end if;
  if jsonb_array_length(pg_temp.as_user(uo, format('select public.fin_credits_to_chase(%L)', org))::jsonb) <> 1 then v := v || ' not back'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K7' || v); end if;

  -- K8 the dearer price: accept it, and only who may change Stock changes the cost there; stop asking needs a reason
  v := ''; j := pg_temp.read(uo, org, b); r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Lamb shoulder') ->> 'line_id', 'price', 'accept'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if (select unit_cost_exact from public.st_items where id = lamb) <> 1300 then v := v || ' cost changed'; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Lamb shoulder') ->> 'line_id', 'price', 'accept', null, true); if r like 'ERR%' or (select unit_cost_exact from public.st_items where id = lamb) <> 1380 then v := v || ' cost ' || r; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Lamb shoulder') ->> 'line_id', 'short', 'accept'); if r not like 'ERR:22023%' then v := v || ' accept short ' || r; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'drop'); if r not like 'ERR:22023:Say why%' then v := v || ' why ' || r; end if;
  r := pg_temp.decide(uo, org, b, pg_temp.line(j, 'Chicken breast') ->> 'line_id', 'short', 'drop', 'They sent 2 kg free last week'); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.as_user(uo, format('select public.fin_credits_to_chase(%L)', org)) <> '[]' then v := v || ' chased'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K8' || v); end if;

  -- K9 a joined bill keeps its supplier and property, is not smaller than its lines, and lets go when it is voided
  v := ''; x := x || jsonb_build_object('id', b, 'reference', '4821', 'supplier_name', 'Marlow Butchers');
  r := pg_temp.bill(uo, org, x || jsonb_build_object('seen', pg_temp.seen(b), 'supplier_name', 'Dale Dairy')); if r not like 'ERR:22023:%joined to a delivery%' then v := v || ' supplier ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('seen', pg_temp.seen(b), 'is_credit', true)); if r not like 'ERR:22023%' then v := v || ' credit ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('seen', pg_temp.seen(b), 'net_pence', 48039)); if r not like 'ERR:22023:%Change the lines first%' then v := v || ' smaller ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('seen', pg_temp.seen(b), 'note', 'Same')); if r like 'ERR%' then v := v || ' same ' || r; end if;
  r := pg_temp.chk(uo, org, b, '{"lines": []}'); if r not like 'ERR:22023:%Choose its delivery%' then v := v || ' let go ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b, 'Wrong')); if r like 'ERR%' then v := v || ' ' || r; end if;
  if not exists (select 1 from jsonb_array_elements(pg_temp.open(uo, org, loc)) q where q ->> 'batch_id' = d1::text) then v := v || ' not open again'; end if;
  if jsonb_array_length(pg_temp.read(uo, org, b) -> 'lines') <> 3 then v := v || ' lines gone'; end if;
  x := x - 'id'; r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', '4821', 'deliveries', jsonb_build_array(d1))); if r like 'ERR%' then v := v || ' again ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K9' || v); end if;

  -- K10 a repair: joined once per bill, several bills for one repair
  v := '';
  insert into public.mt_jobs (organisation_id, location_id, title, status, fixed_at, reported_by, fixed_by) values (org, loc, 'Walk-in fridge', 'fixed', t0, uo, uo) returning id into job;
  update public.mt_jobs q set status = 'fixed', fixed_at = t0 where q.id = job;
  insert into public.mt_job_costs (organisation_id, location_id, job_id, cost_pence) values (org, loc, job, 20000);
  if pg_temp.as_user(uo, format('select public.fin_open_repairs(%L, %L)', org, loc))::jsonb #>> '{0,estimate_pence}' is distinct from '20000' then v := v || ' list ' || pg_temp.as_user(uo, format('select public.fin_open_repairs(%L, %L)', org, loc)); end if;
  x := x || jsonb_build_object('line', 'repairs', 'area', 'shared', 'supplier_name', 'Cool Co', 'net_pence', 23500);
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'R1', 'repair', job)); if r like 'ERR%' then v := v || ' ' || r; else b := r::uuid; end if;
  if pg_temp.read(uo, org, b) #>> '{repair,title}' is distinct from 'Walk-in fridge' then v := v || ' read'; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'R2', 'net_pence', 100, 'repair', job)); if r like 'ERR%' then v := v || ' second ' || r; end if;
  r := pg_temp.bill(uo, org, x || jsonb_build_object('reference', 'R3', 'repair', gen_random_uuid())); if r not like 'ERR:22023%' then v := v || ' unknown ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K10' || v); end if;

  -- K11 who: a head chef does not, a manager of the other property does not, business B does not, nor without two-step sign-in
  v := '';
  foreach cid2 in array array[uc, ug, ub] loop
    r := pg_temp.chk(cid2, org, b2, '{"lines": []}'); if r not like 'ERR:42501%' and r not like 'ERR:22023:That bill was not found%' then v := v || ' check ' || r; end if;
    r := pg_temp.decide(cid2, org, b2, gen_random_uuid()::text, 'short', 'credit'); if r not like 'ERR:42501%' and r not like 'ERR:22023:That bill was not found%' then v := v || ' decide ' || r; end if;
    r := pg_temp.as_user(cid2, format('select public.fin_join_credit(%L, %L, null, null)', org, cn)); if r not like 'ERR:42501%' and r not like 'ERR:22023:That bill was not found%' then v := v || ' join ' || r; end if;
    r := pg_temp.as_user(cid2, format('select public.fin_open_deliveries(%L, %L)', org, loc)); if r not like 'ERR:42501%' then v := v || ' open ' || r; end if;
    r := pg_temp.as_user(cid2, format('select public.fin_open_repairs(%L, %L)', org, loc)); if r not like 'ERR:42501%' then v := v || ' repairs ' || r; end if;
    r := pg_temp.as_user(cid2, format('select public.fin_credits_to_chase(%L, %L)', org, loc)); if r not like 'ERR:42501%' then v := v || ' credits ' || r; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_open_deliveries(%L)', org)); if r <> '[]' then v := v || ' other property ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_check_bill(%L, %L, null, %L)', org, b2, '{"lines": []}'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' aal1 ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K11' || v); end if;

  if cardinality(fails) = 0 then raise exception 'FINANCE BILL CHECK TESTS PASSED (%/11)', passed; end if;
  raise exception 'FINANCE BILL CHECK TESTS FAILED (%/11): %', passed, array_to_string(fails, '; ');
end
$t$;
