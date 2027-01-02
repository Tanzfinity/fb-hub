-- Taventra Hub · Finance 6/6: reading the profit and loss, and closing a month.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 6.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE PERIODS TESTS PASSED (18/20)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; d_rc uuid;
  v text; r text; k text; n bigint; at record; b1 uuid; was text[]; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text; d text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        get stacked diagnostics d = pg_exception_detail;
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm || case when d ~ '^wages_hidden:' then ' ' || d else '' end;
      end;
    end $b$;
    -- For closing a month or giving out its wages: a warning that they would stay hidden is confirmed.
    create function pg_temp.accept(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text := pg_temp.as_user(p_uid, p_sql);
    begin
      return case when r ~ 'wages_hidden:' then pg_temp.as_user(p_uid, regexp_replace(p_sql, '[)]$', format(', p_hidden => %L)', split_part(r, 'wages_hidden:', 2)))) else r end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  -- the months below are fixed days: today is 10/01/2027 inside this transaction only
  create or replace function private.org_today(org uuid) returns date language sql stable security definer set search_path = '' as $b$ select date '2027-01-10' $b$;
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
    -- A person with a rate (and a date of birth) at a property and department.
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
    -- One line of the profit and loss as this person reads it: "area amount-or-status month-status changed".
    create function pg_temp.pl(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_line text) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select coalesce(string_agg(x.area || %L || coalesce(x.amount_pence::text, x.status) || %L || x.month_status || case when x.changed_since_lock then %L else %L end, %L
        order by x.area, x.amount_pence, x.month_status), %L) from public.fin_profit_and_loss(%L, %L, %L, %L) x where x.line = %L', ' ', ' ', ' changed', '', ', ', 'none', p_org, p_loc, p_month, p_month, p_line));
    $b$;
    create function pg_temp.close(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_status text, p_reason text default null, p_confirm boolean default true) returns text language sql as $b$
      -- these months have takings on one day only: P12 tests what happens without confirming that
      select pg_temp.accept(p_uid, format('select public.fin_set_month_status(%L, %L, %L, %L, %L, %L)', p_org, p_loc, p_month, p_status, p_reason, p_confirm));
    $b$ $f$;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_b, 'module', 'finance', 'manual');
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay', 'maintenance', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k) on conflict do nothing;
  end loop;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'finance');
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin desk', 'reception') returning id into d_rc;

  -- Site A, 2026: takings on 5 of each month; 6 salaried in the kitchen, 5 at the desk, 1 in no department (shared).
  -- Site Two: 4 salaried people.
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  select org, l, make_date(2026, m, 5), 'rooms', 'manual', 5000000 from generate_series(1, 12) m, unnest(array[loc, loc2]) l;
  perform pg_temp.person(org, loc, d_kt, 'salary', 1200000) from generate_series(1, 6);
  perform pg_temp.person(org, loc, d_rc, 'salary', 1200000) from generate_series(1, 5);
  perform pg_temp.person(org, loc, null, 'salary', 3600000);
  perform pg_temp.person(org, loc2, null, 'salary', 1200000) from generate_series(1, 4);
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, l, x)) from unnest(array[loc, loc2]) l, unnest(array['energy', 'business_rates', 'insurance']) x;
  perform pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org,
    jsonb_build_object('location_id', l, 'name', 'Rent', 'line', 'rent', 'net_pence', 180000, 'from_month', '2026-01-01'))) from unnest(array[loc, loc2]) l;
  b1 := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc, 'supplier_name', 'Printer', 'bill_date', '2026-06-02', 'line', 'marketing', 'net_pence', 4000, 'one_off', true, 'one_off_reason', 'Opening')))::uuid;

  -- P1 a locked month keeps its figures when a bill is voided, and says it has changed
  v := '';
  r := pg_temp.pl(ug, org, loc, '2026-06-01', 'marketing'); if r <> 'shared 4000 open' then v := v || ' before ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-06-01', 'memo_one_off'); if r <> 'shared 4000 open' then v := v || ' one-off ' || r; end if;
  r := pg_temp.close(ug, org, loc, '2026-06-01', 'provisional') || pg_temp.close(ug, org, loc, '2026-06-01', 'locked');
  if r <> '' then v := v || ' lock ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-06-01', 'marketing'); if r <> 'shared 4000 locked' then v := v || ' locked ' || r; end if;
  r := pg_temp.as_user(ug, format('select public.fin_void_bill(%L, %L, %L)', org, b1, 'Not ours')); if r like 'ERR%' then v := v || ' void ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-06-01', 'marketing'); if r <> 'shared 4000 locked changed' then v := v || ' after ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-05-01', 'rent'); if r <> 'shared 180000 open' then v := v || ' May ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P1' || v); end if;

  -- P2 nothing is locked with figures missing, before the month ends, or with a system still to choose
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''used'')', org, loc, 'energy'));
  if pg_temp.close(uo, org, loc, '2026-05-01', 'locked') not like 'ERR:22023%' then v := v || ' missing energy;'; end if;
  if pg_temp.close(uo, org, loc, '2026-05-01', 'provisional') like 'ERR%' then v := v || ' provisional refused;'; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, 'energy'));
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence) values (org, loc, '2026-05-06', 'rooms', 'square', 1), (org, loc, '2026-05-07', 'rooms', 'toast', 1);
  if pg_temp.close(uo, org, loc, '2026-05-01', 'locked') not like 'ERR:22023%' then v := v || ' two systems;'; end if;
  delete from public.sales_records where organisation_id = org and source <> 'manual';
  if pg_temp.close(uo, org, loc, '2026-05-01', 'locked') like 'ERR%' then v := v || ' complete month refused ' || pg_temp.close(uo, org, loc, '2026-05-01', 'locked'); end if;
  if pg_temp.close(uo, org, loc, date '2027-01-01', 'locked') not like 'ERR:22023%' then v := v || ' this month;'; end if;
  if pg_temp.close(uo, org, loc, '2026-07-01', 'finished') not like 'ERR:22023%' then v := v || ' unknown status;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P2' || v); end if;

  -- P3 reopening: a reason and finance.manage; every version stays
  v := '';
  if pg_temp.close(ug, org, loc, '2026-06-01', 'open', 'Found a bill') not like 'ERR:42501%' then v := v || ' without manage;'; end if;
  if pg_temp.close(uo, org, loc, '2026-06-01', 'open', ' ') not like 'ERR:22023%' then v := v || ' without a reason;'; end if;
  r := pg_temp.close(uo, org, loc, '2026-06-01', 'open', 'Found a bill'); if r <> '' then v := v || ' reopen ' || r; end if;
  r := pg_temp.pl(uo, org, loc, '2026-06-01', 'marketing'); if r <> 'none' then v := v || ' figures ' || r; end if;
  select string_agg(version || ' ' || status || case when rows is null then '' else ' kept' end || coalesce(' ' || reason, ''), ', ' order by version) into r
  from private.fin_months where location_id = loc and month = '2026-06-01';
  if r is distinct from '1 provisional, 2 locked kept, 3 open Found a bill' then v := v || ' versions ' || coalesce(r, 'none'); end if;
  if exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_months' and (changes - 'fields') <> '{}')
     or not exists (select 1 from public.audit_logs where organisation_id = org and entity_type = 'fin_months') then v := v || ' audit;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P3' || v); end if;

  -- P4 kept apart
  v := '';
  foreach r in array array[
    format('select count(*) from public.fin_profit_and_loss(%L, %L, %L, %L)', org, loc2, '2026-05-01', '2026-05-01'),
    format('select count(*) from public.fin_profit_and_loss(%L, null, %L, %L)', org, '2026-05-01', '2026-05-01'),
    format('select public.fin_set_month_status(%L, %L, %L, %L, null)', org, loc2, '2026-05-01', 'locked'),
    format('select public.fin_set_month_status(%L, null, %L, %L, null)', org, '2026-05-01', 'locked')] loop
    if pg_temp.as_user(ug, r) not like 'ERR:42501%' then v := v || ' manager of Site A: ' || r; end if;
    if pg_temp.as_user(ub, r) not like 'ERR:42501%' then v := v || ' business B: ' || r; end if;
    if pg_temp.as_user(uo, r, 'aal1') not like 'ERR:42501%' then v := v || ' aal1: ' || r; end if;
  end loop;
  if pg_temp.as_user(uo, format('select count(*) from public.fin_profit_and_loss(%L, %L, %L, %L)', org, loc_b, '2026-05-01', '2026-05-01')) not like 'ERR:42501%' then v := v || ' property of B;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P4' || v); end if;

  -- P5 pay when reading: the owner sees everything; "See wage totals" shows the kitchen and one amount for the hidden groups
  -- (one shared person is hidden, the five at the desk with them) in a month closed with pay access (May), and nothing of an open one (April).
  v := '';
  r := pg_temp.pl(ug, org, loc, '2026-05-01', 'wages'); if r <> 'all hidden locked, food_drink hidden locked, rooms hidden locked, shared hidden locked' then v := v || ' without ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.wage_totals' from public.roles where organisation_id = org and key = 'general_manager';
  foreach k in array array['2026-05-01 locked', '2026-04-01 open'] loop
    r := pg_temp.pl(uo, org, loc, split_part(k, ' ', 1)::date, 'wages');
    if r <> replace('food_drink 600000 X, rooms 500000 X, shared 300000 X', 'X', split_part(k, ' ', 2)) then v := v || ' owner ' || r; end if;
    r := pg_temp.pl(ug, org, loc, split_part(k, ' ', 1)::date, 'employer_costs'); if r <> 'none' then v := v || ' employer costs ' || r; end if;
    -- 6 x (100,000 + 10,185) = 661,110; 800,000 of wages and 5 x 10,185 + (300,000 - 41,700) x 15% + (300,000 - 52,000) x 3% = 97,110
    r := pg_temp.pl(ug, org, loc, split_part(k, ' ', 1)::date, 'wages');
    if r <> (case when k like '%open' then 'all hidden open, events hidden open, food_drink hidden open, other hidden open, rooms hidden open, shared hidden open, spa hidden open' else 'all 897110 locked, food_drink 661110 locked, rooms hidden locked, shared hidden locked' end) then v := v || ' ' || k || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('P5' || v); end if;

  -- P6 a year: every month and every row
  r := pg_temp.as_user(uo, format('select count(*) || %L || count(distinct month) || %L || sum(amount_pence) filter (where line = %L) from public.fin_profit_and_loss(%L, %L, %L, %L)',
    ' ', ' ', 'rent', org, loc, '2026-01-01', '2026-12-01'));
  select count(*) into n from private.fin_month_rows where location_id = loc and month between '2026-01-01' and '2026-12-01';
  if r = n || ' 12 2160000' and n > 90 then passed := passed + 1; else fails := fails || ('P6 ' || r || ' of ' || n); end if;

  -- P7 the whole business: each property as if read alone; raising the limit changes nothing that was given out, and counts for the next time
  v := '';
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, id, 'locations.access_all' from public.roles where organisation_id = org and key = 'general_manager';
  r := pg_temp.pl(ug, org, null, '2026-05-01', 'wages');
  if r <> 'all 897110 locked, all hidden open, all hidden open, events hidden open, events hidden open, food_drink 661110 locked, food_drink hidden open, food_drink hidden open, other hidden open, other hidden open, rooms hidden locked, rooms hidden open, rooms hidden open, shared hidden locked, shared hidden open, shared hidden open, spa hidden open, spa hidden open' then v := v || ' business ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_settings(%L, %L)', org, '{"min_pay_group": 7}'));
  r := pg_temp.pl(ug, org, loc, '2026-05-01', 'wages'); if r <> 'all 897110 locked, food_drink 661110 locked, rooms hidden locked, shared hidden locked' then v := v || ' limit raised ' || r; end if;
  update private.fin_settings set min_pay_group = 5 where organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('P7' || v); end if;

  -- P8 nothing is added to a locked month, or to a bill or cost that covers one
  v := '';
  if pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Late', 'bill_date', '2026-05-02', 'line', 'it', 'net_pence', 5))) not like 'ERR:22023%closed%' then v := v || ' bill;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc, 'supplier_name', 'Late', 'bill_date', '2026-01-02', 'to_month', '2026-12-01', 'line', 'it', 'net_pence', 5))) not like 'ERR:22023%closed%' then v := v || ' spread bill;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Phone', 'line', 'it', 'net_pence', 5, 'from_month', '2026-01-01'))) not like 'ERR:22023%closed%' then v := v || ' regular;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', loc2, 'supplier_name', 'Late', 'bill_date', '2026-05-02', 'line', 'it', 'net_pence', 5))) like 'ERR%' then v := v || ' other property;'; end if;
  if pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', loc, 'name', 'Phone', 'line', 'it', 'net_pence', 5, 'from_month', '2026-06-01'))) like 'ERR%' then v := v || ' from June;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P8' || v); end if;

  -- P9 one bill for the whole business covers a property once the business says so; until then both views say "missing"
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''used'')', org, l, 'insurance')) from unnest(array[loc, loc2]) l;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, '{"supplier_name": "Insurer", "bill_date": "2026-04-02", "line": "insurance", "net_pence": 700}'));
  r := pg_temp.pl(uo, org, null, '2026-04-01', 'insurance'); if r <> 'shared 700 open, shared missing open, shared missing open' then v := v || ' business ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''business_wide'')', org, loc, 'insurance'));
  r := pg_temp.pl(uo, org, null, '2026-04-01', 'insurance'); -- the two properties come in the order of their ids
  if r not in ('shared 700 open, shared missing open, shared held_by_business open', 'shared 700 open, shared held_by_business open, shared missing open') then v := v || ' one covered ' || r; end if;
  if pg_temp.close(uo, org, loc2, '2026-04-01', 'locked') not like 'ERR:22023%' then v := v || ' locked with insurance missing;'; end if;
  r := pg_temp.close(uo, org, loc, '2026-04-01', 'locked'); if r <> '' then v := v || ' covered but refused ' || r; end if;
  r := pg_temp.pl(uo, org, loc, '2026-03-01', 'insurance'); if r <> 'shared missing open' then v := v || ' March has no such bill ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P9' || v); end if;

  -- P10 months that never were worked out are worked out before reading, future months and long periods refused
  v := '';
  r := pg_temp.pl(ub, org_b, loc_b, '2026-03-01', 'sales_rooms'); if r <> 'rooms missing open' then v := v || ' first read ' || r; end if;
  if pg_temp.pl(ub, org_b, loc_b, '2040-03-01', 'sales_rooms') not like 'ERR:22023%' then v := v || ' future;'; end if;
  if pg_temp.as_user(ub, format('select count(*) from public.fin_profit_and_loss(%L, %L, %L, %L)', org_b, loc_b, '2025-01-01', '2026-02-01')) not like 'ERR:22023%' then v := v || ' 14 months;'; end if;
  if pg_temp.as_user(ub, format('select count(*) from public.fin_profit_and_loss(%L)', org_b)) not like 'ERR:22023%' then v := v || ' no months;'; end if;
  -- a property that was closed for good before the month is not asked for its costs
  update public.locations set archived_at = '2026-05-10' where id = loc2;
  r := pg_temp.pl(uo, org, null, '2026-08-01', 'rent'); if r <> 'shared 180000 open' then v := v || ' archived ' || r; end if;
  -- asked for by itself: the months it was open, and nothing after
  r := pg_temp.as_user(uo, format('select string_agg(distinct month::text, %L) from public.fin_profit_and_loss(%L, %L, %L, %L)', ',', org, loc2, '2026-04-01', '2026-08-01'));
  if r <> '2026-04-01,2026-05-01' then v := v || ' archived alone ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P10' || v); end if;

  -- P11 Finance on its own: typed wages show for the owner, who has no HR & Pay module
  v := '';
  r := pg_temp.as_user(ub, format('select public.fin_save_bill(%L, %L)', org_b, jsonb_build_object('location_id', loc_b, 'supplier_name', 'Payroll', 'bill_date', '2026-03-31', 'line', 'wages', 'area', 'food_drink', 'net_pence', 900000)));
  if r like 'ERR%' then v := v || ' type ' || r; end if;
  r := pg_temp.pl(ub, org_b, loc_b, '2026-03-01', 'wages'); if r <> 'food_drink 900000 open' then v := v || ' read ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P11' || v); end if;

  -- P12 days without takings: refused with the list, then confirmed and kept with the lock; every row says when it was worked out
  v := '';
  update public.locations set archived_at = null where id = loc2;
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc, 'insurance'));
  r := pg_temp.close(uo, org, loc, '2026-07-01', 'locked', null, false); if r not like 'ERR:22023:Some days have no takings%' then v := v || ' not confirmed ' || r; end if;
  r := pg_temp.close(uo, org, loc, '2026-07-01', 'locked', null, true); if r <> '' then v := v || ' confirmed ' || r; end if;
  select cardinality(missing_days) || ' ' || (closed_by = uo) || ' ' || missing_days[1] into r from private.fin_months where location_id = loc and month = '2026-07-01' and status = 'locked';
  if r is distinct from '30 true 2026-07-01' then v := v || ' kept ' || coalesce(r, 'none'); end if;
  r := pg_temp.as_user(uo, format('select string_agg(distinct coalesce(lock_missing_days::text, %L) || %L || (worked_out_at is not null), %L) from public.fin_profit_and_loss(%L, %L, %L, %L)', 'not locked', ' ', ',', org, loc, '2026-07-01', '2026-08-01'));
  if r <> '30 true,not locked true' then v := v || ' read ' || r; end if;
  -- closed days need no confirmation
  perform pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, d::date, 'Closed for winter')) from generate_series(date '2026-08-01', '2026-08-31', interval '1 day') d;
  r := pg_temp.close(uo, org, loc, '2026-08-01', 'locked', null, false); if r <> '' then v := v || ' closed days ' || r; end if;
  r := pg_temp.as_user(uo, format('select string_agg(distinct lock_missing_days::text, %L) from public.fin_profit_and_loss(%L, %L, %L, %L)', ',', org, loc, '2026-08-01', '2026-08-01')); if r <> '0' then v := v || ' closed days read ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P12' || v); end if;

  -- P13 months that are not real or not here yet have no status
  v := '';
  foreach k in array array['infinity', '-infinity', '2090-01-01', '1999-01-01'] loop
    foreach r in array array['open', 'provisional', 'locked'] loop
      if pg_temp.close(uo, org, loc, k::date, r) not like 'ERR:22023%' then v := v || ' ' || k || ' ' || r; end if;
    end loop;
    if pg_temp.as_user(uo, format('select count(*) from public.fin_profit_and_loss(%L, %L, %L, %L)', org, loc, k, k)) not like 'ERR:22023%' then v := v || ' read ' || k; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('P13' || v); end if;

  -- P17 closed by somebody who can't see pay: no wage totals until somebody who can gives them out, once
  v := '';
  k := format('select public.fin_release_wages(%L, %L, %L)', org, loc, '2026-10-01');
  if pg_temp.as_user(uo, k) not like 'ERR:22023:Close the month first.%' then v := v || ' an open month;'; end if;
  r := pg_temp.close(ug, org, loc, '2026-10-01', 'locked'); if r <> '' then v := v || ' close ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-10-01', 'wages'); if r ~ '[0-9]' or r not like 'all hidden locked%' then v := v || ' shown ' || r; end if;
  r := pg_temp.as_user(uo, format('select string_agg(distinct wage_totals, %L) from public.fin_profit_and_loss(%L, %L, %L, %L)', ',', org, loc, '2026-10-01', '2026-11-01')); if r <> 'none' then v := v || ' says ' || r; end if;
  if pg_temp.as_user(ug, k) not like 'ERR:42501%' or pg_temp.as_user(ub, k) not like 'ERR:42501%' or pg_temp.as_user(uo, k, 'aal1') not like 'ERR:42501%' or pg_temp.as_user(ud, k) not like 'ERR:42501%' then v := v || ' given out without pay access;'; end if;
  -- pay changed since it was closed: nobody gives out amounts that differ from the records
  perform set_config('request.jwt.claims', '', true);
  update private.pay_rates set amount_pence = amount_pence + 1200 where organisation_id = org;
  if pg_temp.as_user(uo, k) not like 'ERR:22023:%close it again%' then v := v || ' given out after a change;'; end if;
  perform set_config('request.jwt.claims', '', true);
  update private.pay_rates set amount_pence = amount_pence - 1200 where organisation_id = org;
  r := pg_temp.accept(uo, k); if r <> '' then v := v || ' give ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-10-01', 'wages'); if r !~ '^all [0-9]+ locked, food_drink [0-9]+ locked, rooms hidden locked, shared hidden locked$' then v := v || ' given ' || r; end if;
  if pg_temp.as_user(uo, k) not like 'ERR:22023:%given out already%' then v := v || ' twice;'; end if;
  if (select count(*) from public.audit_logs a where a.organisation_id = org and a.entity_type = 'fin_months' and a.changes::text ~ 'wages_released' and (a.changes - 'fields') = '{}') <> 1 then v := v || ' audit;'; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.manage' from public.roles where organisation_id = org and key = 'general_manager' on conflict do nothing;
  if pg_temp.close(ug, org, loc, '2026-10-01', 'open', 'Look') not like 'ERR:42501:The wage totals%' then v := v || ' reopened without pay access;'; end if;
  perform set_config('request.jwt.claims', '', true);
  delete from public.role_permissions p using public.roles q where q.id = p.role_id and q.organisation_id = org and q.key = 'general_manager' and p.permission_key = 'finance.manage';
  r := pg_temp.close(uo, org, loc, '2026-10-01', 'open', 'Look'); if r <> '' then v := v || ' reopen ' || r; end if;
  r := pg_temp.pl(ug, org, loc, '2026-10-01', 'wages'); if r ~ '[0-9]' then v := v || ' open again ' || r; end if;
  r := pg_temp.as_user(ug, format('select distinct wage_totals || (select string_agg(distinct source, %L) from public.fin_profit_and_loss(%L, %L, %L, %L) where line = %L) from public.fin_profit_and_loss(%L, %L, %L, %L)', ',', org, loc, '2026-10-01', '2026-10-01', 'wages', org, loc, '2026-10-01', '2026-10-01'));
  if r <> 'endedreopened' then v := v || ' says ' || r; end if;
  if pg_temp.close(ug, org, loc, '2026-10-01', 'locked') not like 'ERR:42501:The wage totals%' then v := v || ' closed again without pay access;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P17' || v); end if;

  -- P18 closed, then the clock, a pay rate and the budget change: the month says the same, except that a record has changed
  v := '';
  b1 := pg_temp.person(org, loc, d_kt, 'hourly', 1300);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, break_minutes_override, method)
  values (org, loc, b1, '2026-11-05 09:00+00', '2026-11-05 17:00+00', 'approved', 0, 'manager');
  r := pg_temp.as_user(uo, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', loc, 'year', 2026, 'name', 'Eighteen', 'from', 'empty'))); if r like 'ERR%' then v := v || ' budget ' || r; end if;
  update private.fin_budgets set status = 'approved', approved_at = now() where id = r::uuid;
  insert into private.fin_budget_lines (budget_id, area, line, month, base_pence, amount_pence) values (r::uuid, 'shared', 'rent', '2026-11-01', 100, 100) on conflict (budget_id, area, line, month) do update set amount_pence = 100;
  r := pg_temp.close(uo, org, loc, '2026-11-01', 'locked'); if r <> '' then v := v || ' close ' || r; end if;
  k := format('select md5(string_agg((to_jsonb(x) - %L)::text, %L order by x.area, x.line, x.source, x.amount_pence)) from public.fin_profit_and_loss(%L, %L, %L, %L) x', 'changed_since_lock', ' ', org, loc, '2026-11-01', '2026-11-01');
  was := array[pg_temp.as_user(uo, k), pg_temp.as_user(ug, k), pg_temp.as_user(uo, format('select x::text from public.fin_key_counts(%L, %L, %L) x', org, loc, '2026-11-01')), pg_temp.as_user(ug, format('select x::text from public.fin_key_counts(%L, %L, %L) x', org, loc, '2026-11-01')),
    pg_temp.pl(uo, org, loc, '2026-11-01', 'wages'), pg_temp.pl(ug, org, loc, '2026-11-01', 'wages')];
  if array_to_string(was, ' ') ~ 'ERR' then v := v || ' read ' || array_to_string(was, ' '); end if;
  if was[6] !~ '^all [0-9]+ locked, food_drink [0-9]+ locked' then v := v || ' given out ' || was[6]; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, break_minutes_override, method)
  values (org, loc, b1, '2026-11-06 09:00+00', '2026-11-06 17:00+00', 'approved', 0, 'manager');
  update private.pay_rates set amount_pence = 9900 where membership_id = b1;
  update private.fin_budget_lines l set amount_pence = 200 from private.fin_budgets b where b.id = l.budget_id and b.name = 'Eighteen' and b.organisation_id = org and l.line = 'rent';
  perform private.fin_work_out_month(org, loc, '2026-11-01');
  if was[1:4] <> array[pg_temp.as_user(uo, k), pg_temp.as_user(ug, k), pg_temp.as_user(uo, format('select x::text from public.fin_key_counts(%L, %L, %L) x', org, loc, '2026-11-01')), pg_temp.as_user(ug, format('select x::text from public.fin_key_counts(%L, %L, %L) x', org, loc, '2026-11-01'))]
    then v := v || ' the closed month moved;'; end if;
  if pg_temp.pl(uo, org, loc, '2026-11-01', 'wages') <> replace(was[5], 'locked', 'locked changed') then v := v || ' it does not say that a record changed: ' || pg_temp.pl(uo, org, loc, '2026-11-01', 'wages'); end if;
  if pg_temp.as_user(ug, format('select public.fin_budget_rows(%L, %L, %L, %L) -> %L', org, loc, '2026-11-01', '2026-11-01', 'rows')) !~ '"amount_pence": 200' then v := v || ' the budget;'; end if;
  -- reopened and closed again by pay access: the owner reads the new wages, the reader is not told what one person's change was
  r := pg_temp.close(uo, org, loc, '2026-11-01', 'open', 'Hours') || pg_temp.close(uo, org, loc, '2026-11-01', 'locked'); if r <> '' then v := v || ' again ' || r; end if;
  if pg_temp.pl(uo, org, loc, '2026-11-01', 'wages') = was[5] then v := v || ' the new wages;'; end if;
  r := pg_temp.pl(ug, org, loc, '2026-11-01', 'wages'); if r not like 'all hidden locked%' or r ~ '[0-9]' then v := v || ' one person''s change ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P18' || v); end if;

  -- P14 a locked month and its release name nobody and hold no fingerprint; no browser reads the tables
  v := '';
  if exists (select 1 from information_schema.columns c where c.table_schema = 'private' and c.table_name in ('fin_months', 'fin_releases') and c.column_name in ('pay', 'pieces')) then v := v || ' people are kept;'; end if;
  if exists (select 1 from private.fin_months m join public.memberships p on p.organisation_id = m.organisation_id where to_jsonb(m)::text ~ p.id::text) or exists (select 1 from private.fin_releases w join public.memberships p on p.organisation_id = w.organisation_id where to_jsonb(w)::text ~ p.id::text) then v := v || ' somebody is named;'; end if;
  foreach r in array array['select count(*) from private.fin_releases', 'delete from private.fin_releases returning 1', format('select private.fin_release(%L)', gen_random_uuid())] loop
    foreach b1 in array array[uo, ug] loop if pg_temp.as_user(b1, r) not like 'ERR:42501%' then v := v || ' ' || r; end if; end loop;
  end loop;
  if (select count(*) from pg_class c where c.oid = 'private.fin_releases'::regclass and c.relrowsecurity) <> 1 then v := v || ' no RLS;'; end if;
  if to_regclass('private.fin_lock_people') is not null then v := v || ' amounts by person;'; end if;
  if pg_temp.as_user(ug, 'select count(*) from private.fin_months') not like 'ERR:42501%' then v := v || ' table;'; end if;
  if pg_temp.as_user(ug, format('select string_agg(to_jsonb(x)::text, %L) from public.fin_profit_and_loss(%L, %L, %L, %L) x', ' ', org, loc, '2026-05-01', '2026-05-01')) ~ 'person|people":' then v := v || ' answer;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P14' || v); end if;

  -- P15 a reason of one letter, of 300 and of 301
  v := '';
  if pg_temp.close(uo, org, loc, '2026-08-01', 'open', 'x') not like 'ERR:22023:%at least 2 letters%' then v := v || ' reopening: ' || pg_temp.close(uo, org, loc, '2026-08-01', 'open', 'x'); end if;
  if pg_temp.close(uo, org, loc, '2026-09-01', 'provisional', 'x') not like 'ERR:22023:%at least 2 letters%' then v := v || ' closing;'; end if;
  if pg_temp.close(uo, org, loc, '2026-08-01', 'open', repeat('x', 301)) not like 'ERR:22023:%up to 300 letters%' then v := v || ' 301;'; end if;
  if pg_temp.close(uo, org, loc, '2026-08-01', 'open', null) not like 'ERR:22023:Say why%' then v := v || ' none;'; end if;
  r := pg_temp.close(uo, org, loc, '2026-08-01', 'open', repeat('x', 300)); if r <> '' then v := v || ' 300 ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P15' || v); end if;

  -- P19 the profit of every part, at each property and together, in each month: the reader reads the owner's or nothing. Site Two has six people in events that have
  -- no other row, and is open; Site A is closed and given out in May. A place that is not given out hides every part, whatever is in it.
  v := '';
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Fin events', 'events') returning id into d_kt;
  perform pg_temp.person(org, loc2, d_kt, 'salary', 1200000) from generate_series(1, 6);
  for at in select l, m::date as m from unnest(array[loc, loc2, null]) l, generate_series('2026-01-01'::timestamp, '2026-11-01', interval '1 month') m loop
    k := $q$ select string_agg(a || ' ' || case when h then 'hidden' else t::text end, ', ' order by a) from (select a, coalesce(bool_or(p.status = 'hidden'), false) as h,
        coalesce(sum(case when p.line like 'sales\_%%' then p.amount_pence else -p.amount_pence end) filter (where p.line !~ '^memo'), 0) as t
      from unnest(array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared']) a left join public.fin_profit_and_loss(%L, %L, %L, %L) p on p.area = a group by a) q $q$;
    r := pg_temp.as_user(ug, format(k, org, at.l, at.m, at.m)); was := string_to_array(pg_temp.as_user(uo, format(k, org, at.l, at.m, at.m)), ', ');
    if r like 'ERR%' then v := v || r; end if;
    if exists (select 1 from unnest(string_to_array(r, ', '), was) u(a, b) where a !~ ' hidden$' and a <> b) then v := v || format(' %s %s: %s for %s;', coalesce(at.l::text, 'all'), at.m, r, was::text); end if;
    if pg_temp.as_user(ug, format('select bool_or(p.wage_totals in (%L, %L)) from public.fin_profit_and_loss(%L, %L, %L, %L) p', 'none', 'ended', org, at.l, at.m, at.m)) = 'true' and (select count(*) from regexp_matches(r, ' hidden', 'g')) <> 6 then v := v || ' not all hidden ' || at.m || ' ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('P19' || v); end if;

  -- P20 what a release tells is for good, so nobody is surprised by one that hides: they are told first, and nothing has changed then. Six people in events,
  -- four in no department and one agency worker: some of it shows. With a limit of 20: nothing does.
  v := '';
  perform pg_temp.as_user(uo, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org, loc2, 'insurance'));
  perform pg_temp.person(org, loc2, d_kt, 'salary', 1300000, null, 'agency');
  foreach k in array array['2026-06-01 partly', '2026-07-01 partly', '2026-08-01 hidden'] loop
    at := row(split_part(k, ' ', 1)::date, split_part(k, ' ', 2));
    perform set_config('request.jwt.claims', '', true); update private.fin_settings s set min_pay_group = case at.f2 when 'hidden' then 20 else 5 end where s.organisation_id = org;
    -- July is closed without pay access, and given out later
    if k like '2026-07%' then r := pg_temp.close(ug, org, loc2, at.f1, 'locked'); if r <> '' then v := v || ' reader ' || r; end if; end if;
    was := array[case when k like '2026-07%' then format('select public.fin_release_wages(%L, %L, %L)', org, loc2, at.f1) else format('select public.fin_set_month_status(%L, %L, %L, %L, null, true)', org, loc2, at.f1, 'locked') end];
    select count(*) into n from private.fin_months m where m.organisation_id = org;
    foreach r in array array[null, 'hidden pay_changed', 'yes'] loop
      r := pg_temp.as_user(uo, case when r is null then was[1] else regexp_replace(was[1], '[)]$', format(', p_hidden => %L)', r)) end);
      if r not like 'ERR:22023:The wages of this month would stay hidden%wages_hidden:' || at.f2 || ' few_agency' then v := v || format(' %s not told: %s', k, r); end if;
    end loop;
    perform set_config('request.jwt.claims', '', true);
    if n <> (select count(*) from private.fin_months m where m.organisation_id = org) or exists (select 1 from private.fin_releases w join private.fin_months m on m.id = w.month_id where m.location_id = loc2 and m.month = at.f1) then v := v || ' changed all the same;'; end if;
    r := pg_temp.accept(uo, was[1]); if r <> '' then v := v || ' confirmed ' || r; end if;
    foreach r in array array[uo::text, ug::text] loop
      r := pg_temp.as_user(r::uuid, format('select string_agg(distinct wage_totals, %L) from public.fin_profit_and_loss(%L, %L, %L, %L)', ',', org, loc2, at.f1, at.f1)); if r <> at.f2 then v := v || format(' %s says %s', k, r); end if;
    end loop;
    r := pg_temp.close(uo, org, loc2, at.f1, 'open', 'Look') || pg_temp.as_user(uo, was[1]); if k not like '2026-07%' and r <> '' then v := v || ' told again ' || r; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true); update private.fin_settings s set min_pay_group = 5 where s.organisation_id = org;
  if v = '' then passed := passed + 1; else fails := fails || ('P20' || v); end if;

  -- P16 Finance on its own, from nothing to a locked month: refused without sales, or with a module that is not there
  v := '';
  perform pg_temp.as_user(ub, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org_b, loc_b, x)) from unnest(array['energy', 'rent', 'business_rates', 'insurance']) x;
  r := pg_temp.close(ub, org_b, loc_b, '2026-03-01', 'locked'); if r not like 'ERR:22023:This month cannot be closed yet%' then v := v || ' without sales ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_sales(%L, %L, %L, %L, 5000000)', org_b, loc_b, 'sales_rooms', '2026-03-01')); if r <> '' then v := v || ' type ' || r; end if;
  perform pg_temp.as_user(ub, format('select public.fin_set_source(%L, %L, %L, %L, null)', org_b, loc_b, 'repairs', 'maintenance'));
  r := pg_temp.close(ub, org_b, loc_b, '2026-03-01', 'locked'); if r not like 'ERR:22023:This month cannot be closed yet%' then v := v || ' not connected ' || r; end if;
  perform pg_temp.as_user(ub, format('select public.fin_set_not_used(%L, %L, %L, ''not_used'')', org_b, loc_b, 'repairs'));
  r := pg_temp.close(ub, org_b, loc_b, '2026-03-01', 'locked', null, false); if r <> '' then v := v || ' complete ' || r; end if;
  r := pg_temp.pl(ub, org_b, loc_b, '2026-03-01', 'sales_rooms'); if r <> 'rooms 5000000 locked' then v := v || ' read ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.fin_save_sales(%L, %L, %L, %L, 1)', org_b, loc_b, 'sales_rooms', '2026-03-01')); if r not like 'ERR:22023%closed%' then v := v || ' into a locked month ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('P16' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE PERIODS TESTS FAILED (%/20): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE PERIODS TESTS PASSED (%/20)', passed;
end;
$t$;
