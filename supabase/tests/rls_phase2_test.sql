-- F&B Hub · Phase 2 security tests: invitations, role archiving, module rules, widgets
--
-- Self-contained and self-rolling-back (the final statement always raises).
--   success → "PHASE 2 TESTS PASSED"   failure → "PHASE 2 TEST FAILED: …"
-- Run against a development database only.

do $tests$
declare
  ua uuid := gen_random_uuid(); -- owner of org A
  um uuid := gen_random_uuid(); -- manager in org A (assigned to loc A1)
  ui uuid := gen_random_uuid(); -- invitee (confirmed email)
  ux uuid := gen_random_uuid(); -- someone with a different email
  uu uuid := gen_random_uuid(); -- invitee with an unconfirmed email
  ub uuid := gen_random_uuid(); -- owner of org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc_a1 uuid; loc_a2 uuid;
  r_team uuid; r_admin uuid; r_custom uuid; r_host uuid;
  tok1 text := md5(random()::text) || md5(random()::text);
  tok2 text := md5(random()::text) || md5(random()::text);
  tok3 text := md5(random()::text) || md5(random()::text);
  tok4 text := md5(random()::text) || md5(random()::text);
  tok5 text := md5(random()::text) || md5(random()::text);
  inv2 uuid;
  slug text; n int; ok boolean; w text[];
  passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_i text := json_build_object('sub', ui, 'role', 'authenticated')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated')::text;
  c_u text := json_build_object('sub', uu, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values
    (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p2-a-' || sfx || '@example.test', now(), now(), now()),
    (um, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p2-m-' || sfx || '@example.test', now(), now(), now()),
    (ui, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p2-i-' || sfx || '@example.test', now(), now(), now()),
    (ux, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p2-x-' || sfx || '@example.test', now(), now(), now()),
    (uu, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p2-u-' || sfx || '@example.test', null, now(), now()),
    (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p2-b-' || sfx || '@example.test', now(), now(), now());
  -- New workspaces need an access grant (since 02/12/2026).
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  -- P1 Organisation creation seeds widgets from business types
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id, dashboard_widgets into org_a, w from public.create_organisation('P2 Org A', 'p2-a-' || sfx, '{pub,restaurant}', 'Site A1');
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
  set local role authenticated;
  if w[1] <> 'action_centre' or w[2] <> 'getting_started' or not ('maintenance' = any (w)) or not ('handovers' = any (w)) then
    raise exception 'PHASE 2 TEST FAILED: P1 widgets %', w;
  end if;
  select id into loc_a1 from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc_a2;
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  select id into r_admin from public.roles where organisation_id = org_a and key = 'admin';
  passed := passed + 1;

  -- P2 Invalid widgets and business types are rejected
  ok := false;
  begin update public.organisations set dashboard_widgets = array['not_a_widget'] where id = org_a; exception when check_violation then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P2 invalid widget accepted'; end if;
  ok := false;
  begin update public.organisations set business_types = array['nightclub'] where id = org_a; exception when check_violation then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P2 invalid business type accepted'; end if;
  update public.organisations set dashboard_widgets = array['action_centre', 'handovers'] where id = org_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P2 owner could not edit widgets'; end if;
  passed := passed + 1;

  -- Fixture: manager M assigned to Site A1 only
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, id from public.roles where organisation_id = org_a and key = 'manager';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, id, loc_a1 from public.memberships where organisation_id = org_a and user_id = um;

  -- P3 Manager invites a team member to their own site
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.invitations (organisation_id, email, role_id, location_id, token_hash)
  values (org_a, 'P2-I-' || sfx || '@example.test', r_team, loc_a1, encode(sha256(convert_to(tok1, 'UTF8')), 'hex'));
  passed := passed + 1;

  -- P4 Manager cannot invite into a more powerful role or to a site they cannot access
  ok := false;
  begin
    insert into public.invitations (organisation_id, email, role_id, token_hash)
    values (org_a, 'boss-' || sfx || '@example.test', r_admin, encode(sha256(convert_to(tok2, 'UTF8')), 'hex'));
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P4 manager invited an admin'; end if;
  ok := false;
  begin
    insert into public.invitations (organisation_id, email, role_id, location_id, token_hash)
    values (org_a, 'other-' || sfx || '@example.test', r_team, loc_a2, encode(sha256(convert_to(tok2, 'UTF8')), 'hex'));
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P4 manager invited to an inaccessible site'; end if;
  passed := passed + 1;

  -- P5 Token hashes are never readable; duplicate open invitations are rejected
  ok := false;
  begin perform token_hash from public.invitations limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P5 token_hash readable'; end if;
  ok := false;
  begin
    insert into public.invitations (organisation_id, email, role_id, token_hash)
    values (org_a, 'p2-i-' || sfx || '@example.test', r_team, encode(sha256(convert_to(tok2, 'UTF8')), 'hex'));
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P5 duplicate open invitation accepted'; end if;
  passed := passed + 1;

  -- P6 Another organisation cannot see or withdraw org A invitations
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('P2 Org B', 'p2-b-' || sfx);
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
  set local role authenticated;
  select count(*) into n from public.invitations where organisation_id = org_a;
  if n <> 0 then raise exception 'PHASE 2 TEST FAILED: P6 B sees A invitations'; end if;
  update public.invitations set revoked_at = now() where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 2 TEST FAILED: P6 B withdrew A invitations'; end if;
  passed := passed + 1;

  -- P7 Anyone holding the link can preview it; a bad token reveals nothing
  reset role;
  set local role anon;
  select count(*) into n from public.get_invitation(tok1) where status = 'valid' and organisation_name = 'P2 Org A';
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P7 preview not available'; end if;
  select count(*) into n from public.get_invitation(md5('nope') || md5('nope'));
  if n <> 0 then raise exception 'PHASE 2 TEST FAILED: P7 bad token returned data'; end if;
  ok := false;
  begin perform public.accept_invitation(tok1); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P7 anon could call accept_invitation'; end if;
  passed := passed + 1;

  -- P8 Wrong email and unconfirmed email cannot accept
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_invitation(tok1); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P8 different email accepted'; end if;
  reset role;
  insert into public.invitations (organisation_id, email, role_id, token_hash)
  values (org_a, 'p2-u-' || sfx || '@example.test', r_team, encode(sha256(convert_to(tok5, 'UTF8')), 'hex'));
  perform set_config('request.jwt.claims', c_u, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_invitation(tok5); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P8 unconfirmed email accepted'; end if;
  passed := passed + 1;

  -- P9 The invitee accepts (email match is case-insensitive) and lands in the right role and site
  reset role;
  perform set_config('request.jwt.claims', c_i, true);
  set local role authenticated;
  select public.accept_invitation(tok1) into slug;
  if slug <> 'p2-a-' || sfx then raise exception 'PHASE 2 TEST FAILED: P9 wrong slug %', slug; end if;
  select count(*) into n from public.memberships m join public.roles r on r.id = m.role_id
  where m.organisation_id = org_a and m.user_id = ui and r.key = 'team_member';
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P9 membership not created'; end if;
  select count(*) into n from public.locations where organisation_id = org_a;
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P9 invitee should see exactly their site (%)', n; end if;
  passed := passed + 1;

  -- P10 A used link cannot be reused
  ok := false;
  begin perform public.accept_invitation(tok1); exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P10 link reused'; end if;
  reset role;
  select count(*) into n from public.get_invitation(tok1) where status = 'used';
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P10 status not used'; end if;
  passed := passed + 1;

  -- P11 Expired and withdrawn links are refused
  insert into public.invitations (organisation_id, email, role_id, token_hash, created_at, expires_at)
  values (org_a, 'p2-x-' || sfx || '@example.test', r_team, encode(sha256(convert_to(tok3, 'UTF8')), 'hex'), now() - interval '10 days', now() - interval '3 days');
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_invitation(tok3); exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P11 expired link accepted'; end if;
  reset role;
  update public.invitations set revoked_at = now() where token_hash = encode(sha256(convert_to(tok3, 'UTF8')), 'hex');
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.invitations (organisation_id, email, role_id, token_hash)
  values (org_a, 'p2-x-' || sfx || '@example.test', r_team, encode(sha256(convert_to(tok4, 'UTF8')), 'hex'))
  returning id into inv2;
  update public.invitations set revoked_at = now() where id = inv2;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P11 manager could not withdraw'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin perform public.accept_invitation(tok4); exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P11 withdrawn link accepted'; end if;
  passed := passed + 1;

  -- P12 Archived roles cannot be assigned; roles in use cannot be archived
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.roles (organisation_id, key, name) values (org_a, 'barista', 'Barista') returning id into r_custom;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_custom, 'people.view');
  update public.roles set archived_at = now() where id = r_custom;
  ok := false;
  begin
    insert into public.invitations (organisation_id, email, role_id, token_hash)
    values (org_a, 'late-' || sfx || '@example.test', r_custom, encode(sha256(convert_to(tok2, 'UTF8')), 'hex'));
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P12 invited into archived role'; end if;
  insert into public.roles (organisation_id, key, name) values (org_a, 'host', 'Host') returning id into r_host;
  update public.memberships set role_id = r_host where organisation_id = org_a and user_id = ui;
  ok := false;
  begin update public.roles set archived_at = now() where id = r_host; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P12 archived a role in use'; end if;
  ok := false;
  begin update public.memberships set role_id = r_custom where organisation_id = org_a and user_id = ui; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P12 assigned an archived role'; end if;
  passed := passed + 1;

  -- P13 Module rules: availability and dependencies are enforced
  reset role;
  -- Allergens no longer depends on Menu Knowledge (Phase 5a), so P13 uses Rota -> Time & Attendance,
  -- starting from neither module on (business templates may switch them on at creation).
  delete from public.organisation_modules where organisation_id = org_a and module_key in ('rota', 'time_attendance');
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'stock'); exception when insufficient_privilege or raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P13 coming-soon module enabled'; end if;
  ok := false;
  begin insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'time_attendance'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P13 dependency not enforced'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'rota');
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'time_attendance');
  ok := false;
  begin update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'rota'; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P13 disabled a module others depend on'; end if;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'time_attendance';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'PHASE 2 TEST FAILED: P13 could not disable module'; end if;
  passed := passed + 1;

  -- P14 Members without modules.manage cannot switch modules
  reset role;
  perform set_config('request.jwt.claims', c_i, true);
  set local role authenticated;
  ok := false;
  begin
    update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'time_attendance';
    get diagnostics n = row_count;
    ok := (n = 0);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 2 TEST FAILED: P14 member switched a module'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'PHASE 2 TESTS PASSED: % of 14 checks (all changes rolled back)', passed;
end;
$tests$;
