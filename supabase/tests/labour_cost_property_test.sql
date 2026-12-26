-- Taventra Hub · labour cost only for a property the person can open.
-- A person with pay.manage and two-step sign-in, but one property, must not read another
-- property's wage totals from labour_cost() or labour_cost_actual().
-- Self-rolling-back. success → "LABOUR COST PROPERTY TESTS PASSED (5/5)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uw uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; alpha uuid; beta uuid; rol uuid; mm uuid; mw uuid; passed int := 0; loc uuid; f text; n int;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text;
  t0 timestamptz := timestamptz '2026-03-02 09:00:00+00';
  d date := date '2026-03-02';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'lcp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, uw]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org from public.create_organisation('LCP Org', 'lcp-' || sfx, '{restaurant}', 'Alpha');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org, mk.k from unnest(array['staff','rota','time_attendance','hr_pay']) with ordinality mk(k, i) order by i
  on conflict do nothing;
  select id into alpha from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Beta') returning id into beta;
  insert into public.roles (organisation_id, key, name) values (org, 'pay_one_' || sfx, 'Pay, one property') returning id into rol;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, rol, 'pay.manage');
  insert into public.memberships (organisation_id, user_id, role_id) values (org, um, rol) returning id into mm;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, uw, r.id from public.roles r where r.organisation_id = org and r.key = 'team_member' returning id into mw;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org, mm, alpha), (org, mw, alpha), (org, mw, beta);
  insert into private.pay_rates (organisation_id, membership_id, pay_type, amount_pence, effective_from)
  values (org, mw, 'hourly', 1300, date '2025-01-01');
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  values (org, alpha, mw, t0, t0 + interval '2 hours', 0), (org, beta, mw, t0 + interval '5 hours', t0 + interval '8 hours', 0);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method)
  values (org, alpha, mw, t0, t0 + interval '2 hours', 'manager'), (org, beta, mw, t0 + interval '5 hours', t0 + interval '8 hours', 'manager');

  -- L1 The owner reads both properties, from both functions
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  foreach f in array array['labour_cost', 'labour_cost_actual'] loop
    execute format('select sum(cost_pence) from public.%I(%L, %L, %L, %L)', f, org, alpha, d, d) into n;
    if n is distinct from 2600 then raise exception 'LABOUR COST PROPERTY TEST FAILED: L1 % alpha %', f, n; end if;
    execute format('select sum(cost_pence) from public.%I(%L, %L, %L, %L)', f, org, beta, d, d) into n;
    if n is distinct from 3900 then raise exception 'LABOUR COST PROPERTY TEST FAILED: L1 % beta %', f, n; end if;
  end loop;
  passed := passed + 1;
  -- L2 Somebody at Alpha with pay access still reads Alpha
  perform set_config('request.jwt.claims', c_m, true);
  foreach f in array array['labour_cost', 'labour_cost_actual'] loop
    execute format('select sum(cost_pence) from public.%I(%L, %L, %L, %L)', f, org, alpha, d, d) into n;
    if n is distinct from 2600 then raise exception 'LABOUR COST PROPERTY TEST FAILED: L2 % %', f, n; end if;
  end loop;
  passed := passed + 1;
  -- L3, L4 but not Beta; L5 nor a missing property
  foreach f in array array['labour_cost', 'labour_cost_actual'] loop
    begin
      execute format('select sum(cost_pence) from public.%I(%L, %L, %L, %L)', f, org, beta, d, d) into n;
      raise exception 'LABOUR COST PROPERTY TEST FAILED: L3/L4 % gave another property''s total (%)', f, n;
    exception when insufficient_privilege then passed := passed + 1;
    end;
  end loop;
  begin
    perform * from public.labour_cost(org, null, d, d);
    raise exception 'LABOUR COST PROPERTY TEST FAILED: L5 no property was accepted';
  exception when insufficient_privilege then passed := passed + 1;
  end;
  reset role;
  raise exception 'LABOUR COST PROPERTY TESTS PASSED (%/5)', passed;
end;
$t$;
