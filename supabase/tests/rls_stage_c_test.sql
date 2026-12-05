-- F&B Hub · Redesign Stage C security tests: issues and incidents, daily briefings
--
-- Self-contained and self-rolling-back (the final statement always raises).
--   success → "STAGE C TESTS PASSED"   failure → "STAGE C TEST FAILED: …"
-- Run against a development database only.

do $tests$
declare
  ua uuid := gen_random_uuid(); -- owner of org A
  um uuid := gen_random_uuid(); -- supervisor in org A at site A1 (incidents.manage, briefings.publish)
  us uuid := gen_random_uuid(); -- team member at site A1
  ut uuid := gen_random_uuid(); -- team member at site A2
  ub uuid := gen_random_uuid(); -- owner of org B
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc_a1 uuid; loc_a2 uuid;
  mm uuid; ms uuid; mt uuid;
  inc uuid; inc2 uuid; brief uuid; brief2 uuid;
  n int; ok boolean; v text;
  passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'sc-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, us, ut, ub]) as x;
  insert into public.access_grants (email)
  select email from auth.users where email like '%' || sfx || '%@example.test' on conflict do nothing;

  -- Q1 New workspaces get Issues and Briefings switched on
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SC Org A', 'sc-a-' || sfx, '{restaurant}', 'Site A1');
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
  where organisation_id = org_a and module_key in ('incidents', 'briefings') and disabled_at is null;
  if n <> 2 then raise exception 'STAGE C TEST FAILED: Q1 modules not enabled (%)', n; end if;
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

  -- Q2 A team member reports an issue; the record is theirs and cannot be pre-assigned or pre-resolved
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.incident_reports (organisation_id, location_id, kind, severity, title, description)
  values (org_a, loc_a1, 'maintenance', 'high', 'Fryer not heating', 'Left fryer stays cold.')
  returning id into inc;
  select count(*) into n from public.incident_reports
  where id = inc and reported_by = us and status = 'open' and assigned_to is null;
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q2 report not recorded as theirs'; end if;
  ok := false;
  begin
    insert into public.incident_reports (organisation_id, location_id, kind, title, reported_by)
    values (org_a, loc_a1, 'other', 'Spoofed reporter', ua);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q2 reporter could be spoofed'; end if;
  passed := passed + 1;

  -- Q3 Reporting at a property you don't work at is refused; photos must be in your own folder
  ok := false;
  begin
    insert into public.incident_reports (organisation_id, location_id, kind, title)
    values (org_a, loc_a2, 'other', 'Not my site');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q3 reported at another site'; end if;
  ok := false;
  begin
    insert into public.incident_reports (organisation_id, location_id, kind, title, photo_path)
    values (org_a, loc_a1, 'other', 'Borrowed photo', org_a::text || '/' || ua::text || '/x.jpg');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q3 photo from another folder accepted'; end if;
  passed := passed + 1;

  -- Q4 Managers at the property were notified (critical/high flagged urgent)
  reset role;
  select count(*) into n from public.notifications
  where organisation_id = org_a and recipient_id in (ua, um) and kind = 'incident.reported_urgent';
  if n <> 2 then raise exception 'STAGE C TEST FAILED: Q4 % manager notifications', n; end if;
  passed := passed + 1;

  -- Q5 Other team members can't see the report or change it; the reporter can't change it either
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.incident_reports where id = inc;
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q5 colleague sees the report'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  update public.incident_reports set status = 'resolved' where id = inc;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q5 reporter resolved own report'; end if;
  passed := passed + 1;

  -- Q6 The supervisor sees it, assigns it to the team member and the Action Centre shows it to the owner
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.incident_reports where id = inc;
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q6 supervisor cannot see report'; end if;
  ok := false;
  begin
    update public.incident_reports set assigned_to = ut where id = inc;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q6 assigned to someone at another site'; end if;
  update public.incident_reports set assigned_to = us, status = 'in_progress' where id = inc;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'incident_open';
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q6 assigned issue still in owner triage'; end if;
  passed := passed + 1;

  -- Q7 The assignee can resolve it but not change its priority; resolution is stamped and the reporter told
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'incident_open';
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q7 assignee has no action item'; end if;
  ok := false;
  begin
    update public.incident_reports set severity = 'low' where id = inc;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q7 assignee changed priority'; end if;
  update public.incident_reports set status = 'resolved', resolution_notes = 'Thermostat reset.' where id = inc;
  select count(*) into n from public.incident_reports where id = inc and resolved_by = us and resolved_at is not null;
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q7 resolution not stamped'; end if;
  passed := passed + 1;

  -- Q8 Issue photos: you can upload only into your own folder of your own organisation
  ok := false;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('incident-photos', org_a::text || '/' || ua::text || '/x.jpg', us::text);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q8 uploaded into another user''s folder'; end if;
  passed := passed + 1;

  -- Q9 Supervisor publishes a site briefing; published briefings cannot be edited
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  insert into public.briefings (organisation_id, location_id, briefing_date, title, body)
  values (org_a, loc_a1, private.org_today(org_a), 'Busy lunch today', 'Two large bookings at 12:30.')
  returning id into brief;
  ok := false;
  begin
    update public.briefings set title = 'Rewritten' where id = brief;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q9 published briefing edited'; end if;
  ok := false;
  begin
    insert into public.briefings (organisation_id, briefing_date, title, body)
    values (org_a, private.org_today(org_a), 'Everyone, everywhere', 'Not allowed without access to all sites.');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q9 site supervisor published to every property'; end if;
  passed := passed + 1;

  -- Q10 Only staff at that site see it (and were notified); team members cannot publish
  reset role;
  select count(*) into n from public.notifications where organisation_id = org_a and kind = 'briefing.published'
    and recipient_id in (us, ua);
  if n <> 2 then raise exception 'STAGE C TEST FAILED: Q10 % briefing notifications', n; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.briefings where id = brief;
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q10 other-site member sees briefing'; end if;
  ok := false;
  begin
    insert into public.briefings (organisation_id, location_id, briefing_date, title, body)
    values (org_a, loc_a2, private.org_today(org_a), 'Self-published', 'Nope');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q10 team member published'; end if;
  passed := passed + 1;

  -- Q11 A team member acknowledges once (as themselves); the supervisor sees who has read it
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'briefing_unread';
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q11 unread briefing not in Action Centre'; end if;
  insert into public.briefing_acknowledgements (organisation_id, briefing_id) values (org_a, brief);
  select count(*) into n from public.action_items(org_a) where kind = 'briefing_unread';
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q11 acknowledged briefing still listed'; end if;
  ok := false;
  begin
    insert into public.briefing_acknowledgements (organisation_id, briefing_id) values (org_a, brief);
  exception when unique_violation then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q11 acknowledged twice'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.briefing_acknowledgements where briefing_id = brief and user_id = us;
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q11 supervisor cannot see acknowledgement'; end if;
  passed := passed + 1;

  -- Q12 Archiving hides the briefing from staff and can't be undone
  update public.briefings set archived_at = now() where id = brief;
  ok := false;
  begin
    update public.briefings set archived_at = null where id = brief;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q12 archive undone'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.briefings where id = brief;
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q12 archived briefing still visible to staff'; end if;
  passed := passed + 1;

  -- Q13 Switching Issues off hides reports (kept, not deleted)
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'incidents';
  select count(*) into n from public.incident_reports where organisation_id = org_a;
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q13 reports visible with module off'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'incidents';
  select count(*) into n from public.incident_reports where organisation_id = org_a;
  if n <> 1 then raise exception 'STAGE C TEST FAILED: Q13 reports lost after re-enabling'; end if;
  passed := passed + 1;

  -- Q14 Another organisation sees none of it and cannot write into it
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SC Org B', 'sc-b-' || sfx, '{restaurant}', 'Site B1');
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
  select (select count(*) from public.incident_reports where organisation_id = org_a)
       + (select count(*) from public.briefings where organisation_id = org_a)
       + (select count(*) from public.briefing_acknowledgements where organisation_id = org_a)
       + (select count(*) from public.action_items(org_a))
    into n;
  if n <> 0 then raise exception 'STAGE C TEST FAILED: Q14 B sees % rows of A', n; end if;
  ok := false;
  begin
    insert into public.incident_reports (organisation_id, location_id, kind, title)
    values (org_a, loc_a1, 'other', 'Planted');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q14 B reported into A'; end if;
  ok := false;
  begin
    insert into public.briefing_acknowledgements (organisation_id, briefing_id) values (org_a, brief);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'STAGE C TEST FAILED: Q14 B acknowledged A''s briefing'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'STAGE C TESTS PASSED: % of 14 checks (all changes rolled back)', passed;
end;
$tests$;
