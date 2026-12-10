-- Taventra Hub · Workspace foundation: job positions, personal preferences, organisation
-- templates and the workspace level in workspace_context() (stream W, 10/12/2026).
--   WS1  A person writes and reads their own preference (directly and with save_my_preference).
--   WS2  Another member of the same business cannot read, add, change or delete it.
--   WS3  Another business cannot read it or write one for this business.
--   WS4  Anonymous visitors have nothing on the new tables or functions.
--   WS5  A preference must be a JSON object of at most 16 KB, on a known surface.
--   WS6  workspace_level: owner and general manager = management, kitchen department manager
--        and supervisor = department, team members = staff.
--   WS7  department_ids, whole_property_location_ids and managed_department_ids for multi-department,
--        multi-property and whole-property assignments.
--   WS8  Job positions: managed with people.manage only; isolated by business; set on an assignment
--        only through the function, only from the same business, not archived; shown in
--        workspace_context.
--   WS9  No direct writes on job_positions or employee_assignments.job_position_id.
--   WS10 Templates: written only with org.manage, readable by members, not by another business;
--        scope keys checked.
--   WS11 A preference grants nothing: permissions, modules and level are unchanged after a write
--        that names permissions and modules.
--   WS12 Deleting a person (delete_member) removes their preferences; removing a membership
--        cascades.
--   WS13 New businesses get the default job positions.
--   WS14 workspace_context keeps every existing field.
--   WS15 A person holds at most 50 preferences per membership: the 51st is refused through
--        save_my_preference and through a direct insert; replacing an existing surface at the cap
--        still works.
--   WS16 managed_department_ids follows private.can_manage_department: a whole-property supervisor
--        does not "manage" an organisation-wide department (no property).
--   WS17 Front-of-house defaults are Waiter and Waitress (owner, 10/12/2026): never "Server" or
--        "Waiting Staff".
-- Self-rolling-back. success → "WORKSPACES TESTS PASSED (17/17)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uw uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc1 uuid; loc2 uuid; loc_b uuid;
  kitchen uuid; bar uuid; foh uuid; events uuid; i int;
  m_o uuid; m_g uuid; m_d uuid; m_t uuid; m_s uuid; m_w uuid; m_x uuid;
  a_t uuid; a_x uuid; pos uuid; pos_b uuid; pos_old uuid;
  r jsonb; r2 jsonb; n int; passed int := 0; ok boolean;
  f text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ws-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ut, us, uw, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('WS Org A', 'ws-a-' || sfx, '{restaurant}', 'Site A1');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('WS Org B', 'ws-b-' || sfx, '{restaurant}', 'Site B1');
  reset role;
  perform set_config('request.jwt.claims', '', true);

  select id into loc1 from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc1, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc1, 'Restaurant', 'foh') returning id into foh;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc2, 'Bar', 'bar') returning id into bar;

  select id into m_o from public.memberships where organisation_id = org_a and user_id = uo;
  select id into m_x from public.memberships where organisation_id = org_b and user_id = ux;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ug, id from public.roles where organisation_id = org_a and key = 'general_manager' returning id into m_g;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ud, id from public.roles where organisation_id = org_a and key = 'department_manager' returning id into m_d;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, ut, id from public.roles where organisation_id = org_a and key = 'team_member' returning id into m_t;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, id from public.roles where organisation_id = org_a and key = 'supervisor' returning id into m_s;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, uw, id from public.roles where organisation_id = org_a and key = 'team_member' returning id into m_w;
  -- GM: whole Site A1. Department manager: Kitchen at A1 and Bar at A2. Team member: Kitchen.
  -- Supervisor: whole Site A1. Second team member: whole Site A1.
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id) values
    (org_a, m_g, loc1, null), (org_a, m_d, loc1, kitchen), (org_a, m_d, loc2, bar),
    (org_a, m_s, loc1, null), (org_a, m_w, loc1, null);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, m_t, loc1, kitchen) returning id into a_t;
  select id into a_x from public.employee_assignments where membership_id = m_x limit 1;
  if a_x is null then
    insert into public.employee_assignments (organisation_id, membership_id, location_id)
    values (org_b, m_x, loc_b) returning id into a_x;
  end if;

  -- WS1 Own preference: write and read back -------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.member_preferences (membership_id, organisation_id, surface, doc)
  values (m_t, org_a, 'dashboard', '{"order":["tasks","clock"],"hidden":["briefings"]}');
  update public.member_preferences set doc = '{"order":["clock","tasks"]}' where membership_id = m_t and surface = 'dashboard';
  select count(*) into n from public.member_preferences where membership_id = m_t and doc -> 'order' ->> 0 = 'clock';
  if n <> 1 then raise exception 'WORKSPACES TEST FAILED: WS1 own preference not saved'; end if;
  -- save_my_preference inserts, then replaces, the caller's own row.
  perform public.save_my_preference(org_a, 'landing', '{"path":"rota/me"}', 1);
  perform public.save_my_preference(org_a, 'landing', '{"path":"tasks"}', 2);
  select count(*) into n from public.member_preferences
  where membership_id = m_t and surface = 'landing' and doc ->> 'path' = 'tasks' and schema_version = 2;
  if n <> 1 then raise exception 'WORKSPACES TEST FAILED: WS1 save_my_preference did not replace'; end if;
  begin
    perform public.save_my_preference(org_b, 'landing', '{}', 1);
    raise exception 'WORKSPACES TEST FAILED: WS1 saved a preference in a business they are not in';
  exception when insufficient_privilege then null;
  end;
  passed := passed + 1;

  -- WS2 Another member of the same business ---------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.member_preferences where membership_id = m_t;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS2 colleague reads a preference'; end if;
  begin
    insert into public.member_preferences (membership_id, organisation_id, surface, doc)
    values (m_t, org_a, 'phone_tabs', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS2 colleague wrote a preference for someone else';
  exception when insufficient_privilege then null;
  end;
  update public.member_preferences set doc = '{}' where membership_id = m_t;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS2 colleague changed a preference'; end if;
  delete from public.member_preferences where membership_id = m_t;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS2 colleague deleted a preference'; end if;
  -- Even the owner cannot read someone else's preference.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.member_preferences where membership_id = m_t;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS2 owner reads a member''s preference'; end if;
  passed := passed + 1;

  -- WS3 Another business ------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.member_preferences where organisation_id = org_a;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS3 other business reads preferences'; end if;
  begin
    -- Own membership id paired with the other business: refused (policy and foreign key).
    insert into public.member_preferences (membership_id, organisation_id, surface, doc)
    values (m_x, org_a, 'dashboard', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS3 wrote a preference into another business';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  -- Their own preference in their own business works.
  insert into public.member_preferences (membership_id, organisation_id, surface, doc)
  values (m_x, org_b, 'dashboard', '{}');
  passed := passed + 1;

  -- WS4 Anonymous visitors ----------------------------------------------------------------------
  reset role;
  if has_table_privilege('anon', 'public.member_preferences', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.workspace_templates', 'select,insert,update,delete')
     or has_table_privilege('anon', 'public.job_positions', 'select,insert,update,delete') then
    raise exception 'WORKSPACES TEST FAILED: WS4 anon has a table privilege';
  end if;
  foreach f in array array['public.job_position_create(uuid,text,text,text)',
                           'public.job_position_update(uuid,text,text,text)',
                           'public.job_position_set_archived(uuid,boolean)',
                           'public.assignment_set_job_position(uuid,uuid)',
                           'public.save_my_preference(uuid,text,jsonb,integer)'] loop
    if has_function_privilege('anon', f, 'execute') then
      raise exception 'WORKSPACES TEST FAILED: WS4 anon can run %', f;
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin
    perform 1 from public.member_preferences;
    raise exception 'WORKSPACES TEST FAILED: WS4 anon read preferences';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- WS5 Shape and size ----------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    update public.member_preferences set doc = jsonb_build_object('x', repeat('a', 17000))
    where membership_id = m_t and surface = 'dashboard';
    raise exception 'WORKSPACES TEST FAILED: WS5 preference over 16 KB accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.member_preferences (membership_id, organisation_id, surface, doc)
    values (m_t, org_a, 'phone_tabs', '["a"]');
    raise exception 'WORKSPACES TEST FAILED: WS5 non-object preference accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.member_preferences (membership_id, organisation_id, surface, doc)
    values (m_t, org_a, 'Not a surface!', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS5 unknown surface accepted';
  exception when check_violation then null;
  end;
  insert into public.member_preferences (membership_id, organisation_id, surface, doc)
  values (m_t, org_a, 'page:rota/me', '{}');
  passed := passed + 1;

  -- WS6 Workspace level ---------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r ->> 'workspace_level' is distinct from 'management' then raise exception 'WORKSPACES TEST FAILED: WS6 owner level %', r ->> 'workspace_level'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r ->> 'workspace_level' is distinct from 'management' then raise exception 'WORKSPACES TEST FAILED: WS6 general manager level %', r ->> 'workspace_level'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r ->> 'workspace_level' is distinct from 'department' then raise exception 'WORKSPACES TEST FAILED: WS6 department manager level %', r ->> 'workspace_level'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r ->> 'workspace_level' is distinct from 'department' then raise exception 'WORKSPACES TEST FAILED: WS6 supervisor level %', r ->> 'workspace_level'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r ->> 'workspace_level' is distinct from 'staff' then raise exception 'WORKSPACES TEST FAILED: WS6 team member level %', r ->> 'workspace_level'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uw, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r ->> 'workspace_level' is distinct from 'staff' then raise exception 'WORKSPACES TEST FAILED: WS6 whole-property team member level %', r ->> 'workspace_level'; end if;
  passed := passed + 1;

  -- WS7 Departments -------------------------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if not ((r -> 'department_ids') @> jsonb_build_array(kitchen, bar) and jsonb_array_length(r -> 'department_ids') = 2)
     or not ((r -> 'managed_department_ids') @> jsonb_build_array(kitchen, bar) and jsonb_array_length(r -> 'managed_department_ids') = 2)
     or jsonb_array_length(r -> 'whole_property_location_ids') <> 0
     or not ((r -> 'assigned_location_ids') @> jsonb_build_array(loc1, loc2))
     or not ((r -> 'department_kinds') @> '["kitchen","bar"]' and jsonb_array_length(r -> 'department_kinds') = 2) then
    raise exception 'WORKSPACES TEST FAILED: WS7 department manager %', r;
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r -> 'department_ids' <> jsonb_build_array(kitchen) or jsonb_array_length(r -> 'managed_department_ids') <> 0
     or jsonb_array_length(r -> 'whole_property_location_ids') <> 0 then
    raise exception 'WORKSPACES TEST FAILED: WS7 team member %', r;
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if jsonb_array_length(r -> 'department_ids') <> 0 or r -> 'whole_property_location_ids' <> jsonb_build_array(loc1)
     or not ((r -> 'managed_department_ids') @> jsonb_build_array(kitchen, foh) and jsonb_array_length(r -> 'managed_department_ids') = 2) then
    raise exception 'WORKSPACES TEST FAILED: WS7 whole-property supervisor %', r;
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uw, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r -> 'whole_property_location_ids' <> jsonb_build_array(loc1) or jsonb_array_length(r -> 'managed_department_ids') <> 0 then
    raise exception 'WORKSPACES TEST FAILED: WS7 whole-property team member %', r;
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  -- departments.access_all at the properties they can see: both Site A1 departments, not Site A2's Bar.
  if not ((r -> 'managed_department_ids') @> jsonb_build_array(kitchen, foh)) or (r -> 'managed_department_ids') @> jsonb_build_array(bar) then
    raise exception 'WORKSPACES TEST FAILED: WS7 general manager %', r;
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if not ((r -> 'managed_department_ids') @> jsonb_build_array(kitchen, foh, bar)) then
    raise exception 'WORKSPACES TEST FAILED: WS7 owner %', r;
  end if;
  -- An archived department drops out.
  reset role;
  update public.departments set archived_at = now() where id = bar;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if r -> 'department_ids' <> jsonb_build_array(kitchen) or r -> 'managed_department_ids' <> jsonb_build_array(kitchen) then
    raise exception 'WORKSPACES TEST FAILED: WS7 archived department still listed %', r;
  end if;
  reset role;
  update public.departments set archived_at = null where id = bar;
  passed := passed + 1;

  -- WS8 Job positions -----------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  pos := public.job_position_create(org_a, 'Pastry Chef ' || sfx, 'kitchen', 'kitchen_staff');
  pos_old := public.job_position_create(org_a, 'Old Role ' || sfx, null, null);
  perform public.job_position_update(pos, 'Pastry Chef de Partie ' || sfx, 'kitchen', null);
  perform public.job_position_set_archived(pos_old, true);
  begin
    perform public.job_position_create(org_a, ' pastry chef de partie ' || sfx || ' ', null, null);
    raise exception 'WORKSPACES TEST FAILED: WS8 duplicate position name accepted';
  exception when unique_violation then null;
  end;
  begin
    perform public.job_position_create(org_a, 'Bad kind', 'spaceship', null);
    raise exception 'WORKSPACES TEST FAILED: WS8 unknown department kind accepted';
  exception when check_violation then null;
  end;
  perform public.assignment_set_job_position(a_t, pos);
  begin
    perform public.assignment_set_job_position(a_t, pos_old);
    raise exception 'WORKSPACES TEST FAILED: WS8 archived position assigned';
  exception when sqlstate 'P0001' then null;
  end;
  -- Team member cannot manage positions.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.job_position_create(org_a, 'Self-made ' || sfx, null, null);
    raise exception 'WORKSPACES TEST FAILED: WS8 team member created a position';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.assignment_set_job_position(a_t, null);
    raise exception 'WORKSPACES TEST FAILED: WS8 team member changed their position';
  exception when insufficient_privilege then null;
  end;
  -- The person sees their position in their workspace.
  r := public.workspace_context('ws-a-' || sfx);
  if not ((r -> 'job_positions') @> jsonb_build_array(jsonb_build_object('id', pos, 'name', 'Pastry Chef de Partie ' || sfx))) then
    raise exception 'WORKSPACES TEST FAILED: WS8 job position not in workspace %', r -> 'job_positions';
  end if;
  -- Department manager (no people.manage) cannot rename.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    perform public.job_position_update(pos, 'Renamed', null, null);
    raise exception 'WORKSPACES TEST FAILED: WS8 department manager renamed a position';
  exception when insufficient_privilege then null;
  end;
  -- Another business: cannot see, rename, archive or use A's positions.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.job_positions where organisation_id = org_a;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS8 other business sees positions'; end if;
  begin
    perform public.job_position_set_archived(pos, true);
    raise exception 'WORKSPACES TEST FAILED: WS8 other business archived a position';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.assignment_set_job_position(a_x, pos);
    raise exception 'WORKSPACES TEST FAILED: WS8 other business used a position';
  exception when insufficient_privilege or foreign_key_violation or sqlstate 'P0001' then null;
  end;
  begin
    perform public.assignment_set_job_position(a_t, null);
    raise exception 'WORKSPACES TEST FAILED: WS8 other business changed an assignment';
  exception when insufficient_privilege then null;
  end;
  pos_b := public.job_position_create(org_b, 'Pastry Chef ' || sfx, 'kitchen', null);  -- same name, other business: fine
  reset role;
  begin
    -- Even directly, a position from another business cannot sit on this business's assignment.
    update public.employee_assignments set job_position_id = pos_b where id = a_t;
    raise exception 'WORKSPACES TEST FAILED: WS8 cross-business position stored';
  exception when foreign_key_violation then null;
  end;
  passed := passed + 1;

  -- WS9 No direct writes -------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.job_positions (organisation_id, name) values (org_a, 'Direct ' || sfx);
    raise exception 'WORKSPACES TEST FAILED: WS9 direct insert on job_positions';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.job_positions set name = 'Direct' where id = pos;
    raise exception 'WORKSPACES TEST FAILED: WS9 direct update on job_positions';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.employee_assignments set job_position_id = null where id = a_t;
    raise exception 'WORKSPACES TEST FAILED: WS9 direct update of job_position_id';
  exception when insufficient_privilege then null;
  end;
  passed := passed + 1;

  -- WS10 Templates --------------------------------------------------------------------------------
  insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc, mandatory_keys)
  values (org_a, 'organisation', '', 'dashboard', '{"order":["action_centre"]}', '{action_centre}');
  insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
  values (org_a, 'department_kind', 'kitchen', 'dashboard', '{"order":["food_safety"]}');
  insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
  select org_a, 'role', id::text, 'dashboard', '{}' from public.roles where organisation_id = org_a and key = 'team_member';
  insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
  values (org_a, 'job_position', pos::text, 'dashboard', '{}');
  update public.workspace_templates set doc = '{"order":["action_centre","tasks"]}' where organisation_id = org_a and scope = 'organisation';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'WORKSPACES TEST FAILED: WS10 owner could not update a template'; end if;
  begin
    insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
    values (org_a, 'job_position', pos_b::text, 'phone_tabs', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS10 other business''s position accepted as scope key';
  exception when check_violation or sqlstate 'P0001' then null;
  end;
  begin
    insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
    values (org_a, 'department_kind', 'spaceship', 'phone_tabs', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS10 unknown department kind accepted';
  exception when check_violation or sqlstate 'P0001' then null;
  end;
  begin
    insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc, mandatory_keys)
    values (org_a, 'organisation', '', 'phone_tabs', '{}', '{"Bad Key!"}');
    raise exception 'WORKSPACES TEST FAILED: WS10 bad mandatory key accepted';
  exception when check_violation or sqlstate 'P0001' then null;
  end;
  reset role;
  -- Department manager (no org.manage): reads, cannot write.
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
    values (org_a, 'organisation', '', 'phone_tabs', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS10 department manager wrote a template';
  exception when insufficient_privilege then null;
  end;
  update public.workspace_templates set doc = '{}' where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS10 department manager changed a template'; end if;
  delete from public.workspace_templates where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS10 department manager deleted a template'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.workspace_templates where organisation_id = org_a;
  if n <> 4 then raise exception 'WORKSPACES TEST FAILED: WS10 member reads % templates, expected 4', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.workspace_templates where organisation_id = org_a;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS10 other business reads templates'; end if;
  begin
    insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
    values (org_a, 'organisation', '', 'phone_tabs', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS10 other business wrote a template';
  exception when insufficient_privilege then null;
  end;
  passed := passed + 1;

  -- WS11 A preference grants nothing ---------------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  insert into public.member_preferences (membership_id, organisation_id, surface, doc)
  values (m_t, org_a, 'phone_tabs', jsonb_build_object(
    'order', jsonb_build_array('settings', 'approvals'),
    'permissions', jsonb_build_array('org.manage', 'pay.manage', 'hr.view'),
    'modules', jsonb_build_array('rota', 'stock', 'events'),
    'workspace_level', 'management'));
  r2 := public.workspace_context('ws-a-' || sfx);
  if r -> 'permissions' is distinct from r2 -> 'permissions' or r -> 'modules' is distinct from r2 -> 'modules'
     or r2 ->> 'workspace_level' <> 'staff' or (r2 -> 'permissions') ? 'org.manage' then
    raise exception 'WORKSPACES TEST FAILED: WS11 a preference changed access % → %', r, r2;
  end if;
  select private.has_permission(org_a, 'org.manage') into ok;
  if ok then raise exception 'WORKSPACES TEST FAILED: WS11 has_permission changed'; end if;
  passed := passed + 1;

  -- WS12 Deleting a person removes their preferences -------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.delete_member(m_t, 'WS test ' || sfx);
  reset role;
  select count(*) into n from public.member_preferences where membership_id = m_t;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS12 % preferences kept after delete_member', n; end if;
  insert into public.member_preferences (membership_id, organisation_id, surface, doc) values (m_w, org_a, 'dashboard', '{}');
  delete from public.memberships where id = m_w;
  select count(*) into n from public.member_preferences where membership_id = m_w;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS12 preferences kept after membership removed'; end if;
  passed := passed + 1;

  -- WS13 Default positions for a new business ---------------------------------------------------------
  select count(*) into n from public.job_positions where organisation_id = org_b and archived_at is null;
  if n < 5 then raise exception 'WORKSPACES TEST FAILED: WS13 only % default positions', n; end if;
  passed := passed + 1;

  -- WS17 Waiter and Waitress, not Server or Waiting Staff ------------------------------------------------
  select count(*) into n from public.job_positions
  where organisation_id = org_b and archived_at is null and department_kind = 'foh'
    and name in ('Waiter', 'Waitress');
  if n <> 2 then raise exception 'WORKSPACES TEST FAILED: WS17 new business has % of Waiter/Waitress', n; end if;
  select count(*) into n from public.job_positions
  where organisation_id = org_b and lower(name) in ('server', 'waiting staff');
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS17 new business has Server or Waiting Staff'; end if;
  passed := passed + 1;

  -- WS14 Existing fields stay --------------------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  foreach f in array array['organisation', 'membership_id', 'role', 'permissions', 'modules', 'org_modules',
                           'granted_modules', 'plan', 'profile', 'organisations', 'unread', 'assigned_location_ids',
                           'department_ids', 'department_kinds', 'whole_property_location_ids', 'managed_department_ids',
                           'job_positions', 'workspace_level'] loop
    if not r ? f then raise exception 'WORKSPACES TEST FAILED: WS14 missing field %', f; end if;
  end loop;
  passed := passed + 1;

  -- WS15 At most 50 preferences per membership -------------------------------------------------------
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.member_preferences where membership_id = m_d;
  if n <> 0 then raise exception 'WORKSPACES TEST FAILED: WS15 department manager starts with % preferences', n; end if;
  for i in 1..48 loop
    perform public.save_my_preference(org_a, 'page:cap' || i, '{}', 1);
  end loop;
  -- 49th by direct insert, 50th through the function: both allowed.
  insert into public.member_preferences (membership_id, organisation_id, surface, doc) values (m_d, org_a, 'page:cap49', '{}');
  perform public.save_my_preference(org_a, 'page:cap50', '{}', 1);
  select count(*) into n from public.member_preferences where membership_id = m_d;
  if n <> 50 then raise exception 'WORKSPACES TEST FAILED: WS15 expected 50 preferences, found %', n; end if;
  begin
    perform public.save_my_preference(org_a, 'page:cap51', '{}', 1);
    raise exception 'WORKSPACES TEST FAILED: WS15 51st preference accepted through save_my_preference';
  exception when program_limit_exceeded then null;
  end;
  begin
    insert into public.member_preferences (membership_id, organisation_id, surface, doc) values (m_d, org_a, 'page:cap51', '{}');
    raise exception 'WORKSPACES TEST FAILED: WS15 51st preference accepted by direct insert';
  exception when program_limit_exceeded then null;
  end;
  -- Replacing an existing surface at the cap still works (function and direct update).
  perform public.save_my_preference(org_a, 'page:cap1', '{"order":["a"]}', 2);
  update public.member_preferences set doc = '{"order":["b"]}' where membership_id = m_d and surface = 'page:cap2';
  select count(*) into n from public.member_preferences
  where membership_id = m_d and ((surface = 'page:cap1' and doc -> 'order' ->> 0 = 'a' and schema_version = 2)
                                 or (surface = 'page:cap2' and doc -> 'order' ->> 0 = 'b'));
  if n <> 2 then raise exception 'WORKSPACES TEST FAILED: WS15 replacing a preference at the cap failed'; end if;
  -- The cap is per membership: another person is unaffected.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.save_my_preference(org_a, 'dashboard', '{}', 1);
  passed := passed + 1;

  -- WS16 managed_department_ids follows can_manage_department ---------------------------------------
  reset role;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, null, 'Events', 'events') returning id into events;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  -- Checked at the department's own property (null: organisation-wide), as the department pages do.
  select private.can_manage_department(org_a, null, events) into ok;
  if ok or (r -> 'managed_department_ids') @> jsonb_build_array(events) then
    raise exception 'WORKSPACES TEST FAILED: WS16 whole-property supervisor manages the organisation-wide department (can_manage_department %, %)', ok, r -> 'managed_department_ids';
  end if;
  if not ((r -> 'managed_department_ids') @> jsonb_build_array(kitchen, foh)) then
    raise exception 'WORKSPACES TEST FAILED: WS16 whole-property supervisor lost their property''s departments %', r -> 'managed_department_ids';
  end if;
  -- Someone with departments.access_all still runs it.
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.workspace_context('ws-a-' || sfx);
  if not ((r -> 'managed_department_ids') @> jsonb_build_array(events)) then
    raise exception 'WORKSPACES TEST FAILED: WS16 owner does not run the organisation-wide department %', r -> 'managed_department_ids';
  end if;
  passed := passed + 1;

  reset role;
  raise exception 'WORKSPACES TESTS PASSED (%/17)', passed;
end $t$;
