-- F&B Hub · Stage H1b rota security tests: swaps, templates, staffing levels, settings
-- Self-rolling-back. success → "ROTA H1B TESTS PASSED". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); us uuid := gen_random_uuid(); uu uuid := gen_random_uuid();
  ut uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; ms uuid; mu uuid; mt uuid;
  monday date; s1 uuid; s2 uuid; s3 uuid; sw uuid; tpl uuid; n int; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_u text := json_build_object('sub', uu, 'role', 'authenticated')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rb-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, us, uu, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  -- Fixture: owner; Sam and Una at Site A1; Tom at Site A2; three published shifts
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('RB Org A', 'rb-a-' || sfx, '{restaurant}', 'Site A1');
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
  select org_a, x.u, r.id from (values (us), (uu), (ut)) x(u) join public.roles r on r.organisation_id = org_a and r.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into mu from public.memberships where organisation_id = org_a and user_id = uu;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, ms, loc), (org_a, mu, loc), (org_a, mt, loc2);
  monday := date_trunc('week', now() + interval '7 days')::date;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_a, loc, ms, (monday + time '09:00') at time zone 'Europe/London', (monday + time '17:00') at time zone 'Europe/London')
  returning id into s1;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_a, loc, ms, (monday + 2 + time '09:00') at time zone 'Europe/London', (monday + 2 + time '17:00') at time zone 'Europe/London')
  returning id into s2;
  insert into public.shifts (organisation_id, location_id, membership_id, starts_at, ends_at)
  values (org_a, loc, mu, (monday + 4 + time '12:00') at time zone 'Europe/London', (monday + 4 + time '20:00') at time zone 'Europe/London')
  returning id into s3;
  perform public.publish_rota(org_a, loc, monday);
  reset role;

  -- S1 Only your own shift can be offered; an open offer reaches colleagues at that property only
  perform set_config('request.jwt.claims', c_u, true);
  set local role authenticated;
  ok := false;
  begin insert into public.shift_swaps (organisation_id, shift_id) values (org_a, s1);
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S1 offered someone else''s shift'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.shift_swaps (organisation_id, shift_id, note) values (org_a, s1, 'Dentist') returning id into sw;
  select count(*) into n from public.shift_swaps where id = sw and from_membership_id = ms and status = 'offered';
  if n <> 1 then raise exception 'ROTA H1B TEST FAILED: S1 offer not recorded as Sam''s'; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id = uu and kind = 'shift.swap_offered';
  if n <> 1 then raise exception 'ROTA H1B TEST FAILED: S1 colleague not told (%)', n; end if;
  select count(*) into n from public.notifications where recipient_id = ut and kind = 'shift.swap_offered';
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S1 other-site colleague told'; end if;
  passed := passed + 1;

  -- S2 A colleague elsewhere cannot see or take it; a colleague here takes it; staff cannot approve
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.shift_swaps where id = sw;
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S2 other-site colleague sees the offer'; end if;
  update public.shift_swaps set status = 'accepted' where id = sw;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S2 other-site colleague took the shift'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_u, true);
  set local role authenticated;
  update public.shift_swaps set status = 'accepted' where id = sw;
  select count(*) into n from public.shift_swaps where id = sw and taker_membership_id = mu and status = 'accepted';
  if n <> 1 then raise exception 'ROTA H1B TEST FAILED: S2 take not recorded'; end if;
  -- Blocked either by the policy (no row) or by the trigger (error).
  begin
    update public.shift_swaps set status = 'approved' where id = sw;
    get diagnostics n = row_count;
    ok := n = 0;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S2 taker approved the swap'; end if;
  passed := passed + 1;

  -- S3 The manager approves: the shift moves to Una, both are told, no duplicate shift notices
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.shift_swaps set status = 'approved' where id = sw;
  select count(*) into n from public.shifts where id = s1 and membership_id = mu;
  if n <> 1 then raise exception 'ROTA H1B TEST FAILED: S3 shift did not move'; end if;
  reset role;
  select count(*) into n from public.notifications where recipient_id in (us, uu) and kind = 'shift.swap_decided';
  if n <> 2 then raise exception 'ROTA H1B TEST FAILED: S3 % decision notices', n; end if;
  select count(*) into n from public.notifications where recipient_id in (us, uu) and kind in ('shift.changed', 'shift.removed');
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S3 duplicate shift notices'; end if;
  passed := passed + 1;

  -- S4 A swap with a shift given back exchanges both shifts
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.shift_swaps (organisation_id, shift_id, to_membership_id) values (org_a, s2, mu) returning id into sw;
  reset role;
  perform set_config('request.jwt.claims', c_u, true);
  set local role authenticated;
  ok := false;
  begin update public.shift_swaps set status = 'accepted', return_shift_id = s2 where id = sw;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S4 gave back a shift that is not theirs'; end if;
  update public.shift_swaps set status = 'accepted', return_shift_id = s3 where id = sw;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.shift_swaps set status = 'approved' where id = sw;
  select count(*) into n from public.shifts where (id = s2 and membership_id = mu) or (id = s3 and membership_id = ms);
  if n <> 2 then raise exception 'ROTA H1B TEST FAILED: S4 shifts not exchanged'; end if;
  passed := passed + 1;

  -- S5 With approval switched off, taking a shift moves it at once; staff cannot change the setting
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin insert into public.rota_settings (organisation_id, swaps_need_approval) values (org_a, false);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S5 staff changed rota settings'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.rota_settings (organisation_id, swaps_need_approval) values (org_a, false);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.shift_swaps (organisation_id, shift_id) values (org_a, s3) returning id into sw;
  reset role;
  perform set_config('request.jwt.claims', c_u, true);
  set local role authenticated;
  update public.shift_swaps set status = 'accepted' where id = sw;
  select count(*) into n from public.shifts where id = s3 and membership_id = mu;
  if n <> 1 then raise exception 'ROTA H1B TEST FAILED: S5 shift did not move without approval'; end if;
  passed := passed + 1;

  -- S6 Templates and staffing levels are for rota managers only
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.rota_templates (organisation_id, location_id, name) values (org_a, loc, 'Standard week') returning id into tpl;
  insert into public.rota_template_shifts (organisation_id, template_id, weekday, start_time, end_time, membership_id)
  values (org_a, tpl, 1, '09:00', '17:00', ms);
  insert into public.staffing_requirements (organisation_id, location_id, weekday, start_time, end_time, headcount)
  values (org_a, loc, 5, '18:00', '23:00', 4);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select (select count(*) from public.rota_templates where organisation_id = org_a)
       + (select count(*) from public.rota_template_shifts where organisation_id = org_a)
       + (select count(*) from public.staffing_requirements where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S6 staff see % planning rows', n; end if;
  ok := false;
  begin insert into public.rota_templates (organisation_id, location_id, name) values (org_a, loc, 'Mine');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S6 staff created a template'; end if;
  ok := false;
  begin
    insert into public.staffing_requirements (organisation_id, location_id, weekday, start_time, end_time, headcount)
    values (org_a, loc, 1, '09:00', '10:00', 1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S6 staff set a staffing level'; end if;
  passed := passed + 1;

  -- S7 Another organisation sees and changes nothing
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('RB Org B', 'rb-b-' || sfx, '{restaurant}', 'Site B1');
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
  select (select count(*) from public.shift_swaps where organisation_id = org_a)
       + (select count(*) from public.rota_templates where organisation_id = org_a)
       + (select count(*) from public.rota_template_shifts where organisation_id = org_a)
       + (select count(*) from public.staffing_requirements where organisation_id = org_a)
       + (select count(*) from public.rota_settings where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S7 B sees % rows of A', n; end if;
  ok := false;
  begin insert into public.rota_templates (organisation_id, location_id, name) values (org_a, loc, 'Hijack');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'ROTA H1B TEST FAILED: S7 B created a template in A'; end if;
  update public.rota_settings set swaps_need_approval = true where organisation_id = org_a;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ROTA H1B TEST FAILED: S7 B changed A''s settings'; end if;
  passed := passed + 1;

  reset role;
  raise exception 'ROTA H1B TESTS PASSED: % of 7 checks (all changes rolled back)', passed;
end $t$;
