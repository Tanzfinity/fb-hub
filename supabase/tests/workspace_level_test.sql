-- Taventra Hub · One workspace level rule, and the stream S review fixes (09/12/2026).
--   WL1  private.workspace_level(org) gives the level matrix in docs/SECURITY.md §1af:
--          management  reports.view + a management-grade key + not limited to departments
--                      (locations.access_all or a whole-property assignment);
--          department  reports.view + a management- or supervisor-grade key + runs at least one
--                      department (the can_manage_department set);
--          staff       everyone else (people.view and the Settings keys are not lead keys).
--   WL2  workspace_context().workspace_level is the same function, the answer is the same with or
--        without RLS (the audit runs it as a definer), and staff-level people "run" no
--        departments (managed_department_ids empty).
--   WL3  ai_run_tool_call() uses the same level: a whole-property department manager may record
--        a management tool, a general manager assigned to one department may not, a rota manager
--        without a Settings key records a department tool. private.ai_caller_level is gone.
--   WL4  Everyone told about a leave request (private.leave_request_managers) is above staff level.
--   WL5  leave_record_warnings().team_off counts only people the caller can manage (review I1):
--        a Kitchen manager recording for a Kitchen + Bar person does not count Bar-only absences.
--   WL6  The manager path of private.leave_before_write (fbhub.leave_for) re-checks the caller
--        (review M2): not for a person they cannot manage, not by a team member, not for themselves.
--   WL7  anon cannot run the level function.
-- Self-rolling-back. success → "WORKSPACE LEVEL TESTS PASSED (7/7)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  names text[] := array['oa','ob','km','ks','bs','sup','sup0','dm0','dml2','hr','gm0','gmk','gm0a',
                        'two','c1','c3','c4','c5','duty','tm0','x'];
  u jsonb := '{}'::jsonb; m jsonb := '{}'::jsonb;
  nm text; uid uuid; rid uuid; s text; st text; j jsonb; n int; passed int := 0; ok boolean;
  org_a uuid; org_b uuid; l1 uuid; l2 uuid; dk uuid; db uuid; dk2 uuid; slug_a text; slug_b text;
  t_hol uuid; r1 uuid; k1 text; v_id uuid;
  d date := current_date + 40;
  expected jsonb := jsonb_build_object(
    'oa', 'management', 'km', 'department', 'ks', 'staff', 'bs', 'staff', 'sup', 'department',
    'sup0', 'department', 'dm0', 'management', 'dml2', 'management', 'hr', 'staff',
    'gm0', 'staff', 'gmk', 'department', 'gm0a', 'management', 'two', 'department',
    'c1', 'staff', 'c3', 'staff', 'c4', 'department', 'c5', 'department', 'duty', 'management',
    'tm0', 'staff', 'x', 'staff');
  r record;
