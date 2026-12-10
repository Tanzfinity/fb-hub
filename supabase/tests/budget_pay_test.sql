-- Taventra Hub · budget pay for salaried staff (owner approval 10/12/2026).
-- docs/superpowers/specs/2026-12-10-budget-pay-and-reports-design.md (Part A),
-- docs/superpowers/plans/2026-12-10-budget-pay-part-a.md (Tasks 1 and 2).
-- Salaried people are costed at an hourly equivalent (yearly ÷ 52 ÷ contracted weekly hours) in
-- every labour-cost figure, for budgets and reports only. No contracted hours → uncosted.
-- The payroll export adds the salary for the pay period and, for irregular-hours staff not on
-- rolled-up holiday pay, holiday pay at the average of the last 52 paid weeks (up to 104 back).
-- Fixed week: Monday 02/03/2026 (GMT, before the clocks change).
-- Self-rolling-back. success → "BUDGET PAY TESTS PASSED (16/16)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid;
  people text[] := array['h', 's40', 'snone', 'szero', 'cc', 'rc', 'irr', 'gap', 'un', 'late'];
  who jsonb := '{}';
  pn text; u uuid; m uuid; ok boolean; k int; passed int := 0; rec record; v numeric; v2 numeric;
  c_a2 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_a1 text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  mon date := date '2026-03-02';
  t0 timestamptz := timestamptz '2026-03-02 09:00:00+00';
