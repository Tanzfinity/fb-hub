-- Taventra Hub · public.approvals_count() tests (speed change, 04/12/2026)
-- Self-rolling-back. success → "APPROVALS COUNT TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; loc uuid; ms uuid; t_hol uuid; c0 int; n int; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ac-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AC Org A', 'ac-a-' || sfx, '{restaurant}', 'Site A1');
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
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'rota';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, 'rota' where not exists
    (select 1 from public.organisation_modules where organisation_id = org_a and module_key = 'rota');
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc);
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';

  -- A1 A pending leave request from the team raises the owner's count by one
  set local role authenticated;
  c0 := public.approvals_count(org_a);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  values (org_a, t_hol, current_date + 30, current_date + 31);
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  n := public.approvals_count(org_a);
  if n <> c0 + 1 then raise exception 'APPROVALS COUNT TEST FAILED: A1 owner count % (was %)', n, c0; end if;
  passed := passed + 1;

  -- A2 A team member (no approval permissions) gets 0
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  if public.approvals_count(org_a) <> 0 then raise exception 'APPROVALS COUNT TEST FAILED: A2 team member counted'; end if;
  passed := passed + 1;

  -- A3 Someone outside the organisation gets 0
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  if public.approvals_count(org_a) <> 0 then raise exception 'APPROVALS COUNT TEST FAILED: A3 outsider counted'; end if;
  passed := passed + 1;

  -- A4 With the rota switched off, leave no longer counts
  reset role;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'time_attendance';
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'rota';
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  if public.approvals_count(org_a) <> c0 then raise exception 'APPROVALS COUNT TEST FAILED: A4 rota off still counted'; end if;
  passed := passed + 1;

  -- A5 anon cannot call it
  reset role;
  if has_function_privilege('anon', 'public.approvals_count(uuid)', 'execute') then
    raise exception 'APPROVALS COUNT TEST FAILED: A5 anon can execute';
  end if;
  passed := passed + 1;

  raise exception 'APPROVALS COUNT TESTS PASSED: % of 5 checks (all changes rolled back)', passed;
end $t$;
