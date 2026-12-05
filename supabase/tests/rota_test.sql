-- F&B Hub · Stage H1 rota security tests
-- Self-rolling-back. success → "ROTA TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; ms uuid; mt uuid;
  monday date; s_draft uuid; s_open uuid; s_pub uuid; claim uuid; lv uuid; n int; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ro-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Fixture: owner, two team members at Site A1, one at Site A2
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('RO Org A', 'ro-a-' || sfx, '{restaurant}', 'Site A1');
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
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us), (ut)) x(u) join public.roles r on r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc), (org_a, mt, loc2);
  monday := date_trunc('week', now() + interval '7 days')::date;

  -- T1 The module is on; the owner drafts shifts; overlapping and other-site shifts are refused
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.organisation_modules where organisation_id = org_a and module_key = 'rota' and disabled_at is null;
  if n <> 1 then raise exception 'ROTA TEST FAILED: T1 module off'; end if;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at, break_minutes)
  values (org_a, loc, ms, (monday + time '09:00') at time zone 'Europe/London', (monday + time '17:00') at time zone 'Europe/London', 30)
  returning id into s_draft;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_a, loc, null, (monday + 1 + time '18:00') at time zone 'Europe/London', (monday + 1 + time '23:00') at time zone 'Europe/London')
  returning id into s_open;
  ok := false;
  begin
    insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
    values (org_a, loc, ms, (monday + time '16:00') at time zone 'Europe/London', (monday + time '20:00') at time zone 'Europe/London');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T1 overlapping shift accepted'; end if;
  ok := false;
  begin
    insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
    values (org_a, loc, mt, (monday + 2 + time '09:00') at time zone 'Europe/London', (monday + 2 + time '17:00') at time zone 'Europe/London');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T1 shift for someone not at the property accepted'; end if;
  passed := passed + 1;

  -- T2 Drafts are hidden from staff; staff cannot add or change shifts
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.shifts where organisation_id = org_a;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T2 staff see % draft shifts', n; end if;
  ok := false;
  begin
    insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
    values (org_a, loc, ms, (monday + 3 + time '09:00') at time zone 'Europe/London', (monday + 3 + time '12:00') at time zone 'Europe/London');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T2 staff added a shift'; end if;
  passed := passed + 1;

  -- T3 Publishing shows the week and tells the person once
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  n := public.publish_rota(org_a, loc, monday);
  if n <> 2 then raise exception 'ROTA TEST FAILED: T3 published % shifts', n; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'rota.published';
  if n <> 1 then raise exception 'ROTA TEST FAILED: T3 % publish notifications', n; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.shifts where organisation_id = org_a;
  if n <> 2 then raise exception 'ROTA TEST FAILED: T3 staff see % published shifts', n; end if;
  update public.shifts set ends_at = ends_at + interval '1 hour' where id = s_draft;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T3 staff changed a shift'; end if;
  passed := passed + 1;

  -- T4 Staff at another property cannot see this rota or publish it
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.shifts where organisation_id = org_a;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T4 other-site staff see % shifts', n; end if;
  ok := false;
  begin perform public.publish_rota(org_a, loc, monday);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T4 staff published a rota'; end if;
  passed := passed + 1;

  -- T5 Open shifts: staff claim (as themselves); the manager approves and the shift is theirs
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.shift_claims (organisation_id, shift_id) values (org_a, s_open) returning id into claim;
  select count(*) into n from public.shift_claims where id = claim and membership_id = ms and status = 'pending';
  if n <> 1 then raise exception 'ROTA TEST FAILED: T5 claim not recorded as theirs'; end if;
  update public.shift_claims set status = 'approved' where id = claim;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T5 staff approved their own claim'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.shift_claims set status = 'approved' where id = claim;
  select count(*) into n from public.shifts where id = s_open and membership_id = ms;
  if n <> 1 then raise exception 'ROTA TEST FAILED: T5 approved claim did not fill the shift'; end if;
  passed := passed + 1;

  -- T6 Leave: requested as yourself; only a manager decides; the requester is told
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, note)
  values (org_a, (select id from public.leave_types where organisation_id = org_a and system_key = 'holiday'),
          monday + 14, monday + 18, 'Family holiday')
  returning id into lv;
  ok := false;
  begin update public.leave_requests set status = 'approved' where id = lv;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T6 requester approved own leave'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.leave_requests where id = lv;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T6 colleague sees leave'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.leave_requests set status = 'approved', decision_note = 'Enjoy it' where id = lv;
  reset role;
  select count(*) into n from public.notifications where recipient_id = us and kind = 'leave.decided';
  if n <> 1 then raise exception 'ROTA TEST FAILED: T6 requester not told'; end if;
  passed := passed + 1;

  -- T7 Availability and Working Time settings are personal; managers record opt-outs
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.availability (organisation_id, weekday) values (org_a, 7);
  ok := false;
  begin insert into public.rota_people (membership_id, organisation_id, wtr_opt_out) values (ms, org_a, true);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T7 staff recorded their own opt-out'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.availability where organisation_id = org_a;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T7 colleague sees availability'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.availability where membership_id = ms;
  if n <> 1 then raise exception 'ROTA TEST FAILED: T7 manager cannot see availability'; end if;
  insert into public.rota_people (membership_id, organisation_id, wtr_opt_out, opt_out_signed_on) values (ms, org_a, true, current_date);
  passed := passed + 1;

  -- T8 Another organisation sees and changes nothing
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('RO Org B', 'ro-b-' || sfx, '{restaurant}', 'Site B1');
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
  select (select count(*) from public.shifts where organisation_id = org_a)
       + (select count(*) from public.shift_claims where organisation_id = org_a)
       + (select count(*) from public.leave_requests where organisation_id = org_a)
       + (select count(*) from public.availability where organisation_id = org_a)
       + (select count(*) from public.rota_people where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'ROTA TEST FAILED: T8 B sees % rows of A', n; end if;
  ok := false;
  begin
    insert into public.shifts (organisation_id, location_id, starts_at, ends_at)
    values (org_a, loc, now() + interval '2 days', now() + interval '2 days 4 hours');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T8 B added a shift to A'; end if;
  ok := false;
  begin perform public.publish_rota(org_a, loc, monday);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA TEST FAILED: T8 B published A''s rota'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'ROTA TESTS PASSED: % of 8 checks (all changes rolled back)', passed;
end $t$;
