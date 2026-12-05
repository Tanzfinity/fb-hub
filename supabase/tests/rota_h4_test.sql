-- F&B Hub · Stage H4 tests: department-scoped rota planning, who can be put on a
-- department's shift, training shifts kept apart in labour cost and payroll, the
-- training report, and isolation.
-- Self-rolling-back. success → "ROTA H4 TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ubr uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; bar uuid; mo uuid; mm uuid; mk uuid; mb uuid;
  s_k uuid; s_b uuid; s_n uuid; s_pub uuid; s_t uuid; s_w uuid; n int; n2 int; ok boolean; passed int := 0; rec record;
  c_o1 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date := (now() at time zone 'Europe/London')::date;
  mon date := date_trunc('week', (now() at time zone 'Europe/London'))::date;
  t0 timestamptz := ((date_trunc('week', (now() at time zone 'Europe/London'))::date + 1)::timestamp + interval '9 hours') at time zone 'Europe/London';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'h4-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ubr, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('H4 Org A', 'h4-a-' || sfx, '{restaurant}', 'Site A');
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
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('H4 Org B', 'h4-b-' || sfx, '{restaurant}', 'Site B');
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

  -- Drafts in Kitchen, Bar and property-wide, plus a published property-wide shift (inserted as the owner)
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, kitchen, mk, t0, t0 + interval '8 hours') returning id into s_k;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at)
  values (org_a, loc, bar, mb, t0, t0 + interval '8 hours') returning id into s_b;
  insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at)
  values (org_a, loc, null, t0, t0 + interval '6 hours') returning id into s_n;
  insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at)
  values (org_a, loc, null, t0 + interval '1 day', t0 + interval '1 day 6 hours') returning id into s_pub;
  update public.shifts set status = 'published' where id = s_pub;

  -- D1 A Kitchen manager sees Kitchen drafts only, plus the published property-wide rota
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.shifts where id in (s_k, s_b, s_n, s_pub);
  ok := exists (select 1 from public.shifts where id = s_k) and exists (select 1 from public.shifts where id = s_pub);
  reset role;
  if n <> 2 or not ok then raise exception 'ROTA H4 TEST FAILED: D1 Kitchen manager sees % shifts', n; end if;
  passed := passed + 1;

  -- D2 The Kitchen manager cannot add Bar or property-wide shifts, nor change or remove them
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at)
    values (org_a, loc, bar, t0 + interval '2 days', t0 + interval '2 days 4 hours');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ROTA H4 TEST FAILED: D2 Kitchen manager added a Bar shift'; end if;
  ok := false;
  begin
    insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at)
    values (org_a, loc, null, t0 + interval '2 days', t0 + interval '2 days 4 hours');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ROTA H4 TEST FAILED: D2 Kitchen manager added a property-wide shift'; end if;
  update public.shifts set notes = 'x' where id in (s_b, s_n);
  get diagnostics n = row_count;
  delete from public.shifts where id = s_b;
  get diagnostics n2 = row_count;
  n := n + n2;
  insert into public.shifts (organisation_id, location_id, department_id, starts_at, ends_at)
  values (org_a, loc, kitchen, t0 + interval '2 days', t0 + interval '2 days 4 hours');
  reset role;
  if n <> 0 then raise exception 'ROTA H4 TEST FAILED: D2 Kitchen manager changed other departments'' shifts (%)', n; end if;
  passed := passed + 1;

  -- D3 Named assignment: the Kitchen manager can put Kitchen people on an open Kitchen shift, not Bar people;
  --    the owner can cover from another department
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select id into s_w from public.shifts where department_id = kitchen and membership_id is null and organisation_id = org_a;
  ok := false;
  begin update public.shifts set membership_id = mb where id = s_w;
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ROTA H4 TEST FAILED: D3 Kitchen manager put a Bar person on a Kitchen shift'; end if;
  update public.shifts set membership_id = mk where id = s_w;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'ROTA H4 TEST FAILED: D3 Kitchen manager could not name a Kitchen person'; end if;
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  update public.shifts set membership_id = mb where id = s_w;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'ROTA H4 TEST FAILED: D3 owner could not cover from another department'; end if;
  passed := passed + 1;

  -- D4 Publishing by the Kitchen manager publishes Kitchen drafts only
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.publish_rota(org_a, loc, mon);
  reset role;
  if (select status from public.shifts where id = s_k) <> 'published'
     or (select status from public.shifts where id = s_b) <> 'draft'
     or (select status from public.shifts where id = s_n) <> 'draft' then
    raise exception 'ROTA H4 TEST FAILED: D4 publishing went beyond the Kitchen';
  end if;
  passed := passed + 1;

  -- D5 Staffing levels follow the same rule
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.staffing_requirements (organisation_id, location_id, department_id, weekday, start_time, end_time, headcount)
    values (org_a, loc, bar, 1, '09:00', '17:00', 2);
  exception when insufficient_privilege then ok := true; end;
  insert into public.staffing_requirements (organisation_id, location_id, department_id, weekday, start_time, end_time, headcount)
  values (org_a, loc, kitchen, 1, '09:00', '17:00', 2);
  reset role;
  if not ok then raise exception 'ROTA H4 TEST FAILED: D5 Kitchen manager set Bar staffing'; end if;
  passed := passed + 1;

  -- D6 A second assignment opens the second department
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, bar);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.shifts where id in (s_b, s_n);
  update public.shifts set notes = 'bar too' where id = s_b;
  reset role;
  if n <> 1 or (select notes from public.shifts where id = s_b) is distinct from 'bar too' then
    raise exception 'ROTA H4 TEST FAILED: D6 second department not opened (%)', n;
  end if;
  passed := passed + 1;

  -- D7 Training is paid at the same rate but kept apart from operational cost
  perform set_config('request.jwt.claims', c_o1, true);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org_a, mk, 'hourly', 1200, d - 60);
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, is_training)
  values (org_a, loc, kitchen, mk, t0 + interval '3 days', t0 + interval '3 days 4 hours', true) returning id into s_t;
  update public.shifts set status = 'published' where id = s_t;
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status)
  values (org_a, loc, mk, s_t, t0 + interval '3 days', t0 + interval '3 days 3 hours', 'manager', 'approved'),
         (org_a, loc, mk, s_k, t0, t0 + interval '8 hours', 'manager', 'approved');
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select sum(cost_pence) as c, sum(training_pence) as tp, sum(training_minutes) as tm into rec
  from public.labour_cost(org_a, loc, mon, mon + 6);
  reset role;
  if rec.c <> 9600 or rec.tp <> 4800 or rec.tm <> 240 then
    raise exception 'ROTA H4 TEST FAILED: D7 rota cost % training % / % min', rec.c, rec.tp, rec.tm;
  end if;
  set local role authenticated;
  select * into rec from public.payroll_export(org_a, mon, mon + 6, loc) where membership_id = mk;
  reset role;
  if rec.paid_minutes <> 660 or rec.training_minutes <> 180 or rec.gross_pence <> 13200 or rec.training_pence <> 3600 then
    raise exception 'ROTA H4 TEST FAILED: D7 payroll % % % %', rec.paid_minutes, rec.training_minutes, rec.gross_pence, rec.training_pence;
  end if;
  set local role authenticated;
  select * into rec from public.labour_cost_breakdown(org_a, mon, mon + 6) where department_id = kitchen;
  reset role;
  if rec.worked_minutes <> 480 or rec.training_minutes <> 180 or rec.training_pence <> 3600 then
    raise exception 'ROTA H4 TEST FAILED: D7 breakdown % % %', rec.worked_minutes, rec.training_minutes, rec.training_pence;
  end if;
  passed := passed + 1;

  -- D8 Training report: managers see hours for their departments, pay only with pay access (logged);
  --    staff and other organisations cannot run it
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select * into rec from public.training_report(org_a, mon, mon + 6);
  reset role;
  if rec.membership_id is distinct from mk or rec.worked_minutes <> 180 or rec.cost_pence is not null then
    raise exception 'ROTA H4 TEST FAILED: D8 manager training row % % %', rec.membership_id, rec.worked_minutes, rec.cost_pence;
  end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select * into rec from public.training_report(org_a, mon, mon + 6);
  reset role;
  if rec.cost_pence is distinct from 3600::bigint then raise exception 'ROTA H4 TEST FAILED: D8 owner cost %', rec.cost_pence; end if;
  if not exists (select 1 from private.hr_access_log where organisation_id = org_a and detail ->> 'report' = 'training') then
    raise exception 'ROTA H4 TEST FAILED: D8 training pay view not logged';
  end if;
  ok := true;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  begin perform public.training_report(org_a, mon, mon + 6); ok := false; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  begin perform public.training_report(org_a, mon, mon + 6); ok := false; exception when insufficient_privilege then null; end;
  select count(*) into n from public.shifts where organisation_id = org_a;
  reset role;
  if not ok or n <> 0 then raise exception 'ROTA H4 TEST FAILED: D8 report or shifts reached outside the team (%)', n; end if;
  passed := passed + 1;

  raise exception 'ROTA H4 TESTS PASSED (%/8)', passed;
end;
$t$;
