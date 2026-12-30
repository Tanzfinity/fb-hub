-- Taventra Hub · Review of HR pay: one pay for people at two properties, files over the same days, downloaded files, what a file leaves out, the tips record, switched-off approvals.
-- Self-rolling-back. success → "PAY REVIEW TESTS PASSED (21/21)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; n int; r record; j jsonb; k jsonb;
  -- owner, second owner, pay for the hotel only, approver for the hotel only, manager of the hotel, three people (hotel, hotel, inn), owner of another business
  uo uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); up uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  mo uuid; mo2 uuid; mp uuid; ma uuid; mm uuid; m1 uuid; m2 uuid; m3 uuid; mz uuid; org uuid; orgz uuid; loc uuid; loc2 uuid; who record; m uuid;
  today date := (now() at time zone 'Europe/London')::date;
  mon date := (date_trunc('month', (now() at time zone 'Europe/London')::date) - interval '1 month')::date;     -- last month
  mend date := (date_trunc('month', (now() at time zone 'Europe/London')::date))::date - 1;
  run1 uuid; run2 uuid; hol uuid; t1 uuid; t2 uuid; req uuid; ver int;
  tue date := (date_trunc('week', date_trunc('month', (now() at time zone 'Europe/London')::date) - interval '1 month' + interval '13 days') + interval '1 day')::date;     -- a Tuesday of last month
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ' ' || sqlerrm;
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'py-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uo2, up, ua, um, u1, u2, u3, uz]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'PY A', 'py-a-' || sfx))::uuid;
  orgz := pg_temp.as_user(uz, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel B'')', 'PY B', 'py-b-' || sfx))::uuid;
  perform set_config('request.jwt.claims', '', true);
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select o, 'module', x.key, 'manual' from public.modules x, unnest(array[org, orgz]) o where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select o, x.key from public.modules x, unnest(array[org, orgz]) o where x.status = 'available' on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'py_pay', 'Pay, some properties'), (org, 'py_ok', 'Approver, some properties'), (org, 'py_mgr', 'Manager, some properties');
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r2.id, z.k from (values ('py_pay', 'pay.manage'), ('py_pay', 'hr.view'), ('py_ok', 'hr.approve'), ('py_mgr', 'staff.reviews')) z(role, k)
  join public.roles r2 on r2.organisation_id = org and r2.key = z.role;
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'departments.access_all' from public.roles where organisation_id = org and key like 'py\_%' on conflict do nothing;
  for who in select * from (values (uo2, 'owner', '{}'::uuid[], 'Olive Second'), (up, 'py_pay', array[loc], 'Pat Pay'), (ua, 'py_ok', array[loc], 'Alex Approver'), (um, 'py_mgr', array[loc], 'Mo Manager'),
                                   (u1, 'team_member', array[loc], 'Ada One'), (u2, 'team_member', array[loc], 'Ben Two'), (u3, 'team_member', array[loc2], 'Cy Three')) x(u, k, l, nm)
  loop
    insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, who.u, r2.id, today - 1500 from public.roles r2 where r2.organisation_id = org and r2.key = who.k returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) select org, m, x from unnest(who.l) x;
    update public.profiles set full_name = who.nm, preferred_name = null where id = who.u;
    insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, m, 'hourly', 1400, today - 1400);
  end loop;
  update public.profiles set full_name = 'Olga Owner' where id = uo;
  select id into mo from public.memberships where organisation_id = org and user_id = uo; select id into mo2 from public.memberships where organisation_id = org and user_id = uo2;
  select id into mp from public.memberships where organisation_id = org and user_id = up; select id into ma from public.memberships where organisation_id = org and user_id = ua;
  select id into mm from public.memberships where organisation_id = org and user_id = um; select id into m1 from public.memberships where organisation_id = org and user_id = u1;
  select id into m2 from public.memberships where organisation_id = org and user_id = u2; select id into m3 from public.memberships where organisation_id = org and user_id = u3;
  select id into mz from public.memberships where organisation_id = orgz and user_id = uz;
  -- Ada: a salary, at both properties. Ben: by the hour, at both, with leave. Olive: owner, nobody's property, with leave. Cy: of the inn, left, with leave.
  select id into hol from public.leave_types where organisation_id = org and system_key = 'holiday';
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m1, loc2), (org, m2, loc2);
  update public.employee_assignments set is_primary = location_id = loc where membership_id in (m1, m2);
  update private.pay_rates set pay_type = 'salary', amount_pence = 3000000 where membership_id = m1;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, l, x, ((tue + g) + time '09:00') at time zone 'Europe/London', ((tue + g) + time '14:00') at time zone 'Europe/London', 'manager', 'approved', 0
  from (values (m1, loc, 0), (m1, loc2, 1), (m2, loc, 0), (m2, loc2, 1)) v(x, l, g);
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  foreach m in array array[m1, m2, m3, mo2] loop
    perform set_config('fbhub.leave_for', m::text, true);
    insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, hours_per_day) values (org, m, hol, tue + 2, tue + 2, 8);
  end loop;
  perform set_config('fbhub.leave_for', '', true);
  update public.leave_requests set status = 'approved' where organisation_id = org;
  update public.memberships set ends_on = mend, status = 'suspended' where id = m3;
  perform pg_temp.as_user(uo, 'select 1');

  -- X1 A person at two properties is paid once when each property has its own file: salary and leave are in the file of the main one.
  with f as (select 'all' as f, e.* from public.payroll_export(org, mon, mend, null) e union all select 'one', e.* from public.payroll_export(org, mon, mend, loc) e union all select 'two', e.* from public.payroll_export(org, mon, mend, loc2) e)
  select string_agg(x.s, ' ' order by x.s) into q from (select f || ':' || (membership_id = m1)::int || ':' || sum(salary_period_pence) || ':' || sum(leave_pence) || ':' || sum(gross_pence) as s from f where membership_id in (m1, m2) group by f, membership_id) x;
  if q = 'all:0:0:11200:14000 all:1:250000:0:0 one:0:0:11200:7000 one:1:250000:0:0 two:0:0:0:7000 two:1:0:0:0' then npass := npass + 1; else fails := fails || ('X1 once: ' || coalesce(q, '(null)')); end if;
  -- X2 Somebody who has left keeps the leave they are owed in the file of their property.
  select sum(leave_pence)::text into q from public.payroll_export(org, mon, mend, loc2) where membership_id = m3;
  if q = '11200' then npass := npass + 1; else fails := fails || ('X2 leaver: ' || coalesce(q, '(null)')); end if;
  -- X3 The files of the properties add up to the file of all, but for people without a property, and the check says who that is.
  select (select sum(gross_pence + leave_pence + salary_period_pence) from public.payroll_export(org, mon, mend, null)) - (select sum(gross_pence + leave_pence + salary_period_pence) from (select * from public.payroll_export(org, mon, mend, loc) union all select * from public.payroll_export(org, mon, mend, loc2)) z) into n;
  select string_agg(distinct c.membership_id::text || c.severity, ',') into q from public.payroll_checks(org, mon, mend, loc) c where c.check_key = 'no_property';
  if n = 11200 and q = mo2 || 'warn' then npass := npass + 1; else fails := fails || ('X3 no property: ' || n || ' ' || coalesce(q, '(null)')); end if;
  -- X4 Time at another property isn't in this property's file, and it says so.
  select string_agg(c.membership_id::text || c.detail, ',' order by c.membership_id) into q from public.payroll_checks(org, mon, mend, loc) c where c.check_key = 'other_property';
  if q = (select string_agg(x::text || '1', ',' order by x) from unnest(array[m1, m2]) x) then npass := npass + 1; else fails := fails || ('X4 other property: ' || coalesce(q, '(null)')); end if;
  -- X5 A whole month's salary without any hours, shift or leave is in the file, and nothing is said (pay_salaries_test has the rest). A salary for a part of the month: said.
  update private.pay_rates set pay_type = 'salary', amount_pence = 2400000 where membership_id in (ma, mm);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, mm, (tue + time '09:00') at time zone 'Europe/London', (tue + time '14:00') at time zone 'Europe/London', 'manager', 'approved', 0);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, mm, 'hourly', 1500, tue);
  select string_agg(c.check_key || ':' || case c.membership_id when m1 then 'm1' when ma then 'ma' when mm then 'mm' else 'x' end || ':' || coalesce(c.work_date - tue, 99), ' ' order by c.check_key, c.membership_id = mm) into q
  from public.payroll_checks(org, mon, mend, null) c where c.check_key in ('salary_missing', 'salary_part');
  if q = 'salary_part:mm:0' and (select salary_period_pence from public.payroll_export(org, mon, mend, null) where membership_id = ma) = 200000 then npass := npass + 1; else fails := fails || ('X5 salaries: ' || coalesce(q, '(null)')); end if;
  update public.memberships set starts_on = tue where id = m1;
  insert into public.staff_profiles (organisation_id, membership_id, start_date) values (org, m1, tue) on conflict (membership_id) do update set start_date = excluded.start_date;
  select string_agg(c.check_key, ',') into q from public.payroll_checks(org, mon, mend, null) c where c.membership_id = m1 and c.check_key like 'salary%';
  if q = 'salary_part' then npass := npass + 1; else fails := fails || ('X5 joined: ' || coalesce(q, '(null)')); end if;
  update public.memberships set starts_on = today - 1500 where id = m1; update public.staff_profiles set start_date = today - 1500 where membership_id = m1;

  -- X6 Files of two properties are no double pay. A file over the same people and days is refused until somebody confirms.
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, null)', org, mon, mend, loc)); run1 := private.try_uuid(q);
  q2 := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, null)', org, mon, mend, loc2)); run2 := private.try_uuid(q2);
  j := pg_temp.as_user(uo, format('select public.pay_runs(%L)', org))::jsonb;
  if run1 is not null and run2 is not null and not exists (select 1 from jsonb_array_elements(j) x where (x ->> 'overlaps')::boolean) then npass := npass + 1; else fails := fails || ('X6 two properties: ' || q || q2 || j); end if;
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend));
  q2 := pg_temp.as_user(uo, format('select public.pay_file_overlap(%L, %L, %L, null)::text || public.pay_file_overlap(%1$L, %4$L, %4$L, null)::text', org, mon, mend, mend + 1));
  if q like 'ERR:P0001%paid twice%' and q2 = 'truefalse' then npass := npass + 1; else fails := fails || ('X6 refused: ' || q || ' ' || q2); end if;
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null, true)', org, mon, mend));
  j := pg_temp.as_user(uo, format('select public.pay_runs(%L)', org))::jsonb;
  if private.try_uuid(q) is not null and (select count(*) from jsonb_array_elements(j) x where (x ->> 'overlaps')::boolean) = 3 then npass := npass + 1; else fails := fails || ('X6 confirmed: ' || q || j); end if;
  perform pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, true)', private.try_uuid(q)));

  -- X7 A file that was downloaded is not replaced without a word: people may have been paid from it.
  perform pg_temp.as_user(uo, format('select public.pay_run_file(%L)', run1));
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, %L)', org, mon, mend, loc, run1));
  q2 := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, %L, true)', org, mon, mend, loc, run1));
  if q like 'ERR:P0001%was downloaded%' and private.try_uuid(q2) is not null then npass := npass + 1; else fails := fails || ('X7 downloaded: ' || q || ' ' || q2); end if;

  -- X8 The tips record: the answer is due within four weeks that begin with the day it is asked (Employment Rights Act 1996, s.27J(11)), for whole months that are over (s.27J(7)).
  insert into private.hr_settings (organisation_id, tips_by, tips_way) values (org, 'tronc', null) on conflict (organisation_id) do update set tips_by = 'tronc', tips_way = null;
  t1 := pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, 5000)', org, loc, mon))::uuid;
  perform pg_temp.as_user(uo, format('select public.pay_tips_save(%L, 1, %L, true)', t1, jsonb_build_object('pence', 5000, 'operator', 'Tronc Ltd', 'shares', jsonb_build_array(jsonb_build_object('membership_id', m1, 'pence', 5000)))));
  t2 := pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, 3000)', org, loc2, mon))::uuid;
  q := pg_temp.as_user(u2, format('select public.pay_ask_tip_record(%L, %L, %L)', org, mon, today));
  req := private.try_uuid(pg_temp.as_user(u2, format('select public.pay_ask_tip_record(%L, %L, %L)', org, mon, mon)));
  if q like 'ERR:P0001%' and (select due_on - asked_on from private.tip_requests where id = req) = 27 then npass := npass + 1; else fails := fails || ('X8 due: ' || q || coalesce((select due_on - asked_on from private.tip_requests where id = req)::text, '(none)')); end if;
  if req is null then select id into req from private.tip_requests where membership_id = m2; end if;
  -- X9 Tips of these months that are not confirmed yet stop the answer: the record would leave them out without a word.
  q := pg_temp.as_user(uo, format('select public.pay_answer_tip_request(%L)', req));
  if q like 'ERR:P0001%confirmed%' and (select answered_at is null from private.tip_requests where id = req) then npass := npass + 1; else fails := fails || ('X9 open month: ' || q); end if;
  -- X10 Somebody who worked there and got nothing learns the total and that their share is nothing (code para 66); a place they never worked at is not in their record.
  perform pg_temp.as_user(uo, format('select public.pay_tips_save(%L, 1, %L, true)', t2, jsonb_build_object('pence', 3000, 'operator', 'Tronc Ltd', 'shares', jsonb_build_array(jsonb_build_object('membership_id', m2, 'pence', 3000)))));
  q := pg_temp.as_user(uo, format('select public.pay_answer_tip_request(%L)', req));
  select string_agg((x ->> 'total_pence') || '/' || (x ->> 'own_pence'), ' ' order by x ->> 'total_pence') into q2 from jsonb_array_elements(case when q like '[%' then q::jsonb else '[]' end) x;
  if q2 = '3000/3000 5000/0' and jsonb_array_length(private.tip_record(m3, mon, mon)) = 0 then npass := npass + 1; else fails := fails || ('X10 nothing: ' || q); end if;

  -- X11 Switching an approval off is told to the others who may approve, without an amount or a name.
  update private.hr_settings set pay_second_person = true where organisation_id = org;
  select version into ver from private.hr_settings where organisation_id = org;
  perform pg_temp.as_user(uo, format('select public.hr_save_setup(%L, %L, ''{"pay_second_person": true}'')', org, ver));
  select count(*) into n from public.notifications where organisation_id = org and kind = 'hr.approval_off';
  q := pg_temp.as_user(uo2, format('select public.hr_answer_second_off(%L, ''confirm'')', pg_temp.as_user(uo, format('select public.hr_ask_second_off(%L)', org))));
  if n = 0 and (select array_agg(x.recipient_id order by x.recipient_id) = (select array_agg(u order by u) from unnest(array[uo, ua]) u) from public.notifications x where x.organisation_id = org and x.kind = 'hr.approval_off') then npass := npass + 1; else fails := fails || ('X11 told: ' || n || ' ' || q); end if;

  -- X12 Nobody changes the number of their own shares; the rest of their own line as before.
  t1 := pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, null, null, ''{"kind": "shares", "name": "Share plan"}'')', org))::uuid;
  perform pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', t1, mp, jsonb_build_object('state', 'joined', 'on_date', mon, 'shares', 100)));
  q := pg_temp.as_user(up, format('select public.hr_set_benefit_member(%L, %L, %L)', t1, mp, jsonb_build_object('state', 'joined', 'on_date', mon, 'shares', 900)));
  q2 := pg_temp.as_user(up, format('select public.hr_set_benefit_member(%L, %L, %L)', t1, mp, jsonb_build_object('state', 'joined', 'on_date', mon, 'shares', 100)));
  if q like 'ERR:42501%' and q2 = '' and (select shares from private.hr_benefit_members where benefit_id = t1 and membership_id = mp) = 100 then npass := npass + 1; else fails := fails || ('X12 own shares: ' || q || q2); end if;

  -- X13 The access log doesn't tell its readers whether it was a bonus.
  perform pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 5000, %L, ''Summer season'')', m1, today));
  q := pg_temp.as_user(uo, format('select string_agg(coalesce(detail::text, ''''), '' '') from public.hr_access_log_list(%L, 500) where action = ''ask_pay''', org));
  if q like '%request_id%' and q not like '%bonus%' then npass := npass + 1; else fails := fails || ('X13 log: ' || q); end if;

  -- X14 Finance's wages of the month and the payroll file say the same for people paid by the hour (whole hours here, so no rounding).
  select string_agg((membership_id = m2)::text || (gross_pence + leave_pence), ' ' order by membership_id) into q from public.payroll_export(org, mon, mend, null) where membership_id in (m2, m3);
  select string_agg((z.membership_id = m2)::text || z.w, ' ' order by z.membership_id) into q2 from (select f.membership_id, round(sum(f.wages_pence))::bigint as w from private.fin_wage_parts_to(org, mon, 0, null) f where f.membership_id in (m2, m3) group by 1) z;
  if q = q2 then npass := npass + 1; else fails := fails || ('X14 Finance: ' || q || ' / ' || coalesce(q2, '(null)')); end if;

  -- X15 The night the clocks go back is an hour longer, the night they go forward an hour shorter; each counts once, on the day it began. (2026: 25 October, 29 March.)
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override) values
    (org, loc, mo2, timestamp '2026-10-24 23:00' at time zone 'Europe/London', timestamp '2026-10-25 07:00' at time zone 'Europe/London', 'manager', 'approved', 0),
    (org, loc, mo2, timestamp '2026-03-28 23:00' at time zone 'Europe/London', timestamp '2026-03-29 07:00' at time zone 'Europe/London', 'manager', 'approved', 0);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, mo2, 'hourly', 1337, '2025-01-01');
  select string_agg(x.d || ':' || coalesce((select paid_minutes || '/' || gross_pence from public.payroll_export(org, x.d, x.d, null) where membership_id = mo2), '-'), ' ' order by x.d) into q
  from unnest(array[date '2026-03-28', '2026-03-29', '2026-10-24', '2026-10-25']) x(d);
  if q = '2026-03-28:420/9359 2026-03-29:- 2026-10-24:540/12033 2026-10-25:-' then npass := npass + 1; else fails := fails || ('X15 clocks: ' || q); end if;
  -- X16 Amounts that make no sense are refused: nothing, less than nothing, more than a number can hold.
  q := left(pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 0, %L, ''Summer season'')', m2, today)), 4) || left(pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', -500, %L, ''Summer season'')', m2, today)), 4)
    || left(pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 2147483647, %L, ''Summer season'')', m2, today)), 4) || left(pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, -1)', org, loc, mon - 40)), 4);
  if q = 'ERR:ERR:ERR:ERR:' then npass := npass + 1; else fails := fails || ('X16 amounts: ' || q); end if;
  -- X17 One property's manager can't learn from the checks, the overlap or the files about people and files they don't reach.
  q := left(pg_temp.as_user(up, format('select public.pay_file_overlap(%L, %L, %L, %L)', org, mon, mend, loc2)), 9) || left(pg_temp.as_user(uz, format('select public.pay_file_overlap(%L, %L, %L)', org, mon, mend)), 9) || left(pg_temp.as_user(u1, format('select public.pay_file_overlap(%L, %L, %L)', org, mon, mend)), 9) || left(pg_temp.as_user(uo, format('select public.pay_file_overlap(%L, %L, %L)', org, mon, mend), 'aal1'), 9);
  q2 := pg_temp.as_user(up, format('select string_agg(distinct membership_id::text, '','') from public.payroll_checks(%L, %L, %L, %L)', org, mon, mend, loc));
  if q = repeat('ERR:42501', 4) and q2 not like 'ERR%' and position(mo2::text in q2) = 0 and position(m3::text in q2) = 0 then npass := npass + 1; else fails := fails || ('X17 reach: ' || q || q2); end if;
  -- X18 The file always has one month's (or one week's) salary. A file of another length says so: two files of a week would pay two months.
  select string_agg(x.f || coalesce((select c.check_key || c.detail from public.payroll_checks(org, x.a, x.b, null) c where c.membership_id = m1 and c.check_key in ('salary_month', 'salary_week')), '-'), ' ' order by x.f) into q
  from (values ('a', mon, mend), ('b', tue, tue + 6), ('c', mon, mon + 27)) x(f, a, b);
  insert into public.rota_settings (organisation_id, holiday_pay_period) values (org, 'weekly') on conflict (organisation_id) do update set holiday_pay_period = 'weekly';
  select q || ' ' || string_agg(x.f || coalesce((select c.check_key || c.detail from public.payroll_checks(org, x.a, x.b, null) c where c.membership_id = m1 and c.check_key in ('salary_month', 'salary_week')), '-'), ' ' order by x.f) into q
  from (values ('d', tue, tue + 6), ('e', mon, mon + 27)) x(f, a, b);
  if q = 'a- bsalary_month7 c- d- esalary_week28' then npass := npass + 1; else fails := fails || ('X18 length: ' || q); end if;

  if cardinality(fails) > 0 then raise exception 'PAY REVIEW TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY REVIEW TESTS PASSED (%/21)', npass;
end
$t$;
