-- F&B Hub · workspace_context() security tests (performance change, 02/12/2026)
-- Self-rolling-back. success → "WORKSPACE CONTEXT TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8); org_a uuid; org_b uuid; loc uuid; r jsonb; passed int := 0;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'wc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- W1 The owner gets their role, permissions and organisations
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('WC Org A', 'wc-a-' || sfx, '{restaurant}', 'Site A1');
  select id into loc from public.locations where organisation_id = org_a;
  r := public.workspace_context('wc-a-' || sfx);
  if r is null or r -> 'role' ->> 'key' <> 'owner' or not (r -> 'permissions' ? 'org.manage')
     or jsonb_array_length(r -> 'organisations') <> 1 then raise exception 'WC TEST FAILED: W1 owner %', r; end if;
  passed := passed + 1;

  -- W2 A team member gets their own role and assignments only
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, id from public.roles where organisation_id = org_a and key = 'team_member';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, id, loc from public.memberships where organisation_id = org_a and user_id = us;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('WC-A-' || sfx);  -- slugs are case-insensitive
  if r is null or r -> 'role' ->> 'key' <> 'team_member' or (r -> 'permissions' ? 'org.manage')
     or not (r -> 'assigned_location_ids' ? loc::text) then raise exception 'WC TEST FAILED: W2 member %', r; end if;
  passed := passed + 1;

  -- W3 Suspended members get nothing
  reset role;
  update public.memberships set status = 'suspended' where organisation_id = org_a and user_id = us;
  set local role authenticated;
  if public.workspace_context('wc-a-' || sfx) is not null then raise exception 'WC TEST FAILED: W3 suspended member got context'; end if;
  passed := passed + 1;

  -- W4 Another organisation's owner gets nothing for this one
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('WC Org B', 'wc-b-' || sfx, '{restaurant}', 'Site B1');
  if public.workspace_context('wc-a-' || sfx) is not null then raise exception 'WC TEST FAILED: W4 outsider got context'; end if;
  r := public.workspace_context('wc-b-' || sfx);
  if jsonb_array_length(r -> 'organisations') <> 1 then raise exception 'WC TEST FAILED: W4 outsider sees other orgs'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'WORKSPACE CONTEXT TESTS PASSED: % of 4 checks (all changes rolled back)', passed;
end $t$;
