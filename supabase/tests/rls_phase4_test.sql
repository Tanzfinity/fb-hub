-- F&B Hub · Phase 4 security tests: staff records (profiles, onboarding, certificates, skills)
-- (Training checks were removed with the Training module on 02/12/2026.)
--
-- Self-contained and self-rolling-back (the final statement always raises).
--   success → "PHASE 4 TESTS PASSED"   failure → "PHASE 4 TEST FAILED: …"
-- Run against a development database only.

do $tests$
declare
  ua uuid := gen_random_uuid(); -- owner of org A
  um uuid := gen_random_uuid(); -- supervisor in org A at site A1 (staff.view)
  us uuid := gen_random_uuid(); -- team member at site A1
  ut uuid := gen_random_uuid(); -- team member at site A2
  ub uuid := gen_random_uuid(); -- owner of org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc_a1 uuid; loc_a2 uuid;
  ms uuid; mt uuid; mm uuid; skill uuid; cert uuid; step uuid;
  n int; ok boolean;
  passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'p4-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, us, ut, ub]) as x;
  -- New workspaces need an access grant (since 02/12/2026).
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  -- Q1 Staff Management can be switched on; Training no longer exists
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('P4 Org A', 'p4-a-' || sfx, '{restaurant}', 'Site A1');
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
  set local role authenticated;
  select id into loc_a1 from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc_a2;
  insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'staff');
  select count(*) into n from public.modules where key = 'training';
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q1 training module still exists'; end if;
  passed := passed + 1;

  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r2.id from (values (um, 'supervisor'), (us, 'team_member'), (ut, 'team_member')) x(u, k)
  join public.roles r2 on r2.organisation_id = org_a and r2.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values
    (org_a, mm, loc_a1), (org_a, ms, loc_a1), (org_a, mt, loc_a2);

  -- Q2 Owner records profiles, onboarding, a certificate expiring soon and a skill sign-off
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.staff_profiles (membership_id, organisation_id, job_title, phone)
  values (ms, org_a, 'Chef de partie', '07700 900001'), (mt, org_a, 'Waiter', '07700 900002');
  insert into public.onboarding_steps (organisation_id, title, position) values (org_a, 'Uniform issued', 1)
  returning id into step;
  insert into public.onboarding_progress (organisation_id, membership_id, step_id) values (org_a, ms, step);
  insert into public.certificates (organisation_id, membership_id, name, issued_on, expires_on)
  values (org_a, ms, 'Food Hygiene Level 2', current_date - 1000, current_date + 10) returning id into cert;
  insert into public.skills (organisation_id, name) values (org_a, 'Grill') returning id into skill;
  insert into public.staff_skills (organisation_id, membership_id, skill_id, level) values (org_a, ms, skill, 'competent');
  select count(*) into n from public.staff_skills where membership_id = ms and signed_off_by = ua;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q2 sign-off not recorded'; end if;
  select count(*) into n from public.onboarding_progress where membership_id = ms and completed_by = ua;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q2 onboarding not recorded'; end if;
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
  delete from public.onboarding_progress where membership_id = ms;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q3 member unticked onboarding'; end if;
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

  -- Q5 The Action Centre shows certificates expiring within 30 days to the owner
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'certificate_expiring';
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q5 certificate_expiring (%)', n; end if;
  passed := passed + 1;

  -- Q6 Manual certificates can be corrected and removed by a staff manager
  update public.certificates set expires_on = current_date + 400 where id = cert;
  select count(*) into n from public.action_items(org_a) where kind = 'certificate_expiring';
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q6 renewed certificate still flagged'; end if;
  delete from public.certificates where id = cert;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'PHASE 4 TEST FAILED: Q6 manager could not remove a certificate'; end if;
  passed := passed + 1;

  -- Q7 Switching Staff off hides staff records (kept, not deleted)
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'staff';
  select count(*) into n from public.staff_profiles where organisation_id = org_a;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q7 records visible with module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'staff';
  select count(*) into n from public.staff_profiles where organisation_id = org_a;
  if n <> 2 then raise exception 'PHASE 4 TEST FAILED: Q7 records lost after re-enabling'; end if;
  passed := passed + 1;

  -- Q8 Another organisation sees none of it and cannot write to it
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('P4 Org B', 'p4-b-' || sfx, '{restaurant}', 'Site B1');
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
  set local role authenticated;
  insert into public.organisation_modules (organisation_id, module_key) values (org_b, 'staff');
  select (select count(*) from public.staff_profiles where organisation_id = org_a)
       + (select count(*) from public.onboarding_steps where organisation_id = org_a)
       + (select count(*) from public.onboarding_progress where organisation_id = org_a)
       + (select count(*) from public.certificates where organisation_id = org_a)
       + (select count(*) from public.skills where organisation_id = org_a)
       + (select count(*) from public.staff_skills where organisation_id = org_a)
       + (select count(*) from public.action_items(org_a))
    into n;
  if n <> 0 then raise exception 'PHASE 4 TEST FAILED: Q8 B sees % rows of A', n; end if;
  ok := false;
  begin
    insert into public.certificates (organisation_id, membership_id, name) values (org_a, ms, 'Planted');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PHASE 4 TEST FAILED: Q8 B wrote a certificate in A'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'PHASE 4 TESTS PASSED: % of 8 checks (all changes rolled back)', passed;
end;
$tests$;
