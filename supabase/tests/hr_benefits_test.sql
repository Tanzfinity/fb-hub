-- Taventra Hub · Benefits: own line only for staff, amounts for pay only, nothing about health, properties, other businesses, how long.
-- Self-rolling-back. success → "HR BENEFITS TESTS PASSED (7/7)". Development database only.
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
  b1 uuid; b2 uuid; b3 uuid;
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
  -- HR of the hotel without pay
  insert into public.roles (organisation_id, key, name) values (org, 'py_hr', 'HR'); insert into public.role_permissions (organisation_id, role_id, permission_key) select org, id, 'hr.view' from public.roles where organisation_id = org and key = 'py_hr';
  update public.memberships set role_id = (select id from public.roles where organisation_id = org and key = 'py_hr') where id = mm;
  b1 := pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, null, null, '{"kind": "pension", "name": "Workplace pension", "provider": "A provider", "link": "https://example.test/p"}')); b2 := pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, null, null, '{"kind": "health", "name": "Health cover"}')); b3 := pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, null, null, '{"kind": "shares", "name": "Shares"}'));
  q := pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, m1, '{"state": "joined", "on_date": "2027-01-05", "amount_pence": "4000", "amount_every": "month"}')) || pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', b2, m1, '{"state": "joined", "on_date": "2027-01-05"}')) || pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', b3, m2, '{"state": "joined", "on_date": "2027-01-05", "shares": "100"}')) || pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, m3, '{"state": "declined", "on_date": "2027-01-05"}'));

  -- E1 Staff see what there is and their own line, nobody else's.
  j := pg_temp.as_user(u1, format('select public.hr_my_benefits(%L)', org), 'aal1')::jsonb;
  if q = '' and jsonb_array_length(j) = 3 and (select string_agg((x ->> 'kind') || coalesce(x -> 'mine' ->> 'state', '-'), ',' order by x ->> 'kind') from jsonb_array_elements(j) x) = 'healthjoined,pensionjoined,shares-' and not jsonb_path_exists(j, '$[*].mine ? (@.shares > 0)') and jsonb_path_exists(j, '$[*].mine ? (@.amount_pence == 4000)') and left(pg_temp.as_user(u1, format('select public.hr_benefits(%L)', org)), 9) = 'ERR:42501' then npass := npass + 1; else fails := fails || ('E1 own: ' || coalesce((q || j)::text, '(null)')); end if;

  -- E2 Amounts for pay.manage only, to read and to write; HR leaves them as they are.
  j := pg_temp.as_user(um, format('select public.hr_benefits(%L)', org))::jsonb; k := pg_temp.as_user(up, format('select public.hr_benefits(%L)', org))::jsonb;
  if j::text not like '%amount_pence%' and k::text like '%4000%' then npass := npass + 1; else fails := fails || ('E2 read: ' || coalesce((j)::text, '(null)')); end if;
  q := left(pg_temp.as_user(um, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, m1, '{"state": "joined", "on_date": "2027-01-06", "amount_pence": "1"}')), 9) || pg_temp.as_user(um, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, m1, '{"state": "left", "on_date": "2027-01-09"}'));
  if q = 'ERR:42501' and (select state || amount_pence || joined_on from private.hr_benefit_members where benefit_id = b1 and membership_id = m1) = 'left40002027-01-05' then npass := npass + 1; else fails := fails || ('E2 write: ' || coalesce((q)::text, '(null)')); end if;

  -- E3 Nothing can be written about a person's health cover, in the function or in the table.
  q := pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', b2, m1, '{"state": "joined", "on_date": "2027-01-05", "note": "Has a condition"}'));
  begin update private.hr_benefit_members set note = 'A condition' where benefit_id = b2; q := q || 'stored'; exception when check_violation then q := q || 'refused'; end;
  begin update private.hr_benefits set kind = 'health' where id = b3; q := q || 'k'; exception when check_violation then q := q || 'x'; end;
  if q like 'ERR:P0001%refused%' then npass := npass + 1; else fails := fails || ('E3 health: ' || coalesce((q)::text, '(null)')); end if;

  -- E4 Properties and other businesses.
  j := pg_temp.as_user(up, format('select public.hr_benefits(%L)', org))::jsonb;
  q := left(pg_temp.as_user(up, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, m3, '{"state": "joined", "on_date": "2027-01-05"}')), 9) || left(pg_temp.as_user(up, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, null, null, '{"kind": "other", "name": "Cake"}')), 9) || left(pg_temp.as_user(uz, format('select public.hr_benefits(%L)', org)), 9) || left(pg_temp.as_user(uo, format('select public.hr_benefits(%L)', org), 'aal1'), 9)
    || left(pg_temp.as_user(uz, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, m1, '{"state": "joined", "on_date": "2027-01-05"}')), 9) || left(pg_temp.as_user(uz, format('select public.hr_set_benefit_member(%L, %L, %L)', gen_random_uuid(), m1, '{"state": "joined", "on_date": "2027-01-05"}')), 9) || left(pg_temp.as_user(uo, format('select public.hr_set_benefit_member(%L, %L, %L)', b1, mz, '{"state": "joined", "on_date": "2027-01-05"}')), 9);
  if q = repeat('ERR:42501', 4) || repeat('ERR:P0002', 3) and j::text like '%Ada One%' and j::text not like '%Cy Three%' then npass := npass + 1; else fails := fails || ('E4 reach: ' || coalesce((q || j)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, null, null, '{"kind": "pension", "name": "P", "link": "javascript:x"}')) || pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, null, null, '{"kind": "pension", "name": "Pension", "link": "http://x"}')) || pg_temp.as_user(uo, format('select public.hr_save_benefit(%L, %L, %L, %L)', org, b1, '2020-01-01', '{"kind": "pension", "name": "Pension"}'));
  if q like 'ERR:P0001%ERR:P0001%https%ERR:P0001%Somebody else%' then npass := npass + 1; else fails := fails || ('E5 checks: ' || coalesce((q)::text, '(null)')); end if;

  -- E6 Rows go with the contracts of somebody who left; a hold keeps them. No amount in the access log.
  update public.memberships set ends_on = today, status = 'suspended' where id in (m1, m2);
  insert into private.hr_holds (organisation_id, membership_id, reason) values (org, m1, 'A claim');
  perform private.hr_purge_contracts(today + 2500, 100);
  q := (select string_agg(distinct membership_id::text, ',') from private.hr_benefit_members where organisation_id = org and membership_id in (m1, m2));
  if q = m1::text and not exists (select 1 from private.hr_access_log l where l.organisation_id = org and regexp_replace(l.detail::text, '[0-9a-f]{8}-[0-9a-f-]{27}', '', 'g') like '%4000%') then npass := npass + 1; else fails := fails || ('E6 kept as long as contracts: ' || coalesce((q)::text, '(null)')); end if;

  if cardinality(fails) > 0 then raise exception 'HR BENEFITS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'HR BENEFITS TESTS PASSED (%/7)', npass;
end
$t$;
