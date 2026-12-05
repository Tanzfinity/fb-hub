-- F&B Hub · Redesign Stage D security tests: role templates and department-level access
--
-- Self-contained and self-rolling-back (the final statement always raises).
--   success → "STAGE D TESTS PASSED"   failure → "STAGE D TEST FAILED: …"
-- Run against a development database only.

do $tests$
declare
  ua uuid := gen_random_uuid();  -- owner
  udk uuid := gen_random_uuid(); -- department manager, Kitchen
  udu uuid := gen_random_uuid(); -- duty manager, assigned to Kitchen (sees every department)
  usp uuid := gen_random_uuid(); -- supervisor, whole property (no department)
  ukm uuid := gen_random_uuid(); -- team member, Kitchen
  ubm uuid := gen_random_uuid(); -- team member, Bar
  ub uuid := gen_random_uuid();  -- owner of another organisation
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; dk uuid; db uuid; dother uuid;
  m_ukm uuid; m_ubm uuid;
  inc_k uuid; inc_b uuid; t_b uuid; t_none uuid; h_b uuid;
  n int; ok boolean;
  passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_dk text := json_build_object('sub', udk, 'role', 'authenticated')::text;
  c_du text := json_build_object('sub', udu, 'role', 'authenticated')::text;
  c_sp text := json_build_object('sub', usp, 'role', 'authenticated')::text;
  c_km text := json_build_object('sub', ukm, 'role', 'authenticated')::text;
  c_bm text := json_build_object('sub', ubm, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sd-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, udk, udu, usp, ukm, ubm, ub]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  -- Q1 New workspaces get the new role templates; owners see every department
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SD Org A', 'sd-a-' || sfx, '{hotel}', 'Site A1');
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
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into db;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc2, 'Kitchen', 'kitchen') returning id into dother;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'staff'), (org_a, 'tasks')
  on conflict do nothing;
  select count(*) into n from public.roles
  where organisation_id = org_a and key in ('general_manager', 'department_manager', 'duty_manager');
  if n <> 3 then raise exception 'STAGE D TEST FAILED: Q1 % new roles', n; end if;
  if not private.can_access_department(org_a, loc, db) then
    raise exception 'STAGE D TEST FAILED: Q1 owner cannot see a department'; end if;
  passed := passed + 1;

  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r2.id
  from (values (udk, 'department_manager'), (udu, 'duty_manager'), (usp, 'supervisor'),
               (ukm, 'team_member'), (ubm, 'team_member')) x(u, k)
  join public.roles r2 on r2.organisation_id = org_a and r2.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, x.d
  from (values (udk, dk), (udu, dk), (usp, null::uuid), (ukm, dk), (ubm, db)) x(u, d)
  join public.memberships m on m.organisation_id = org_a and m.user_id = x.u;
  select id into m_ukm from public.memberships where organisation_id = org_a and user_id = ukm;
  select id into m_ubm from public.memberships where organisation_id = org_a and user_id = ubm;

  -- Q2 Team members report issues in their own departments
  perform set_config('request.jwt.claims', c_km, true);
  set local role authenticated;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, title)
  values (org_a, loc, dk, 'maintenance', 'Oven door loose') returning id into inc_k;
  reset role;
  perform set_config('request.jwt.claims', c_bm, true);
  set local role authenticated;
  insert into public.incident_reports (organisation_id, location_id, department_id, kind, title)
  values (org_a, loc, db, 'stock', 'Out of tonic') returning id into inc_b;
  insert into public.handovers (organisation_id, location_id, department_id, shift_label, notes)
  values (org_a, loc, db, 'Bar close', 'Quiet night') returning id into h_b;
  reset role;

  -- Q3 The Kitchen department manager sees Kitchen issues but not Bar ones
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  select count(*) into n from public.incident_reports where id = inc_k;
  if n <> 1 then raise exception 'STAGE D TEST FAILED: Q3 dept manager cannot see own department issue'; end if;
  select count(*) into n from public.incident_reports where id = inc_b;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q3 dept manager sees another department''s issue'; end if;
  update public.incident_reports set status = 'resolved' where id = inc_b;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q3 dept manager resolved another department''s issue'; end if;
  passed := passed + 2; -- Q2 and Q3

  -- Q4 The duty manager (every department) and whole-property supervisor see both
  reset role;
  perform set_config('request.jwt.claims', c_du, true);
  set local role authenticated;
  select count(*) into n from public.incident_reports where id in (inc_k, inc_b);
  if n <> 2 then raise exception 'STAGE D TEST FAILED: Q4 duty manager sees % issues', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_sp, true);
  set local role authenticated;
  select count(*) into n from public.incident_reports where id in (inc_k, inc_b);
  if n <> 2 then raise exception 'STAGE D TEST FAILED: Q4 supervisor sees % issues (existing access changed)', n; end if;
  passed := passed + 1;

  -- Q5 Notifications follow the same rule
  reset role;
  select count(*) into n from public.notifications
  where organisation_id = org_a and kind like 'incident.reported%' and link like '%' || inc_b::text
    and recipient_id = udk;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q5 dept manager notified about another department'; end if;
  select count(*) into n from public.notifications
  where organisation_id = org_a and kind like 'incident.reported%' and link like '%' || inc_b::text
    and recipient_id in (ua, udu, usp);
  if n <> 3 then raise exception 'STAGE D TEST FAILED: Q5 % expected managers notified', n; end if;
  select count(*) into n from public.notifications
  where organisation_id = org_a and kind = 'handover.submitted' and recipient_id = udk;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q5 dept manager notified of Bar handover'; end if;
  passed := passed + 1;

  -- Q6 Handovers from another department are hidden and cannot be acknowledged
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  select count(*) into n from public.handovers where id = h_b;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q6 dept manager sees Bar handover'; end if;
  update public.handovers set acknowledged_at = now() where id = h_b;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q6 dept manager acknowledged Bar handover'; end if;
  passed := passed + 1;

  -- Q7 Tasks: department managers work within their department, plus property-wide tasks
  insert into public.tasks (organisation_id, location_id, department_id, title) values (org_a, loc, dk, 'Descale combi oven');
  ok := false;
  begin
    insert into public.tasks (organisation_id, location_id, department_id, title) values (org_a, loc, db, 'Restock bar');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE D TEST FAILED: Q7 dept manager created a Bar task'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, department_id, title) values (org_a, loc, db, 'Bar deep clean') returning id into t_b;
  insert into public.tasks (organisation_id, location_id, title) values (org_a, loc, 'Fire drill') returning id into t_none;
  reset role;
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  select count(*) into n from public.tasks where id = t_b;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q7 dept manager sees Bar task'; end if;
  select count(*) into n from public.tasks where id = t_none;
  if n <> 1 then raise exception 'STAGE D TEST FAILED: Q7 dept manager cannot see property-wide task'; end if;
  ok := false;
  begin
    update public.tasks set department_id = db where id = t_none;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE D TEST FAILED: Q7 dept manager moved a task into the Bar'; end if;
  passed := passed + 1;

  -- Q8 A task's department must be at the task's property
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.tasks (organisation_id, location_id, department_id, title) values (org_a, loc, dother, 'Wrong site');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'STAGE D TEST FAILED: Q8 department from another property accepted'; end if;
  passed := passed + 1;

  -- Q9 Team records: department managers see their department's people only
  insert into public.staff_profiles (membership_id, organisation_id, job_title)
  values (m_ukm, org_a, 'Commis chef'), (m_ubm, org_a, 'Bartender');
  reset role;
  perform set_config('request.jwt.claims', c_dk, true);
  set local role authenticated;
  select count(*) into n from public.staff_profiles where membership_id = m_ukm;
  if n <> 1 then raise exception 'STAGE D TEST FAILED: Q9 dept manager cannot see own department'; end if;
  select count(*) into n from public.staff_profiles where membership_id = m_ubm;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q9 dept manager sees Bar staff'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_sp, true);
  set local role authenticated;
  select count(*) into n from public.staff_profiles where membership_id in (m_ukm, m_ubm);
  if n <> 2 then raise exception 'STAGE D TEST FAILED: Q9 supervisor sees % profiles', n; end if;
  passed := passed + 1;

  -- Q10 Another organisation sees none of it
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SD Org B', 'sd-b-' || sfx, '{hotel}', 'Site B1');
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
  select (select count(*) from public.incident_reports where organisation_id = org_a)
       + (select count(*) from public.tasks where organisation_id = org_a)
       + (select count(*) from public.handovers where organisation_id = org_a)
       + (select count(*) from public.staff_profiles where organisation_id = org_a)
    into n;
  if n <> 0 then raise exception 'STAGE D TEST FAILED: Q10 B sees % rows of A', n; end if;
  if private.can_access_department(org_a, loc, dk) then
    raise exception 'STAGE D TEST FAILED: Q10 outsider passes the department check'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'STAGE D TESTS PASSED: % of 10 checks (all changes rolled back)', passed;
end;
$tests$;
