-- Taventra Hub · budget pay for salaried staff (owner approval 10/12/2026).
-- docs/superpowers/specs/2026-12-10-budget-pay-and-reports-design.md (Part A),
-- docs/superpowers/plans/2026-12-10-budget-pay-part-a.md (Task 1).
-- Salaried people are costed at an hourly equivalent (yearly ÷ 52 ÷ contracted weekly hours) in
-- every labour-cost figure, for budgets and reports only. No contracted hours → uncosted.
-- Fixed week: Monday 02/03/2026 (GMT, before the clocks change).
-- Self-rolling-back. success → "BUDGET PAY TESTS PASSED (10/10)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid;
  people text[] := array['h', 's40', 'snone', 'szero', 'cc', 'rc'];
  who jsonb := '{}';
  pn text; u uuid; m uuid; ok boolean; passed int := 0; rec record; v numeric; v2 numeric;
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

  raise exception 'BUDGET PAY TESTS PASSED (%/10)', passed;
end
$t$;
