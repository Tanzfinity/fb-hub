-- F&B Hub · Phase 4 security tests: staff records, training, SOP-linked training
--
-- Self-contained and self-rolling-back (the final statement always raises).
--   success → "PHASE 4 TESTS PASSED"   failure → "PHASE 4 TEST FAILED: …"
-- Run against a development database only.

do $tests$
declare
  ua uuid := gen_random_uuid(); -- owner of org A
  um uuid := gen_random_uuid(); -- supervisor in org A at site A1 (staff.view, training.assign)
  us uuid := gen_random_uuid(); -- team member at site A1
  ut uuid := gen_random_uuid(); -- team member at site A2
  ub uuid := gen_random_uuid(); -- owner of org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc_a1 uuid; loc_a2 uuid;
  ms uuid; mt uuid; mm uuid;
  skill uuid; course uuid; asg uuid; asg_t uuid; cert uuid; doc uuid; v1 uuid;
  r record; n int; ok boolean; s text;
  passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  course_json jsonb := '{"title":"Allergen awareness","passMark":100,"validMonths":"12",
    "lessons":[{"title":"The 14 allergens","body":"Know them."}],
    "questions":[{"prompt":"Is celery an allergen?","options":["Yes","No"],"correct":0},
                 {"prompt":"Can you guess?","options":["Never","Sometimes"],"correct":0}]}';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'p4-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, us, ut, ub]) as x;

  -- Q1 Staff and Training can be switched on; Training is recommended for restaurants
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('P4 Org A', 'p4-a-' || sfx, '{restaurant}', 'Site A1');
  select id into loc_a1 from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc_a2;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'staff');
  select count(*) into n from public.organisation_modules
    where organisation_id = org_a and disabled_at is null and module_key in ('staff', 'training');
  if n <> 2 then raise exception 'PHASE 4 TEST FAILED: Q1 modules (%)', n; end if;
  passed := passed + 1;

  -- Fixtures: supervisor and member at A1, member at A2
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r2.id from (values (um, 'supervisor'), (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r2 on r2.organisation_id = org_a and r2.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values
    (org_a, mm, loc_a1), (org_a, ms, loc_a1), (org_a, mt, loc_a2);

  -- Q2 Owner records profiles, a certificate expiring soon and a skill sign-off
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.staff_profiles (membership_id, organisation_id, job_title, phone)
  values (ms, org_a, 'Chef de partie', '07700 900001'), (mt, org_a, 'Waiter', '07700 900002');
  insert into public.certificates (organisation_id, membership_id, name, issued_on, expires_on)
  values (org_a, ms, 'Food Hygiene Level 2', current_date - 1000, current_date + 10);
  insert into public.skills (organisation_id, name) values (org_a, 'Grill') returning id into skill;
  insert into public.staff_skills (organisation_id, membership_id, skill_id, level) values (org_a, ms, skill, 'competent');
  select count(*) into n from public.staff_skills where membership_id = ms and signed_off_by = ua;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q2 sign-off not recorded'; end if;
  passed := passed + 1;

  -- Q3 Team members see only their own records and cannot add certificates
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.staff_profiles where organisation_id = org_a;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q3 member sees % profiles', n; end if;
  select count(*) into n from public.certificates where membership_id = ms;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q3 member cannot see own certificate'; end if;
  ok := false;
  begin
    insert into public.certificates (organisation_id, membership_id, name) values (org_a, ms, 'Self-awarded');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q3 member added a certificate'; end if;
  passed := passed + 1;

  -- Q4 Supervisors see their own site's team only, and cannot edit records
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.staff_profiles where membership_id = ms;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q4 supervisor cannot see own-site member'; end if;
  select count(*) into n from public.staff_profiles where membership_id = mt;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q4 supervisor sees other-site member'; end if;
  update public.staff_profiles set job_title = 'Changed' where membership_id = ms;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q4 supervisor edited a profile'; end if;
  passed := passed + 1;

  -- Q5 Only training managers can write courses; drafts and answer keys stay hidden
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.save_course_draft(org_a, null, course_json);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q5 member wrote a course'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select public.save_course_draft(org_a, null, course_json) into course;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select (select count(*) from public.course_versions where course_id = course)
       + (select count(*) from public.course_lessons l join public.course_versions v on v.id = l.version_id where v.course_id = course)
    into n;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q5 member sees a draft'; end if;
  passed := passed + 1;

  -- Q6 Publishing; assignment needs a published course and stays within the assigner's sites
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  perform public.publish_course(course);
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.training_assignments (organisation_id, course_id, membership_id, due_on)
  values (org_a, course, ms, current_date + 7) returning id into asg;
  ok := false;
  begin
    insert into public.training_assignments (organisation_id, course_id, membership_id) values (org_a, course, mt);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q6 supervisor assigned at another site'; end if;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'training.assigned';
  -- (recipient's notifications are not visible to the supervisor; checked below)
  passed := passed + 1;

  -- Q7 Learners never see answer keys; wrong answers fail and keep training open
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.course_answer_keys;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q7 learner reads answer keys'; end if;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'training.assigned';
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q7 learner not notified'; end if;
  select * into r from public.submit_training_attempt(asg, '{0,1}');
  if r.passed or r.score <> 50 then raise exception 'PHASE 4 TEST FAILED: Q7 wrong scoring (%)', r.score; end if;
  select status into s from public.training_assignments where id = asg;
  if s <> 'assigned' then raise exception 'PHASE 4 TEST FAILED: Q7 failed attempt closed training'; end if;
  passed := passed + 1;

  -- Q8 Learners cannot complete training directly or submit someone else's
  update public.training_assignments set status = 'completed' where id = asg;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q8 learner updated an assignment'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.training_assignments (organisation_id, course_id, membership_id) values (org_a, course, mt)
  returning id into asg_t;
  ok := false;
  begin update public.training_assignments set status = 'completed' where id = asg_t;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q8 manager marked training completed'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.submit_training_attempt(asg_t, '{0,0}'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q8 submitted for someone else'; end if;
  passed := passed + 1;

  -- Q9 Passing completes the training and creates a training record with an expiry
  select * into r from public.submit_training_attempt(asg, '{0,0}');
  if not r.passed or r.score <> 100 then raise exception 'PHASE 4 TEST FAILED: Q9 pass not recognised'; end if;
  select status into s from public.training_assignments where id = asg;
  if s <> 'completed' then raise exception 'PHASE 4 TEST FAILED: Q9 not completed'; end if;
  select id into cert from public.certificates
    where membership_id = ms and source = 'training' and expires_on = current_date + interval '12 months';
  if cert is null then raise exception 'PHASE 4 TEST FAILED: Q9 no training record'; end if;
  ok := false;
  begin perform public.submit_training_attempt(asg, '{0,0}'); exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q9 resubmitted closed training'; end if;
  passed := passed + 1;

  -- Q10 Training records cannot be edited or deleted, even by the owner
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin update public.certificates set expires_on = current_date + 3650 where id = cert;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q10 training record edited'; end if;
  delete from public.certificates where id = cert;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q10 training record deleted'; end if;
  passed := passed + 1;

  -- Q11 Publishing a linked procedure assigns the course to everyone who must read it
  insert into public.sop_documents (organisation_id, title) values (org_a, 'Allergen handling') returning id into doc;
  insert into public.sop_versions (organisation_id, document_id, version_no, body)
  values (org_a, doc, 1, 'Check the allergen matrix before every order.') returning id into v1;
  perform public.save_course_draft(org_a, course,
    course_json || jsonb_build_object('linkedSopId', doc, 'assignOnSopPublish', true));
  perform public.sop_transition(v1, 'submit');
  perform public.sop_transition(v1, 'approve');
  select count(*) into n from public.training_assignments
    where course_id = course and source = 'sop' and source_id = v1 and status = 'assigned';
  -- us (completed earlier, so a new one), um, ua; ut already has an open one
  if n <> 3 then raise exception 'PHASE 4 TEST FAILED: Q11 % SOP-triggered assignments', n; end if;
  passed := passed + 1;

  -- Q12 The Action Centre shows my training and my team's expiring certificates
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'training_due';
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q12 learner training_due (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'certificate_expiring';
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q12 owner certificate_expiring (%)', n; end if;
  passed := passed + 1;

  -- Q13 Switching Staff off hides staff records (kept, not deleted)
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'staff';
  select count(*) into n from public.staff_profiles where organisation_id = org_a;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q13 records visible with module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'staff';
  select count(*) into n from public.staff_profiles where organisation_id = org_a;
  if n <> 2 then raise exception 'PHASE 4 TEST FAILED: Q13 records lost after re-enabling'; end if;
  passed := passed + 1;

  -- Q14 Another organisation sees none of it and cannot assign A's courses
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('P4 Org B', 'p4-b-' || sfx, '{restaurant}', 'Site B1');
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'staff');
  select (select count(*) from public.staff_profiles where organisation_id = org_a)
       + (select count(*) from public.certificates where organisation_id = org_a)
       + (select count(*) from public.skills where organisation_id = org_a)
       + (select count(*) from public.courses where organisation_id = org_a)
       + (select count(*) from public.course_lessons where organisation_id = org_a)
       + (select count(*) from public.training_assignments where organisation_id = org_a)
       + (select count(*) from public.training_attempts where organisation_id = org_a)
       + (select count(*) from public.action_items(org_a))
    into n;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q14 B sees % rows of A', n; end if;
  ok := false;
  begin
    insert into public.training_assignments (organisation_id, course_id, membership_id) values (org_a, course, ms);
  exception when insufficient_privilege or raise_exception then ok := true; end; -- blocked by trigger or RLS
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q14 B assigned training in A'; end if;
  ok := false;
  begin perform public.save_course_draft(org_a, course, course_json);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q14 B edited A''s course'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'PHASE 4 TESTS PASSED: % of 14 checks (all changes rolled back)', passed;
end;
$tests$;
