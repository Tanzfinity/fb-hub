-- Taventra Hub · AI readiness sweep (plan 2026-12-10): the ten new read tools in the AI Core
-- catalogue (T1-T3) and the business events the modules emit for the AI Core (E1-E23, added by
-- the later tasks of the plan).
-- Self-rolling-back. success → "AI READINESS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner of A (management); us: team member of A (staff)
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; loc uuid; dk uuid; ms uuid;
  r1 uuid; k1 text; r2 uuid; k2 text;
  n int; ok boolean; npass int := 0; total constant int := 3;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'aird-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AI Ready A', 'aird-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['assistant', 'stock', 'housekeeping', 'pms']) m
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Housekeeping', 'other') returning id into dk;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member'
  returning id into ms;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, ms, loc, dk);
  -- The team member may start a Copilot run and view the housekeeping board, so only their
  -- level stops the tool.
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org_a, r.id, k from public.roles r, unnest(array['assistant.copilot', 'housekeeping.view']) k
  where r.organisation_id = org_a and r.key = 'team_member'
  on conflict do nothing;

  -- T1 The ten tools are in the catalogue with the code's permission, level and modules
  select count(*) into n from private.ai_core_tools t
  join (values
    ('allergens_attention', 'operational', 'assistant.copilot', array['allergens']),
    ('audits_attention', 'personal', 'assistant.copilot', array['audits']),
    ('briefings_attention', 'personal', 'assistant.copilot', array['briefings']),
    ('events_attention', 'personal', 'assistant.copilot', array['events']),
    ('handovers_attention', 'personal', 'assistant.copilot', array['handovers']),
    ('stock_attention', 'operational', 'assistant.copilot', array['stock']),
    ('sops_attention', 'operational', 'assistant.copilot', array['sop_library']),
    ('time_attention', 'operational', 'assistant.copilot', array['time_attendance']),
    ('housekeeping_rooms', 'operational', 'housekeeping.view', array['housekeeping']),
    ('hotel_figures', 'operational', 'pms.view', array['pms'])
  ) as v(name, sensitivity, permission, modules)
    on v.name = t.name and v.sensitivity = t.sensitivity and v.permission = t.permission
   and v.modules = t.modules and t.access = 'read' and t.min_level = 'department';
  if n <> 10 then
    raise exception 'AI READINESS TEST FAILED: T1 % of 10 tools registered as expected', n;
  end if;
  npass := npass + 1;

  -- T2 With Stock switched off, an ok stock_attention call is refused (the refusal is recorded)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select b.run_id, b.run_key into r1, k1
  from public.ai_run_begin(org_a, 'copilot', loc, 'What stock is low?', 'practice', 1, null) b;
  perform public.ai_run_tool_call(org_a, r1, k1, 1, 'stock_attention', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  reset role;
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'stock';
  set local role authenticated;
  ok := false;
  begin perform public.ai_run_tool_call(org_a, r1, k1, 2, 'stock_attention', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  exception when insufficient_privilege then ok := true; end;
  perform public.ai_run_tool_call(org_a, r1, k1, 2, 'stock_attention', 'not_permitted', 'module', '{}'::jsonb, '[]'::jsonb, 1);
  reset role;
  select count(*) into n from public.ai_tool_calls where run_id = r1;
  if not ok or n <> 2 then
    raise exception 'AI READINESS TEST FAILED: T2 module not enforced (refused=%, rows=%)', ok, n;
  end if;
  npass := npass + 1;

  -- T3 A staff-level person holding housekeeping.view cannot record an ok housekeeping_rooms call
  perform set_config('request.jwt.claims', c_s, true);
  if private.workspace_level(org_a) is distinct from 'staff' then
    raise exception 'AI READINESS TEST FAILED: T3 team member is %', private.workspace_level(org_a);
  end if;
  set local role authenticated;
  select b.run_id, b.run_key into r2, k2
  from public.ai_run_begin(org_a, 'copilot', loc, 'Which rooms are dirty?', 'practice', 1, null) b;
  ok := false;
  begin perform public.ai_run_tool_call(org_a, r2, k2, 1, 'housekeeping_rooms', 'ok', null, '{}'::jsonb, '[]'::jsonb, 5);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  select count(*) into n from public.ai_tool_calls where run_id = r2 and status = 'ok';
  if not ok or n <> 0 then
    raise exception 'AI READINESS TEST FAILED: T3 level not enforced (refused=%, ok rows=%)', ok, n;
  end if;
  npass := npass + 1;

  raise exception 'AI READINESS TESTS PASSED (%/%)', npass, total;
end
$t$;
