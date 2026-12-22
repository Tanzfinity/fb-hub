-- Taventra Hub · Guest complaint and recovery log tests (roadmap: guest complaint and recovery log).
-- Guest complaints stay Issues (kind guest; food complaints); requests are kind guest_request.
-- How each was put right lives in public.guest_recoveries: managers only (incidents.manage and the
-- issue's site), written only by public.guest_recovery_save(). A guest complaint cannot be resolved
-- without one. public.guest_feedback_summary() gives the weekly patterns.
-- Fixed dates: Monday 01/06/2026 to Sunday 07/06/2026 against 25/05/2026 to 31/05/2026 (BST).
-- Self-rolling-back. success → "GUEST FEEDBACK TESTS PASSED (10/10)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid;
  i_soup uuid; i_wait1 uuid; i_wait2 uuid; i_wait3 uuid; i_hair uuid; i_req uuid; i_old uuid;
  i_fix uuid; i_b uuid;
  passed int := 0; r record; n int; j jsonb;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  d1 date := date '2026-06-01';
begin
  -- G1 The table and functions exist; anon has nothing; nobody writes the table directly
  if to_regclass('public.guest_recoveries') is null
     or to_regprocedure('public.guest_recovery_save(uuid, text, text, text[], integer, text)') is null
     or to_regprocedure('public.guest_feedback_summary(uuid, date, date)') is null then
    raise exception 'GUEST FEEDBACK TEST FAILED: G1 table or functions missing';
  end if;
  if has_table_privilege('anon', 'public.guest_recoveries', 'select')
     or has_table_privilege('authenticated', 'public.guest_recoveries', 'insert')
     or has_table_privilege('authenticated', 'public.guest_recoveries', 'update')
     or has_table_privilege('authenticated', 'public.guest_recoveries', 'delete')
     or not has_table_privilege('authenticated', 'public.guest_recoveries', 'select')
     or has_function_privilege('anon', 'public.guest_recovery_save(uuid, text, text, text[], integer, text)', 'execute')
     or has_function_privilege('anon', 'public.guest_feedback_summary(uuid, date, date)', 'execute')
     or not has_function_privilege('authenticated', 'public.guest_feedback_summary(uuid, date, date)', 'execute') then
    raise exception 'GUEST FEEDBACK TEST FAILED: G1 wrong grants';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.guest_recoveries'::regclass) then
    raise exception 'GUEST FEEDBACK TEST FAILED: G1 RLS is off';
  end if;
  passed := passed + 1;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'gf-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ut, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Guest A', 'gf-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Guest B', 'gf-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'incidents' from unnest(array[org_a, org_b]) o on conflict do nothing;
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, ro.id from (values (ug, 'general_manager'), (ut, 'team_member')) x(u, k)
  join public.roles ro on ro.organisation_id = org_a and ro.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, is_primary)
  select org_a, m.id, loc, true from public.memberships m where m.organisation_id = org_a and m.user_id in (ug, ut);

  -- G2 A team member can report a guest request and a guest complaint
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'guest_request', 'Table 4 asked for a high chair') returning id into i_req;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'guest', 'Table 9 soup was cold') returning id into i_soup;
  reset role;
  passed := passed + 1;

  -- More issues (the insert stamps the time; set reported_at afterwards)
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'guest', 'Wait one') returning id into i_wait1;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'guest', 'Wait two') returning id into i_wait2;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'guest', 'Wait three') returning id into i_wait3;
  insert into public.incident_reports (organisation_id, location_id, kind, title, food_category)
  values (org_a, loc, 'food_safety', 'Hair in dish', 'complaint') returning id into i_hair;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'guest', 'Last week wait') returning id into i_old;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_a, loc, 'maintenance', 'Broken hinge') returning id into i_fix;
  insert into public.incident_reports (organisation_id, location_id, kind, title)
  values (org_b, loc_b, 'guest', 'Other business') returning id into i_b;
  update public.incident_reports set reported_at = case id
      when i_soup then timestamptz '2026-06-01 12:00Z'   -- Monday
      when i_wait1 then timestamptz '2026-06-01 19:00Z'  -- Monday
      when i_wait2 then timestamptz '2026-06-06 19:00Z'  -- Saturday
      when i_wait3 then timestamptz '2026-06-07 22:30Z'  -- Sunday 23:30 BST, still this week
      when i_hair then timestamptz '2026-06-02 13:00Z'   -- Tuesday
      when i_req then timestamptz '2026-06-03 10:00Z'    -- Wednesday
      when i_old then timestamptz '2026-05-30 19:00Z'    -- the week before
      else reported_at end
  where organisation_id = org_a;

  -- G3 The manager records how the soup complaint was put right
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  perform public.guest_recovery_save(i_soup, 'restaurant', 'food_quality', array['apology', 'replacement'], 450, 'happy');
  select * into r from public.guest_recoveries where incident_id = i_soup;
  reset role;
  if r.incident_id is null or r.organisation_id <> org_a or r.location_id <> loc or r.handled_by <> ug
     or r.cost_pence <> 450 or r.recovery <> array['apology', 'replacement'] then
    raise exception 'GUEST FEEDBACK TEST FAILED: G3 saved row %', row_to_json(r);
  end if;
  passed := passed + 1;

  -- G4 The team member who reported it cannot see or write the recovery
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.guest_recoveries;
  if n <> 0 then raise exception 'GUEST FEEDBACK TEST FAILED: G4 team member saw % recoveries', n; end if;
  begin
    perform public.guest_recovery_save(i_soup, 'restaurant', 'food_quality', array['apology'], 0, 'happy');
    raise exception 'GUEST FEEDBACK TEST FAILED: G4 team member saved a recovery';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- G5 Another business sees nothing and cannot write
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select count(*) into n from public.guest_recoveries where organisation_id = org_a;
  if n <> 0 then raise exception 'GUEST FEEDBACK TEST FAILED: G5 outsider saw % recoveries', n; end if;
  begin
    perform public.guest_recovery_save(i_soup, 'restaurant', 'food_quality', array['apology'], 0, 'happy');
    raise exception 'GUEST FEEDBACK TEST FAILED: G5 outsider saved a recovery';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.guest_feedback_summary(org_a, d1, d1 + 6);
    raise exception 'GUEST FEEDBACK TEST FAILED: G5 outsider read the summary';
  exception when insufficient_privilege then null;
  end;
  reset role;
  passed := passed + 1;

  -- G6 Saving again changes the one row
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  perform public.guest_recovery_save(i_soup, 'restaurant', 'food_quality', array['apology', 'free_item'], 600, 'happy');
  reset role;
  select count(*) into n from public.guest_recoveries where incident_id = i_soup;
  if n <> 1 or (select cost_pence from public.guest_recoveries where incident_id = i_soup) <> 600 then
    raise exception 'GUEST FEEDBACK TEST FAILED: G6 % rows', n;
  end if;
  passed := passed + 1;

  -- G7 A guest complaint needs a recovery before it is resolved; a request does not
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  begin
    update public.incident_reports set status = 'resolved' where id = i_wait1;
    raise exception 'GUEST FEEDBACK TEST FAILED: G7 resolved without a recovery';
  exception when check_violation then null;
  end;
  perform public.guest_recovery_save(i_wait1, 'restaurant', 'wait_time', array['discount'], 1000, 'not_happy');
  update public.incident_reports set status = 'resolved' where id = i_wait1;
  update public.incident_reports set status = 'resolved' where id = i_req;
  reset role;
  if (select count(*) from public.incident_reports where id in (i_wait1, i_req) and status = 'resolved') <> 2 then
    raise exception 'GUEST FEEDBACK TEST FAILED: G7 not resolved';
  end if;
  passed := passed + 1;

  -- G8 Only guest issues and food complaints take a recovery; out-of-range values are refused
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  begin
    perform public.guest_recovery_save(i_fix, 'other', 'other', array['apology'], 0, 'unknown');
    raise exception 'GUEST FEEDBACK TEST FAILED: G8 maintenance issue took a recovery';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.guest_recovery_save(i_wait2, 'restaurant', 'wait_time', array['apology'], 500001, 'happy');
    raise exception 'GUEST FEEDBACK TEST FAILED: G8 cost over £5,000 accepted';
  exception when invalid_parameter_value or check_violation then null;
  end;
  begin
    perform public.guest_recovery_save(i_wait2, 'restaurant', 'wait_time', array[]::text[], 0, 'happy');
    raise exception 'GUEST FEEDBACK TEST FAILED: G8 empty recovery accepted';
  exception when invalid_parameter_value or check_violation then null;
  end;
  perform public.guest_recovery_save(i_hair, 'restaurant', 'food_quality', array['refund'], 2200, 'unknown');
  perform public.guest_recovery_save(i_wait2, 'restaurant', 'wait_time', array['apology'], 0, 'happy');
  perform public.guest_recovery_save(i_wait3, 'bar', 'wait_time', array['free_item'], 350, 'happy');
  perform public.guest_recovery_save(i_old, 'restaurant', 'wait_time', array['apology'], 0, 'happy');
  perform public.guest_recovery_save(i_req, 'restaurant', 'other', array['other'], 0, 'happy');
  reset role;
  -- An issue moved to another kind after its recovery was saved still resolves
  update public.incident_reports set kind = 'other' where id = i_wait2;
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  update public.incident_reports set status = 'resolved' where id = i_wait2;
  reset role;
  if (select status from public.incident_reports where id = i_wait2) <> 'resolved' then
    raise exception 'GUEST FEEDBACK TEST FAILED: G8 moved issue not resolved';
  end if;
  passed := passed + 1;
  update public.incident_reports set kind = 'guest' where id = i_wait2;

  -- G9 The weekly figures: complaints (guest + food complaint), requests, cost, outcomes, causes, days
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  j := public.guest_feedback_summary(org_a, d1, d1 + 6);
  reset role;
  if (j #>> '{current,complaints}')::int <> 5 or (j #>> '{current,requests}')::int <> 1
     or (j #>> '{current,cost_pence}')::int <> 600 + 1000 + 2200 + 0 + 350 + 0
     or (j #>> '{current,happy}')::int <> 3 or (j #>> '{current,not_happy}')::int <> 1
     or (j #>> '{current,unknown}')::int <> 1
     or (j #>> '{current,by_cause,wait_time}')::int <> 3 or (j #>> '{current,by_cause,food_quality}')::int <> 2
     or (j #>> '{current,by_area,bar}')::int <> 1 or (j #>> '{current,by_area,restaurant}')::int <> 4
     or j #> '{current,by_weekday}' <> '[2,1,0,0,0,1,1]'::jsonb
     or (j #>> '{previous,complaints}')::int <> 1 or (j #>> '{previous,by_cause,wait_time}')::int <> 1 then
    raise exception 'GUEST FEEDBACK TEST FAILED: G9 %', j;
  end if;
  passed := passed + 1;

  -- G10 A team member is refused; a period over a year or backwards is refused
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  begin
    perform public.guest_feedback_summary(org_a, d1, d1 + 6);
    raise exception 'GUEST FEEDBACK TEST FAILED: G10 team member read the summary';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  begin
    perform public.guest_feedback_summary(org_a, d1, d1 + 367);
    raise exception 'GUEST FEEDBACK TEST FAILED: G10 long period accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.guest_feedback_summary(org_a, d1, d1 - 1);
    raise exception 'GUEST FEEDBACK TEST FAILED: G10 backwards period accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;
  passed := passed + 1;

  raise exception 'GUEST FEEDBACK TESTS PASSED (%/10)', passed;
end
$t$;
