-- Taventra Hub · Rota R6 tests: regular schedules (who sees and changes them)
-- and timesheets created from published shifts (preview, no overwriting,
-- only for people the caller manages time for, isolation).
-- Self-rolling-back. success → "ROTA REGULAR TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; mm uuid; mk uuid; mb uuid;
  s1 uuid; s2 uuid; s3 uuid; rs uuid; n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  -- Last week (shifts in it have finished)
  mon date := (date_trunc('week', (now() at time zone 'Europe/London'))::date - 7);
  t0 timestamptz := ((date_trunc('week', (now() at time zone 'Europe/London'))::date - 6)::timestamp + interval '9 hours') at time zone 'Europe/London';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rr-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ub, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Regular A', 'rr-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Regular B', 'rr-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member'), (ub, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mb from public.memberships where organisation_id = org_a and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen), (org_a, mk, loc, kitchen), (org_a, mb, loc, kitchen);

  -- G1 A rota manager adds a regular shift for someone they plan for
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.rota_regular_shifts (organisation_id, location_id, membership_id, department_id, weekday,
    start_time, end_time, every_weeks, anchor_week)
  values (org_a, loc, mk, kitchen, 2, '09:00', '17:00', 2, mon) returning id into rs;
  reset role;
  if (select created_by from public.rota_regular_shifts where id = rs) <> um then
    raise exception 'ROTA REGULAR TEST FAILED: G1 regular shift not recorded';
  end if;
  passed := passed + 1;

  -- G2 The person sees their own regular shifts; a colleague sees none and cannot add any
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.rota_regular_shifts;
  reset role;
  if n <> 1 then raise exception 'ROTA REGULAR TEST FAILED: G2 person sees % own regular shifts', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select count(*) into n from public.rota_regular_shifts;
  ok := false;
  begin insert into public.rota_regular_shifts (organisation_id, location_id, membership_id, weekday, start_time, end_time, anchor_week)
        values (org_a, loc, mb, 1, '09:00', '12:00', mon);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'ROTA REGULAR TEST FAILED: G2 colleague saw (%) or added regular shifts', n; end if;
  passed := passed + 1;

  -- G3 Regular shifts cannot be changed in place (remove and add again)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.rota_regular_shifts set start_time = '10:00' where id = rs;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA REGULAR TEST FAILED: G3 regular shift changed in place'; end if;
  passed := passed + 1;

  -- Published shifts last week: s1 and s2 for the cook, s3 for the other person
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes)
  values (org_a, loc, kitchen, mk, t0, t0 + interval '8 hours', 30) returning id into s1;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, t0 + interval '1 day', t0 + interval '1 day 6 hours') returning id into s2;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mb, t0 + interval '2 days', t0 + interval '2 days 6 hours') returning id into s3;
  perform public.publish_rota(org_a, loc, mon);
  -- The cook already recorded time overlapping s2
  perform public.add_time_entry(mk, loc, t0 + interval '1 day', t0 + interval '1 day 5 hours', 0, 'Clocked on paper');
  reset role;

  -- G4 The preview shows what would be created and what is skipped
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) filter (where state = 'create') * 10 + count(*) filter (where state = 'overlap')
    into n from public.rota_timesheet_candidates(loc, mon);
  reset role;
  if n <> 21 then raise exception 'ROTA REGULAR TEST FAILED: G4 preview gave % (expected 2 to create, 1 overlap)', n; end if;
  passed := passed + 1;

  -- G5 Creating only makes the chosen, qualifying timesheets, linked to the shift with its break
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  n := public.create_timesheets_from_shifts(loc, mon, array[s1, s2]);
  reset role;
  if n <> 1
     or (select count(*) from public.time_entries where shift_id = s1 and status = 'completed'
         and break_minutes_override = 30 and clock_in_at = t0) <> 1
     or exists (select 1 from public.time_entries where shift_id in (s2, s3))
     or (select clock_out_at from public.time_entries where membership_id = mk and shift_id is null) <> t0 + interval '1 day 5 hours' then
    raise exception 'ROTA REGULAR TEST FAILED: G5 created % or changed recorded time', n;
  end if;
  passed := passed + 1;

  -- G6 Running it again creates nothing more
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  n := public.create_timesheets_from_shifts(loc, mon, array[s1, s2]);
  reset role;
  if n <> 0 or (select count(*) from public.time_entries where shift_id = s1) <> 1 then
    raise exception 'ROTA REGULAR TEST FAILED: G6 created a second timesheet';
  end if;
  passed := passed + 1;

  -- G7 Without time.manage (team member, other organisation) nothing is shown or created
  ok := false;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  begin perform public.rota_timesheet_candidates(loc, mon); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA REGULAR TEST FAILED: G7 team member previewed timesheets'; end if;
  ok := false;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  begin perform public.create_timesheets_from_shifts(loc, mon, array[s3]); exception when insufficient_privilege then ok := true; end;
  select count(*) into n from public.rota_regular_shifts where organisation_id = org_a;
  reset role;
  if not ok or n <> 0 or exists (select 1 from public.time_entries where shift_id = s3) then
    raise exception 'ROTA REGULAR TEST FAILED: G7 another organisation reached timesheets or regular shifts';
  end if;
  if has_table_privilege('anon', 'public.rota_regular_shifts', 'select')
     or has_function_privilege('anon', 'public.create_timesheets_from_shifts(uuid, date, uuid[])', 'execute') then
    raise exception 'ROTA REGULAR TEST FAILED: G7 anon access';
  end if;
  passed := passed + 1;

  -- G8 Removing a person removes their regular shifts
  delete from public.memberships where id = mk;
  if exists (select 1 from public.rota_regular_shifts where id = rs) then
    raise exception 'ROTA REGULAR TEST FAILED: G8 regular shifts left after removing the person';
  end if;
  passed := passed + 1;

  raise exception 'ROTA REGULAR TESTS PASSED (%/8)', passed;
end;
$t$;
