-- Taventra Hub · Staff roles a business can change (owner, 21/12/2026).
-- Businesses change every staff role, standard ones included, and their job positions.
--   SR1  role_save renames a standard role and changes its description; key and is_system stay.
--   SR2  role_save adds and removes permissions on a standard role; a permission the caller does
--        not hold cannot be added.
--   SR3  The owner role keeps every permission (can be renamed by an owner only).
--   SR4  Nobody changes the permissions of their own role.
--   SR5  Without roles.manage (and people.manage for moving people) every new function is refused.
--   SR6  Another business cannot save, archive, delete or move people on these roles.
--   SR7  Anonymous visitors cannot run any of the new functions.
--   SR8  role_set_archived archives and restores a standard role; refused while people hold it,
--        and never for the owner role.
--   SR9  role_reassign_members moves everyone on one role to another (deleted people keep their
--        role); refused from the owner role, to an archived role, to a role the caller does not
--        fully hold, or when the caller is on the role.
--   SR10 role_delete removes a custom role nobody has used; refused for every standard role
--        (owner, HR & payroll, Head Chef: standard roles can only be archived, because they cannot
--        be recreated and allergen approval lives on Head Chef) and for a role held by a person,
--        named on an invitation or a task.
--   SR11 job_position_delete removes an unused job position; refused while an assignment uses it,
--        without people.manage, and across businesses.
--   SR12 Direct writes on standard roles and their permissions are still refused (functions only).
--   SR13 Allergen manage/approve stay on the Head Chef role only: neither role_save nor a direct
--        insert gives them to another role, even by someone who holds them (owner 03/12/2026).
-- Self-rolling-back. success → "STAFF ROLES TESTS PASSED (13/13)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  uz uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc1 uuid;
  r_owner uuid; r_admin uuid; r_gm uuid; r_mgr uuid; r_sup uuid; r_team uuid; r_hr uuid;
  r_custom uuid; r_unused uuid; r_b uuid; r_chef uuid; r_task uuid; m_z uuid;
  m_s uuid; m_t uuid; a_t uuid; pos uuid; pos_free uuid; pos_b uuid;
  n int; passed int := 0; ok boolean; k text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sr-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ua, ug, us, ut, ux, uz]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SR Org A', 'sr-a-' || sfx, '{restaurant}', 'Site A1');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SR Org B', 'sr-b-' || sfx, '{restaurant}', 'Site B1');
  reset role;
  perform set_config('request.jwt.claims', '', true);

  select id into loc1 from public.locations where organisation_id = org_a;
  select id into r_owner from public.roles where organisation_id = org_a and key = 'owner';
  select id into r_admin from public.roles where organisation_id = org_a and key = 'admin';
  select id into r_gm from public.roles where organisation_id = org_a and key = 'general_manager';
  select id into r_mgr from public.roles where organisation_id = org_a and key = 'manager';
  select id into r_sup from public.roles where organisation_id = org_a and key = 'supervisor';
  select id into r_team from public.roles where organisation_id = org_a and key = 'team_member';
  select id into r_hr from public.roles where organisation_id = org_a and key = 'hr_payroll';
  select id into r_b from public.roles where organisation_id = org_b and key = 'supervisor';
  select id into r_chef from public.roles where organisation_id = org_a and key = 'head_chef';
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ua, r_admin);
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ug, r_gm);
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, us, r_sup) returning id into m_s;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ut, r_team) returning id into m_t;
  -- A deleted person who was a supervisor (GDPR delete keeps the row, suspended + deleted_at).
  insert into public.memberships (organisation_id, user_id, role_id, status, deleted_at)
  values (org_a, uz, r_sup, 'suspended', now()) returning id into m_z;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, m_t, loc1) returning id into a_t;
  insert into public.roles (organisation_id, key, name) values (org_a, 'sr_custom_' || sfx, 'Custom ' || sfx) returning id into r_custom;
  insert into public.roles (organisation_id, key, name) values (org_a, 'sr_unused_' || sfx, 'Unused ' || sfx) returning id into r_unused;
  insert into public.roles (organisation_id, key, name) values (org_a, 'sr_task_' || sfx, 'Task ' || sfx) returning id into r_task;
  insert into public.invitations (organisation_id, email, role_id, token_hash)
  values (org_a, 'sr-invite-' || sfx || '@example.test', r_custom, md5(sfx) || md5(sfx || 'x'));

  -- SR1 Rename a standard role ------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.role_save(r_mgr, 'Restaurant lead', 'Runs the floor', null);
  reset role;
  select count(*) into n from public.roles
  where id = r_mgr and name = 'Restaurant lead' and description = 'Runs the floor' and key = 'manager' and is_system;
  if n <> 1 then raise exception 'STAFF ROLES TEST FAILED: SR1 standard role not renamed'; end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_mgr, '   ', null, null);
    ok := true;
  exception when others then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR1 blank name accepted'; end if;
  passed := passed + 1;

  -- SR2 Permissions on a standard role ----------------------------------------------------------
  set local role authenticated;
  -- Supervisor: drop everything but tasks.manage, add rota.manage.
  perform public.role_save(r_sup, 'Supervisor', null, array['tasks.manage', 'rota.manage']);
  reset role;
  select count(*) into n from public.role_permissions where role_id = r_sup;
  if n <> 2 then raise exception 'STAFF ROLES TEST FAILED: SR2 supervisor has % permissions, expected 2', n; end if;
  if not exists (select 1 from public.role_permissions where role_id = r_sup and permission_key = 'rota.manage') then
    raise exception 'STAFF ROLES TEST FAILED: SR2 rota.manage not added';
  end if;
  -- The admin lacks some owner permissions and cannot add one to a role.
  select p.key into k from public.permissions p
  where not exists (select 1 from public.role_permissions rp where rp.role_id = r_admin and rp.permission_key = p.key)
    and p.key not like 'allergens.%'
  limit 1;
  if k is null then raise exception 'STAFF ROLES TEST FAILED: SR2 fixture: admin holds every permission'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_sup, 'Supervisor', null, array['tasks.manage', 'rota.manage', k]);
    ok := true;
  exception when insufficient_privilege then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR2 admin granted a permission they lack'; end if;
  -- Unknown keys are refused.
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_sup, 'Supervisor', null, array['tasks.manage', 'no.such_key']);
    ok := true;
  exception when others then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR2 unknown permission accepted'; end if;
  passed := passed + 1;

  -- SR3 Owner role -----------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.role_save(r_owner, 'Proprietor', null, null);
  reset role;
  if not exists (select 1 from public.roles where id = r_owner and name = 'Proprietor' and key = 'owner') then
    raise exception 'STAFF ROLES TEST FAILED: SR3 owner role not renamed';
  end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_owner, 'Proprietor', null, array['tasks.manage']);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR3 owner role permissions changed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_owner, 'Boss', null, null);
    ok := true;
  exception when insufficient_privilege then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR3 admin renamed the owner role'; end if;
  passed := passed + 1;

  -- SR4 Not your own role -------------------------------------------------------------------------
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_admin, 'Admin', null, array['tasks.manage']);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR4 admin changed their own role permissions'; end if;
  -- The admin can still change a role below them.
  set local role authenticated;
  perform public.role_save(r_team, 'Team member', 'Front-line team', null);
  reset role;
  if not exists (select 1 from public.roles where id = r_team and description = 'Front-line team') then
    raise exception 'STAFF ROLES TEST FAILED: SR4 admin could not change a role below them';
  end if;
  passed := passed + 1;

  -- SR5 Without the permissions ------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.role_save(r_team, 'X', null, null);
    raise exception 'STAFF ROLES TEST FAILED: SR5 role_save without roles.manage';
  exception when insufficient_privilege then null; end;
  begin perform public.role_set_archived(r_hr, true);
    raise exception 'STAFF ROLES TEST FAILED: SR5 role_set_archived without roles.manage';
  exception when insufficient_privilege then null; end;
  begin perform public.role_delete(r_unused);
    raise exception 'STAFF ROLES TEST FAILED: SR5 role_delete without roles.manage';
  exception when insufficient_privilege then null; end;
  begin perform public.role_reassign_members(r_sup, r_team);
    raise exception 'STAFF ROLES TEST FAILED: SR5 role_reassign_members without roles.manage';
  exception when insufficient_privilege then null; end;
  reset role;
  passed := passed + 1;

  -- SR6 Another business -------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.role_save(r_team, 'X', null, null);
    raise exception 'STAFF ROLES TEST FAILED: SR6 cross-business role_save';
  exception when insufficient_privilege then null; end;
  begin perform public.role_set_archived(r_hr, true);
    raise exception 'STAFF ROLES TEST FAILED: SR6 cross-business archive';
  exception when insufficient_privilege then null; end;
  begin perform public.role_delete(r_unused);
    raise exception 'STAFF ROLES TEST FAILED: SR6 cross-business delete';
  exception when insufficient_privilege then null; end;
  begin perform public.role_reassign_members(r_sup, r_team);
    raise exception 'STAFF ROLES TEST FAILED: SR6 cross-business reassign';
  exception when insufficient_privilege then null; end;
  begin perform public.role_reassign_members(r_sup, r_b);
    raise exception 'STAFF ROLES TEST FAILED: SR6 reassign into another business';
  exception when insufficient_privilege then null; end;
  reset role;
  passed := passed + 1;

  -- SR7 Anonymous ---------------------------------------------------------------------------------
  foreach k in array array['public.role_save(uuid, text, text, text[])', 'public.role_set_archived(uuid, boolean)',
    'public.role_delete(uuid)', 'public.role_reassign_members(uuid, uuid)', 'public.job_position_delete(uuid)']
  loop
    if has_function_privilege('anon', k, 'execute') then
      raise exception 'STAFF ROLES TEST FAILED: SR7 anon can run %', k;
    end if;
    if not has_function_privilege('authenticated', k, 'execute') then
      raise exception 'STAFF ROLES TEST FAILED: SR7 signed-in users cannot run %', k;
    end if;
  end loop;
  passed := passed + 1;

  -- SR8 Archive and restore a standard role -----------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.role_set_archived(r_hr, true);
  reset role;
  if not exists (select 1 from public.roles where id = r_hr and archived_at is not null) then
    raise exception 'STAFF ROLES TEST FAILED: SR8 standard role not archived';
  end if;
  set local role authenticated;
  perform public.role_set_archived(r_hr, false);
  reset role;
  if not exists (select 1 from public.roles where id = r_hr and archived_at is null) then
    raise exception 'STAFF ROLES TEST FAILED: SR8 standard role not restored';
  end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_set_archived(r_sup, true);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR8 archived a role people hold'; end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_set_archived(r_owner, true);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR8 archived the owner role'; end if;
  passed := passed + 1;

  -- SR9 Move everyone to another role ------------------------------------------------------------
  set local role authenticated;
  select public.role_reassign_members(r_sup, r_team) into n;
  reset role;
  if n <> 1 or (select role_id from public.memberships where id = m_s) <> r_team then
    raise exception 'STAFF ROLES TEST FAILED: SR9 supervisor not moved (% moved)', n;
  end if;
  if (select role_id from public.memberships where id = m_z) <> r_sup then
    raise exception 'STAFF ROLES TEST FAILED: SR9 a deleted person was moved to another role';
  end if;
  set local role authenticated;
  perform public.role_set_archived(r_sup, true);
  reset role;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_reassign_members(r_team, r_sup); -- archived target
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR9 moved people to an archived role'; end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_reassign_members(r_owner, r_team);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR9 moved people off the owner role'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  ok := false;
  begin
    set local role authenticated;
    perform public.role_reassign_members(r_team, r_owner);
    ok := true;
  exception when insufficient_privilege then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR9 admin moved people onto the owner role'; end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_reassign_members(r_admin, r_mgr);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR9 admin moved themselves'; end if;
  passed := passed + 1;

  -- SR10 Delete a role ------------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.role_delete(r_unused);
  reset role;
  if exists (select 1 from public.roles where id = r_unused) then
    raise exception 'STAFF ROLES TEST FAILED: SR10 unused custom role not deleted';
  end if;
  -- hr_payroll and head_chef are standard roles nobody holds: archive only, never delete.
  foreach k in array array['owner', 'hr', 'head_chef', 'team', 'custom', 'task'] loop
    ok := false;
    begin
      set local role authenticated;
      if k = 'task' then
        reset role;
        insert into public.tasks (organisation_id, title, assigned_role_id) values (org_a, 'Role task', r_task);
        set local role authenticated;
      end if;
      perform public.role_delete(case k when 'owner' then r_owner when 'hr' then r_hr
                                        when 'head_chef' then r_chef when 'team' then r_team
                                        when 'custom' then r_custom else r_task end);
      ok := true;
    exception when raise_exception then null;
    end;
    reset role;
    if ok then raise exception 'STAFF ROLES TEST FAILED: SR10 deleted a role in use (%)', k; end if;
  end loop;
  passed := passed + 1;

  -- SR11 Delete a job position ------------------------------------------------------------------
  select id into pos from public.job_positions where organisation_id = org_a and name = 'Head Chef';
  select id into pos_free from public.job_positions where organisation_id = org_a and name = 'Bartender';
  select id into pos_b from public.job_positions where organisation_id = org_b and name = 'Bartender';
  set local role authenticated;
  perform public.assignment_set_job_position(a_t, pos);
  perform public.job_position_delete(pos_free);
  reset role;
  if exists (select 1 from public.job_positions where id = pos_free) then
    raise exception 'STAFF ROLES TEST FAILED: SR11 unused position not deleted';
  end if;
  ok := false;
  begin
    set local role authenticated;
    perform public.job_position_delete(pos);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR11 deleted a position in use'; end if;
  begin
    set local role authenticated;
    perform public.job_position_delete(pos_b);
    raise exception 'STAFF ROLES TEST FAILED: SR11 deleted another business''s position';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  begin
    set local role authenticated;
    perform public.job_position_delete(pos);
    raise exception 'STAFF ROLES TEST FAILED: SR11 team member deleted a position';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- SR12 Direct writes on standard roles are still refused --------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.roles set name = 'Direct' where id = r_gm;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'STAFF ROLES TEST FAILED: SR12 direct update of a standard role'; end if;
  begin
    insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_gm, 'billing.manage');
    raise exception 'STAFF ROLES TEST FAILED: SR12 direct grant on a standard role';
  exception when insufficient_privilege then null;
  end;
  delete from public.role_permissions where role_id = r_gm;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'STAFF ROLES TEST FAILED: SR12 direct removal on a standard role'; end if;
  reset role;
  passed := passed + 1;

  -- SR13 Allergen permissions stay with the Head Chef ---------------------------------------------
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, r_owner, 'allergens.approve'), (org_a, r_owner, 'allergens.manage') on conflict do nothing;
  ok := false;
  begin
    set local role authenticated;
    perform public.role_save(r_team, 'Team member', null,
      array(select permission_key from public.role_permissions where role_id = r_team) || 'allergens.approve'::text);
    ok := true;
  exception when raise_exception then null;
  end;
  reset role;
  if ok then raise exception 'STAFF ROLES TEST FAILED: SR13 role_save gave allergens.approve to another role'; end if;
  begin
    set local role authenticated;
    insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_custom, 'allergens.approve');
    raise exception 'STAFF ROLES TEST FAILED: SR13 direct grant of allergens.approve to a custom role';
  exception when insufficient_privilege then null;
  end;
  reset role;
  -- Ordinary direct grants on custom roles still work.
  set local role authenticated;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, r_custom, 'rota.manage');
  reset role;
  passed := passed + 1;

  raise exception 'STAFF ROLES TESTS PASSED (%/13)', passed;
end
$t$;
