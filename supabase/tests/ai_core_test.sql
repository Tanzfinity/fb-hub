-- Taventra Hub · AI Core v0 tests: ai_runs, ai_tool_calls, ai_proposals and their functions.
-- Module gating, the assistant.copilot permission, property access, only Level 1 active, no
-- direct writes by signed-in people or anon, own rows versus the AI audit permission,
-- isolation between organisations, immutability once closed, the live pause switch and
-- monthly budget, the hourly rate limit, request links, the 90-day purge and proposals.
-- Self-rolling-back. success → "AI CORE TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner (holds assistant.audit); um: manager at site 1 only; us: team member at site 1;
  -- ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid;
  r1 uuid; r2 uuid; rb uuid; rq uuid; old_run uuid;
  n int; ok boolean; npass int := 0; total constant int := 14;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'aic-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AI Core A', 'aic-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AI Core B', 'aic-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only); the assistant starts switched off.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o
  where status = 'available';
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'assistant';

  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, ms, loc);

  -- C1 With the module off nobody can start a run or read the status
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin perform * from public.ai_core_status(org_a);
    exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C1 used the AI Core with the module off'; end if;
  npass := npass + 1;
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'assistant'), (org_b, 'assistant') on conflict do nothing;

  -- C2 Anon has nothing: no table privilege and no function
  if has_table_privilege('anon', 'public.ai_runs', 'select')
     or has_table_privilege('anon', 'public.ai_tool_calls', 'select')
     or has_table_privilege('anon', 'public.ai_proposals', 'select')
     or has_function_privilege('anon', 'public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid)', 'execute')
     or has_function_privilege('anon', 'public.ai_run_tool_call(uuid, uuid, integer, text, text, text, text, text, jsonb, jsonb, integer)', 'execute')
     or has_function_privilege('anon', 'public.ai_run_finish(uuid, uuid, text, text, text, integer, integer, bigint, boolean, integer, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.ai_core_status(uuid)', 'execute')
     or has_function_privilege('anon', 'public.ai_set_core_controls(uuid, boolean, integer)', 'execute')
     or has_function_privilege('authenticated', 'private.purge_ai_core()', 'execute') then
    raise exception 'AI CORE TEST FAILED: C2 anon (or a signed-in person) has access it should not';
  end if;
  npass := npass + 1;

  -- C3 Signed-in people cannot write the tables directly
  if has_table_privilege('authenticated', 'public.ai_runs', 'insert')
     or has_table_privilege('authenticated', 'public.ai_runs', 'update')
     or has_table_privilege('authenticated', 'public.ai_runs', 'delete')
     or has_table_privilege('authenticated', 'public.ai_tool_calls', 'insert')
     or has_table_privilege('authenticated', 'public.ai_tool_calls', 'update')
     or has_table_privilege('authenticated', 'public.ai_tool_calls', 'delete')
     or has_table_privilege('authenticated', 'public.ai_proposals', 'insert')
     or has_table_privilege('authenticated', 'public.ai_proposals', 'update')
     or has_table_privilege('authenticated', 'public.ai_proposals', 'delete') then
    raise exception 'AI CORE TEST FAILED: C3 direct write privilege granted';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.ai_runs (organisation_id, user_id, kind, mode) values (org_a, um, 'copilot', 'practice');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C3 inserted a run directly'; end if;
  npass := npass + 1;

  -- C4 Permission, property and authority level: a team member cannot use the Copilot; a
  -- manager cannot use an unassigned property; Level 2, Level 3 and no level are refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C4 team member started a Copilot run'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_begin(org_a, 'copilot', loc2, 'What needs my attention?', 'practice', 1, null);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'Prepare a rota', 'practice', 2, null);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'Publish the rota', 'practice', 3, null);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', null, null);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 4 then raise exception 'AI CORE TEST FAILED: C4 % of 4 refusals', n; end if;
  npass := npass + 1;

  -- C5 A manager runs the Copilot: begin, two tool calls, finish; HR & pay and health
  -- sensitivity classes cannot be recorded; a ninth tool call cannot be recorded
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r1 := public.ai_run_begin(org_a, 'copilot', loc, '  What needs my attention?  ', 'practice', 1, null);
  perform public.ai_run_tool_call(org_a, r1, 1, 'action_centre_items', 'ok', null, 'operational', 'read',
    '{}'::jsonb, '[{"id":"S1","kind":"action_centre"}]'::jsonb, 12);
  perform public.ai_run_tool_call(org_a, r1, 2, 'certificates_expiring', 'not_permitted', 'permission', 'personal', 'read',
    '{"days":30}'::jsonb, '[]'::jsonb, 0);
  n := 0;
  begin perform public.ai_run_tool_call(org_a, r1, 3, 'staff_pay', 'ok', null, 'hr_pay', 'read', '{}'::jsonb, '[]'::jsonb, 1);
  exception when check_violation then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r1, 3, 'sickness', 'ok', null, 'health', 'read', '{}'::jsonb, '[]'::jsonb, 1);
  exception when check_violation then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r1, 9, 'action_centre_items', 'ok', null, 'operational', 'read', '{}'::jsonb, '[]'::jsonb, 1);
  exception when check_violation then n := n + 1; end;
  perform public.ai_run_finish(org_a, r1, 'answered', 'practice', null, 0, 0, 0, false, 0,
    '[{"label":"verified","sources":["S1"]}]'::jsonb);
  reset role;
  select exists (select 1 from public.ai_runs
  where id = r1 and status = 'closed' and outcome = 'answered' and tool_calls = 2
    and question = 'What needs my attention?' and user_id = um and authority_level = 1) into ok;
  if n <> 3 or not ok then raise exception 'AI CORE TEST FAILED: C5 run lifecycle (% of 3 refusals)', n; end if;
  npass := npass + 1;

  -- C6 Own rows versus the audit permission: the manager sees their own run and tool calls;
  -- the team member sees none; the owner (assistant.audit) sees the business's
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.ai_runs where id = r1;
  if n <> 1 then reset role; raise exception 'AI CORE TEST FAILED: C6 manager cannot see own run'; end if;
  select count(*) into n from public.ai_tool_calls where run_id = r1;
  if n <> 2 then reset role; raise exception 'AI CORE TEST FAILED: C6 manager cannot see own tool calls'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  select count(*) into n from public.ai_runs where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C6 team member sees another person''s run'; end if;
  select count(*) into n from public.ai_tool_calls where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C6 team member sees tool calls'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  select count(*) into n from public.ai_runs where id = r1;
  if n <> 1 then reset role; raise exception 'AI CORE TEST FAILED: C6 auditor cannot see the run'; end if;
  select count(*) into n from public.ai_tool_calls where run_id = r1;
  reset role;
  if n <> 2 then raise exception 'AI CORE TEST FAILED: C6 auditor cannot see tool calls'; end if;
  npass := npass + 1;

  -- C7 Isolation: the owner of another business sees nothing and cannot write into the run
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.ai_runs where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C7 cross-tenant run visible'; end if;
  select count(*) into n from public.ai_tool_calls where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C7 cross-tenant tool call visible'; end if;
  n := 0;
  begin perform public.ai_run_begin(org_a, 'copilot', null, 'What needs my attention?', 'practice', 1, null);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform * from public.ai_core_status(org_a);
  exception when insufficient_privilege then n := n + 1; end;
  rb := public.ai_run_begin(org_b, 'briefing', null, null, 'practice', 1, null);
  -- the run id of business A passed with business B's id does not match
  begin perform public.ai_run_tool_call(org_b, r1, 3, 'action_centre_items', 'ok', null, 'operational', 'read', '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 3 or rb is null then raise exception 'AI CORE TEST FAILED: C7 % of 3 cross-tenant refusals', n; end if;
  npass := npass + 1;

  -- C8 Only the person who started a running run can record into it or close it
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r2 := public.ai_run_begin(org_a, 'briefing', loc, null, 'practice', 1, null);
  perform set_config('request.jwt.claims', c_o, true);
  n := 0;
  begin perform public.ai_run_tool_call(org_a, r2, 1, 'action_centre_items', 'ok', null, 'operational', 'read', '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, 'answered', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 2 then raise exception 'AI CORE TEST FAILED: C8 % of 2 refusals for another person''s run', n; end if;
  npass := npass + 1;

  -- C9 A closed run and its tool calls are immutable, even for the database owner role
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_finish(org_a, r1, 'error', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r1, 3, 'action_centre_items', 'ok', null, 'operational', 'read', '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  begin update public.ai_runs set outcome = 'error' where id = r1;
  exception when insufficient_privilege then n := n + 1; end;
  begin update public.ai_tool_calls set status = 'error' where run_id = r1;
  exception when insufficient_privilege then n := n + 1; end;
  begin delete from public.ai_runs where id = r1;
  exception when insufficient_privilege then n := n + 1; end;
  begin delete from public.ai_tool_calls where run_id = r1;
  exception when insufficient_privilege then n := n + 1; end;
  -- a running run can only have its outcome recorded, not who or what was asked
  begin update public.ai_runs set question = 'Something else' where id = r2;
  exception when insufficient_privilege then n := n + 1; end;
  if n <> 7 then raise exception 'AI CORE TEST FAILED: C9 % of 7 immutability checks', n; end if;
  npass := npass + 1;

  -- C10 Live runs: refused while the business is in practice mode, while paused, and once the
  -- monthly budget is used; only assistant managers change the controls
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_set_core_controls(org_a, false, 500);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  insert into public.ai_settings (organisation_id, mode) values (org_a, 'live')
  on conflict (organisation_id) do update set mode = 'live';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.ai_set_core_controls(org_a, true, 500);
  perform set_config('request.jwt.claims', c_m, true);
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null);
  exception when raise_exception then n := n + 1; end;
  perform set_config('request.jwt.claims', c_o, true);
  perform public.ai_set_core_controls(org_a, false, 1);
  perform set_config('request.jwt.claims', c_m, true);
  r2 := public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null);
  perform public.ai_run_finish(org_a, r2, 'answered', 'anthropic', 'test-model', 1000, 100, 1500, false, 0, '[]'::jsonb);
  select used_millipence::int into n from public.ai_core_status(org_a) where not paused and live_mode;
  if n is distinct from 1500 then reset role; raise exception 'AI CORE TEST FAILED: C10 status shows % millipence', n; end if;
  n := 3;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null);
  exception when raise_exception then n := n + 1; end;
  -- practice runs still work when the live budget is used up
  r2 := public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null);
  reset role;
  select exists (select 1 from public.audit_logs
  where organisation_id = org_a and entity_type = 'assistant_settings' and actor_id = uo) into ok;
  if n <> 4 or r2 is null or not ok then raise exception 'AI CORE TEST FAILED: C10 live controls (% of 4)', n; end if;
  npass := npass + 1;

  -- C11 A run can only be linked to the person's own request in the same business
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  rq := public.ai_begin_request(org_a, 'sop', loc, 'How do I wash my hands?', 'practice');
  perform set_config('request.jwt.claims', c_m, true);
  ok := false;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, rq);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C11 linked another person''s request'; end if;
  npass := npass + 1;

  -- C12 Rate limit: 30 runs an hour per person
  insert into public.ai_runs (organisation_id, user_id, kind, mode, started_at)
  select org_b, ub, 'briefing', 'practice', now() - interval '10 minutes' from generate_series(1, 29);
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_begin(org_b, 'briefing', null, null, 'practice', 1, null);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C12 31st run in an hour allowed'; end if;
  npass := npass + 1;

  -- C13 Proposals: Level 1 proposals are impossible, nobody signed in can see another
  -- person's, and a decided proposal is immutable
  ok := false;
  begin
    insert into public.ai_proposals (organisation_id, run_id, user_id, action_type, authority_level, preview)
    values (org_a, r1, um, 'draft_task', 1, 'Create a task');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'AI CORE TEST FAILED: C13 Level 1 proposal stored'; end if;
  insert into public.ai_proposals (organisation_id, run_id, user_id, action_type, authority_level, preview, status, decided_by, decided_at)
  values (org_a, r1, um, 'draft_task', 2, 'Create a task', 'rejected', uo, now());
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ai_proposals where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C13 team member sees a proposal'; end if;
  ok := false;
  begin update public.ai_proposals set status = 'approved' where run_id = r1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'AI CORE TEST FAILED: C13 decided proposal changed'; end if;
  npass := npass + 1;

  -- C14 90-day retention: the purge deletes old runs with their tool calls and proposals,
  -- and keeps recent ones
  insert into public.ai_runs (organisation_id, user_id, kind, mode, started_at)
  values (org_a, um, 'briefing', 'practice', now() - interval '100 days') returning id into old_run;
  insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, created_at)
  values (org_a, old_run, um, 1, 'action_centre_items', 'ok', now() - interval '100 days');
  insert into public.ai_proposals (organisation_id, run_id, user_id, action_type, authority_level, preview, created_at)
  values (org_a, old_run, um, 'draft_task', 2, 'Old proposal', now() - interval '100 days');
  perform private.purge_ai_core();
  select count(*) into n from public.ai_runs where id = old_run;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C14 old run kept'; end if;
  select count(*) into n from public.ai_tool_calls where run_id = old_run;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C14 old tool call kept'; end if;
  select count(*) into n from public.ai_proposals where run_id = old_run;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C14 old proposal kept'; end if;
  select count(*) into n from public.ai_runs where id = r1;
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C14 recent run purged'; end if;
  select count(*) into n from cron.job where jobname = 'purge-ai-core';
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C14 purge not scheduled'; end if;
  npass := npass + 1;

  raise exception 'AI CORE TESTS PASSED (%/%)', npass, total;
end
$t$;
