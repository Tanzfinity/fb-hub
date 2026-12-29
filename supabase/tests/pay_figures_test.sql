-- Taventra Hub · Pay figures worked out in sets (29/12/2026). Migrations 20270115200020 to 20270115200040:
-- the same amounts as asking person by person and day by day, and holiday pay is only priced for people
-- with holiday in the period.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "PAY FIGURES TESTS PASSED (8/8)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; loc2 uuid; t_hol uuid; v text; q text; n int; npass int := 0; fails text[] := '{}';
  -- Owner; hourly with holiday, hourly without, salaried, irregular hours, irregular with no rate, left last week.
  uo uuid := gen_random_uuid(); us uuid[] := array(select gen_random_uuid() from generate_series(1, 6));
  ms uuid[] := '{}'; m uuid; mo uuid; i int;
  d date := (now() at time zone 'Europe/London')::date;
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      perform set_config('role', 'authenticated', true);
      execute p_sql into r;
      perform set_config('role', 'none', true);
      return coalesce(r, '');
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'pf-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(us || uo) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'PF A', 'pf-a-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, key from public.modules where status = 'available' on conflict do nothing;
  select id into mo from public.memberships where organisation_id = org and user_id = uo;
  for i in 1..6 loop
    insert into public.memberships (organisation_id, user_id, role_id, status)
    select org, us[i], r.id, case when i = 6 then 'suspended' else 'active' end from public.roles r where r.organisation_id = org and r.key = 'team_member' returning id into m;
    ms := ms || m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org, m, case when i % 2 = 0 then loc2 else loc end);
    if i <> 5 then
      insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
      values (org, m, case when i = 3 then 'salary' else 'hourly' end, case when i = 3 then 3000000 else 1200 + i end, d - 200),
             (org, m, case when i = 3 then 'salary' else 'hourly' end, case when i = 3 then 3300000 else 1300 + i end, d - 40);
    end if;
    insert into private.rota_contract_history (organisation_id, membership_id, effective_from, contracted_hours, holiday_basis)
    values (org, m, d - 300, 40, case when i in (4, 5) then 'irregular' end), (org, m, d - 60, 32, case when i in (4, 5) then 'irregular' end);
    insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
    select org, case when x % 14 = 0 then loc2 else loc end, m, (d - x) + time '09:00', (d - x) + time '15:00', 'manager', 'approved', 30
    from generate_series(7, 180, 3) x;
  end loop;
  select id into t_hol from public.leave_types where organisation_id = org and uses_allowance and pay_type = 'paid' order by sort_order limit 1;
  foreach m in array array[ms[1], ms[3], ms[4], ms[5]] loop
    perform pg_temp.as_user(uo, format('select public.record_leave(%L, %L, %L, %L, %L, 7)', org, m, t_hol, d - 13, d - 7));
  end loop;

  -- S1 The rate for each day, from the spans, is private.cost_rate_on() for that day.
  select string_agg(format('%s %s', k, day), ', ') into v
  from generate_series(1, 6) k
  cross join lateral (select x::date as day from generate_series(d - 310, d, interval '1 day') x) y
  where private.cost_rate_on(ms[k], day) is distinct from
    (select s.rate from private.cost_rate_spans(ms) s
      where s.membership_id = ms[k] and day >= s.from_day and (s.until_day is null or day < s.until_day));
  if v is null then npass := npass + 1; else fails := fails || ('S1 rates ' || left(v, 200)); end if;
  -- S2 Spans of one person never overlap.
  select count(*) into n from private.cost_rate_spans(ms) a join private.cost_rate_spans(ms) b
    on a.membership_id = b.membership_id and a.from_day < b.from_day and (a.until_day is null or a.until_day > b.from_day);
  if n = 0 then npass := npass + 1; else fails := fails || ('S2 overlapping spans ' || n); end if;

  -- S3 Paid leave asked for some people is the business's list for them.
  select count(*) into n from (
    (select * from private.paid_leave_days(org, d - 30, d) except all select * from private.paid_leave_days_of(org, ms, d - 30, d))
    union all
    (select * from private.paid_leave_days_of(org, ms[1:3], d - 30, d)
     except all select * from private.paid_leave_days(org, d - 30, d) l where l.membership_id = any (ms[1:3]))) x;
  if n = 0 and (select count(*) from private.paid_leave_days(org, d - 30, d)) > 5 then npass := npass + 1; else fails := fails || ('S3 paid leave ' || n); end if;

  -- S4 The export prices holiday at private.holiday_rate() for the one person paid by the hour on irregular hours.
  q := pg_temp.as_user(uo, format('select string_agg(x.membership_id || '':'' || x.holiday_rate_pence || '':'' || x.holiday_pence, '','') from public.payroll_export(%L, %L, %L, null) x where x.holiday_rate_pence is not null or x.holiday_pence > 0', org, d - 14, d));
  select ms[4] || ':' || round(h.rate_pence) || ':' || round((select sum(l.minutes * l.multiplier) from private.paid_leave_days(org, d - 14, d) l where l.membership_id = ms[4]) * h.rate_pence / 60.0)
    into v from private.holiday_rate(ms[4], d - 14) h;
  if q = v and q <> '' then npass := npass + 1; else fails := fails || ('S4 holiday rates ' || q || ' / ' || coalesce(v, '')); end if;
  -- S5 No holiday in the period, no holiday pay.
  q := pg_temp.as_user(uo, format('select count(*) || '','' || coalesce(sum(x.holiday_pence), 0) from public.payroll_export(%L, %L, %L, null) x', org, d - 45, d - 31));
  if q like '%,0' and split_part(q, ',', 1)::int >= 5 then npass := npass + 1; else fails := fails || ('S5 no holiday ' || q); end if;

  -- S6 The labour cost report adds up to each entry at that day's rate.
  q := pg_temp.as_user(uo, format('select sum(x.cost_pence) from public.labour_cost_breakdown(%L, %L, %L) x', org, d - 91, d));
  select sum(z.c)::text into v from (
    select round(sum(330 * private.cost_rate_on(e.membership_id, (e.clock_in_at at time zone 'Europe/London')::date) / 60.0)) as c
    from public.time_entries e
    where e.organisation_id = org and (e.clock_in_at at time zone 'Europe/London')::date between d - 91 and d) z;
  if abs(coalesce(nullif(q, '')::numeric, 0) - v::numeric) <= 100 and v::numeric > 0 then npass := npass + 1; else fails := fails || ('S6 labour cost ' || q || ' / ' || v); end if;

  -- S7 The average week for holiday pay is the same when it is asked for one person at a time.
  select count(*) into n from unnest(ms) k
  where (select round(h.rate_pence, 6) from private.holiday_rate(k, d - 14) h) is distinct from
    (select round(sum(w.pay) / nullif(sum(w.mins) / 60.0, 0), 6) from (
       select sum(330) filter (where r.rate is not null) as mins, sum(330 * r.rate / 60.0) as pay
       from public.time_entries e
       cross join lateral (select (e.clock_in_at at time zone 'Europe/London')::date as day) y
       cross join lateral (select private.cost_rate_on(k, y.day) as rate) r
       where e.membership_id = k and e.status = 'approved' and y.day < d - 14 and y.day >= d - 14 - 728
       group by date_trunc('week', y.day)
       having sum(330 * r.rate) > 0
       order by date_trunc('week', y.day) desc limit 52) w);
  if n = 0 then npass := npass + 1; else fails := fails || ('S7 holiday rate ' || n); end if;

  -- S8 Pay helpers are never for clients.
  select string_agg(p.proname, ', ') into v from pg_proc p join pg_namespace x on x.oid = p.pronamespace
  where x.nspname = 'private' and p.proname in ('cost_rate_spans', 'paid_leave_days_of', 'paid_leave_days', 'earnings_between', 'holiday_rate', 'irregular_accrued_hours')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'));
  if v is null then npass := npass + 1; else fails := fails || ('S8 ' || v); end if;

  if cardinality(fails) > 0 then
    raise exception 'PAY FIGURES TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || ');
  end if;
  raise exception 'PAY FIGURES TESTS PASSED (%/8)', npass;
end
$t$;
