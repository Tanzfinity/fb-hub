-- F&B Hub · workspace_context() security tests (performance change, 02/12/2026)
-- Self-rolling-back. success → "WORKSPACE CONTEXT TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8); org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_old uuid; r jsonb; passed int := 0;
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

  -- W5 (17/12/2026) The owner gets the business's open properties with the context, not archived ones
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.locations (organisation_id, name, archived_at) values (org_a, 'Site A0', now()) returning id into loc_old;
  set local role authenticated;
  r := public.workspace_context('wc-a-' || sfx);
  if jsonb_typeof(r -> 'locations') is distinct from 'array' or jsonb_array_length(r -> 'locations') <> 2
     or r -> 'locations' -> 0 ->> 'id' <> loc::text or r -> 'locations' -> 1 ->> 'id' <> loc2::text
     or r -> 'locations' -> 0 ->> 'name' <> 'Site A1' or not (r -> 'locations' -> 0 ? 'created_at')
     or r::text like '%' || loc_old::text || '%' then raise exception 'WC TEST FAILED: W5 locations %', r -> 'locations'; end if;
  passed := passed + 1;

  -- W6 Another business's properties never appear
  if r::text like '%Site B1%' then raise exception 'WC TEST FAILED: W6 other business site'; end if;
  r := public.workspace_context('wc-b-' || sfx);
  if r is not null then raise exception 'WC TEST FAILED: W6 non-member got context'; end if;
  passed := passed + 1;

  -- W7 Only the person's own acceptable use policy acceptances come back
  r := public.workspace_context('wc-a-' || sfx);
  if r -> 'aup_versions' is distinct from '[]'::jsonb then raise exception 'WC TEST FAILED: W7 before %', r -> 'aup_versions'; end if;
  reset role;
  insert into public.legal_acceptances (user_id, organisation_id, document, version)
  values (ua, org_a, 'acceptable-use-policy', '9.9'), (us, org_a, 'acceptable-use-policy', '9.8'),
         (ua, org_a, 'terms-of-service', '9.7');
  set local role authenticated;
  r := public.workspace_context('wc-a-' || sfx);
  if r -> 'aup_versions' is distinct from '["9.9"]'::jsonb then raise exception 'WC TEST FAILED: W7 after %', r -> 'aup_versions'; end if;
  passed := passed + 1;

  -- W8 A team member gets both keys, and only their own acceptance
  reset role;
  update public.memberships set status = 'active' where organisation_id = org_a and user_id = us;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('wc-a-' || sfx);
  if jsonb_typeof(r -> 'locations') is distinct from 'array' or r -> 'aup_versions' is distinct from '["9.8"]'::jsonb
     then raise exception 'WC TEST FAILED: W8 member % %', r -> 'locations', r -> 'aup_versions'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'WORKSPACE CONTEXT TESTS PASSED: % of 8 checks (all changes rolled back)', passed;
end $t$;
