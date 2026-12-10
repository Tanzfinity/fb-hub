-- Taventra Hub · AI readiness sweep (plan 2026-12-10): the ten new read tools in the AI Core
-- catalogue (T1-T3) and the business events the modules emit for the AI Core (E1-E23, added by
-- the later tasks of the plan).
-- Self-rolling-back. success → "AI READINESS TESTS PASSED (n/n)". Development database only.
do $t$
declare
  -- uo: owner of A (management); us: team member of A (staff, in the Kitchen); ub: owner of B
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; dk uuid; dr uuid; ms uuid;
  r1 uuid; k1 text; r2 uuid; k2 text;
  tpl uuid; ver uuid; run uuid; job uuid; item uuid; stt uuid; brf_k uuid; brf_r uuid; hov uuid;
  doc uuid; sv uuid;
  new_kinds constant text[] := array['audit.submitted', 'audit.approved', 'maintenance.job_reported',
    'maintenance.job_fixed', 'stock.below_reorder', 'stocktake.approved', 'briefing.published',
    'handover.submitted', 'sop.version_published'];
  n int; ok boolean; npass int := 0; total constant int := 16;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'aird-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AI Ready A', 'aird-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m from unnest(array['assistant', 'stock', 'housekeeping', 'pms', 'audits', 'maintenance',
    'briefings', 'handovers', 'sop_library']) m
  on conflict do nothing;

  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AI Ready B', 'aird-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m from unnest(array['audits', 'maintenance', 'stock', 'briefings', 'handovers', 'sop_library']) m
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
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

  -- Business events (task 4). Changes are made directly with the owner's claims set (the
  -- triggers fire whoever writes), then read back through RLS as each person.
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Restaurant', 'foh') returning id into dr;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'stock')
  on conflict do nothing; -- T2 switched it off
  perform set_config('request.jwt.claims', c_o, true);

  -- E1 audit.submitted, once, when a run is submitted
  insert into public.au_templates (organisation_id, name) values (org_a, 'Kitchen audit') returning id into tpl;
  insert into public.au_template_versions (organisation_id, template_id, version_no, pass_mark)
  values (org_a, tpl, 1, 80) returning id into ver;
  insert into public.au_runs (organisation_id, location_id, template_id, version_id)
  values (org_a, loc, tpl, ver) returning id into run;
  update public.au_runs set status = 'submitted', submitted_at = now(), passed = true, score_pct = 90,
    critical_failed = false where id = run;
  update public.au_runs set summary = 'Tidy kitchen' where id = run;
  select count(*) into n from public.business_events
  where kind = 'audit.submitted' and entity_id = run and location_id = loc
    and array(select jsonb_object_keys(payload) order by 1)
        = array['critical_failed', 'passed', 'run_id', 'score_pct', 'template_id'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E1 audit.submitted (% events)', n; end if;
  npass := npass + 1;

  -- E2 audit.approved, once, when the run is approved
  update public.au_runs set status = 'approved', approved_at = now() where id = run;
  select count(*) into n from public.business_events
  where kind = 'audit.approved' and entity_id = run
    and array(select jsonb_object_keys(payload) order by 1) = array['passed', 'run_id'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E2 audit.approved (% events)', n; end if;
  npass := npass + 1;

  -- E3 maintenance.job_reported when a job is reported
  insert into public.mt_jobs (organisation_id, location_id, title, priority)
  values (org_a, loc, 'Oven door broken', 'urgent') returning id into job;
  select count(*) into n from public.business_events
  where kind = 'maintenance.job_reported' and entity_id = job and location_id = loc
    and array(select jsonb_object_keys(payload) order by 1) = array['asset_id', 'job_id', 'kind', 'priority'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E3 maintenance.job_reported (% events)', n; end if;
  npass := npass + 1;

  -- E4 maintenance.job_fixed when it is fixed, with whole days open
  update public.mt_jobs set reported_at = now() - interval '3 days 2 hours' where id = job;
  update public.mt_jobs set status = 'fixed', fixed_at = now(), resolution = 'New seal' where id = job;
  update public.mt_jobs set details = 'Seal replaced' where id = job;
  select count(*) into n from public.business_events
  where kind = 'maintenance.job_fixed' and entity_id = job and (payload->>'days_open')::int = 3
    and array(select jsonb_object_keys(payload) order by 1) = array['days_open', 'job_id', 'priority'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E4 maintenance.job_fixed (% events)', n; end if;
  npass := npass + 1;

  -- E5 stock.below_reorder when on hand crosses the reorder level, not again while below it
  insert into public.st_items (organisation_id, location_id, name, reorder_level, on_hand)
  values (org_a, loc, 'Rapeseed oil', 5, 10) returning id into item;
  update public.st_items set on_hand = 4 where id = item;
  update public.st_items set on_hand = 3 where id = item;
  select count(*) into n from public.business_events
  where kind = 'stock.below_reorder' and entity_id = item and location_id = loc
    and array(select jsonb_object_keys(payload) order by 1) = array['item_id', 'on_hand', 'reorder_level'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E5 stock.below_reorder (% events)', n; end if;
  npass := npass + 1;

  -- E6 stocktake.approved when a stocktake is approved
  insert into public.st_stocktakes (organisation_id, location_id) values (org_a, loc) returning id into stt;
  update public.st_stocktakes set status = 'submitted', submitted_at = now(), items_counted = 12,
    items_not_counted = 1 where id = stt;
  update public.st_stocktakes set status = 'approved', approved_at = now() where id = stt;
  select count(*) into n from public.business_events
  where kind = 'stocktake.approved' and entity_id = stt
    and array(select jsonb_object_keys(payload) order by 1)
        = array['items_counted', 'items_not_counted', 'stocktake_id'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E6 stocktake.approved (% events)', n; end if;
  npass := npass + 1;

  -- E7 briefing.published with the briefing's property and department
  insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body)
  values (org_a, loc, dk, private.org_today(org_a), 'Kitchen today', 'Deep clean at 3pm') returning id into brf_k;
  insert into public.briefings (organisation_id, location_id, department_id, briefing_date, title, body)
  values (org_a, loc, dr, private.org_today(org_a), 'Restaurant today', 'Large party at 8pm') returning id into brf_r;
  select count(*) into n from public.business_events
  where kind = 'briefing.published' and entity_id = brf_k and location_id = loc and department_id = dk
    and array(select jsonb_object_keys(payload) order by 1) = array['briefing_date', 'briefing_id', 'requires_ack'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E7 briefing.published (% events)', n; end if;
  npass := npass + 1;

  -- E8 handover.submitted with the handover's property and department
  insert into public.handovers (organisation_id, location_id, department_id, shift_label, notes, author_id)
  values (org_a, loc, dk, 'Lunch', 'Walk-in fridge running warm', uo) returning id into hov;
  select count(*) into n from public.business_events
  where kind = 'handover.submitted' and entity_id = hov and location_id = loc and department_id = dk
    and array(select jsonb_object_keys(payload) order by 1) = array['handover_id'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E8 handover.submitted (% events)', n; end if;
  npass := npass + 1;

  -- E9 sop.version_published when a version is published
  insert into public.sop_documents (organisation_id, title) values (org_a, 'Handwashing') returning id into doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
  values (org_a, doc, 1, 'Wash for 20 seconds', 'First version') returning id into sv;
  update public.sop_versions set status = 'published', published_at = now() where id = sv;
  select count(*) into n from public.business_events
  where kind = 'sop.version_published' and entity_id = sv
    and array(select jsonb_object_keys(payload) order by 1)
        = array['document_id', 'requires_acknowledgement', 'version_no'];
  if n <> 1 then raise exception 'AI READINESS TEST FAILED: E9 sop.version_published (% events)', n; end if;
  npass := npass + 1;

  -- E10 Unrelated changes (audit summary, job details above; item name, SOP summary here) add no event
  update public.st_items set name = 'Rapeseed oil 5L' where id = item;
  update public.sop_versions set change_summary = 'First version, checked' where id = sv;
  select count(*) into n from public.business_events where organisation_id = org_a and kind = any (new_kinds);
  if n <> 10 then raise exception 'AI READINESS TEST FAILED: E10 % events, expected 10', n; end if;
  npass := npass + 1;

  -- E11 Who reads them: the owner all 10; the team member no audit events (no audits permission);
  -- business B nothing; with Audits and Stock switched off, the owner no audit or stock events
  declare n_owner int; n_team int; n_b int; n_off int; seen text;
  begin
    set local role authenticated;
    select count(*), string_agg(kind, ',' order by kind) into n_owner, seen
    from public.business_events where kind = any (new_kinds);
    perform set_config('request.jwt.claims', c_s, true);
    select count(*) into n_team from public.business_events where kind like 'audit.%';
    perform set_config('request.jwt.claims', c_b, true);
    select count(*) into n_b from public.business_events where kind = any (new_kinds);
    reset role;
    delete from public.organisation_modules where organisation_id = org_a and module_key in ('audits', 'stock');
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    select count(*) into n_off from public.business_events
    where kind like 'audit.%' or kind like 'stock.%' or kind like 'stocktake.%';
    reset role;
    if n_owner <> 10 or n_team <> 0 or n_b <> 0 or n_off <> 0 then
      raise exception 'AI READINESS TEST FAILED: E11 owner %/10 (%), team member audits %, business B %, modules off %',
        n_owner, seen, n_team, n_b, n_off;
    end if;
  end;
  npass := npass + 1;

  -- E12 A Kitchen team member reads the Kitchen briefing event, not the Restaurant one
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.business_events where kind = 'briefing.published' and entity_id = brf_k;
  ok := n = 1;
  select count(*) into n from public.business_events where kind = 'briefing.published' and entity_id = brf_r;
  ok := ok and n = 0;
  reset role;
  if not ok then raise exception 'AI READINESS TEST FAILED: E12 department scoping of briefing events'; end if;
  npass := npass + 1;

  -- E13 Signed-in people cannot write business events directly
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.business_events (organisation_id, kind, entity_type, entity_id)
    values (org_a, 'audit.submitted', 'audit_run', run);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AI READINESS TEST FAILED: E13 direct insert allowed'; end if;
  npass := npass + 1;

  raise exception 'AI READINESS TESTS PASSED (%/%)', npass, total;
end
$t$;
