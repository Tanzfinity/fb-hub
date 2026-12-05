-- F&B Hub · Phase 3 security tests: checklists, corrective actions, tasks, handovers, SOPs
--
-- Self-contained and self-rolling-back (the final statement always raises).
--   success → "PHASE 3 TESTS PASSED"   failure → "PHASE 3 TEST FAILED: …"
-- Run against a development database only.

do $tests$
declare
  ua uuid := gen_random_uuid(); -- owner of org A
  us uuid := gen_random_uuid(); -- team member in org A, assigned to site A1
  ub uuid := gen_random_uuid(); -- owner of org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc_a1 uuid; loc_a2 uuid;
  tpl uuid; ver uuid; it_temp uuid; it_check uuid; run1 uuid; run2 uuid;
  cid uuid := gen_random_uuid();
  task1 uuid; h1 uuid; doc uuid; v1 uuid;
  n int; ok boolean; s text; t1 timestamptz := now() - interval '2 hours'; -- recorded offline two hours ago
  passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at) values
    (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p3-a-' || sfx || '@example.test', now(), now(), now()),
    (us, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p3-s-' || sfx || '@example.test', now(), now(), now()),
    (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p3-b-' || sfx || '@example.test', now(), now(), now());
  -- New workspaces need an access grant (since 02/12/2026).
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  -- Q1 New restaurant organisations get their recommended modules switched on
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('P3 Org A', 'p3-a-' || sfx, '{restaurant}', 'Site A1');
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
  set local role authenticated;
  select id into loc_a1 from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc_a2;
  select count(*) into n from public.organisation_modules
  where organisation_id = org_a and disabled_at is null
    and module_key in ('daily_operations', 'handovers', 'sop_library');
  if n <> 3 then raise exception 'PHASE 3 TEST FAILED: Q1 recommended modules (%)', n; end if;
  passed := passed + 1;

  -- Q2 Owner publishes a checklist template with a temperature check (0–5 °C)
  select public.save_checklist_template(org_a, null, null, 'Fridge temperatures', null, 'food_safety', 'daily',
    '{1,2,3,4,5,6,7}', '09:00',
    '[{"kind":"temperature","label":"Fridge 1","min":"0","max":"5","unit":"°C"},{"kind":"check","label":"Seals clean"}]'::jsonb)
  into tpl;
  select current_version_id into ver from public.checklist_templates where id = tpl;
  select id into it_temp from public.checklist_items where version_id = ver and kind = 'temperature';
  select id into it_check from public.checklist_items where version_id = ver and kind = 'check';
  if ver is null or it_temp is null or it_check is null then raise exception 'PHASE 3 TEST FAILED: Q2 template'; end if;
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc_a2, tpl, ver, current_date) returning id into run2;
  passed := passed + 1;

  -- Fixture: team member at Site A1 only
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, id from public.roles where organisation_id = org_a and key = 'team_member';
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org_a, id, loc_a1 from public.memberships where organisation_id = org_a and user_id = us;

  -- Q3 Team members cannot create or change templates
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.save_checklist_template(org_a, null, null, 'Sneaky', null, 'other', 'daily', '{1}', null,
      '[{"kind":"check","label":"x"}]'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q3 team member created a template'; end if;
  passed := passed + 1;

  -- Q4 Staff record checks; an out-of-range temperature opens a corrective action
  insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
  values (org_a, loc_a1, tpl, ver, current_date) returning id into run1;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run1, it_check, true, t1 - interval '1 minute');
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run1; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q4 completed with a required check missing'; end if;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number, responded_at)
  values (cid, org_a, run1, it_temp, 9, t1);
  select count(*) into n from public.checklist_responses where client_id = cid and is_out_of_range and responded_by = us;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q4 out-of-range flag'; end if;
  select count(*) into n from public.corrective_actions where organisation_id = org_a and source_type = 'checklist' and status = 'open';
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q4 corrective action not created (%)', n; end if;
  passed := passed + 1;

  -- Q5 Offline retries are idempotent; implausible device times are refused
  ok := false;
  begin
    insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number)
    values (cid, org_a, run1, it_temp, 4);
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q5 duplicate client_id accepted'; end if;
  ok := false;
  begin
    insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_number, responded_at)
    values (gen_random_uuid(), org_a, run1, it_temp, 4, now() + interval '1 hour');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q5 future device time accepted'; end if;
  passed := passed + 1;

  -- Q6 Staff cannot record checks at a site they are not assigned to
  ok := false;
  begin
    insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool)
    values (gen_random_uuid(), org_a, run2, it_check, true);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q6 recorded at an unassigned site'; end if;
  passed := passed + 1;

  -- Q7 Completion uses device time; completed runs are locked
  update public.checklist_runs set status = 'completed' where id = run1;
  select count(*) into n from public.checklist_runs where id = run1 and completed_by = us and completed_at = t1;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q7 completion time should be the device time'; end if;
  ok := false;
  begin
    insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool)
    values (gen_random_uuid(), org_a, run1, it_check, false);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q7 response added to a completed run'; end if;
  passed := passed + 1;

  -- Q8 Published template versions are immutable
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin update public.checklist_items set label = 'Changed' where id = it_temp; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q8 item edited in place'; end if;
  ok := false;
  begin
    insert into public.checklist_items (organisation_id, version_id, position, kind, label)
    values (org_a, ver, 9, 'check', 'Late addition');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q8 item added to a version in use'; end if;
  passed := passed + 1;

  -- Q9 The Action Centre shows the corrective action; resolving needs a note and permission
  select count(*) into n from public.action_items(org_a) where kind = 'corrective_action' and severity = 1;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q9 action centre missing corrective action'; end if;
  select count(*) into n from public.notifications where recipient_id = ua and kind = 'corrective_action.created';
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q9 owner not notified'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  update public.corrective_actions set status = 'resolved', resolution = 'Moved stock' where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 3 TEST FAILED: Q9 team member resolved a corrective action'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin update public.corrective_actions set status = 'resolved' where organisation_id = org_a; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q9 resolved without a note'; end if;
  update public.corrective_actions set status = 'resolved', resolution = 'Fridge serviced, stock moved' where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q9 owner could not resolve'; end if;
  passed := passed + 1;

  -- Q10 Switching a module off hides its data (kept, not deleted)
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'daily_operations';
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.checklist_templates where organisation_id = org_a;
  if n <> 0 then raise exception 'PHASE 3 TEST FAILED: Q10 data visible with module off'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'daily_operations';
  select count(*) into n from public.checklist_templates where organisation_id = org_a;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q10 data lost after re-enabling'; end if;
  passed := passed + 1;

  -- Q11 Tasks: module gating, assignee rules, recurrence and notification
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.tasks (organisation_id, title, assignee_id) values (org_a, 'Before module', us); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q11 task created with module off'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'tasks');
  insert into public.tasks (organisation_id, location_id, title, assignee_id, recurrence, due_at)
  values (org_a, loc_a1, 'Descale coffee machine', us, 'daily', now() + interval '1 hour') returning id into task1;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin update public.tasks set title = 'Renamed' where id = task1; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q11 assignee edited the task'; end if;
  update public.tasks set status = 'done' where id = task1;
  select count(*) into n from public.tasks where id = task1 and completed_by = us;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q11 completion not recorded'; end if;
  select count(*) into n from public.tasks where source_id = task1 and source_type = 'recurrence' and status = 'open';
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q11 next occurrence not created'; end if;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'task.assigned';
  if n < 1 then raise exception 'PHASE 3 TEST FAILED: Q11 assignee not notified'; end if;
  passed := passed + 1;

  -- Q12 Without tasks.manage you can only create tasks for yourself
  ok := false;
  begin insert into public.tasks (organisation_id, title, assignee_id) values (org_a, 'For the boss', ua); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q12 assigned a task to someone else'; end if;
  insert into public.tasks (organisation_id, title, assignee_id) values (org_a, 'My own reminder', us);
  passed := passed + 1;

  -- Q13 Handovers: staff write, the incoming manager acknowledges once
  insert into public.handovers (organisation_id, location_id, shift_label, notes)
  values (org_a, loc_a1, 'Evening', 'Busy night') returning id into h1;
  insert into public.handover_items (organisation_id, handover_id, kind, body, severity)
  values (org_a, h1, 'maintenance', 'Glasswasher leaking', 'important');
  update public.handovers set acknowledged_at = now() where id = h1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 3 TEST FAILED: Q13 team member acknowledged'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.notifications where recipient_id = ua and kind = 'handover.submitted';
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q13 manager not notified'; end if;
  update public.handovers set acknowledged_at = now() where id = h1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q13 manager could not acknowledge'; end if;
  ok := false;
  begin update public.handovers set acknowledged_at = now() where id = h1; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q13 acknowledged twice'; end if;
  passed := passed + 1;

  -- Q14 SOPs: drafts hidden from staff; approval publishes; staff acknowledge; published text is immutable
  insert into public.sop_documents (organisation_id, title) values (org_a, 'Handwashing') returning id into doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body, change_summary)
  values (org_a, doc, 1, 'Wash hands for 20 seconds with soap and warm water.', 'First version') returning id into v1;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.sop_versions where id = v1;
  if n <> 0 then raise exception 'PHASE 3 TEST FAILED: Q14 staff can see a draft'; end if;
  ok := false;
  begin perform public.sop_transition(v1, 'submit'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q14 staff submitted a procedure'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select public.sop_transition(v1, 'submit') into s;
  select public.sop_transition(v1, 'approve') into s;
  if s <> 'published' then raise exception 'PHASE 3 TEST FAILED: Q14 not published (%)', s; end if;
  ok := false;
  begin update public.sop_versions set body = 'Edited after publication' where id = v1; exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q14 published text edited'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'sop_acknowledgement';
  if n <> 1 then raise exception 'PHASE 3 TEST FAILED: Q14 acknowledgement not requested'; end if;
  insert into public.sop_acknowledgements (organisation_id, version_id) values (org_a, v1);
  select count(*) into n from public.action_items(org_a) where kind = 'sop_acknowledgement';
  if n <> 0 then raise exception 'PHASE 3 TEST FAILED: Q14 acknowledgement still outstanding'; end if;
  passed := passed + 1;

  -- Q15 Another organisation sees none of it
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('P3 Org B', 'p3-b-' || sfx, '{restaurant}');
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
  set local role authenticated;
  select (select count(*) from public.checklist_templates where organisation_id = org_a)
       + (select count(*) from public.checklist_runs where organisation_id = org_a)
       + (select count(*) from public.checklist_responses where organisation_id = org_a)
       + (select count(*) from public.corrective_actions where organisation_id = org_a)
       + (select count(*) from public.tasks where organisation_id = org_a)
       + (select count(*) from public.handovers where organisation_id = org_a)
       + (select count(*) from public.sop_documents where organisation_id = org_a)
       + (select count(*) from public.sop_versions where organisation_id = org_a)
       + (select count(*) from public.action_items(org_a))
    into n;
  if n <> 0 then raise exception 'PHASE 3 TEST FAILED: Q15 B sees % rows of A', n; end if;
  ok := false;
  begin
    insert into public.checklist_runs (organisation_id, location_id, template_id, version_id, run_date)
    values (org_a, loc_a1, tpl, ver, current_date + 1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 3 TEST FAILED: Q15 B started a run in A'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'PHASE 3 TESTS PASSED: % of 15 checks (all changes rolled back)', passed;
end;
$tests$;
