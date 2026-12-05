-- F&B Hub · Stage H3b payroll readiness tests: automatic approval, "they worked it",
-- payroll checks, paid leave in the export, clocked labour cost, isolation.
-- Shifts are inserted as drafts (a trigger), then published.
-- Self-rolling-back. success → "PAYROLL CHECKS TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; ma uuid; ms uuid; mt uuid;
  sh uuid; sh2 uuid; en uuid; en2 uuid; t_hol uuid; n int; ok boolean; passed int := 0; keys text[];
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  d date := (now() at time zone 'Europe/London')::date;
  wd date;
begin
  -- A Wednesday at least two weeks ago.
  wd := d - 14 - ((extract(isodow from d)::int + 7 - 3) % 7);
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'pc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('PC Org A', 'pc-a-' || sfx, '{restaurant}', 'Site A');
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
  select id into org_b from public.create_organisation('PC Org B', 'pc-b-' || sfx, '{restaurant}', 'Site B');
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
  select org_a, x.u, r.id from (values (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, mt, loc);
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  insert into public.clock_settings (location_id, organisation_id, method, auto_approve, auto_approve_minutes)
  values (loc, org_a, 'qr', true, 5);

  -- P1 Clocking out on time is approved automatically; 20 minutes late is not; nobody can set the flag
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, ms, now() - interval '8 hours', now(), 30, 'published') returning id into sh;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, mt, now() - interval '8 hours', now(), 30, 'published') returning id into sh2;
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method)
  values (org_a, loc, ms, sh, now() - interval '8 hours' + interval '2 minutes', 'qr') returning id into en;
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, method)
  values (org_a, loc, mt, sh2, now() - interval '8 hours' + interval '20 minutes', 'qr') returning id into en2;
  insert into public.time_breaks (organisation_id, entry_id, started_at, ended_at)
  values (org_a, en, now() - interval '4 hours', now() - interval '3 hours 30 minutes'),
         (org_a, en2, now() - interval '4 hours', now() - interval '3 hours 30 minutes');
  perform set_config('fbhub.clocking', 'on', true);
  update public.time_entries set clock_out_at = now(), status = 'completed' where id in (en, en2);
  perform set_config('fbhub.clocking', 'off', true);
  select count(*) into n from public.time_entries
    where id = en and status = 'approved' and auto_approved and approved_by is null;
  if n <> 1 then raise exception 'PAYROLL CHECKS TEST FAILED: P1 on-time entry not approved automatically'; end if;
  select count(*) into n from public.time_entries where id = en2 and status = 'completed' and not auto_approved;
  if n <> 1 then raise exception 'PAYROLL CHECKS TEST FAILED: P1 late entry was approved'; end if;
  if has_column_privilege('authenticated', 'public.time_entries', 'auto_approved', 'update')
     or has_column_privilege('authenticated', 'public.time_entries', 'auto_approved', 'insert') then
    raise exception 'PAYROLL CHECKS TEST FAILED: P1 clients can set auto_approved';
  end if;
  passed := passed + 1;

  -- P2 "They worked it": a manager adds time for a finished shift nobody clocked; once only;
  --    not for their own shift; staff cannot
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, mt, (d - 1) + time '10:00', (d - 1) + time '16:00', 30, 'published') returning id into sh;
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.add_time_for_shift(sh);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P2 staff added time'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  en := public.add_time_for_shift(sh);
  select count(*) into n from public.time_entries
    where id = en and shift_id = sh and status = 'completed' and method = 'manager' and break_minutes_override = 30;
  if n <> 1 then raise exception 'PAYROLL CHECKS TEST FAILED: P2 entry not as rostered'; end if;
  ok := false;
  begin perform public.add_time_for_shift(sh);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P2 added twice'; end if;
  reset role;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, ma, (d - 1) + time '10:00', (d - 1) + time '16:00', 30, 'published') returning id into sh2;
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform public.add_time_for_shift(sh2);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P2 manager added own time'; end if;
  reset role;
  passed := passed + 1;

  -- P3 Payroll checks need pay.manage with MFA
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.payroll_checks(org_a, d - 30, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P3 checks without MFA'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.payroll_checks(org_a, d - 30, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P3 staff ran checks'; end if;
  reset role;
  passed := passed + 1;

  -- P4 Each check is found: unapproved, no pay rate, variance, short break, shift with no time
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.pay_set_rate(ms, 'hourly', 1200, d - 60);
  reset role;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org_a, loc, mt, (d - 3) + time '09:00', (d - 3) + time '17:00', 'manager', 'approved', 30),
         (org_a, loc, ms, (d - 3) + time '09:00', (d - 3) + time '17:00', 'manager', 'approved', 30),
         (org_a, loc, ms, (d - 4) + time '09:00', (d - 4) + time '17:00', 'manager', 'approved', 10);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, ms, (d - 5) + time '09:00', (d - 5) + time '17:00', 30, 'published') returning id into sh;
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  values (org_a, loc, ms, sh, (d - 5) + time '09:00', (d - 5) + time '18:00', 'manager', 'approved', 30);
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes, status)
  values (org_a, loc, ms, (d - 6) + time '09:00', (d - 6) + time '17:00', 30, 'published');
  update public.shifts set status = 'published' where organisation_id = org_a and status = 'draft';
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select array_agg(c.severity || ':' || c.check_key || ':' || (c.membership_id = ms)::text) into keys
    from public.payroll_checks(org_a, d - 30, d) c;
  if not keys @> array['block:unapproved:false', 'block:no_rate:false', 'warn:variance:true',
                       'warn:short_break:true', 'warn:no_timesheet:true'] then
    raise exception 'PAYROLL CHECKS TEST FAILED: P4 checks %', keys;
  end if;
  select count(*) into n from public.payroll_checks(org_a, d - 30, d) c
    where c.check_key = 'variance' and c.detail = 60 and c.work_date = d - 5;
  if n <> 1 then raise exception 'PAYROLL CHECKS TEST FAILED: P4 variance figure'; end if;
  reset role;
  passed := passed + 1;

  -- P5 Paid leave in the export: weekdays of the leave × hours × rate; weekend-only leave counts its days
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_hol, wd, wd, 8);
  perform public.record_leave(org_a, ms, t_hol, wd + 3, wd + 4, 8);
  select count(*) into n from public.payroll_export(org_a, d - 30, d) x
    where x.membership_id = ms and x.leave_minutes = 1440 and x.leave_pence = 28800 and x.rota_minutes >= 450;
  if n <> 1 then raise exception 'PAYROLL CHECKS TEST FAILED: P5 leave in export'; end if;
  reset role;
  passed := passed + 1;

  -- P6 Clocked labour cost per day: hourly staff costed, others counted
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select count(*) into n from public.labour_cost_actual(org_a, loc, d - 3, d - 3) x
    where x.cost_pence = 9000 and x.costed_entries = 1 and x.uncosted_entries = 1;
  if n <> 1 then raise exception 'PAYROLL CHECKS TEST FAILED: P6 clocked labour cost'; end if;
  reset role;
  passed := passed + 1;

  -- P7 Another business gets nothing
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.payroll_checks(org_a, d - 30, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P7 cross-tenant checks'; end if;
  ok := false;
  begin perform * from public.labour_cost_actual(org_a, loc, d - 3, d);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P7 cross-tenant cost'; end if;
  ok := false;
  begin perform public.add_time_for_shift(sh);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PAYROLL CHECKS TEST FAILED: P7 cross-tenant add time'; end if;
  reset role;
  passed := passed + 1;

  raise exception 'PAYROLL CHECKS TESTS PASSED: % of 7 checks (all changes rolled back)', passed;
end $t$;