begin
  -- B1 The helper exists and is private
  if to_regprocedure('private.cost_rate_on(uuid, date)') is null then
    raise exception 'BUDGET PAY TEST FAILED: B1 private.cost_rate_on(uuid, date) does not exist';
  end if;
  if has_function_privilege('authenticated', 'private.cost_rate_on(uuid, date)', 'execute')
     or has_function_privilege('anon', 'private.cost_rate_on(uuid, date)', 'execute') then
    raise exception 'BUDGET PAY TEST FAILED: B1 private.cost_rate_on is reachable';
  end if;
  passed := passed + 1;

  -- Fixture: business A with the pay modules, business B (another owner).
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'bp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('BP Org A', 'bp-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('BP Org B', 'bp-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, mk.k from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality mk(k, i)
  order by i
  on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;

  foreach pn in array people loop
    u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'bp-' || pn || '-' || sfx || '@example.test', now(), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    select org_a, u, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
    returning id into m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, m, loc);
    who := who || jsonb_build_object(pn, m);
  end loop;

  -- Contracts: 40 h for s40, cc (30 h from Wednesday 04/03) and rc; none for snone; 0 for szero.
  insert into public.rota_people (membership_id, organisation_id, contracted_hours)
  select (who ->> x.k)::uuid, org_a, x.h from (values
    ('s40', 40::numeric), ('cc', 40), ('rc', 40), ('szero', 0)) x(k, h);
  insert into private.rota_contract_history (organisation_id, membership_id, effective_from, contracted_hours)
  values (org_a, (who ->> 'cc')::uuid, mon + 2, 30);
  -- Pay: £12.00 an hour; £31,200 a year; rc hourly then salary from Wednesday 04/03.
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  select org_a, (who ->> x.k)::uuid, x.ty, x.a, x.f from (values
    ('h', 'hourly', 1200, date '2025-01-01'), ('s40', 'salary', 3120000, date '2025-01-01'),
    ('snone', 'salary', 3120000, date '2025-01-01'), ('szero', 'salary', 3120000, date '2025-01-01'),
    ('cc', 'salary', 3120000, date '2025-01-01'), ('rc', 'hourly', 1200, date '2025-01-01'),
    ('rc', 'salary', 3120000, date '2026-03-04')) x(k, ty, a, f);

  -- B2 Hourly rate as it is; salary ÷ 52 ÷ contracted hours
  if private.cost_rate_on((who ->> 'h')::uuid, mon) is distinct from 1200
     or private.cost_rate_on((who ->> 's40')::uuid, mon) is distinct from 1500 then
    raise exception 'BUDGET PAY TEST FAILED: B2 hourly % salary %',
      private.cost_rate_on((who ->> 'h')::uuid, mon), private.cost_rate_on((who ->> 's40')::uuid, mon);
  end if;
  passed := passed + 1;

  -- B3 No contracted hours, or 0, gives no rate (never a guess, never a division by zero)
  if private.cost_rate_on((who ->> 'snone')::uuid, mon) is not null
     or private.cost_rate_on((who ->> 'szero')::uuid, mon) is not null then
    raise exception 'BUDGET PAY TEST FAILED: B3 salary without hours was costed';
  end if;
  passed := passed + 1;

  -- B4 The contract in force on the day is used
  v := private.cost_rate_on((who ->> 'cc')::uuid, mon);
  v2 := private.cost_rate_on((who ->> 'cc')::uuid, mon + 3);
  if v is distinct from 1500 or v2 is distinct from 2000 then
    raise exception 'BUDGET PAY TEST FAILED: B4 contract change Monday % Thursday %', v, v2;
  end if;
  passed := passed + 1;

  -- B5 The pay rate in force on the day is used
  v := private.cost_rate_on((who ->> 'rc')::uuid, mon);
  v2 := private.cost_rate_on((who ->> 'rc')::uuid, mon + 3);
  if v is distinct from 1200 or v2 is distinct from 1500 then
    raise exception 'BUDGET PAY TEST FAILED: B5 rate change Monday % Thursday %', v, v2;
  end if;
  passed := passed + 1;

  -- Shifts on Monday (8 h each) and a 4 h training shift on Tuesday for s40; clocked time on Monday.
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  select org_a, loc, (who ->> x)::uuid, t0, t0 + interval '8 hours' from unnest(array['h', 's40', 'snone']) x;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, is_training)
  values (org_a, loc, (who ->> 's40')::uuid, t0 + interval '1 day', t0 + interval '1 day 4 hours', true);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  select org_a, loc, (who ->> x)::uuid, t0, t0 + interval '8 hours', 'manager', 'approved'
  from unnest(array['h', 's40', 'snone']) x;

  -- B6 Rota cost: hourly 9,600 + salaried 12,000; the salaried person without hours is uncosted
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select * into rec from public.labour_cost(org_a, loc, mon, mon) ;
  reset role;
  if rec.cost_pence <> 21600 or rec.costed_shifts <> 2 or rec.uncosted_shifts <> 1 then
    raise exception 'BUDGET PAY TEST FAILED: B6 rota cost % costed % uncosted %',
      rec.cost_pence, rec.costed_shifts, rec.uncosted_shifts;
  end if;
  passed := passed + 1;

  -- B7 Training shifts of salaried people are costed apart
  set local role authenticated;
  select * into rec from public.labour_cost(org_a, loc, mon + 1, mon + 1);
  reset role;
  if rec.cost_pence <> 0 or rec.training_pence <> 6000 or rec.training_minutes <> 240 then
    raise exception 'BUDGET PAY TEST FAILED: B7 training cost % / % min (cost %)',
      rec.training_pence, rec.training_minutes, rec.cost_pence;
  end if;
  passed := passed + 1;

  -- B8 Clocked cost and the property breakdown include salaried people the same way
  set local role authenticated;
  select * into rec from public.labour_cost_actual(org_a, loc, mon, mon);
  reset role;
  if rec.cost_pence <> 21600 or rec.costed_entries <> 2 or rec.uncosted_entries <> 1 then
    raise exception 'BUDGET PAY TEST FAILED: B8 actual cost % costed % uncosted %',
      rec.cost_pence, rec.costed_entries, rec.uncosted_entries;
  end if;
  set local role authenticated;
  select * into rec from public.labour_cost_breakdown(org_a, mon, mon) where location_id = loc;
  reset role;
  if rec.cost_pence <> 21600 or rec.uncosted_entries <> 1 then
    raise exception 'BUDGET PAY TEST FAILED: B8 breakdown % uncosted %', rec.cost_pence, rec.uncosted_entries;
  end if;
  passed := passed + 1;

  -- B9 The training report costs a salaried trainee at the hourly equivalent
  set local role authenticated;
  select * into rec from public.training_report(org_a, mon, mon + 6) where membership_id = (who ->> 's40')::uuid;
  reset role;
  if rec.cost_pence is distinct from 6000::bigint then
    raise exception 'BUDGET PAY TEST FAILED: B9 training report cost %', rec.cost_pence;
  end if;
  passed := passed + 1;

  -- B10 Another business, or a session without two-step sign-in, is refused
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.labour_cost(org_a, loc, mon, mon);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'BUDGET PAY TEST FAILED: B10 another business read labour cost'; end if;
  perform set_config('request.jwt.claims', c_a1, true);
  set local role authenticated;
  ok := false;
  begin perform * from public.labour_cost_actual(org_a, loc, mon, mon);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'BUDGET PAY TEST FAILED: B10 labour cost read without two-step sign-in'; end if;
  passed := passed + 1;

  -- Holiday-rate fixture (Task 2). irr: irregular hours, £10.00 to 31/01/2025, £13.00 to
  -- 28/02/2026, £15.00 from 01/03/2026; one approved hour in each of the 52 weeks before
  -- 02/03/2026, one in week 60 (at £10.00, beyond the latest 52) and one in week 110 (too old).
  -- gap: £12.00, 2 h in every third week (10 paid weeks over 30), one in week 110, one unapproved.
  -- un: only unapproved time.
  insert into public.rota_people (membership_id, organisation_id, holiday_basis)
  values ((who ->> 'irr')::uuid, org_a, 'irregular');
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  select org_a, (who ->> x.k)::uuid, 'hourly', x.a, x.f from (values
    ('irr', 1000, date '2023-01-01'), ('irr', 1300, date '2025-02-01'), ('irr', 1500, date '2026-03-01'),
    ('gap', 1200, date '2023-01-01'), ('un', 1200, date '2023-01-01'),
    ('late', 1200, date '2026-01-07')) x(k, a, f);
  -- late: first pay rate from Wednesday 07/01/2026; 2 h on Monday 05/01 (no rate yet) and 2 h on
  -- Thursday 08/01, the same week. Only priced time counts towards the average.
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  select org_a, loc, (who ->> 'late')::uuid, x, x + interval '2 hours', 'manager', 'approved'
  from unnest(array[timestamptz '2026-01-05 09:00+00', timestamptz '2026-01-08 09:00+00']) x;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  select org_a, loc, (who ->> 'irr')::uuid, t0 - w * interval '7 days', t0 - w * interval '7 days' + interval '1 hour',
         'manager', 'approved'
  from unnest(array(select generate_series(1, 52)) || array[60, 110]) w;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  select org_a, loc, (who ->> 'gap')::uuid, t0 - w * interval '7 days', t0 - w * interval '7 days' + interval '2 hours',
         'manager', case when w = 1 then 'completed' else 'approved' end
  from unnest(array(select generate_series(3, 30, 3)) || array[1, 110]) w;
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method, status)
  select org_a, loc, (who ->> 'un')::uuid, t0 - w * interval '7 days', t0 - w * interval '7 days' + interval '3 hours',
         'manager', 'completed'
  from generate_series(1, 5) w;

  -- B11 The helper exists, is private, and averages the latest 52 paid weeks
  if to_regprocedure('private.holiday_rate(uuid, date)') is null then
    raise exception 'BUDGET PAY TEST FAILED: B11 private.holiday_rate(uuid, date) does not exist';
  end if;
  if has_function_privilege('authenticated', 'private.holiday_rate(uuid, date)', 'execute') then
    raise exception 'BUDGET PAY TEST FAILED: B11 private.holiday_rate is reachable';
  end if;
  select * into rec from private.holiday_rate((who ->> 'irr')::uuid, mon);
  if rec.rate_pence is distinct from 1300::numeric or rec.weeks is distinct from 52 then
    raise exception 'BUDGET PAY TEST FAILED: B11 rate % over % weeks', rec.rate_pence, rec.weeks;
  end if;
  passed := passed + 1;

  -- B12 Weeks without pay are skipped; time older than 104 weeks and unapproved time are left out
  select * into rec from private.holiday_rate((who ->> 'gap')::uuid, mon);
  if rec.rate_pence is distinct from 1200::numeric or rec.weeks is distinct from 10 then
    raise exception 'BUDGET PAY TEST FAILED: B12 rate % over % weeks', rec.rate_pence, rec.weeks;
  end if;
  passed := passed + 1;

  select * into rec from private.holiday_rate((who ->> 'late')::uuid, mon);
  if rec.rate_pence is distinct from 1200::numeric or rec.weeks is distinct from 1 then
    raise exception 'BUDGET PAY TEST FAILED: B12 unpriced time lowered the rate: % over % weeks', rec.rate_pence, rec.weeks;
  end if;
  -- B13 No approved paid weeks: no rate
  select * into rec from private.holiday_rate((who ->> 'un')::uuid, mon);
  if rec.rate_pence is not null or coalesce(rec.weeks, 0) <> 0 then
    raise exception 'BUDGET PAY TEST FAILED: B13 rate % over % weeks', rec.rate_pence, rec.weeks;
  end if;
  passed := passed + 1;

  -- Approved holiday of 8 h on Tuesday 03/03 for irr, h (fixed hours) and s40 (salaried).
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  foreach pn in array array['irr', 'h', 's40'] loop
    perform public.record_leave(org_a, (who ->> pn)::uuid,
      (select id from public.leave_types where organisation_id = org_a and system_key = 'holiday'), mon + 1, mon + 1, 8);
  end loop;
  reset role;

  -- B14 Irregular-hours holiday is paid at the 52-week rate, not today's rate
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  select * into rec from public.payroll_export(org_a, mon, mon + 6) where membership_id = (who ->> 'irr')::uuid;
  reset role;
  if rec.holiday_rate_pence is distinct from 1300 or rec.holiday_weeks is distinct from 52
     or rec.holiday_pence is distinct from 10400::bigint then
    raise exception 'BUDGET PAY TEST FAILED: B14 holiday rate % weeks % pay %',
      rec.holiday_rate_pence, rec.holiday_weeks, rec.holiday_pence;
  end if;
  passed := passed + 1;

  -- B15 Fixed-hours and salaried staff get no 52-week figure; nor does anyone on rolled-up pay
  set local role authenticated;
  select count(*) into k from public.payroll_export(org_a, mon, mon + 6)
  where membership_id in ((who ->> 'h')::uuid, (who ->> 's40')::uuid)
    and holiday_rate_pence is null and holiday_pence = 0;
  reset role;
  if k <> 2 then raise exception 'BUDGET PAY TEST FAILED: B15 fixed or salaried staff got a 52-week holiday rate'; end if;
  insert into private.rolled_up_holiday_pay_changes (organisation_id, effective_from, rolled_up)
  values (org_a, date '2026-01-01', true);
  set local role authenticated;
  select count(*) into k from public.payroll_export(org_a, mon, mon + 6)
  where membership_id = (who ->> 'irr')::uuid and (holiday_rate_pence is not null or holiday_pence <> 0);
  reset role;
  if k <> 0 then raise exception 'BUDGET PAY TEST FAILED: B15 rolled-up holiday pay was paid again'; end if;
  delete from private.rolled_up_holiday_pay_changes where organisation_id = org_a;
  passed := passed + 1;

  -- B16 Salary for the pay period: monthly ÷ 12, weekly ÷ 52; gross stays hourly-only
  set local role authenticated;
  select * into rec from public.payroll_export(org_a, mon, mon + 6) where membership_id = (who ->> 's40')::uuid;
  reset role;
  if rec.salary_period_pence is distinct from 260000::bigint or rec.gross_pence <> 0 then
    raise exception 'BUDGET PAY TEST FAILED: B16 monthly salary % gross %', rec.salary_period_pence, rec.gross_pence;
  end if;
  insert into public.rota_settings (organisation_id, holiday_pay_period) values (org_a, 'weekly')
  on conflict (organisation_id) do update set holiday_pay_period = 'weekly';
  set local role authenticated;
  select * into rec from public.payroll_export(org_a, mon, mon + 6) where membership_id = (who ->> 's40')::uuid;
  reset role;
  if rec.salary_period_pence is distinct from 60000::bigint then
    raise exception 'BUDGET PAY TEST FAILED: B16 weekly salary %', rec.salary_period_pence;
  end if;
  set local role authenticated;
  select * into rec from public.payroll_export(org_a, mon, mon + 6) where membership_id = (who ->> 'h')::uuid;
  reset role;
  if rec.salary_period_pence is distinct from 0::bigint then
    raise exception 'BUDGET PAY TEST FAILED: B16 hourly person has a salary %', rec.salary_period_pence;
  end if;
  passed := passed + 1;

  raise exception 'BUDGET PAY TESTS PASSED (%/16)', passed;
end
$t$;
