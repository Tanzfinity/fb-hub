-- Taventra Hub · Bonuses and pay changes with a second person: who may decide, asking again after a change, nobody to decide, rates, managers, properties, no amounts in notices.
-- Self-rolling-back. success → "PAY REQUESTS TESTS PASSED (18/18)". Development database only.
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
  i1 uuid; i2 uuid; i3 uuid; i4 uuid; i5 uuid; i6 uuid; run uuid;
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

  -- B1 Never your own, never one you asked for, never one you changed; the other owner can.
  q := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', m1, today)); i1 := q::uuid;
  q := left(pg_temp.as_user(uo, format('select public.pay_decide(%L, 1, ''approve'', null)', i1), 'aal2'), 9) || left(pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', mo, today)), 9);
  if q = 'ERR:42501ERR:P0001' then npass := npass + 1; else fails := fails || ('B1 asked for or own: ' || coalesce((q)::text, '(null)')); end if;
  q := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', mo2, today)); i2 := q::uuid;
  q := left(pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i2), 'aal2'), 9);
  if q = 'ERR:42501' then npass := npass + 1; else fails := fails || ('B1 about oneself: ' || coalesce((q)::text, '(null)')); end if;
  q := pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i1), 'aal1') || pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i1), 'aal2') || pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i1), 'aal2');
  if q like 'ERR:42501%' and q not like '%ERR:P0001%' and (select state || version || (decided_by = uo2) from private.pay_requests where id = i1) = 'approved2true' and (select count(*) from private.pay_request_steps where request_id = i1) = 2 then npass := npass + 1; else fails := fails || ('B1 approved once: ' || coalesce((q)::text, '(null)')); end if;

  -- B2 Another amount asks again, and whoever changed it can't agree to it.
  q := pg_temp.as_user(uo2, format('select public.pay_change_request(%L, 2, 25000, %L, ''Summer season'')', i1, today));
  q2 := left(pg_temp.as_user(uo2, format('select public.pay_decide(%L, 3, ''approve'', null)', i1), 'aal2'), 9) || left(pg_temp.as_user(uo, format('select public.pay_decide(%L, 3, ''approve'', null)', i1), 'aal2'), 9);
  if q = '' and q2 = 'ERR:42501ERR:42501' and (select state || pence || version from private.pay_requests where id = i1) = 'waiting250003' then npass := npass + 1; else fails := fails || ('B2 asks again: ' || coalesce((q || q2)::text, '(null)')); end if;
  q := pg_temp.as_user(ua, format('select public.pay_decide(%L, 2, ''approve'', null)', i1), 'aal2') || '|' || pg_temp.as_user(ua, format('select public.pay_decide(%L, 3, ''approve'', null)', i1), 'aal2');
  if q like 'ERR:P0001%Load the page again%|' and (select state from private.pay_requests where id = i1) = 'approved' then npass := npass + 1; else fails := fails || ('B2 old page: ' || coalesce((q)::text, '(null)')); end if;
  -- in a file: changed or withdrawn only after the file is taken back
  q := pg_temp.as_user(uo, format('select public.pay_make_run(%L, %L, %L, null, null)', org, today, today)); run := q::uuid;
  q := pg_temp.as_user(uo, format('select public.pay_change_request(%L, 4, 1, %L, ''Summer season'')', i1, today)) || pg_temp.as_user(uo, format('select public.pay_withdraw(%L, 4)', i1));
  perform pg_temp.as_user(uo, format('select public.pay_take_back_run(%L, false)', run));
  q2 := pg_temp.as_user(uo, format('select public.pay_withdraw(%L, 4)', i1));
  if q like 'ERR:P0001%Take that file back%ERR:P0001%Take that file back%' and q2 = '' and not exists (select 1 from private.pay_extras_due(org, today, null)) then npass := npass + 1; else fails := fails || ('B2 in a file: ' || coalesce((q || q2)::text, '(null)')); end if;

  -- B3 Nobody may decide: it waits, and the page names people who could be given the permission.
  update public.memberships set status = 'suspended' where id in (mo2, ma);
  q := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', m1, today)); i3 := q::uuid;
  select x into j from jsonb_array_elements(pg_temp.as_user(uo, format('select public.pay_requests(%L)', org))::jsonb) x where x ->> 'id' = i3::text;
  if j ->> 'state' = 'waiting' and j -> 'nobody' @> '["Pat Pay", "Mo Manager"]' and not j -> 'nobody' @> '["Ada One"]' and not (j ->> 'can_decide')::boolean then npass := npass + 1; else fails := fails || ('B3 waits: ' || coalesce((j)::text, '(null)')); end if;
  update public.memberships set status = 'active' where id in (mo2, ma);
  select x into j from jsonb_array_elements(pg_temp.as_user(uo2, format('select public.pay_requests(%L)', org))::jsonb) x where x ->> 'id' = i3::text;
  if j -> 'nobody' = 'null' and (j ->> 'can_decide')::boolean and j ->> 'asked_by' = 'Olga Owner' then npass := npass + 1; else fails := fails || ('B3 somebody can: ' || coalesce((j)::text, '(null)')); end if;

  -- B4 A rate: pay_set_rate() is refused when a second person is needed; agreeing writes it, with the minimum wage note.
  insert into private.hr_settings (organisation_id, pay_second_person) values (org, true) on conflict (organisation_id) do update set pay_second_person = true;
  q := pg_temp.as_user(uo, format('select public.pay_set_rate(%L, ''hourly'', 1500, %L)', m1, today));
  q2 := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''rate'', 500, %L, ''Summer season'', ''hourly'')', m1, today)); i4 := q2::uuid;
  select x into j from jsonb_array_elements(pg_temp.as_user(uo2, format('select public.pay_requests(%L)', org))::jsonb) x where x ->> 'id' = i4::text;
  if q like 'ERR:P0001%second person%' and j -> 'minimum' ->> 'check' is not null and j -> 'now' ->> 'pence' = '1400' and not exists (select 1 from private.pay_rates where membership_id = m1 and amount_pence = 500) then npass := npass + 1; else fails := fails || ('B4 asked: ' || coalesce((q || j)::text, '(null)')); end if;
  q := pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i4), 'aal2') || pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i4), 'aal2');
  if q = '' and (select count(*) from private.pay_rates where membership_id = m1 and amount_pence = 500 and created_by = uo2) = 1 and (select rate_id from private.pay_requests where id = i4) is not null then npass := npass + 1; else fails := fails || ('B4 written once: ' || coalesce((q)::text, '(null)')); end if;
  update private.hr_settings set pay_second_person = false where organisation_id = org;
  q := pg_temp.as_user(uo, format('select public.pay_set_rate(%L, ''hourly'', 1500, %L)', m1, today));
  if q not like 'ERR%' then npass := npass + 1; else fails := fails || ('B4 off: as before: ' || coalesce((q)::text, '(null)')); end if;

  -- B5 A manager asks for a bonus for their people only, sees what they asked for and no other pay.
  q := pg_temp.as_user(um, format('select public.pay_ask(%L, ''bonus'', 4321, %L, ''Summer season'')', m2, today)); i5 := q::uuid;
  q2 := left(pg_temp.as_user(um, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', m3, today)), 9) || left(pg_temp.as_user(um, format('select public.pay_ask(%L, ''rate'', 1500, %L, ''Summer season'', ''hourly'')', m2, today)), 9) || left(pg_temp.as_user(um, format('select public.pay_decide(%L, 1, ''approve'', null)', i5), 'aal2'), 9);
  j := pg_temp.as_user(um, format('select public.pay_requests(%L)', org))::jsonb;
  if q2 = repeat('ERR:42501', 3) and jsonb_array_length(j) = 1 and j -> 0 ->> 'pence' = '4321' and j -> 0 -> 'now' = 'null' then npass := npass + 1; else fails := fails || ('B5 manager: ' || coalesce((q2 || j)::text, '(null)')); end if;

  -- B6 Properties: approver and pay of the hotel don't reach the inn; one-step sign-in, staff and another business nothing.
  q := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', m3, today)); i6 := q::uuid;
  j := pg_temp.as_user(ua, format('select public.pay_requests(%L)', org))::jsonb;
  q := left(pg_temp.as_user(ua, format('select public.pay_decide(%L, 1, ''approve'', null)', i6), 'aal2'), 9) || left(pg_temp.as_user(up, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', m3, today)), 9) || left(pg_temp.as_user(up, format('select public.pay_withdraw(%L, 1)', i6)), 9) || left(pg_temp.as_user(uo, format('select public.pay_requests(%L)', org), 'aal1'), 9)
    || left(pg_temp.as_user(u1, format('select public.pay_requests(%L)', org)), 9) || left(pg_temp.as_user(uz, format('select public.pay_requests(%L)', org)), 9) || left(pg_temp.as_user(uz, format('select public.pay_decide(%L, 1, ''approve'', null)', i6), 'aal2'), 9) || left(pg_temp.as_user(uz, format('select public.pay_decide(%L, 1, ''approve'', null)', gen_random_uuid()), 'aal2'), 9) || left(pg_temp.as_user(uz, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'')', m1, today)), 9);
  if q = repeat('ERR:42501', 6) || repeat('ERR:P0002', 3) and not j::text like '%Cy Three%' and j::text like '%Ben Two%' then npass := npass + 1; else fails := fails || ('B6 properties: ' || coalesce((q || j)::text, '(null)')); end if;

  -- B7 Sent back needs a note, whoever asked reads it, changing it asks again. Pressing "Ask" twice asks once.
  q := left(pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''send_back'', null)', i6), 'aal2'), 9) || pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''send_back'', ''For which weeks?'')', i6), 'aal2');
  select x into j from jsonb_array_elements(pg_temp.as_user(uo, format('select public.pay_requests(%L)', org))::jsonb) x where x ->> 'id' = i6::text;
  if q = 'ERR:P0001' and j ->> 'state' = 'sent_back' and j ->> 'note' = 'For which weeks?' then npass := npass + 1; else fails := fails || ('B7 sent back: ' || coalesce((q || j)::text, '(null)')); end if;
  i2 := gen_random_uuid();
  q := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'', null, ''' || i2 || ''')', m2, today)); q2 := pg_temp.as_user(uo, format('select public.pay_ask(%L, ''bonus'', 15000, %L, ''Summer season'', null, ''' || i2 || ''')', m2, today));
  if q = q2 and q not like 'ERR%' then npass := npass + 1; else fails := fails || ('B7 once: ' || coalesce((q)::text, '(null)')); end if;

  -- B8 No amount or reason in a notice or the access log; a person sees their own agreed bonuses, not those that wait.
  q := (select string_agg(title || body, ' ') from public.notifications where organisation_id = org and kind = 'hr.pay_request');
  q2 := (select string_agg(regexp_replace(detail::text, '[0-9a-f]{8}-[0-9a-f-]{27}', '', 'g'), ' ') from private.hr_access_log where organisation_id = org);
  if q is not null and q !~ '[0-9]{3}|Summer|£' and q2 !~ '15000|25000|Summer|4321' then npass := npass + 1; else fails := fails || ('B8 no amounts: ' || coalesce((q || q2)::text, '(null)')); end if;
  perform pg_temp.as_user(uo2, format('select public.pay_decide(%L, 1, ''approve'', null)', i5), 'aal2');
  j := pg_temp.as_user(u2, format('select public.pay_my_bonuses(%L)', org), 'aal1')::jsonb;
  if jsonb_array_length(j) = 1 and j -> 0 ->> 'pence' = '4321' then npass := npass + 1; else fails := fails || ('B8 own: ' || coalesce((j)::text, '(null)')); end if;

  -- B9 After 6 years a request goes, but never an agreed bonus that was in no file.
  perform private.hr_purge_pay_runs(today + 3000, 500);
  if (select string_agg(id::text, ',') from private.pay_requests where organisation_id = org) = i5::text then npass := npass + 1; else fails := fails || ('B9 kept: ' || coalesce(((select count(*) from private.pay_requests where organisation_id = org))::text, '(null)')); end if;

  if cardinality(fails) > 0 then raise exception 'PAY REQUESTS TESTS FAILED (% passed): %', npass, array_to_string(fails, ' || '); end if;
  raise exception 'PAY REQUESTS TESTS PASSED (%/18)', npass;
end
$t$;
