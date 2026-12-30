-- Taventra Hub · Salaried people with no recorded hours are in the payroll file (owner decision of 30/12/2026, 20270118030020).
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "PAY SALARIES TESTS PASSED (11/11)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8); fails text[] := '{}'; npass int := 0; q text; q2 text; run uuid;
  org uuid; loc uuid; loc2 uuid; uo uuid := gen_random_uuid(); up uuid := gen_random_uuid(); who record; u uuid; m uuid; ids jsonb := '{}';
  today date := (now() at time zone 'Europe/London')::date;
  mon date := (date_trunc('month', (now() at time zone 'Europe/London')::date) - interval '1 month')::date;     -- last month
  mend date := (date_trunc('month', (now() at time zone 'Europe/London')::date))::date - 1;
  mid date := (date_trunc('month', (now() at time zone 'Europe/London')::date) - interval '1 month' + interval '13 days')::date;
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
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, up]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'SA A', 'sa-a-' || sfx))::uuid;
  perform set_config('request.jwt.claims', '', true);
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) select org, 'module', x.key, 'manual' from public.modules x where x.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key) select org, x.key from public.modules x where x.status = 'available' on conflict do nothing;
  insert into public.roles (organisation_id, key, name) values (org, 'sa_pay', 'Pay, one property');
  insert into public.role_permissions (organisation_id, role_id, permission_key) select org, r.id, k from public.roles r, unnest(array['pay.manage', 'hr.view', 'departments.access_all']) k where r.organisation_id = org and r.key = 'sa_pay';
  insert into public.memberships (organisation_id, user_id, role_id, starts_on) select org, up, id, today - 900 from public.roles where organisation_id = org and key = 'sa_pay' returning id into m;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m, loc);

  -- Everybody is on £24,000 a year unless said, and nobody has hours, shifts or holiday.
  for who in select * from (values ('whole', loc), ('inn', loc2), ('starter', loc), ('leaver', loc), ('raise', loc), ('unpaid', loc), ('hours_off', loc), ('maternity', loc), ('sick', loc),
                                   ('hourly', loc), ('no_rate', loc), ('agency', loc), ('suspended', loc), ('deleted', loc)) x(k, l) loop
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sa-' || who.k || '-' || sfx || '@example.test', now(), now(), now());
    update public.profiles set full_name = who.k where id = u;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on)
    select org, u, id, case who.k when 'starter' then mid else today - 900 end from public.roles where organisation_id = org and key = 'team_member' returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m, who.l);
    insert into public.staff_profiles (organisation_id, membership_id, start_date, employment_type)
    values (org, m, case who.k when 'starter' then mid else today - 900 end, case who.k when 'agency' then 'agency' else 'full_time' end)
    on conflict (membership_id) do update set start_date = excluded.start_date, employment_type = excluded.employment_type;
    if who.k <> 'no_rate' then
      insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
      values (org, m, case who.k when 'hourly' then 'hourly' else 'salary' end, case who.k when 'hourly' then 1400 else 2400000 end, today - 900);
    end if;
    ids := ids || jsonb_build_object(who.k, m);
  end loop;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, (ids ->> 'raise')::uuid, 'salary', 3000000, mid);
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  for who in select * from (values ('unpaid', 'unpaid', mid, mid + 1, null::time, null::time), ('hours_off', 'unpaid', mid, mid, time '10:00', time '12:00'),
                                   ('maternity', 'maternity', mon, mon + 59, null, null), ('sick', 'sick', mid, mid, null, null)) x(k, sys, a, b, t1, t2) loop
    perform set_config('fbhub.leave_for', ids ->> who.k, true);
    insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, start_time, end_time, note)
    select org, (ids ->> who.k)::uuid, lt.id, who.a, who.b, who.t1, who.t2, 'Test' from public.leave_types lt where lt.organisation_id = org and lt.system_key = who.sys;
  end loop;
  perform set_config('fbhub.leave_for', '', true);
  update public.leave_requests set status = 'approved' where organisation_id = org;
  perform set_config('request.jwt.claims', '', true);
  update public.memberships set ends_on = mid where id = (ids ->> 'leaver')::uuid;
  update public.memberships set status = 'suspended' where id = (ids ->> 'suspended')::uuid;
  update public.memberships set status = 'suspended', deleted_at = now() where id = (ids ->> 'deleted')::uuid;

  -- F1 In the file: a whole month's salary, no hours. Nobody whose month is not whole or who is not paid a salary here.
  q := pg_temp.as_user(uo, format('select string_agg(full_name || '':'' || salary_period_pence || '':'' || paid_minutes || '':'' || rota_minutes || '':'' || gross_pence || '':'' || pay_type, '' '' order by full_name) from public.payroll_export(%L, %L, %L)', org, mon, mend));
  if q = 'inn:200000:0:0:0:salary sick:200000:0:0:0:salary whole:200000:0:0:0:salary' then npass := npass + 1; else fails := fails || ('F1 file: ' || q); end if;

  -- F2 The others on a salary are on the list to check before the file is made, each with a reason. Nobody in the file is.
  select string_agg(p.full_name || ':' || c.check_key || ':' || c.severity, ' ' order by p.full_name, c.check_key) into q2 from (select 1) z,
    lateral (select set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true)) s,
    lateral public.payroll_checks(org, mon, mend, null) c join public.memberships y on y.id = c.membership_id join public.profiles p on p.id = y.user_id where c.check_key like 'salary%' and s is not null;
  if q2 = 'agency:salary_missing:warn deleted:salary_missing:warn hours_off:salary_missing:warn leaver:salary_missing:warn leaver:salary_part:warn maternity:salary_missing:warn raise:salary_missing:warn raise:salary_part:warn starter:salary_missing:warn starter:salary_part:warn suspended:salary_missing:warn unpaid:salary_missing:warn unpaid:salary_part:warn'
     then npass := npass + 1; else fails := fails || ('F2 list: ' || coalesce(q2, '(null)')); end if;

  -- F3 Each property's file has its own salaried people, and the two add up to the file of all.
  q := pg_temp.as_user(uo, format('select string_agg(full_name, '','' order by full_name) from public.payroll_export(%L, %L, %L, %L)', org, mon, mend, loc)) || ' ' || pg_temp.as_user(uo, format('select string_agg(full_name, '','' order by full_name) from public.payroll_export(%L, %L, %L, %L)', org, mon, mend, loc2));
  if q = 'sick,whole inn' then npass := npass + 1; else fails := fails || ('F3 properties: ' || q); end if;

  -- F4 Somebody limited to one property gets only their people, also in the file of all.
  q := pg_temp.as_user(up, format('select string_agg(full_name, '','' order by full_name) from public.payroll_export(%L, %L, %L)', org, mon, mend));
  if q = 'sick,whole' then npass := npass + 1; else fails := fails || ('F4 reach: ' || q); end if;

  -- F5 A period that is not a whole month gives nobody a month's salary: seven days, four weeks, two months. The list says who is left out.
  select string_agg(pg_temp.as_user(uo, format('select count(*) from public.payroll_export(%L, %L, %L) where full_name = ''whole''', org, x.a, x.b)) || pg_temp.as_user(uo, format('select count(*) from public.payroll_checks(%L, %L, %L) c where c.check_key = ''salary_missing'' and c.full_name = ''whole''', org, x.a, x.b)), ' ' order by x.i) into q
  from (values (1, mid, mid + 6), (2, (date_trunc('year', mon) + interval '4 months')::date, (date_trunc('year', mon) + interval '4 months')::date + 27), (3, mon, (mon + interval '2 months')::date - 1)) x(i, a, b);
  if q = '01 01 01' then npass := npass + 1; else fails := fails || ('F5 length: ' || q); end if;

  -- F6 A month that starts on another day counts too (the 26th to the 25th).
  q := pg_temp.as_user(uo, format('select count(*) from public.payroll_export(%L, %L, %L) where full_name in (''whole'', ''inn'')', org, (mon - interval '1 month')::date + 25, mon + 24));
  if q = '2' then npass := npass + 1; else fails := fails || ('F6 26th: ' || q); end if;

  -- F7 Paid by the week: one week has a week's salary, a month has nobody without hours.
  insert into public.rota_settings (organisation_id, holiday_pay_period) values (org, 'weekly') on conflict (organisation_id) do update set holiday_pay_period = 'weekly';
  q := pg_temp.as_user(uo, format('select salary_period_pence from public.payroll_export(%L, %L, %L) where full_name = ''whole''', org, mid - 13, mid - 7)) || ' ' || pg_temp.as_user(uo, format('select count(*) from public.payroll_export(%L, %L, %L) where full_name = ''whole''', org, mon, mend));
  update public.rota_settings set holiday_pay_period = 'monthly' where organisation_id = org;
  if q = '46154 0' then npass := npass + 1; else fails := fails || ('F7 weekly: ' || q); end if;

  -- F8 The file that is kept has them, and a second file over the same days asks first, so that nobody gets two salaries.
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend)); run := private.try_uuid(q);
  q2 := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, null)', org, mon, mend, loc));
  select string_agg(x ->> 'full_name' || ':' || (x ->> 'salary_period_pence'), ' ' order by x ->> 'full_name') into q from private.pay_runs r, jsonb_array_elements(r.rows) x where r.id = run;
  if q = 'inn:200000 sick:200000 whole:200000' and q2 like 'ERR:P0001%paid twice%' then npass := npass + 1; else fails := fails || ('F8 kept: ' || coalesce(q, '(null)') || q2); end if;

  -- F9 Somebody with a bonus and a month that is not whole is in the file with the bonus, and without a salary that somebody made up.
  insert into private.pay_requests (organisation_id, membership_id, kind, pence, from_on, reason, state, asked_by, decided_by, decided_at) values (org, (ids ->> 'starter')::uuid, 'bonus', 5000, mid, 'Welcome bonus', 'approved', uo, up, now());
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, %L)', org, mon, mend, run));
  select (x ->> 'salary_period_pence') || '/' || (x ->> 'bonus_pence') into q2 from private.pay_runs r, jsonb_array_elements(r.rows) x where r.id = private.try_uuid(q) and x ->> 'full_name' = 'starter';
  if q2 = '0/5000' then npass := npass + 1; else fails := fails || ('F9 bonus: ' || q || coalesce(q2, '(null)')); end if;

  -- F10 Somebody on a salary with hours, a shift or paid leave is there once, as before.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, (ids ->> 'whole')::uuid, (mid + time '09:00') at time zone 'Europe/London', (mid + time '14:00') at time zone 'Europe/London', 'manager', 'approved', 0);
  q := pg_temp.as_user(uo, format('select string_agg(salary_period_pence || '':'' || paid_minutes || '':'' || gross_pence, '' '') from public.payroll_export(%L, %L, %L) where full_name = ''whole''', org, mon, mend));
  if q = '200000:300:0' then npass := npass + 1; else fails := fails || ('F10 hours: ' || q); end if;

  -- F11 Somebody who moves to the other property after the first property's file was made is not paid the salary again without a question.
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, null)', org, (mon - interval '1 month')::date, mon - 1, loc));
  q2 := pg_temp.as_user(uo, format('select public.pay_file_overlap(%L, %L, %L, %L)', org, (mon - interval '1 month')::date, mon - 1, loc2));
  update public.employee_assignments set location_id = loc2 where membership_id = (ids ->> 'sick')::uuid;
  q2 := q2 || pg_temp.as_user(uo, format('select public.pay_file_overlap(%L, %L, %L, %L)', org, (mon - interval '1 month')::date, mon - 1, loc2)) || pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, %L, null)', org, (mon - interval '1 month')::date, mon - 1, loc2));
  if q not like 'ERR%' and q2 like 'falsetrueERR:P0001%paid twice%' then npass := npass + 1; else fails := fails || ('F11 moved: ' || q || ' ' || q2); end if;

  if cardinality(fails) > 0 then raise exception 'PAY SALARIES TESTS FAILED (%/11): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY SALARIES TESTS PASSED (%/11)', npass;
end;
$t$;