begin
  foreach nm in array names loop
    uid := gen_random_uuid();
    u := u || jsonb_build_object(nm, uid);
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'wl-' || nm || '-' || sfx || '@example.test', now(), now(), now());
  end loop;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  slug_a := 'wl-a-' || sfx; slug_b := 'wl-b-' || sfx;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'oa', 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('WL A', slug_a, '{restaurant}', 'Site 1');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'ob', 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('WL B', slug_b, '{restaurant}', 'Site B');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select id into l1 from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site 2') returning id into l2;

  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', mm.key, 'manual' from unnest(array[org_a, org_b]) o cross join public.modules mm
  where mm.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o
  cross join unnest(array['reporting', 'rota', 'assistant', 'food_safety', 'tasks']) k
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l1, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l1, 'Bar', 'bar') returning id into db;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, l2, 'Kitchen 2', 'kitchen') returning id into dk2;

  -- Custom roles (permission keys only)
  for nm, s in select * from (values
      ('c1', 'departments.access_all,briefings.publish,assistant.copilot'),
      ('c3', 'reports.view,people.view,assistant.copilot'),
      ('c4', 'departments.access_all,reports.view,tasks.manage,assistant.copilot'),
      ('c5', 'reports.view,rota.manage,rota.view,assistant.copilot')) v(a, b) loop
    insert into public.roles (organisation_id, key, name) values (org_a, nm || '_' || sfx, 'Custom ' || nm) returning id into rid;
    insert into public.role_permissions (organisation_id, role_id, permission_key)
    select org_a, rid, k from unnest(string_to_array(s, ',')) k;
    insert into public.memberships (organisation_id, user_id, role_id) values (org_a, (u->>nm)::uuid, rid);
  end loop;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, (u->>x.n)::uuid, ro.id
  from (values ('km','department_manager'),('ks','team_member'),('bs','team_member'),('sup','supervisor'),
               ('sup0','supervisor'),('dm0','department_manager'),('dml2','department_manager'),('hr','hr_payroll'),
               ('gm0','general_manager'),('gmk','general_manager'),('gm0a','general_manager'),
               ('two','department_manager'),('duty','duty_manager'),('tm0','team_member'),('x','team_member')) x(n, k)
  join public.roles ro on ro.organisation_id = org_a and ro.key = x.k;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_b, (u->>'x')::uuid, ro.id from public.roles ro where ro.organisation_id = org_b and ro.key = 'general_manager';
  for r in select mm.id, mm.user_id from public.memberships mm where mm.organisation_id = org_a loop
    select key into nm from jsonb_each_text(u) e(key, value) where e.value::uuid = r.user_id;
    m := m || jsonb_build_object(nm, r.id);
  end loop;

  -- gm0: no assignment, so no property: they can see no department and run none (staff).
  -- dm0, sup0, gm0a, duty, tm0: the whole of Site 1. dml2: the whole of Site 2.
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, (m->>x.n)::uuid, x.l, x.d from (values
    ('km', l1, dk), ('ks', l1, dk), ('bs', l1, db), ('sup', l1, dk), ('sup0', l1, null::uuid),
    ('dm0', l1, null), ('dml2', l2, null), ('hr', l1, dk), ('gmk', l1, dk), ('gm0a', l1, null),
    ('two', l1, dk), ('two', l1, db), ('c1', l1, dk), ('c3', l1, dk), ('c4', l1, dk), ('c5', l1, dk),
    ('duty', l1, null), ('tm0', l1, null), ('x', l1, db)) x(n, l, d);
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_b, mm.id, lb.id, null from public.memberships mm join public.locations lb on lb.organisation_id = org_b
  where mm.organisation_id = org_b and mm.user_id = (u->>'x')::uuid
  on conflict do nothing;

  -- WL1 + WL2 The level matrix, in the function and in workspace_context ----------------------------
  foreach nm in array names loop
    continue when nm = 'ob';
    perform set_config('request.jwt.claims', json_build_object('sub', u->>nm, 'role', 'authenticated')::text, true);
    set local role authenticated;
    s := private.workspace_level(org_a);
    j := public.workspace_context(slug_a);
    reset role;
    if s is distinct from expected->>nm then
      raise exception 'WORKSPACE LEVEL TEST FAILED: WL1 % is % (expected %)', nm, s, expected->>nm;
    end if;
    if j->>'workspace_level' is distinct from s then
      raise exception 'WORKSPACE LEVEL TEST FAILED: WL2 % workspace_context says % but the rule says %', nm, j->>'workspace_level', s;
    end if;
    if s = 'staff' and jsonb_array_length(j->'managed_department_ids') <> 0 then
      raise exception 'WORKSPACE LEVEL TEST FAILED: WL2 staff-level % runs departments %', nm, j->'managed_department_ids';
    end if;
    -- Without RLS (as ai_run_tool_call, a definer, runs it) the answer is the same.
    if private.workspace_level(org_a) is distinct from s then
      raise exception 'WORKSPACE LEVEL TEST FAILED: WL2 % is % under RLS but % without', nm, s, private.workspace_level(org_a);
    end if;
  end loop;
  passed := passed + 1;
  -- x is staff in A and management in B, and B shows no A department.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'x', 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.workspace_context(slug_b);
  s := private.workspace_level(org_b);
  reset role;
  if s <> 'management' or j->>'workspace_level' <> 'management'
     or exists (select 1 from jsonb_array_elements_text(j->'managed_department_ids') e where e::uuid in (dk, db, dk2)) then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL2 x in B is % / % %', s, j->>'workspace_level', j->'managed_department_ids';
  end if;
  -- c4 (department level through departments.access_all) runs both Site 1 departments.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'c4', 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.workspace_context(slug_a);
  reset role;
  if not ((j->'managed_department_ids') @> jsonb_build_array(dk, db)) then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL2 c4 managed %', j->'managed_department_ids';
  end if;
  passed := passed + 1;

  -- WL3 The assistant's audit uses the same level ------------------------------------------------
  if to_regprocedure('private.ai_caller_level(uuid)') is not null then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL3 private.ai_caller_level still exists';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'dm0', 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', l1, 'Labour this week?', 'practice', 1, null) b;
  perform public.ai_run_tool_call(org_a, r1, k1, 1, 'labour_summary', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'gmk', 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', l1, 'Labour this week?', 'practice', 1, null) b;
  ok := false;
  begin perform public.ai_run_tool_call(org_a, r1, k1, 1, 'labour_summary', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'WORKSPACE LEVEL TEST FAILED: WL3 a one-department general manager recorded a management tool'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'c5', 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', l1, 'Anything to approve?', 'practice', 1, null) b;
  perform public.ai_run_tool_call(org_a, r1, k1, 1, 'approvals_waiting', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  reset role;
  passed := passed + 1;

  -- WL4 Leave-request recipients are above staff level ---------------------------------------------
  for r in
    select x.user_id, p.who from (values ('ks'), ('bs')) p(who),
         lateral private.leave_request_managers(org_a, (m->>p.who)::uuid) x
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated')::text, true);
    if private.workspace_level(org_a) = 'staff' then
      raise exception 'WORKSPACE LEVEL TEST FAILED: WL4 % is told about %''s requests but is staff level', r.user_id, r.who;
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  passed := passed + 1;

  -- WL5 team_off counts only people the caller can manage ------------------------------------------
  select id into t_hol from public.leave_types where organisation_id = org_a and system_key = 'holiday';
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'bs', 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.request_leave(org_a, t_hol, d, d + 2, null, null, 'Bar holiday');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'km', 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.leave_record_warnings(org_a, (m->>'two')::uuid, d, d + 1, null, null);
  reset role;
  if (j->>'team_off')::int <> 0 then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL5 Kitchen manager counts a Bar-only absence (team_off=%)', j->>'team_off';
  end if;
  -- The Bar manager-level person (two runs the Bar) does see it when recording for a Bar colleague.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'ks', 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.request_leave(org_a, t_hol, d, d + 1, null, null, 'Kitchen holiday');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'km', 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.leave_record_warnings(org_a, (m->>'two')::uuid, d, d + 1, null, null);
  reset role;
  if (j->>'team_off')::int <> 1 then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL5 Kitchen colleague not counted (team_off=%)', j->>'team_off';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'two', 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.leave_record_warnings(org_a, (m->>'x')::uuid, d, d + 1, null, null);
  reset role;
  if (j->>'team_off')::int <> 1 then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL5 Bar manager does not see the Bar absence (team_off=%)', j->>'team_off';
  end if;
  passed := passed + 1;

  -- WL6 The manager path of the leave trigger re-checks the caller ---------------------------------
  -- Kitchen manager, Bar person: refused.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'km', 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform set_config('fbhub.leave_for', m->>'bs', true);
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_a, t_hol, d + 30, d + 30);
    st := 'ALLOWED';
  exception when others then st := sqlstate; end;
  perform set_config('fbhub.leave_for', '', true);
  reset role;
  if st <> '42501' then raise exception 'WORKSPACE LEVEL TEST FAILED: WL6 Kitchen manager wrote Bar leave (%)', st; end if;
  -- Team member, for a colleague: refused.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'ks', 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform set_config('fbhub.leave_for', m->>'km', true);
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_a, t_hol, d + 31, d + 31);
    st := 'ALLOWED';
  exception when others then st := sqlstate; end;
  perform set_config('fbhub.leave_for', '', true);
  reset role;
  if st <> '42501' then raise exception 'WORKSPACE LEVEL TEST FAILED: WL6 team member wrote approved leave (%)', st; end if;
  -- A manager for themselves: refused.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'km', 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform set_config('fbhub.leave_for', m->>'km', true);
  begin
    insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
    values (org_a, t_hol, d + 32, d + 32);
    st := 'ALLOWED';
  exception when others then st := sqlstate; end;
  perform set_config('fbhub.leave_for', '', true);
  reset role;
  if st <> '42501' then raise exception 'WORKSPACE LEVEL TEST FAILED: WL6 manager approved their own leave (%)', st; end if;
  -- The normal path still works: record_leave for a Kitchen person.
  perform set_config('request.jwt.claims', json_build_object('sub', u->>'km', 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_id := public.record_leave(org_a, (m->>'ks')::uuid, t_hol, d + 33, d + 33, null, null, null, null, null, false);
  reset role;
  if (select status from public.leave_requests where id = v_id) <> 'approved' then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL6 record_leave no longer records';
  end if;
  passed := passed + 1;

  -- WL7 anon has no level function ------------------------------------------------------------------
  if has_function_privilege('anon', 'private.workspace_level(uuid)', 'execute')
     or has_function_privilege('anon', 'private.workspace_managed_departments(uuid)', 'execute') then
    raise exception 'WORKSPACE LEVEL TEST FAILED: WL7 anon can run the level functions';
  end if;
  passed := passed + 1;

  raise exception 'WORKSPACE LEVEL TESTS PASSED (%/7)', passed;
end
$t$;
