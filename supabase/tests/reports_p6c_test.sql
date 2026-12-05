-- Taventra Hub · Phase 6C report tests: labour against budget and forecast, and the
-- food safety summary. Who may run them, figures limited to what the person can see,
-- budgets spread pro rata, today's unfinished work not counted, module gating and
-- isolation between organisations.
-- Self-rolling-back. success → "REPORTS 6C TESTS PASSED". Development database only.
do $t$
declare
  -- um: Manager at site A1 only; uk: team member; ux: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mk uuid; fridge uuid; l1 uuid; l2 uuid; ca uuid;
  wk date; r jsonb; a jsonb; b jsonb; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'r6-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('R6 Org A', 'r6-a-' || sfx, '{restaurant}', 'Site A1');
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
  select id into org_b from public.create_organisation('R6 Org B', 'r6-b-' || sfx, '{restaurant}', 'Site B1');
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
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['staff', 'rota', 'food_safety']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r2.id from (values (um, 'manager'), (uk, 'team_member')) x(u, k)
  join public.roles r2 on r2.organisation_id = org_a and r2.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mk, loc);

  -- Last full week (Monday to Sunday), so nothing falls on today.
  wk := date_trunc('week', private.org_today(org_a))::date - 7;
  update public.organisations set created_at = (wk - 30)::timestamp at time zone 'Europe/London' where id = org_a;

  -- Site A1: a 7½ h shift, a 2 h open shift and a 4 h training shift; Site A2: an 8 h open shift.
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes,
                             is_training, status, published_at, created_by)
  values
    (org_a, loc, mm, ((wk + 1)::timestamp + interval '9 hours') at time zone 'Europe/London',
     ((wk + 1)::timestamp + interval '17 hours') at time zone 'Europe/London', 30, false, 'published', now(), uo),
    (org_a, loc, null, ((wk + 1)::timestamp + interval '18 hours') at time zone 'Europe/London',
     ((wk + 1)::timestamp + interval '20 hours') at time zone 'Europe/London', 0, false, 'published', now(), uo),
    (org_a, loc, mk, ((wk + 2)::timestamp + interval '9 hours') at time zone 'Europe/London',
     ((wk + 2)::timestamp + interval '13 hours') at time zone 'Europe/London', 0, true, 'published', now(), uo),
    (org_a, loc2, null, ((wk + 3)::timestamp + interval '9 hours') at time zone 'Europe/London',
     ((wk + 3)::timestamp + interval '17 hours') at time zone 'Europe/London', 0, false, 'published', now(), uo);
  -- New shifts always start as drafts; publish them.
  update public.shifts set status = 'published', published_at = now() where organisation_id = org_a;
  insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget, cost_budget_pence)
  values (org_a, loc, wk, 70, 84000), (org_a, loc2, wk, 35, null);
  insert into public.rota_forecasts (organisation_id, location_id, day, covers, sales_pence)
  values (org_a, loc, wk + 1, 50, 100000), (org_a, loc2, wk + 3, 20, 40000);

  -- Equipment added before the week; readings on two days of it, one out of range.
  insert into public.fs_equipment (organisation_id, location_id, name, kind, max_c, created_at)
  values (org_a, loc, 'Fridge 1', 'fridge', 5, (wk - 10)::timestamp at time zone 'Europe/London') returning id into fridge;
  perform set_config('request.jwt.claims', c_m, true);
  -- Readings are taken now, then moved back into last week (as the demo builder does).
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c) values (org_a, fridge, 3)
  returning id into l1;
  insert into public.fs_temperature_logs (organisation_id, equipment_id, reading_c, action_taken)
  values (org_a, fridge, 9, 'Moved stock') returning id, corrective_action_id into l2, ca;
  update public.fs_temperature_logs set recorded_at = ((wk + 1)::timestamp + interval '8 hours') at time zone 'Europe/London' where id = l1;
  update public.fs_temperature_logs set recorded_at = ((wk + 2)::timestamp + interval '8 hours') at time zone 'Europe/London' where id = l2;
  update public.corrective_actions set created_at = ((wk + 2)::timestamp + interval '8 hours') at time zone 'Europe/London' where id = ca;

  -- P1 The owner sees rota hours, open and training shifts, budget and forecast per property
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r := public.report_labour(org_a, wk, wk + 6);
  reset role;
  select x into a from jsonb_array_elements(r) x where x ->> 'location_id' = loc::text;
  select x into b from jsonb_array_elements(r) x where x ->> 'location_id' = loc2::text;
  if (a ->> 'planned_minutes')::int <> 570 or (a ->> 'training_minutes')::int <> 240
     or (a ->> 'open_shifts')::int <> 1 or (a ->> 'budget_hours')::numeric <> 70
     or (a ->> 'budget_cost_pence')::int <> 84000 or (a ->> 'forecast_sales_pence')::int <> 100000
     or (a ->> 'forecast_covers')::int <> 50 or (a ->> 'forecast_days')::int <> 1
     or jsonb_typeof(a -> 'worked_minutes') <> 'null'
     or (b ->> 'planned_minutes')::int <> 480 or (b ->> 'budget_hours')::numeric <> 35 then
    raise exception 'REPORTS 6C TEST FAILED: P1 %', r;
  end if;
  passed := passed + 1;

  -- P2 A weekly budget counts only the days of it inside the period
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r := public.report_labour(org_a, wk, wk + 2, loc);
  reset role;
  if jsonb_array_length(r) <> 1 or (r -> 0 ->> 'budget_hours')::numeric <> 30
     or (r -> 0 ->> 'budget_cost_pence')::int <> 36000 then
    raise exception 'REPORTS 6C TEST FAILED: P2 %', r;
  end if;
  passed := passed + 1;

  -- P3 A manager at Site A1 only sees nothing planned, budgeted or forecast for Site A2
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r := public.report_labour(org_a, wk, wk + 6);
  reset role;
  select x into a from jsonb_array_elements(r) x where x ->> 'location_id' = loc::text;
  select x into b from jsonb_array_elements(r) x where x ->> 'location_id' = loc2::text;
  if (a ->> 'planned_minutes')::int <> 570 or (a ->> 'budget_hours')::numeric <> 70
     or (b is not null and ((b ->> 'planned_minutes')::int <> 0 or jsonb_typeof(b -> 'budget_hours') <> 'null'
                            or jsonb_typeof(b -> 'forecast_sales_pence') <> 'null')) then
    raise exception 'REPORTS 6C TEST FAILED: P3 manager sees another property (%)', b;
  end if;
  passed := passed + 1;

  -- P4 Food safety: readings, out of range, equipment-days logged for a past week
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r := public.report_food_safety(org_a, wk, wk + 6, loc);
  reset role;
  if (r -> 0 ->> 'readings')::int <> 2 or (r -> 0 ->> 'out_of_range')::int <> 1
     or (r -> 0 ->> 'equipment_days')::int <> 7 or (r -> 0 ->> 'equipment_days_logged')::int <> 2
     or (r -> 0 ->> 'actions_opened')::int <> 1 then
    raise exception 'REPORTS 6C TEST FAILED: P4 %', r;
  end if;
  passed := passed + 1;

  -- P5 Today does not count against equipment checks until a reading is taken
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r := public.report_food_safety(org_a, private.org_today(org_a), private.org_today(org_a), loc);
  reset role;
  if (r -> 0 ->> 'equipment_days')::int <> 0 or (r -> 0 ->> 'equipment_days_logged')::int <> 0 then
    raise exception 'REPORTS 6C TEST FAILED: P5 today marked down (%)', r;
  end if;
  passed := passed + 1;

  -- P6 Team members cannot run either report; periods are validated
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.report_labour(org_a, wk, wk + 6);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'REPORTS 6C TEST FAILED: P6 team member ran the labour report'; end if;
  ok := false;
  begin perform public.report_food_safety(org_a, wk, wk + 6);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'REPORTS 6C TEST FAILED: P6 team member ran the food safety report'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.report_labour(org_a, wk - 4000, wk);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'REPORTS 6C TEST FAILED: P6 over-long period accepted'; end if;
  passed := passed + 1;

  -- P7 With Food safety off the summary is empty; with Reports off both are refused
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'food_safety';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r := public.report_food_safety(org_a, wk, wk + 6);
  reset role;
  if r <> '[]'::jsonb then raise exception 'REPORTS 6C TEST FAILED: P7 food safety data with the module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'food_safety';
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'reporting';
  set local role authenticated;
  ok := false;
  begin perform public.report_labour(org_a, wk, wk + 6);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'REPORTS 6C TEST FAILED: P7 labour report with Reports off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'reporting';
  passed := passed + 1;

  -- P8 Another organisation cannot run them; nothing for anon
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin perform public.report_labour(org_a, wk, wk + 6);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'REPORTS 6C TEST FAILED: P8 outsider ran the labour report'; end if;
  ok := false;
  begin perform public.report_food_safety(org_a, wk, wk + 6);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok
     or has_function_privilege('anon', 'public.report_labour(uuid, date, date, uuid)', 'execute')
     or has_function_privilege('anon', 'public.report_food_safety(uuid, date, date, uuid)', 'execute') then
    raise exception 'REPORTS 6C TEST FAILED: P8 cross-organisation or anon access';
  end if;
  passed := passed + 1;

  raise exception 'REPORTS 6C TESTS PASSED: % of 8 checks (all changes rolled back)', passed;
end $t$;
