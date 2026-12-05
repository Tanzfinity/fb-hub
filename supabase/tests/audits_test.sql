-- Taventra Hub · Phase 7B tests: audits and inspections. Module gating, who builds
-- templates and carries out audits, template versions, property scoping, append-only
-- answers with safe retries, scoring with weights, not applicable and critical points,
-- corrective actions with owners and due dates, approval by someone else, the action
-- owner's rights, the Action Centre, the report and isolation between organisations.
-- Self-rolling-back. success → "AUDITS TESTS PASSED". Development database only.
do $t$
declare
  -- uo: owner; um: manager at both sites; uv: supervisor at site 1 (carries out audits);
  -- us: team member at site 1 (owns an action); ub: owner of another organisation
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; mm uuid; mv uuid; ms uuid;
  tpl uuid; tpl2 uuid; v1 uuid; v2 uuid; run1 uuid; run2 uuid; act uuid;
  q1 uuid; q2 uuid; q3 uuid; q4 uuid;
  qs jsonb; rep jsonb;
  n int; ok boolean; npass int := 0; today date; photo text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'au-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, uv, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AU Org A', 'au-a-' || sfx, '{restaurant}', 'Site A');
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AU Org B', 'au-b-' || sfx, '{restaurant}', 'Site B');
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
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (uv, 'supervisor'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mv from public.memberships where organisation_id = org_a and user_id = uv;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mm, loc), (org_a, mm, loc2), (org_a, mv, loc), (org_a, ms, loc);
  delete from public.organisation_modules where organisation_id in (org_a, org_b) and module_key = 'audits';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'reporting' from unnest(array[org_a, org_b]) o on conflict do nothing;
  today := private.org_today(org_a);
  qs := jsonb_build_array(
    jsonb_build_object('section', 'Kitchen', 'label', 'Probe thermometer calibrated', 'weight', 3, 'critical', true),
    jsonb_build_object('section', 'Kitchen', 'label', 'Hand-wash basin stocked', 'weight', 2, 'photo_on_fail', true),
    jsonb_build_object('section', 'Bar', 'label', 'Glass washer clean', 'weight', 1),
    jsonb_build_object('section', 'Front of house', 'label', 'Toilets clean and stocked', 'weight', 4));

  -- A1 With the module off nobody can build a template
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.au_save_template(org_a, null, loc, 'Walk-round', null, 'brand_standards', 80, 'weekly', qs);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A1 template saved with the module off'; end if;
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'audits' from unnest(array[org_a, org_b]) o on conflict do nothing;
  npass := npass + 1;

  -- A2 Managers build templates; the same questions do not make a new version, a change does.
  -- Team members and supervisors cannot build; a manager without every property cannot
  -- make an all-properties template.
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  tpl := public.au_save_template(org_a, null, loc, 'Weekly walk-round', null, 'brand_standards', 80, 'weekly', qs);
  select current_version_id into v1 from public.au_templates where id = tpl;
  perform public.au_save_template(org_a, tpl, loc, 'Weekly walk-round', 'Same questions', 'brand_standards', 80, 'weekly', qs);
  select count(*) into n from public.au_template_versions where template_id = tpl;
  if n <> 1 then reset role; raise exception 'AUDITS TEST FAILED: A2 unchanged save made a new version'; end if;
  ok := false;
  begin perform public.au_save_template(org_a, null, null, 'Group audit', null, 'other', 80, 'monthly', qs);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A2 single-site manager made an all-properties template'; end if;
  ok := false;
  begin perform public.au_save_template(org_a, null, loc, 'Bad', null, 'other', 80, 'monthly',
                                        jsonb_build_array(jsonb_build_object('section', 'X', 'label', 'Y?', 'weight', 11)));
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A2 weight over 10 accepted'; end if;
  foreach c_o in array array[c_v, c_s] loop
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    ok := false;
    begin perform public.au_save_template(org_a, null, loc, 'Mine', null, 'other', 80, 'monthly', qs);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'AUDITS TEST FAILED: A2 non-manager built a template'; end if;
  end loop;
  c_o := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  tpl2 := public.au_save_template(org_a, null, null, 'Monthly mock inspection', null, 'food_hygiene', 75, 'monthly', qs);
  reset role;
  npass := npass + 1;

  -- A3 Nobody writes the tables directly; team members cannot see templates
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin insert into public.au_runs (organisation_id, location_id, template_id, version_id) values (org_a, loc, tpl, v1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A3 direct insert allowed'; end if;
  ok := false;
  begin update public.au_templates set pass_mark = 10 where id = tpl;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A3 direct update allowed'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.au_templates where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'AUDITS TEST FAILED: A3 team member sees templates'; end if;
  npass := npass + 1;

  -- A4 The supervisor starts an audit at their property (a retry returns the same audit),
  -- not at another property; a team member cannot start one.
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  run1 := public.au_start_run(tpl, loc, '00000000-0000-4000-8000-000000000001');
  if public.au_start_run(tpl, loc, '00000000-0000-4000-8000-000000000001') <> run1 then
    reset role; raise exception 'AUDITS TEST FAILED: A4 retry made a second audit';
  end if;
  ok := false;
  begin perform public.au_start_run(tpl2, loc2, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A4 audit started at another property'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.au_start_run(tpl, loc, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A4 team member started an audit'; end if;
  npass := npass + 1;

  -- A5 Answers: only the auditor; a retry is ignored; the latest answer counts; owners
  -- must work at the property; a question from another version is refused.
  select id into q1 from public.au_questions where version_id = v1 and position = 0;
  select id into q2 from public.au_questions where version_id = v1 and position = 1;
  select id into q3 from public.au_questions where version_id = v1 and position = 2;
  select id into q4 from public.au_questions where version_id = v1 and position = 3;
  photo := org_a || '/' || uv || '/' || gen_random_uuid() || '.jpg';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.au_record_answer(run1, q1, 'pass', null, null, null, null, gen_random_uuid());
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A5 someone else answered the audit'; end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  perform public.au_record_answer(run1, q1, 'fail', null, null, null, null, '00000000-0000-4000-8000-0000000000a1', now() - interval '1 minute');
  perform public.au_record_answer(run1, q1, 'pass', null, null, null, null, '00000000-0000-4000-8000-0000000000a2');
  perform public.au_record_answer(run1, q1, 'pass', null, null, null, null, '00000000-0000-4000-8000-0000000000a2');
  ok := false;
  begin perform public.au_record_answer(run1, q2, 'fail', 'Empty', null, ub, null, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A5 owner from outside the property accepted'; end if;
  ok := false;
  begin perform public.au_record_answer(run1, q2, 'fail', null, org_a || '/' || us || '/' || gen_random_uuid() || '.jpg',
                                        null, null, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A5 photo from someone else''s folder accepted'; end if;
  if (select count(*) from public.au_answers where run_id = run1) <> 2 then
    raise exception 'AUDITS TEST FAILED: A5 retry was stored twice';
  end if;
  npass := npass + 1;

  -- A6 Submitting: every question answered, photos where needed; score = passes ÷ (passes
  -- + fails) by weight, not applicable left out; failed points become actions.
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  perform public.au_record_answer(run1, q2, 'fail', 'Soap empty', null, us, today + 3, gen_random_uuid());
  perform public.au_record_answer(run1, q3, 'na', null, null, null, null, gen_random_uuid());
  ok := false;
  begin perform public.au_submit_run(run1, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A6 submitted with a question unanswered'; end if;
  perform public.au_record_answer(run1, q4, 'pass', null, null, null, null, gen_random_uuid());
  ok := false;
  begin perform public.au_submit_run(run1, null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A6 submitted without a required photo'; end if;
  perform public.au_record_answer(run1, q2, 'fail', 'Soap empty', photo, us, today + 3, gen_random_uuid(),
                                  now() + interval '1 second');
  perform public.au_submit_run(run1, 'Good overall');
  reset role;
  if not exists (select 1 from public.au_runs where id = run1 and status = 'submitted' and points_possible = 9
                   and points_scored = 7 and score_pct = 77.78 and pass_mark = 80 and not passed and not critical_failed)
     or not exists (select 1 from public.au_actions where run_id = run1 and question_id = q2 and assigned_to = us
                      and due_on = today + 3 and status = 'open' and details = 'Soap empty')
     or (select count(*) from public.au_actions where run_id = run1) <> 1
     or not exists (select 1 from public.notifications where recipient_id = us and kind = 'audit.action_assigned')
     or not exists (select 1 from public.notifications where recipient_id = um and kind = 'audit.failed'
                      and link like '%/audits/runs/' || run1) then
    raise exception 'AUDITS TEST FAILED: A6 score, actions or notifications wrong';
  end if;
  npass := npass + 1;

  -- A7 A submitted audit cannot change; a critical failure fails the audit whatever the score,
  -- and an action with no owner or date goes to the auditor, due tomorrow.
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.au_record_answer(run1, q4, 'fail', null, null, null, null, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A7 answer added after submitting'; end if;
  run2 := public.au_start_run(tpl, loc, null);
  perform public.au_record_answer(run2, q1, 'fail', 'Out by 3°C', null, null, null, gen_random_uuid());
  perform public.au_record_answer(run2, q2, 'pass', null, null, null, null, gen_random_uuid());
  perform public.au_record_answer(run2, q3, 'pass', null, null, null, null, gen_random_uuid());
  perform public.au_record_answer(run2, q4, 'pass', null, null, null, null, gen_random_uuid());
  perform public.au_submit_run(run2, null);
  reset role;
  if not exists (select 1 from public.au_runs where id = run2 and score_pct = 70 and critical_failed and not passed)
     or not exists (select 1 from public.au_actions where run_id = run2 and assigned_to = uv and due_on = today + 1 and critical) then
    raise exception 'AUDITS TEST FAILED: A7 critical failure or default owner wrong';
  end if;
  npass := npass + 1;

  -- A8 Approval: not by the auditor, not by someone without audits.manage; a manager approves
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.au_approve_run(run1, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A8 supervisor approved'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.au_approve_run(run1, 'Seen');
  ok := false;
  begin perform public.au_approve_run(run1, null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.au_runs where id = run1 and status = 'approved' and approved_by = um)
     or not exists (select 1 from public.notifications where recipient_id = uv and kind = 'audit.approved') then
    raise exception 'AUDITS TEST FAILED: A8 approval wrong';
  end if;
  npass := npass + 1;

  -- A9 The action owner sees their action and its question, not the audit; marks it done
  -- with what was done; cannot cancel or reopen. Managers reassign only to people at the property.
  select id into act from public.au_actions where run_id = run1;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.au_actions where id = act;
  if n <> 1 or not exists (select 1 from public.au_questions where id = q2) then
    reset role; raise exception 'AUDITS TEST FAILED: A9 owner cannot see their action';
  end if;
  select count(*) into n from public.au_runs where id = run1;
  if n <> 0 then reset role; raise exception 'AUDITS TEST FAILED: A9 team member sees the audit'; end if;
  ok := false;
  begin perform public.au_set_action_status(act, 'cancelled', 'Not needed');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A9 owner cancelled an action'; end if;
  ok := false;
  begin perform public.au_set_action_status(act, 'done', '');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A9 done without saying what was done'; end if;
  perform public.au_set_action_status(act, 'done', 'Soap refilled', org_a || '/' || us || '/' || gen_random_uuid() || '.jpg');
  ok := false;
  begin perform public.au_set_action_status(act, 'open', null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.au_actions where id = act and status = 'done' and closed_by = us
                             and photo_path is not null)
     or not exists (select 1 from public.notifications where recipient_id = uv and kind = 'audit.action_done') then
    raise exception 'AUDITS TEST FAILED: A9 owner rights wrong';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.au_set_action_status(act, 'open', null);
  ok := false;
  begin perform public.au_manage_action(act, ub, today + 5);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A9 action given to someone outside the property'; end if;
  perform public.au_manage_action(act, us, today + 5);
  reset role;
  if not exists (select 1 from public.au_actions where id = act and status = 'open' and closed_at is null and due_on = today + 5) then
    raise exception 'AUDITS TEST FAILED: A9 reopen or reschedule wrong';
  end if;
  npass := npass + 1;

  -- A10 Action Centre: the manager sees run2 to approve; the owner sees their action;
  -- the supervisor sees the monthly audit due; the other organisation sees nothing.
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'audit_approval' and ref_id = run2;
  reset role;
  if n <> 1 then raise exception 'AUDITS TEST FAILED: A10 audit to approve missing'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'audit_action_mine' and ref_id = act;
  reset role;
  if n <> 1 then raise exception 'AUDITS TEST FAILED: A10 my action missing'; end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'audit_due' and detail = 'Site A';
  reset role;
  if n <> 1 then raise exception 'AUDITS TEST FAILED: A10 audit due missing (%)', n; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind like 'audit%';
  reset role;
  if n <> 0 then raise exception 'AUDITS TEST FAILED: A10 items shown to another organisation'; end if;
  npass := npass + 1;

  -- A11 Report: average score and actions per property
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  rep := public.report_audits(org_a, today - 30, today, null);
  reset role;
  if jsonb_array_length(rep -> 'properties') <> 1
     or (rep -> 'properties' -> 0 ->> 'audits')::int <> 2
     or (rep -> 'properties' -> 0 ->> 'avg_score')::numeric <> 73.9
     or (rep -> 'properties' -> 0 ->> 'critical')::int <> 1
     or (rep -> 'properties' -> 0 ->> 'actions_opened')::int <> 2
     or jsonb_array_length(rep -> 'trend') < 1 then
    raise exception 'AUDITS TEST FAILED: A11 report wrong: %', rep;
  end if;
  npass := npass + 1;

  -- A12 Another organisation sees nothing and cannot act
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.au_templates where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AUDITS TEST FAILED: A12 templates visible across organisations'; end if;
  select count(*) into n from public.au_runs where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AUDITS TEST FAILED: A12 audits visible across organisations'; end if;
  select count(*) into n from public.au_actions where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'AUDITS TEST FAILED: A12 actions visible across organisations'; end if;
  ok := false;
  begin perform public.au_start_run(tpl, loc, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A12 audit started from another organisation'; end if;
  ok := false;
  begin perform public.au_set_action_status(act, 'cancelled', 'Hijack');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'AUDITS TEST FAILED: A12 action changed from another organisation'; end if;
  ok := false;
  begin perform public.au_save_template(org_a, tpl, loc, 'Hijack', null, 'other', 0, 'none', qs);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'AUDITS TEST FAILED: A12 template changed from another organisation'; end if;
  npass := npass + 1;

  raise exception 'AUDITS TESTS PASSED (%/12)', npass;
end;
$t$;
