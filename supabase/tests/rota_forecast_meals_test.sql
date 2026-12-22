-- Taventra Hub · Rota guests per meal: breakfast, lunch and dinner covers on the
-- demand forecast. Who writes them, range checks, isolation, no anon access.
-- Self-rolling-back. success → "ROTA FORECAST MEALS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; kitchen uuid; mm uuid; mk uuid;
  n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  mon date := (date_trunc('week', (now() at time zone 'Europe/London'))::date + 14);
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rfm-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Meals A', 'rfm-a-' || sfx, '{restaurant}', 'Site A');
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
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Meals B', 'rfm-b-' || sfx, '{restaurant}', 'Site B');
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
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
  order by i on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (uk, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, null), (org_a, mk, loc, kitchen);

  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;

  -- M1 A manager of the whole property (a department's manager may not, 20261222210030) sets breakfast, lunch and dinner covers and changes them
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.rota_forecasts (organisation_id, location_id, day, breakfast_covers, lunch_covers, dinner_covers)
  values (org_a, loc, mon, 24, 45, 80);
  update public.rota_forecasts set dinner_covers = 90 where location_id = loc and day = mon;
  reset role;
  if (select (breakfast_covers, lunch_covers, dinner_covers)::text from public.rota_forecasts where location_id = loc and day = mon) <> '(24,45,90)' then
    raise exception 'ROTA FORECAST MEALS TEST FAILED: M1 manager could not set meal covers';
  end if;
  passed := passed + 1;

  -- M2 Covers must be 0 to 100000; empty is allowed
  n := 0;
  begin insert into public.rota_forecasts (organisation_id, location_id, day, lunch_covers) values (org_a, loc, mon + 1, -1);
  exception when check_violation then n := n + 1; end;
  begin insert into public.rota_forecasts (organisation_id, location_id, day, dinner_covers) values (org_a, loc, mon + 1, 100001);
  exception when check_violation then n := n + 1; end;
  begin insert into public.rota_forecasts (organisation_id, location_id, day, breakfast_covers) values (org_a, loc, mon + 1, 100001);
  exception when check_violation then n := n + 1; end;
  insert into public.rota_forecasts (organisation_id, location_id, day, covers) values (org_a, loc, mon + 2, 50);
  if n <> 3 or (select breakfast_covers from public.rota_forecasts where location_id = loc and day = mon + 2) is not null then
    raise exception 'ROTA FORECAST MEALS TEST FAILED: M2 range checks (% of 3 refused)', n;
  end if;
  passed := passed + 1;

  -- M3 A team member sees no covers and cannot set them
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.rota_forecasts;
  ok := false;
  begin insert into public.rota_forecasts (organisation_id, location_id, day, dinner_covers) values (org_a, loc, mon + 3, 10);
  exception when insufficient_privilege then ok := true; end;
  update public.rota_forecasts set dinner_covers = 1 where location_id = loc;
  reset role;
  if n <> 0 or not ok or (select dinner_covers from public.rota_forecasts where location_id = loc and day = mon) <> 90 then
    raise exception 'ROTA FORECAST MEALS TEST FAILED: M3 team member saw or changed covers (%)', n;
  end if;
  passed := passed + 1;

  -- M4 A department manager cannot set covers at a property they are not assigned to
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_forecasts (organisation_id, location_id, day, dinner_covers) values (org_a, loc2, mon, 10);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA FORECAST MEALS TEST FAILED: M4 department manager wrote another site'; end if;
  passed := passed + 1;

  -- M5 Another organisation sees and changes nothing; anon has no access to the new columns
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select count(*) into n from public.rota_forecasts where organisation_id = org_a;
  ok := false;
  begin insert into public.rota_forecasts (organisation_id, location_id, day, dinner_covers) values (org_a, loc, mon + 4, 5);
  exception when insufficient_privilege then ok := true; end;
  update public.rota_forecasts set lunch_covers = 1 where organisation_id = org_a;
  reset role;
  if n <> 0 or not ok or (select lunch_covers from public.rota_forecasts where location_id = loc and day = mon) <> 45
     or has_column_privilege('anon', 'public.rota_forecasts', 'dinner_covers', 'select')
     or has_column_privilege('anon', 'public.rota_forecasts', 'breakfast_covers', 'insert') then
    raise exception 'ROTA FORECAST MEALS TEST FAILED: M5 cross-organisation or anon access (%)', n;
  end if;
  passed := passed + 1;

  raise exception 'ROTA FORECAST MEALS TESTS PASSED (%/5)', passed;
end;
$t$;
