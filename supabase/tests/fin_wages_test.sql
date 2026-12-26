-- Taventra Hub · Finance 5/6: wages, employer costs and pay privacy.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 5.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE WAGES TESTS PASSED (16/16)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; d_rc uuid;
  v text; r text; n numeric; k text; passed int := 0; fails text[] := '{}';
  h1 uuid; s1 uuid; s2 uuid; s3 uuid; at_t uuid; under_t uuid; y1 uuid; y2 uuid; ap uuid; g22 uuid; hol uuid; sick uuid; two uuid; nod uuid; ag uuid; nor uuid; bx uuid;
  la constant uuid := '00000000-0000-4000-8000-0000000000a1'; lb constant uuid := '00000000-0000-4000-8000-0000000000b1';
  lc constant uuid := '00000000-0000-4000-8000-0000000000c1';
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
    -- Made-up rows for the privacy rule: "property:area:line:pence:people", source clock.
    create function pg_temp.rows(variadic p text[]) returns private.fin_row[] language sql as $b$
      select array_agg(row(('00000000-0000-4000-8000-0000000000' || split_part(x, ':', 1) || '1')::uuid, '2026-06-01'::date, split_part(x, ':', 2), split_part(x, ':', 3),
        nullif(split_part(x, ':', 4), '')::bigint, nullif(split_part(x, ':', 5), '')::int, case when split_part(x, ':', 4) = '' then 'missing' else 'estimate' end, 'clock')::private.fin_row)
      from unnest(p) x;
    $b$;
    create function pg_temp.seen(p_rows private.fin_row[], p_whole boolean, p_loc uuid) returns text language sql as $b$
      select string_agg(coalesce(substr(x.location_id::text, 35, 1), '-') || ':' || x.area || ':' || x.line || ':' || coalesce(x.amount_pence::text, x.status)
                        || case when x.people is null then '' else ' SHOWS PEOPLE' end, ' '
                        order by x.location_id nulls last, x.area, x.line)
      from private.fin_apply_pay_privacy(p_rows, 5, p_whole, p_loc) x;
    $b$ $f$;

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

  -- W6 groups of 12, 6 and 3: the 3 is hidden, and the 6 with it; the two together are shown as one amount
  v := '';
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:600:6', 'a:spa:wages:300:3', 'a:spa:employer_costs:30:3', 'a:rooms:rent:50:'), false, la);
  if k <> 'a:all:wages:930 a:food_drink:wages:1200 a:rooms:rent:50 a:rooms:wages:hidden a:spa:employer_costs:hidden a:spa:wages:hidden' then v := v || ' ' || k; end if;
  -- two small groups that make 5 together need nobody else hidden
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:200:2', 'a:spa:wages:300:3'), false, la);
  if k <> 'a:all:wages:500 a:food_drink:wages:1200 a:rooms:wages:hidden a:spa:wages:hidden' then v := v || ' ' || k; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W6' || v); end if;

  -- W7 a property of 4 hides its total as well
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:300:3', 'a:rooms:wages:100:1'), false, la);
  if k = 'a:all:wages:hidden a:food_drink:wages:hidden a:rooms:wages:hidden' then passed := passed + 1; else fails := fails || ('W7 ' || k); end if;

  -- W8 the whole business less what each property shows never leaves the property of 4
  v := '';
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:600:6', 'b:food_drink:wages:400:4'), true, null);
  if k <> 'a:food_drink:wages:1200 a:rooms:wages:hidden b:food_drink:wages:hidden -:all:wages:1000' then v := v || ' business ' || k; end if;
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:600:6', 'b:food_drink:wages:400:4'), true, la);
  if k <> 'a:all:wages:hidden a:food_drink:wages:1200 a:rooms:wages:hidden' then v := v || ' property A ' || k; end if;
  -- someone who runs property A only has nothing to subtract from
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:600:6'), false, la);
  if k <> 'a:food_drink:wages:1200 a:rooms:wages:600' then v := v || ' manager of A ' || k; end if;
  -- a property that already hides 5 or more lends its total, and no more of its groups are hidden
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:600:6', 'a:spa:wages:300:3', 'b:food_drink:wages:400:4'), true, null)
       || ' | ' || pg_temp.seen(pg_temp.rows('a:food_drink:wages:1200:12', 'a:rooms:wages:600:6', 'a:spa:wages:300:3', 'b:food_drink:wages:400:4'), true, la);
  if k <> 'a:food_drink:wages:1200 a:rooms:wages:hidden a:spa:wages:hidden b:food_drink:wages:hidden -:all:wages:1300 | a:all:wages:hidden a:food_drink:wages:1200 a:rooms:wages:hidden a:spa:wages:hidden' then v := v || ' lends ' || k; end if;
  -- two properties of 2: together 4, so the business total is hidden too
  k := pg_temp.seen(pg_temp.rows('a:food_drink:wages:200:2', 'b:food_drink:wages:200:2'), true, null);
  if k <> 'a:food_drink:wages:hidden b:food_drink:wages:hidden -:all:wages:hidden' then v := v || ' tiny ' || k; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W8' || v); end if;

  -- W9 lines within a group: if only one of 12 people costs employer National Insurance, that line would give
  -- their pay away, so it is shown inside wages; the same for one agency person, or a payroll of 2 beside 6 agency
  v := '';
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages:1200:12', 'a:rooms:employer_costs:90:1'), false, la); if k <> 'a:rooms:wages:1290' then v := v || ' NI ' || k; end if;
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages:1200:12', 'a:rooms:employer_costs:90:7', 'a:rooms:agency:50:1'), false, la);
  if k <> 'a:rooms:employer_costs:90 a:rooms:wages:1250' then v := v || ' agency ' || k; end if;
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages:200:2', 'a:rooms:employer_costs:20:2', 'a:rooms:agency:600:6'), false, la);
  if k <> 'a:rooms:wages:820' then v := v || ' mostly agency ' || k; end if;
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages:1200:12', 'a:rooms:employer_costs:0:0'), false, la); if k <> 'a:rooms:wages:1200' then v := v || ' none pays NI ' || k; end if;
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages:1200:12', 'a:rooms:employer_costs::'), false, la);
  if k <> 'a:rooms:employer_costs:missing a:rooms:wages:1200' then v := v || ' missing stays missing ' || k; end if;
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages::12', 'a:spa:wages:300:3', 'a:shared:wages:900:9'), false, la);
  if k <> 'a:all:wages:1200 a:rooms:wages:missing a:shared:wages:hidden a:spa:wages:hidden' then v := v || ' missing elsewhere ' || k; end if;
  -- a hidden group with something missing: the group stays hidden and the property is incomplete
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages::3', 'a:spa:wages:300:3'), false, la);
  if k <> 'a:all:wages:missing a:rooms:wages:hidden a:spa:wages:hidden' then v := v || ' missing inside ' || k; end if;
  -- typed wages that do not say how many people they cover
  k := pg_temp.seen(pg_temp.rows('a:rooms:wages:5000:'), false, la); if k <> 'a:all:wages:hidden a:rooms:wages:hidden' then v := v || ' typed ' || k; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W9' || v); end if;

  -- W10 who may see pay, and nobody's rate comes out of any finance function
  v := '';
  foreach r in array array[uo::text || ' aal2 true', uo::text || ' aal1 false', ug::text || ' aal2 false', ub::text || ' aal2 false'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', split_part(r, ' ', 1), 'role', 'authenticated', 'aal', split_part(r, ' ', 2))::text, true);
    if private.fin_sees_pay(org)::text <> split_part(r, ' ', 3) then v := v || ' ' || r; end if;
  end loop;
  r := pg_temp.as_user(ug, format('select public.fin_refresh(%L, %L, %L, %L)', org, loc, '2026-06-01', '2026-06-01'))
    || pg_temp.as_user(ug, format('select public.fin_setup(%L)', org))
    || pg_temp.as_user(ug, format('select coalesce(string_agg(to_jsonb(x)::text, %L), %L) from public.fin_bills(%L, null, %L, %L) x', ' ', '', org, '2026-01-01', '2026-06-01'));
  if r ~ '(ERR|250000|3000000|1250)' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W10' || v); end if;

  -- W11 another business
  v := '';
  bx := pg_temp.person(org_b, loc_b, null, 'salary', 1200000);
  if exists (select 1 from private.fin_wage_people(org_b, loc_b, '2026-06-01') w where w.membership_id <> bx) then v := v || ' people of A in B;'; end if;
  if exists (select 1 from private.fin_wage_people(org, loc_b, '2026-06-01')) or exists (select 1 from private.fin_wage_people(org, loc, '2026-06-01') w where w.membership_id = bx) then v := v || ' people of B in A;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W11' || v); end if;

  -- W12 two properties: a salary is shared by the time worked, and its employer costs are worked out once;
  -- the person counts in one place only
  v := '';
  two := pg_temp.person(org, loc, d_kt, 'salary', 3000000);
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, two, loc2);
  perform pg_temp.worked(two, loc, '2026-06-02 09:00+01', 6), pg_temp.worked(two, loc2, '2026-06-03 09:00+01', 4);
  r := pg_temp.pay(two, loc, '2026-06-01') || ' / ' || pg_temp.pay(two, loc2, '2026-06-01') || ' / ' || pg_temp.pay(two, loc, '2026-07-01') || ' / ' || pg_temp.pay(two, loc2, '2026-07-01');
  if r <> 'food_drink 150000.00 22311.00 / shared 100000.00 14874.00 / food_drink 250000.00 37185.00 / none' then v := v || ' ' || r; end if;
  select count(*) into n from unnest(array[loc, loc2]) l cross join lateral private.fin_wage_people(org, l, '2026-06-01') w where w.membership_id = two and w.counted;
  if n <> 1 then v := v || ' counted ' || n; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W12' || v); end if;

  -- W13 no department: shared, and it says so
  nod := pg_temp.person(org, loc2, null, 'hourly', 1000);
  perform pg_temp.worked(nod, loc2, '2026-08-04 09:00+01', 5);
  select string_agg(x.line || ' ' || x.area || ' ' || x.pence || ' ' || x.people || ' ' || x.status || ' ' || x.source, ', ' order by x.line) into r from private.fin_wage_rows(org, loc2, '2026-08-01') x;
  if r = 'employer_costs shared 0 0 estimate clock, wages shared 5000 1 estimate clock_no_department' then passed := passed + 1; else fails := fails || ('W13 ' || coalesce(r, 'none')); end if;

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
  if r <> 'spa 26000' then v := v || ' bill ' || r; end if;
  nor := pg_temp.person(org, loc2, null, null, null);
  perform pg_temp.worked(nor, loc2, '2026-08-05 09:00+01', 5);
  select string_agg(x.line || ' ' || coalesce(x.pence::text, 'null') || ' ' || x.status, ', ' order by x.line) into r from private.fin_wage_rows(org, loc2, '2026-08-01') x;
  if r <> 'employer_costs null missing, wages null missing' then v := v || ' no rate ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('W15' || v); end if;

  -- W16 wages by bills: the clock adds nothing at that property
  perform pg_temp.as_user(uo, format('select public.fin_set_source(%L, %L, %L, %L, null)', org, loc2, 'wages', 'bills'));
  select count(*) into n from private.fin_wage_rows(org, loc2, '2026-06-01');
  if n = 0 and exists (select 1 from private.fin_wage_rows(org, loc, '2026-06-01')) then passed := passed + 1; else fails := fails || ('W16 ' || n); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE WAGES TESTS FAILED (%/16): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE WAGES TESTS PASSED (%/16)', passed;
end;
$t$;
