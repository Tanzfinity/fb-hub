-- Taventra Hub · Saving a rota week as a template (save_rota_template): all or nothing, same rights as before
-- Self-rolling-back. success → "ROTA TEMPLATE SAVE TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ubr uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; bar uuid; mo uuid; mm uuid; mk uuid; mb uuid;
  n int; ok boolean; passed int := 0;
  c_o1 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  -- The week the clocks go forward (Sunday 28/03/2027), so times must be read in London
  mon constant date := date '2027-03-22';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ts-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ubr, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('TS Org A', 'ts-a-' || sfx, '{restaurant}', 'Site A');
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
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('TS Org B', 'ts-b-' || sfx, '{restaurant}', 'Site B');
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
  perform set_config('request.jwt.claims', c_o1, true);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality m(m, i)
  order by i
  on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into bar;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member'), (ubr, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mo from public.memberships where organisation_id = org_a and user_id = uo;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mb from public.memberships where organisation_id = org_a and user_id = ubr;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, kitchen), (org_a, mk, loc, kitchen), (org_a, mb, loc, bar);

  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, break_minutes, break_start, role_label, notes, is_training)
  values
    (org_a, loc, kitchen, mk, (mon + time '09:00') at time zone 'Europe/London', (mon + time '17:00') at time zone 'Europe/London', 30, '12:00', 'Grill', 'Bring apron', true),
    -- Late Sunday, after the clocks change, finishing on Monday
    (org_a, loc, bar, null, (mon + 6 + time '18:00') at time zone 'Europe/London', (mon + 7 + time '02:00') at time zone 'Europe/London', 0, null, null, null, false),
    -- The next week starts here: never part of this template
    (org_a, loc, kitchen, mk, (mon + 7 + time '00:00') at time zone 'Europe/London', (mon + 7 + time '08:00') at time zone 'Europe/London', 0, null, null, null, false);
  -- A published shift for the whole property: a department manager sees it but does not plan it
  insert into public.shifts (organisation_id, location_id, starts_at, ends_at)
  values (org_a, loc, (mon + 2 + time '10:00') at time zone 'Europe/London', (mon + 2 + time '16:00') at time zone 'Europe/London');
  update public.shifts set status = 'published' where organisation_id = org_a and department_id is null;

  -- R1 The owner saves the week: every shift, at its London weekday and clock times
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  n := public.save_rota_template(org_a, loc, mon, 'Spring week');
  reset role;
  if n <> 3 then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R1 % shifts saved', n; end if;
  select count(*) into n from public.rota_template_shifts s join public.rota_templates t on t.id = s.template_id
  where t.organisation_id = org_a and t.location_id = loc and t.name = 'Spring week' and t.created_by = uo
    and ((s.weekday = 1 and s.start_time = '09:00' and s.end_time = '17:00' and s.break_minutes = 30 and s.break_start = '12:00'
          and s.membership_id = mk and s.department_id = kitchen and s.role_label = 'Grill' and s.notes = 'Bring apron' and s.is_training)
      or (s.weekday = 7 and s.start_time = '18:00' and s.end_time = '02:00' and s.membership_id is null and s.department_id = bar and not s.is_training)
      or (s.weekday = 3 and s.start_time = '10:00' and s.end_time = '16:00' and s.department_id is null));
  if n <> 3 then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R1 % shifts copied correctly', n; end if;
  passed := passed + 1;

  -- R2 One shift refused: nothing at all is kept (it used to leave an empty template)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.shifts where organisation_id = org_a and starts_at < (mon + 7)::timestamp at time zone 'Europe/London';
  ok := false;
  begin perform public.save_rota_template(org_a, loc, mon, 'Half saved');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 2 then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R2 fixture: the Kitchen manager sees % shifts', n; end if;
  if not ok then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R2 the Kitchen manager saved a property-wide shift'; end if;
  if exists (select 1 from public.rota_templates where organisation_id = org_a and name = 'Half saved') then
    raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R2 a half-saved template was left';
  end if;
  passed := passed + 1;

  -- R3 A department manager still saves a week that holds only shifts they plan
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := public.save_rota_template(org_a, loc, mon + 7, 'Kitchen week');
  reset role;
  if n <> 1 then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R3 % shifts saved', n; end if;
  passed := passed + 1;

  -- R4 An empty week saves nothing and returns 0
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  n := public.save_rota_template(org_a, loc, mon + 70, 'Empty week');
  reset role;
  if n <> 0 or exists (select 1 from public.rota_templates where organisation_id = org_a and name = 'Empty week') then
    raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R4 an empty template was saved';
  end if;
  passed := passed + 1;

  -- R5 Staff, another business and visitors who are not signed in cannot save one
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.save_rota_template(org_a, loc, mon, 'Staff');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R5 staff saved a template'; end if;
  perform set_config('request.jwt.claims', c_b2, true);
  n := public.save_rota_template(org_a, loc, mon, 'Other business');
  if n <> 0 then reset role; raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R5 another business copied % shifts', n; end if;
  n := public.save_rota_template(org_b, loc, mon, 'Other business');
  reset role;
  if n <> 0 or exists (select 1 from public.rota_templates where name in ('Staff', 'Other business') and organisation_id in (org_a, org_b)) then
    raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R5 a template crossed businesses';
  end if;
  set local role anon;
  ok := false;
  begin perform public.save_rota_template(org_a, loc, mon, 'Visitor');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R5 a visitor could call it'; end if;
  passed := passed + 1;

  -- R6 The app that is live while the migration runs still saves with two inserts
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  insert into public.rota_templates (organisation_id, location_id, name) values (org_a, loc, 'Old app');
  insert into public.rota_template_shifts (organisation_id, template_id, weekday, start_time, end_time)
  select org_a, id, 1, '09:00', '17:00' from public.rota_templates where organisation_id = org_a and name = 'Old app';
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'ROTA TEMPLATE SAVE TEST FAILED: R6 the direct inserts stopped working'; end if;
  passed := passed + 1;

  raise exception 'ROTA TEMPLATE SAVE TESTS PASSED (%/6; all changes rolled back)', passed;
end $t$;
