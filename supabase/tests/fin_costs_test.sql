-- Taventra Hub · Finance 3/6: bills and regular monthly costs.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 3.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE COSTS TESTS PASSED (15/15)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid;
  v text; r text; n bigint; b1 uuid; b2 uuid; c1 uuid; c2 uuid; sup_b uuid; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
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
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_b);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin kitchen', 'kitchen') returning id into d_kt;

  -- People: ug is the general manager of Site A only; ud is a department manager in its kitchen.
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'general_manager'), (ud, 'department_manager')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, case when m.user_id = ud then d_kt end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, ud);

  execute $f$
    create function pg_temp.bill(p_uid uuid, p_org uuid, p jsonb, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_bill(%L, %L)', p_org,
        '{"supplier_name": "Acme", "bill_date": "2026-03-10", "area": "shared", "line": "marketing", "net_pence": 10000, "vat_pence": 2000}'::jsonb || p), p_aal);
    $b$;
    create function pg_temp.cost(p_org uuid, p_loc uuid, p_month date, p_line text) returns bigint language plpgsql as $b$
    begin
      perform private.fin_work_out_month(p_org, p_loc, p_month);
      return (select sum(r.amount_pence)::bigint from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not distinct from p_loc and r.month = p_month and r.line = p_line);
    end
    $b$ $f$;

  -- Business A: Finance and Stock. Business B: Finance only.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org, 'module', 'finance', 'manual'), (org, 'module', 'stock', 'manual'), (org_b, 'module', 'finance', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org, 'stock'), (org_b, 'finance');
  insert into public.suppliers (organisation_id, name) values (org_b, 'B supplies') returning id into sup_b;

  -- C1 splitting: the parts add back exactly and differ by a penny at most
  v := '';
  select string_agg(x, ' ') into r from (
    select 'months ' || count(*) || ' sum ' || sum(s.pence) || ' spread ' || max(s.pence) - min(s.pence) as x
    from (values (1000000::bigint), (1200000), (1), (-1000000)) a(p) cross join lateral private.fin_spread(a.p, '2026-01-01', '2026-12-01') s
    group by a.p order by a.p) y;
  if r is distinct from 'months 12 sum -1000000 spread 1 months 12 sum 1 spread 1 months 12 sum 1000000 spread 1 months 12 sum 1200000 spread 0' then v := v || ' ' || coalesce(r, 'none'); end if;
  if (select array_agg(month order by month) from private.fin_spread(5, '2026-12-15', '2027-01-20')) <> array['2026-12-01', '2027-01-01']::date[] then v := v || ' months;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C1' || v); end if;

  -- C2 the same bill twice; the reference is free again after it is voided
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'reference', 'INV-7'));
  if r like 'ERR%' then v := v || ' first ' || r; else b1 := r::uuid; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'reference', ' inv-7 ', 'supplier_name', 'ACME '));
  if r not like 'ERR:22023%already%' then v := v || ' twice ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b1, 'Entered twice'));
  if r like 'ERR%' then v := v || ' void ' || r; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'reference', 'INV-7'));
  if r like 'ERR%' then v := v || ' after void ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C2' || v); end if;

  -- C3 a figure another part of Taventra counts
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'stock_food', 'area', 'food_drink'));
  if r not like 'ERR:22023:Stock purchases for Site A come from Stock. Change this in Finance settings to use bills instead.%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('line', 'stock_food', 'area', 'food_drink'));
  if r not like 'ERR:22023:Stock purchases for%' then v := v || ' whole business ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Milk', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 500, 'from_month', '2026-01-01')));
  if r not like 'ERR:22023:Stock purchases for%' then v := v || ' regular ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'stock', 'bills'));
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'line', 'stock_food', 'area', 'food_drink'));
  if r like 'ERR%' or pg_temp.cost(org, loc2, '2026-03-01', 'stock_food') is distinct from 10000 then v := v || ' owned by bills ' || r; end if;
  -- owned elsewhere later: the bill stays on record and is not counted as well
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'stock', 'stock'));
  if pg_temp.cost(org, loc2, '2026-03-01', 'stock_food') is not null then v := v || ' counted twice;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C3' || v); end if;

  -- C4 a credit note reduces the line
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'net_pence', 2500, 'vat_pence', 500, 'is_credit', true))
    || pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2));
  if r like '%ERR%' or pg_temp.cost(org, loc2, '2026-03-01', 'marketing') is distinct from 7500 then
    v := v || ' ' || r || ' ' || coalesce(pg_temp.cost(org, loc2, '2026-03-01', 'marketing')::text, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C4' || v); end if;

  -- C5 something bought to use for years stays out of profit
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'line', 'it', 'is_capital', true));
  if r not like 'ERR%' and pg_temp.cost(org, loc2, '2026-03-01', 'it') is null then passed := passed + 1; else fails := fails || ('C5 ' || r); end if;

  -- C6 properties and businesses kept apart
  v := '';
  if pg_temp.bill(ug, org, jsonb_build_object('location_id', loc2)) not like 'ERR:42501%' then v := v || ' Site Two;'; end if;
  if pg_temp.bill(ug, org, '{}') not like 'ERR:42501%' then v := v || ' whole business;'; end if;
  if pg_temp.bill(ub, org, jsonb_build_object('location_id', loc)) not like 'ERR:42501%' then v := v || ' business B writes;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc_b)) not like 'ERR:42501%' then v := v || ' property of B;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'supplier_id', sup_b)) not like 'ERR:22023%' then v := v || ' supplier of B;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc), 'aal1') not like 'ERR:42501%' then v := v || ' aal1;'; end if;
  b2 := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'line', 'admin'))::uuid;
  if pg_temp.bill(ug, org, jsonb_build_object('id', b2, 'location_id', loc)) not like 'ERR:%' then v := v || ' takes over a bill;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_void_bill(%L, %L, %L)', org, b2, 'Not mine')) not like 'ERR:%' then v := v || ' voids at Site Two;'; end if;
  r := pg_temp.as_user(ug, format('select count(*) || %L || bool_and(location_id = %L) from public.fin_bills(%L, null, %L, %L)', ' ', loc, org, '2026-01-01', '2026-12-01'));
  if r <> '2 true' then v := v || ' reads ' || r; end if;
  if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, %L, %L, %L)', org, loc2, '2026-01-01', '2026-12-01')) not like 'ERR:42501%' then v := v || ' reads Site Two;'; end if;
  if pg_temp.as_user(ub, format('select count(*) from public.fin_bills(%L, null, %L, %L)', org, '2026-01-01', '2026-12-01')) not like 'ERR:42501%' then v := v || ' B reads;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C6' || v); end if;

  -- C7 looking is not writing
  v := '';
  delete from public.role_permissions rp using public.roles r2 where r2.id = rp.role_id and r2.organisation_id = org
    and r2.key = 'general_manager' and rp.permission_key = 'finance.bills';
  if pg_temp.bill(ug, org, jsonb_build_object('location_id', loc)) not like 'ERR:42501%' then v := v || ' writes;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Rent', 'line', 'rent', 'net_pence', 500, 'from_month', '2026-01-01'))) not like 'ERR:42501%' then v := v || ' regular;'; end if;
  if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, %L, %L, %L)', org, loc, '2026-01-01', '2026-12-01')) like 'ERR%' then v := v || ' cannot read;'; end if;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, id, 'finance.bills' from public.roles where organisation_id = org and key = 'general_manager';
  if v = '' then passed := passed + 1; else fails := fails || ('C7' || v); end if;

  -- C8 a voided bill stays, with who and why
  v := '';
  if not exists (select 1 from private.fin_bills where id = b1 and voided_by = uo and void_reason = 'Entered twice' and net_pence = 10000) then v := v || ' not kept;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b2, '  ')) not like 'ERR:22023%' then v := v || ' no reason;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('id', b1, 'location_id', loc)) not like 'ERR:22023%' then v := v || ' changed after void;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C8' || v); end if;

  -- C9 no amounts in the audit log
  v := '';
  if not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_bills' and entity_id = b1) then v := v || ' no rows;'; end if;
  if exists (select 1 from public.audit_logs where organisation_id = org and entity_type like 'fin_%' and (changes - 'fields') <> '{}') then v := v || ' amounts;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C9' || v); end if;

  -- C10 regular costs: a new amount ends the old row; ending; rules for each line
  v := '';
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Rent', 'line', 'rent', 'net_pence', 180000, 'from_month', '2026-01-01')));
  if r like 'ERR%' then v := v || ' save ' || r; else c1 := r::uuid; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('id', c1, 'location_id', loc, 'name', 'Rent', 'line', 'rent', 'net_pence', 190000, 'from_month', '2026-04-01')));
  if r like 'ERR%' then v := v || ' change ' || r; else c2 := r::uuid; end if;
  if c2 = c1 or (pg_temp.cost(org, loc, '2025-12-01', 'rent') is null and pg_temp.cost(org, loc, '2026-03-01', 'rent') = 180000
     and pg_temp.cost(org, loc, '2026-04-01', 'rent') = 190000) is not true then v := v || ' amounts by month;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, %L, %L)', org, c2, '2026-06-01'));
  if r like 'ERR%' or pg_temp.cost(org, loc, '2026-06-01', 'rent') is distinct from 190000 or pg_temp.cost(org, loc, '2026-07-01', 'rent') is not null then v := v || ' end ' || r; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'tax')) not like 'ERR:22023%' then v := v || ' tax of a property;'; end if;
  if pg_temp.bill(uo, org, '{"line": "tax"}') like 'ERR%' then v := v || ' tax of the business;'; end if;
  if pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'line', 'depreciation')) not like 'ERR:42501%' then v := v || ' depreciation by a property manager;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'from_month', '2026-01-01', 'to_month', '2029-01-01')) not like 'ERR:22023%' then v := v || ' 37 months;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'from_month', '2026-01-01', 'to_month', '2028-12-01', 'line', 'it')) like 'ERR%' then v := v || ' 36 months;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'energy', 'area', 'spa')) not like 'ERR:22023%' then v := v || ' energy of the spa;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'sales_rooms')) not like 'ERR:22023%' then v := v || ' sales line;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'net_pence', 0)) not like 'ERR:22023%' then v := v || ' nothing;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'one_off', true)) not like 'ERR:22023%' then v := v || ' one-off without a reason;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C10' || v); end if;

  -- C11 typed wages: only someone who can see pay writes or reads them
  v := '';
  if pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'spa')) not like 'ERR:42501%' then v := v || ' general manager writes;'; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'spa', 'net_pence', 777700, 'note', 'Sam only'));
  if r like 'ERR%' then v := v || ' owner ' || r; end if;
  if pg_temp.as_user(ug, format('select string_agg(to_jsonb(x)::text, %L) from public.fin_bills(%L, %L, %L, %L) x', ' ', org, loc, '2026-01-01', '2026-12-01')) ~ '(777700|Sam only)' then v := v || ' general manager reads;'; end if;
  if pg_temp.as_user(uo, format('select string_agg(to_jsonb(x)::text, %L) from public.fin_bills(%L, %L, %L, %L) x', ' ', org, loc, '2026-01-01', '2026-12-01')) !~ '777700' then v := v || ' owner cannot read;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C11' || v); end if;

  -- C12 a wages bill is left out of what others see, and nothing says that it exists
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'spa', 'supplier_name', 'Jane Secret', 'reference', 'PAY-1'));
  if r like 'ERR%' then v := v || ' owner ' || r; end if;
  if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, %L, %L, %L) where line in (%L, %L)', org, loc, '2026-01-01', '2026-12-01', 'wages', 'employer_costs')) <> '0' then v := v || ' listed;'; end if;
  r := pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'supplier_name', 'jane secret', 'reference', 'pay-1')); if r like 'ERR%' then v := v || ' given away by its reference ' || r; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'people', 5)) not like 'ERR:22023%' then v := v || ' people;'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Sam', 'line', 'wages', 'area', 'spa', 'net_pence', 500, 'from_month', '2026-01-01')));
  if pg_temp.as_user(ug, format('select count(*) from public.fin_regular_costs(%L, %L) where line = %L', org, loc, 'wages')) <> '0' then v := v || ' regular listed;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C12' || v); end if;

  -- C13 the same reference: at another property nobody is told; the owner, who covers both, is; a credit note may quote it
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Two Ltd', 'reference', 'T-1')); if r like 'ERR%' then v := v || ' first ' || r; end if;
  r := pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'supplier_name', 'two ltd', 'reference', 't-1')); if r like 'ERR%' then v := v || ' given away ' || r; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Two Ltd', 'reference', 'T-1')) not like 'ERR:22023%already%' then v := v || ' owner not told;'; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Two Ltd', 'reference', 'T-1', 'is_credit', true)); if r like 'ERR%' then v := v || ' credit note ' || r; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Two Ltd', 'reference', 'T-1', 'is_credit', true)) not like 'ERR:22023%already%' then v := v || ' credit note twice;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C13' || v); end if;

  -- C14 dates that are not real ones
  v := '';
  foreach r in array array['infinity', '-infinity', '0001-01-01', '2990-01-01'] loop
    if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', r)) not like 'ERR:22023%' then v := v || ' bill ' || r; end if;
    if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'due_date', r)) not like 'ERR:22023%' then v := v || ' due ' || r; end if;
    if pg_temp.as_user(uo, format('select count(*) from public.fin_bills(%L, %L, %L, %L)', org, loc, r, r)) not like 'ERR:22023%' then v := v || ' list ' || r; end if;
    if pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Odd', 'line', 'it', 'net_pence', 5, 'from_month', r))) not like 'ERR:22023%' then v := v || ' regular ' || r; end if;
    if pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Odd', 'line', 'it', 'net_pence', 5, 'from_month', '2026-01-01', 'to_month', r))) not like 'ERR:22023%' then v := v || ' regular to ' || r; end if;
    if pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, %L, %L)', org, c2, r)) not like 'ERR:22023%' then v := v || ' end ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('C14' || v); end if;

  -- C15 a credit note for stock is taken while Stock counts the purchases; an ordinary stock bill is not
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'stock_food', 'area', 'food_drink', 'is_credit', true, 'net_pence', 300)); if r like 'ERR%' then v := v || ' ' || r; end if;
  if pg_temp.cost(org, loc, '2026-03-01', 'stock_food') is distinct from -300 then v := v || ' counted as ' || coalesce(pg_temp.cost(org, loc, '2026-03-01', 'stock_food')::text, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C15' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE COSTS TESTS FAILED (%/15): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE COSTS TESTS PASSED (%/15)', passed;
end;
$t$;
