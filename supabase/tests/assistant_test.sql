-- Taventra Hub · Phase 8A tests: the assistant. Module gating, permissions per kind of
-- question, property access, SOP search limited to published SOPs, settings only for
-- assistant managers, live answers refused while switched off, the monthly limit, the
-- request log (own questions only, managers see all), finishing a request, assistant tasks
-- and isolation between organisations.
-- Self-rolling-back. success → "ASSISTANT TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; us: team member at site 1; ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; ms uuid;
  doc1 uuid; doc2 uuid; v1 uuid; v2 uuid; r1 uuid; r2 uuid; r3 uuid;
  n int; ok boolean; npass int := 0; txt text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ai-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AI Org A', 'ai-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AI Org B', 'ai-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, ms, loc);
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'assistant';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o, unnest(array['sop_library', 'tasks']) m on conflict do nothing;

  -- One published SOP and one that is still a draft.
  insert into public.sop_documents (organisation_id, title) values (org_a, 'Handwashing') returning id into doc1;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, status, published_at)
  values (org_a, doc1, 1, E'# How\n1. Wet hands with warm water\n2. Rub with soap for 20 seconds', 'published', now())
  returning id into v1;
  update public.sop_documents set current_version_id = v1 where id = doc1;
  insert into public.sop_documents (organisation_id, title) values (org_a, 'Secret glassware polishing') returning id into doc2;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, status)
  values (org_a, doc2, 1, 'Polish glasses with a lint-free cloth and hot water', 'draft') returning id into v2;
  update public.sop_documents set current_version_id = v2 where id = doc2;

  -- A1 With the module off nobody can ask
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_begin_request(org_a, 'sop', loc, 'How do I wash my hands?', 'practice');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A1 asked with the module off'; end if;
  npass := npass + 1;
  insert into public.organisation_modules (organisation_id, module_key)
  values (org_a, 'assistant'), (org_b, 'assistant') on conflict do nothing;

  -- A2 A team member can ask about SOPs but not the Manager Copilot
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  r1 := public.ai_begin_request(org_a, 'sop', loc, 'How do I wash my hands?', 'practice');
  ok := false;
  begin perform public.ai_begin_request(org_a, 'copilot', loc, 'What needs my attention?', 'practice');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if r1 is null or not ok then raise exception 'ASSISTANT TEST FAILED: A2 permissions per kind of question'; end if;
  npass := npass + 1;

  -- A3 Nobody can ask about a property they are not assigned to
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_begin_request(org_a, 'sop', loc2, 'How do I wash my hands?', 'practice');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A3 asked about an unassigned property'; end if;
  npass := npass + 1;

  -- A4 SOP search finds published SOPs only, with English word forms
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.assistant_search_sops(org_a, 'washing hands', 5) s where s.document_id = doc1;
  if n <> 1 then reset role; raise exception 'ASSISTANT TEST FAILED: A4 published SOP not found'; end if;
  select count(*) into n from public.assistant_search_sops(org_a, 'polishing glasses', 5);
  if n <> 0 then reset role; raise exception 'ASSISTANT TEST FAILED: A4 draft SOP found'; end if;
  select count(*) into n from public.assistant_search_sops(org_a, 'the and of', 5);
  reset role;
  if n <> 0 then raise exception 'ASSISTANT TEST FAILED: A4 stop words matched'; end if;
  npass := npass + 1;

  -- A5 Only assistant managers change the settings; bad values are refused
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_save_settings(org_a, 'practice', 'routine', 50);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A5 team member changed settings'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_save_settings(org_a, 'practice', 'everything', 50);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A5 bad automation level accepted'; end if;
  perform public.ai_save_settings(org_a, 'practice', 'routine', 50);
  select automation_level into txt from public.ai_settings where organisation_id = org_a;
  reset role;
  if txt <> 'routine' then raise exception 'ASSISTANT TEST FAILED: A5 settings not saved'; end if;
  select count(*) into n from public.audit_logs where organisation_id = org_a and action = 'event' and entity_type = 'assistant_settings';
  if n <> 1 then raise exception 'ASSISTANT TEST FAILED: A5 settings change not audited'; end if;
  npass := npass + 1;

  -- A6 Live answers are refused while the business is in practice mode
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_begin_request(org_a, 'copilot', loc, 'What needs my attention?', 'live');
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A6 live answer while switched off'; end if;
  npass := npass + 1;

  -- A7 The monthly limit stops live requests; practice requests are not counted
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.ai_save_settings(org_a, 'live', 'draft', 1);
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r2 := public.ai_begin_request(org_a, 'copilot', loc, 'What needs my attention?', 'live');
  ok := false;
  begin perform public.ai_begin_request(org_a, 'copilot', loc, 'And tomorrow?', 'live');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A7 limit not applied'; end if;
  perform public.ai_begin_request(org_a, 'copilot', loc2, 'Practice question', 'practice');
  select live_used into n from public.ai_usage(org_a);
  reset role;
  if n <> 1 then raise exception 'ASSISTANT TEST FAILED: A7 usage count wrong (%)', n; end if;
  npass := npass + 1;

  -- A8 Only the person who asked can finish a request, and only once
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.ai_finish_request(org_a, r1, 'answered', null, 0, 0, '[]'::jsonb, 0);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A8 someone else finished a request'; end if;
  perform public.ai_finish_request(org_a, r2, 'answered', 'practice', 10, 20, '[{"type":"action_items"}]'::jsonb, 2);
  ok := false;
  begin perform public.ai_finish_request(org_a, r2, 'error', null, 0, 0, '[]'::jsonb, 0);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A8 request finished twice'; end if;
  select outcome into txt from public.ai_requests where id = r2;
  if txt <> 'answered' then raise exception 'ASSISTANT TEST FAILED: A8 outcome not recorded'; end if;
  npass := npass + 1;

  -- A9 People see their own questions; assistant managers see the whole log
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.ai_requests where organisation_id = org_a;
  reset role;
  if n <> 1 then raise exception 'ASSISTANT TEST FAILED: A9 team member sees % requests', n; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.ai_requests where organisation_id = org_a;
  reset role;
  if n <> 3 then raise exception 'ASSISTANT TEST FAILED: A9 owner sees % requests', n; end if;
  npass := npass + 1;

  -- A10 Tasks made by the assistant are labelled and follow the normal task rules
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.tasks (organisation_id, location_id, title, assignee_id, source_type)
  values (org_a, loc, 'Restock hand soap', us, 'assistant');
  ok := false;
  begin
    insert into public.tasks (organisation_id, location_id, title, assignee_id, source_type)
    values (org_a, loc, 'Someone else''s job', um, 'assistant');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A10 team member assigned a task to someone else'; end if;
  npass := npass + 1;

  -- A11 Purging removes questions older than 90 days
  update public.ai_requests set created_at = now() - interval '91 days' where id = r1;
  perform private.purge_ai_requests();
  select count(*) into n from public.ai_requests where id = r1;
  if n <> 0 then raise exception 'ASSISTANT TEST FAILED: A11 old question kept'; end if;
  npass := npass + 1;

  -- A12 Isolation: another organisation sees nothing and cannot ask or change anything
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.ai_requests where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'ASSISTANT TEST FAILED: A12 other organisation sees questions'; end if;
  select count(*) into n from public.ai_settings where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'ASSISTANT TEST FAILED: A12 other organisation sees settings'; end if;
  select count(*) into n from public.assistant_search_sops(org_a, 'washing hands', 5);
  if n <> 0 then reset role; raise exception 'ASSISTANT TEST FAILED: A12 other organisation found SOPs'; end if;
  ok := false;
  begin perform public.ai_begin_request(org_a, 'sop', null, 'How do I wash my hands?', 'practice');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A12 asked in another organisation'; end if;
  ok := false;
  begin perform public.ai_save_settings(org_a, 'practice', 'suggest', 10);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ASSISTANT TEST FAILED: A12 changed another organisation''s settings'; end if;
  npass := npass + 1;

  -- A13 The settings pages read these descriptions: they use the name people see in the menus
  select count(*) into n from (
    select name || description as words from public.modules
    union all
    select description from public.permissions
  ) d where d.words ilike '%copilot%';
  if n <> 0 then raise exception 'ASSISTANT TEST FAILED: A13 % description(s) still say Copilot', n; end if;
  select count(*) into n from public.modules
    where key = 'assistant' and description like '%Manager Assistant for today''s work%';
  if n <> 1 then raise exception 'ASSISTANT TEST FAILED: A13 module description'; end if;
  npass := npass + 1;

  -- A14 A demo never reaches the live service (security check 25/12/2026): not chosen, not started,
  -- and not reported as live even when the setting was saved before.
  insert into private.ai_server_secret (secret_hash)
  values (pg_catalog.sha256(convert_to(repeat('d', 40), 'UTF8'))) on conflict do nothing;
  update private.ai_server_secret set secret_hash = pg_catalog.sha256(convert_to(repeat('d', 40), 'UTF8'));
  update public.ai_settings set mode = 'live', monthly_limit = 100, core_paused = false where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if not (select live_mode from public.ai_core_status(org_a)) or not public.ai_live_proof_ok(org_a, repeat('d', 40)) then
    reset role; raise exception 'ASSISTANT TEST FAILED: A14 live is off for an ordinary business'; end if;
  reset role;
  update public.organisations set is_demo = true, demo_expires_at = now() + interval '1 day' where id = org_a;
  set local role authenticated;
  ok := false;
  begin perform public.ai_save_settings(org_a, 'live', 'suggest', 100);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A14 a demo chose live answers'; end if;
  perform public.ai_save_settings(org_a, 'practice', 'suggest', 100);
  reset role;
  update public.ai_settings set mode = 'live' where organisation_id = org_a;
  set local role authenticated;
  if (select live_mode from public.ai_core_status(org_a)) then
    reset role; raise exception 'ASSISTANT TEST FAILED: A14 a demo is reported as live'; end if;
  if public.ai_live_proof_ok(org_a, repeat('d', 40)) then
    reset role; raise exception 'ASSISTANT TEST FAILED: A14 a demo may give live SOP answers'; end if;
  ok := false;
  begin perform public.ai_begin_request(org_a, 'sop', loc, 'How do I wash my hands?', 'live');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A14 a demo started a live request'; end if;
  ok := false;
  begin perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'live', 1, null, repeat('d', 40));
  exception when sqlstate 'AIP01' then ok := true; end;
  if not ok then reset role; raise exception 'ASSISTANT TEST FAILED: A14 a demo started a live run'; end if;
  perform public.ai_run_begin(org_a, 'copilot', loc, 'What needs my attention?', 'practice', 1, null, null);
  reset role;
  npass := npass + 1;

  raise exception 'ASSISTANT TESTS PASSED (%/14)', npass;
end;
$t$;
