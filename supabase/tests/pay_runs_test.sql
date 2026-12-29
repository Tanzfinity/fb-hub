-- Taventra Hub · Payroll files that are kept: never changed, a bonus in one file only, replaced, taken back, leavers, reopened time, properties, own columns, 6 years.
-- Self-rolling-back. success → "PAY RUNS TESTS PASSED (21/21)". Development database only.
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
  run1 uuid; run2 uuid; run3 uuid; b1 uuid; b2 uuid; b3 uuid;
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

  -- W1 The file is what payroll_export() says, and stays that way.
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend));
  select x.rows into j from private.pay_runs x where x.id::text = q;
  perform pg_temp.as_user(uo, 'select 1');
  select jsonb_agg(to_jsonb(e) order by e.membership_id) into k from public.payroll_export(org, mon, mend, null) e;
  if (select jsonb_agg(x - '{bonus_pence,tips_pence}'::text[] order by x ->> 'membership_id') from jsonb_array_elements(j) x) = k and (select sum((x ->> 'bonus_pence')::int + (x ->> 'tips_pence')::int) from jsonb_array_elements(j) x) = 0 then npass := npass + 1; else fails := fails || ('W1 rows: ' || coalesce((q)::text, '(null)')); end if;
  run1 := q::uuid;
  select id into m from public.time_entries where membership_id = m1 order by clock_in_at limit 1;
  perform pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, ''Wrong end'')', m));
  update public.time_entries set clock_out_at = clock_out_at + interval '1 hour' where id = m;
  update public.time_entries set status = 'approved' where id = m;
  k := pg_temp.as_user(uo, format('select public.pay_run(%L)', run1))::jsonb;
  if k -> 'changed' = '["Ada One"]' and k -> 'rows' = j and k ->> 'state' = 'made' then npass := npass + 1; else fails := fails || ('W1 changed since: ' || coalesce((k -> 'changed')::text, '(null)')); end if;
  begin update private.pay_runs set rows = '[]' where id = run1; q := 'changed'; exception when others then q := sqlerrm; end;
  begin delete from private.pay_runs where id = run1; q := q || 'deleted'; exception when others then q := q || sqlerrm; end;
  if q like '%does not change%' and q like '%is kept%' then npass := npass + 1; else fails := fails || ('W1 kept: ' || coalesce((q)::text, '(null)')); end if;

  -- W2 A bonus goes into one file once: neither the next period nor another scope takes it again.
  insert into private.pay_requests (organisation_id, membership_id, kind, pence, from_on, reason, state, asked_by, decided_by, decided_at) values (org, m1, 'bonus', 15000, mon + 3, 'Summer season', 'approved', uo, uo2, now()) returning id into b1;
  insert into private.pay_requests (organisation_id, membership_id, kind, pence, from_on, reason, state, asked_by, decided_by, decided_at) values (org, m3, 'bonus', 20000, mon + 3, 'Summer season', 'approved', uo, uo2, now()) returning id into b2;
  insert into private.pay_requests (organisation_id, membership_id, kind, pence, from_on, reason, state, asked_by, decided_by, decided_at) values (org, m2, 'bonus', 777, mend + 1, 'Summer season', 'approved', uo, uo2, now()) returning id into b3;
  k := pg_temp.as_user(uo, format('select public.pay_extras_waiting(%L, %L)', org, mend))::jsonb;
  if k ->> 'bonuses' = '2' and k ->> 'bonus_pence' = '35000' then npass := npass + 1; else fails := fails || ('W2 waiting: ' || coalesce((k)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, %L)', org, mon, mend, run1));
  run2 := q::uuid;
  k := pg_temp.as_user(uo, format('select public.pay_run(%L)', run2))::jsonb;
  if (select string_agg(x ->> 'full_name' || (x ->> 'bonus_pence'), ',' order by x ->> 'full_name') from jsonb_array_elements(k -> 'rows') x where x ->> 'bonus_pence' <> '0') = 'Ada One15000,Cy Three20000' then npass := npass + 1; else fails := fails || ('W2 in the file: ' || coalesce((k -> 'rows')::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null, true)', org, mon, mend - 1));
  k := pg_temp.as_user(uo, format('select public.pay_run(%L)', q))::jsonb;
  if (select sum((x ->> 'bonus_pence')::int) from jsonb_array_elements(k -> 'rows') x) = 0 and (select count(*) from private.pay_run_items where source_id in (b1, b2) and live) = 2 then npass := npass + 1; else fails := fails || ('W2 other period: ' || coalesce((k -> 'rows')::text, '(null)')); end if;
  j := pg_temp.as_user(uo, format('select public.pay_runs(%L)', org))::jsonb;
  if (select count(*) from jsonb_array_elements(j) x where (x ->> 'overlaps')::boolean) = 2 then npass := npass + 1; else fails := fails || ('W2 overlap shown: ' || coalesce((j)::text, '(null)')); end if;
  perform pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, false)', q));
  begin insert into private.pay_run_items (organisation_id, run_id, source, source_id, pence) values (org, run1, 'bonus', b1, 15000); q := 'twice'; exception when unique_violation then q := 'once'; end;
  if q = 'once' then npass := npass + 1; else fails := fails || ('W2 index: ' || coalesce((q)::text, '(null)')); end if;

  -- W3 Making it again takes the same bonuses along, also when somebody has left since; the old file can't be downloaded.
  update public.memberships set ends_on = mend, status = 'suspended' where id = m3;
  delete from public.employee_assignments where membership_id = m3;
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, %L)', org, mon, mend, run2));
  run3 := q::uuid;
  select count(*), string_agg(i.source_id::text, ',' order by i.pence) into n, q from private.pay_run_items i where i.run_id = run3 and i.live;
  if n = 2 and q = b1 || ',' || b2 and (select state from private.pay_runs where id = run2) = 'replaced' and (select replaces_id from private.pay_runs where id = run3) = run2 and not exists (select 1 from private.pay_run_items where run_id = run2 and live) then npass := npass + 1; else fails := fails || ('W3 moved: ' || coalesce((q)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_run_file(%L)', run2));
  q2 := pg_temp.as_user(uo, format('select public.pay_run_file(%L)', run3));
  if q like 'ERR:P0001%newer one%' and q2 like '{%' and (select downloaded_at from private.pay_runs where id = run3) is not null then npass := npass + 1; else fails := fails || ('W3 old file: ' || coalesce((q)::text, '(null)')); end if;
  -- taking back: a downloaded file needs the tick; then the bonuses are free, and the next file has them
  q := pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, false)', run3));
  q2 := pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, true)', run3));
  if q like 'ERR:P0001%nobody was paid%' and q2 = '' and not private.pay_in_file('bonus', b1) then npass := npass + 1; else fails := fails || ('W3 take back: ' || coalesce((q || q2)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mend + 1, mend + 1));
  k := pg_temp.as_user(uo, format('select public.pay_run(%L)', q))::jsonb;
  if (select string_agg(x ->> 'full_name' || (x ->> 'bonus_pence'), ',' order by x ->> 'full_name') from jsonb_array_elements(k -> 'rows') x where x ->> 'bonus_pence' <> '0') = 'Ada One15000,Ben Two777,Cy Three20000' and k -> 'changed' = '[]' then npass := npass + 1; else fails := fails || ('W3 leaver without hours: ' || coalesce((k)::text, '(null)')); end if;
  perform pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, false)', q));

  -- W4 What stops the file today still does: time not approved. A reopened timesheet stops a new file and leaves the old one.
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend)); run1 := q::uuid;
  perform pg_temp.as_user(uo, format('select public.reopen_timesheet_entry(%L, ''Wrong day'')', (select id from public.time_entries where membership_id = m2 limit 1)));
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, %L)', org, mon, mend, run1));
  if q like 'ERR:P0001%put right%' and private.pay_in_file('bonus', b1) and (select state from private.pay_runs where id = run1) = 'made' then npass := npass + 1; else fails := fails || ('W4 blocked: ' || coalesce((q)::text, '(null)')); end if;
  k := pg_temp.as_user(uo, format('select public.pay_run(%L)', run1))::jsonb;
  if k -> 'changed' @> '["Ben Two"]' then npass := npass + 1; else fails := fails || ('W4 shows: ' || coalesce((k -> 'changed')::text, '(null)')); end if;
  update public.time_entries set status = 'approved' where membership_id = m2 and status <> 'approved';

  -- W7 The second of two people gets the first one's file; somebody with an old page is told.
  q := pg_temp.as_user(uo2, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend));
  if q = run1::text and (select count(*) from private.pay_runs where organisation_id = org and state = 'made') = 1 then npass := npass + 1; else fails := fails || ('W7 one file: ' || coalesce((q)::text, '(null)')); end if;
  update private.pay_runs set state = state where id = run1;
  q := pg_temp.as_user(uo2, format('select public.pay_make_run(%L, %L, %L, null, %L)', org, mon, mend, run2));
  if q like 'ERR:P0001%Load the page again%' then npass := npass + 1; else fails := fails || ('W7 old page: ' || coalesce((q)::text, '(null)')); end if;

  -- W8 Properties: pay for the hotel reaches its own file only, never the one of the whole business or the inn; one-step sign-in and others nothing.
  q := pg_temp.as_user(up, format('select public.pay_make_run(%L, %L, %L, %L, null, true)', org, mon, mend, loc));
  j := pg_temp.as_user(up, format('select public.pay_runs(%L)', org))::jsonb;
  if q not like 'ERR%' and jsonb_array_length(j) = 1 and j -> 0 ->> 'id' = q and (j -> 0 ->> 'yours')::boolean and (select bool_and(x <> m3) from private.pay_runs z, unnest(z.members) x where z.id::text = q) then npass := npass + 1; else fails := fails || ('W8 own property: ' || coalesce((q || j::text)::text, '(null)')); end if;
  run2 := q::uuid;
  q := left(pg_temp.as_user(up, format('select public.pay_run(%L)', run1)), 9) || left(pg_temp.as_user(up, format('select public.pay_make_run(%L, %L, %L, %L, null)', org, mon, mend, loc2)), 9) || left(pg_temp.as_user(up, format('select public.pay_take_back_run(%L, true)', run1)), 9)
    || left(pg_temp.as_user(uo, format('select public.pay_runs(%L)', org), 'aal1'), 9) || left(pg_temp.as_user(u1, format('select public.pay_runs(%L)', org)), 9) || left(pg_temp.as_user(uz, format('select public.pay_make_run(%L, %L, %L, null, null)', org, mon, mend)), 9)
    || left(pg_temp.as_user(uz, format('select public.pay_run(%L)', run1)), 9) || left(pg_temp.as_user(uz, format('select public.pay_run(%L)', gen_random_uuid())), 9);
  if q = repeat('ERR:42501', 6) || repeat('ERR:P0002', 2) then npass := npass + 1; else fails := fails || ('W8 refused: ' || coalesce((q)::text, '(null)')); end if;

  -- W9 The business's own columns: known columns only, saved once at a time, by somebody with every property.
  q := pg_temp.as_user(uo, format('select public.pay_save_file_layout(%L, null, ''[{"heading": "Works no", "key": "payroll_id"}, {"heading": "Dept", "key": ""}]'')', org));
  q2 := pg_temp.as_user(uo, format('select public.pay_save_file_layout(%L, null, ''[]'')', org)) || pg_temp.as_user(uo, format('select public.pay_save_file_layout(%L, null, ''[{"heading": "X", "key": "ni_number"}]'')', org))
     || pg_temp.as_user(up, format('select public.pay_save_file_layout(%L, null, ''[]'')', org));
  if q = '' and q2 like 'ERR:P0001 Somebody else%ERR:P0001 Each column%ERR:42501%' and pg_temp.as_user(up, format('select public.pay_file_layout(%L) -> ''columns'' -> 1 ->> ''heading''', org)) = 'Dept' then npass := npass + 1; else fails := fails || ('W9 columns: ' || coalesce((q || q2)::text, '(null)')); end if;

  -- W10 After 6 years the file goes, its items stay marked as paid; a hold on a person in it keeps it.
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, m1, 'A claim');
  n := private.hr_purge_pay_runs(today + 2400, 100);
  q := n || '/' || (select count(*) from private.pay_runs where id in (run1, run2));
  update private.hr_holds set released_at = now() where organisation_id = org;
  n := private.hr_purge_pay_runs(mend + 2100, 100);
  q := q || ' ' || (select count(*) from private.pay_runs where organisation_id = org and id in (run1, run2));
  perform private.hr_purge_pay_runs(today + 2800, 100);
  q := q || ' ' || (select count(*) from private.pay_runs where organisation_id = org);
  if q like '%/2 2 0' then npass := npass + 1; else fails := fails || ('W10 kept 6 years: ' || coalesce((q)::text, '(null)')); end if;

  -- W11 The access log says that a file was made, with no amount.
  if exists (select 1 from private.hr_access_log where organisation_id = org and action = 'make_pay_run') and not exists (select 1 from private.hr_access_log l where l.organisation_id = org and regexp_replace(l.detail::text, '[0-9a-f]{8}-[0-9a-f-]{27}', '', 'g') ~ '15000|20000|pence') then npass := npass + 1; else fails := fails || ('W11 log: ' || coalesce(('x')::text, '(null)')); end if;

  if cardinality(fails) > 0 then raise exception 'PAY RUNS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY RUNS TESTS PASSED (%/21)', npass;
end
$t$;
