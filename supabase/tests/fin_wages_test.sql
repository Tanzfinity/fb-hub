-- Taventra Hub · Finance 5/6: wages, employer costs and pay privacy.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 5.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE WAGES TESTS PASSED (20/20)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; d_rc uuid;
  v text; r text; n numeric; k text; passed int := 0; fails text[] := '{}';
  sp uuid; nr uuid; sq uuid; ppl uuid[]; before text; i int;
  h1 uuid; s1 uuid; s2 uuid; s3 uuid; at_t uuid; under_t uuid; y1 uuid; y2 uuid; ap uuid; g22 uuid; hol uuid; sick uuid; two uuid; nod uuid; ag uuid; nor uuid; bx uuid; by1 uuid;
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
    create function pg_temp.worked(p_m uuid, p_loc uuid, p_from timestamptz, p_hours numeric, p_status text default 'approved') returns void language sql as $b$
      insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, status, method)
      select m.organisation_id, p_loc, m.id, p_from, p_from + make_interval(mins => (p_hours * 60)::int), p_status, 'manager' from public.memberships m where m.id = p_m;
    $b$;
    create function pg_temp.pay(p_m uuid, p_loc uuid, p_month date) returns text language sql as $b$
      select coalesce(string_agg(w.area || ' ' || round(w.wages_pence, 2) || ' ' || round(w.employer_pence, 2), ', ' order by w.area), 'none')
      from public.memberships m cross join lateral private.fin_wage_people(m.organisation_id, p_loc, p_month) w
      where m.id = p_m and w.membership_id = m.id;
    $b$;
    -- A property for one story about privacy: the general manager runs it, and nothing stops its months from being locked.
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
    create function pg_temp.lock(p_uid uuid, p_org uuid, p_loc uuid, p_month date, p_status text default 'locked') returns text language sql as $b$
      select pg_temp.accept(p_uid, format('select public.fin_set_month_status(%L, %L, %L, %L, %L)', p_org, p_loc, p_month, p_status, 'because'));
    $b$;
    -- What somebody reads about pay, after everything has been worked out again.
    create function pg_temp.seen(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language plpgsql as $b$
    begin
      perform private.fin_work_out_month(p_org, p_loc, p_month);
      return pg_temp.as_user(p_uid, format('select string_agg(area || %L || line || %L || coalesce(amount_pence::text, status), %L order by area, line)
        from public.fin_profit_and_loss(%L, %L, %L, %L) where line in (%L, %L, %L)', ':', '=', ' ', p_org, p_loc, p_month, p_month, 'wages', 'employer_costs', 'agency'));
    end $b$;
    create function pg_temp.why(p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language sql as $b$
      select pg_temp.as_user(p_uid, format('select string_agg(distinct source, %L order by source) from public.fin_profit_and_loss(%L, %L, %L, %L) where status = %L', ',', p_org, p_loc, p_month, p_month, 'hidden'));
    $b$;
    -- What the reader is told once the owner has closed the month, as if it were given out for the first time.
    create function pg_temp.give(p_owner uuid, p_uid uuid, p_org uuid, p_loc uuid, p_month date) returns text language plpgsql as $b$
    declare r text;
    begin
      perform pg_temp.lock(p_owner, p_org, p_loc, p_month, 'open');
      perform set_config('request.jwt.claims', '', true);
      delete from private.fin_releases w using private.fin_months m where m.id = w.month_id and m.organisation_id = p_org and m.location_id is not distinct from p_loc and m.month = p_month;
      r := pg_temp.lock(p_owner, p_org, p_loc, p_month);
      return case when r <> '' then r else pg_temp.seen(p_uid, p_org, p_loc, p_month) end;
    end $b$; $f$;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org, org_b]) o where status = 'available';
  foreach k in array array['staff', 'rota', 'time_attendance', 'hr_pay', 'finance'] loop
    insert into public.organisation_modules (organisation_id, module_key) values (org, k), (org_b, k) on conflict do nothing;
  end loop;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin desk', 'reception') returning id into d_rc;

  -- W1 hourly and salaried: hours x rate, and a twelfth of the salary however many hours are clocked
  v := '';
  h1 := pg_temp.person(org, loc, d_kt, 'hourly', 1250);
  perform pg_temp.worked(h1, loc, '2026-06-02 09:00+01', 8), pg_temp.worked(h1, loc, '2026-06-03 09:00+01', 7.25, 'completed'),
          pg_temp.worked(h1, loc, '2026-07-01 09:00+01', 8);
  s1 := pg_temp.person(org, loc, d_kt, 'salary', 3000000);
  perform pg_temp.worked(s1, loc, '2026-06-02 09:00+01', 12);
  r := pg_temp.pay(h1, loc, '2026-06-01'); if r <> 'food_drink 19062.50 0.00' then v := v || ' hourly ' || r; end if;
  r := pg_temp.pay(s1, loc, '2026-06-01'); if r <> 'food_drink 250000.00 37185.00' then v := v || ' salaried ' || r; end if;
  -- a rise in the middle of the month, entered twice for the same day: the later entry counts, from that day
  bx := pg_temp.person(org, loc, d_kt, 'hourly', 1000);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from, created_at)
  values (org, bx, 'hourly', 9000, '2026-10-15', now()), (org, bx, 'hourly', 2000, '2026-10-15', now() + interval '1 hour');
  perform pg_temp.worked(bx, loc, '2026-10-14 09:00+01', 1), pg_temp.worked(bx, loc, '2026-10-15 09:00+01', 1);
  r := pg_temp.pay(bx, loc, '2026-10-01'); if r <> 'food_drink 3000.00 0.00' then v := v || ' rise ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W1' || v); end if;

  -- W2 a salaried person who never clocks in
  s2 := pg_temp.person(org, loc, d_rc, 'salary', 3000000);
  r := pg_temp.pay(s2, loc, '2026-06-01');
  if r = 'rooms 250000.00 37185.00' then passed := passed + 1; else fails := fails || ('W2 ' || r); end if;

  -- W3 a starter on the 16th of a 30-day month costs half; a leaver on the 10th a third
  v := '';
  s3 := pg_temp.person(org, loc, d_rc, 'salary', 2400000, null, 'full_time', '2026-06-16');
  r := pg_temp.pay(s3, loc, '2026-06-01'); if r not like 'rooms 100000.00 %' then v := v || ' starter ' || r; end if;
  r := pg_temp.pay(s3, loc, '2026-05-01'); if r <> 'none' then v := v || ' before ' || r; end if;
  update public.memberships set starts_on = '2026-01-01', ends_on = '2026-06-10' where id = s3;
  r := pg_temp.pay(s3, loc, '2026-06-01'); if r not like 'rooms 66666.67 %' then v := v || ' leaver ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W3' || v); end if;

  -- W4 National Insurance and pension: under, at and over the thresholds; under 21; apprentices under 25
  v := '';
  under_t := pg_temp.person(org, loc, d_rc, 'salary', 480000); at_t := pg_temp.person(org, loc, d_rc, 'salary', 500400);
  y1 := pg_temp.person(org, loc, d_rc, 'salary', 3000000, '2005-07-01'); y2 := pg_temp.person(org, loc, d_rc, 'salary', 6000000, '2005-07-01');
  ap := pg_temp.person(org, loc, d_rc, 'salary', 3000000, '2002-01-01', 'apprentice'); g22 := pg_temp.person(org, loc, d_rc, 'salary', 3000000, '2004-01-01');
  r := pg_temp.pay(under_t, loc, '2026-06-01'); if r <> 'rooms 40000.00 0.00' then v := v || ' under ' || r; end if;
  r := pg_temp.pay(at_t, loc, '2026-06-01'); if r <> 'rooms 41700.00 0.00' then v := v || ' at ' || r; end if;
  r := pg_temp.pay(y1, loc, '2026-06-01'); if r <> 'rooms 250000.00 5940.00' then v := v || ' under 21 ' || r; end if;
  r := pg_temp.pay(y1, loc, '2026-07-01'); if r <> 'rooms 250000.00 37185.00' then v := v || ' 21 this month ' || r; end if;
  r := pg_temp.pay(y2, loc, '2026-06-01'); if r <> 'rooms 500000.00 23172.51' then v := v || ' under 21 over the upper limit ' || r; end if;
  r := pg_temp.pay(ap, loc, '2026-06-01'); if r <> 'rooms 250000.00 5940.00' then v := v || ' apprentice ' || r; end if;
  r := pg_temp.pay(g22, loc, '2026-06-01'); if r <> 'rooms 250000.00 37185.00' then v := v || ' 22 ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W4' || v); end if;

  -- W5 paid holiday and sick pay once each for an hourly person; nothing on top of a salary
  v := '';
  hol := pg_temp.person(org, loc, d_kt, 'hourly', 1200);
  for i in 0..44 loop
    if extract(isodow from date '2026-04-06' + i) < 6 then perform pg_temp.worked(hol, loc, (date '2026-04-06' + i + time '09:00') at time zone 'Europe/London', 8); end if;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  foreach bx in array array[hol, s2] loop
    perform set_config('fbhub.leave_for', bx::text, true);
    insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, hours_per_day)
    select org, bx, t.id, '2026-06-08', '2026-06-08', 8 from public.leave_types t where t.organisation_id = org and t.system_key = 'holiday';
    insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, note)
    select org, bx, t.id, '2026-06-15', '2026-06-19', 'x' from public.leave_types t where t.organisation_id = org and t.system_key = 'sick';
  end loop;
  perform set_config('fbhub.leave_for', '', true);
  select e.ssp_pence into n from private.ssp_estimate(org, '2026-06-01', '2026-06-30') e where e.membership_id = hol;
  if coalesce(n, 0) <= 0 then v := v || ' no sick pay to test with;'; end if;
  r := pg_temp.pay(hol, loc, '2026-06-01'); if r not like 'food_drink ' || (9600 + n) || '.00 %' then v := v || ' hourly ' || r || ' sick pay ' || coalesce(n::text, 'none'); end if;
  r := pg_temp.pay(s2, loc, '2026-06-01'); if r <> 'rooms 250000.00 37185.00' then v := v || ' salaried ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W5' || v); end if;

  -- W6 the general manager without "See wage totals": nothing at all, and why. With it: nothing until the owner closes the month, then groups of 12, 6 and 3.
  -- The 3 is hidden, and the 6 with it: the two together are one amount. One amount for each group holds wages and
  -- employer costs (110,185 a month each). Reopened, there is nothing again.
  v := '';
  sp := pg_temp.site(org, ug, 'Six');
  perform pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'salary', 1200000) from generate_series(1, 12);
  perform pg_temp.person(org, sp, pg_temp.dep(sp, 'reception'), 'salary', 1200000) from generate_series(1, 6);
  perform pg_temp.person(org, sp, null, 'salary', 1200000) from generate_series(1, 3);
  -- a property of 4 hides its total as well; one of 5 does not
  sq := pg_temp.site(org, ug, 'Four');
  perform pg_temp.person(org, sq, pg_temp.dep(sq, 'kitchen'), 'salary', 1200000) from generate_series(1, 4);
  r := pg_temp.seen(ug, org, sp, '2026-06-01'); if r <> 'all:wages=hidden food_drink:wages=hidden rooms:wages=hidden shared:wages=hidden' then v := v || ' without ' || r; end if;
  if pg_temp.why(ug, org, sp, '2026-06-01') <> 'no_wage_totals' then v := v || ' why ' || pg_temp.why(ug, org, sp, '2026-06-01'); end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'finance.wage_totals' from public.roles where organisation_id = org and key = 'general_manager';
  foreach k in array array['open', 'locked', 'reopened'] loop
    if k <> 'open' then r := pg_temp.lock(uo, org, sp, '2026-06-01', case k when 'locked' then 'locked' else 'open' end); if r <> '' then v := v || ' lock ' || r; end if; end if;
    r := pg_temp.seen(ug, org, sp, '2026-06-01'); if r <> (case k when 'locked' then 'all:wages=991665 food_drink:wages=1322220 rooms:wages=hidden shared:wages=hidden' else 'all:wages=hidden events:wages=hidden food_drink:wages=hidden other:wages=hidden rooms:wages=hidden shared:wages=hidden spa:wages=hidden' end) then v := v || ' ' || k || ' ' || r; end if;
    r := pg_temp.why(ug, org, sp, '2026-06-01'); if r <> (case k when 'locked' then 'few_people,hidden_with_others' when 'open' then 'not_released' else 'reopened' end) then v := v || ' why ' || k || ' ' || r; end if;
  end loop;
  perform pg_temp.lock(uo, org, sp, '2026-06-01'); r := pg_temp.seen(ug, org, sp, '2026-06-01') || ' ' || pg_temp.why(ug, org, sp, '2026-06-01'); if r <> 'all:wages=hidden events:wages=hidden food_drink:wages=hidden other:wages=hidden rooms:wages=hidden shared:wages=hidden spa:wages=hidden reopened' then v := v || ' closed again ' || r; end if;
  r := pg_temp.give(uo, ug, org, sq, '2026-06-01'); if r <> 'all:wages=hidden food_drink:wages=hidden' then v := v || ' four ' || r; end if;
  perform pg_temp.person(org, sq, pg_temp.dep(sq, 'kitchen'), 'salary', 1200000);
  r := pg_temp.give(uo, ug, org, sq, '2026-06-01'); if r <> 'food_drink:wages=550925' then v := v || ' five ' || r; end if;
  -- one more at the desk with hours and no rate: the closed month stays as it is, and reopened it can't be closed
  nr := pg_temp.person(org, sq, pg_temp.dep(sq, 'reception'), 'salary', 1200000);
  update private.pay_rates set effective_from = '2099-01-01' where membership_id = nr;
  perform pg_temp.worked(nr, sq, '2026-06-02 09:00+01', 8);
  r := pg_temp.seen(ug, org, sq, '2026-06-01'); if r <> 'food_drink:wages=550925' then v := v || ' no rate ' || r; end if;
  r := pg_temp.give(uo, ug, org, sq, '2026-06-01'); if r not like 'ERR:22023:This month cannot be closed yet%' then v := v || ' closed without a rate ' || r; end if;
  r := pg_temp.seen(ug, org, sq, '2026-06-01'); if r <> 'all:wages=hidden events:wages=hidden food_drink:wages=hidden other:wages=hidden rooms:employer_costs=missing rooms:wages=missing rooms:wages=hidden shared:wages=hidden spa:wages=hidden' then v := v || ' reopened without a rate ' || r; end if;
  -- two-step sign-in and the property still count
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_profit_and_loss(%L, %L, %L, %L)', org, sq, '2026-06-01', '2026-06-01'), 'aal1'); if r not like 'ERR:42501%' then v := v || ' aal1 ' || r; end if;
  r := pg_temp.as_user(ug, format('select count(*) from public.fin_profit_and_loss(%L, %L, %L, %L)', org, loc2, '2026-06-01', '2026-06-01')); if r not like 'ERR:42501%' then v := v || ' other property ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W6' || v); end if;

  -- W7 every amount that can be worked out from an answer holds at least five people. Somebody in two groups is one person.
  v := '';
  sp := pg_temp.site(org, ug, 'Seven'); ppl := '{}';
  for i in 1..3 loop
    ppl := ppl || pg_temp.person(org, sp, null, 'hourly', 1000);
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, is_primary) values (org, ppl[i], sp, pg_temp.dep(sp, 'kitchen'), false), (org, ppl[i], sp, pg_temp.dep(sp, 'reception'), false);
    foreach k in array array['kitchen', 'reception'] loop
      insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at) values (org, sp, pg_temp.dep(sp, k), ppl[i], case k when 'kitchen' then '2026-06-03 09:00+01'::timestamptz else '2026-06-04 09:00+01' end, case k when 'kitchen' then '2026-06-03 17:00+01'::timestamptz else '2026-06-04 17:00+01' end) returning id into bx;
      insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, status, method)
      select org, sp, ppl[i], bx, sh.starts_at, sh.ends_at, 'approved', 'manager' from public.shifts sh where sh.id = bx;
    end loop;
  end loop;
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01'); if r <> 'all:wages=hidden food_drink:wages=hidden rooms:wages=hidden' then v := v || ' three people in two groups ' || r; end if;
  -- two more at the desk: five there, three in the kitchen, five in all
  perform pg_temp.lock(uo, org, sp, '2026-06-01', 'open');
  for i in 1..2 loop bx := pg_temp.person(org, sp, pg_temp.dep(sp, 'reception'), 'hourly', 1000); perform pg_temp.worked(bx, sp, '2026-06-03 09:00+01', 8); end loop;
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01'); if r <> 'all:wages=64000 food_drink:wages=hidden rooms:wages=hidden' then v := v || ' five people in two groups ' || r; end if;
  -- the same rule against every size of three groups: what is shown, and what is left of the total, is never a small group
  for i in 0..342 loop
    declare c int[] := array[i % 7, i / 7 % 7, i / 49]; g record; rest int;
    begin
      select * into g from private.fin_choose((select coalesce(jsonb_agg(jsonb_build_object('a', x.a, 'n', x.n)), '[]') from (values (1, c[1]), (2, c[2]), (32, c[3])) x(a, n) where x.n > 0),
        case when c[1] > 0 then 1 else 0 end + case when c[2] > 0 then 2 else 0 end + case when c[3] > 0 then 32 else 0 end, false, 5);
      select coalesce(sum(x.n) filter (where g.shown & x.a = 0), 0) into rest from (values (1, c[1]), (2, c[2]), (32, c[3])) x(a, n);
      if exists (select 1 from (values (1, c[1]), (2, c[2]), (32, c[3])) x(a, n) where g.shown & x.a <> 0 and x.n < 5) or (g.total and rest between 1 and 4) or (rest > 0 and not g.total and (g.shown > 0 or rest >= 5)) then
        v := v || format(' sizes %s: %s', c, g); end if;
    end;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('W7' || v); end if;

  -- W8 agency staff from the clock: always inside the hidden total, and never counted beside employees, because the
  -- agency's bill tells what they cost. With too few of them the total is hidden; which parts show does not depend on them. The
  -- agency's own bill shows.
  v := '';
  foreach k in array array['12 6 all:wages=120000 food_drink:agency=hidden rooms:wages=1322220', '12 3 all:wages=hidden food_drink:agency=hidden rooms:wages=1322220',
                           '3 6 all:wages=hidden food_drink:agency=hidden rooms:wages=hidden', '0 4 all:wages=hidden food_drink:agency=hidden', '0 5 all:wages=100000 food_drink:agency=hidden'] loop
    sp := pg_temp.site(org, ug, 'Eight ' || k);
    perform pg_temp.person(org, sp, pg_temp.dep(sp, 'reception'), 'salary', 1200000) from generate_series(1, split_part(k, ' ', 1)::int);
    for i in 1..split_part(k, ' ', 2)::int loop bx := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'hourly', 2000, null, 'agency'); perform pg_temp.worked(bx, sp, '2026-06-03 09:00+01', 10); end loop;
    -- nobody but agency staff: somebody who can see pay says that wages were nothing, or nobody is employed here
    if k like '0 4%' then
      if pg_temp.lock(uo, org, sp, '2026-06-01') not like 'ERR:22023:This month cannot be closed yet%' then v := v || ' closed without wages;'; end if;
      r := format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, sp, 'wages', '2026-06-01');
      if pg_temp.as_user(ug, r) not like 'ERR:42501%' or pg_temp.as_user(uo, r) <> '' then v := v || ' nothing spent ' || pg_temp.as_user(uo, r); end if;
      if pg_temp.why(ug, org, sp, '2026-06-01') <> 'not_released' then v := v || ' before closing ' || pg_temp.why(ug, org, sp, '2026-06-01'); end if;
    elsif k like '0 5%' then perform set_config('request.jwt.claims', '', true);
      insert into public.staff_profiles (organisation_id, membership_id, employment_type) select org, m.id, 'agency' from public.memberships m where m.organisation_id = org and m.user_id = ug on conflict (membership_id) do update set employment_type = 'agency';
    end if;
    r := pg_temp.give(uo, ug, org, sp, '2026-06-01');
    if r <> substring(k from '[0-9]+ [0-9]+ (.*)') then v := v || ' ' || split_part(k, ' all', 1) || ': ' || r; end if;
  end loop;
  -- the agency's bill, the wages of nobody, and no hours beside them: one worker's rate could be worked out
  sp := pg_temp.site(org, ug, 'Agency only'); perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, sp, 'agency', 'bills'));
  bx := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'hourly', 2000, null, 'agency'); perform pg_temp.worked(bx, sp, '2026-06-03 09:00+01', 10);
  perform pg_temp.as_user(ug, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'Any Agency', 'bill_date', '2026-06-02', 'line', 'agency', 'area', 'food_drink', 'net_pence', 25000)));
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01') || ' ' || pg_temp.as_user(ug, format('select hours_state from public.fin_key_counts(%L, %L, %L)', org, sp, '2026-06-01')); if r <> 'food_drink:agency=25000 hidden' then v := v || ' agency only ' || r; end if;
  perform set_config('request.jwt.claims', '', true); update public.staff_profiles f set employment_type = null from public.memberships m where m.id = f.membership_id and m.organisation_id = org and m.user_id = ug;
  sp := pg_temp.site(org, ug, 'Nothing said'); perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, sp, 'agency', 'bills'));
  bx := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'hourly', 2000, null, 'agency'); perform pg_temp.worked(bx, sp, '2026-06-03 09:00+01', 10);
  r := format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, sp, 'wages', '2026-06-01'); r := pg_temp.as_user(uo, r); if r <> '' then v := v || ' say ' || r; end if;
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01') || ' ' || pg_temp.as_user(ug, format('select hours_state from public.fin_key_counts(%L, %L, %L)', org, sp, '2026-06-01')); if r <> 'all:wages=0 hidden' then v := v || ' nothing said ' || r; end if;
  -- not while somebody employed has pay there
  bx := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'hourly', 2000); perform pg_temp.worked(bx, sp, '2026-07-03 09:00+01', 10);
  if pg_temp.as_user(uo, format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, sp, 'wages', '2026-07-01')) not like 'ERR:22023:Something is entered%' then v := v || ' nothing beside pay;'; end if;
  sp := pg_temp.site(org, ug, 'Agency bill');
  perform pg_temp.as_user(ug, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'Any Agency', 'bill_date', '2026-06-02', 'line', 'agency', 'area', 'spa', 'net_pence', 4300)));
  r := pg_temp.seen(ug, org, sp, '2026-06-01'); if r <> 'all:wages=hidden events:wages=hidden food_drink:wages=hidden other:wages=hidden rooms:wages=hidden shared:wages=hidden shared:wages=missing spa:agency=4300 spa:wages=hidden' then v := v || ' bill ' || r; end if;
  -- one person who is not agency staff belongs there, without hours or pay: the month stays open and says why, naming nobody, until pay access says there was nothing
  k := format('select string_agg(distinct x.source, %L) from public.fin_profit_and_loss(%L, %L, %L, %L) x where x.line = %L and x.status = %L', ',', org, sp, '2026-06-01', '2026-06-01', 'wages', 'missing');
  if pg_temp.as_user(ug, k) <> 'beside_agency' or pg_temp.as_user(uo, k) <> 'beside_agency' then v := v || ' beside agency staff: ' || pg_temp.as_user(uo, k); end if;
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01'); if r not like 'ERR:22023:This month cannot be closed yet%' then v := v || ' closed without an answer ' || r; end if;
  r := format('select public.fin_set_nothing_spent(%L, %L, %L, %L)', org, sp, 'wages', '2026-06-01');
  if pg_temp.as_user(ug, r) not like 'ERR:42501%' then v := v || ' said without pay access;'; end if;
  r := pg_temp.as_user(uo, r) || pg_temp.give(uo, ug, org, sp, '2026-06-01'); if r <> 'all:wages=0 spa:agency=4300' then v := v || ' answered ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W8' || v); end if;

  -- W9 typed wages say how many people they are for. The largest number of one entry that counts that month opens the one total;
  -- people known from the clock do not, and an empty number keeps it hidden.
  v := '';
  sp := pg_temp.site(org, ug, 'Nine');
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, sp, 'wages', 'bills'));
  perform pg_temp.person(org, sp, pg_temp.dep(sp, 'reception'), 'salary', 1200000) from generate_series(1, 5);
  -- the review's case: payroll in June only, and one director every month
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'Payroll', 'bill_date', '2026-06-02', 'line', 'wages', 'area', 'rooms', 'net_pence', 777777, 'people', 12)));
  if r like 'ERR%' then v := v || ' type ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', sp, 'name', 'Directors pay', 'line', 'wages', 'area', 'shared', 'net_pence', 313131, 'from_month', '2026-06-01')));
  if r like 'ERR%' then v := v || ' regular ' || r; end if;
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01') || ' / ' || pg_temp.seen(uo, org, sp, '2026-06-01');
  if r <> 'all:wages=1090908 rooms:wages=hidden shared:wages=hidden / rooms:wages=777777 shared:wages=313131' then v := v || ' June ' || r; end if;
  r := pg_temp.give(uo, ug, org, sp, '2026-07-01') || ' ' || pg_temp.why(ug, org, sp, '2026-07-01');
  if r <> 'all:wages=hidden shared:wages=hidden people_not_typed,typed_pay' then v := v || ' July, no number ' || r; end if;
  -- several entries for few people never add up to enough
  perform pg_temp.lock(uo, org, sp, '2026-07-01', 'open');
  for i in 2..4 loop
    r := pg_temp.as_user(uo, format('select public.fin_save_regular_cost(%L, %L)', org, jsonb_build_object('location_id', sp, 'name', 'Team ' || i, 'line', 'wages', 'area', 'shared', 'net_pence', 1000, 'from_month', '2026-07-01', 'people', i)));
    if r like 'ERR%' then v := v || ' team ' || r; end if;
  end loop;
  r := pg_temp.give(uo, ug, org, sp, '2026-07-01') || ' ' || pg_temp.why(ug, org, sp, '2026-07-01');
  if r <> 'all:wages=hidden shared:wages=hidden few_people,typed_pay' then v := v || ' 2, 3 and 4 ' || r; end if;
  -- a credit note takes the payroll away again: what is left is the director's
  perform pg_temp.lock(uo, org, sp, '2026-06-01', 'open');
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'Payroll', 'bill_date', '2026-06-20', 'line', 'wages', 'area', 'rooms', 'net_pence', 777777, 'people', 12, 'is_credit', true)));
  r := pg_temp.give(uo, ug, org, sp, '2026-06-01'); if r !~ '^all:wages=hidden' then v := v || ' credited ' || r; end if;
  -- without Rota or HR & Pay the number is all there is
  r := pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org, jsonb_build_object('location_id', sp, 'supplier_name', 'Payroll', 'bill_date', '2025-06-02', 'line', 'wages', 'area', 'rooms', 'net_pence', 500, 'people', 5)));
  r := pg_temp.give(uo, ug, org, sp, '2025-06-01'); if r <> 'all:wages=500 rooms:wages=hidden' then v := v || ' five typed ' || r; end if;
  -- one level down: typed or uploaded wages beside clocked wages in one month are one amount, never two to compare
  foreach k in array array['typed', 'accounts'] loop
    sq := pg_temp.site(org, ug, 'Beside ' || k); perform set_config('request.jwt.claims', '', true);
    insert into private.fin_months (organisation_id, location_id, month, version, status, rows, typed_people, account_people)
    values (org, sq, '2026-05-01', 1, 'locked', to_jsonb(array[row(sq, '2026-05-01', 'shared', 'wages', 700, 'ok', k), row(sq, '2026-05-01', 'rooms', 'wages', 500, 'estimate', case k when 'typed' then 'typed_and_bills' else 'clock' end)]::private.fin_row[]), 9, 9) returning id into bx;
    if private.fin_release(bx) is distinct from 'shown' then v := v || ' not given out;'; end if;
    select string_agg(c.area || ' ' || coalesce(c.amount_pence::text, c.status), ', ' order by c.area) into r from private.fin_releases w cross join lateral jsonb_populate_recordset(null::private.fin_row, w.cells) c where w.month_id = bx;
    if r <> 'all 1200, rooms hidden, shared hidden' then v := v || ' beside the clock, ' || k || ': ' || r; end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('W9' || v); end if;

  -- W10 who may see pay, and nobody's rate comes out of any finance function
  v := '';
  foreach r in array array[uo::text || ' aal2 true', uo::text || ' aal1 false', ug::text || ' aal2 false', ub::text || ' aal2 false'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', split_part(r, ' ', 1), 'role', 'authenticated', 'aal', split_part(r, ' ', 2))::text, true);
    if private.fin_sees_pay(org)::text <> split_part(r, ' ', 3) then v := v || ' ' || r; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_refresh(%L, %L, %L)', org, loc, '2026-06-01'))
    || pg_temp.as_user(ug, format('select public.fin_setup(%L)', org))
    || pg_temp.as_user(ug, format('select coalesce(string_agg(to_jsonb(x)::text, %L), %L) from public.fin_bills(%L, null, %L, %L) x', ' ', '', org, '2026-01-01', '2026-06-01'));
  r := regexp_replace(r, '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}', '', 'g');  -- a random id can hold these digits
  if r ~ '(ERR|250000|3000000|1250)' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W10' || v); end if;

  -- W11 another business
  v := '';
  bx := pg_temp.person(org_b, loc_b, null, 'salary', 1200000);
  if exists (select 1 from private.fin_wage_people(org_b, loc_b, '2026-06-01') w where w.membership_id <> bx) then v := v || ' people of A in B;'; end if;
  if exists (select 1 from private.fin_wage_people(org, loc_b, '2026-06-01')) or exists (select 1 from private.fin_wage_people(org, loc, '2026-06-01') w where w.membership_id = bx) then v := v || ' people of B in A;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W11' || v); end if;

  -- W12 two properties: a salary is shared by the time worked, and its employer costs are worked out once
  v := '';
  two := pg_temp.person(org, loc, d_kt, 'salary', 3000000);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, two, loc2);
  perform pg_temp.worked(two, loc, '2026-06-02 09:00+01', 6), pg_temp.worked(two, loc2, '2026-06-03 09:00+01', 4);
  r := pg_temp.pay(two, loc, '2026-06-01') || ' / ' || pg_temp.pay(two, loc2, '2026-06-01') || ' / ' || pg_temp.pay(two, loc, '2026-07-01') || ' / ' || pg_temp.pay(two, loc2, '2026-07-01');
  if r <> 'food_drink 150000.00 22311.00 / shared 100000.00 14874.00 / food_drink 250000.00 37185.00 / none' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W12' || v); end if;

  -- W13 no department: shared, and it says so
  nod := pg_temp.person(org, loc2, null, 'hourly', 1000);
  perform pg_temp.worked(nod, loc2, '2026-08-04 09:00+01', 5);
  select string_agg(x.line || ' ' || x.area || ' ' || x.pence || ' ' || x.status || ' ' || x.source, ', ' order by x.line) into r from private.fin_wage_rows(org, loc2, '2026-08-01') x;
  if r = 'employer_costs shared 0 estimate clock, wages shared 5000 estimate clock_no_department' then passed := passed + 1; else fails := fails || ('W13 ' || coalesce(r, 'none')); end if;

  -- W14 no published rates (before 06/04/2026 and from April 2027): missing, never an old rate
  v := '';
  foreach r in array array['2026-03-01 null missing', '2026-04-01 37185 estimate', '2027-03-01 37185 estimate', '2027-04-01 null missing'] loop
    select coalesce(x.pence::text, 'null') || ' ' || x.status into k from private.fin_wage_rows(org_b, loc_b, split_part(r, ' ', 1)::date) x where x.line = 'employer_costs';
    if split_part(r, ' ', 1) || ' ' || replace(coalesce(k, 'none'), '10185', '37185') <> r then v := v || ' ' || r || ' got ' || coalesce(k, 'none'); end if;
  end loop;
  if v = '' then passed := passed + 1; else fails := fails || ('W14' || v); end if;

  -- W15 agency people: their own line, no employer costs, replaced by the agency's bill; no rate is missing
  v := '';
  ag := pg_temp.person(org, loc2, null, 'hourly', 2000, null, 'agency');
  perform pg_temp.worked(ag, loc2, '2026-09-01 09:00+01', 10);
  perform private.fin_work_out_month(org, loc2, '2026-09-01');
  select string_agg(line || ' ' || coalesce(amount_pence::text, 'null') || ' ' || status, ', ' order by line) into r from private.fin_month_rows where location_id = loc2 and month = '2026-09-01' and line in ('agency', 'employer_costs', 'wages');
  if r <> 'agency 20000 estimate, wages null missing' then v := v || ' clock ' || r; end if;
  perform pg_temp.as_user(uo, format('select public.fin_save_bill(%L, %L)', org,
    jsonb_build_object('location_id', loc2, 'supplier_name', 'Agency Ltd', 'bill_date', '2026-09-02', 'line', 'agency', 'area', 'spa', 'net_pence', 26000)));
  perform private.fin_work_out_month(org, loc2, '2026-09-01');
  select string_agg(area || ' ' || amount_pence, ', ') into r from private.fin_month_rows where location_id = loc2 and month = '2026-09-01' and line = 'agency';
  if r is not null then v := v || ' both ' || r; end if;
  select string_agg(status || ' ' || source, ', ') into r from private.fin_month_rows where location_id = loc2 and month = '2026-09-01' and line = 'agency';
  if r <> 'choose_source bills_and_clock, choose_source bills_and_clock' then v := v || ' both ' || r; end if;
  foreach k in array array['bills spa 26000', 'clock shared 20000'] loop
    perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null, null, true)', org, loc2, 'agency', split_part(k, ' ', 1)));
    perform private.fin_work_out_month(org, loc2, '2026-09-01');
    select string_agg(area || ' ' || amount_pence, ', ') into r from private.fin_month_rows where location_id = loc2 and month = '2026-09-01' and line = 'agency';
    if r <> substr(k, 7) then v := v || ' ' || k || ' got ' || r; end if;
  end loop;
  nor := pg_temp.person(org, loc2, null, null, null);
  perform pg_temp.worked(nor, loc2, '2026-08-05 09:00+01', 5);
  select string_agg(x.line || ' ' || coalesce(x.pence::text, 'null') || ' ' || x.status, ', ' order by x.line) into r from private.fin_wage_rows(org, loc2, '2026-08-01') x;
  if r <> 'employer_costs null missing, wages null missing' then v := v || ' no rate ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W15' || v); end if;

  -- W16 wages by bills: the clock adds nothing at that property
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'wages', 'bills'));
  perform private.fin_work_out_month(org, loc2, '2026-06-01');
  select count(*) into n from private.fin_month_rows where location_id = loc2 and month = '2026-06-01' and line in ('wages', 'employer_costs') and amount_pence is not null;
  if n = 0 then passed := passed + 1; else fails := fails || ('W16 ' || n); end if;

  -- W17 the main property closed in May: a salary goes to the property that is still open, else to the business itself
  v := '';
  sp := pg_temp.site(org, ug, 'Closed'); sq := pg_temp.site(org, ug, 'Still open');
  bx := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'salary', 2400000);
  by1 := pg_temp.person(org, sp, pg_temp.dep(sp, 'kitchen'), 'salary', 2400000);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values (org, bx, sq, pg_temp.dep(sq, 'reception'));
  update public.locations set archived_at = '2026-05-15' where id = sp;
  r := pg_temp.pay(bx, sp, '2026-05-01') || ' / ' || pg_temp.pay(bx, sq, '2026-06-01') || ' / ' || pg_temp.pay(by1, null, '2026-06-01');
  if r !~ '^food_drink 200000.00 .* / rooms 200000.00 .* / shared 200000.00 ' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W17' || v); end if;

  -- W18 in contract before their first pay rate: missing, not nothing
  v := '';
  sq := pg_temp.site(org, ug, 'No rate yet');
  bx := pg_temp.person(org, sq, pg_temp.dep(sq, 'reception'), 'salary', 2400000, null, 'full_time', '2026-01-01');
  update private.pay_rates set effective_from = '2026-09-01' where membership_id = bx;
  by1 := pg_temp.person(org, sq, pg_temp.dep(sq, 'kitchen'), 'salary', 2400000);
  update public.memberships set joined_at = '2026-03-02', starts_on = '2026-03-02' where id = by1;
  update private.pay_rates set effective_from = '2026-09-01' where membership_id = by1;
  select string_agg(x.area || ' ' || coalesce(x.pence::text, 'null') || ' ' || x.status, ', ' order by x.area) into r from private.fin_wage_rows(org, sq, '2026-06-01') x where x.line = 'wages';
  if r is distinct from 'food_drink null missing, rooms null missing' then v := v || ' June ' || coalesce(r, 'none'); end if;
  r := pg_temp.pay(bx, sq, '2025-12-01') || ' ' || pg_temp.pay(by1, sq, '2026-02-01'); if r <> 'none none' then v := v || ' before the contract ' || r; end if;
  r := pg_temp.pay(bx, sq, '2026-09-01'); if r not like 'rooms 200000.00 %' then v := v || ' September ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W18' || v); end if;

  -- W19 unpaid leave takes its days off a salary (ten of thirty days); paid leave does not
  v := '';
  bx := pg_temp.person(org, sq, pg_temp.dep(sq, 'reception'), 'salary', 3600000);
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  perform set_config('fbhub.leave_for', bx::text, true);
  insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, note) select org, bx, t.id, '2026-06-08', '2026-06-17', 'Family trip' from public.leave_types t where t.organisation_id = org and t.system_key = 'unpaid';
  insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on) select org, bx, t.id, '2026-07-06', '2026-07-10' from public.leave_types t where t.organisation_id = org and t.system_key = 'holiday';
  perform set_config('fbhub.leave_for', '', true);
  update public.leave_requests set status = 'approved' where membership_id = bx;
  r := pg_temp.pay(bx, sq, '2026-06-01') || ' / ' || pg_temp.pay(bx, sq, '2026-07-01');
  if r !~ '^rooms 200000.00 .* / rooms 300000.00 ' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W19' || v); end if;

  -- W20 business-wide wages typed before the clock took over: choose, never both
  v := '';
  insert into private.fin_companies (organisation_id, name) select org, 'Co' where not exists (select 1 from private.fin_companies where organisation_id = org);
  insert into private.fin_bills (organisation_id, company_id, supplier_name, bill_date, from_month, to_month, line, area, net_pence)
  select org, c.id, 'Wide', '2026-06-02', '2026-06-01', '2026-06-01', x, 'shared', 500000 from (select id from private.fin_companies where organisation_id = org limit 1) c, unnest(array['wages', 'agency']) x;
  perform private.fin_work_out_month(org, null, '2026-06-01');
  select string_agg(distinct line || ' ' || status || ' ' || source, ', ') into r from private.fin_month_rows where organisation_id = org and location_id is null and month = '2026-06-01' and line in ('wages', 'agency');
  if r is distinct from 'agency choose_source bills_and_clock, wages choose_source bills_and_clock' then v := v || ' ' || coalesce(r, 'none'); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W20' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE WAGES TESTS FAILED (%/20): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE WAGES TESTS PASSED (%/20)', passed;
end;
$t$;
