-- Taventra Hub · Leave by contract type, unpaid leave, statutory sick pay, absence types and
-- the absence report (stream C, 09/12/2026).
-- Contract fields and settings (manager-only writes), holiday basis and normal day, the
-- entitlement facts (self, department managers, cross-tenant), paid leave on working days only,
-- unpaid leave and unavailability never paid, rolled-up holiday pay, the absence types and
-- their careful upgrade, "I'm off sick today", the return date, SSP estimate from dated rates,
-- the absence report, anon and direct writes.
-- Self-rolling-back. success → "LEAVE CONTRACTS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid();  -- owner org A (all locations)
  uk uuid := gen_random_uuid();  -- kitchen department manager
  ur uuid := gen_random_uuid();  -- restaurant department manager
  us uuid := gen_random_uuid();  -- kitchen staff, fixed hours (part time, Mon–Wed)
  uc uuid := gen_random_uuid();  -- kitchen staff, casual (irregular hours)
  ug uuid := gen_random_uuid();  -- kitchen staff, agency
  ut uuid := gen_random_uuid();  -- restaurant staff, salaried
  ub uuid := gen_random_uuid();  -- owner org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; dk uuid; dr uuid;
  ma uuid; mk uuid; mr uuid; ms uuid; mc uuid; mg uuid; mt uuid; mb uuid;
  t_hol uuid; t_unpaid uuid; t_sick uuid; t_noshow uuid; t_unauth uuid; t_abs uuid;
  t_noshow_b uuid; t_unauth_b uuid;
  lv uuid; sk uuid; td date; wk date; n int; n2 int; n3 int; ok boolean; passed int := 0; s text;
  j jsonb;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_r text := json_build_object('sub', ur, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uk, ur, us, uc, ug, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('LC Org A', 'lc-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('LC Org B', 'lc-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  -- Module plans: grant every available module and switch on what the tests use (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from unnest(array[org_a, org_b]) o cross join public.modules m
  where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o
    cross join unnest(array['staff', 'rota', 'time_attendance', 'hr_pay']) with ordinality m(m, i)
  order by i
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Restaurant', 'foh') returning id into dr;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id
  from (values (uk, 'department_manager'), (ur, 'department_manager'), (us, 'team_member'),
               (uc, 'team_member'), (ug, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mr from public.memberships where organisation_id = org_a and user_id = ur;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mc from public.memberships where organisation_id = org_a and user_id = uc;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mk, loc, dk), (org_a, mr, loc, dr), (org_a, ms, loc, dk), (org_a, mc, loc, dk),
         (org_a, mg, loc, dk), (org_a, mt, loc, dr);
  insert into public.staff_profiles (membership_id, organisation_id, employment_type)
  values (ms, org_a, 'part_time'), (mc, org_a, 'casual'), (mg, org_a, 'agency'), (mt, org_a, 'full_time');
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  select id into t_unpaid from public.leave_types where organisation_id = org_a and system_key = 'unpaid';
  select id into t_sick from public.leave_types where organisation_id = org_a and system_key = 'sick';
  select id into t_noshow from public.leave_types where organisation_id = org_a and system_key = 'no_show';
  select id into t_unauth from public.leave_types where organisation_id = org_a and system_key = 'unauthorised';
  select id into t_abs from public.leave_types where organisation_id = org_a and system_key = 'absence';
  td := private.org_today(org_a);
  -- A Monday five to six weeks ago.
  wk := td - 35 - (extract(isodow from td)::int - 1);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org_a, ms, 'hourly', 1200, td - 400), (org_a, mc, 'hourly', 1000, td - 400),
         (org_a, mg, 'hourly', 1100, td - 400), (org_a, mt, 'salary', 5200000, td - 400);

  -- LC1 Rota managers set the contract basis, working days and an hours override; staff cannot;
  --     working days must be distinct ISO weekdays
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  insert into public.rota_people (membership_id, organisation_id, contracted_hours, working_days, leave_hours)
  values (ms, org_a, 24, '{1,2,3}', null);
  insert into public.rota_people (membership_id, organisation_id, holiday_basis) values (mc, org_a, null);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  update public.rota_people set working_days = '{1,2,3,4,5,6,7}', leave_hours = 999 where membership_id = ms;
  get diagnostics n = row_count;
  update public.rota_settings set rolled_up_holiday_pay = true where organisation_id = org_a;
  get diagnostics n2 = row_count;
  if n <> 0 or n2 <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC1 staff changed contract fields (%/%)', n, n2; end if;
  reset role;
  ok := false;
  begin update public.rota_people set working_days = '{1,1,2}' where membership_id = ms;
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC1 duplicate working days accepted'; end if;
  ok := false;
  begin update public.rota_people set working_days = '{0,8}' where membership_id = ms;
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC1 weekday 0/8 accepted'; end if;
  ok := false;
  begin update public.rota_people set holiday_basis = 'agency' where membership_id = ms;
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC1 agency basis accepted on the person'; end if;
  passed := passed + 1;

  -- LC2 Basis from employment type (agency always agency), the override, and the normal day
  if private.holiday_basis(ms) <> 'fixed' or private.holiday_basis(mc) <> 'irregular'
     or private.holiday_basis(mg) <> 'agency' or private.holiday_basis(mt) <> 'fixed'
     or private.holiday_basis(mk) <> 'fixed' then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC2 basis % % % %', private.holiday_basis(ms),
      private.holiday_basis(mc), private.holiday_basis(mg), private.holiday_basis(mt);
  end if;
  update public.rota_people set holiday_basis = 'irregular' where membership_id = ms;
  if private.holiday_basis(ms) <> 'irregular' then raise exception 'LEAVE CONTRACTS TEST FAILED: LC2 override ignored'; end if;
  update public.rota_people set holiday_basis = null where membership_id = ms;
  if private.leave_day_hours(ms) <> 8 then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC2 normal day % (24 h over 3 days)', private.leave_day_hours(ms);
  end if;
  passed := passed + 1;

  -- LC3 Entitlement facts: yourself; department managers their own department only; the owner
  --     everyone; another business and anon nothing
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.leave_entitlement_facts(org_a, array[ms, mt, mc]) f;
  select count(*) into n2 from public.leave_entitlement_facts(org_a, array[ms, mt, mc]) f where f.membership_id = ms;
  if n <> 1 or n2 <> 1 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC3 staff see % people', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) filter (where f.membership_id in (ms, mc)), count(*) filter (where f.membership_id = mt)
    into n, n2 from public.leave_entitlement_facts(org_a, array[ms, mt, mc]) f;
  if n <> 2 or n2 <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC3 kitchen manager (%/% restaurant)', n, n2; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.leave_entitlement_facts(org_a, array[ms, mt, mc]) f;
  if n <> 3 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC3 owner sees % people', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.leave_entitlement_facts(org_a, array[ms]);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC3 another business read facts'; end if;
  reset role;
  set local role anon;
  ok := false;
  begin perform * from public.leave_entitlement_facts(org_a, array[ms]);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC3 anon read facts'; end if;
  reset role;
  passed := passed + 1;

  -- LC4 Facts content: basis, working days, the normal week; approved timesheet minutes for
  --     irregular hours only; bank holidays; allowance leave in the year
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org_a, loc, mc, (td - 2) + time '09:00', (td - 2) + time '19:00', 'manager', 'approved', 0),
         (org_a, loc, mc, (td - 3) + time '09:00', (td - 3) + time '12:00', 'manager', 'completed', 0),
         (org_a, loc, ms, (td - 2) + time '09:00', (td - 2) + time '17:00', 'manager', 'approved', 0);
  insert into public.bank_holidays (organisation_id, holiday_on, name) values (org_a, td + 20, 'Test day');
  -- A leave year that contains the timesheet days whatever today's date.
  insert into public.rota_settings (organisation_id, leave_year_start_month)
  values (org_a, extract(month from td - 3)::smallint)
  on conflict (organisation_id) do update set leave_year_start_month = excluded.leave_year_start_month;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select f.facts into j from public.leave_entitlement_facts(org_a, array[mc]) f;
  if j ->> 'basis' <> 'irregular' or j ->> 'employmentType' <> 'casual'
     or jsonb_array_length(j -> 'workedDays') <> 1 or (j -> 'workedDays' -> 0 ->> 'minutes')::int <> 600
     or not (j -> 'bankHolidays') ? (td + 20)::text then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC4 irregular facts %', j;
  end if;
  select f.facts into j from public.leave_entitlement_facts(org_a, array[ms]) f;
  if j ->> 'basis' <> 'fixed' or jsonb_array_length(j -> 'workedDays') <> 0
     or j -> 'workingDays' <> '[1, 2, 3]'::jsonb or (j ->> 'contractedHours')::numeric <> 24 then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC4 fixed facts %', j;
  end if;
  reset role;
  passed := passed + 1;

  -- LC5 Paid leave counts the person's working days only; unpaid and sick leave and
  --     unavailability are never paid; agency workers' holiday is not paid by the business
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_hol, wk, wk + 6);         -- Mon–Sun: Mon, Tue, Wed count
  perform public.record_leave(org_a, mt, t_unpaid, wk, wk + 1, null, 'Moving house');
  perform public.record_leave(org_a, mg, t_hol, wk, wk);
  reset role;
  -- Unavailable every Monday (a weekly rule may start in the past).
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  perform public.request_unavailability(org_a, 1::smallint, wk, td + 10);
  reset role;
  select count(*), coalesce(sum(minutes), 0) into n, n2
    from private.paid_leave_days(org_a, wk, wk + 6) where membership_id = ms;
  if n <> 3 or n2 <> 1440 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC5 working days paid (% days, % min)', n, n2; end if;
  select count(*) into n from private.paid_leave_days(org_a, wk, wk + 6) where membership_id in (mt, mg);
  if n <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC5 unpaid, unavailability or agency paid (%)', n; end if;
  -- Unpaid leave and unavailability never touch the holiday balance.
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select f.facts into j from public.leave_entitlement_facts(org_a, array[mt]) f;
  reset role;
  if jsonb_array_length(j -> 'requests') <> 0 then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC5 balance counts unpaid leave or unavailability %', j -> 'requests';
  end if;
  passed := passed + 1;

  -- LC6 The payroll export: unpaid leave and unavailability add no paid leave; holiday basis;
  --     rolled-up holiday pay only for irregular hours and only when the business turns it on
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org_a, loc, mc, (wk + 1) + time '09:00', (wk + 1) + time '19:00', 'manager', 'approved', 0);
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = ms and e.leave_minutes = 1440 and e.holiday_basis = 'fixed';
  select count(*) into n2 from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = mt and (e.leave_minutes > 0 or e.leave_pence > 0);
  if n <> 1 or n2 <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC6 leave in export (%/%)', n, n2; end if;
  select count(*) into n from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = mc and e.holiday_basis = 'irregular' and e.gross_pence = 10000 and e.rolled_up_pence = 0;
  if n <> 1 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC6 rolled-up off'; end if;
  reset role;
  update public.rota_settings set rolled_up_holiday_pay = true where organisation_id = org_a;
  if not found then
    insert into public.rota_settings (organisation_id, rolled_up_holiday_pay) values (org_a, true);
  end if;
  -- The setting is dated (review C, I5): a change made in an earlier pay period (fixture).
  insert into private.rolled_up_holiday_pay_changes (organisation_id, effective_from, rolled_up)
  values (org_a, wk - 7, true);
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = mc and e.rolled_up_pence = 1207;
  select count(*) into n2 from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id in (ms, mg) and e.rolled_up_pence <> 0;
  if n <> 1 or n2 <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC6 rolled-up on (%/%)', n, n2; end if;
  select f.facts ->> 'rolledUp' into s from public.leave_entitlement_facts(org_a, array[mc]) f;
  if s <> 'true' then raise exception 'LEAVE CONTRACTS TEST FAILED: LC6 facts rolledUp %', s; end if;
  reset role;
  update public.rota_settings set rolled_up_holiday_pay = false where organisation_id = org_a;
  passed := passed + 1;

  -- LC7 Absence types: No-show, Unauthorised absence and Explained absence, all unpaid and
  --     recorded only by managers; staff cannot ask for them
  select count(*) into n from public.leave_types
    where organisation_id = org_a and archived_at is null and pay_type = 'unpaid' and not staff_can_request
      and ((system_key = 'no_show' and name = 'No-show' and attendance_kind = 'no_show')
        or (system_key = 'unauthorised' and name = 'Unauthorised absence' and attendance_kind = 'unplanned')
        or (system_key = 'absence' and name = 'Explained absence'));
  select count(*) into n2 from public.leave_types where organisation_id = org_a and archived_at is null;
  if n <> 3 or n2 <> 11 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC7 absence types (%, % active)', n, n2; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.request_leave(org_a, t_unauth, td + 5, td + 5, null, null, null);
  exception when others then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC7 staff asked for unauthorised absence'; end if;
  reset role;
  passed := passed + 1;

  -- LC8 Existing businesses: only untouched defaults are renamed, the new type is added,
  --     a business's own name is kept and past records keep their type
  select id into t_noshow_b from public.leave_types where organisation_id = org_b and system_key = 'no_show';
  delete from public.leave_types where organisation_id = org_b and system_key = 'unauthorised';
  update public.leave_types set name = 'Unpaid absence / no-show' where id = t_noshow_b;
  update public.leave_types set name = 'Did not turn up' where id = t_noshow;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  lv := public.record_leave(org_a, ms, t_noshow, td - 1, td - 1);
  reset role;
  perform private.apply_absence_type_defaults(org_a);
  perform private.apply_absence_type_defaults(org_b);
  select name into s from public.leave_types where id = t_noshow_b;
  select id into t_unauth_b from public.leave_types where organisation_id = org_b and system_key = 'unauthorised';
  if s <> 'No-show' or t_unauth_b is null then raise exception 'LEAVE CONTRACTS TEST FAILED: LC8 org B upgrade (%)', s; end if;
  select name into s from public.leave_types where id = t_noshow;
  if s <> 'Did not turn up'
     or not exists (select 1 from public.leave_requests where id = lv and leave_type_id = t_noshow) then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC8 own name or past record changed (%)', s;
  end if;
  select count(*) into n from public.leave_types where organisation_id = org_a and system_key = 'unauthorised';
  if n <> 1 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC8 type added twice'; end if;
  passed := passed + 1;

  -- LC9 "I'm off sick today": the person only, today only, no reason; pending; their
  --     department's managers are told, others are not; not twice; nobody else's business
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  sk := public.report_sick(org_a);
  reset role;
  select count(*) into n from public.leave_requests
    where id = sk and membership_id = ms and leave_type_id = t_sick and starts_on = td and ends_on = td
      and status = 'pending' and note is null and recorded_by is null;
  if n <> 1 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC9 sick report row'; end if;
  select count(*) filter (where recipient_id = uk), count(*) filter (where recipient_id = ur)
    into n, n2 from public.notifications where organisation_id = org_a and kind = 'leave.requested'
      and created_at >= now() - interval '1 minute';
  if n <> 1 or n2 <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC9 managers told (kitchen %, restaurant %)', n, n2; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.report_sick(org_a);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC9 reported twice'; end if;
  ok := false;
  begin perform public.report_sick(org_b);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC9 reported in another business'; end if;
  reset role;
  set local role anon;
  ok := false;
  begin perform public.report_sick(org_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC9 anon reported'; end if;
  reset role;
  passed := passed + 1;

  -- LC10 The return date: the person ("I'm back", not after today; review C) or their manager
  --      adds it later; it must be after the start; nobody else; only sick reports; no direct update
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_sick_return(sk, td);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 return before the start accepted'; end if;
  perform public.set_sick_return(sk, td + 1);
  ok := false;
  begin update public.leave_requests set ends_on = td + 30 where id = sk;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 direct update allowed'; end if;
  reset role;
  if (select ends_on from public.leave_requests where id = sk) <> td then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 return date not stored';
  end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_sick_return(sk, td + 5);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 a colleague set the return date'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_sick_return(sk, td + 5);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 another department''s manager set it'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.set_sick_return(sk, td + 2);
  ok := false;
  begin perform public.set_sick_return(lv, td + 2);
  exception when raise_exception or insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 return date on a no-show'; end if;
  reset role;
  if (select ends_on from public.leave_requests where id = sk) <> td + 1 then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC10 manager return date not stored';
  end if;
  passed := passed + 1;

  -- LC11 Managers confirm the absence (or record it as before); another department cannot
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  ok := false;
  begin perform public.decide_request('leave', sk, true);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC11 restaurant manager confirmed'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.decide_request('leave', sk, true);
  reset role;
  if (select status from public.leave_requests where id = sk) <> 'approved' then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC11 not confirmed';
  end if;
  passed := passed + 1;

  -- LC12 SSP estimate: sick days on qualifying (working) days, min(weekly rate, 80% of average
  --      weekly earnings in the relevant period) ÷ qualifying days a week (review C: weekly pay,
  --      paydays on Sundays; earnings include holiday pay)
  -- ms: hourly £12, 40 h worked (£480) and 24 h of paid holiday (£288) in the 8 weeks to the
  --     Sunday before → AWE £96, 80% = £76.80 a week, 3 days → £25.60 a day.
  -- mt: salary £52,000 → AWE £1,000, 80% = £800 > £123.25 → £123.25 ÷ 5 = £24.65 a day.
  update public.rota_settings set holiday_pay_period = 'weekly' where organisation_id = org_a;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, ms, (wk - 7 + i) + time '09:00', (wk - 7 + i) + time '17:00', 'manager', 'approved', 0
  from generate_series(0, 4) i;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_sick, wk + 7, wk + 8);
  perform public.record_leave(org_a, mt, t_sick, wk + 7, wk + 8);
  select count(*) into n from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = ms and e.sick_days = 2 and e.ssp_days = 2 and e.ssp_estimate_pence = 5120;
  select count(*) into n2 from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = mt and e.sick_days = 2 and e.ssp_estimate_pence = 4930;
  if n <> 1 or n2 <> 1 then
    select string_agg(e.membership_id::text || ':' || e.sick_days || ':' || coalesce(e.ssp_estimate_pence::text, 'null'), ', ')
      into s from public.payroll_export(org_a, wk, wk + 13) e where e.membership_id in (ms, mt);
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC12 SSP estimate (%/%): %', n, n2, s;
  end if;
  -- Unconfirmed sickness and sick days outside the period are not in the estimate.
  select count(*) into n from public.payroll_export(org_a, wk, wk + 6) e where e.membership_id = mt and e.sick_days > 0;
  if n <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC12 sick days outside the period'; end if;
  reset role;
  passed := passed + 1;

  -- LC13 The SSP rate is dated data: a new rate from a date changes days from that date only;
  --      signed-in users cannot read or change the rates table
  insert into private.statutory_pay_rates (kind, effective_from, weekly_pence, percent_of_earnings, note)
  values ('ssp', wk + 8, 13000, 80, 'Test rate');
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.payroll_export(org_a, wk, wk + 13) e
    where e.membership_id = mt and e.ssp_estimate_pence = 2465 + 2600;
  if n <> 1 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC13 dated rate not used'; end if;
  ok := false;
  begin perform count(*) from private.statutory_pay_rates;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC13 rates readable'; end if;
  ok := false;
  begin insert into private.statutory_pay_rates (kind, effective_from, weekly_pence, percent_of_earnings) values ('ssp', td, 1, 1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC13 rates writable'; end if;
  reset role;
  passed := passed + 1;

  -- LC14 Pay figures need pay.manage with a verified session, in the business itself
  foreach s in array array[c_a, c_k, c_b] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin perform * from public.payroll_export(org_a, wk, wk + 13);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC14 export allowed for %', s; end if;
    reset role;
  end loop;
  passed := passed + 1;

  -- LC15 Absence report: counts and days by type for the people a manager manages in their own
  --      departments, never themselves; staff, another business and anon get nothing
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, mc, t_unauth, wk + 2, wk + 2);
  perform public.record_leave(org_a, mc, t_noshow, wk + 3, wk + 3);
  perform public.record_leave(org_a, mc, t_noshow, wk + 9, wk + 9);
  perform public.record_leave(org_a, mk, t_abs, wk + 2, wk + 2, null, 'Car broke down');
  reset role;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) filter (where r.membership_id = mc and r.system_key = 'no_show' and r.occurrences = 2 and r.days = 2),
         count(*) filter (where r.membership_id = mc and r.system_key = 'unauthorised' and r.occurrences = 1),
         count(*) filter (where r.membership_id = ms and r.system_key = 'sick' and r.days = 2)
    into n, n2, n3
    from public.absence_report(org_a, wk, wk + 13) r;
  reset role;
  if n <> 1 or n2 <> 1 or n3 <> 1 then
    raise exception 'LEAVE CONTRACTS TEST FAILED: LC15 kitchen report (%/%/%)', n, n2, n3;
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.absence_report(org_a, wk, wk + 13) r where r.membership_id in (mt, mk);
  select count(*) into n2 from public.absence_report(org_a, wk, wk + 13) r where r.system_key in ('holiday', 'bank_holiday');
  reset role;
  if n <> 0 or n2 <> 0 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC15 other department, self or holiday shown (%/%)', n, n2; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.absence_report(org_a, wk, wk + 13) r where r.membership_id in (mt, mk);
  reset role;
  if n < 2 then raise exception 'LEAVE CONTRACTS TEST FAILED: LC15 owner report misses people (%)', n; end if;
  foreach s in array array[c_s, c_b] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin perform * from public.absence_report(org_a, wk, wk + 13);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC15 report allowed for %', s; end if;
    reset role;
  end loop;
  set local role anon;
  ok := false;
  begin perform * from public.absence_report(org_a, wk, wk + 13);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC15 anon report'; end if;
  ok := false;
  begin perform public.set_sick_return(sk, td + 4);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS TEST FAILED: LC15 anon set a return date'; end if;
  reset role;
  passed := passed + 1;

  raise exception 'LEAVE CONTRACTS TESTS PASSED (%/15)', passed;
end $t$;
