-- Taventra Hub · Fixes from the full security check (25/12/2026).
--   AF1 A manager of one property cannot suspend or re-role people who work only at another one,
--       or people with no property; they still manage the people at their own.
--   AF2 A manager limited to a department reaches only the people of that department.
--   AF3 People with access to all properties manage everybody, people with no property included.
--   AF4 Moving a whole role is refused when it would move people outside the caller's reach.
--   AF5 A property manager invites only into their own property, and sees and withdraws only its
--       invitations; not without a property and not for another property.
--   AF6 A manager limited to a department invites only into that department.
--   AF7 Someone with access to all invites with and without a property, and sees and withdraws all.
--   AF8 A checklist cannot point at another checklist's or another business's version.
--   AF9 An SOP draft cannot point at another business's category.
--   AF10 A countersignature cannot point at another business's checklist (already held; kept here).
--   AF11 The last owner stays; the locks added for simultaneous changes do not stop deleting a
--        business. The simultaneous cases need two sessions: scripts/db-local/races.sh.
--   AF12 Another business still changes nobody here.
-- Self-rolling-back. success → "AUDIT FIXES TESTS PASSED (12/12)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  u4 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc1 uuid; loc2 uuid; locb uuid; d_bar uuid; d_kit uuid;
  r_gm uuid; r_team uuid; r_sup uuid; r_dept uuid; r_roles uuid;
  mg uuid; md uuid; m1 uuid; m2 uuid; m3 uuid; m4 uuid;
  t1 uuid; t2 uuid; tb uuid; v1 uuid; v2 uuid; vb uuid; cat_a uuid; cat_b uuid; doc uuid; sv uuid; run_b uuid;
  inv uuid; i1 uuid; i2 uuid; i3 uuid;
  n int; passed int := 0; ok boolean; x record;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select y, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'af-' || substr(y::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, u1, u2, u3, u4, ux]) as y;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AF Org A', 'af-a-' || sfx, '{restaurant}', 'Site A1');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AF Org B', 'af-b-' || sfx, '{restaurant}', 'Site B1');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  -- Module plans: grant and switch on what the checks need (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o, unnest(array['daily_operations', 'sop_library']) k on conflict do nothing;

  select id into loc1 from public.locations where organisation_id = org_a;
  select id into locb from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc1, 'AF Bar', 'bar') returning id into d_bar;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc1, 'AF Kitchen', 'kitchen') returning id into d_kit;
  select id into r_gm from public.roles where organisation_id = org_a and key = 'general_manager';
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  select id into r_sup from public.roles where organisation_id = org_a and key = 'supervisor';
  -- A role that manages people, but only in its own department.
  insert into public.roles (organisation_id, key, name) values (org_a, 'af_dept_' || sfx, 'AF department lead') returning id into r_dept;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r_dept, k from (select permission_key k from public.role_permissions where role_id = r_team
                                union select 'people.manage') y
  where k not in ('locations.access_all', 'departments.access_all');

  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ug, r_gm) returning id into mg;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ud, r_dept) returning id into md;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, u1, r_team) returning id into m1;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, u2, r_team) returning id into m2;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, u3, r_team) returning id into m3;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, u4, r_team) returning id into m4;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mg, loc1, null), (org_a, md, loc1, d_bar), (org_a, m1, loc1, d_bar), (org_a, m4, loc1, d_kit), (org_a, m2, loc2, null);
  if exists (select 1 from public.role_permissions where role_id = r_gm and permission_key = 'locations.access_all') then
    raise exception 'AUDIT FIXES TEST FAILED: fixture, the general manager has every property'; end if;

  -- AF1 ---------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.memberships set status = 'suspended' where id in (m2, m3);
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF1 suspended % people at another property', n; end if;
  update public.memberships set role_id = r_sup where id in (m2, m3);
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF1 changed the role of % people elsewhere', n; end if;
  update public.memberships set status = 'suspended' where id = m1;
  get diagnostics n = row_count;
  if n <> 1 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF1 cannot suspend their own team'; end if;
  update public.memberships set status = 'active' where id = m1;
  update public.memberships set role_id = r_sup where id = m1;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'AUDIT FIXES TEST FAILED: AF1 cannot change a role in their own team'; end if;
  update public.memberships set role_id = r_team where id = m1;
  passed := passed + 1;

  -- AF2 ---------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.memberships set status = 'suspended' where id = m4;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF2 suspended someone in another department'; end if;
  update public.memberships set status = 'suspended' where id = m1;
  get diagnostics n = row_count;
  update public.memberships set status = 'active' where id = m1;
  reset role;
  if n <> 1 then raise exception 'AUDIT FIXES TEST FAILED: AF2 cannot manage their own department'; end if;
  passed := passed + 1;

  -- AF3 ---------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.memberships set status = 'suspended' where id in (m1, m2, m3, m4, mg);
  get diagnostics n = row_count;
  update public.memberships set status = 'active' where id in (m1, m2, m3, m4, mg);
  reset role;
  if n <> 5 then raise exception 'AUDIT FIXES TEST FAILED: AF3 the owner reached % of 5 people', n; end if;
  passed := passed + 1;

  -- AF4 ---------------------------------------------------------------------------------------
  insert into public.roles (organisation_id, key, name) values (org_a, 'af_roles_' || sfx, 'AF roles lead') returning id into r_roles;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r_roles, permission_key from public.role_permissions where role_id = r_gm
  union select org_a, r_roles, 'roles.manage';
  update public.memberships set role_id = r_roles where id = mg;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin perform public.role_reassign_members(r_team, r_sup);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok or (select role_id from public.memberships where id = m2) <> r_team then
    raise exception 'AUDIT FIXES TEST FAILED: AF4 moved people at another property to a new role'; end if;
  update public.memberships set role_id = r_gm where id = mg;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := public.role_reassign_members(r_team, r_sup);
  reset role;
  if n <> 4 then raise exception 'AUDIT FIXES TEST FAILED: AF4 the owner moved % of 4', n; end if;
  update public.memberships set role_id = r_team where id in (m1, m2, m3, m4);
  passed := passed + 1;

  -- AF5 ---------------------------------------------------------------------------------------
  insert into public.invitations (organisation_id, email, role_id, location_id, token_hash)
  values (org_a, 'af-i1-' || sfx || '@example.test', r_team, loc1, md5(sfx || '1') || md5('1' || sfx)) returning id into i1;
  insert into public.invitations (organisation_id, email, role_id, location_id, token_hash)
  values (org_a, 'af-i2-' || sfx || '@example.test', r_team, loc2, md5(sfx || '2') || md5('2' || sfx)) returning id into i2;
  insert into public.invitations (organisation_id, email, role_id, location_id, token_hash)
  values (org_a, 'af-i3-' || sfx || '@example.test', r_team, null, md5(sfx || '3') || md5('3' || sfx)) returning id into i3;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for x in select * from (values ('no property', null::uuid), ('another property', loc2)) v(what, l) loop
    ok := false;
    begin
      perform public.create_invitation(org_a, 'af-g-' || sfx || '@example.test', r_team, x.l, md5(sfx || x.what) || md5(x.what), null);
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF5 a property manager invited with %', x.what; end if;
  end loop;
  inv := public.create_invitation(org_a, 'af-g-' || sfx || '@example.test', r_team, loc1, md5(sfx || 'g') || md5('g'), array[d_kit]);
  select count(*) into n from public.invitations where organisation_id = org_a;
  if n <> 2 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF5 a property manager sees % invitations, expected 2', n; end if;
  update public.invitations set revoked_at = now() where id in (i2, i3);
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF5 withdrew % invitations of other properties', n; end if;
  update public.invitations set revoked_at = now() where id = inv;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'AUDIT FIXES TEST FAILED: AF5 cannot withdraw their own invitation'; end if;
  passed := passed + 1;

  -- AF6 ---------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for x in select * from (values ('the whole property', null::uuid[]), ('another department', array[d_kit])) v(what, d) loop
    ok := false;
    begin
      perform public.create_invitation(org_a, 'af-d-' || sfx || '@example.test', r_team, loc1, md5(sfx || x.what) || md5(x.what), x.d);
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF6 a department lead invited into %', x.what; end if;
  end loop;
  inv := public.create_invitation(org_a, 'af-d-' || sfx || '@example.test', r_team, loc1, md5(sfx || 'd') || md5('d'), array[d_bar]);
  select count(*) into n from public.invitations where organisation_id = org_a;
  reset role;
  if inv is null or n <> 1 then raise exception 'AUDIT FIXES TEST FAILED: AF6 a department lead sees % invitations, expected 1', n; end if;
  passed := passed + 1;

  -- AF7 ---------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.create_invitation(org_a, 'af-o1-' || sfx || '@example.test', r_team, null, md5(sfx || 'o1') || md5('o1'), null);
  perform public.create_invitation(org_a, 'af-o2-' || sfx || '@example.test', r_team, loc2, md5(sfx || 'o2') || md5('o2'), null);
  select count(*) into n from public.invitations where organisation_id = org_a and revoked_at is null;
  if n <> 6 then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF7 the owner sees % open invitations, expected 6', n; end if;
  update public.invitations set revoked_at = now() where id in (i1, i2, i3);
  get diagnostics n = row_count;
  reset role;
  if n <> 3 then raise exception 'AUDIT FIXES TEST FAILED: AF7 the owner withdrew % of 3', n; end if;
  passed := passed + 1;

  -- AF8 ---------------------------------------------------------------------------------------
  insert into public.checklist_templates (organisation_id, name, category, location_id) values (org_a, 'AF one', 'opening', loc1) returning id into t1;
  insert into public.checklist_templates (organisation_id, name, category, location_id) values (org_a, 'AF two', 'opening', loc1) returning id into t2;
  insert into public.checklist_templates (organisation_id, name, category, location_id) values (org_b, 'AF b', 'opening', locb) returning id into tb;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org_a, t1, 1) returning id into v1;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org_a, t2, 1) returning id into v2;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no) values (org_b, tb, 1) returning id into vb;
  set local role authenticated;
  foreach inv in array array[vb, v2] loop
    ok := false;
    begin update public.checklist_templates set current_version_id = inv where id = t1;
    exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF8 a checklist took %',
      case when inv = vb then 'another business''s version' else 'another checklist''s version' end; end if;
  end loop;
  update public.checklist_templates set current_version_id = v1 where id = t1;
  get diagnostics n = row_count;
  update public.checklist_templates set name = 'AF one again' where id = t1;
  reset role;
  if n <> 1 then raise exception 'AUDIT FIXES TEST FAILED: AF8 its own version was refused'; end if;
  passed := passed + 1;

  -- AF9 ---------------------------------------------------------------------------------------
  insert into public.sop_categories (organisation_id, name) values (org_a, 'AF cat ' || sfx) returning id into cat_a;
  insert into public.sop_categories (organisation_id, name) values (org_b, 'AF cat ' || sfx) returning id into cat_b;
  insert into public.sop_documents (organisation_id, title) values (org_a, 'AF procedure') returning id into doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, status)
  values (org_a, doc, 1, 'Wash your hands for twenty seconds', 'draft') returning id into sv;
  set local role authenticated;
  ok := false;
  begin update public.sop_versions set draft_category_id = cat_b where id = sv;
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'AUDIT FIXES TEST FAILED: AF9 a draft took another business''s category'; end if;
  update public.sop_versions set draft_category_id = cat_a where id = sv;
  get diagnostics n = row_count;
  update public.sop_versions set draft_category_id = null where id = sv;
  reset role;
  if n <> 1 then raise exception 'AUDIT FIXES TEST FAILED: AF9 its own category was refused'; end if;
  passed := passed + 1;

  -- AF10 --------------------------------------------------------------------------------------
  update public.checklist_templates set current_version_id = vb where id = tb;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  insert into public.checklist_runs (organisation_id, template_id, version_id, location_id, run_date)
  values (org_b, tb, vb, locb, private.org_today(org_b)) returning id into run_b;
  update public.checklist_runs set status = 'completed' where id = run_b;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ok := false;
  begin insert into public.checklist_verifications (organisation_id, run_id) values (org_a, run_b);
  exception when raise_exception or insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDIT FIXES TEST FAILED: AF10 countersigned another business''s checklist'; end if;
  passed := passed + 1;

  -- AF12 (before the deletion in AF11) ---------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.memberships set status = 'suspended' where organisation_id = org_a;
  get diagnostics n = row_count;
  reset role;
  if n <> 0 then raise exception 'AUDIT FIXES TEST FAILED: AF12 another business suspended % people', n; end if;
  passed := passed + 1;

  -- AF11 --------------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', '', true);
  ok := false;
  begin update public.memberships set status = 'suspended' where organisation_id = org_b and user_id = ux;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'AUDIT FIXES TEST FAILED: AF11 the last owner was suspended'; end if;
  delete from public.organisations where id = org_b;
  if exists (select 1 from public.memberships where organisation_id = org_b) then
    raise exception 'AUDIT FIXES TEST FAILED: AF11 people left behind after deleting a business'; end if;
  passed := passed + 1;

  raise exception 'AUDIT FIXES TESTS PASSED (%/12)', passed;
end $t$;
