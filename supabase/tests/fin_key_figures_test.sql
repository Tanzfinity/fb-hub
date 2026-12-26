-- Taventra Hub · Finance: what the key figures count (public.fin_key_counts).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 12.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE KEY FIGURES TESTS PASSED (9/9)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; p uuid;
  v text; r text; k text; y0 date := make_date(extract(year from now())::int + 1, 1, 1); passed int := 0; fails text[] := '{}';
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
    -- The counts as this person reads them: rooms | covers | hours, one property after another.
    create function pg_temp.counts(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_aal text default 'aal2') returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select string_agg(concat_ws(%L, x.days, x.rooms_state, x.rooms_available, x.rooms_sold, x.rooms_missing, %L, x.covers_state, x.covers, x.covers_missing, %L, x.hours_state, x.minutes), %L order by x.location_id)
        from public.fin_key_counts(%L, %L, %L) x', ' ', '|', '|', ' / ', p_org, p_loc, p_month), p_aal);
    $b$ $f$;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_b, 'module', 'finance', 'manual');
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay', 'pms', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k) on conflict do nothing;
  end loop;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'finance');

  -- Site A, June 2026: 20 rooms, 12 sold every night, 50 covers and £1,500 of food and drink a day.
  insert into public.pms_connections (organisation_id, location_id, mode, site_id, interface_id, operator_code, endpoint_key, rooms_to_sell)
  select org, loc, 'live', 'x', 1, 'x', e.key, 20 from private.pms_endpoints e limit 1;
  insert into public.pms_daily_figures (organisation_id, location_id, day, inhouse_rooms, inhouse_guests, source)
  select org, loc, g::date, 12, 20, 'rezlynx' from generate_series('2026-06-01'::date, '2026-07-10', '1 day') g;
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence, covers)
  select org, loc, g::date, 'food_drink', 'manual', 150000, 50 from generate_series('2026-06-01'::date, '2026-06-30', '1 day') g;
  p := pg_temp.person(org, loc, d_kt, 'hourly', 1300);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, break_minutes_override, method)
  select org, loc, p, g + interval '9 hours', g + interval '17 hours', 'approved', 30, 'manager' from generate_series('2026-06-01'::timestamptz, '2026-06-10', '1 day') g;

  -- K1 a whole month
  v := '';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r <> '30 known 600 360 0 | known 1500 0 | known 4500' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K1' || v); end if;

  -- K2 rooms: a night without a figure is counted as missing, practice data is no record, and no number of rooms is no number
  v := '';
  delete from public.pms_daily_figures where location_id = loc and day = '2026-06-15';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '30 known 600 348 1 |%' then v := v || ' a day less ' || r; end if;
  update public.pms_daily_figures set source = 'practice' where location_id = loc and day = '2026-06-16';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '30 known 600 336 2 |%' then v := v || ' practice ' || r; end if;
  update public.pms_connections set rooms_to_sell = null where location_id = loc;
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '30 known 600 336 2 |%' then v := v || ' a month that is over lost its number ' || r; end if;
  delete from private.fin_rooms_to_sell where location_id = loc;
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '30 no_rooms_to_sell 336 2 |%' then v := v || ' no number ' || r; end if;
  update public.pms_connections set rooms_to_sell = 20, mode = 'practice' where location_id = loc;
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '30 not_connected | known%' then v := v || ' a practice connection ' || r; end if;
  update public.pms_connections set mode = 'live' where location_id = loc;
  update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = 'pms';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '30 not_connected | known%' then v := v || ' switched off ' || r; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = 'pms';
  if v = '' then passed := passed + 1; else fails := fails || ('K2' || v); end if;

  -- K3 covers: a day of sales without them, a day without takings, two tills on one day; a day without sales needs none
  v := '';
  update public.sales_records set covers = null where location_id = loc and day = '2026-06-03';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '%| known 1450 1 |%' then v := v || ' no covers ' || r; end if;
  update public.sales_records set net_pence = 0 where location_id = loc and day = '2026-06-03';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '%| known 1450 0 |%' then v := v || ' nothing sold ' || r; end if;
  delete from public.sales_records where location_id = loc and day = '2026-06-04';
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '%| known 1400 1 |%' then v := v || ' no takings ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_set_closed_day(%L, %L, %L, %L)', org, loc, '2026-06-04', 'Boiler'));
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '%| known 1400 0 |%' then v := v || ' closed ' || r; end if;
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence, covers)
  values (org, loc, '2026-06-20', 'food_drink', 'till_one', 150000, 50), (org, loc, '2026-06-20', 'food_drink', 'till_two', 150000, 50);
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '%| known % 1 |%' then v := v || ' two tills ' || r; end if;
  delete from public.sales_records where source like 'till%' and location_id = loc;
  if v = '' then passed := passed + 1; else fails := fails || ('K3' || v); end if;

  -- K4 sales typed for a month have no covers, and takings of a few days beside them are not the month's; nothing at all is "none"
  v := '';
  r := pg_temp.counts(uo, org, loc2, '2026-06-01'); if r not like '30 not_connected | none 30 |%' then v := v || ' nothing ' || r; end if;
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence, covers) values (org, loc2, '2026-06-05', 'food_drink', 'manual', 150000, 50);
  r := pg_temp.as_user(uo, format('select public.fin_save_sales(%L, %L, %L, %L, 5000000)', org, loc2, 'sales_food_drink', '2026-06-01')); if r like 'ERR%' then
    -- takings are the usual source here: choose the typed amounts first
    perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'sales_food_drink', 'typed'));
  end if;
  r := pg_temp.counts(uo, org, loc2, '2026-06-01'); if r not like '30 not_connected | not_takings |%' then v := v || ' typed ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K4' || v); end if;

  -- K5 hours only for somebody who can see pay, or once the wage total of that property and month was given out
  v := '';
  r := pg_temp.counts(ug, org, loc, '2026-06-01'); if r not like '%| hidden' then v := v || ' without ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.wage_totals' from public.roles where organisation_id = org and key = 'general_manager';
  r := pg_temp.counts(ug, org, loc, '2026-06-01'); if r not like '%| hidden' then v := v || ' wage totals of one person ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  for n in 1..4 loop
    p := pg_temp.person(org, loc, d_kt, 'hourly', 1300);
    insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, break_minutes_override, method)
    values (org, loc, p, '2026-06-05 09:00+01', '2026-06-05 10:00+01', 'approved', 0, 'manager');
  end loop;
  perform private.fin_work_out_month(org, loc, '2026-06-01');
  r := pg_temp.counts(ug, org, loc, '2026-06-01'); if r not like '%| hidden' then v := v || ' five, open ' || r; end if;
  begin
    -- closed and given out
    insert into private.fin_months (organisation_id, location_id, month, version, status, counts, rows)
    values (org, loc, '2026-06-01', 1, 'locked', private.fin_count_month(org, loc, '2026-06-01'), (select jsonb_agg(to_jsonb(y)) from private.fin_rows_of(org, loc, '2026-06-01') y)) returning id into p;
    r := pg_temp.counts(ug, org, loc, '2026-06-01'); if r not like '%| hidden' then v := v || ' not given out ' || r; end if;
    perform private.fin_release(p);
    r := pg_temp.counts(ug, org, loc, '2026-06-01'); if r not like '%| known 4740' then v := v || ' wage totals ' || r; end if;
    -- hours clocked later don't show
    insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, break_minutes_override, method)
    select org, loc, m.membership_id, '2026-06-06 09:00+01', '2026-06-06 10:00+01', 'approved', 0, 'manager' from (select t.membership_id from public.time_entries t where t.organisation_id = org and t.location_id = loc limit 1) m;
    r := pg_temp.counts(ug, org, loc, '2026-06-01'); if r not like '%| known 4740' then v := v || ' hours after closing ' || r; end if;
    raise exception using errcode = 'ZZ001';
  exception when sqlstate 'ZZ001' then null; end;
  perform set_config('request.jwt.claims', '', true);
  delete from public.role_permissions where organisation_id = org and permission_key = 'finance.wage_totals' and role_id = (select id from public.roles where organisation_id = org and key = 'general_manager');
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc, 'wages', 'bills'));
  r := pg_temp.counts(uo, org, loc, '2026-06-01'); if r not like '%| not_clocked' then v := v || ' typed wages ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K5' || v); end if;

  -- K6 who may ask, and about what
  v := '';
  if pg_temp.counts(ub, org, loc, '2026-06-01') not like 'ERR:42501%' then v := v || ' other business;'; end if;
  if pg_temp.counts(ub, org_b, loc, '2026-06-01') not like 'ERR:42501%' then v := v || ' other business''s property;'; end if;
  if pg_temp.counts(uo, org, loc, '2026-06-01', 'aal1') not like 'ERR:42501%' then v := v || ' one step;'; end if;
  if pg_temp.counts(ud, org, loc, '2026-06-01') not like 'ERR:42501%' then v := v || ' no permission;'; end if;
  if pg_temp.counts(ug, org, loc2, '2026-06-01') not like 'ERR:42501%' then v := v || ' another property;'; end if;
  if pg_temp.counts(ug, org, null, '2026-06-01') not like 'ERR:42501%' then v := v || ' the whole business;'; end if;
  if has_function_privilege('anon', 'public.fin_key_counts(uuid, uuid, date)', 'execute') then v := v || ' anon;'; end if;
  r := pg_temp.counts(uo, org, null, '2026-06-01'); if array_length(string_to_array(r, ' / '), 1) <> 2 then v := v || ' both properties ' || r; end if;
  select x.days::text || '/' || (private.org_today(org) - 1 - date_trunc('month', private.org_today(org) - 1)::date + 1) into r
  from (select (string_to_array(pg_temp.counts(uo, org, loc, date_trunc('month', private.org_today(org) - 1)::date), ' '))[1] as days) x;
  if split_part(r, '/', 1) <> split_part(r, '/', 2) then v := v || ' today counts already ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K6' || v); end if;

  -- K7 the approved budget gives what its sales are worked out from, and nothing once they are typed
  v := '';
  k := pg_temp.as_user(uo, format('select public.fin_start_budget(%L, %L)', org, jsonb_build_object('location_id', loc, 'year', extract(year from y0)::int, 'name', 'Plan', 'from', 'empty')));
  if k like 'ERR%' then v := v || ' start ' || k; else
    insert into private.fin_budget_lines (budget_id, area, line, month, amount_pence, how) values (k::uuid, 'rooms', 'sales_rooms', y0, 100, 'drivers'), (k::uuid, 'food_drink', 'sales_food_drink', y0, 100, 'typed')
    on conflict (budget_id, area, line, month) do update set amount_pence = excluded.amount_pence, how = excluded.how;
    insert into private.fin_budget_drivers (budget_id, month, driver, value) values (k::uuid, y0, 'rooms_available', 20), (k::uuid, y0, 'rooms_sold_bp', 7000), (k::uuid, y0, 'room_rate', 9000), (k::uuid, y0, 'covers', 1500);
    r := pg_temp.as_user(ug, format('select public.fin_budget_rows(%L, %L, %L, %L)->>%L', org, loc, y0, y0, 'drivers')); if r <> '[]' then v := v || ' a draft ' || r; end if;
    update private.fin_budgets set status = 'approved', approved_at = now(), sent_at = now() where id = k::uuid;
    r := pg_temp.as_user(ug, format('select string_agg(concat_ws(%L, d->>%L, d->>%L), %L order by d->>%L) from jsonb_array_elements(public.fin_budget_rows(%L, %L, %L, %L)->%L) d', ' ', 'driver', 'value', ', ', 'driver', org, loc, y0, y0, 'drivers'));
    if r <> 'rooms_available 20, rooms_sold_bp 7000' then v := v || ' approved ' || r; end if;
  end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K7' || v); end if;

  -- K8 rooms to sell have a start date, a month that is over keeps the number of then, and a closed month keeps all of its counts
  v := '';
  perform set_config('request.jwt.claims', '', true);
  delete from public.sales_records where location_id = loc; delete from public.pms_daily_figures where location_id = loc;
  insert into public.pms_daily_figures (organisation_id, location_id, day, inhouse_rooms, inhouse_guests, source)
  select org, loc, g::date, 12, 20, 'rezlynx' from generate_series('2026-05-01'::date, '2026-05-31', '1 day') g;
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence, covers)
  select org, loc, g::date, 'food_drink', 'manual', 150000, 50 from generate_series('2026-05-01'::date, '2026-05-31', '1 day') g;
  delete from private.fin_rooms_to_sell where location_id = loc; update public.pms_connections set rooms_to_sell = null where location_id = loc;
  update public.pms_connections set rooms_to_sell = 20 where location_id = loc;
  r := pg_temp.counts(uo, org, loc, '2026-05-01'); if r not like '31 known 620 372 0 | known 1550 0 |%' then v := v || ' the first number ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.pms_set_rooms(%L, 30)', loc)); if r <> '' then v := v || ' from today ' || r; end if;
  r := pg_temp.counts(uo, org, loc, '2026-05-01'); if r not like '31 known 620 372 0 |%' then v := v || ' an old month changed ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 25, %L)', loc, '2026-05-22')); if r <> '' then v := v || ' from a day ' || r; end if;
  r := pg_temp.counts(uo, org, loc, '2026-05-01'); if r not like '31 known 670 372 0 |%' then v := v || ' 21 days of 20 and 10 of 25 ' || r; end if;
  if (select rooms_to_sell from public.pms_connections where location_id = loc) <> 30 then v := v || ' the number of today changed;'; end if;
  if pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 25, %L)', loc, private.org_today(org) + 1)) not like 'ERR:P0001%' then v := v || ' tomorrow;'; end if;
  if pg_temp.as_user(ug, format('select public.pms_set_rooms_from(%L, 9, %L)', loc, '2026-05-01')) not like 'ERR%' and not (select bool_or(rp.permission_key = 'pms.manage') from public.role_permissions rp join public.roles q on q.id = rp.role_id where q.organisation_id = org and q.key = 'general_manager') then v := v || ' without permission;'; end if;
  if pg_temp.as_user(ub, format('select public.pms_set_rooms_from(%L, 9, %L)', loc, '2026-05-01')) not like 'ERR%' then v := v || ' another business;'; end if;
  perform pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 25, %L)', loc, '2026-05-22'));
  -- a number typed for practice figures is no record
  update public.pms_connections set mode = 'practice' where location_id = loc;
  perform pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 7, %L)', loc, '2026-05-01'));
  if exists (select 1 from private.fin_rooms_to_sell h where h.location_id = loc and h.rooms = 7) then v := v || ' practice rooms;'; end if;
  perform set_config('request.jwt.claims', '', true);
  update public.pms_connections set rooms_to_sell = 25 where location_id = loc; update public.pms_connections set mode = 'live' where location_id = loc;
  -- closed: hours by the clock at that time
  perform set_config('request.jwt.claims', '', true);
  insert into private.fin_not_used (organisation_id, location_id, line, from_month, state) select org, loc, x.key, '2025-01-01', 'not_used' from private.fin_lines x where x.needed and x.key <> 'wages' or x.section = 'stock' or x.key = 'employer_costs'
  on conflict do nothing;
  delete from private.fin_sources where organisation_id = org and figure = 'wages';
  p := (select m.id from public.memberships m join public.staff_profiles sp on sp.membership_id = m.id join private.pay_rates pr on pr.membership_id = m.id where m.organisation_id = org limit 1);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, break_minutes_override, method)
  values (org, loc, p, '2026-05-05 09:00+01', '2026-05-05 11:00+01', 'approved', 0, 'manager');
  k := pg_temp.counts(uo, org, loc, '2026-05-01'); if k not like '%| known 120' then v := v || ' before closing ' || k; end if;
  r := pg_temp.accept(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, %L, true)', org, loc, '2026-05-01', 'locked', 'Done')); if r <> '' then v := v || ' closing ' || r; end if;
  perform set_config('request.jwt.claims', '', true);
  update public.sales_records set covers = 90 where location_id = loc and day = '2026-05-03';
  delete from public.pms_daily_figures where location_id = loc and day = '2026-05-04';
  perform pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 50, %L)', loc, '2026-05-01'));
  perform set_config('request.jwt.claims', '', true);
  insert into private.fin_sources (organisation_id, location_id, figure, owner) values (org, loc, 'wages', 'bills');
  r := pg_temp.counts(uo, org, loc, '2026-05-01'); if r <> k then v := v || ' a closed month changed ' || r; end if;
  r := pg_temp.counts(ug, org, loc, '2026-05-01'); if r <> regexp_replace(k, 'known 120$', 'hidden') then v := v || ' hours of a closed month ' || r; end if;
  -- opened again, it counts anew
  r := pg_temp.accept(uo, format('select public.fin_set_month_status(%L, %L, %L, %L, %L)', org, loc, '2026-05-01', 'provisional', 'Look')); if r <> '' then v := v || ' opening ' || r; end if;
  r := pg_temp.counts(uo, org, loc, '2026-05-01'); if r <> '31 known 1300 360 1 | known 1590 0 | not_clocked' then v := v || ' opened ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K8' || v); end if;

  -- K9 an earlier start date keeps the later ones; each date is listed, changed and taken away by itself
  v := '';
  perform set_config('request.jwt.claims', '', true);
  delete from private.fin_rooms_to_sell where location_id = loc2;
  insert into public.pms_connections (organisation_id, location_id, mode, site_id, interface_id, operator_code, endpoint_key, rooms_to_sell)
  select org, loc2, 'live', 'y', 1, 'y', e.key, 40 from private.pms_endpoints e limit 1;
  k := format('select string_agg(d.from_day || %L || coalesce(d.rooms::text, %L), %L order by d.from_day) from public.pms_rooms_dates(%L) d', '=', '-', ' ', loc2);
  r := pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 50, %L)', loc2, '2026-04-16')) || pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 48, %L)', loc2, '2024-02-20')); if r <> '' then v := v || ' save ' || r; end if;
  r := pg_temp.as_user(uo, k); if r <> '2000-01-01=40 2024-02-20=48 2026-04-16=50' then v := v || ' dates ' || r; end if;
  if (select c.rooms_to_sell from public.pms_connections c where c.location_id = loc2) <> 50 then v := v || ' the number of today;'; end if;
  r := pg_temp.counts(uo, org, loc2, '2026-05-01'); if split_part(r, ' ', 3) <> '1550' then v := v || ' May ' || r; end if;
  r := pg_temp.counts(uo, org, loc2, '2026-03-01'); if split_part(r, ' ', 3) <> '1488' then v := v || ' March ' || r; end if;
  -- the same date again changes it; no number from a day on is an answer too
  r := pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 52, %L)', loc2, '2026-04-16')); if r <> '' then v := v || ' change ' || r; end if;
  if pg_temp.as_user(uo, k) <> '2000-01-01=40 2024-02-20=48 2026-04-16=52' or (select c.rooms_to_sell from public.pms_connections c where c.location_id = loc2) <> 52 then v := v || ' changed ' || pg_temp.as_user(uo, k); end if;
  r := pg_temp.as_user(uo, format('select public.pms_set_rooms_from(%L, 5001, %L)', loc2, '2026-04-16')); if r not like 'ERR:P0001:Rooms to sell%' then v := v || ' too many ' || r; end if;
  -- taken away: the date before it counts on, and today's number follows; the first one can only be changed
  r := pg_temp.as_user(uo, format('select public.pms_remove_rooms_from(%L, %L)', loc2, '2026-04-16')); if r <> '' then v := v || ' remove ' || r; end if;
  if pg_temp.as_user(uo, k) <> '2000-01-01=40 2024-02-20=48' or (select c.rooms_to_sell from public.pms_connections c where c.location_id = loc2) <> 48 then v := v || ' removed ' || pg_temp.as_user(uo, k); end if;
  if pg_temp.as_user(uo, format('select public.pms_remove_rooms_from(%L, %L)', loc2, '2026-04-16')) not like 'ERR:P0001:%' then v := v || ' removed twice;'; end if;
  if pg_temp.as_user(uo, format('select public.pms_remove_rooms_from(%L, %L)', loc2, '2000-01-01')) not like 'ERR:P0001:%' then v := v || ' the first one;'; end if;
  foreach r in array array[k, format('select public.pms_remove_rooms_from(%L, %L)', loc2, '2024-02-20')] loop
    if pg_temp.as_user(ub, r) not like 'ERR:42501%' or pg_temp.as_user(ug, r) not like 'ERR:42501%' then v := v || ' without access: ' || r; end if;
  end loop;
  if has_function_privilege('anon', 'public.pms_rooms_dates(uuid)', 'execute') or has_function_privilege('anon', 'public.pms_remove_rooms_from(uuid, date)', 'execute') then v := v || ' anon;'; end if;
  if (select count(*) from public.audit_logs a where a.organisation_id = org and a.entity_type = 'pms_connection' and a.changes::text ~ '2026-04-16') < 3 then v := v || ' audit;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('K9' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE KEY FIGURES TESTS FAILED (%/9): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE KEY FIGURES TESTS PASSED (%/9)', passed;
end;
$t$;
