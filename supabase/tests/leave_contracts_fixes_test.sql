-- Taventra Hub · Leave by contract type: review C fixes (10/12/2026).
-- F1  I1  a confirmed sick record: staff only say "I'm back" (open end, not after today); 42501
--         otherwise; a manager may still edit; every change is logged
-- F2  m1  one return-date limit with a friendly message
-- F3  m2  "I'm off sick today" works when the business made the sick type need a reason
-- F4  I7  a bank holiday inside a holiday on a working day is paid once; on a day off, nothing;
--         a bank holiday booking over it is refused; no day is ever paid twice
-- F5  I2  SSP stops after 28 weeks of a linked period, and says so
-- F6  I3  continued and linked sickness keep the first period's average weekly earnings
-- F7  I4  average weekly earnings include holiday pay; new starters use the weeks they were paid
-- F8  I5  rolled-up holiday pay is dated: past periods never change; a balance built up before
--         it is still paid; worked pay after it carries 12.07%
-- F9  I6  contract changes are dated: past pay keeps the contract in force then; not backdated
--         before the current pay period; the facts carry the dated contracts and employment dates
-- F10 m3  SSP qualifying days default to Monday to Friday (weekend-only sickness: none)
-- F11 m5  agency workers: no SSP estimate, labelled
-- F12 m13 planned unpaid leave is not in the absence report
-- Self-rolling-back. success → "LEAVE CONTRACTS FIXES TESTS PASSED (n/13)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid();  -- owner (all locations)
  uk uuid := gen_random_uuid();  -- kitchen department manager
  us uuid := gen_random_uuid();  -- ms: kitchen, full time 40 h Mon–Fri, £12
  un uuid := gen_random_uuid();  -- mn: kitchen, part time 12 h Mon–Wed, £12 (low earner)
  ut uuid := gen_random_uuid();  -- mt: kitchen, salaried £52,000
  uq uuid := gen_random_uuid();  -- mq: kitchen, full time 40 h, £12 (continued sickness)
  uh uuid := gen_random_uuid();  -- mh: kitchen, new starter 40 h, £12
  uc uuid := gen_random_uuid();  -- mc: kitchen, casual, £10
  ug uuid := gen_random_uuid();  -- mg: kitchen, agency
  ux uuid := gen_random_uuid();  -- mx: kitchen, 40 h Tue–Sat, £12
  uw uuid := gen_random_uuid();  -- mw: kitchen, 40 h, no working days set, £12
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; loc uuid; dk uuid;
  ma uuid; mk uuid; ms uuid; mn uuid; mt uuid; mq uuid; mh uuid; mc uuid; mg uuid; mx uuid; mw uuid;
  t_hol uuid; t_unpaid uuid; t_sick uuid; t_noshow uuid; t_bank uuid;
  sk uuid; td date; wk date; cw date; bh date; s0 date; n int; n2 int; ok boolean; passed int := 0;
  s text; j jsonb; arr text[]; big bigint;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_n text := json_build_object('sub', un, 'role', 'authenticated')::text;
  r record;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lf-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, uk, us, un, ut, uq, uh, uc, ug, ux, uw]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('LF Org', 'lf-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', m.key, 'manual' from public.modules m where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['staff', 'rota', 'time_attendance', 'hr_pay']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  td := private.org_today(org_a);
  wk := td - 35 - (extract(isodow from td)::int - 1);   -- a Monday five to six weeks ago
  cw := td - (extract(isodow from td)::int - 1);        -- this Monday
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r2.id
  from (values (uk, 'department_manager'), (us, 'team_member'), (un, 'team_member'), (ut, 'team_member'),
               (uq, 'team_member'), (uc, 'team_member'), (ug, 'team_member'), (ux, 'team_member'),
               (uw, 'team_member')) x(u, k)
  join public.roles r2 on r2.organisation_id = org_a and r2.key = x.k;
  insert into public.memberships (organisation_id, user_id, role_id, starts_on)
  select org_a, uh, r2.id, wk - 14 from public.roles r2 where r2.organisation_id = org_a and r2.key = 'team_member';
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mn from public.memberships where organisation_id = org_a and user_id = un;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mq from public.memberships where organisation_id = org_a and user_id = uq;
  select id into mh from public.memberships where organisation_id = org_a and user_id = uh;
  select id into mc from public.memberships where organisation_id = org_a and user_id = uc;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into mx from public.memberships where organisation_id = org_a and user_id = ux;
  select id into mw from public.memberships where organisation_id = org_a and user_id = uw;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, x, loc, dk from unnest(array[mk, ms, mn, mt, mq, mh, mc, mg, mx, mw]) x;
  insert into public.staff_profiles (membership_id, organisation_id, employment_type)
  values (ms, org_a, 'full_time'), (mn, org_a, 'part_time'), (mt, org_a, 'full_time'), (mq, org_a, 'full_time'),
         (mh, org_a, 'full_time'), (mc, org_a, 'casual'), (mg, org_a, 'agency'), (mx, org_a, 'full_time'),
         (mw, org_a, 'full_time');
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  select org_a, x, 'hourly', 1200, td - 400 from unnest(array[ms, mn, mq, mh, mx, mw]) x;
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org_a, mt, 'salary', 5200000, td - 400), (org_a, mc, 'hourly', 1000, td - 400),
         (org_a, mg, 'hourly', 1100, td - 400);
  insert into public.rota_people (membership_id, organisation_id, contracted_hours, working_days)
  values (ms, org_a, 40, '{1,2,3,4,5}'), (mn, org_a, 12, '{1,2,3}'), (mt, org_a, 40, '{1,2,3,4,5}'),
         (mq, org_a, 40, '{1,2,3,4,5}'), (mh, org_a, 40, '{1,2,3,4,5}'), (mx, org_a, 40, '{2,3,4,5,6}'),
         (mw, org_a, 40, null);
  -- Weekly pay (paydays on Sundays); the leave year starts at least ten weeks ago.
  insert into public.rota_settings (organisation_id, holiday_pay_period, leave_year_start_month)
  values (org_a, 'weekly', extract(month from td - 300)::int)
  on conflict (organisation_id) do update set holiday_pay_period = 'weekly',
    leave_year_start_month = extract(month from td - 300)::int;
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  select id into t_unpaid from public.leave_types where organisation_id = org_a and system_key = 'unpaid';
  select id into t_sick from public.leave_types where organisation_id = org_a and system_key = 'sick';
  select id into t_noshow from public.leave_types where organisation_id = org_a and system_key = 'no_show';
  select id into t_bank from public.leave_types where organisation_id = org_a and system_key = 'bank_holiday';

  -- F1 (I1) ---------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  sk := public.report_sick(org_a);
  reset role;
  if not (select sick_open from public.leave_requests where id = sk) then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 a sick report starts with an open end';
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.decide_request('leave', sk, true);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_sick_return(sk, td + 40);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 staff extended a confirmed record'; end if;
  ok := false;
  begin perform public.set_sick_return(sk, td + 2);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 staff set an end after today'; end if;
  perform public.set_sick_return(sk, td + 1);   -- "I'm back" tomorrow: off today only
  ok := false;
  begin perform public.set_sick_return(sk, td + 1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 staff changed a record a second time'; end if;
  reset role;
  select status, ends_on into s, bh from public.leave_requests where id = sk;
  if s <> 'approved' or bh <> td or (select sick_open from public.leave_requests where id = sk) then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 I''m back (status %, ends %)', s, bh;
  end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.set_sick_return(sk, td + 3);
  reset role;
  select status, ends_on into s, bh from public.leave_requests where id = sk;
  if s <> 'approved' or bh <> td + 2 then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 manager edit (status %, ends %)', s, bh;
  end if;
  select count(*) into n from public.leave_request_events where request_id = sk and event = 'dates_changed';
  if n <> 2 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F1 changes logged %', n; end if;
  passed := passed + 1;

  -- F2 (minor 1) ------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_sick_return(sk, td + 70);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F2 return limit message'; end if;
  reset role;
  passed := passed + 1;

  -- F3 (minor 2) ------------------------------------------------------------------------------
  update public.leave_types set reason_required = true where id = t_sick;
  perform set_config('request.jwt.claims', c_n, true);
  set local role authenticated;
  perform public.report_sick(org_a);
  reset role;
  update public.leave_types set reason_required = false where id = t_sick;
  passed := passed + 1;

  -- F4 (I7) -----------------------------------------------------------------------------------
  bh := wk - 21;   -- a Monday
  insert into public.bank_holidays (organisation_id, holiday_on, name) values (org_a, bh, 'Test bank holiday');
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_hol, bh, bh + 4);
  perform public.record_leave(org_a, mx, t_hol, bh, bh + 5);
  ok := false;
  begin perform public.record_leave(org_a, ms, t_bank, bh, bh);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F4 a second booking on the bank holiday'; end if;
  reset role;
  select count(*), count(distinct leave_date), sum(minutes) into n, n2, big
  from private.paid_leave_days(org_a, bh - 7, bh + 13) where membership_id = ms;
  if n <> 5 or n2 <> 5 or big <> 2400 then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F4 working-day bank holiday paid once (% rows, % days, % min)', n, n2, big;
  end if;
  select count(*), sum(minutes) into n, big from private.paid_leave_days(org_a, bh - 7, bh + 13) where membership_id = mx;
  if n <> 5 or big <> 2400 or exists (select 1 from private.paid_leave_days(org_a, bh, bh) where membership_id = mx) then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F4 bank holiday on a day off (% rows, % min)', n, big;
  end if;
  if exists (select 1 from private.paid_leave_days(org_a, td - 300, td + 60)
             group by membership_id, leave_date having count(*) > 1) then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F4 a day paid twice';
  end if;
  passed := passed + 1;

  -- F5 (I2) -----------------------------------------------------------------------------------
  s0 := cw + 70;   -- a Monday, after 06/04/2026
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  for n in 0..3 loop
    perform public.record_leave(org_a, mt, t_sick, s0 + n * 61, s0 + n * 61 + 60);
  end loop;
  select e.sick_days, e.ssp_days, e.ssp_estimate_pence into n, n2, big
  from public.payroll_export(org_a, s0 + 175, s0 + 188) e where e.membership_id = mt;
  if n <> 10 or n2 <> 10 or big <> 24650 then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F5 weeks 26-27 (% sick, % ssp, % p)', n, n2, big;
  end if;
  select e.sick_days, e.ssp_days, coalesce(e.ssp_estimate_pence, 0), e.ssp_notes into n, n2, big, arr
  from public.payroll_export(org_a, s0 + 203, s0 + 216) e where e.membership_id = mt;
  if n <> 10 or n2 <> 0 or big <> 0 or not ('max_28_weeks' = any (arr)) then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F5 weeks 30-31 (% sick, % ssp, % p, %)', n, n2, big, arr;
  end if;
  reset role;
  passed := passed + 1;

  -- F6 (I3) -----------------------------------------------------------------------------------
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, mq, (wk - 56 + i) + time '09:00', (wk - 56 + i) + time '17:00', 'manager', 'approved', 0
  from generate_series(0, 55) i where extract(isodow from wk - 56 + i) < 6;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, mq, t_sick, wk, wk + 60);
  perform public.record_leave(org_a, mq, t_sick, wk + 61, wk + 90);
  perform public.record_leave(org_a, mq, t_sick, wk + 119, wk + 125);   -- 28 days later: linked
  select e.ssp_estimate_pence into big from public.payroll_export(org_a, wk, wk + 6) e where e.membership_id = mq;
  if big is distinct from 12325 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F6 first week %', big; end if;
  select e.ssp_estimate_pence into big from public.payroll_export(org_a, wk + 63, wk + 69) e where e.membership_id = mq;
  if big is distinct from 12325 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F6 continuation week %', big; end if;
  select e.ssp_estimate_pence into big from public.payroll_export(org_a, wk + 119, wk + 125) e where e.membership_id = mq;
  if big is distinct from 12325 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F6 linked period %', big; end if;
  reset role;
  passed := passed + 1;

  -- F7 (I4) -----------------------------------------------------------------------------------
  -- mh started two weeks before falling sick: £480 a week → £123.25.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, mh, (wk - 14 + i) + time '09:00', (wk - 14 + i) + time '17:00', 'manager', 'approved', 0
  from generate_series(0, 13) i where extract(isodow from wk - 14 + i) < 6;
  -- mn: four weeks worked (£144 a week) then four weeks of paid holiday (£576): AWE £144.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, mn, (wk - 56 + i) + time '09:00', (wk - 56 + i) + time '13:00', 'manager', 'approved', 0
  from generate_series(0, 27) i where extract(isodow from wk - 56 + i) < 4;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, mn, t_hol, wk - 28, wk - 1);
  perform public.record_leave(org_a, mh, t_sick, wk, wk + 4);
  perform public.record_leave(org_a, mn, t_sick, wk, wk + 4);
  select e.ssp_estimate_pence into big from public.payroll_export(org_a, wk, wk + 6) e where e.membership_id = mh;
  if big is distinct from 12325 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F7 new starter %', big; end if;
  select e.ssp_estimate_pence into big from public.payroll_export(org_a, wk, wk + 6) e where e.membership_id = mn;
  if big is distinct from 11520 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F7 holiday pay in AWE %', big; end if;
  reset role;
  passed := passed + 1;

  -- F8 (I5) -----------------------------------------------------------------------------------
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, mc, d + time '08:00', d + time '18:00', 'manager', 'approved', 0
  from (select cw - 14 + i as d from generate_series(0, 4) i union all select cw - 7 + i from generate_series(0, 4) i) x;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select e.gross_pence, e.rolled_up_pence into big, n from public.payroll_export(org_a, cw - 14, cw - 1) e where e.membership_id = mc;
  if big <> 100000 or n <> 0 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F8 before (% gross, % rolled)', big, n; end if;
  ok := false;
  begin update public.rota_settings set rolled_up_holiday_pay = true, rolled_up_from = cw - 7 where organisation_id = org_a;
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F8 a past pay period changed'; end if;
  update public.rota_settings set rolled_up_holiday_pay = true, rolled_up_from = cw + 7 where organisation_id = org_a;
  select e.gross_pence, e.rolled_up_pence into big, n from public.payroll_export(org_a, cw - 14, cw - 1) e where e.membership_id = mc;
  if big <> 100000 or n <> 0 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F8 past period after (% gross, % rolled)', big, n; end if;
  perform public.record_leave(org_a, mc, t_hol, cw + 8, cw + 9);
  -- 100 h worked before: 12.07 h of balance, still paid as holiday (8 h, then 4.07 h).
  select e.leave_minutes into n from public.payroll_export(org_a, cw + 7, cw + 13) e where e.membership_id = mc;
  if n is distinct from 724 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F8 balance paid %', n; end if;
  select r2.rolled_up_from into bh from public.rota_settings r2 where r2.organisation_id = org_a;
  if bh <> cw + 7 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F8 effective date shown'; end if;
  reset role;
  -- A change made earlier (fixture): worked pay after it carries 12.07%, before it none.
  insert into private.rolled_up_holiday_pay_changes (organisation_id, effective_from, rolled_up)
  values (org_a, cw - 7, true);
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select e.rolled_up_pence into n from public.payroll_export(org_a, cw - 14, cw - 1) e where e.membership_id = mc;
  if n <> 6035 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F8 rolled-up pay %', n; end if;
  reset role;
  delete from private.rolled_up_holiday_pay_changes where organisation_id = org_a and effective_from = cw - 7;
  passed := passed + 1;

  -- F9 (I6) -----------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, ms, t_hol, wk - 14, wk - 10);
  select e.leave_minutes into n from public.payroll_export(org_a, wk - 14, wk - 8) e where e.membership_id = ms;
  if n <> 2400 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F9 before %', n; end if;
  ok := false;
  begin update public.rota_people set contracted_hours = 20, contract_from = cw - 7 where membership_id = ms;
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F9 backdated contract change'; end if;
  update public.rota_people set contracted_hours = 20, contract_from = cw where membership_id = ms;
  select e.leave_minutes into n from public.payroll_export(org_a, wk - 14, wk - 8) e where e.membership_id = ms;
  if n <> 2400 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F9 past pay changed %', n; end if;
  perform public.record_leave(org_a, ms, t_hol, cw + 14, cw + 14);
  select f.facts into j from public.leave_entitlement_facts(org_a, array[ms]) f;
  reset role;
  select sum(minutes) into n from private.paid_leave_days(org_a, cw + 14, cw + 14) where membership_id = ms;
  if n <> 240 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F9 new contract day %', n; end if;
  if jsonb_array_length(j -> 'contracts') <> 2 or not (j ? 'startsOn') or not (j ? 'rolledUpChanges') then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F9 facts %', j;
  end if;
  passed := passed + 1;

  -- F10 (minor 3) -----------------------------------------------------------------------------
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status, break_minutes_override)
  select org_a, loc, mw, (wk - 56 + i) + time '09:00', (wk - 56 + i) + time '17:00', 'manager', 'approved', 0
  from generate_series(0, 55) i where extract(isodow from wk - 56 + i) < 6;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, mw, t_sick, wk + 5, wk + 6);   -- Saturday and Sunday
  select coalesce(e.sick_days, 0), coalesce(e.ssp_days, 0) into n, n2
  from public.payroll_export(org_a, wk, wk + 6) e where e.membership_id = mw;
  if coalesce(n, 0) <> 0 or coalesce(n2, 0) <> 0 then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F10 weekend sickness (% sick, % ssp)', n, n2;
  end if;
  reset role;
  passed := passed + 1;

  -- F11 (minor 5) -----------------------------------------------------------------------------
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, mg, t_sick, wk, wk + 4);
  select e.sick_days, e.ssp_estimate_pence, e.ssp_notes into n, big, arr
  from public.payroll_export(org_a, wk, wk + 6) e where e.membership_id = mg;
  if n <> 5 or big is not null or not ('agency' = any (arr)) then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F11 agency (% days, % p, %)', n, big, arr;
  end if;
  reset role;
  passed := passed + 1;

  -- F12 (minor 13) ----------------------------------------------------------------------------
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.record_leave(org_a, mx, t_unpaid, wk + 1, wk + 2, null, 'Planned');
  perform public.record_leave(org_a, mx, t_noshow, wk + 3, wk + 3);
  select count(*) filter (where leave_type_id = t_unpaid), count(*) filter (where leave_type_id = t_noshow)
    into n, n2 from public.absence_report(org_a, wk, wk + 6) where membership_id = mx;
  if n <> 0 or n2 <> 1 then raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F12 (% unpaid, % no-show)', n, n2; end if;
  reset role;
  passed := passed + 1;

  -- F13 (leave in the next leave year is carried separately, never counted in this one) ----------
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select f.facts into j from public.leave_entitlement_facts(org_a, array[mt]) f;
  n := jsonb_array_length(j -> 'requests');
  if jsonb_array_length(j -> 'laterRequests') is distinct from 0 then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F13 before %', j -> 'laterRequests';
  end if;
  -- In the next leave year, from its first day.
  bh := (date_trunc('year', (now() at time zone 'Europe/London')) + make_interval(months => (j ->> 'leaveYearStartMonth')::int - 1))::date;
  if bh <= (now() at time zone 'Europe/London')::date then bh := (bh + interval '1 year')::date; end if;
  -- Their sickness above may still run into it: then the day after that.
  bh := greatest(bh, (select max(l.ends_on) + 1 from public.leave_requests l where l.membership_id = mt));
  perform public.record_leave(org_a, mt, t_hol, bh, bh + 1);
  select f.facts into j from public.leave_entitlement_facts(org_a, array[mt]) f;
  if jsonb_array_length(j -> 'requests') <> n or jsonb_array_length(j -> 'laterRequests') <> 1
     or j #>> '{laterRequests,0,startsOn}' <> bh::text or j #>> '{laterRequests,0,status}' <> 'approved' then
    raise exception 'LEAVE CONTRACTS FIXES TEST FAILED: F13 % %', j -> 'requests', j -> 'laterRequests';
  end if;
  reset role;
  passed := passed + 1;

  raise exception 'LEAVE CONTRACTS FIXES TESTS PASSED (%/13)', passed;
end $t$;
