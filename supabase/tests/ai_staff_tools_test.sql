-- Taventra Hub · Staff AI tools wired into the AI Core (stream U, 10/12/2026).
-- The tool list (private.ai_core_tools) names the four staff tools with the code's sensitivity,
-- access, permission key and minimum workspace level; every registered tool names a real
-- permission; anon and signed-in people cannot read the list; an audited run records a staff
-- tool call only for someone holding the tool's permission (a refusal can always be recorded);
-- a run in one business cannot be written from another; the Copilot's own gate is unchanged
-- (a team member with assistant.ask alone still cannot start a run).
-- Self-rolling-back. success → "AI STAFF TOOLS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner of A; uc: member of A whose role holds assistant.copilot only;
  -- us: team member of A (assistant.ask, rota.view); ub: owner of B
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; role_c uuid; mc uuid; ms uuid;
  r1 uuid; k1 text; r2 uuid; k2 text;
  n int; ok boolean; npass int := 0; total constant int := 8;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_c text := json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'aist-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uc, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AI Staff A', 'aist-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AI Staff B', 'aist-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o
  where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'assistant'), (org_b, 'assistant'), (org_a, 'rota'), (org_a, 'tasks') on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  insert into public.roles (organisation_id, key, name) values (org_a, 'copilot_only_' || sfx, 'Copilot only')
  returning id into role_c;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, role_c, 'assistant.copilot');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uc, role_c) returning id into mc;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into ms;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mc, loc), (org_a, ms, loc);

  -- S1 The four staff tools are registered with the code's sensitivity, access, key and level
  select count(*) into n from private.ai_core_tools t
  where (t.name, t.sensitivity, t.access, t.permission, t.min_level) in (
    ('my_shifts', 'personal', 'read', 'rota.view', 'staff'),
    ('my_tasks', 'personal', 'read', 'assistant.ask', 'staff'),
    ('my_requests', 'personal', 'read', 'assistant.ask', 'staff'),
    ('procedures_for_me', 'operational', 'read', 'assistant.ask', 'staff'));
  if n <> 4 then raise exception 'AI STAFF TOOLS TEST FAILED: S1 staff tools registered % of 4', n; end if;
  npass := npass + 1;

  -- S2 Every registered tool (bar the unknown-tool placeholder) names a real permission and a level
  select count(*) into n from private.ai_core_tools t
  where t.name <> 'unknown_tool'
    and (t.permission is null or t.min_level is null
         or not exists (select 1 from public.permissions p where p.key = t.permission));
  if n <> 0 or (select count(*) from private.ai_core_tools) <> 29 then  -- 25 + the four regulatory tools (R3)
    raise exception 'AI STAFF TOOLS TEST FAILED: S2 % tools without a real permission or level', n;
  end if;
  npass := npass + 1;

  -- S3 Anon has nothing; signed-in people cannot read or change the tool list
  if has_table_privilege('anon', 'private.ai_core_tools', 'select')
     or has_table_privilege('authenticated', 'private.ai_core_tools', 'select')
     or has_table_privilege('authenticated', 'private.ai_core_tools', 'insert')
     or has_table_privilege('authenticated', 'private.ai_core_tools', 'update')
     or has_function_privilege('anon', 'public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer)', 'execute') then
    raise exception 'AI STAFF TOOLS TEST FAILED: S3 tool list or recording open to anon or members';
  end if;
  npass := npass + 1;

  -- S4 The owner (holds rota.view) records an ok staff tool call in their own run
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', loc, 'When am I working?', 'practice', 1, null) b;
  perform public.ai_run_tool_call(org_a, r1, k1, 1, 'my_shifts', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  reset role;
  select count(*) into n from public.ai_tool_calls
  where run_id = r1 and tool = 'my_shifts' and status = 'ok' and sensitivity = 'personal' and access = 'read';
  if n <> 1 then raise exception 'AI STAFF TOOLS TEST FAILED: S4 staff tool call not recorded'; end if;
  npass := npass + 1;

  -- S5 Without the tool's permission an ok result is refused; the refusal itself is recorded
  perform set_config('request.jwt.claims', c_c, true);
  set local role authenticated;
  select b.run_id, b.run_key into r2, k2
  from public.ai_run_begin(org_a, 'copilot', loc, 'When am I working?', 'practice', 1, null) b;
  ok := false;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 1, 'my_shifts', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin perform public.ai_run_tool_call(org_a, r2, k2, 1, 'my_tasks', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
    exception when insufficient_privilege then ok := true; end;
  end if;
  perform public.ai_run_tool_call(org_a, r2, k2, 1, 'my_shifts', 'not_permitted', 'permission', '{}'::jsonb, '[]'::jsonb, 1);
  reset role;
  select count(*) into n from public.ai_tool_calls where run_id = r2;
  if not ok or n <> 1 then
    raise exception 'AI STAFF TOOLS TEST FAILED: S5 ok without permission (refused=%, rows=%)', ok, n;
  end if;
  npass := npass + 1;

  -- S6 Another business cannot write into the run (its own org id or the run's)
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_tool_call(org_b, r1, k1, 2, 'my_tasks', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r1, k1, 2, 'my_tasks', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 2 then raise exception 'AI STAFF TOOLS TEST FAILED: S6 cross-business write (% of 2 refused)', n; end if;
  npass := npass + 1;

  -- S7 The Copilot's own gate is unchanged: assistant.ask alone cannot start a run
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'When am I working?', 'practice', 1, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AI STAFF TOOLS TEST FAILED: S7 team member started a run'; end if;
  npass := npass + 1;

  -- S8 A team member cannot read another person's tool calls (own rows only)
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ai_tool_calls where run_id in (r1, r2);
  reset role;
  if n <> 0 then raise exception 'AI STAFF TOOLS TEST FAILED: S8 team member read % tool calls', n; end if;
  npass := npass + 1;

  raise exception 'AI STAFF TOOLS TESTS PASSED (%/%)', npass, total;
end
$t$;
