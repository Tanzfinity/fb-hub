-- F&B Hub · Stage I HR & Pay security tests
-- Self-rolling-back. success → "HR TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  um uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ma uuid; ms uuid; mt uuid; mm uuid; entry uuid;
  r jsonb; v text; n int; ok boolean; passed int := 0;
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t2 text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_m2 text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date := (now() at time zone 'Europe/London')::date;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hr-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, um, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Fixture: org A (owner A, staff S and T, manager M); org B (owner B)
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HR Org A', 'hr-a-' || sfx, '{restaurant}', 'Site A');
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
  select id into org_b from public.create_organisation('HR Org B', 'hr-b-' || sfx, '{restaurant}', 'Site B');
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
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality m(m, i)
  order by i
  on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (ut, 'team_member'), (um, 'manager')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, mt, loc), (org_a, mm, loc);

  -- H1 The sensitive tables are not reachable by any client; functions are not public to anon
  if has_table_privilege('authenticated', 'private.staff_personal', 'select')
     or has_table_privilege('authenticated', 'private.pay_rates', 'select')
     or has_table_privilege('authenticated', 'private.hr_access_log', 'select')
     or has_table_privilege('anon', 'private.staff_personal', 'select')
     or has_function_privilege('anon', 'public.hr_get_personal(uuid)', 'execute')
     or has_function_privilege('anon', 'public.payroll_export(uuid, date, date, uuid)', 'execute')
     or has_function_privilege('authenticated', 'private.hr_key()', 'execute') then
    raise exception 'HR TEST FAILED: H1 sensitive tables or key reachable';
  end if;
  passed := passed + 1;

  -- H2 Staff fill in their own details without MFA; the NI number is stored encrypted and shown masked
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.hr_save_personal(ms, jsonb_build_object(
    'legal_name', 'Sam Staff', 'date_of_birth', '1999-04-01', 'postcode', 'sw1a 1aa',
    'emergency_name', 'Pat', 'emergency_phone', '07700 900000', 'payroll_id', 'SELF-SET'), 'ab 12 34 56 c');
  r := public.hr_get_personal(ms);
  if r ->> 'ni_masked' <> '•• •• •• 56 C' or r ->> 'postcode' <> 'SW1A 1AA' or r ->> 'payroll_id' is not null
     or not (r ->> 'is_self')::boolean then
    raise exception 'HR TEST FAILED: H2 own details %', r;
  end if;
  if public.hr_reveal_ni(ms) <> 'AB123456C' then raise exception 'HR TEST FAILED: H2 own reveal'; end if;
  reset role;
  select count(*) into n from private.staff_personal
  where membership_id = ms and position('AB123456C' in encode(ni_number_enc, 'escape')) = 0;
  if n <> 1 then raise exception 'HR TEST FAILED: H2 NI not encrypted'; end if;
  passed := passed + 1;

  -- H3 Bad NI numbers and dates of birth are refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_save_personal(ms, '{}'::jsonb, 'GB123456A');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H3 invalid NI accepted'; end if;
  ok := false;
  begin perform public.hr_save_personal(ms, jsonb_build_object('date_of_birth', d - 365 * 5), null);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H3 child DOB accepted'; end if;
  passed := passed + 1;

  -- H4 The owner needs MFA (aal2) to see anyone else's details or pay
  perform set_config('request.jwt.claims', c_a1, true);
  ok := false;
  begin perform public.hr_get_personal(ms);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H4 owner read details without MFA'; end if;
  ok := false;
  begin perform public.pay_set_rate(ms, 'hourly', 1200, d - 30);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H4 owner set pay without MFA'; end if;
  passed := passed + 1;

  -- H5 With MFA the owner sees masked details, reveals (logged) and sets the payroll ID
  perform set_config('request.jwt.claims', c_a2, true);
  r := public.hr_get_personal(ms);
  if r ->> 'legal_name' <> 'Sam Staff' or (r ->> 'is_self')::boolean then raise exception 'HR TEST FAILED: H5 %', r; end if;
  if public.hr_reveal_ni(ms) <> 'AB123456C' then raise exception 'HR TEST FAILED: H5 reveal'; end if;
  perform public.hr_save_personal(ms, r || jsonb_build_object('payroll_id', 'EMP-7'), null);
  if public.hr_get_personal(ms) ->> 'payroll_id' <> 'EMP-7' or public.hr_reveal_ni(ms) <> 'AB123456C' then
    raise exception 'HR TEST FAILED: H5 payroll id or NI lost';
  end if;
  reset role;
  select count(*) into n from private.hr_access_log
  where organisation_id = org_a and actor_id = ua and action in ('view_details', 'reveal_ni', 'update_details');
  if n < 5 then raise exception 'HR TEST FAILED: H5 % log rows', n; end if;
  select count(*) into n from private.hr_access_log where organisation_id = org_a and detail::text like '%AB1234%';
  if n <> 0 then raise exception 'HR TEST FAILED: H5 log holds the NI number'; end if;
  passed := passed + 1;

  -- H6 Colleagues and managers (no hr.view / pay.manage) are refused, even with MFA
  foreach v in array array[c_t2, c_m2] loop
    perform set_config('request.jwt.claims', v, true);
    set local role authenticated;
    ok := false;
    begin perform public.hr_get_personal(ms);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'HR TEST FAILED: H6 details read by %', v; end if;
    ok := false;
    begin perform public.hr_reveal_ni(ms);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'HR TEST FAILED: H6 NI revealed by %', v; end if;
    ok := false;
    begin perform * from public.pay_history(ms);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'HR TEST FAILED: H6 pay read by %', v; end if;
    ok := false;
    begin perform * from public.payroll_export(org_a, d - 7, d);
    exception when insufficient_privilege then ok := true; end;
    if not ok then raise exception 'HR TEST FAILED: H6 export by %', v; end if;
    reset role;
  end loop;
  passed := passed + 1;

  -- H7 Pay: the owner (MFA) sets rates, not their own; staff see only their own history
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.pay_set_rate(ms, 'hourly', 1100, d - 60, 'Starting rate');
  perform public.pay_set_rate(ms, 'hourly', 1200, d - 30, 'Review');
  ok := false;
  begin perform public.pay_set_rate(ma, 'salary', 3000000, d);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H7 owner set own pay'; end if;
  select count(*) into n from public.pay_current(org_a) where membership_id = ms and amount_pence = 1200;
  if n <> 1 then raise exception 'HR TEST FAILED: H7 current rate'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  select count(*) into n from public.pay_history(ms);
  if n <> 2 then raise exception 'HR TEST FAILED: H7 own history %', n; end if;
  ok := false;
  begin perform public.pay_set_rate(ms, 'hourly', 9999, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H7 staff set own pay'; end if;
  reset role;
  passed := passed + 1;

  -- H8 Payroll export: approved paid time at the rate in force; unapproved entries counted, not paid
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at,
    method, status, break_minutes_override)
  values (org_a, loc, ms, (d - 2) + time '09:00', (d - 2) + time '17:00', 'manager', 'approved', 30),
         (org_a, loc, ms, (d - 1) + time '09:00', (d - 1) + time '13:00', 'manager', 'completed', 0);
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.payroll_export(org_a, d - 7, d) x
  where x.membership_id = ms and x.paid_minutes = 450 and x.unapproved_entries = 1
    and x.rate_pence = 1200 and x.gross_pence = 9000 and x.payroll_id = 'EMP-7';
  if n <> 1 then raise exception 'HR TEST FAILED: H8 export'; end if;
  passed := passed + 1;

  -- H9 Labour cost: rota shifts × hourly rate, totals only
  reset role;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  values (org_a, loc, ms, (d + 1) + time '10:00', (d + 1) + time '16:30', 30),
         (org_a, loc, mt, (d + 1) + time '10:00', (d + 1) + time '14:00', 0);
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.labour_cost(org_a, loc, d + 1, d + 1) x
  where x.cost_pence = 7200 and x.costed_shifts = 1 and x.uncosted_shifts = 1;
  if n <> 1 then raise exception 'HR TEST FAILED: H9 labour cost'; end if;
  reset role;
  passed := passed + 1;

  -- H10 Another business's owner (with MFA) gets nothing from org A
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_get_personal(ms);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H10 cross-tenant details'; end if;
  ok := false;
  begin perform * from public.payroll_export(org_a, d - 7, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H10 cross-tenant export'; end if;
  ok := false;
  begin perform public.pay_set_rate(ms, 'hourly', 5000, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H10 cross-tenant pay'; end if;
  ok := false;
  begin perform * from public.hr_access_log_list(org_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H10 cross-tenant log'; end if;
  reset role;
  passed := passed + 1;

  -- H11 The access log: owner with MFA reads it; staff cannot; not without MFA
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.hr_access_log_list(org_a) where action = 'export_payroll';
  if n <> 1 then raise exception 'HR TEST FAILED: H11 log export rows %', n; end if;
  perform set_config('request.jwt.claims', c_a1, true);
  ok := false;
  begin perform * from public.hr_access_log_list(org_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H11 log without MFA'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  ok := false;
  begin perform * from public.hr_access_log_list(org_a);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H11 staff read log'; end if;
  reset role;
  passed := passed + 1;

  -- H12 With the module switched off, even self-service stops
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'hr_pay';
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hr_get_personal(ms);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'HR TEST FAILED: H12 module off'; end if;
  reset role;
  passed := passed + 1;

  raise exception 'HR TESTS PASSED (%/12)', passed;
end $t$;
