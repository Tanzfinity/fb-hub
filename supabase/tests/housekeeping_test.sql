-- Taventra Hub · Housekeeping & Rooms v0 tests (09/12/2026), slices 1 and 2: the module and
-- its permissions, room types, rooms, per-property settings, the status row and the
-- append-only event history; starting and finishing cleans (with the checklists engine),
-- inspection, sending back, assignment, priority, occupancy and service. Checks anon has
-- nothing, nobody writes the tables directly, role limits, department scope and isolation
-- between organisations. H16–H21 and the end of H22 (fixes, 20261209310500): room checklist
-- runs respect assignment, cannot be skipped or completed once the room has moved on,
-- out-of-order rooms are not finished or inspected, a device id belongs to one room, and
-- switching the module off does not strand open checklist runs.
-- Self-rolling-back. success → "HOUSEKEEPING TESTS PASSED (22/22)". Development database only.
do $t$
declare
  -- uo: owner; um: department manager in Housekeeping (head housekeeper); us: supervisor in
  -- Housekeeping; ua, ua2: room attendants (team members) in Housekeeping; uf: team member
  -- in Reception (front office); ub: owner of another business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ua uuid := gen_random_uuid(); ua2 uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; hk uuid; rec uuid; loc_b uuid;
  mm uuid; ms uuid; ma uuid; ma2 uuid; mf uuid;
  tpl uuid; ver uuid; item1 uuid; item2 uuid; itpl uuid; iver uuid; iitem uuid;
  rt_dbl uuid; rt_twin uuid; rt_b uuid; r101 uuid; r102 uuid; r103 uuid; r_lobby uuid; r_b uuid;
  r105 uuid; r106 uuid; r107 uuid; run3 uuid;
  run uuid; run2 uuid; n int; ok boolean; npass int := 0; s text; st record; cid uuid;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_a2 text := json_build_object('sub', ua2, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_f text := json_build_object('sub', uf, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hk-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, us, ua, ua2, uf, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HK Org A', 'hk-a-' || sfx, '{hotel}', 'Inn A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('HK Org B', 'hk-b-' || sfx, '{hotel}', 'Inn B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.locations (organisation_id, name) values (org_a, 'Inn A Annexe') returning id into loc2;
  -- Module plans: grant every available module (fixture only), then switch Housekeeping and
  -- Daily Operations on.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, k from unnest(array[org_a, org_b]) o, unnest(array['housekeeping', 'daily_operations']) k
  on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Housekeeping', 'housekeeping') returning id into hk;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Reception', 'reception') returning id into rec;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'department_manager'), (us, 'supervisor'), (ua, 'team_member'),
                                       (ua2, 'team_member'), (uf, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into ma2 from public.memberships where organisation_id = org_a and user_id = ua2;
  select id into mf from public.memberships where organisation_id = org_a and user_id = uf;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, hk), (org_a, ms, loc, hk), (org_a, ma, loc, hk), (org_a, ma2, loc, hk), (org_a, mf, loc, rec);

  -- Cleaning and inspection checklists (on demand, so they never appear in today's list).
  insert into public.checklist_templates (organisation_id, location_id, name, category, frequency)
  values (org_a, loc, 'Clean a double room', 'cleaning', 'on_demand') returning id into tpl;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no)
  values (org_a, tpl, 1) returning id into ver;
  insert into public.checklist_items (organisation_id, version_id, position, kind, label)
  values (org_a, ver, 0, 'check', 'Bed made') returning id into item1;
  insert into public.checklist_items (organisation_id, version_id, position, kind, label)
  values (org_a, ver, 1, 'check', 'Bathroom cleaned') returning id into item2;
  update public.checklist_templates set current_version_id = ver where id = tpl;
  insert into public.checklist_templates (organisation_id, location_id, name, category, frequency)
  values (org_a, loc, 'Inspect a room', 'cleaning', 'on_demand') returning id into itpl;
  insert into public.checklist_template_versions (organisation_id, template_id, version_no)
  values (org_a, itpl, 1) returning id into iver;
  insert into public.checklist_items (organisation_id, version_id, position, kind, label)
  values (org_a, iver, 0, 'check', 'Room ready for a guest') returning id into iitem;
  update public.checklist_templates set current_version_id = iver where id = itpl;

  -- H1 The module and its four permissions exist; the default templates hold them
  if not exists (select 1 from public.modules where key = 'housekeeping' and status = 'available' and department_scoped) then
    raise exception 'HOUSEKEEPING TEST FAILED: H1 module missing';
  end if;
  select count(*) into n from public.permissions where module_key = 'housekeeping'
    and key in ('housekeeping.view', 'housekeeping.clean', 'housekeeping.inspect', 'housekeeping.manage');
  if n <> 4 then raise exception 'HOUSEKEEPING TEST FAILED: H1 permissions (%)', n; end if;
  select string_agg(x.u::text || ':' || x.p, ',') into s
  from (values (ua, 'housekeeping.clean', true), (ua, 'housekeeping.inspect', false),
               (us, 'housekeeping.inspect', true), (us, 'housekeeping.manage', false),
               (um, 'housekeeping.manage', true), (uf, 'housekeeping.view', true),
               (uf, 'housekeeping.clean', true)) x(u, p, expected)
  where x.expected <> exists (select 1 from public.memberships m
                              join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = x.p
                              where m.organisation_id = org_a and m.user_id = x.u);
  if s is not null then
    raise exception 'HOUSEKEEPING TEST FAILED: H1 role template permissions';
  end if;
  npass := npass + 1;

  -- H2 Anonymous visitors have nothing; signed-in users have no direct writes
  foreach s in array array['public.hk_room_types', 'public.hk_rooms', 'public.hk_room_status',
                           'public.hk_room_events', 'public.hk_settings'] loop
    if has_table_privilege('anon', s, 'select,insert,update,delete') then
      raise exception 'HOUSEKEEPING TEST FAILED: H2 anon has access to %', s;
    end if;
    if has_table_privilege('authenticated', s, 'insert')
       or has_table_privilege('authenticated', s, 'update')
       or has_table_privilege('authenticated', s, 'delete')
       or has_any_column_privilege('authenticated', s, 'insert')
       or has_any_column_privilege('authenticated', s, 'update') then
      raise exception 'HOUSEKEEPING TEST FAILED: H2 signed-in users can write %', s;
    end if;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
             where ns.nspname = 'public' and p.proname like 'hk\_%'
               and has_function_privilege('anon', p.oid, 'execute')) then
    raise exception 'HOUSEKEEPING TEST FAILED: H2 anon can run a housekeeping function';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin insert into public.hk_room_types (organisation_id, location_id, name) values (org_a, loc, 'Sneaky');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H2 owner inserted a room type directly'; end if;
  npass := npass + 1;

  -- H3 Only housekeeping managers set up room types and rooms; a department manager only in
  -- their own department; room numbers are unique per property
  foreach s in array array[c_a, c_s, c_f] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin perform public.hk_save_room_type(org_a, null, loc, 'Double', null, null, 30);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H3 non-manager added a room type'; end if;
  end loop;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  rt_dbl := public.hk_save_room_type(org_a, null, loc, 'Double', tpl, itpl, 30);
  rt_twin := public.hk_save_room_type(org_a, null, loc, 'Twin', null, null, 25);
  ok := false;
  begin perform public.hk_save_room_type(org_a, null, loc, ' double ', null, null, 30);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H3 duplicate room type accepted'; end if;
  -- A checklist from another property, or one on a daily schedule, cannot be a room standard
  ok := false;
  begin perform public.hk_save_room_type(org_a, null, loc2, 'Annexe double', tpl, null, 30);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H3 checklist from another property accepted'; end if;
  r_lobby := public.hk_save_room(org_a, null, loc, rt_twin, '1', 'Ground', null, null);
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  r101 := public.hk_save_room(org_a, null, loc, rt_dbl, '101', 'First', 'East', hk);
  n := public.hk_add_rooms(org_a, loc, rt_dbl, array['102', '103'], 'First', 'East', hk);
  if n <> 2 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H3 bulk add (%)', n; end if;
  ok := false;
  begin perform public.hk_save_room(org_a, null, loc, rt_dbl, '104', 'First', null, rec);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H3 department manager added a room in another department'; end if;
  ok := false;
  begin perform public.hk_save_room(org_a, null, loc, rt_dbl, ' 101 ', 'First', null, hk);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H3 duplicate room number accepted'; end if;
  select id into r102 from public.hk_rooms where location_id = loc and number = '102';
  select id into r103 from public.hk_rooms where location_id = loc and number = '103';
  npass := npass + 1;

  -- H4 Every new room has a status row (vacant, dirty, in service) and a "created" event
  select count(*) into n from public.hk_room_status s join public.hk_rooms r on r.id = s.room_id
  where r.organisation_id = org_a and s.occupancy = 'vacant' and s.cleanliness = 'dirty'
    and s.service = 'in_service' and s.priority = 0 and s.assigned_to is null;
  if n <> 4 then raise exception 'HOUSEKEEPING TEST FAILED: H4 status rows (%)', n; end if;
  select count(*) into n from public.hk_room_events where organisation_id = org_a and kind = 'created';
  if n <> 4 then raise exception 'HOUSEKEEPING TEST FAILED: H4 created events (%)', n; end if;
  npass := npass + 1;

  -- H5 Settings: defaults until saved (inspection required, 15:00 check-in, occupancy by
  -- managers only); only housekeeping managers change them
  if exists (select 1 from public.hk_settings where location_id = loc) then
    raise exception 'HOUSEKEEPING TEST FAILED: H5 settings row before saving';
  end if;
  select * into st from public.hk_settings_for(org_a, loc);
  if st.inspection_required is distinct from true or st.occupancy_by_view is distinct from false
     or st.check_in_time is distinct from '15:00'::time then
    raise exception 'HOUSEKEEPING TEST FAILED: H5 defaults %', row_to_json(st);
  end if;
  foreach s in array array[c_a, c_s] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin perform public.hk_save_settings(org_a, loc, false, true, '14:00');
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H5 non-manager changed settings'; end if;
  end loop;
  npass := npass + 1;

  -- H6 Department scope: front office sees rooms with no department but not Housekeeping's;
  -- attendants in Housekeeping see both
  perform set_config('request.jwt.claims', c_f, true);
  set local role authenticated;
  select count(*) into n from public.hk_rooms;
  if n <> 1 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H6 front office sees % rooms', n; end if;
  select count(*) into n from public.hk_room_status;
  if n <> 1 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H6 front office sees % status rows', n; end if;
  select count(*) into n from public.hk_room_events where room_id = r101;
  if n <> 0 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H6 front office sees room 101 history'; end if;
  select count(*) into n from public.hk_board(org_a, loc);
  if n <> 1 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H6 front office board has % rooms', n; end if;
  ok := false;
  begin perform public.hk_start_clean(org_a, r101, gen_random_uuid());
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H6 front office started a clean outside their department'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.hk_rooms;
  reset role;
  if n <> 4 then raise exception 'HOUSEKEEPING TEST FAILED: H6 attendant sees % rooms', n; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.hk_board(org_a, loc) b where b.cleanliness = 'dirty' and b.room_type_name is not null;
  reset role;
  if n <> 4 then raise exception 'HOUSEKEEPING TEST FAILED: H6 attendant board has % rooms', n; end if;
  if has_function_privilege('anon', 'public.hk_board(uuid, uuid)', 'execute') then
    raise exception 'HOUSEKEEPING TEST FAILED: H6 anon can read the board';
  end if;
  npass := npass + 1;

  -- H7 Isolation between organisations
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  rt_b := public.hk_save_room_type(org_b, null, loc_b, 'Double', null, null, 30);
  r_b := public.hk_save_room(org_b, null, loc_b, rt_b, '101', null, null, null);
  select count(*) into n from public.hk_rooms where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H7 org B sees org A rooms'; end if;
  select count(*) into n from public.hk_room_status s where s.room_id in (r101, r102, r_lobby);
  if n <> 0 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H7 org B sees org A status'; end if;
  select count(*) into n from public.hk_room_types where organisation_id = org_a;
  if n <> 0 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H7 org B sees org A room types'; end if;
  foreach s in array array['a', 'b'] loop
    ok := false;
    begin perform public.hk_start_clean(case s when 'a' then org_a else org_b end, r101, gen_random_uuid());
    exception when insufficient_privilege or sqlstate 'P0002' then ok := true; end;
    if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H7 org B started a clean in org A (%)', s; end if;
  end loop;
  ok := false;
  begin perform public.hk_save_room(org_b, null, loc_b, rt_dbl, '102', null, null, null);
  exception when sqlstate 'P0001' or sqlstate 'P0002' or insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H7 org B used an org A room type'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.hk_rooms where organisation_id = org_b;
  reset role;
  if n <> 0 then raise exception 'HOUSEKEEPING TEST FAILED: H7 org A sees org B rooms'; end if;
  npass := npass + 1;

  -- H8 Cleaning with the room type's checklist: starting opens an unscheduled run; the
  -- attendant answers it and completing it marks the room clean
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  cid := gen_random_uuid();
  run := public.hk_start_clean(org_a, r101, cid);
  if run is null then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H8 no checklist run opened'; end if;
  -- A retry with the same device id changes nothing
  run2 := public.hk_start_clean(org_a, r101, cid);
  if run2 is distinct from run then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H8 retry opened another run'; end if;
  select * into st from public.hk_room_status where room_id = r101;
  if st.cleanliness <> 'in_progress' or st.current_run_id is distinct from run or st.current_run_kind <> 'clean' then
    reset role; raise exception 'HOUSEKEEPING TEST FAILED: H8 status after start %', row_to_json(st);
  end if;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run, item1, true, now());
  ok := false;
  begin perform public.hk_finish_clean(org_a, r101, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H8 finished with a required check missing'; end if;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run, item2, true, now());
  update public.checklist_runs set status = 'completed' where id = run;  -- as the checklist screen does
  select * into st from public.hk_room_status where room_id = r101;
  reset role;
  if st.cleanliness <> 'clean' or st.current_run_id is not null then
    raise exception 'HOUSEKEEPING TEST FAILED: H8 status after completing %', row_to_json(st);
  end if;
  if not exists (select 1 from public.checklist_runs where id = run and not is_scheduled and status = 'completed') then
    raise exception 'HOUSEKEEPING TEST FAILED: H8 run not unscheduled and completed';
  end if;
  select count(*) into n from public.hk_room_events where room_id = r101 and checklist_run_id = run
    and kind in ('clean_started', 'clean_finished') and actor_id = ua;
  if n <> 2 then raise exception 'HOUSEKEEPING TEST FAILED: H8 events (%)', n; end if;
  npass := npass + 1;

  -- H9 A room with no checklist is cleaned in two taps; retries are safe; nothing goes from
  -- dirty straight to clean
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_finish_clean(org_a, r_lobby, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H9 finished a clean that never started'; end if;
  run := public.hk_start_clean(org_a, r_lobby, gen_random_uuid());
  if run is not null then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H9 run opened without a checklist'; end if;
  cid := gen_random_uuid();
  perform public.hk_finish_clean(org_a, r_lobby, cid);
  perform public.hk_finish_clean(org_a, r_lobby, cid);      -- retry: no error, no second event
  reset role;
  select count(*) into n from public.hk_room_events where room_id = r_lobby and kind = 'clean_finished';
  if n <> 1 then raise exception 'HOUSEKEEPING TEST FAILED: H9 clean_finished events (%)', n; end if;
  if (select cleanliness from public.hk_room_status where room_id = r_lobby) <> 'clean' then
    raise exception 'HOUSEKEEPING TEST FAILED: H9 lobby room not clean';
  end if;
  npass := npass + 1;

  -- H10 Assignment: supervisors assign (several rooms at once); attendants cannot; an
  -- attendant cannot clean a room assigned to someone else; only people who clean there can
  -- be assigned
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_assign(org_a, array[r102], ma);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H10 attendant assigned a room'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  n := public.hk_assign(org_a, array[r102, r103], ma2);
  if n <> 2 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H10 assigned % rooms', n; end if;
  ok := false;
  begin perform public.hk_assign(org_a, array[r102], mf);    -- Reception, not Housekeeping
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H10 assigned someone outside the department'; end if;
  n := public.hk_set_priority(org_a, array[r103], 2);
  reset role;
  if n <> 1 or (select priority from public.hk_room_status where room_id = r103) <> 2 then
    raise exception 'HOUSEKEEPING TEST FAILED: H10 priority';
  end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_start_clean(org_a, r102, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H10 attendant cleaned a room assigned to someone else'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  run := public.hk_start_clean(org_a, r102, gen_random_uuid());
  reset role;
  if (select assigned_to from public.hk_room_status where room_id = r102) is distinct from ma2
     or (select cleanliness from public.hk_room_status where room_id = r102) <> 'in_progress' then
    raise exception 'HOUSEKEEPING TEST FAILED: H10 assigned attendant could not start';
  end if;
  select count(*) into n from public.hk_room_events where room_id in (r102, r103) and kind = 'assigned';
  if n <> 2 then raise exception 'HOUSEKEEPING TEST FAILED: H10 assigned events (%)', n; end if;
  npass := npass + 1;

  -- H11 Inspection: only inspectors; only a clean room; the inspection checklist passes it;
  -- a failed inspection sends it back to dirty with a note
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_inspect(org_a, r101, true, null, gen_random_uuid());
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H11 attendant inspected'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_start_inspection(org_a, r103, gen_random_uuid());   -- dirty
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H11 inspected a dirty room'; end if;
  run := public.hk_start_inspection(org_a, r101, gen_random_uuid());
  if run is null then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H11 no inspection run'; end if;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run, iitem, true, now());
  perform public.hk_inspect(org_a, r101, true, null, gen_random_uuid());      -- completes the run
  if (select cleanliness from public.hk_room_status where room_id = r101) <> 'inspected'
     or not exists (select 1 from public.checklist_runs where id = run and status = 'completed') then
    reset role; raise exception 'HOUSEKEEPING TEST FAILED: H11 room not inspected';
  end if;
  -- The lobby room (no inspection checklist): send back with a note
  ok := false;
  begin perform public.hk_inspect(org_a, r_lobby, false, '  ', gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H11 sent back without a note'; end if;
  perform public.hk_inspect(org_a, r_lobby, false, 'Hair in the shower', gen_random_uuid());
  select * into st from public.hk_room_status where room_id = r_lobby;
  reset role;
  if st.cleanliness <> 'dirty' or st.note is distinct from 'Hair in the shower' then
    raise exception 'HOUSEKEEPING TEST FAILED: H11 sent back status %', row_to_json(st);
  end if;
  if not exists (select 1 from public.hk_room_events where room_id = r_lobby and kind = 'sent_back'
                 and from_value = 'clean' and to_value = 'dirty' and note = 'Hair in the shower' and actor_id = us) then
    raise exception 'HOUSEKEEPING TEST FAILED: H11 sent_back event';
  end if;
  npass := npass + 1;

  -- H12 Someone who is not an inspector cannot pass an inspection by completing its
  -- checklist on the checklists screen
  perform set_config('request.jwt.claims', c_a2, true);    -- room 103 is assigned to ua2
  set local role authenticated;
  run := public.hk_start_clean(org_a, r103, gen_random_uuid());
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  select gen_random_uuid(), org_a, run, i, true, now() from unnest(array[item1, item2]) i;
  update public.checklist_runs set status = 'completed' where id = run;
  reset role;
  if (select cleanliness from public.hk_room_status where room_id = r103) <> 'clean' then
    raise exception 'HOUSEKEEPING TEST FAILED: H12 room 103 not clean';
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  run := public.hk_start_inspection(org_a, r103, gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run, iitem, true, now());
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or (select cleanliness from public.hk_room_status where room_id = r103) = 'inspected' then
    raise exception 'HOUSEKEEPING TEST FAILED: H12 attendant passed an inspection through the checklist';
  end if;
  npass := npass + 1;

  -- H13 Occupancy: only housekeeping managers by default; "departed" makes a clean room dirty;
  -- the property setting lets everyone who sees the board set it
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_occupancy(org_a, r101, 'occupied');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H13 attendant set occupancy'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_occupancy(org_a, r101, 'occupied');
  perform public.hk_set_occupancy(org_a, r101, 'departed');
  select * into st from public.hk_room_status where room_id = r101;
  if st.occupancy <> 'departed' or st.cleanliness <> 'dirty' then
    reset role; raise exception 'HOUSEKEEPING TEST FAILED: H13 departed room %', row_to_json(st);
  end if;
  ok := false;
  begin perform public.hk_set_occupancy(org_a, r101, 'checked_in');
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H13 unknown occupancy accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_save_settings(org_a, loc, false, true, '14:00');
  select * into st from public.hk_settings_for(org_a, loc);
  reset role;
  if st.inspection_required or not st.occupancy_by_view or st.check_in_time <> '14:00'::time then
    raise exception 'HOUSEKEEPING TEST FAILED: H13 saved settings %', row_to_json(st);
  end if;
  perform set_config('request.jwt.claims', c_f, true);     -- front office, room with no department
  set local role authenticated;
  perform public.hk_set_occupancy(org_a, r_lobby, 'arriving');
  reset role;
  if (select occupancy from public.hk_room_status where room_id = r_lobby) <> 'arriving' then
    raise exception 'HOUSEKEEPING TEST FAILED: H13 front office could not set occupancy with the setting on';
  end if;
  npass := npass + 1;

  -- H14 Service: only managers take a room out of order (with a reason); nobody cleans it
  -- meanwhile; back in service it is dirty
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_service(org_a, r101, 'out_of_order', 'Leak');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H14 supervisor took a room out of order'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_service(org_a, r101, 'out_of_order', null);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H14 out of order without a reason'; end if;
  perform public.hk_set_service(org_a, r101, 'out_of_order', 'Leak under the basin');
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_start_clean(org_a, r101, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H14 cleaning started in an out-of-order room'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_service(org_a, r101, 'in_service', null);
  reset role;
  select * into st from public.hk_room_status where room_id = r101;
  if st.service <> 'in_service' or st.cleanliness <> 'dirty' then
    raise exception 'HOUSEKEEPING TEST FAILED: H14 back in service %', row_to_json(st);
  end if;
  npass := npass + 1;

  -- H15 History is append-only and every change is in it; archived rooms leave the board but
  -- keep their history; archived room types take no new rooms
  if has_table_privilege('authenticated', 'public.hk_room_events', 'update,delete') then
    raise exception 'HOUSEKEEPING TEST FAILED: H15 events can be changed';
  end if;
  select count(*) into n from public.hk_room_events where room_id = r101;
  -- created, clean_started, clean_finished, inspection_started, inspected, occupancy x2, service x2
  if n < 9 then raise exception 'HOUSEKEEPING TEST FAILED: H15 room 101 history has % events', n; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_room_archived(org_a, r103, true);
  ok := false;
  begin perform public.hk_start_clean(org_a, r103, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H15 cleaning an archived room'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.hk_set_room_type_archived(org_a, rt_twin, true);
  ok := false;
  begin perform public.hk_save_room(org_a, null, loc, rt_twin, '201', null, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H15 room added to an archived type'; end if;
  if (select count(*) from public.hk_room_events where room_id = r103) < 3 then
    raise exception 'HOUSEKEEPING TEST FAILED: H15 archived room lost its history';
  end if;
  npass := npass + 1;

  -- H16 An attendant cannot finish a room assigned to someone else by completing its cleaning
  -- checklist on the checklists screen; the assigned attendant can
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  r105 := public.hk_save_room(org_a, null, loc, rt_dbl, '105', 'First', 'East', hk);
  r106 := public.hk_save_room(org_a, null, loc, rt_dbl, '106', 'First', 'East', hk);
  r107 := public.hk_save_room(org_a, null, loc, rt_dbl, '107', 'First', 'East', hk);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  perform public.hk_assign(org_a, array[r105], ma);
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  run := public.hk_start_clean(org_a, r105, gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  select gen_random_uuid(), org_a, run, i, true, now() from unnest(array[item1, item2]) i;
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run;
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok or (select status from public.checklist_runs where id = run) <> 'in_progress'
     or (select cleanliness from public.hk_room_status where room_id = r105) <> 'in_progress' then
    raise exception 'HOUSEKEEPING TEST FAILED: H16 attendant finished a room assigned to someone else through its checklist';
  end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.checklist_runs set status = 'completed' where id = run;
  reset role;
  if (select cleanliness from public.hk_room_status where room_id = r105) <> 'clean' then
    raise exception 'HOUSEKEEPING TEST FAILED: H16 assigned attendant could not finish through the checklist';
  end if;
  npass := npass + 1;

  -- H17 When the room type has an inspection checklist, a room passes only through it: no pass
  -- without the checklist, and a retired checklist stops inspections instead of skipping them
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_inspect(org_a, r105, true, null, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok or (select cleanliness from public.hk_room_status where room_id = r105) <> 'clean' then
    raise exception 'HOUSEKEEPING TEST FAILED: H17 room passed without its inspection checklist';
  end if;
  update public.checklist_templates set archived_at = now() where id = itpl;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_start_inspection(org_a, r105, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.hk_inspect(org_a, r105, true, null, gen_random_uuid());
    exception when sqlstate 'P0001' then ok := true; end;
  end if;
  reset role;
  update public.checklist_templates set archived_at = null where id = itpl;
  if not ok or (select cleanliness from public.hk_room_status where room_id = r105) <> 'clean' then
    raise exception 'HOUSEKEEPING TEST FAILED: H17 retired inspection checklist skipped';
  end if;
  npass := npass + 1;

  -- H18 After a failed inspection its checklist run no longer counts: nobody can complete it
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  run2 := public.hk_start_inspection(org_a, r105, gen_random_uuid());
  perform public.hk_inspect(org_a, r105, false, 'Hair in the sink', gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run2, iitem, true, now());
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run2;
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H18 attendant completed a failed inspection run'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run2;
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok or (select status from public.checklist_runs where id = run2) <> 'in_progress'
     or (select cleanliness from public.hk_room_status where room_id = r105) <> 'dirty' then
    raise exception 'HOUSEKEEPING TEST FAILED: H18 failed inspection run completed';
  end if;
  npass := npass + 1;

  -- H19 "Departed" and "back in service" leave no run that still counts
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  run := public.hk_start_clean(org_a, r106, gen_random_uuid());
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  select gen_random_uuid(), org_a, run, i, true, now() from unnest(array[item1, item2]) i;
  perform public.hk_finish_clean(org_a, r106, gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  run2 := public.hk_start_inspection(org_a, r106, gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_occupancy(org_a, r106, 'departed');
  reset role;
  select * into st from public.hk_room_status where room_id = r106;
  if st.cleanliness <> 'dirty' or st.current_run_id is not null or st.current_run_kind is not null then
    raise exception 'HOUSEKEEPING TEST FAILED: H19 departed room kept its inspection run %', row_to_json(st);
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  values (gen_random_uuid(), org_a, run2, iitem, true, now());
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run2;
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok or (select cleanliness from public.hk_room_status where room_id = r106) <> 'dirty' then
    raise exception 'HOUSEKEEPING TEST FAILED: H19 inspection run completed after departure';
  end if;
  -- Out of order mid-clean: the clean cannot be finished; back in service the old run is void
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  run3 := public.hk_start_clean(org_a, r106, gen_random_uuid());
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  select gen_random_uuid(), org_a, run3, i, true, now() from unnest(array[item1, item2]) i;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_service(org_a, r106, 'out_of_order', 'Broken window');
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_finish_clean(org_a, r106, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if ok then
    ok := false;
    begin update public.checklist_runs set status = 'completed' where id = run3;
    exception when sqlstate 'P0001' then ok := true; end;
  end if;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H19 clean finished in an out-of-order room'; end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_service(org_a, r106, 'in_service', null);
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  ok := false;
  begin update public.checklist_runs set status = 'completed' where id = run3;
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok or (select status from public.checklist_runs where id = run3) <> 'in_progress'
     or (select cleanliness from public.hk_room_status where room_id = r106) <> 'dirty' then
    raise exception 'HOUSEKEEPING TEST FAILED: H19 run from before the room went out of order completed';
  end if;
  npass := npass + 1;

  -- H20 An out-of-order room is not inspected or sent back
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  run := public.hk_start_clean(org_a, r107, gen_random_uuid());
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  select gen_random_uuid(), org_a, run, i, true, now() from unnest(array[item1, item2]) i;
  perform public.hk_finish_clean(org_a, r107, gen_random_uuid());
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  perform public.hk_set_service(org_a, r107, 'out_of_order', 'Smell of smoke');
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_start_inspection(org_a, r107, gen_random_uuid());
  exception when sqlstate 'P0001' then ok := true; end;
  if ok then
    ok := false;
    begin perform public.hk_inspect(org_a, r107, false, 'Smells', gen_random_uuid());
    exception when sqlstate 'P0001' then ok := true; end;
  end if;
  reset role;
  if not ok or (select cleanliness from public.hk_room_status where room_id = r107) <> 'clean' then
    raise exception 'HOUSEKEEPING TEST FAILED: H20 out-of-order room inspected';
  end if;
  npass := npass + 1;

  -- H21 A device id belongs to one room: a retry returns the same run; another room is refused
  cid := gen_random_uuid();
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  run := public.hk_start_clean(org_a, r105, cid);
  run2 := public.hk_start_clean(org_a, r105, cid);
  ok := false;
  begin perform public.hk_start_clean(org_a, r_lobby, cid);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if run is null or run2 is distinct from run then
    raise exception 'HOUSEKEEPING TEST FAILED: H21 retry returned another run';
  end if;
  if not ok or (select cleanliness from public.hk_room_status where room_id = r_lobby) <> 'dirty' then
    raise exception 'HOUSEKEEPING TEST FAILED: H21 device id reused for another room';
  end if;
  npass := npass + 1;

  -- H22 Module switched off: nothing visible and every function refuses; assignees list is
  -- only for inspectors; an open room checklist can still be completed
  select current_run_id into run3 from public.hk_room_status where room_id = r102;   -- ua2's clean (H10)
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.hk_assignees(org_a, loc) a where a.membership_id in (ma, ma2);
  if n <> 2 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H22 assignees (%)', n; end if;
  if exists (select 1 from public.hk_assignees(org_a, loc) a where a.membership_id = mf) then
    reset role; raise exception 'HOUSEKEEPING TEST FAILED: H22 front office offered as an assignee';
  end if;
  reset role;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select count(*) into n from public.hk_assignees(org_a, loc);
  reset role;
  if n <> 0 then raise exception 'HOUSEKEEPING TEST FAILED: H22 attendant listed assignees'; end if;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'housekeeping';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.hk_rooms;
  select n + count(*) into n from public.hk_room_status;
  select n + count(*) into n from public.hk_room_events;
  select n + count(*) into n from public.hk_room_types;
  select n + count(*) into n from public.hk_settings;
  select n + count(*) into n from public.hk_board(org_a, loc);
  if n <> 0 then reset role; raise exception 'HOUSEKEEPING TEST FAILED: H22 % rows visible with the module off', n; end if;
  ok := false;
  begin perform public.hk_start_clean(org_a, r102, gen_random_uuid());
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING TEST FAILED: H22 function ran with the module off'; end if;
  perform set_config('request.jwt.claims', c_a2, true);
  set local role authenticated;
  insert into public.checklist_responses (client_id, organisation_id, run_id, item_id, value_bool, responded_at)
  select gen_random_uuid(), org_a, run3, i, true, now() from unnest(array[item1, item2]) i;
  update public.checklist_runs set status = 'completed' where id = run3;
  reset role;
  if run3 is null or (select status from public.checklist_runs where id = run3) <> 'completed'
     or (select cleanliness from public.hk_room_status where room_id = r102) <> 'in_progress' then
    raise exception 'HOUSEKEEPING TEST FAILED: H22 open room checklist stranded with the module off';
  end if;
  npass := npass + 1;

  raise exception 'HOUSEKEEPING TESTS PASSED (%/22)', npass;
end;
$t$;
