-- Taventra Hub · Tips: every penny shared, pay-by day, tronc, own share only, the record, three years, the policy, agency workers and leavers, properties.
-- Self-rolling-back. success → "PAY TIPS TESTS PASSED (26/26)". Development database only.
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
  p uuid; p1 uuid; p2 uuid; run uuid; sh jsonb; pl jsonb; v int;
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
  -- approved time last month: 10 hours each, and 5 hours for the person of the inn
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org, l, x, ((mon + g) + time '09:00') at time zone 'Europe/London', ((mon + g) + time '14:00') at time zone 'Europe/London', 'manager', 'approved', 0
  from (values (m1, loc, 2), (m2, loc, 2), (m3, loc2, 1)) v(x, l, c), generate_series(1, v.c) g;
  delete from public.job_positions where organisation_id in (org, orgz);
  insert into public.job_positions (organisation_id, name) values (org, 'Waiter') returning id into p1; insert into public.job_positions (organisation_id, name) values (org, 'Office') returning id into p2;
  update public.employee_assignments set job_position_id = p1, is_primary = true where membership_id in (m1, m2, m3);
  insert into private.hr_settings (organisation_id, tips_by, tips_way) values (org, 'we', 'hours') on conflict (organisation_id) do update set tips_by = 'we', tips_way = 'hours';
  -- somebody of the inn, lent to the hotel for 5 hours
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org, loc, m3, ((mon + 10) + time '09:00') at time zone 'Europe/London', ((mon + 10) + time '14:00') at time zone 'Europe/London', 'manager', 'approved', 0);

  -- T1 Every penny has an owner, always the same way. The same figures are in src/modules/hr/tips.test.ts.
  q := private.tip_split(100, '{1,1,1}')::text || private.tip_split(184000, '{820,640,380}')::text || private.tip_split(10, '{0,3,3,1}')::text || private.tip_split(2, '{1,1,1}')::text || private.tip_split(99999, '{600,600,300,0}')::text || coalesce(private.tip_split(5, '{0,0}')::text, '-');
  if q = '{34,33,33}{82000,64000,38000}{0,4,4,2}{1,1,0}{40000,39999,20000,0}-' then npass := npass + 1; else fails := fails || ('T1 split: ' || coalesce((q)::text, '(null)')); end if;
  select count(*) into n from generate_series(1, 300) g cross join lateral (select array_agg((random() * 9000)::bigint + 1) w from generate_series(1, 1 + g % 40)) x cross join lateral (select (random() * 900000)::bigint + 1 as total) y
  where (select sum(s) from unnest(private.tip_split(y.total, x.w)) s) <> y.total or private.tip_split(y.total, x.w) <> private.tip_split(y.total, x.w);
  if n = 0 then npass := npass + 1; else fails := fails || ('T1 300 random: ' || coalesce((n)::text, '(null)')); end if;
  -- the page works it out from approved hours: 10, 10 and 5
  q := pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, 10001)', org, loc, mon)); p := q::uuid;
  j := pg_temp.as_user(uo, format('select public.pay_tips_period(%L)', p))::jsonb;
  if (select string_agg((x ->> 'person') || (x ->> 'minutes'), ',' order by x ->> 'person') from jsonb_array_elements(j -> 'worked') x) = 'Ada One600,Ben Two600,Cy Three300' and (j ->> 'over')::boolean then npass := npass + 1; else fails := fails || ('T1 hours: ' || coalesce((j)::text, '(null)')); end if;

  -- T2 Paid by the end of the next month: tips of 23/06 by 31/07.
  if private.tip_pay_by('2027-06-01') = '2027-07-31' and private.tip_pay_by('2027-01-01') = '2027-02-28' and private.tip_pay_by('2026-12-01') = '2027-01-31' and j ->> 'pay_by' = private.tip_pay_by(mon)::text then npass := npass + 1; else fails := fails || ('T2 pay by: ' || coalesce((j ->> 'pay_by')::text, '(null)')); end if;

  -- T3 Not confirmed with money left; not with shares other than those worked out, unless with a reason; not on an old page.
  sh := (select jsonb_agg(jsonb_build_object('membership_id', x.membership_id, 'pence', s.s) order by x.membership_id) from (select y.*, row_number() over (order by y.membership_id) i from jsonb_to_recordset(j -> 'worked') y(membership_id uuid, minutes int)) x
         join unnest(private.tip_split(10001, (select array_agg((z ->> 'minutes')::bigint order by z ->> 'membership_id') from jsonb_array_elements(j -> 'worked') z))) with ordinality s(s, i) on s.i = x.i);
  pl := jsonb_build_object('pence', 10001, 'basis', j ->> 'basis', 'shares', sh); v := 1;
  q := pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, jsonb_set(pl, '{pence}', '10002'))) || pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, jsonb_set(jsonb_set(pl, '{shares,0,pence}', to_jsonb((sh -> 0 ->> 'pence')::int + 1)), '{shares,1,pence}', to_jsonb((sh -> 1 ->> 'pence')::int - 1)))) || pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, 9, pl)) || pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, pl || '{"basis": "x"}'));
  if q like '%Every penny%Say why%Load the page again%Load it again%' and (select state from private.tip_periods where id = p) = 'open' then npass := npass + 1; else fails := fails || ('T3 refused: ' || coalesce((q)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, pl)) || pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, pl));
  if (select state || version from private.tip_periods where id = p) = 'confirmed2' and (select sum(pence) from private.tip_shares where period_id = p) = 10001 and not exists (select 1 from private.tip_shares where period_id = p and pence <> proposed_pence) and q not like '%ERR%' then npass := npass + 1; else fails := fails || ('T3 confirmed once: ' || coalesce((q)::text, '(null)')); end if;

  -- T4 A worker sees the total and their own share only.
  j := pg_temp.as_user(u1, format('select public.pay_my_tips(%L)', org), 'aal1')::jsonb;
  if jsonb_array_length(j -> 'months') = 1 and j -> 'months' -> 0 ->> 'total_pence' = '10001' and (j -> 'months' -> 0 ->> 'own_pence')::int in (4000, 4001) and j::text not like '%Ben%' and j::text not like '%' || m2 || '%' and j::text not like '%2000%' then npass := npass + 1; else fails := fails || ('T4 own: ' || coalesce((j)::text, '(null)')); end if;
  q := (select string_agg(title || body, ' ') from public.notifications where organisation_id = org and kind = 'hr.tips');
  if q ~ 'Your tips' and q !~ '[0-9]' and not exists (select 1 from private.hr_access_log l where l.organisation_id = org and regexp_replace(l.detail::text, '[0-9a-f]{8}-[0-9a-f-]{27}', '', 'g') ~ '10001|400[01]') then npass := npass + 1; else fails := fails || ('T4 no amounts: ' || coalesce((q)::text, '(null)')); end if;

  -- T4b In one payroll file, once; opened again only when it is in none; hours that change afterwards are shown.
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend)); run := q::uuid;
  q := pg_temp.as_user(uo, format('select public.pay_tips_reopen(%L, 2, ''A wrong hour'')', p));
  if (select sum((x ->> 'tips_pence')::int) from private.pay_runs z, jsonb_array_elements(z.rows) x where z.id = run) = 10001 and q like 'ERR:P0001%Take that file back%' then npass := npass + 1; else fails := fails || ('T4b in the file: ' || coalesce((q)::text, '(null)')); end if;
  perform pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, ''Wrong day'')', (select id from public.time_entries where membership_id = m2 order by id limit 1)));
  j := pg_temp.as_user(uo, format('select public.pay_tips_period(%L)', p))::jsonb;
  if (j ->> 'hours_changed')::boolean and j ->> 'pence' = '10001' then npass := npass + 1; else fails := fails || ('T4b hours changed: ' || coalesce((j)::text, '(null)')); end if;
  update public.time_entries set status = 'approved' where membership_id = m2 and status <> 'approved';
  q := pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, true)', run)) || pg_temp.as_user(uo, format('select public.pay_tips_reopen(%L, 2, ''A wrong hour'')', p));
  if q = '' and (select state from private.tip_periods where id = p) = 'open' and not exists (select 1 from private.pay_extras_due(org, 'infinity', null)) and (select count(*) from private.tip_steps where period_id = p) = 3 then npass := npass + 1; else fails := fails || ('T4b opened again: ' || coalesce((q)::text, '(null)')); end if;

  -- T9 An agency worker shares like everybody; their money goes to the agency, not into our file. A leaver's goes into it.
  update public.staff_profiles set employment_type = 'agency' where membership_id = m2; insert into public.staff_profiles (membership_id, organisation_id, employment_type) values (m2, org, 'agency') on conflict (membership_id) do update set employment_type = 'agency';
  j := pg_temp.as_user(uo, format('select public.pay_tips_period(%L)', p))::jsonb; v := 3;
  pl := jsonb_build_object('pence', 10000, 'basis', j ->> 'basis', 'reason', 'A named agency worker', 'shares', jsonb_build_array(jsonb_build_object('membership_id', m1, 'pence', 4000), jsonb_build_object('membership_id', m2, 'pence', 3000), jsonb_build_object('membership_id', m3, 'pence', 2000),
        jsonb_build_object('person', 'Sam from the agency', 'agency', true, 'position_id', p1, 'minutes', 300, 'pence', 1000)));
  q := pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, pl));
  update public.memberships set status = 'suspended', ends_on = mend where id = m1;
  q2 := (select string_agg(x.membership_id::text || x.pence, ',' order by x.pence) from private.pay_extras_due(org, mend, loc) x);
  if q2 = m3 || '2000,' || m1 || '4000' and (select private.tip_other_pence(t) from private.tip_periods t where t.id = p) = 4000 and not exists (select 1 from private.pay_extras_due(org, mend - 1, null)) then npass := npass + 1; else fails := fails || ('T9 agency and leaver: ' || coalesce((q || q2)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_tips_paid(%L, %L)', p, today + 1)) || pg_temp.as_user(uo, format('select public.pay_tips_paid(%L, %L)', p, today)) || pg_temp.as_user(uo, format('select public.pay_tips_reopen(%L, 5, ''A wrong hour'')', p));
  if q like 'ERR:P0001%not in the future%ERR:P0001%paid already%' and (select other_paid_on from private.tip_periods where id = p) = today then npass := npass + 1; else fails := fails || ('T9 paid to the agency: ' || coalesce((q)::text, '(null)')); end if;

  -- T10 Tips found later are a second part; one open part at a time.
  q := pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, 500)', org, loc, mon)); q2 := pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, 500)', org, loc, mon));
  if (select part from private.tip_periods where id::text = q) = 2 and q2 like 'ERR:P0001%open already%' then npass := npass + 1; else fails := fails || ('T10 parts: ' || coalesce((q || q2)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_tips_drop(%L)', q)) || pg_temp.as_user(uo, format('select public.pay_tips_drop(%L)', p));
  if q like 'ERR:P0001%kept as a record%' and (select count(*) from private.tip_periods where organisation_id = org) = 1 then npass := npass + 1; else fails := fails || ('T10 dropped: ' || coalesce((q)::text, '(null)')); end if;

  -- T11 Points of a position; 0 points: no share. Points are the business's, for somebody with every property.
  update private.hr_settings set tips_way = 'points' where organisation_id = org;
  q := pg_temp.as_user(up, format('select public.pay_save_tip_points(%L, ''{}'')', org)) || pg_temp.as_user(uo, format('select public.pay_save_tip_points(%L, %L)', org, jsonb_build_object(p1, 3, p2, 0)));
  j := pg_temp.as_user(uo, format('select public.pay_tips(%L)', org))::jsonb;
  if q like 'ERR:42501%' and (select string_agg((x ->> 'name') || (x ->> 'points'), ',') from jsonb_array_elements(j -> 'positions') x where x ->> 'name' in ('Office', 'Waiter')) = 'Office0,Waiter3' then npass := npass + 1; else fails := fails || ('T11 points: ' || coalesce((q || (j -> 'positions'))::text, '(null)')); end if;

  -- T12 Independent tronc: no hours, nothing worked out or suggested; the operator's results are written down.
  update private.hr_settings set tips_by = 'tronc', tips_way = null where organisation_id = org;
  q := pg_temp.as_user(uo, format('select public.pay_tips_start(%L, %L, %L, 900)', org, loc2, mon)); p2 := p; p := q::uuid; v := 1;
  j := pg_temp.as_user(uo, format('select public.pay_tips_period(%L)', p))::jsonb;
  pl := jsonb_build_object('pence', 900, 'operator', 'Trudy Tronc', 'shares', jsonb_build_array(jsonb_build_object('membership_id', m3, 'pence', 900)));
  q := pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, pl - 'operator')) || pg_temp.as_user(uo, format('select public.pay_tips_save(%L, %L, %L, true)', p, v, pl));
  if not j ? 'worked' and j ? 'others' and q like 'ERR:P0001%operator is%' and (select proposed_pence is null and minutes is null and pence = 900 from private.tip_shares where period_id = p) and pg_temp.as_user(uo, format('select public.pay_save_tip_points(%L, ''{}'')', org)) like 'ERR:P0001%' then npass := npass + 1; else fails := fails || ('T12 tronc: ' || coalesce((q || j)::text, '(null)')); end if;

  -- T13 Properties: pay of the hotel opens the hotel's tips only; nobody else any; the same answer for another business as for none.
  j := pg_temp.as_user(up, format('select public.pay_tips(%L)', org))::jsonb;
  q := left(pg_temp.as_user(up, format('select public.pay_tips_period(%L)', p)), 9) || left(pg_temp.as_user(up, format('select public.pay_tips_start(%L, %L, %L, 1)', org, loc2, mon)), 9) || left(pg_temp.as_user(uo, format('select public.pay_tips(%L)', org), 'aal1'), 9)
    || left(pg_temp.as_user(u2, format('select public.pay_tips(%L)', org)), 9) || left(pg_temp.as_user(u2, format('select public.pay_tips_period(%L)', p2)), 9) || left(pg_temp.as_user(uz, format('select public.pay_tips(%L)', org)), 9)
    || left(pg_temp.as_user(uz, format('select public.pay_tips_period(%L)', p)), 9) || left(pg_temp.as_user(uz, format('select public.pay_tips_period(%L)', gen_random_uuid())), 9);
  if q = repeat('ERR:42501', 6) || repeat('ERR:P0002', 2) and jsonb_array_length(j -> 'periods') = 1 and jsonb_array_length(j -> 'places') = 1 and pg_temp.as_user(up, format('select public.pay_tips_period(%L)', p2)) like '{%' then npass := npass + 1; else fails := fails || ('T13 properties: ' || coalesce((q || j)::text, '(null)')); end if;

  -- T5 The record: once in three months, answered in four weeks, up to three years back, not before the first day of work.
  q := pg_temp.as_user(u3, format('select public.pay_ask_tip_record(%L, %L, %L)', org, mon - 1200, mon), 'aal1') || pg_temp.as_user(u3, format('select public.pay_ask_tip_record(%L, %L, %L)', org, mon, mon), 'aal1');
  q2 := pg_temp.as_user(u3, format('select public.pay_ask_tip_record(%L, %L, %L)', org, mon, mon), 'aal1');
  if q like 'ERR:P0001%last three years%' and q2 like 'ERR:P0001%once in three months%' and (select due_on - asked_on from private.tip_requests where membership_id = m3) = 27 then npass := npass + 1; else fails := fails || ('T5 asked: ' || coalesce((q || q2)::text, '(null)')); end if;
  select id into p2 from private.tip_requests where membership_id = m3;
  q := left(pg_temp.as_user(up, format('select public.pay_answer_tip_request(%L)', p2)), 9) || left(pg_temp.as_user(uz, format('select public.pay_answer_tip_request(%L)', p2)), 9);
  k := pg_temp.as_user(uo, format('select public.pay_answer_tip_request(%L)', p2))::jsonb;
  j := pg_temp.as_user(u3, format('select public.pay_my_tips(%L)', org), 'aal1')::jsonb;
  if q = 'ERR:42501ERR:P0002' and (select string_agg((x ->> 'place') || (x ->> 'total_pence') || '/' || (x ->> 'own_pence'), ',' order by x ->> 'place') from jsonb_array_elements(k) x) = 'Hotel A10000/2000,Inn A900/900' and j -> 'requests' -> 0 -> 'record' = k then npass := npass + 1; else fails := fails || ('T5 answered: ' || coalesce((q || k)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_write_tip_request(%L, %L, %L, %L)', m1, mon, mon, greatest(today - 3, date_trunc('month', today)::date))) || pg_temp.as_user(uz, format('select public.pay_write_tip_request(%L, %L, %L, %L)', m1, mon, mon, today)) || pg_temp.as_user(up, format('select public.pay_write_tip_request(%L, %L, %L, %L)', m3, mon, mon, today));
  if q like '%ERR:P0002%ERR:42501%' and exists (select 1 from private.tip_requests where membership_id = m1 and written_by = uo and asked_on = greatest(today - 3, date_trunc('month', today)::date)) then npass := npass + 1; else fails := fails || ('T5 a leaver on paper: ' || coalesce((q)::text, '(null)')); end if;

  -- T7 The policy: when people were asked, a summary, a review within three years, and a reminder before it.
  q := pg_temp.as_user(uo, format('select public.pay_save_tip_policy(%L, ''Tips'', null, %L, %L, ''Most people chose hours.'', %L, %L)', org, today - 40, today - 20, today, today + 1200))
    || pg_temp.as_user(uo, format('select public.pay_save_tip_policy(%L, ''Tips'', null, %L, %L, ''-'', %L, %L)', org, today - 40, today - 20, today, today + 900))
    || pg_temp.as_user(up, format('select public.pay_save_tip_policy(%L, ''Tips'', null, %L, %L, ''Most people chose hours.'', %L, %L)', org, today - 40, today - 20, today, today + 900));
  q2 := pg_temp.as_user(uo, format('select public.pay_save_tip_policy(%L, ''Tips'', null, %L, %L, ''Most people chose hours.'', %L, %L)', org, today - 40, today - 20, today, today + 900));
  if q like 'ERR:P0001%three years%ERR:P0001%summary%ERR:42501%' and q2 not like 'ERR%' and pg_temp.as_user(u3, format('select public.pay_my_tips(%L) -> ''policy'' ->> ''summary''', org), 'aal1') = 'Most people chose hours.' then npass := npass + 1; else fails := fails || ('T7 policy: ' || coalesce((q || q2)::text, '(null)')); end if;
  delete from public.notifications where organisation_id = org;
  perform private.pay_tips_remind(today + 850); n := (select count(*) from public.notifications where organisation_id = org and title like 'The tips policy%'); perform private.pay_tips_remind(today + 851);
  if n > 0 and n = (select count(*) from public.notifications where organisation_id = org and title like 'The tips policy%') and not exists (select 1 from public.notifications where organisation_id = org and recipient_id = u3) then npass := npass + 1; else fails := fails || ('T7 reminder once: ' || coalesce((n)::text, '(null)')); end if;

  -- T8 With Finance on, the tips of the daily close are shown next to it and never copied over.
  insert into private.fin_day_other (organisation_id, location_id, day, kind, pence) values (org, loc, mon, 'tips', 6000), (org, loc, mon + 4, 'tips', 5000);
  j := pg_temp.as_user(uo, format('select public.pay_tips(%L)', org))::jsonb;
  if jsonb_path_exists(j, '$.closes[*] ? (@.pence == 11000)') and jsonb_path_exists(j, '$.periods[*] ? (@.pence == 10000)') then npass := npass + 1; else fails := fails || ('T8 daily close: ' || coalesce((j -> 'closes')::text, '(null)')); end if;

  -- T6 Three years from the day it was paid, also for somebody who left; not deleted while something is unpaid.
  perform private.hr_purge_tips((mend + interval '3 years')::date, 100); n := (select count(*) from private.tip_periods where organisation_id = org);
  perform private.hr_purge_tips((today + interval '5 years')::date, 100);
  q := n || ' ' || (select count(*) from private.tip_periods where organisation_id = org);
  q2 := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend));
  perform private.hr_purge_tips((mend + interval '3 years')::date, 100); q := q || ' ' || (select count(*) from private.tip_periods where organisation_id = org);
  perform private.hr_purge_tips((today + interval '3 years 2 days')::date, 100); q := q || ' ' || (select count(*) from private.tip_periods where organisation_id = org);
  if q = '2 2 2 0' and q2 not like 'ERR%' then npass := npass + 1; else fails := fails || ('T6 kept: ' || coalesce((q || q2)::text, '(null)')); end if;

  -- T14 Tips never count towards the minimum wage: the pay checks don't read them.
  if (select bool_and(prosrc !~ 'tip_') from pg_proc where proname in ('payroll_checks', 'pay_minimum', 'minimum_wage_on', 'payroll_export')) then npass := npass + 1; else fails := fails || ('T14 minimum wage: ' || coalesce(('x')::text, '(null)')); end if;

  if cardinality(fails) > 0 then raise exception 'PAY TIPS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY TIPS TESTS PASSED (%/26)', npass;
end
$t$;
