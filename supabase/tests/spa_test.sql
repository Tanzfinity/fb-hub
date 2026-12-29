-- Taventra Hub · Spa & Wellness v0 tests (16/12/2026): the module and its permissions, the
-- set-up tables (settings, rooms, treatments, who does which treatment, consent and
-- consultation form versions), role limits, anon has nothing, nobody writes the tables
-- directly, isolation between organisations.
-- Task 2 (S5–S12): booking, clash, shift and leave checks, status history, imported
-- overlaps, a removed therapist, the consent record and department scope.
-- Task 4 (I1–I4): the booking-system import, its allow-list, unknown codes and local assignment.
-- Task 6 (A1–A4): Action Centre kinds, the 15-minute alert window, the module switch and
-- report downloads.
-- S21: who does which treatment is saved for one property at a time.
-- Plan: docs/superpowers/plans/2026-12-15-spa-wellness-v0.md.
-- Self-rolling-back. success → "SPA TESTS PASSED (21/21)". Development database only.
do $t$
declare
  -- uo: owner; um: manager; ut: team member in Spa (therapist); uk: team member in Kitchen;
  -- ub: owner of another business
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  uk uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; dep_spa uuid; dep_kit uuid;
  mm uuid; mt uuid; mk uuid;
  room1 uuid; room2 uuid; tr1 uuid; tr2 uuid; tr3 uuid; f1 uuid; f2 uuid;
  ux uuid := gen_random_uuid(); mx uuid; a1 uuid; a2 uuid; a3 uuid; i1 uuid; i2 uuid; fut uuid; past uuid;
  c_t text; c_k text; conn uuid; j jsonb; r1 jsonb; r2 jsonb; i4 uuid;
  n int; ok boolean; npass int := 0; s text; v_state text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  c_t := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spa-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, uk, ub, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Spa Org A', 'spa-a-' || sfx, '{hotel}', 'Spa Hotel A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa Org B', 'spa-b-' || sfx, '{hotel}', 'Spa Hotel B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.locations (organisation_id, name) values (org_a, 'Spa Hotel A Lodge') returning id into loc2;
  -- Module plans: grant every available module (fixture only), then switch Spa on.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'spa' from unnest(array[org_a, org_b]) o on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Spa', 'other') returning id into dep_spa;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into dep_kit;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (ut, 'team_member'), (uk, 'team_member'), (ux, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mx from public.memberships where organisation_id = org_a and user_id = ux;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mt, loc, dep_spa), (org_a, mk, loc, dep_kit), (org_a, mx, loc, dep_spa);

  -- S1 The module and its four keys; default grants; spa.consult goes to nobody
  if not exists (select 1 from public.modules where key = 'spa' and status = 'available' and department_scoped) then
    raise exception 'SPA TEST FAILED: S1 module missing';
  end if;
  select count(*) into n from public.permissions where module_key = 'spa'
    and key in ('spa.view', 'spa.book', 'spa.manage', 'spa.consult');
  if n <> 4 then raise exception 'SPA TEST FAILED: S1 permissions (%)', n; end if;
  if exists (select 1 from public.role_template_permissions where permission_key = 'spa.consult')
     or exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                where rp.permission_key = 'spa.consult' and r.organisation_id in (org_a, org_b)) then
    raise exception 'SPA TEST FAILED: S1 spa.consult granted by default';
  end if;
  if exists (select c.role_key from public.role_template_permissions c where c.permission_key = 'checklists.complete'
             except select x.role_key from public.role_template_permissions x where x.permission_key = 'spa.view')
     or exists (select c.role_key from public.role_template_permissions c where c.permission_key = 'checklists.complete'
             except select x.role_key from public.role_template_permissions x where x.permission_key = 'spa.book') then
    raise exception 'SPA TEST FAILED: S1 view/book not with checklists.complete';
  end if;
  select string_agg(r, ',' order by r) into s
  from (select role_key r from public.role_template_permissions where permission_key = 'spa.manage') q;
  if s is distinct from 'admin,general_manager,owner' then
    raise exception 'SPA TEST FAILED: S1 spa.manage templates %', s;
  end if;
  select string_agg(x.u::text || ':' || x.p, ',') into s
  from (values (uo, 'spa.manage', true), (um, 'spa.book', true), (um, 'spa.manage', false),
               (ut, 'spa.view', true), (ut, 'spa.book', true), (ut, 'spa.consult', false)) x(u, p, expected)
  where x.expected <> exists (select 1 from public.memberships m
                              join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = x.p
                              where m.organisation_id = org_a and m.user_id = x.u);
  if s is not null then raise exception 'SPA TEST FAILED: S1 role permissions %', s; end if;
  npass := npass + 1;

  -- S2 Set-up: manage saves; book-only is refused; treatment codes unique per property
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.spa_save_settings(org_a, loc, dep_spa, 10);
  room1 := public.spa_save_room(org_a, null, loc, 'Treatment room 1', 'treatment', false);
  tr1 := public.spa_save_treatment(org_a, null, loc, 'Swedish massage', 60, true, 'MASS60', false);
  perform public.spa_set_therapist_treatments(org_a, mt, array[tr1]);
  select count(*) into n from public.spa_therapist_treatments where membership_id = mt and treatment_id = tr1;
  if n <> 1 or room1 is null or tr1 is null then raise exception 'SPA TEST FAILED: S2 set-up not saved'; end if;
  ok := false;
  begin
    perform public.spa_save_treatment(org_a, null, loc, 'Deep tissue', 60, true, 'MASS60', false);
  exception when unique_violation then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S2 duplicate code accepted'; end if;
  tr2 := public.spa_save_treatment(org_a, null, loc2, 'Swedish massage', 60, true, 'MASS60', false);
  if tr2 is null then raise exception 'SPA TEST FAILED: S2 code at another property refused'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_save_room(org_a, null, loc, 'Nail bar', 'nail_bar', false);
  exception when insufficient_privilege then
    get stacked diagnostics s = message_text;
    ok := s = 'You cannot change the spa set-up.';
  end;
  if not ok then raise exception 'SPA TEST FAILED: S2 book-only member changed the set-up'; end if;
  reset role;
  npass := npass + 1;

  -- S3 Form versions: numbered, immutable, consultation questions validated
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  f1 := public.spa_publish_consent_form(org_a, loc, 'Treatment consent', 'I agree to the treatment.');
  f2 := public.spa_publish_consent_form(org_a, loc, 'Treatment consent', 'I agree to the treatment as described.');
  select string_agg(version::text, ',' order by version) into s from public.spa_consent_form_versions where location_id = loc;
  if s is distinct from '1,2' then raise exception 'SPA TEST FAILED: S3 versions %', s; end if;
  ok := false;
  begin
    update public.spa_consent_form_versions set body = 'changed' where id = f1;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S3 published form changed'; end if;
  ok := false;
  begin
    perform public.spa_publish_consult_form(org_a, loc, '[{"id":"q1","text":"Pregnant?","type":"maybe"}]'::jsonb);
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S3 bad question type accepted'; end if;
  ok := false;
  begin
    perform public.spa_publish_consult_form(org_a, loc, '{"id":"q1"}'::jsonb);
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S3 non-array questions accepted'; end if;
  perform public.spa_publish_consult_form(org_a, loc,
    '[{"id":"q1","text":"Are you pregnant?","type":"yes_no"},{"id":"q2","text":"Any allergies?","type":"text"}]'::jsonb);
  select count(*) into n from public.spa_consult_form_versions where location_id = loc and version = 1;
  if n <> 1 then raise exception 'SPA TEST FAILED: S3 consultation form not published'; end if;
  reset role;
  npass := npass + 1;

  -- S4 Isolation, anon has nothing, no direct writes
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.spa_rooms where organisation_id = org_a)
       + (select count(*) from public.spa_treatments where organisation_id = org_a)
       + (select count(*) from public.spa_consent_form_versions where organisation_id = org_a)
       + (select count(*) from public.spa_consult_form_versions where organisation_id = org_a)
       + (select count(*) from public.spa_settings where organisation_id = org_a)
       + (select count(*) from public.spa_therapist_treatments where organisation_id = org_a) into n;
  if n <> 0 then raise exception 'SPA TEST FAILED: S4 other business sees % rows', n; end if;
  ok := false;
  begin
    perform public.spa_save_room(org_a, null, loc, 'Sneaky room', 'other', false);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S4 other business changed the set-up'; end if;
  reset role;
  foreach s in array array['public.spa_settings', 'public.spa_rooms', 'public.spa_treatments',
                           'public.spa_therapist_treatments', 'public.spa_consent_form_versions',
                           'public.spa_consult_form_versions'] loop
    if has_table_privilege('anon', s, 'select,insert,update,delete') then
      raise exception 'SPA TEST FAILED: S4 anon has access to %', s;
    end if;
    if has_table_privilege('authenticated', s, 'insert') or has_table_privilege('authenticated', s, 'update')
       or has_table_privilege('authenticated', s, 'delete') then
      raise exception 'SPA TEST FAILED: S4 direct write on %', s;
    end if;
  end loop;
  select string_agg(p.proname, ',') into s from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname like 'spa\_%'
    and p.proname not like 'spa\_public\_%'  -- the website booking functions, listed one by one in catalogue_test
    and has_function_privilege('anon', p.oid, 'execute');
  if s is not null then raise exception 'SPA TEST FAILED: S4 anon can run %', s; end if;
  npass := npass + 1;

  -- Set-up for the diary: a second room, a treatment without consultation, the therapist's
  -- published shift on Monday 03/06/2030 (09:00–17:00 London), approved leave on Tuesday,
  -- a draft shift on Wednesday.
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  room2 := public.spa_save_room(org_a, null, loc, 'Treatment room 2', 'treatment', false);
  tr3 := public.spa_save_treatment(org_a, null, loc, 'Manicure', 30, false, null, false);
  perform public.spa_set_therapist_treatments(org_a, mt, array[tr1, tr3]);
  perform public.spa_set_therapist_treatments(org_a, mx, array[tr1]);
  reset role;
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status)
  values (org_a, loc, dep_spa, mt, '2030-06-03 09:00+01', '2030-06-03 17:00+01', 'published'),
         (org_a, loc, dep_spa, mt, '2030-06-05 09:00+01', '2030-06-05 17:00+01', 'draft');
  -- new shifts are always drafts; publish Monday's as the rota suites do
  update public.shifts set status = 'published' where membership_id = mt and starts_at = '2030-06-03 09:00+01';
  if not exists (select 1 from public.shifts where membership_id = mt and status = 'published') then
    raise exception 'SPA TEST FAILED: fixture shift is not published';
  end if;
  insert into public.leave_types (organisation_id, name, needs_approval) values (org_a, 'Spa test leave', false)
  returning id into tr2;
  perform set_config('request.jwt.claims', c_t, true);  -- the therapist's own request
  insert into public.leave_requests (organisation_id, membership_id, leave_type_id, starts_on, ends_on, status)
  values (org_a, mt, tr2, '2030-06-04', '2030-06-04', 'approved');
  if not exists (select 1 from public.leave_requests where membership_id = mt and status = 'approved') then
    raise exception 'SPA TEST FAILED: fixture leave is not approved';
  end if;

  -- S5 A spa team member books; the end time comes from the treatment; one created event
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  a1 := public.spa_book(org_a, loc, tr1, mt, room1, '2030-06-03 10:00+01', 'Jane Guest', '214');
  reset role;
  if (select ends_at from public.spa_appointments where id = a1) <> '2030-06-03 11:00+01'::timestamptz
     or (select department_id from public.spa_appointments where id = a1) is distinct from dep_spa then
    raise exception 'SPA TEST FAILED: S5 end time or department wrong';
  end if;
  select count(*) into n from public.spa_appointment_events where appointment_id = a1 and kind = 'created';
  if n <> 1 then raise exception 'SPA TEST FAILED: S5 created events %', n; end if;
  npass := npass + 1;

  -- S6 Manual clashes are refused; back-to-back is fine
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_book(org_a, loc, tr1, mx, room1, '2030-06-03 10:30+01', 'Room clash', null);
  exception when exclusion_violation then
    get stacked diagnostics s = message_text; ok := s = 'That clashes with another booking.';
  end;
  if not ok then raise exception 'SPA TEST FAILED: S6 room clash accepted'; end if;
  ok := false;
  begin
    perform public.spa_book(org_a, loc, tr3, mt, room2, '2030-06-03 10:30+01', 'Therapist clash', null);
  exception when exclusion_violation then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S6 therapist clash accepted'; end if;
  a2 := public.spa_book(org_a, loc, tr1, mt, room1, '2030-06-03 11:00+01', 'Back to back', null);
  reset role;
  npass := npass + 1;

  -- S7 Outside a published shift, or on approved leave, is refused; a draft shift does not count
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_book(org_a, loc, tr1, mt, room2, '2030-06-03 18:00+01', 'Late', null);
  exception when invalid_parameter_value then
    get stacked diagnostics s = message_text; ok := s = 'Outside their shift.';
  end;
  if not ok then raise exception 'SPA TEST FAILED: S7 outside shift accepted'; end if;
  ok := false;
  begin
    perform public.spa_book(org_a, loc, tr1, mt, room2, '2030-06-04 10:00+01', 'On leave', null);
  exception when invalid_parameter_value then
    get stacked diagnostics s = message_text; ok := s = 'They are on leave that day.';
  end;
  if not ok then raise exception 'SPA TEST FAILED: S7 leave day accepted'; end if;
  a3 := public.spa_book(org_a, loc, tr1, mt, room2, '2030-06-05 18:00+01', 'Draft shift day', null);
  reset role;
  npass := npass + 1;

  -- S8 Status changes are recorded; finished appointments stay finished; a cancelled slot frees up
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  perform public.spa_set_status(org_a, a1, 'checked_in');
  perform public.spa_set_status(org_a, a1, 'completed');
  ok := false;
  begin
    perform public.spa_set_status(org_a, a1, 'booked');
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S8 completed appointment reopened'; end if;
  perform public.spa_set_status(org_a, a2, 'cancelled');
  perform public.spa_book(org_a, loc, tr1, mt, room1, '2030-06-03 11:00+01', 'Into the freed slot', null);
  reset role;
  select count(*) into n from public.spa_appointment_events where appointment_id = a1 and kind = 'status';
  if n <> 2 then raise exception 'SPA TEST FAILED: S8 status events %', n; end if;
  npass := npass + 1;

  -- S9 Imported overlaps are stored and marked; cancelling one clears the other
  i1 := private.spa_store_appointment(org_a, loc, tr1, null, room1, '2030-06-03 14:00+01', '2030-06-03 15:00+01',
                                      null, null, 'integration', null);
  i2 := private.spa_store_appointment(org_a, loc, tr1, null, room1, '2030-06-03 14:30+01', '2030-06-03 15:30+01',
                                      null, null, 'integration', null);
  if not (select bool_and(clash) from public.spa_appointments where id in (i1, i2)) then
    raise exception 'SPA TEST FAILED: S9 imported overlap not marked';
  end if;
  perform private.spa_apply_status(i1, 'cancelled', null);
  if (select clash from public.spa_appointments where id = i2) then
    raise exception 'SPA TEST FAILED: S9 clash not cleared';
  end if;
  npass := npass + 1;

  -- S10 A removed therapist: future bookings lose the therapist and are marked; the past stays
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  fut := public.spa_book(org_a, loc, tr1, mx, room2, '2030-06-06 10:00+01', 'Future guest', null);
  -- booked ahead, then dated back: a booking cannot be made in the past (spa_past_times_test)
  past := public.spa_book(org_a, loc, tr1, mx, room2, '2030-06-07 10:00+01', 'Past guest', null);
  reset role;
  update public.spa_appointments set starts_at = '2020-06-06 10:00+01', ends_at = '2020-06-06 11:00+01' where id = past;
  delete from public.memberships where id = mx;
  if (select therapist_id is not null or not clash from public.spa_appointments where id = fut) then
    raise exception 'SPA TEST FAILED: S10 future booking not marked';
  end if;
  if (select clash from public.spa_appointments where id = past)
     or not exists (select 1 from public.spa_appointment_events where appointment_id = past) then
    raise exception 'SPA TEST FAILED: S10 past booking changed';
  end if;
  npass := npass + 1;

  -- S11 Consent against the latest form version; append-only; consultation status only
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  perform public.spa_record_consent(org_a, a3, true);
  perform public.spa_record_consent(org_a, a3, false);
  if (select string_agg(given::text || ':' || (form_version_id = f2)::text, ',' order by recorded_at, given desc)
      from public.spa_consents where appointment_id = a3) is distinct from 'true:true,false:true' then
    raise exception 'SPA TEST FAILED: S11 consent rows';
  end if;
  ok := false;
  begin
    update public.spa_consents set given = true where appointment_id = a3;
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S11 consent changed directly'; end if;
  if public.spa_consult_status(org_a, a3) <> 'not_started' then
    raise exception 'SPA TEST FAILED: S11 status for a consultation treatment';
  end if;
  a2 := public.spa_book(org_a, loc, tr3, mt, room1, '2030-06-03 16:00+01', 'Manicure guest', null);
  if public.spa_consult_status(org_a, a2) <> 'not_needed' then
    raise exception 'SPA TEST FAILED: S11 status for a treatment without consultation';
  end if;
  reset role;
  npass := npass + 1;

  -- S12 Department scope and isolation for the diary
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.spa_appointments;
  reset role;
  if n <> 0 then raise exception 'SPA TEST FAILED: S12 kitchen member sees % appointments', n; end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  select count(*) into n from public.spa_appointments where organisation_id = org_a;
  reset role;
  if n = 0 then raise exception 'SPA TEST FAILED: S12 spa member sees nothing'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select (select count(*) from public.spa_appointments where organisation_id = org_a)
       + (select count(*) from public.spa_appointment_events where organisation_id = org_a)
       + (select count(*) from public.spa_consents where organisation_id = org_a) into n;
  ok := false;
  begin
    perform public.spa_set_status(org_a, a3, 'cancelled');
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if n <> 0 or not ok then raise exception 'SPA TEST FAILED: S12 other business reaches the diary'; end if;
  foreach s in array array['public.spa_appointments', 'public.spa_appointment_events', 'public.spa_consents'] loop
    if has_table_privilege('anon', s, 'select') or has_table_privilege('authenticated', s, 'insert')
       or has_table_privilege('authenticated', s, 'update') or has_table_privilege('authenticated', s, 'delete') then
      raise exception 'SPA TEST FAILED: S12 grants on %', s;
    end if;
  end loop;
  npass := npass + 1;

  -- I1 Import two bookings: stored as integration bookings with refs; a second run changes nothing
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (org_a, loc, 'mock_spa_booking', 'spa_booking', 'active') returning id into conn;
  r1 := '{"externalId": "EXT-1", "date": "2030-06-10", "start": "10:00", "minutes": 60,
          "treatmentCode": "mass60", "status": "booked", "roomRef": "treatment room 1"}';
  r2 := '{"externalId": "EXT-2", "date": "2030-06-10", "start": "12:00", "minutes": 60,
          "treatmentCode": "MASS60", "status": "booked"}';
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_import(org_a, conn, loc, jsonb_build_array(r1, r2));
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'SPA TEST FAILED: I1 import without spa.manage'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_import(org_a, conn, loc, jsonb_build_array(r1, r2));
  if (j ->> 'created')::int <> 2 then raise exception 'SPA TEST FAILED: I1 first run %', j; end if;
  j := public.spa_import(org_a, conn, loc, jsonb_build_array(r1, r2));
  if (j ->> 'created')::int <> 0 or (j ->> 'updated')::int <> 0 then
    raise exception 'SPA TEST FAILED: I1 second run %', j;
  end if;
  reset role;
  select count(*) into n from public.integration_external_refs x
  join public.spa_appointments a on a.id = x.entity_id
  where x.connection_id = conn and x.entity_type = 'spa_appointment' and x.external_type = 'spa_booking'
    and a.source = 'integration' and a.connection_id = conn and a.treatment_id = tr1
    and a.starts_at in ('2030-06-10 10:00+01', '2030-06-10 12:00+01');
  if n <> 2 then raise exception 'SPA TEST FAILED: I1 stored rows %', n; end if;
  if not exists (select 1 from public.integration_external_refs x join public.spa_appointments a on a.id = x.entity_id
                 where x.connection_id = conn and x.external_id = 'EXT-1' and a.room_id = room1 and a.therapist_id is null) then
    raise exception 'SPA TEST FAILED: I1 room reference not mapped';
  end if;
  npass := npass + 1;

  -- I2 A status change from the booking system updates the booking and logs it
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_import(org_a, conn, loc, jsonb_build_array(r2 || '{"status": "cancelled"}'));
  reset role;
  if (j ->> 'updated')::int <> 1 or not exists (
       select 1 from public.integration_external_refs x join public.spa_appointments a on a.id = x.entity_id
       join public.spa_appointment_events e on e.appointment_id = a.id and e.kind = 'status' and e.to_value = 'cancelled'
       where x.connection_id = conn and x.external_id = 'EXT-2' and a.status = 'cancelled') then
    raise exception 'SPA TEST FAILED: I2 status change %', j;
  end if;
  npass := npass + 1;

  -- I3 The allow-list: extra fields from the provider are never stored anywhere
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_import(org_a, conn, loc, jsonb_build_array(
    '{"externalId": "EXT-3", "date": "2030-06-10", "start": "15:00", "minutes": 30, "treatmentCode": "MASS60",
      "status": "booked", "notes": "XX-HEALTH-XX pregnant", "health": "XX-HEALTH-XX", "email": "XX-HEALTH-XX@example.test"}'::jsonb));
  reset role;
  if (j ->> 'created')::int <> 1 then raise exception 'SPA TEST FAILED: I3 row with extra fields refused %', j; end if;
  if exists (select 1 from public.spa_appointments a where a.organisation_id = org_a and a::text like '%XX-HEALTH-XX%')
     or exists (select 1 from public.spa_appointment_events e where e.organisation_id = org_a and e::text like '%XX-HEALTH-XX%')
     or exists (select 1 from public.integration_external_refs x where x.organisation_id = org_a and x::text like '%XX-HEALTH-XX%')
     or exists (select 1 from public.business_events e where e.organisation_id = org_a and e::text like '%XX-HEALTH-XX%') then
    raise exception 'SPA TEST FAILED: I3 extra field stored';
  end if;
  npass := npass + 1;

  -- I4 An unknown code imports flagged; imported bookings are not moved here; a missing room is filled once
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  j := public.spa_import(org_a, conn, loc, jsonb_build_array(
    '{"externalId": "EXT-4", "date": "2030-06-11", "start": "09:00", "minutes": 45, "treatmentCode": "ZZZ", "status": "booked"}'::jsonb));
  reset role;
  select x.entity_id into i4 from public.integration_external_refs x where x.connection_id = conn and x.external_id = 'EXT-4';
  if (j ->> 'unmapped')::int <> 1 or not exists (select 1 from public.spa_appointments
       where id = i4 and unmapped_code = 'ZZZ' and treatment_id is null and room_id is null) then
    raise exception 'SPA TEST FAILED: I4 unknown code %', j;
  end if;
  perform set_config('request.jwt.claims', c_t, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_move(org_a, i4, mt, room1, '2030-06-11 10:00+01');
  exception when object_not_in_prerequisite_state then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: I4 imported booking moved'; end if;
  perform public.spa_assign_import(org_a, i4, null, room1);
  ok := false;
  begin
    perform public.spa_assign_import(org_a, i4, null, room2);
  exception when object_not_in_prerequisite_state then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: I4 assigned room overwritten'; end if;
  ok := false;
  begin
    perform public.spa_assign_import(org_a, a3, null, room2);
  exception when object_not_in_prerequisite_state then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: I4 manual booking assigned through the import path'; end if;
  reset role;
  if not exists (select 1 from public.spa_appointments where id = i4 and room_id = room1)
     or not exists (select 1 from public.spa_appointment_events where appointment_id = i4 and kind = 'assigned') then
    raise exception 'SPA TEST FAILED: I4 room not assigned';
  end if;
  npass := npass + 1;

  -- A1 Alert window: consent missing is raised 15 minutes before the start, summer and winter
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id,
                                       room_id, starts_at, ends_at, guest_name, guest_stay_ref)
  values (org_a, loc, dep_spa, tr1, mt, room1, '2026-06-01 14:00+01', '2026-06-01 15:00+01', 'Alert Guest', '101')
  returning id into a1;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id,
                                       room_id, starts_at, ends_at, guest_name, guest_stay_ref)
  values (org_a, loc, dep_spa, tr1, mt, room1, '2026-12-01 14:00+00', '2026-12-01 15:00+00', 'Alert Guest', '101')
  returning id into a2;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if exists (select 1 from private.spa_attention(org_a, '2026-06-01 13:44+01') x
             where x.appointment_id = a1 and x.kind = 'spa_consent_missing')
     or not exists (select 1 from private.spa_attention(org_a, '2026-06-01 13:45+01') x
                    where x.appointment_id = a1 and x.kind = 'spa_consent_missing'
                      and x.location_id = loc and x.department_id = dep_spa)
     or exists (select 1 from private.spa_attention(org_a, '2026-12-01 13:44+00') x
                where x.appointment_id = a2 and x.kind = 'spa_consent_missing')
     or not exists (select 1 from private.spa_attention(org_a, '2026-12-01 13:45+00') x
                    where x.appointment_id = a2 and x.kind = 'spa_consent_missing') then
    raise exception 'SPA TEST FAILED: A1 alert window';
  end if;
  perform public.spa_record_consent(org_a, a1, true);
  if exists (select 1 from private.spa_attention(org_a, '2026-06-01 13:50+01') x
             where x.appointment_id = a1 and x.kind = 'spa_consent_missing') then
    raise exception 'SPA TEST FAILED: A1 consent given still listed';
  end if;
  perform public.spa_record_consent(org_a, a1, false);
  if not exists (select 1 from private.spa_attention(org_a, '2026-06-01 13:50+01') x
                 where x.appointment_id = a1 and x.kind = 'spa_consent_missing') then
    raise exception 'SPA TEST FAILED: A1 withdrawn consent not listed';
  end if;
  reset role;
  npass := npass + 1;

  -- A2 Undecided consultation, clash and unmapped code; completed and cancelled never listed;
  -- the item text holds no answer and no guest name
  update public.spa_settings set consult_enabled = true, consult_retention_months = 12, dpia_signed_off_at = now()
  where location_id = loc;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id,
                                       room_id, starts_at, ends_at, guest_name, guest_stay_ref, clash)
  values (org_a, loc, dep_spa, tr1, mt, room1, '2026-07-01 10:00+01', '2026-07-01 11:00+01', 'Alert Guest', '101', true)
  returning id into a3;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id,
                                       room_id, starts_at, ends_at, guest_name, guest_stay_ref, clash, status)
  values (org_a, loc, dep_spa, tr1, mt, room1, '2026-07-01 10:00+01', '2026-07-01 11:00+01', 'Alert Guest', '101', true, 'completed'),
         (org_a, loc, dep_spa, tr1, mt, room1, '2026-07-01 10:00+01', '2026-07-01 11:00+01', 'Alert Guest', '101', true, 'cancelled');
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select string_agg(x.kind, ',' order by x.kind) into s
  from private.spa_attention(org_a, '2026-07-01 09:50+01') x where x.appointment_id = a3;
  if s is distinct from 'spa_clash,spa_consent_missing,spa_consult_undecided' then
    raise exception 'SPA TEST FAILED: A2 kinds %', s;
  end if;
  if not exists (select 1 from private.spa_attention(org_a, '2026-07-01 09:50+01') x
                 where x.appointment_id = i4 and x.kind = 'spa_unmapped_code') then
    raise exception 'SPA TEST FAILED: A2 unmapped code not listed';
  end if;
  if exists (select 1 from private.spa_attention(org_a, '2026-07-01 09:50+01') x
             join public.spa_appointments a on a.id = x.appointment_id
             where a.status in ('completed', 'cancelled', 'no_show')) then
    raise exception 'SPA TEST FAILED: A2 closed appointment listed';
  end if;
  reset role;
  insert into public.spa_appointments (organisation_id, location_id, department_id, treatment_id, therapist_id,
                                       room_id, starts_at, ends_at, guest_name, guest_stay_ref)
  values (org_a, loc, dep_spa, tr1, mt, room1, now() + interval '5 minutes', now() + interval '65 minutes',
          'XX-GUEST-XX', '101')
  returning id into fut;
  insert into private.spa_consultations (appointment_id, organisation_id, form_version_id, answers_enc, purge_after)
  select fut, org_a, f.id, convert_to('XX-ANSWER-XX', 'utf8'), current_date + 30
  from public.spa_consult_form_versions f where f.location_id = loc order by f.version desc limit 1;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*), bool_or(i::text like '%XX-ANSWER-XX%' or i::text like '%XX-GUEST-XX%') into n, ok
  from private.action_items_for(org_a, array['spa_consult_undecided', 'spa_consent_missing']) i
  where i.ref_id = fut;
  reset role;
  if n <> 2 or ok then raise exception 'SPA TEST FAILED: A2 items % leak %', n, ok; end if;
  npass := npass + 1;

  -- A3 With the module off, no spa kinds are listed
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'spa';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if exists (select 1 from private.action_items_for(org_a, null) i where i.kind like 'spa\_%')
     or exists (select 1 from private.spa_attention(org_a, '2026-07-01 09:50+01')) then
    raise exception 'SPA TEST FAILED: A3 spa kinds with the module off';
  end if;
  reset role;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'spa';
  npass := npass + 1;

  -- A4 Report downloads are logged as "spa" for spa.manage only, with no detail beyond the period
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.log_export(org_a, 'spa', jsonb_build_object('format', 'csv', 'rows', 3, 'guest', 'XX-GUEST-XX'));
  reset role;
  if not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'export'
                 and changes ->> 'kind' = 'spa' and not (changes::text like '%XX-GUEST-XX%')) then
    raise exception 'SPA TEST FAILED: A4 spa download not logged';
  end if;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.log_export(org_a, 'spa', '{}'::jsonb);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'SPA TEST FAILED: A4 download logged without spa.manage'; end if;
  npass := npass + 1;

  -- S21 Who does what is saved for one property at a time: the person's treatments at another
  -- property stay, a treatment from another property is refused, no property and nothing ticked
  -- is refused (it used to clear every property), and it needs spa.manage at that property.
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  tr2 := public.spa_save_treatment(org_a, null, loc2, 'Lodge massage', 60, false, null, false);
  perform public.spa_set_therapist_treatments(org_a, mk, array[tr1], loc);
  perform public.spa_set_therapist_treatments(org_a, mk, array[tr2], loc2);
  select count(*) into n from public.spa_therapist_treatments where membership_id = mk and treatment_id in (tr1, tr2);
  if n <> 2 then raise exception 'SPA TEST FAILED: S21 saving at one property cleared another (%)', n; end if;
  perform public.spa_set_therapist_treatments(org_a, mk, '{}', loc);
  select count(*) into n from public.spa_therapist_treatments where membership_id = mk;
  if n <> 1 or not exists (select 1 from public.spa_therapist_treatments where membership_id = mk and treatment_id = tr2) then
    raise exception 'SPA TEST FAILED: S21 clearing one property (%)', n;
  end if;
  -- no property given: only the properties of the treatments sent are touched
  perform public.spa_set_therapist_treatments(org_a, mk, array[tr1]);
  select count(*) into n from public.spa_therapist_treatments where membership_id = mk;
  if n <> 2 then raise exception 'SPA TEST FAILED: S21 no property given cleared another (%)', n; end if;
  ok := false;
  begin
    perform public.spa_set_therapist_treatments(org_a, mk, '{}');
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S21 nothing ticked and no property accepted'; end if;
  ok := false;
  begin
    perform public.spa_set_therapist_treatments(org_a, mk, array[tr1, tr2], loc);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S21 a treatment from another property accepted'; end if;
  ok := false;
  begin
    perform public.spa_set_therapist_treatments(org_a, mk, '{}', loc_b);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'SPA TEST FAILED: S21 another business''s property accepted'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_set_therapist_treatments(org_a, mk, '{}', loc2);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'SPA TEST FAILED: S21 saved without spa.manage'; end if;
  select count(*) into n from public.spa_therapist_treatments where membership_id = mk;
  if n <> 2 then raise exception 'SPA TEST FAILED: S21 a refused save changed something (%)', n; end if;
  npass := npass + 1;

  raise exception 'SPA TESTS PASSED (%/21)', npass;
end
$t$;
