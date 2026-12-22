-- Taventra Hub · Performance summary tests (roadmap idea-10): one row per site the caller can
-- reach, with takings, labour cost, sickness, waste, complaints and checks due/missed for a date
-- range. Each figure is null when the caller's modules or permissions do not allow it; pay
-- figures need pay.manage and two-step sign-in. Nothing is stored.
-- Fixed dates: Monday 01/06/2026 to Wednesday 03/06/2026 (British Summer Time).
-- Self-rolling-back. success → "PERFORMANCE SUMMARY TESTS PASSED (15/15)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; t_sick uuid; item1 uuid; item2 uuid;
  tpl uuid; ver uuid; dep1 uuid; dep2 uuid; ms uuid; mc uuid; mg uuid; mt uuid;
  passed int := 0; r record; n int; v bigint;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_o1 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_g2 text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_t2 text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_x2 text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text;
  d1 date := date '2026-06-01';
  d3 date := date '2026-06-03';
begin
  -- P1 The function exists; signed-in users can call it, anonymous visitors cannot
  if to_regprocedure('public.performance_summary(uuid, date, date)') is null then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P1 public.performance_summary(uuid, date, date) does not exist';
  end if;
  if has_function_privilege('anon', 'public.performance_summary(uuid, date, date)', 'execute')
     or not has_function_privilege('authenticated', 'public.performance_summary(uuid, date, date)', 'execute') then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P1 wrong grants';
  end if;
  passed := passed + 1;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ps-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ut, ux, us, uc]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Perf A', 'ps-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_x2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Perf B', 'ps-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o
  cross join unnest(array['staff', 'rota', 'time_attendance', 'hr_pay', 'reporting', 'stock', 'incidents',
                          'daily_operations']) with ordinality x(k, i)
  order by i on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  update public.locations set created_at = timestamptz '2026-01-01 00:00Z' where organisation_id = org_a;
  select id into t_sick from public.leave_types where organisation_id = org_a and system_key = 'sick';

  -- People: G general manager at Site A only, T team member, S salaried (sick), C hourly (worked)
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, ro.id from (values (ug, 'general_manager'), (ut, 'team_member'), (us, 'team_member'),
                                       (uc, 'team_member')) x(u, k)
  join public.roles ro on ro.organisation_id = org_a and ro.key = x.k;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mc from public.memberships where organisation_id = org_a and user_id = uc;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  values (org_a, mg, loc, true), (org_a, mt, loc, true), (org_a, ms, loc2, true), (org_a, mc, loc, true);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org_a, ms, 'salary', 3120000, date '2025-01-01'), (org_a, mc, 'hourly', 1200, date '2025-01-01');

  -- Takings at Site A on 01/06: food & drink typed and from the till (till wins), rooms typed
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  values (org_a, loc, d1, 'food_drink', 'manual', 5000), (org_a, loc, d1, 'food_drink', 'square', 6000),
         (org_a, loc, d1, 'rooms', 'manual', 7000), (org_a, loc2, d1, 'food_drink', 'manual', 1000);
  -- Worked time: C, 4 hours at Site A on 01/06
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  values (org_a, loc, mc, timestamptz '2026-06-01 08:00Z', timestamptz '2026-06-01 12:00Z', 'manager', 'approved');
  -- Sickness: S off sick 01/06–03/06; T on holiday 01/06 (not sickness, not counted)
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_sick, d1, d3);
  perform public.record_leave(org_a, mt, (select id from public.leave_types where organisation_id = org_a
    and system_key is distinct from 'sick' and uses_allowance order by sort_order limit 1), d1, d1);
  reset role;
  -- Waste at Site A: 2 × 150p on 01/06; 1 with no cost on 02/06; 23:30 UTC on 02/06 is 03/06 in BST;
  -- 23:30 UTC on 03/06 is 04/06 and outside the range
  insert into public.st_items (organisation_id, location_id, name) values (org_a, loc, 'Salmon') returning id into item1;
  insert into public.st_items (organisation_id, location_id, name) values (org_a, loc, 'Bread') returning id into item2;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after, unit_cost_pence, occurred_at)
  values (org_a, loc, item1, 'waste', -2, 0, 150, timestamptz '2026-06-01 12:00Z'),
         (org_a, loc, item2, 'waste', -1, 0, 0, timestamptz '2026-06-02 12:00Z'),
         (org_a, loc, item1, 'waste', -1, 0, 100, timestamptz '2026-06-02 23:30Z'),
         (org_a, loc, item1, 'waste', -5, 0, 100, timestamptz '2026-06-03 23:30Z'),
         (org_a, loc, item1, 'delivery', 10, 10, 100, timestamptz '2026-06-01 09:00Z');
  -- Issues: a guest complaint, a food complaint, an accident (the insert stamps the time as now; set it after)
  insert into public.incident_reports (organisation_id, location_id, kind, title, food_category, reported_at)
  values (org_a, loc, 'guest', 'Cold soup', null, timestamptz '2026-06-01 13:00Z'),
         (org_a, loc, 'food_safety', 'Hair in dish', 'complaint', timestamptz '2026-06-02 13:00Z'),
         (org_a, loc, 'accident', 'Slip', null, timestamptz '2026-06-02 14:00Z');
  update public.incident_reports set reported_at = case title when 'Cold soup' then timestamptz '2026-06-01 13:00Z'
    when 'Hair in dish' then timestamptz '2026-06-02 13:00Z' else timestamptz '2026-06-02 14:00Z' end
  where organisation_id = org_a;
  -- Checks: a daily checklist at Site A, done on 01/06 and 02/06, not on 03/06
  insert into public.checklist_templates (organisation_id, location_id, name, frequency, weekdays, created_at)
  values (org_a, loc, 'Opening', 'daily', array[1,2,3,4,5,6,7]::smallint[], timestamptz '2026-01-01 00:00Z') returning id into tpl;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org_a, tpl, 1) returning id into ver;
  update public.checklist_templates set current_version_id = ver where id = tpl;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date, is_scheduled, status, completed_at)
  values (org_a, loc, tpl, ver, d1, true, 'completed', timestamptz '2026-06-01 09:00Z'),
         (org_a, loc, tpl, ver, d1 + 1, true, 'completed', timestamptz '2026-06-02 09:00Z');

  -- P2 Someone from another business is refused
  perform set_config('request.jwt.claims', c_x2, true);
  set local role authenticated;
  begin
    perform * from public.performance_summary(org_a, d1, d3);
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P2 outsider was not refused';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- P3 A team member without reports.view is refused
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  begin
    perform * from public.performance_summary(org_a, d1, d3);
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P3 team member was not refused';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- P4 The owner sees both sites; a manager working at Site A sees Site A only
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select count(*) into n from public.performance_summary(org_a, d1, d3);
  reset role;
  if n <> 2 then raise exception 'PERFORMANCE SUMMARY TEST FAILED: P4 owner saw % sites', n; end if;
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  select count(*) into n from public.performance_summary(org_a, d1, d3);
  reset role;
  if n <> 1 then raise exception 'PERFORMANCE SUMMARY TEST FAILED: P4 manager saw % sites', n; end if;
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  if exists (select 1 from public.performance_summary(org_a, d1, d3) where location_id <> loc) then
    reset role;
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P4 manager saw another site';
  end if;
  reset role;
  passed := passed + 1;

  -- Owner at two-step sign-in, all figures
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  create temp table ps_a2 on commit drop as select * from public.performance_summary(org_a, d1, d3);
  create temp table ps_lcb on commit drop as select * from public.labour_cost_breakdown(org_a, d1, d3);
  reset role;
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  create temp table ps_a1 on commit drop as select * from public.performance_summary(org_a, d1, d3);
  reset role;

  -- P5 Takings: till figure replaces the typed one for the same day and stream
  select takings_pence into v from ps_a2 where location_id = loc;
  if v is distinct from 13000 then raise exception 'PERFORMANCE SUMMARY TEST FAILED: P5 takings %', v; end if;
  passed := passed + 1;

  -- P6 Pay figures: null at one-step sign-in, filled at two-step; labour matches the labour cost report
  if exists (select 1 from ps_a1 where labour_pence is not null or sickness_pence is not null) then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P6 pay figures shown without two-step sign-in';
  end if;
  select labour_pence into v from ps_a2 where location_id = loc;
  if v is null or v <= 0 or v <> (select sum(cost_pence + training_pence) from ps_lcb where location_id = loc) then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P6 labour %', v;
  end if;
  if (select sickness_pence from ps_a2 where location_id = loc2) is null then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P6 sickness cost missing at two-step sign-in';
  end if;
  passed := passed + 1;

  -- P7 Sick days: 3 days at S's site; holiday not counted
  if (select sick_days from ps_a2 where location_id = loc2) is distinct from 3
     or (select sick_days from ps_a2 where location_id = loc) is distinct from 0 then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P7 sick days % / %',
      (select sick_days from ps_a2 where location_id = loc2), (select sick_days from ps_a2 where location_id = loc);
  end if;
  passed := passed + 1;

  -- P8 Waste: 300p + 100p costed, 1 without a cost, top item first
  select * into r from ps_a2 where location_id = loc;
  if r.waste_pence is distinct from 400 or r.waste_uncosted is distinct from 1
     or r.waste_top -> 0 ->> 'name' <> 'Salmon' or (r.waste_top -> 0 ->> 'pence')::bigint <> 400
     or jsonb_array_length(r.waste_top) <> 2 then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P8 waste % / % / %', r.waste_pence, r.waste_uncosted, r.waste_top;
  end if;
  passed := passed + 1;

  -- P9 Time zone: waste at 23:30 UTC on 02/06 (00:30 BST on 03/06) is outside 01/06–02/06
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select waste_pence into v from public.performance_summary(org_a, d1, d1 + 1) where location_id = loc;
  reset role;
  if v is distinct from 300 then raise exception 'PERFORMANCE SUMMARY TEST FAILED: P9 waste %', v; end if;
  passed := passed + 1;

  -- P10 Complaints: guest issues and food complaints, not accidents
  if (select complaints from ps_a2 where location_id = loc) is distinct from 2 then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P10 complaints %', (select complaints from ps_a2 where location_id = loc);
  end if;
  passed := passed + 1;

  -- P11 Checks: 3 due at Site A, 1 missed; none at Site A2
  select * into r from ps_a2 where location_id = loc;
  if r.checks_due is distinct from 3 or r.checks_missed is distinct from 1
     or (select checks_due from ps_a2 where location_id = loc2) is distinct from 0 then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P11 checks % / %', r.checks_due, r.checks_missed;
  end if;
  passed := passed + 1;

  -- P14 Recovery cost: what putting guest complaints right cost, for people who manage Issues
  insert into public.guest_recoveries (incident_id, organisation_id, location_id, area, cause, recovery,
                                       cost_pence, outcome, handled_by)
  select id, org_a, loc, 'restaurant', 'food_quality', array['replacement'], 450, 'happy', uo
  from public.incident_reports where organisation_id = org_a and title = 'Cold soup';
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select * into r from public.performance_summary(org_a, d1, d3) where location_id = loc;
  select recovery_pence into v from public.performance_summary(org_a, d1, d3) where location_id = loc2;
  reset role;
  if r.recovery_pence is distinct from 450 or v is distinct from 0 then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P14 recovery % / %', r.recovery_pence, v;
  end if;
  passed := passed + 1;

  -- P15 A manager limited to one department does not see another department's complaints or recovery cost
  select complaints into n from public.performance_summary(org_a, d1, d3) where location_id = loc;
  insert into public.departments (organisation_id, location_id, name) values (org_a, loc, 'PS Restaurant') returning id into dep1;
  insert into public.departments (organisation_id, location_id, name) values (org_a, loc, 'PS Bar') returning id into dep2;
  update public.incident_reports set department_id = dep1 where organisation_id = org_a and title = 'Cold soup';
  update public.guest_recoveries set department_id = dep1 where organisation_id = org_a;
  update public.employee_assignments set department_id = dep2 where membership_id = mg;
  update public.memberships set role_id = (select ro.id from public.roles ro where ro.organisation_id = org_a
    and ro.key = 'department_manager') where id = mg;
  perform set_config('request.jwt.claims', c_g2, true);
  set local role authenticated;
  select * into r from public.performance_summary(org_a, d1, d3) where location_id = loc;
  reset role;
  if r.recovery_pence is distinct from 0 or r.complaints is distinct from n - 1 then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P15 other department: recovery %, complaints % of %', r.recovery_pence, r.complaints, n;
  end if;
  passed := passed + 1;

  -- P12 A module switched off hides its figure
  delete from public.organisation_modules where organisation_id = org_a and module_key in ('stock', 'incidents');
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select * into r from public.performance_summary(org_a, d1, d3) where location_id = loc;
  reset role;
  if r.waste_pence is not null or r.waste_top is not null or r.complaints is not null or r.recovery_pence is not null or r.takings_pence is null then
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P12 % / %', r.waste_pence, r.complaints;
  end if;
  passed := passed + 1;

  -- P13 Bad ranges are refused
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  begin
    perform * from public.performance_summary(org_a, d3, d1);
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P13 backwards range accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform * from public.performance_summary(org_a, d1, d1 + 400);
    raise exception 'PERFORMANCE SUMMARY TEST FAILED: P13 long range accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  passed := passed + 1;

  raise exception 'PERFORMANCE SUMMARY TESTS PASSED (%/15)', passed;
end
$t$;
