-- F&B Hub · Stage E reports security and correctness tests
-- Self-rolling-back. success → "REPORTS TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); udk uuid := gen_random_uuid(); ukm uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; dk uuid; db uuid; tpl uuid; ver uuid; run uuid;
  today date; r jsonb; n int; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_dk text := json_build_object('sub', udk, 'role', 'authenticated')::text;
  c_km text := json_build_object('sub', ukm, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         're-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, udk, ukm, ub]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  -- R1 New workspaces get Reports switched on; the owner can run a report
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('RE Org A', 're-a-' || sfx, '{restaurant}', 'Site A1');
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
  set local role authenticated;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into db;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'tasks') on conflict do nothing;
  today := private.org_today(org_a);
  r := public.report_operations(org_a, today - 6, today);
  if r is null or (r -> 'checklists' ->> 'due')::int <> 0 then raise exception 'REPORTS TEST FAILED: R1 %', r; end if;
  passed := passed + 1;

  -- R2 Checklist figures: one daily checklist due today, completed
  tpl := public.save_checklist_template(org_a, null, loc, 'Opening checks', null, 'opening', 'daily',
    '{1,2,3,4,5,6,7}', null, '[{"kind":"temperature","label":"Fridge","min":"0","max":"5","unit":"°C"}]'::jsonb);
  select current_version_id into ver from public.checklist_templates where id = tpl;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc, tpl, ver, today) returning id into run;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number)
  select gen_random_uuid(), org_a, run, id, 9 from public.checklist_items where version_id = ver;
  update public.checklist_runs set status = 'completed' where id = run;
  r := public.report_operations(org_a, today - 6, today);
  if (r -> 'checklists' ->> 'due')::int <> 1 or (r -> 'checklists' ->> 'completed')::int <> 1
     or (r -> 'temperatures' ->> 'out_of_range')::int <> 1
     or (r -> 'corrective_actions' ->> 'opened')::int <> 1 then
    raise exception 'REPORTS TEST FAILED: R2 %', r; end if;
  passed := passed + 1;

  -- Fixture: a Kitchen department manager and a team member
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r2.id from (values (udk, 'department_manager'), (ukm, 'team_member')) x(u, k)
  join public.roles r2 on r2.organisation_id = org_a and r2.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, x.d from (values (udk, dk), (ukm, dk)) x(u, d)
  join public.memberships m on m.organisation_id = org_a and m.user_id = x.u;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title)
  values (org_a, loc, dk, 'maintenance', 'high', 'Oven door'), (org_a, loc, db, 'stock', 'low', 'Tonic');

  -- R3 Team members cannot run reports
  reset role;
  perform set_config('request.jwt.claims', c_km, true);
  set local role authenticated;
  ok := false;
  begin perform public.report_operations(org_a, today - 6, today);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'REPORTS TEST FAILED: R3 team member ran a report'; end if;
  passed := passed + 1;

  -- R4 Department managers only count their department's records
  reset role;
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  r := public.report_operations(org_a, today - 6, today);
  if (r -> 'issues' ->> 'reported')::int <> 1 or (r -> 'issues' -> 'by_kind' ->> 'maintenance')::int <> 1 then
    raise exception 'REPORTS TEST FAILED: R4 %', r -> 'issues'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  r := public.report_operations(org_a, today - 6, today);
  if (r -> 'issues' ->> 'reported')::int <> 2 then raise exception 'REPORTS TEST FAILED: R4 owner %', r -> 'issues'; end if;
  passed := passed + 1;

  -- R5 Periods are validated and start no earlier than the business did
  -- (since 20261202133701: up to ten years, never before the business started)
  ok := false;
  begin perform public.report_operations(org_a, today - 4000, today);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'REPORTS TEST FAILED: R5 over-long period accepted'; end if;
  r := public.report_operations(org_a, today - 365, today);
  if (r ->> 'from')::date <> today or (r ->> 'since')::date <> today then
    raise exception 'REPORTS TEST FAILED: R5 period not clamped to the start date (%)', r ->> 'from'; end if;
  passed := passed + 1;

  -- R6 Switching Reports off blocks reports
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'reporting';
  ok := false;
  begin perform public.report_operations(org_a, today - 6, today);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'REPORTS TEST FAILED: R6 report with module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'reporting';
  passed := passed + 1;

  -- R7 Another organisation cannot report on this one
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('RE Org B', 're-b-' || sfx, '{restaurant}', 'Site B1');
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
  set local role authenticated;
  ok := false;
  begin perform public.report_operations(org_a, today - 6, today);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'REPORTS TEST FAILED: R7 outsider ran a report'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'REPORTS TESTS PASSED: % of 7 checks (all changes rolled back)', passed;
end $t$;
