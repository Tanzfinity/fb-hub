-- Taventra Hub · Pay bands and pay compared inside the business: fewer than 5 people hidden, no totals, a source for a market figure, a note and never a block, properties.
-- Self-rolling-back. success → "PAY BANDS TESTS PASSED (10/10)". Development database only.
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
  p1 uuid; p2 uuid; pz uuid;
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
  delete from public.job_positions where organisation_id in (org, orgz);
  insert into public.job_positions (organisation_id, name) values (org, 'Waiter') returning id into p1; insert into public.job_positions (organisation_id, name) values (org, 'Cook') returning id into p2;
  insert into public.job_positions (organisation_id, name) values (orgz, 'Theirs') returning id into pz;
  update public.employee_assignments set job_position_id = p1, is_primary = true where membership_id in (m1, m2, mp, ma, m3); update public.employee_assignments set job_position_id = p2 where membership_id = mm;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from) values (org, m1, 'hourly', 1200, today), (org, m2, 'hourly', 1300, today), (org, mp, 'hourly', 1500, today), (org, ma, 'hourly', 1600, today);

  -- C1 The middle of five people is shown; four, and one, are hidden; there is no total to subtract from.
  j := pg_temp.as_user(uo, format('select public.pay_bands(%L)', org))::jsonb;
  if (select string_agg((x ->> 'position') || (x ->> 'people') || coalesce(x ->> 'middle_pence', 'hidden'), ',' order by x ->> 'position') from jsonb_array_elements(j -> 'groups') x) = 'Cook1hidden,Waiter51400' and not j ? 'total' then npass := npass + 1; else fails := fails || ('C1 middle: ' || coalesce((j)::text, '(null)')); end if;
  update public.employee_assignments set job_position_id = p1 where membership_id = mm;
  j := pg_temp.as_user(uo, format('select public.pay_bands(%L)', org))::jsonb;
  if jsonb_path_query_first(j, '$.groups[*] ? (@.position == "Waiter").middle_pence')::text = '1400' then npass := npass + 1; else fails := fails || ('C1 middle of six: ' || coalesce((j)::text, '(null)')); end if;
  update public.employee_assignments set job_position_id = p2 where membership_id = mm;
  j := pg_temp.as_user(up, format('select public.pay_bands(%L)', org))::jsonb;
  if (select string_agg((x ->> 'position') || (x ->> 'people') || coalesce(x ->> 'middle_pence', 'hidden'), ',' order by x ->> 'position') from jsonb_array_elements(j -> 'groups') x) = 'Cook1hidden,Waiter4hidden' then npass := npass + 1; else fails := fails || ('C2 own property: ' || coalesce((j)::text, '(null)')); end if;

  -- C3 A band is saved, corrected and starts later; outside a band is a note with the names.
  q := pg_temp.as_user(uo, format('select public.pay_save_band(%L, %L, null, ''hourly'', 1250, 1550, %L)', org, p1, today)) || pg_temp.as_user(uo, format('select public.pay_save_band(%L, %L, null, ''hourly'', 1350, 1650, %L)', org, p1, today + 30));
  j := pg_temp.as_user(uo, format('select public.pay_bands(%L)', org))::jsonb;
  if j ->> 'with_band' = '5' and jsonb_path_query_array(j, '$.below[*].name') = '["Ada One"]' and (select jsonb_array_length(x -> 'bands') from jsonb_array_elements(j -> 'groups') x where x ->> 'position' = 'Waiter') = 2 then npass := npass + 1; else fails := fails || ('C3 below: ' || coalesce((j)::text, '(null)')); end if;
  q := private.pay_band_place(m1, 'hourly', 1249, today) || private.pay_band_place(m1, 'hourly', 1250, today) || private.pay_band_place(m1, 'hourly', 1551, today) || coalesce(private.pay_band_place(m1, 'salary', 1, today), '-') || coalesce(private.pay_band_place(mo, 'hourly', 1, today), '-');
  if q = 'belowinsideabove--' then npass := npass + 1; else fails := fails || ('C4 place: ' || coalesce((q)::text, '(null)')); end if;
  -- C5 A property's own band goes first there; somebody limited to it changes that one only.
  q := pg_temp.as_user(up, format('select public.pay_save_band(%L, %L, %L, ''hourly'', 1100, 1200, %L)', org, p1, loc, today));
  q2 := left(pg_temp.as_user(up, format('select public.pay_save_band(%L, %L, null, ''hourly'', 1, 2, %L)', org, p1, today)), 9) || left(pg_temp.as_user(up, format('select public.pay_save_band(%L, %L, %L, ''hourly'', 1, 2, %L)', org, p1, loc2, today)), 9)
     || left(pg_temp.as_user(up, format('select public.pay_save_market(%L, %L, ''hourly'', 1, ''A site'', %L)', org, p1, today)), 9);
  if q not like 'ERR%' and q2 = repeat('ERR:42501', 3) and private.pay_band_place(m1, 'hourly', 1200, today) = 'inside' and private.pay_band_place(m3, 'hourly', 1200, today) = 'below' then npass := npass + 1; else fails := fails || ('C5 one property: ' || coalesce((q || q2)::text, '(null)')); end if;

  -- C6 A market figure needs its source and its day.
  q := left(pg_temp.as_user(uo, format('select public.pay_save_market(%L, %L, ''hourly'', 1400, '''', %L)', org, p1, today)), 9) || left(pg_temp.as_user(uo, format('select public.pay_save_market(%L, %L, ''hourly'', 1400, ''A site'', null)', org, p1)), 9)
    || left(pg_temp.as_user(uo, format('select public.pay_save_market(%L, %L, ''hourly'', 1400, ''A site'', %L)', org, p1, today + 1)), 9) || pg_temp.as_user(uo, format('select public.pay_save_market(%L, %L, ''hourly'', 1400, ''A site'', %L)', org, p1, today));
  if q = repeat('ERR:P0001', 3) then npass := npass + 1; else fails := fails || ('C6 source: ' || coalesce((q)::text, '(null)')); end if;
  begin insert into private.pay_market (organisation_id, position_id, pay_type, pence, source, seen_on) values (org, p2, 'hourly', 1, '', today); q := 'stored'; exception when check_violation then q := 'refused'; end;
  if q = 'refused' then npass := npass + 1; else fails := fails || ('C6 table: ' || coalesce((q)::text, '(null)')); end if;

  -- C7 Bad values, another business's position, one-step sign-in, staff, another business.
  q := left(pg_temp.as_user(uo, format('select public.pay_save_band(%L, %L, null, ''hourly'', 1500, 1400, %L)', org, p1, today)), 9) || left(pg_temp.as_user(uo, format('select public.pay_save_band(%L, %L, null, ''hourly'', 1, 2, %L)', org, pz, today)), 9)
    || left(pg_temp.as_user(uo, format('select public.pay_bands(%L)', org), 'aal1'), 9) || left(pg_temp.as_user(u1, format('select public.pay_bands(%L)', org)), 9) || left(pg_temp.as_user(uz, format('select public.pay_bands(%L)', org)), 9)
    || left(pg_temp.as_user(um, format('select public.pay_bands(%L)', org)), 9);
  if q = repeat('ERR:P0001', 2) || repeat('ERR:42501', 4) then npass := npass + 1; else fails := fails || ('C7 refused: ' || coalesce((q)::text, '(null)')); end if;
  select id into p2 from private.pay_bands where position_id = p1 and location_id is null and from_on = today;
  q := left(pg_temp.as_user(uz, format('select public.pay_remove_band(%L)', p2)), 9) || left(pg_temp.as_user(uz, format('select public.pay_remove_band(%L)', gen_random_uuid())), 9) || left(pg_temp.as_user(up, format('select public.pay_remove_band(%L)', p2)), 9) || pg_temp.as_user(uo, format('select public.pay_remove_band(%L)', p2));
  if q = 'ERR:P0002ERR:P0002ERR:42501' and not exists (select 1 from private.pay_bands where id = p2) then npass := npass + 1; else fails := fails || ('C8 remove: ' || coalesce((q)::text, '(null)')); end if;

  if cardinality(fails) > 0 then raise exception 'PAY BANDS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY BANDS TESTS PASSED (%/10)', npass;
end
$t$;
