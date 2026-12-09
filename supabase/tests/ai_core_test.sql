-- Taventra Hub · AI Core v0 tests: ai_runs, ai_tool_calls, ai_proposals and their functions.
-- Module gating, the assistant.copilot permission, property access, only Level 1 active, no
-- direct writes by signed-in people or anon, own rows versus the AI audit permission,
-- isolation between organisations, server-held run keys (a person cannot write into or close
-- a run the server started), registered tools and in-order tool calls, cost rules (practice
-- runs cost nothing, a per-run cap, known providers and model shapes), immutability once
-- closed, the live pause switch and monthly budget, who may read the status and spend, the
-- hourly rate limit, request links, proposals, closing stale runs, the 90-day purge, the
-- server proof needed to start a live run (its own error code AIP01) and to give a live SOP
-- answer, and providers that must match the run mode.
-- Self-rolling-back. success → "AI CORE TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner (holds assistant.audit and assistant.manage); um: manager at site 1 only
  -- (assistant.copilot); us: team member at site 1 (assistant.ask only); uh: HR & payroll
  -- (no assistant permission); ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  uh uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid;
  r1 uuid; k1 text; r2 uuid; k2 text; rb uuid; kb text; rq uuid; old_run uuid; stale uuid; fresh uuid;
  n int; ok boolean; npass int := 0; total constant int := 21;
  proof text := md5(random()::text) || md5(random()::text);
  st record;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_h text := json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'aic-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, uh, ub]) as x;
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
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member'), (uh, 'hr_payroll')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select count(*) into n from public.memberships where organisation_id = org_a and user_id in (um, us, uh);
  if n <> 3 then raise exception 'AI CORE TEST FAILED: fixture roles missing (% of 3)', n; end if;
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
  values (org_a, 'assistant'), (org_b, 'assistant'), (org_a, 'daily_operations') on conflict do nothing;

  -- C2 Anon has nothing: no table privilege and no function
  if has_table_privilege('anon', 'public.ai_runs', 'select')
     or has_table_privilege('anon', 'public.ai_tool_calls', 'select')
     or has_table_privilege('anon', 'public.ai_proposals', 'select')
     or has_function_privilege('anon', 'public.ai_run_begin(uuid, text, uuid, text, text, integer, uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer)', 'execute')
     or has_function_privilege('anon', 'public.ai_run_finish(uuid, uuid, text, text, text, text, integer, integer, bigint, boolean, integer, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.ai_core_status(uuid)', 'execute')
     or has_function_privilege('anon', 'public.ai_set_core_controls(uuid, boolean, integer)', 'execute')
     or has_function_privilege('authenticated', 'private.purge_ai_core()', 'execute')
     or has_function_privilege('authenticated', 'private.ai_close_stale_runs()', 'execute')
     or has_function_privilege('authenticated', 'private.ai_run_key_ok(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'private.ai_server_proof_ok(text)', 'execute') then
    raise exception 'AI CORE TEST FAILED: C2 anon (or a signed-in person) has access it should not';
  end if;
  npass := npass + 1;

  -- C3 Signed-in people cannot write the tables, or read the run keys or the tool list
  if has_table_privilege('authenticated', 'public.ai_runs', 'insert')
     or has_table_privilege('authenticated', 'public.ai_runs', 'update')
     or has_table_privilege('authenticated', 'public.ai_runs', 'delete')
     or has_table_privilege('authenticated', 'public.ai_tool_calls', 'insert')
     or has_table_privilege('authenticated', 'public.ai_tool_calls', 'update')
     or has_table_privilege('authenticated', 'public.ai_tool_calls', 'delete')
     or has_table_privilege('authenticated', 'public.ai_proposals', 'insert')
     or has_table_privilege('authenticated', 'public.ai_proposals', 'update')
     or has_table_privilege('authenticated', 'public.ai_proposals', 'delete')
     or has_table_privilege('authenticated', 'private.ai_run_keys', 'select')
     or has_table_privilege('authenticated', 'private.ai_core_tools', 'select')
     or has_table_privilege('authenticated', 'private.ai_server_secret', 'select') then
    raise exception 'AI CORE TEST FAILED: C3 direct privilege granted';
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

  -- C5 A run with its key: begin, two tool calls, finish. The key is stored only as a hash
  -- and deleted when the run closes. Sensitivity comes from the tool list, not the caller.
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', loc, '  What needs my attention?  ', 'practice', 1, null) b;
  perform public.ai_run_tool_call(org_a, r1, k1, 1, 'checklists_today', 'ok', null,
    '{}'::jsonb, '[{"id":"S1","kind":"checklists"}]'::jsonb, 12);
  perform public.ai_run_tool_call(org_a, r1, k1, 2, 'certificates_expiring', 'not_permitted', 'permission',
    '{"days":30}'::jsonb, '[]'::jsonb, 0);
  reset role;
  select count(*) into n from private.ai_run_keys
  where run_id = r1 and key_hash = sha256(convert_to(k1, 'UTF8')) and key_hash <> convert_to(k1, 'UTF8');
  if n <> 1 or length(k1) < 60 then raise exception 'AI CORE TEST FAILED: C5 run key not stored as a hash'; end if;
  select count(*) into n from public.ai_tool_calls
  where run_id = r1 and ((seq = 1 and sensitivity = 'operational' and access = 'read')
                         or (seq = 2 and sensitivity = 'personal' and access = 'read'));
  if n <> 2 then raise exception 'AI CORE TEST FAILED: C5 tool sensitivity not from the tool list'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.ai_run_finish(org_a, r1, k1, 'answered', 'practice', null, 0, 0, 0, false, 0,
    '[{"label":"verified","sources":["S1"]}]'::jsonb);
  reset role;
  select exists (select 1 from public.ai_runs
  where id = r1 and status = 'closed' and outcome = 'answered' and tool_calls = 2
    and question = 'What needs my attention?' and user_id = um and authority_level = 1) into ok;
  select count(*) into n from private.ai_run_keys where run_id = r1;
  if not ok or n <> 0 then raise exception 'AI CORE TEST FAILED: C5 run lifecycle'; end if;
  npass := npass + 1;

  -- C6 Tool calls: only registered tools, an unknown tool only as refused, strictly in order;
  -- HR & pay and health sensitivity cannot be stored even by the database owner role
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select b.run_id, b.run_key into r2, k2
  from public.ai_run_begin(org_a, 'briefing', loc, null, 'practice', 1, null) b;
  n := 0;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 1, 'pay_rates_lookup', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 1, 'unknown_tool', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when raise_exception then n := n + 1; end;
  perform public.ai_run_tool_call(org_a, r2, k2, 1, 'unknown_tool', 'not_permitted', 'unknown_tool', '{}'::jsonb, '[]'::jsonb, 1);
  begin perform public.ai_run_tool_call(org_a, r2, k2, 3, 'approvals_waiting', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 1, 'approvals_waiting', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when raise_exception then n := n + 1; end;
  perform public.ai_run_tool_call(org_a, r2, k2, 2, 'approvals_waiting', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  reset role;
  begin
    insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, sensitivity)
    values (org_a, r2, um, 3, 'staff_pay', 'ok', 'hr_pay');
  exception when check_violation then n := n + 1; end;
  begin
    insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, sensitivity)
    values (org_a, r2, um, 3, 'sickness', 'ok', 'health');
  exception when check_violation then n := n + 1; end;
  select count(*) = 2 into ok from public.ai_tool_calls where run_id = r2;
  if n <> 6 or not ok then raise exception 'AI CORE TEST FAILED: C6 % of 6 tool call refusals', n; end if;
  npass := npass + 1;

  -- C7 A person cannot write into or close a run without its key: not another person, and
  -- not the person who started it (the server holds the key)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 3, 'approvals_waiting', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  perform set_config('request.jwt.claims', c_m, true);
  begin perform public.ai_run_finish(org_a, r2, null, 'answered', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, 'guessed-key', 'answered', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, k1, 'answered', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r2, 'guessed-key', 3, 'approvals_waiting', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 6 then raise exception 'AI CORE TEST FAILED: C7 % of 6 refusals without the key', n; end if;
  npass := npass + 1;

  -- C8 Own rows versus the audit permission: the manager sees their own run and tool calls;
  -- the team member sees none; the owner (assistant.audit) sees the business's
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.ai_runs where id = r1;
  if n <> 1 then reset role; raise exception 'AI CORE TEST FAILED: C8 manager cannot see own run'; end if;
  select count(*) into n from public.ai_tool_calls where run_id = r1;
  if n <> 2 then reset role; raise exception 'AI CORE TEST FAILED: C8 manager cannot see own tool calls'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  select count(*) into n from public.ai_runs where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C8 team member sees another person''s run'; end if;
  select count(*) into n from public.ai_tool_calls where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C8 team member sees tool calls'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  select count(*) into n from public.ai_runs where id = r1;
  if n <> 1 then reset role; raise exception 'AI CORE TEST FAILED: C8 auditor cannot see the run'; end if;
  select count(*) into n from public.ai_tool_calls where run_id = r1;
  reset role;
  if n <> 2 then raise exception 'AI CORE TEST FAILED: C8 auditor cannot see tool calls'; end if;
  npass := npass + 1;

  -- C9 Isolation: the owner of another business sees nothing and cannot write into the run
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.ai_runs where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C9 cross-tenant run visible'; end if;
  select count(*) into n from public.ai_tool_calls where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AI CORE TEST FAILED: C9 cross-tenant tool call visible'; end if;
  n := 0;
  begin perform public.ai_run_begin(org_a, 'copilot', null, 'What needs my attention?', 'practice', 1, null);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform * from public.ai_core_status(org_a);
  exception when insufficient_privilege then n := n + 1; end;
  select b.run_id, b.run_key into rb, kb from public.ai_run_begin(org_b, 'briefing', null, null, 'practice', 1, null) b;
  -- business A's run with business B's id and even a valid key of B's own run
  begin perform public.ai_run_tool_call(org_b, r2, kb, 3, 'action_centre_items', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  if n <> 3 or rb is null then raise exception 'AI CORE TEST FAILED: C9 % of 3 cross-tenant refusals', n; end if;
  npass := npass + 1;

  -- C10 A closed run and its tool calls are immutable, even for the database owner role
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_finish(org_a, r1, k1, 'error', 'practice', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when insufficient_privilege then n := n + 1; end;
  begin perform public.ai_run_tool_call(org_a, r1, k1, 3, 'action_centre_items', 'ok', null, '{}'::jsonb, '[]'::jsonb, 1);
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
  if n <> 7 then raise exception 'AI CORE TEST FAILED: C10 % of 7 immutability checks', n; end if;
  npass := npass + 1;

  -- C11 Cost rules: a practice run costs nothing and cannot claim a live provider; a live
  -- run's cost is capped at 20p; unknown providers and model names are refused
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'anthropic', 'claude-test-1', 10, 10, 500, false, 0, '[]'::jsonb);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'openai', null, 0, 0, 0, false, 0, '[]'::jsonb);
  exception when check_violation or raise_exception then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'practice', 'made-up-model', 0, 0, 0, false, 0, '[]'::jsonb);
  exception when raise_exception then n := n + 1; end;
  perform public.ai_run_finish(org_a, r2, k2, 'answered', 'practice', null, 999, 999, 900000000000, false, 0, '[]'::jsonb);
  reset role;
  select exists (select 1 from public.ai_runs
    where id = r2 and status = 'closed' and cost_millipence = 0 and input_tokens = 0 and output_tokens = 0
          and model is null) into ok;
  if n <> 3 or not ok then raise exception 'AI CORE TEST FAILED: C11 practice cost rules (% of 3)', n; end if;
  -- live: cap. The server's proof is set up here (fixture: a random value, hash only).
  delete from private.ai_server_secret;
  insert into private.ai_server_secret (secret_hash) values (sha256(convert_to(proof, 'UTF8')));
  insert into public.ai_settings (organisation_id, mode) values (org_a, 'live')
  on conflict (organisation_id) do update set mode = 'live';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select b.run_id, b.run_key into r2, k2
  from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof) b;
  perform public.ai_run_finish(org_a, r2, k2, 'answered', 'anthropic', 'claude-test-1', 1000, 100, 900000000000, false, 0, '[]'::jsonb);
  reset role;
  select cost_millipence::int into n from public.ai_runs where id = r2;
  if n <> 20000 then raise exception 'AI CORE TEST FAILED: C11 live cost not capped (%)', n; end if;
  update public.ai_settings set mode = 'practice' where organisation_id = org_a;
  npass := npass + 1;

  -- C12 Live runs: refused while the business is in practice mode, while paused, and once the
  -- monthly budget is used; only assistant managers change the controls
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_set_core_controls(org_a, false, 500);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  update public.ai_settings set mode = 'live' where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.ai_set_core_controls(org_a, true, 500);
  perform set_config('request.jwt.claims', c_m, true);
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof);
  exception when raise_exception then n := n + 1; end;
  -- budget 20p: the capped 20p run above has used it all
  perform set_config('request.jwt.claims', c_o, true);
  perform public.ai_set_core_controls(org_a, false, 20);
  perform set_config('request.jwt.claims', c_m, true);
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof);
  exception when raise_exception then n := n + 1; end;
  -- practice runs still work when the live budget is used up
  select b.run_id into r2 from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null) b;
  -- with budget left, a live run starts
  perform set_config('request.jwt.claims', c_o, true);
  perform public.ai_set_core_controls(org_a, false, 500);
  perform set_config('request.jwt.claims', c_m, true);
  select b.run_id into rq from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof) b;
  reset role;
  select exists (select 1 from public.audit_logs
  where organisation_id = org_a and entity_type = 'assistant_settings' and actor_id = uo) into ok;
  if n <> 4 or r2 is null or rq is null or not ok then
    raise exception 'AI CORE TEST FAILED: C12 live controls (% of 4)', n;
  end if;
  npass := npass + 1;

  -- C13 Status: people who can use the assistant see live/paused/budget left; only assistant
  -- managers see the budget and spend; people without an assistant permission see nothing
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select * into st from public.ai_core_status(org_a);
  if not (st.live_mode and not st.paused and st.budget_left and st.monthly_budget_pence = 500
          and st.used_millipence = 20000) then
    reset role; raise exception 'AI CORE TEST FAILED: C13 owner status %', row_to_json(st);
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  select * into st from public.ai_core_status(org_a);
  if not (st.live_mode and st.budget_left and st.monthly_budget_pence is null and st.used_millipence is null) then
    reset role; raise exception 'AI CORE TEST FAILED: C13 manager sees figures %', row_to_json(st);
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  select * into st from public.ai_core_status(org_a);
  if st.used_millipence is not null or st.monthly_budget_pence is not null then
    reset role; raise exception 'AI CORE TEST FAILED: C13 team member sees figures';
  end if;
  perform set_config('request.jwt.claims', c_h, true);
  ok := false;
  begin perform * from public.ai_core_status(org_a);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C13 member without assistant access read the status'; end if;
  npass := npass + 1;

  -- C14 A run can only be linked to the person's own request in the same business
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  rq := public.ai_begin_request(org_a, 'sop', loc, 'How do I wash my hands?', 'practice');
  perform set_config('request.jwt.claims', c_m, true);
  ok := false;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, rq);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C14 linked another person''s request'; end if;
  npass := npass + 1;

  -- C15 Rate limit: 30 runs an hour per person
  insert into public.ai_runs (organisation_id, user_id, kind, mode, started_at)
  select org_b, ub, 'briefing', 'practice', now() - interval '10 minutes' from generate_series(1, 29);
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_begin(org_b, 'briefing', null, null, 'practice', 1, null);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'AI CORE TEST FAILED: C15 31st run in an hour allowed'; end if;
  npass := npass + 1;

  -- C16 Proposals: Level 1 proposals are impossible, nobody signed in can see another
  -- person's, and a decided proposal is immutable
  ok := false;
  begin
    insert into public.ai_proposals (organisation_id, run_id, user_id, action_type, authority_level, preview)
    values (org_a, r1, um, 'draft_task', 1, 'Create a task');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'AI CORE TEST FAILED: C16 Level 1 proposal stored'; end if;
  insert into public.ai_proposals (organisation_id, run_id, user_id, action_type, authority_level, preview, status, decided_by, decided_at)
  values (org_a, r1, um, 'draft_task', 2, 'Create a task', 'rejected', uo, now());
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ai_proposals where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C16 team member sees a proposal'; end if;
  ok := false;
  begin update public.ai_proposals set status = 'approved' where run_id = r1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'AI CORE TEST FAILED: C16 decided proposal changed'; end if;
  npass := npass + 1;

  -- C17 Runs left open are closed after 15 minutes, with their keys removed
  insert into public.ai_runs (organisation_id, user_id, kind, mode, started_at)
  values (org_a, um, 'briefing', 'practice', now() - interval '20 minutes') returning id into stale;
  insert into private.ai_run_keys (run_id, key_hash) values (stale, sha256(convert_to('k', 'UTF8')));
  insert into public.ai_runs (organisation_id, user_id, kind, mode, started_at)
  values (org_a, um, 'briefing', 'practice', now() - interval '5 minutes') returning id into fresh;
  perform private.ai_close_stale_runs();
  select count(*) into n from public.ai_runs where id = stale and status = 'closed' and outcome = 'error';
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C17 stale run left open'; end if;
  select count(*) into n from private.ai_run_keys where run_id = stale;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C17 stale run key kept'; end if;
  select count(*) into n from public.ai_runs where id = fresh and status = 'running';
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C17 recent run closed'; end if;
  select count(*) into n from cron.job where jobname = 'close-stale-ai-runs';
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C17 closer not scheduled'; end if;
  npass := npass + 1;

  -- C18 90-day retention: the purge deletes old runs with their tool calls and proposals,
  -- and keeps recent ones
  insert into public.ai_runs (organisation_id, user_id, kind, mode, started_at)
  values (org_a, um, 'briefing', 'practice', now() - interval '100 days') returning id into old_run;
  insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, created_at)
  values (org_a, old_run, um, 1, 'action_centre_items', 'ok', now() - interval '100 days');
  insert into public.ai_proposals (organisation_id, run_id, user_id, action_type, authority_level, preview, created_at)
  values (org_a, old_run, um, 'draft_task', 2, 'Old proposal', now() - interval '100 days');
  perform private.purge_ai_core();
  select count(*) into n from public.ai_runs where id = old_run;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C18 old run kept'; end if;
  select count(*) into n from public.ai_tool_calls where run_id = old_run;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C18 old tool call kept'; end if;
  select count(*) into n from public.ai_proposals where run_id = old_run;
  if n <> 0 then raise exception 'AI CORE TEST FAILED: C18 old proposal kept'; end if;
  select count(*) into n from public.ai_runs where id = r1;
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C18 recent run purged'; end if;
  select count(*) into n from cron.job where jobname = 'purge-ai-core';
  if n <> 1 then raise exception 'AI CORE TEST FAILED: C18 purge not scheduled'; end if;
  npass := npass + 1;

  -- C19 Only the server starts a live run: without the proof, with a wrong one, or with the
  -- right one while no secret is stored (fail closed), a live run is refused; practice runs
  -- need no proof (business is in live mode with budget left here)
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  n := 0;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null);
  exception when sqlstate 'AIP01' then n := n + 1; end;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, 'x' || proof);
  exception when sqlstate 'AIP01' then n := n + 1; end;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, left(proof, 31));
  exception when sqlstate 'AIP01' then n := n + 1; end;
  select b.run_id into r2 from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null) b;
  select b.run_id into rq from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof) b;
  reset role;
  delete from private.ai_server_secret;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof);
  exception when sqlstate 'AIP01' then n := n + 1; end;
  reset role;
  if n <> 4 or r2 is null or rq is null then
    raise exception 'AI CORE TEST FAILED: C19 live run without the server proof (% of 4)', n;
  end if;
  insert into private.ai_server_secret (secret_hash) values (sha256(convert_to(proof, 'UTF8')));
  npass := npass + 1;

  -- C20 The provider and model must match the run's mode: a live run cannot close as practice
  -- or mock (or with a test model), a practice run cannot close with a provider model
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select b.run_id, b.run_key into r2, k2
  from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, proof) b;
  n := 0;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'practice', null, 0, 0, 20000, true, 0, '[]'::jsonb);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'mock', 'mock-x', 0, 0, 20000, false, 0, '[]'::jsonb);
  exception when raise_exception then n := n + 1; end;
  begin perform public.ai_run_finish(org_a, r2, k2, 'answered', 'anthropic', 'mock-x', 0, 0, 0, false, 0, '[]'::jsonb);
  exception when raise_exception then n := n + 1; end;
  perform public.ai_run_finish(org_a, r2, k2, 'answered', 'anthropic', null, 0, 0, 0, true, 0, '[]'::jsonb);
  select b.run_id, b.run_key into rb, kb
  from public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null) b;
  begin perform public.ai_run_finish(org_a, rb, kb, 'answered', 'practice', 'claude-test-1', 0, 0, 0, false, 0, '[]'::jsonb);
  exception when raise_exception then n := n + 1; end;
  perform public.ai_run_finish(org_a, rb, kb, 'answered', 'mock', 'mock-x', 0, 0, 0, false, 0, '[]'::jsonb);
  reset role;
  select exists (select 1 from public.ai_runs where id = r2 and status = 'closed' and provider = 'anthropic' and fallback)
     and exists (select 1 from public.ai_runs where id = rb and status = 'closed' and provider = 'mock')
    into ok;
  if n <> 4 or not ok then
    raise exception 'AI CORE TEST FAILED: C20 provider must match the run mode (% of 4)', n;
  end if;
  npass := npass + 1;

  -- C21 Live SOP answers need the same proof: ai_live_proof_ok() is true only for the exact
  -- proof while its hash is stored, only for people who may use the assistant in that
  -- business, and never for anon
  n := 0;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  if public.ai_live_proof_ok(org_a, proof) then n := n + 1; end if;
  if not public.ai_live_proof_ok(org_a, 'x' || proof) then n := n + 1; end if;
  if not public.ai_live_proof_ok(org_a, null) then n := n + 1; end if;
  perform set_config('request.jwt.claims', c_h, true);
  begin perform public.ai_live_proof_ok(org_a, proof);
  exception when insufficient_privilege then n := n + 1; end;
  perform set_config('request.jwt.claims', c_b, true);
  begin perform public.ai_live_proof_ok(org_a, proof);
  exception when insufficient_privilege then n := n + 1; end;
  reset role;
  delete from private.ai_server_secret;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  if not public.ai_live_proof_ok(org_a, proof) then n := n + 1; end if;
  reset role;
  if has_function_privilege('anon', 'public.ai_live_proof_ok(uuid, text)', 'execute') then n := n - 10; end if;
  if n <> 6 then raise exception 'AI CORE TEST FAILED: C21 SOP live proof check (% of 6)', n; end if;
  npass := npass + 1;

  raise exception 'AI CORE TESTS PASSED (%/%)', npass, total;
end
$t$;
