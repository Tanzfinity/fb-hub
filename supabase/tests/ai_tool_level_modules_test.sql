-- Taventra Hub · AI tool calls are recorded as "ok" only when the caller could have run the tool
-- (stream U review, 10/12/2026). Besides the tool's permission, ai_run_tool_call() now checks
-- the tool's modules (each switched on for the business) and its minimum workspace level,
-- worked out by the single level rule private.workspace_level() (20261210600200; it replaced
-- private.ai_caller_level). A refusal can always be recorded.
-- Self-rolling-back. success → "AI TOOL LEVEL MODULES TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner of A (management); ul: department lead of A (reports.view + tasks.manage, assigned
  -- to the Kitchen); us: team member of A (staff)
  uo uuid := gen_random_uuid(); ul uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; loc uuid; dk uuid; role_l uuid; ml uuid; ms uuid;
  r1 uuid; k1 text; r2 uuid; k2 text;
  n int; ok boolean; npass int := 0; total constant int := 6;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_l text := json_build_object('sub', ul, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ailm-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ul, us]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AI Level A', 'ailm-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['assistant', 'reporting', 'rota', 'food_safety', 'tasks']) m
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.roles (organisation_id, key, name) values (org_a, 'dept_lead_' || sfx, 'Department lead')
  returning id into role_l;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, role_l, k from unnest(array['assistant.copilot', 'reports.view', 'tasks.manage', 'rota.view']) k;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ul, role_l) returning id into ml;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into ms;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, ml, loc, dk), (org_a, ms, loc, dk);

  -- L1 Every tool names its modules, and every module named is a real module
  select count(*) into n from private.ai_core_tools t, unnest(t.modules) m
  where not exists (select 1 from public.modules x where x.key = m);
  if n <> 0 or (select modules from private.ai_core_tools where name = 'labour_summary')
               is distinct from array['reporting', 'rota']
     or (select modules from private.ai_core_tools where name = 'my_shifts') is distinct from array['rota'] then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L1 tool modules wrong (% unknown)', n;
  end if;
  npass := npass + 1;

  -- L2 The caller's level follows the single rule: owner management, lead department, team member staff
  perform set_config('request.jwt.claims', c_o, true);
  if private.workspace_level(org_a) is distinct from 'management' then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L2 owner is %', private.workspace_level(org_a);
  end if;
  perform set_config('request.jwt.claims', c_l, true);
  if private.workspace_level(org_a) is distinct from 'department' then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L2 lead is %', private.workspace_level(org_a);
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  if private.workspace_level(org_a) is distinct from 'staff' then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L2 team member is %', private.workspace_level(org_a);
  end if;
  npass := npass + 1;

  -- L3 A department lead holding the tool's permission cannot record an ok management-level tool;
  -- a department-level tool is recorded, and so is the refusal
  perform set_config('request.jwt.claims', c_l, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', loc, 'How are we doing?', 'practice', 1, null) b;
  ok := false;
  begin perform public.ai_run_tool_call(org_a, r1, k1, 1, 'labour_summary', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  exception when insufficient_privilege then ok := true; end;
  perform public.ai_run_tool_call(org_a, r1, k1, 1, 'labour_summary', 'not_permitted', 'level', '{}'::jsonb, '[]'::jsonb, 1);
  perform public.ai_run_tool_call(org_a, r1, k1, 2, 'food_safety_today', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  reset role;
  select count(*) into n from public.ai_tool_calls where run_id = r1;
  if not ok or n <> 2 then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L3 level not enforced (refused=%, rows=%)', ok, n;
  end if;
  npass := npass + 1;

  -- L4 The owner (management) records the management tool
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select b.run_id, b.run_key into r2, k2
  from public.ai_run_begin(org_a, 'copilot', loc, 'Labour this week?', 'practice', 1, null) b;
  perform public.ai_run_tool_call(org_a, r2, k2, 1, 'labour_summary', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  reset role;
  select count(*) into n from public.ai_tool_calls where run_id = r2 and tool = 'labour_summary' and status = 'ok';
  if n <> 1 then raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L4 owner call not recorded'; end if;
  npass := npass + 1;

  -- L5 With one of the tool's modules switched off, an ok result is refused (the refusal is not)
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'rota';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 2, 'my_shifts', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  exception when insufficient_privilege then ok := true; end;
  perform public.ai_run_tool_call(org_a, r2, k2, 2, 'my_shifts', 'not_permitted', 'module', '{}'::jsonb, '[]'::jsonb, 1);
  reset role;
  select count(*) into n from public.ai_tool_calls where run_id = r2;
  if not ok or n <> 2 then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L5 module not enforced (refused=%, rows=%)', ok, n;
  end if;
  npass := npass + 1;

  -- L6 The old audit-only helper is gone, and anon cannot run the level rule (20261210600200:
  -- private.workspace_level is invoker and describes only the caller, so signed-in people may run it)
  if to_regprocedure('private.ai_caller_level(uuid)') is not null
     or has_function_privilege('anon', 'private.workspace_level(uuid)', 'execute') then
    raise exception 'AI TOOL LEVEL MODULES TEST FAILED: L6 level helper is callable';
  end if;
  npass := npass + 1;

  raise exception 'AI TOOL LEVEL MODULES TESTS PASSED (%/%)', npass, total;
end
$t$;
