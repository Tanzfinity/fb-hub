-- Taventra Hub · Finance 3/6: bills and regular monthly costs.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 3.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE COSTS TESTS PASSED (23/23)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid;
  v text; r text; k text; n bigint; b1 uuid; b2 uuid; c1 uuid; c2 uuid; sup_b uuid; passed int := 0; fails text[] := '{}';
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
        '{"supplier_name": "Acme", "bill_date": "2026-03-10", "area": "shared", "line": "marketing", "net_pence": 10000, "vat_pence": 2000, "same_ok": true}'::jsonb || p), p_aal);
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
  if r not like 'ERR:22023:Stock purchases for Site A come from Stock. Choose its delivery, or change this in Finance settings to use bills instead.%' then v := v || ' ' || r; end if;
  r := pg_temp.bill(uo, org, jsonb_build_object('line', 'stock_food', 'area', 'food_drink'));
  if r not like 'ERR:22023:Stock purchases for%' then v := v || ' whole business ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'name', 'Milk', 'line', 'stock_food', 'area', 'food_drink', 'net_pence', 500, 'from_month', '2026-01-01')));
  if r not like 'ERR:22023:Stock purchases for%' then v := v || ' regular ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'stock', 'bills'));
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'line', 'stock_food', 'area', 'food_drink'));
  if r like 'ERR%' or pg_temp.cost(org, loc2, '2026-03-01', 'stock_food') is distinct from 10000 then v := v || ' owned by bills ' || r; end if;
  -- owned elsewhere later: the bill stays on record and is not counted as well
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc2, 'stock', 'stock'));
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
  if regexp_replace(pg_temp.as_user(ug, format('select string_agg(to_jsonb(x)::text, %L) from public.fin_bills(%L, %L, %L, %L) x', ' ', org, loc, '2026-01-01', '2026-12-01')), '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~ '(777700|Sam only)' then v := v || ' general manager reads;'; end if;
  if pg_temp.as_user(uo, format('select string_agg(to_jsonb(x)::text, %L) from public.fin_bills(%L, %L, %L, %L) x', ' ', org, loc, '2026-01-01', '2026-12-01')) !~ '777700' then v := v || ' owner cannot read;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C11' || v); end if;

  -- C12 a wages bill is left out of what others see, and nothing says that it exists
  v := '';
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'spa', 'supplier_name', 'Jane Secret', 'reference', 'PAY-1'));
  if r like 'ERR%' then v := v || ' owner ' || r; end if;
  if pg_temp.as_user(ug, format('select count(*) from public.fin_bills(%L, %L, %L, %L) where line in (%L, %L)', org, loc, '2026-01-01', '2026-12-01', 'wages', 'employer_costs')) <> '0' then v := v || ' listed;'; end if;
  r := pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'supplier_name', 'jane secret', 'reference', 'pay-1')); if r like 'ERR%' then v := v || ' given away by its reference ' || r; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'people', 5)) not like 'ERR:22023%' then v := v || ' people on another line;'; end if;
  foreach k in array array['0', '-1', '2.5', '100001'] loop
    if pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'spa', 'people', k)) not like 'ERR:22023%' then v := v || ' ' || k || ' people;'; end if;
  end loop;
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'employer_costs', 'area', 'spa', 'reference', 'PAY-2', 'people', 7));
  if r like 'ERR%' then v := v || ' seven people ' || r;
  elsif pg_temp.as_user(uo, format('select people from public.fin_bills(%L, %L, %L, %L) where id = %L', org, loc, '2026-01-01', '2026-12-01', r)) <> '7' then v := v || ' number not listed;'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Sam', 'line', 'wages', 'area', 'spa', 'net_pence', 500, 'from_month', '2026-01-01', 'people', 6)));
  if pg_temp.as_user(uo, format('select people from public.fin_regular_costs(%L, %L) where line = %L', org, loc, 'wages')) <> '6' then v := v || ' regular number;'; end if;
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
  -- alone it says nothing of what was used, which is never minus; beside a delivery it comes off
  if pg_temp.cost(org, loc, '2026-03-01', 'stock_food') is not null then v := v || ' alone ' || pg_temp.cost(org, loc, '2026-03-01', 'stock_food'); end if;
  with i as (insert into public.st_items (organisation_id, location_id, name, category, unit, unit_cost_pence) values (org, loc, 'Flour C15', 'food', 'each', 100) returning *)
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, occurred_at) select org, loc, i.id, 'delivery', 10, 10, 100, '2026-03-05 09:00+00' from i;
  if pg_temp.cost(org, loc, '2026-03-01', 'stock_food') is distinct from 700 then v := v || ' counted as ' || coalesce(pg_temp.cost(org, loc, '2026-03-01', 'stock_food')::text, 'none'); end if;
  delete from public.st_movements m using public.st_items i where i.id = m.item_id and i.location_id = loc and i.name = 'Flour C15'; delete from public.st_items i where i.location_id = loc and i.name = 'Flour C15';
  if v = '' then passed := passed + 1; else fails := fails || ('C15' || v); end if;

  -- C16 typed sales of a month: who may, what is accepted, and never into the figure of another source
  v := '';
  if pg_temp.as_user(ud, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc, 'sales_rooms', '2026-03-01')) not like 'ERR:42501%' then v := v || ' no permission;'; end if;
  if pg_temp.as_user(ug, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc2, 'sales_rooms', '2026-03-01')) not like 'ERR:42501%' then v := v || ' other property;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_sales(%L, null, %L, %L, 100)', org, 'sales_rooms', '2026-03-01')) not like 'ERR:22023%' then v := v || ' no property;'; end if;
  if pg_temp.as_user(ub, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc, 'sales_rooms', '2026-03-01')) not like 'ERR:42501%' then v := v || ' business B;'; end if;
  if pg_temp.as_user(ub, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org_b, loc, 'sales_rooms', '2026-03-01')) not like 'ERR:42501%' then v := v || ' property of A;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc, 'sales_rooms', '2026-03-01'), 'aal1') not like 'ERR:42501%' then v := v || ' aal1;'; end if;
  foreach r in array array['sales_rooms|2026-03-01|-1', 'sales_rooms|2040-03-01|1', 'sales_rooms|infinity|1', 'rent|2026-03-01|1', 'sales_lottery|2026-03-01|1', 'sales_rooms|2026-03-01|100000000001'] loop
    if pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, %L)', org, loc, split_part(r, '|', 1), split_part(r, '|', 2), split_part(r, '|', 3))) not like 'ERR:22023%' then v := v || ' accepted ' || r; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_save_sales(%L, %L, %L, %L, 123456)', org, loc, 'sales_rooms', '2026-03-20')); if r <> '' then v := v || ' save ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 777)', org, loc2, 'sales_rooms', '2026-03-01'));
  r := pg_temp.as_user(ug, format('select string_agg(figure || %L || month || %L || net_pence, %L) from public.fin_sales(%L, null, %L, %L)', ' ', ' ', ',', org, '2026-01-01', '2026-12-01'));
  if r <> 'sales_rooms 2026-03-01 123456' then v := v || ' list ' || r; end if;
  if pg_temp.as_user(ub, format('select count(*) from public.fin_sales(%L, null, %L, %L)', org, '2026-01-01', '2026-12-01')) not like 'ERR:42501%' then v := v || ' read by B;'; end if;
  if exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_sales' and ((changes - 'fields') <> '{}' or regexp_replace(changes::text, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g') ~ '123456'))
     or not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_sales') then v := v || ' audit;'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'sales_spa', 'takings'));
  if pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc, 'sales_spa', '2026-03-01')) not like 'ERR:22023%takings%' then v := v || ' typed beside chosen takings;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, null, 123456)', org, loc, 'sales_rooms', '2026-03-01')); if r <> '' then v := v || ' remove ' || r; end if;
  if pg_temp.as_user(uo, format('select count(*) from public.fin_sales(%L, %L, %L, %L)', org, loc, '2026-01-01', '2026-12-01')) <> '0' then v := v || ' not removed;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C16' || v); end if;

  -- C17 changing who counts a figure lists the bills, regular costs and typed sales that would stop counting, and changes nothing until confirmed
  v := '';
  execute $f$
    create function pg_temp.src(p_uid uuid, p_org uuid, p_loc uuid, p_figure text, p_owner text, p_from text, p_confirm boolean) returns text language plpgsql as $b$
    declare d text; m text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      perform set_config('role', 'authenticated', true);
      perform public.fin_set_source(p_org, p_loc, p_figure, p_owner, null, p_from::date, p_confirm);
      perform set_config('role', 'none', true);
      return 'saved';
    exception when others then
      get stacked diagnostics d = pg_exception_detail, m = message_text;
      perform set_config('role', 'none', true);
      return sqlstate || ' ' || m || ' ' || coalesce(d, '');
    end $b$ $f$;
  delete from private.fin_bills where organisation_id = org;
  delete from private.fin_regular_costs where organisation_id = org;
  delete from private.fin_sources where organisation_id = org;
  perform pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'cleaning', 'supplier_name', 'Year contract', 'bill_date', '2026-01-01', 'to_month', '2026-12-01'));
  perform pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'cleaning', 'supplier_name', 'January only', 'bill_date', '2026-01-05'));
  perform pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'line', 'cleaning', 'supplier_name', 'Site Two', 'bill_date', '2026-08-05'));
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Window cleaner', 'line', 'cleaning', 'net_pence', 100, 'from_month', '2026-02-01')));
  r := pg_temp.src(uo, org, loc, 'cleaning', 'stock', '2026-07-01', false);
  if r not like '22023 %stop counting%Year contract%Window cleaner%' or r ~ 'January only|Site Two|pence' then v := v || ' list ' || r; end if;
  if exists (select 1 from private.fin_sources where location_id = loc) then v := v || ' saved without confirming;'; end if;
  r := pg_temp.src(uo, org, loc, 'cleaning', 'stock', '2026-07-01', true); if r <> 'saved' then v := v || ' confirmed ' || r; end if;
  -- the same choice again stops nothing more; taking it back neither
  r := pg_temp.src(uo, org, loc, 'cleaning', 'stock', '2026-08-01', false); if r <> 'saved' then v := v || ' again ' || r; end if;
  r := pg_temp.src(uo, org, loc, 'cleaning', null, '2026-07-01', false); if r <> 'saved' then v := v || ' taken back ' || r; end if;
  r := pg_temp.src(uo, org, loc, 'cleaning', 'bills', null, false); if r <> 'saved' then v := v || ' to bills ' || r; end if;
  if pg_temp.src(uo, org, loc, 'cleaning', 'none', '2027-01-01', false) not like '22023%Window cleaner%' then v := v || ' to none;'; end if;
  -- credit notes for stock still come off what Stock counts
  perform pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'stock_food', 'area', 'food_drink', 'supplier_name', 'Butcher', 'is_credit', true));
  r := pg_temp.src(uo, org, loc, 'stock', 'stock', null, false); if r <> 'saved' then v := v || ' credit note ' || r; end if;
  if pg_temp.src(uo, org, loc, 'stock', 'none', null, false) not like '22023%Butcher%' then v := v || ' credit note to none;'; end if;
  -- typed sales
  perform pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc, 'sales_rooms', '2026-03-01'));
  if pg_temp.src(uo, org, loc, 'sales_rooms', 'takings', null, false) not like '22023%2026-03-01%' then v := v || ' typed sales;'; end if;
  r := pg_temp.src(uo, org, loc, 'sales_rooms', 'typed', null, false); if r <> 'saved' then v := v || ' stay typed ' || r; end if;
  -- typed wages: somebody without pay access cannot choose, and is not told that there are any
  perform pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'line', 'wages', 'area', 'shared', 'supplier_name', 'Payroll of Pat'));
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.manage' from public.roles where organisation_id = org and key = 'general_manager' on conflict do nothing;
  r := pg_temp.src(ug, org, loc, 'wages', 'none', null, false); if r not like '42501%' or r ~ 'Payroll|2026' then v := v || ' wages without pay access ' || r; end if;
  if pg_temp.src(uo, org, loc, 'wages', 'none', null, false) not like '22023%Payroll of Pat%' then v := v || ' wages;'; end if;
  -- somebody who sees every wage in the list is not told of costs they cannot see
  r := pg_temp.src(uo, org, loc, 'wages', 'none', null, false); if r not like '%"pay_costs": false%' then v := v || ' hidden costs for a pay reader ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C17' || v); end if;

  -- C18 a regular cost is changed once from each row: whatever is sent, a month has one amount
  v := '';
  delete from private.fin_regular_costs where organisation_id = org;
  execute $f$
    create function pg_temp.rent(p_uid uuid, p_org uuid, p_loc uuid, p_id text, p_pence bigint, p_from text) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select public.fin_save_regular_cost(%L, %L)', p_org, jsonb_strip_nulls(jsonb_build_object('id', p_id, 'location_id', p_loc,
        'name', 'Rent', 'line', 'rent', 'net_pence', p_pence, 'from_month', p_from))));
    $b$ $f$;
  c1 := pg_temp.rent(uo, org, loc, null, 100, '2026-06-01')::uuid;
  c2 := pg_temp.rent(uo, org, loc, c1::text, 200, '2026-07-01')::uuid;
  -- the same form again, and a third change sent from a page that still shows the first row
  if pg_temp.rent(uo, org, loc, c1::text, 200, '2026-07-01') not like 'ERR:22023%already changed%' then v := v || ' sent twice;'; end if;
  if pg_temp.rent(uo, org, loc, c1::text, 300, '2026-09-01') not like 'ERR:22023%already changed%' then v := v || ' from the old row;'; end if;
  if pg_temp.rent(uo, org, loc, c1::text, 300, '2026-06-01') not like 'ERR:22023%already changed%' then v := v || ' from the old row, its first month;'; end if;
  r := pg_temp.rent(uo, org, loc, c2::text, 300, '2026-09-01'); if r like 'ERR%' then v := v || ' from the new row ' || r; else c2 := r::uuid; end if;
  r := pg_temp.as_user(ug, format('select string_agg(net_pence || %L || (replaced_by is not null), %L order by from_month) from public.fin_regular_costs(%L, %L)', ' ', ',', org, loc));
  if r is distinct from '100 true,200 true,300 false' then v := v || ' list ' || r; end if;
  -- a change that starts before the row does takes those months from the rows before it
  r := pg_temp.rent(uo, org, loc, c2::text, 400, '2026-08-01'); if r like 'ERR%' then v := v || ' earlier ' || r; end if;
  select string_agg(extract(month from m) || ':' || (select coalesce(string_agg(c.net_pence::text, '+'), 'none') from private.fin_regular_costs c
    where c.location_id = loc and c.from_month <= m and (c.to_month is null or c.to_month >= m)), ' ' order by m) into r
  from generate_series(date '2026-05-01', '2026-10-01', interval '1 month') m;
  if r is distinct from '5:none 6:100 7:200 8:400 9:400 10:400' then v := v || ' by month ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C18' || v); end if;

  -- C19 a form that was opened before somebody else saved never overwrites what they saved
  v := '';
  b1 := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'supplier_name', 'Stale Ltd'))::uuid;
  execute format('select pg_temp.as_user(%L, %L)', uo, format('select seen from public.fin_bills(%L, %L, %L, %L) where id = %L', org, loc, '2026-01-01', '2026-12-01', b1)) into k;
  if k like 'ERR%' or k = '' then v := v || ' no version ' || k; end if;
  r := pg_temp.bill(ug, org, jsonb_build_object('id', b1, 'seen', k, 'location_id', loc, 'supplier_name', 'Stale Ltd', 'net_pence', 20000)); if r like 'ERR%' then v := v || ' first ' || r; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('id', b1, 'seen', k, 'location_id', loc, 'supplier_name', 'Stale Ltd', 'net_pence', 30000)) not like 'ERR:22023%changed%' then v := v || ' second save;'; end if;
  if pg_temp.bill(uo, org, jsonb_build_object('id', b1, 'location_id', loc, 'supplier_name', 'Stale Ltd', 'net_pence', 30000)) not like 'ERR:22023%changed%' then v := v || ' without a version;'; end if;
  if (select net_pence from private.fin_bills where id = b1) is distinct from 20000 then v := v || ' overwritten;'; end if;
  delete from private.fin_sources where location_id = loc and figure = 'sales_other';
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100, null)', org, loc, 'sales_other', '2026-04-01')); if r <> '' then v := v || ' sales ' || r; end if;
  -- saved twice: the amount is already there
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100, null)', org, loc, 'sales_other', '2026-04-01')); if r <> '' then v := v || ' the same again ' || r; end if;
  foreach r in array array['200, null', 'null, 50', '200, 50'] loop
    if pg_temp.as_user(ug, format('select public.fin_save_sales(%L, %L, %L, %L, %s)', org, loc, 'sales_other', '2026-04-01', r)) not like 'ERR:22023%changed%' then v := v || ' stale sales ' || r; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_save_sales(%L, %L, %L, %L, 200, 100)', org, loc, 'sales_other', '2026-04-01')); if r <> '' then v := v || ' fresh sales ' || r; end if;
  if (select net_pence from private.fin_sales where location_id = loc and figure = 'sales_other' and month = '2026-04-01') is distinct from 200 then v := v || ' sales kept;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C19' || v); end if;

  -- C20 no month further ahead than the screens can open: 36 months from now
  v := '';
  for n, k in select x.n, (date_trunc('month', private.org_today(org)) + make_interval(months => x.n::integer))::date::text from (values (36), (37)) x(n) loop
    foreach r in array array[
      pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'from_month', k)),
      pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'from_month', (k::date - interval '1 month')::date, 'to_month', k)),
      pg_temp.bill(uo, org, jsonb_build_object('location_id', loc, 'bill_date', k)),
      pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Far', 'line', 'it', 'net_pence', 5, 'from_month', k))),
      pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Far', 'line', 'it', 'net_pence', 5, 'from_month', '2026-01-01', 'to_month', k)))] loop
      if (r like 'ERR:22023%36 months%') is distinct from (n = 37) then v := v || ' ' || k || ' ' || r; end if;
    end loop;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('C20' || v); end if;

  -- C21 a cost that was changed is ended from its newest amount: an old page never leaves a month without a cost
  v := '';
  delete from private.fin_regular_costs where organisation_id = org;
  c1 := pg_temp.rent(uo, org, loc, null, 100, '2026-06-01')::uuid;
  c2 := pg_temp.rent(uo, org, loc, c1::text, 200, '2026-09-01')::uuid;
  foreach k in array array['2026-05-01', '2026-07-01', '2026-08-01', '2026-12-01'] loop
    r := pg_temp.as_user(ug, format('select public.fin_end_regular_cost(%L, %L, %L)', org, c1, k));
    if r not like 'ERR:22023%already changed%' then v := v || ' old row ' || k || ' ' || r; end if;
  end loop;
  if (select to_month from private.fin_regular_costs where id = c1) is distinct from '2026-08-01' then v := v || ' old row moved;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, %L, %L)', org, c2, '2026-10-01')); if r <> '' then v := v || ' newest ' || r; end if;
  if (select to_month from private.fin_regular_costs where id = c2) is distinct from '2026-10-01' then v := v || ' newest kept;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C21' || v); end if;

  -- C22 nothing can be entered at a closed property for the months after it closed
  v := '';
  c1 := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc2, 'name', 'Broadband', 'line', 'it', 'net_pence', 5, 'from_month', '2026-01-01')))::uuid;
  b1 := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2, 'from_month', '2026-01-01', 'to_month', '2026-12-01', 'supplier_name', 'Year Ltd'))::uuid;
  update public.locations set archived_at = '2026-10-20' where id = loc2;
  foreach k in array array['{"from_month": "2026-10-01"}', '{"from_month": "2026-08-01", "to_month": "2026-10-01"}', '{"bill_date": "2026-11-05", "from_month": "2026-10-01"}'] loop
    r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2) || k::jsonb); if r like 'ERR%' then v := v || ' bill ' || k || r; end if;
  end loop;
  foreach k in array array['{"from_month": "2026-11-01"}', '{"from_month": "2026-08-01", "to_month": "2026-11-01"}', '{"bill_date": "2026-11-05"}', '{"bill_date": "2026-11-05", "is_capital": true}'] loop
    r := pg_temp.bill(uo, org, jsonb_build_object('location_id', loc2) || k::jsonb); if r not like 'ERR:22023%closed in October 2026%' then v := v || ' bill ' || k || r; end if;
  end loop;
  for k, n in select * from (values ('{"from_month": "2026-09-01", "to_month": "2026-10-01"}', 1), ('{"from_month": "2026-09-01"}', 0), ('{"from_month": "2026-11-01", "to_month": "2026-11-01"}', 0)) x(k, n) loop
    r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc2, 'name', 'Final', 'line', 'it', 'net_pence', 5) || k::jsonb));
    if (r like 'ERR:22023%closed in October 2026%') is distinct from (n = 0) then v := v || ' cost ' || k || r; end if;
  end loop;
  -- what was there before it closed: only a month up to the closing one, and a bill can still be voided
  if pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, %L, %L)', org, c1, '2026-12-01')) not like 'ERR:22023%closed in October 2026%' then v := v || ' end after;'; end if;
  r := pg_temp.as_user(uo, format('select public.fin_end_regular_cost(%L, %L, %L)', org, c1, '2026-10-01')); if r <> '' then v := v || ' end ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_void_bill(%L, %L, %L)', org, b1, 'Closed')); if r <> '' then v := v || ' void ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc2, 'sales_other', '2026-10-01')); if r <> '' then v := v || ' sales ' || r; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 100)', org, loc2, 'sales_other', '2026-11-01')) not like 'ERR:22023%closed in October 2026%' then v := v || ' sales after;'; end if;
  -- the business itself and open properties are not held back
  r := pg_temp.bill(uo, org, jsonb_build_object('location_id', null, 'from_month', '2026-11-01')); if r like 'ERR%' then v := v || ' whole business ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C22' || v); end if;

  -- C23 "nothing was spent": £0 counts as entered until there is an amount; who may say it, and about what
  v := '';
  update public.locations set archived_at = null where id = loc2;
  k := 'select public.fin_set_nothing_spent(%L, %L, %L, %L, %L)';
  r := pg_temp.as_user(ug, format(k, org, loc, 'telephone', '2026-04-15', true)); if r like 'ERR:22023:Choose%' then r := pg_temp.as_user(ug, format(k, org, loc, 'laundry', '2026-04-15', true)); end if; if r <> '' then v := v || ' say ' || r; end if;
  n := pg_temp.cost(org, loc, '2026-04-01', 'laundry'); if n is distinct from 0 then v := v || ' not zero ' || coalesce(n::text, 'none'); end if;
  if (select string_agg(x.status || ' ' || x.source, ',') from private.fin_month_rows x where x.location_id = loc and x.month = '2026-04-01' and x.line = 'laundry') <> 'ok nothing_spent' then v := v || ' status;'; end if;
  if pg_temp.cost(org, loc, '2026-05-01', 'laundry') is not null then v := v || ' another month;'; end if;
  r := pg_temp.as_user(ug, format(k, org, loc, 'laundry', '2026-04-01', true)); if r <> '' then v := v || ' twice ' || r; end if;
  r := pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'line', 'laundry', 'bill_date', '2026-04-10')); if r like 'ERR%' then v := v || ' bill ' || r; else b1 := r::uuid; end if;
  n := pg_temp.cost(org, loc, '2026-04-01', 'laundry'); if n is distinct from 10000 then v := v || ' the bill counts ' || coalesce(n::text, 'none'); end if;
  if pg_temp.as_user(ug, format(k, org, loc, 'laundry', '2026-04-01', true)) not like 'ERR:22023:Something is entered%' then v := v || ' beside a bill;'; end if;
  -- a bill and its credit note are £0 that was entered
  r := pg_temp.bill(ug, org, jsonb_build_object('location_id', loc, 'line', 'laundry', 'bill_date', '2026-04-11', 'is_credit', true)); if r like 'ERR%' then v := v || ' credit ' || r; end if;
  n := pg_temp.cost(org, loc, '2026-04-01', 'laundry'); if n is distinct from 0 then v := v || ' credit note ' || coalesce(n::text, 'none'); end if;
  r := pg_temp.as_user(ug, format(k, org, loc, 'laundry', '2026-04-01', false)); if r <> '' then v := v || ' take back ' || r; end if;
  if exists (select 1 from private.fin_nothing_spent x where x.organisation_id = org) then v := v || ' still there;'; end if;
  for k, r in select * from (values
      ('wages|2026-04-01', 'ERR:42501%'), ('sales_rooms|2026-04-01', 'ERR:22023%'), ('memo_one_off|2026-04-01', 'ERR:22023%'), ('nonsense|2026-04-01', 'ERR:22023%'), ('tax|2026-04-01', 'ERR:22023%'),
      ('depreciation|2026-04-01', 'ERR:42501%'), ('employer_costs|2026-04-01', 'ERR:42501%'), ('laundry|' || (now() + interval '2 months')::date, 'ERR:22023%')) x(a, b) loop
    if pg_temp.as_user(ug, format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, loc, split_part(k, '|', 1), split_part(k, '|', 2))) not like r then v := v || ' ' || k; end if;
  end loop;
  k := 'select public.fin_set_nothing_spent(%L, %L, %L, %L)';
  if pg_temp.as_user(ud, format(k, org, loc, 'laundry', '2026-04-01')) not like 'ERR:42501%' or pg_temp.as_user(ub, format(k, org, loc, 'laundry', '2026-04-01')) not like 'ERR:42501%'
     or pg_temp.as_user(ug, format(k, org, null, 'laundry', '2026-04-01')) not like 'ERR:42501%' or pg_temp.as_user(uo, format(k, org, loc, 'laundry', '2026-04-01'), 'aal1') not like 'ERR:42501%'
     or pg_temp.as_user(ub, format(k, org_b, loc, 'laundry', '2026-04-01')) not like 'ERR:42501%' then v := v || ' who may;'; end if;
  r := pg_temp.as_user(uo, format(k, org, null, 'laundry', '2026-04-01')); if r <> '' then v := v || ' the business itself ' || r; end if;
  n := pg_temp.cost(org, null, '2026-04-01', 'laundry'); if n is distinct from 0 then v := v || ' business not zero;'; end if;
  -- a closed month stays as it is
  perform set_config('request.jwt.claims', '', true);
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, missing_days, closed_by, reason) values (org, loc, '2026-04-01', 1, 'locked', '[]', '{}', uo, 'Done');
  if pg_temp.as_user(uo, format(k, org, loc, 'laundry', '2026-04-01')) not like 'ERR%' then v := v || ' closed month;'; end if;
  if has_table_privilege('authenticated', 'private.fin_nothing_spent', 'select, insert, delete') or has_function_privilege('anon', 'public.fin_set_nothing_spent(uuid, uuid, text, date, boolean)', 'execute') then v := v || ' open;'; end if;
  if not exists (select 1 from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_nothing_spent') then v := v || ' audit;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('C23' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE COSTS TESTS FAILED (%/23): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE COSTS TESTS PASSED (%/23)', passed;
end;
$t$;
