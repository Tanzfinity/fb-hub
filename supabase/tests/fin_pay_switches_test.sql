-- Taventra Hub · Finance: nothing that somebody without pay access can do in Finance gives a small group's pay away.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md ("See wage totals").
-- Every person's pay of the month is a different power of two (1p, 2p, 4p, ...), so an amount says exactly whose pay is in it. One reader
-- with every Finance permission except pay tries everything that Finance lets them change. Everything they were ever shown is then compared
-- with everything else they were shown, also added together: two of those may only differ by the pay of nobody or of five people or more.
-- An agency's own bill in this test is 2^30 pence, far above every wage, so it is told apart from pay.
-- A new public.fin_* function that changes something, and is not tried here, fails S1.
-- Self-rolling-back. success → "FINANCE PAY SWITCHES TESTS PASSED (5/5)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; v text; r text; k text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  m0 constant date := '2026-06-01'; sites uuid[]; sp uuid; dk uuid; dr uuid; df uuid; bud uuid; bill uuid; cost uuid; imp uuid;
  acts text[]; a text; n int; done text[]; tried text[] := '{}'; bit_no int; sets bigint[]; big bigint; ok int; allowed text[] := '{}';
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
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org S', 'fin-s-' || sfx, '{hotel}', 'Home'));
  select id into org from public.organisations where slug = 'fin-s-' || sfx;
  insert into public.memberships (organisation_id, user_id, role_id) select org, ug, id from public.roles where organisation_id = org and key = 'general_manager';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select org, x from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'finance']) x on conflict do nothing;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, ro.id, x from public.roles ro cross join unnest(array['finance.view', 'finance.bills', 'finance.manage', 'finance.budget', 'finance.approve_budget', 'finance.wage_totals', 'locations.access_all', 'departments.access_all', 'locations.manage']) x
  where ro.organisation_id = org and ro.key = 'general_manager' and exists (select 1 from public.permissions p where p.key = x) on conflict do nothing;
  delete from public.role_permissions rp using public.roles ro where ro.id = rp.role_id and ro.organisation_id = org and ro.key = 'general_manager' and rp.permission_key = 'pay.manage';

  execute $f$
    create function pg_temp.person(p_org uuid, p_loc uuid, p_dep uuid, p_type text, p_pence int, p_dob date default null, p_emp text default 'full_time', p_start date default null)
    returns uuid language plpgsql as $b$
    declare u uuid := gen_random_uuid(); m uuid;
    begin
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
      values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'finp-' || u || '@example.test', now(), now(), now());
      insert into public.memberships (organisation_id, user_id, role_id)
      select p_org, u, r.id from public.roles r where r.organisation_id = p_org and r.key = 'team_member' returning id into m;
      insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (p_org, m, p_loc, p_dep, true);
      insert into public.staff_profiles (membership_id, organisation_id, employment_type, start_date) values (m, p_org, p_emp, p_start)
      on conflict (membership_id) do update set employment_type = excluded.employment_type, start_date = excluded.start_date;
      if p_dob is not null then
        insert into private.staff_personal (membership_id, organisation_id, date_of_birth) values (m, p_org, p_dob)
        on conflict (membership_id) do update set date_of_birth = excluded.date_of_birth;
      end if;
      if p_type is not null then
        insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (p_org, m, p_type, p_pence, '2024-01-01');
      end if;
      return m;
    end $b$;
    create function pg_temp.worked(p_m uuid, p_loc uuid, p_from timestamptz, p_hours numeric, p_status text default 'approved') returns void language sql as $b$
      insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method)
      select m.organisation_id, p_loc, m.id, p_from, p_from + make_interval(mins => (p_hours * 60)::int), p_status, 'manager' from public.memberships m where m.id = p_m;
    $b$;
    create function pg_temp.site(p_org uuid, p_gm uuid, p_name text) returns uuid language plpgsql as $b$
    declare l uuid;
    begin
      insert into public.locations (organisation_id, name) values (p_org, p_name) returning id into l;
      insert into public.employee_assignments (organisation_id, membership_id, location_id) select p_org, m.id, l from public.memberships m where m.organisation_id = p_org and m.user_id = p_gm;
      insert into public.departments (organisation_id, location_id, name, kind) values (p_org, l, 'Kit ' || p_name, 'kitchen'), (p_org, l, 'Desk ' || p_name, 'reception');
      insert into private.fin_not_used (organisation_id, location_id, line) select p_org, l, x from unnest(array['energy', 'rent', 'business_rates', 'insurance']) x;
      insert into private.fin_sources (organisation_id, location_id, figure, owner) select p_org, l, x, 'none'
      from unnest(array['sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other', 'stock', 'repairs']) x;
      return l;
    end $b$;
    create function pg_temp.dep(p_loc uuid, p_kind text) returns uuid language sql as $b$ select id from public.departments where location_id = p_loc and kind = p_kind $b$;
    -- What this person is shown about pay in one month, each amount apart: in the profit and loss, and in the budget that counts.
    create function pg_temp.shown(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns bigint[] language plpgsql as $b$
    declare t text;
    begin
      perform private.fin_work_out_month(p_org, p_loc, p_month);
      t := pg_temp.as_user(p_uid, format('select array_agg(amount_pence & 1073741823)::text from public.fin_profit_and_loss(%L, %L, %L, %L) where line in (%L, %L, %L) and amount_pence & 1073741823 <> 0', p_org, p_loc, p_month, p_month, 'wages', 'employer_costs', 'agency'));
      if t like 'ERR%' then raise exception 'shown: %', t; end if;
      return coalesce(nullif(t, ''), '{}')::bigint[];
    end $b$;
    -- Everything that adding some of them together says: amounts of different people only, since the total holds the parts as well.
    create function pg_temp.sums(p bigint[]) returns bigint[] language sql as $b$
      select array(select distinct coalesce(sum(p[i]), 0)::bigint from generate_series(0, (1 << cardinality(p)) - 1) s left join generate_series(1, cardinality(p)) i on s >> (i - 1) & 1 = 1
                   group by s having coalesce(sum(p[i]), 0) = coalesce(bit_or(p[i]), 0)) $b$;
    -- The smallest group of people that two of these amounts differ by, and the two amounts; null when none is smaller than five.
    create function pg_temp.small(p bigint[]) returns text language sql as $b$
      select format('%s and %s differ by the pay of %s', x, y, bit_count((x # y)::bit(48))) from unnest(p) x, unnest(p) y where x < y and bit_count((x # y)::bit(48)) < 5 order by bit_count((x # y)::bit(48)), x, y limit 1 $b$;
    -- One action, seen, and undone.
    create function pg_temp.try_out(p_uid uuid, p_sql text, p_org uuid, p_loc uuid, p_month date, out result text, out amounts bigint[]) language plpgsql as $b$
    begin
      begin
        result := pg_temp.as_user(p_uid, p_sql);
        amounts := pg_temp.shown(p_uid, p_org, p_loc, p_month);
        raise exception 'undo' using errcode = 'P0099';
      exception when sqlstate 'P0099' then null; end;
    end $b$ $f$;

  -- The properties. Two people in one department, and one more in a department of the same part, are the groups that a switch could uncover.
  --  1 six in the kitchen and one in the bar, five at the desk, two agency; 2 the same with five agency; 3 three without a department and one agency;
  --  4 typed wages of six people and one agency; 5 wages and agency from accounts
  for n in 1..5 loop
    sp := pg_temp.site(org, ug, 'Switch ' || n); sites := sites || sp; bit_no := 0;
    delete from private.fin_sources s where s.location_id = sp and s.figure = 'sales_food_drink';
    insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, sp, 'sales_food_drink', 'typed');
    insert into private.fin_not_used (organisation_id, location_id, line) values (org, sp, 'stock_food') on conflict do nothing;
    insert into public.departments (organisation_id, location_id, name, kind) values (org, sp, 'Bar ' || n, 'bar');
    for k, ok in select * from (values ('kitchen', case when n <= 3 then 6 else 0 end), ('bar', case when n <= 2 then 1 else 0 end), ('reception', case when n <= 2 then 5 else 0 end), ('none', case when n = 3 then 3 else 0 end),
                                       ('agency', case n when 1 then 2 when 2 then 5 when 5 then 0 else 1 end)) q(x, many) loop
      for i in 1..ok loop
        perform pg_temp.worked(pg_temp.person(org, sp, case when k = 'none' then null else pg_temp.dep(sp, case k when 'agency' then 'kitchen' else k end) end, 'hourly', (1 << bit_no), null, case k when 'agency' then 'agency' else 'full_time' end), sp, '2026-06-03 09:00+01', 1);
        bit_no := bit_no + 1;
      end loop;
    end loop;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, sites[4], 'wages', 'bills');
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sites[4], 'supplier_name', 'Payroll', 'bill_date', '2026-06-30', 'line', 'wages', 'area', 'food_drink', 'net_pence', 126, 'people', 6)));
  if r like 'ERR%' then raise exception 'typed wages: %', r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_import(p_org => %L, p_location => %L, p_file_name => %L, p_accounts => %L, p_matches => %L, p_people => 6, p_seen => %L)', org, sites[5], 'accounts.xlsx',
    '[{"key": "1", "code": "1", "name": "Wages", "amounts": {"2026-06-01": -63}}, {"key": "2", "code": "2", "name": "Temps", "amounts": {"2026-06-01": -64}}]',
    '[{"key": "1", "line": "wages", "area": "shared"}, {"key": "2", "line": "agency", "area": "shared"}]', private.fin_import_seen(org, sites[5])));
  if r like 'ERR%' then raise exception 'accounts: %', r; end if;

  -- S1 everything that changes something in Finance is tried below
  acts := array[
    -- a bill or a cost beside the clock, a credit note, and taking them away again
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''location_id'', @loc, ''supplier_name'', ''Any Agency'', ''bill_date'', ''2026-06-02'', ''line'', ''agency'', ''area'', ''food_drink'', ''net_pence'', 1073741824))',
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''location_id'', @loc, ''supplier_name'', ''Any Agency'', ''bill_date'', ''2026-06-02'', ''line'', ''agency'', ''area'', ''rooms'', ''net_pence'', 1073741824))',
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''supplier_name'', ''Any Agency'', ''bill_date'', ''2026-06-02'', ''line'', ''agency'', ''area'', ''shared'', ''net_pence'', 1073741824))',
    'fin_save_bill select public.fin_save_bill(@org, jsonb_build_object(''location_id'', @loc, ''supplier_name'', ''Payroll'', ''bill_date'', ''2026-06-02'', ''line'', ''wages'', ''area'', ''shared'', ''net_pence'', 1073741824, ''people'', 9))',
    'fin_save_regular_cost select public.fin_save_regular_cost(@org, jsonb_build_object(''location_id'', @loc, ''name'', ''Temps'', ''line'', ''agency'', ''area'', ''spa'', ''net_pence'', 1073741824, ''from_month'', ''2026-06-01''))',
    'fin_save_regular_cost select public.fin_save_regular_cost(@org, jsonb_build_object(''name'', ''Temps'', ''line'', ''agency'', ''area'', ''shared'', ''net_pence'', 1073741824, ''from_month'', ''2026-06-01''))',
    'fin_void_bill select public.fin_void_bill(@org, @bill, ''not ours'')',
    'fin_end_regular_cost select public.fin_end_regular_cost(@org, @cost, ''2026-05-01'')',
    'fin_save_sales select public.fin_save_sales(@org, @loc, ''sales_food_drink'', ''2026-06-01'', 500000)',
    'fin_set_nothing_spent select public.fin_set_nothing_spent(@org, @loc, ''laundry'', ''2026-06-01'')', 'fin_set_nothing_spent select public.fin_set_nothing_spent(@org, @loc, ''agency'', ''2026-06-01'')',
    'fin_set_closed_day select public.fin_set_closed_day(@org, @loc, ''2026-06-03'', ''closed'')',
    'fin_refresh select public.fin_refresh(@org, @loc, ''2026-06-01'', true)',
    'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 6}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 7}'')',
    'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 12}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"min_pay_group": 4}'')',
    'fin_save_settings select public.fin_save_settings(@org, ''{"pension_bp": 0}'')', 'fin_save_settings select public.fin_save_settings(@org, ''{"day_ends_at": "00:00", "year_start_month": 4}'')',
    'fin_save_company select public.fin_save_company(@org, null, ''Other Ltd'', 4)',
    'fin_set_location_company select public.fin_set_location_company(@org, @loc, (select id from private.fin_companies where organisation_id = @org limit 1))',
    'fin_set_month_status select public.fin_set_month_status(@org, @loc, ''2026-06-01'', ''locked'', ''because'', true)', 'fin_set_month_status select public.fin_set_month_status(@org, @loc, ''2026-06-01'', ''provisional'', ''because'')',
    'fin_set_import_people select public.fin_set_import_people(@org, @imp, 50, null)', 'fin_remove_import select public.fin_remove_import(@org, @imp)',
    'fin_import select public.fin_import(p_org => @org, p_location => @loc, p_file_name => ''a.xlsx'', p_accounts => ''[{"key": "9", "code": "9", "name": "Agency", "amounts": {"2026-06-01": 1}}]'', p_matches => ''[{"key": "9", "line": "agency", "area": "shared"}]'')',
    'fin_match_accounts select public.fin_match_accounts(@org, @loc, ''[{"key": "2", "line": "laundry", "area": "rooms"}]'', null)',
    -- a budget of its own is not in the profit and loss; S4 looks at what an approved one shows
    'fin_start_budget select public.fin_start_budget(@org, jsonb_build_object(''location_id'', @loc, ''year'', 2027, ''name'', ''Look'', ''from'', ''year_before''))',
    'fin_save_budget_lines select public.fin_save_budget_lines(@org, @bud, ''[{"area": "food_drink", "line": "agency", "remove": true, "seen": 1}]'')',
    'fin_save_budget_lines select public.fin_save_budget_lines(@org, @bud, ''[{"area": "food_drink", "line": "agency", "how": "typed", "months": [0,0,0,0,0,0,0,0,0,0,0,0], "seen": 1}]'', true)',
    'fin_save_budget_assumptions select public.fin_save_budget_assumptions(@org, @bud, ''{"wage_people": 50}'')', 'fin_save_budget_purchase select public.fin_save_budget_purchase(@org, @bud, ''{"name": "Oven", "month": "2026-06-01", "pence": 1}'')',
    'fin_ask_budget_part select public.fin_ask_budget_part(@org, @bud, ''food_drink'', null, null)', 'fin_ready_budget_part select public.fin_ready_budget_part(@org, @bud, ''food_drink'', true)',
    'fin_move_budget select public.fin_move_budget(@org, @bud, ''draft'')', 'fin_delete_budget select public.fin_delete_budget(@org, @bud)', 'fin_budget_to_rota select count(*) from public.fin_budget_to_rota(@org, @bud, true, true)',
    -- outside Finance: what a department is, which decides the part of the business it starts in
    'departments update public.departments set archived_at = now() where id = @bar returning id', 'departments update public.departments set name = ''Renamed'' where id = @bar returning id'];
  acts := acts || array(select format('fin_set_source select public.fin_set_source(@org, @loc, %L, %L, null, %s, true)', f, o, d) from unnest(array['wages', 'agency', 'cleaning', 'repairs', 'stock', 'sales_food_drink']) f,
      unnest(array['none', 'bills', 'clock', 'typed']) o, unnest(array['null', quote_literal('2026-06-01')]) d where (o <> 'typed' or f like 'sales%') and (f in ('wages', 'agency') or d = 'null'))
    || array(select format('fin_set_source select public.fin_set_source(@org, @loc, %L, null, null, null, true)', f) from unnest(array['wages', 'agency']) f)
    || array(select format('fin_set_not_used select public.fin_set_not_used(@org, @loc, %L, %L, null, true)', f, o) from unnest(array['wages', 'agency', 'employer_costs', 'laundry']) f, unnest(array['used', 'not_used', 'business_wide', 'both']) o)
    || array(select format('fin_set_department_area select public.fin_set_department_area(@org, @%s, %L)', d, o) from unnest(array['bar', 'desk']) d, unnest(array['rooms', 'spa', 'shared']) o)
    || array(select format('departments update public.departments set kind = %L where id = @%s returning id', o, d) from unnest(array['bar', 'desk']) d, unnest(array['housekeeping', 'events', 'other', 'kitchen']) o);
  v := '';
  done := array(select distinct split_part(x, ' ', 1) from unnest(acts) x);
  select string_agg(p.proname, ', ' order by p.proname) into r from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'fin\_%' and p.provolatile = 'v'
    and has_function_privilege('authenticated', p.oid, 'execute') and p.proname <> all (done) and p.proname not in ('fin_profit_and_loss', 'fin_key_counts');
  if r is not null then v := ' not tried: ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S1' || v); end if;

  -- S2 one action at a time, from the same start; S3 forty after one another
  select i.id into imp from private.fin_imports i where i.location_id = sites[5] limit 1;
  if imp is null then fails := fails || 'S2 the accounts did not arrive'::text; end if;
  insert into private.fin_budgets (organisation_id, location_id, year_start, name, version, started_from, status, approved_at, wage_people, author, authors)
  values (org, sites[1], '2026-01-01', 'Shown', 1, 'empty', 'approved', now(), 11, uo, array[uo]) returning id into bud;
  for i in 1..5 loop
    sp := sites[i]; dk := pg_temp.dep(sp, 'kitchen'); dr := pg_temp.dep(sp, 'reception'); df := pg_temp.dep(sp, 'bar');
    -- a bill and a cost of the agency for another month, so that there is something to take away
    bill := null; cost := null;
    for ok in 0..1 loop
      -- the second time with an agency's bill already there
      if ok = 1 then
        r := pg_temp.as_user(ug, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'First Agency', 'bill_date', '2026-06-02', 'line', 'agency', 'area', 'food_drink', 'net_pence', 1073741824)));
        if r not like 'ERR%' then bill := r::uuid; end if;
        r := pg_temp.as_user(ug, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', sp, 'name', 'Temps', 'line', 'agency', 'area', 'food_drink', 'net_pence', 1073741824, 'from_month', '2026-06-01')));
        if r not like 'ERR%' then cost := r::uuid; end if;
      end if;
      if ok = 0 then sets := '{}'; end if;
      sets := sets || pg_temp.sums(pg_temp.shown(ug, org, sp, m0));
      foreach a in array acts loop
        k := split_part(a, ' ', 1); a := substr(a, length(k) + 2);
        a := replace(replace(replace(replace(replace(replace(replace(replace(a, '@org', quote_literal(org)), '@loc', quote_literal(sp)), '@bill', coalesce(quote_literal(bill), 'null::uuid')), '@cost', coalesce(quote_literal(cost), 'null::uuid')),
               '@imp', coalesce(quote_literal(imp), 'null::uuid')), '@bud', quote_literal(bud)), '@bar', quote_literal(df)), '@desk', quote_literal(dr));
        select * into r, tried from (select o.result, array_cat('{}'::text[], o.amounts::text[]) from pg_temp.try_out(ug, a, org, sp, m0) o) q;
        if r not like 'ERR%' and (r <> '' or k <> 'departments') and k <> all (allowed) then allowed := allowed || k; end if;
        if r like 'ERR:%' and r !~ '^ERR:(42501|22023|22P02|23514)' then fails := fails || ('S2 ' || k || ' ' || left(r, 200)); end if;
        sets := sets || pg_temp.sums(tried::bigint[]);
      end loop;
    end loop;
    sets := array(select distinct x from unnest(sets) x);
    v := pg_temp.small(sets);
    if v is not null then fails := fails || format('S2 property %s: %s', i, v); end if;
  end loop;
  if not exists (select 1 from unnest(fails) x where x like 'S2%') then passed := passed + 1; end if;
  -- the test does something only if most of them are allowed
  v := '';
  if not allowed @> array['fin_save_bill', 'fin_void_bill', 'fin_save_regular_cost', 'fin_end_regular_cost', 'fin_save_sales', 'fin_save_settings', 'fin_set_source', 'fin_set_not_used', 'fin_set_month_status', 'departments'] then v := v || ' refused: ' || (select string_agg(x, ', ') from unnest(done) x where x <> all (allowed)); end if;
  for i in 1..3 loop
    sp := sites[i]; df := pg_temp.dep(sp, 'bar'); dr := pg_temp.dep(sp, 'reception'); sets := pg_temp.sums(pg_temp.shown(ug, org, sp, m0));
    for n in 1..40 loop
      a := acts[1 + (n * 37 + i * 11) % cardinality(acts)]; k := split_part(a, ' ', 1); a := substr(a, length(k) + 2);
      continue when a ~ '@(bill|cost|imp|bud)';
      a := replace(replace(replace(replace(a, '@org', quote_literal(org)), '@loc', quote_literal(sp)), '@bar', quote_literal(df)), '@desk', quote_literal(dr));
      perform pg_temp.as_user(ug, a);
      sets := sets || pg_temp.sums(pg_temp.shown(ug, org, sp, m0));
    end loop;
    k := pg_temp.small(array(select distinct x from unnest(sets) x)); if k is not null then v := v || format(' property %s: %s', i, k); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('S3' || v); end if;

  delete from private.fin_settings where organisation_id = org;
  -- S4 an approved budget beside the weekly budgets of the Rota, which hold its wages alone: agency staff only with enough people
  v := '';
  insert into private.fin_budget_lines (budget_id, month, area, line, base_pence, amount_pence, pay, typed_by)
  select bud, mo, x.a, x.l, x.p, x.p, true, uo from private.fin_budget_months('2026-01-01') mo, (values ('food_drink', 'wages', 2047), ('food_drink', 'agency', 6144)) x(a, l, p);
  r := pg_temp.as_user(ug, format('select string_agg(x ->> ''area'' || '' '' || coalesce(x ->> ''amount_pence'', x ->> ''source''), '', '' order by x ->> ''area'', x ->> ''line'') from jsonb_array_elements(public.fin_budget_rows(%L, %L, %L, %L) -> ''rows'') x', org, sites[1], m0, m0));
  if r <> 'food_drink budget_agency, food_drink budget_agency' then v := v || ' with agency ' || r; end if;
  update private.fin_budget_lines set amount_pence = 0, base_pence = 0 where budget_id = bud and line = 'agency';
  r := pg_temp.as_user(ug, format('select x ->> ''amount_pence'' from jsonb_array_elements(public.fin_budget_rows(%L, %L, %L, %L) -> ''rows'') x where x ->> ''area'' = ''all''', org, sites[1], m0, m0));
  if r <> '2047' then v := v || ' without agency ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S4' || v); end if;

  -- S5 a change of what a department is moves it in Finance only for somebody who can see pay
  v := '';
  df := (select id from public.departments where location_id = sites[2] and name in ('Bar 2', 'Renamed')); perform set_config('request.jwt.claims', '', true); delete from private.fin_department_areas where organisation_id = org; update public.departments set kind = 'bar' where id = df;
  r := pg_temp.as_user(ug, format('update public.departments set kind = %L where id = %L returning kind', 'housekeeping', df)); if r <> 'housekeeping' then v := v || ' not changed ' || r; end if;
  if private.fin_department_area(df) <> 'food_drink' then v := v || ' moved;'; end if;
  dr := (select id from public.departments where location_id = sites[1] and name in ('Bar 1', 'Renamed'));  perform set_config('request.jwt.claims', '', true); delete from private.fin_department_areas where organisation_id = org; update public.departments set kind = 'bar' where id = dr;
  r := pg_temp.as_user(uo, format('update public.departments set kind = %L where id = %L returning kind', 'housekeeping', dr)); if r <> 'housekeeping' then v := v || ' owner ' || r; end if;
  if private.fin_department_area(dr) <> 'rooms' then v := v || ' the owner cannot;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('S5' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE PAY SWITCHES TESTS FAILED (%/5): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE PAY SWITCHES TESTS PASSED (%/5)', passed;
end;
$t$;
