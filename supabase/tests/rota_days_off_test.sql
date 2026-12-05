-- Taventra Hub · Rota days off tests: who can mark, see and remove a day off,
-- department scoping, no self-service, uniqueness and isolation.
-- Self-rolling-back. success → "ROTA DAYS OFF TESTS PASSED". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uk uuid := gen_random_uuid();
  ubr uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; bar uuid; mo uuid; mm uuid; mk uuid; mb uuid;
  n int; ok boolean; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_br text := json_build_object('sub', ubr, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  d date := (now() at time zone 'Europe/London')::date + 3;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'doff-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uk, ubr, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Days Off A', 'doff-a-' || sfx, '{restaurant}', 'Site A');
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
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Days Off B', 'doff-b-' || sfx, '{restaurant}', 'Site B');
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
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o cross join unnest(array['staff','rota']) with ordinality m(m, i)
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

  -- O1 The Kitchen manager marks a day off for a Kitchen team member
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.rota_days_off (organisation_id, membership_id, day) values (org_a, mk, d);
  select count(*) into n from public.rota_days_off where membership_id = mk;
  reset role;
  if n <> 1 then raise exception 'ROTA DAYS OFF TEST FAILED: O1 manager sees % days off', n; end if;
  passed := passed + 1;

  -- O2 ...but not for someone in the Bar
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_days_off (organisation_id, membership_id, day) values (org_a, mb, d);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA DAYS OFF TEST FAILED: O2 Kitchen manager marked a Bar day off'; end if;
  passed := passed + 1;

  -- O3 A team member cannot mark their own day off
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_days_off (organisation_id, membership_id, day) values (org_a, mk, d + 1);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA DAYS OFF TEST FAILED: O3 team member marked their own day off'; end if;
  passed := passed + 1;

  -- O4 The person sees their own day off; a colleague does not
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.rota_days_off where organisation_id = org_a;
  reset role;
  if n <> 1 then raise exception 'ROTA DAYS OFF TEST FAILED: O4 person sees % own days off', n; end if;
  perform set_config('request.jwt.claims', c_br, true);
  set local role authenticated;
  select count(*) into n from public.rota_days_off where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'ROTA DAYS OFF TEST FAILED: O4 colleague sees % days off', n; end if;
  passed := passed + 1;

  -- O5 The same day cannot be marked twice
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_days_off (organisation_id, membership_id, day) values (org_a, mk, d);
  exception when unique_violation then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA DAYS OFF TEST FAILED: O5 duplicate day off'; end if;
  passed := passed + 1;

  -- O6 Days off cannot be changed, and the person cannot remove theirs
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin update public.rota_days_off set day = d + 2 where membership_id = mk;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ROTA DAYS OFF TEST FAILED: O6 a day off was changed'; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  delete from public.rota_days_off where membership_id = mk;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'ROTA DAYS OFF TEST FAILED: O6 person removed their day off'; end if;
  passed := passed + 1;

  -- O7 Another organisation sees nothing and cannot mark days off here
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.rota_days_off where organisation_id = org_a;
  ok := false;
  begin insert into public.rota_days_off (organisation_id, membership_id, day) values (org_a, mk, d + 4);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin insert into public.rota_days_off (organisation_id, membership_id, day) values (org_b, mk, d + 4);
    exception when insufficient_privilege or foreign_key_violation then ok := true; end;
  end if;
  reset role;
  if n <> 0 or not ok then raise exception 'ROTA DAYS OFF TEST FAILED: O7 cross-organisation access (%)', n; end if;
  passed := passed + 1;

  -- O8 With the Rota module off, nobody sees or marks days off
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'rota';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.rota_days_off where organisation_id = org_a;
  ok := false;
  begin insert into public.rota_days_off (organisation_id, membership_id, day) values (org_a, mb, d);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'ROTA DAYS OFF TEST FAILED: O8 module off (%)', n; end if;
  passed := passed + 1;

  -- O9 The manager removes the day off; anon has no access at all
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'rota');
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  delete from public.rota_days_off where membership_id = mk;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'ROTA DAYS OFF TEST FAILED: O9 manager removed % days off', n; end if;
  if has_table_privilege('anon', 'public.rota_days_off', 'select') then
    raise exception 'ROTA DAYS OFF TEST FAILED: O9 anon can read days off';
  end if;
  passed := passed + 1;

  raise exception 'ROTA DAYS OFF TESTS PASSED (%/9)', passed;
end;
$t$;
