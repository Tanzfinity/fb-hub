-- Taventra Hub · Spa & Wellness v0: the protected consultation store (16/12/2026).
-- spa.consult plus a two-step sign-in (aal2) at every call; the gate that keeps
-- consultations off until the business records its DPIA sign-off and retention; encrypted
-- answers; the access log; export, erase and the retention purge; the purge job.
-- Plan: docs/superpowers/plans/2026-12-15-spa-wellness-v0.md (Task 3: C1–C10).
-- Self-rolling-back. success → "SPA CONSULT TESTS PASSED (10/10)". Development database only.
do $t$
declare
  -- uo: owner; um: manager; ut: therapist (team member in Spa, given spa.consult);
  -- ub: owner of another business, ubt: their therapist with spa.consult
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid(); ubt uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; dep_spa uuid; mt uuid; mbt uuid;
  room1 uuid; tr1 uuid; a1 uuid; a2 uuid; a3 uuid; v_purge date;
  n int; n2 int; ok boolean; npass int := 0; s text; j jsonb; f text;
  c_o1 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_m2 text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_t1 text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t2 text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b1 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_bt2 text := json_build_object('sub', ubt, 'role', 'authenticated', 'aal', 'aal2')::text;
  answers constant jsonb := '{"q1": true, "q2": "XX-HEALTH-XX nut allergy"}';
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'spac-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, um, ut, ub, ubt]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Spa C Org A', 'spac-a-' || sfx, '{hotel}', 'Consult Hotel A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b1, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Spa C Org B', 'spac-b-' || sfx, '{hotel}', 'Consult Hotel B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'spa' from unnest(array[org_a, org_b]) o on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Spa', 'other') returning id into dep_spa;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_b, ubt, r.id from public.roles r where r.organisation_id = org_b and r.key = 'team_member';
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mbt from public.memberships where organisation_id = org_b and user_id = ubt;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, dep_spa from public.memberships m where m.organisation_id = org_a and m.user_id in (ut, um);
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_b, mbt, loc_b);
  -- The businesses tick spa.consult for their therapists (team members); nobody has it by default.
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select r.organisation_id, r.id, 'spa.consult' from public.roles r
  where r.organisation_id in (org_a, org_b) and r.key = 'team_member';

  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  perform public.spa_save_settings(org_a, loc, dep_spa, 10);
  room1 := public.spa_save_room(org_a, null, loc, 'Room 1', 'treatment', false);
  tr1 := public.spa_save_treatment(org_a, null, loc, 'Facial', 60, true, null, false);
  perform public.spa_set_therapist_treatments(org_a, mt, array[tr1]);
  perform public.spa_publish_consult_form(org_a, loc,
    '[{"id":"q1","text":"Are you pregnant?","type":"yes_no"},{"id":"q2","text":"Any allergies?","type":"text"}]'::jsonb);
  a1 := public.spa_book(org_a, loc, tr1, mt, room1, '2030-06-03 10:00+01', 'Guest One', '101');
  a2 := public.spa_book(org_a, loc, tr1, mt, room1, '2030-06-03 12:00+01', 'Guest Two', '102');
  a3 := public.spa_book(org_a, loc, tr1, mt, room1, '2030-06-03 14:00+01', 'Guest Three', '103');
  reset role;

  -- C4 The gate: off until the DPIA sign-off and retention are recorded (by spa.manage + aal2)
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_consult_enter(org_a, a1, answers);
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics s = message_text;
    ok := s = 'Consultations are switched off until the DPIA is signed off.';
  end;
  reset role;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C4 entry while switched off'; end if;
  perform set_config('request.jwt.claims', c_o1, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_set_consultations(org_a, loc, true, 24, true);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C4 switched on without two-step sign-in'; end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_set_consultations(org_a, loc, true, 24, false);
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C4 switched on without the DPIA sign-off'; end if;
  ok := false;
  begin
    perform public.spa_set_consultations(org_a, loc, true, null, true);
  exception when invalid_parameter_value then ok := true;
  end;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C4 switched on without retention'; end if;
  perform public.spa_set_consultations(org_a, loc, true, 24, true);
  reset role;
  if not (select consult_enabled and dpia_signed_off_by = uo from public.spa_settings where location_id = loc) then
    raise exception 'SPA CONSULT TEST FAILED: C4 not switched on';
  end if;
  npass := npass + 1;

  -- C1 With spa.consult and aal2: enter, open, decide; the log has each
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  perform public.spa_consult_enter(org_a, a1, answers);
  j := public.spa_consult_open(org_a, a1);
  if j -> 'answers' is distinct from answers or jsonb_array_length(j -> 'questions') <> 2 then
    raise exception 'SPA CONSULT TEST FAILED: C1 answers not returned';
  end if;
  perform public.spa_consult_decide(org_a, a1, 'go_ahead_with_changes', 'Avoid nut oils');
  j := public.spa_consult_open(org_a, a1);
  if j ->> 'decision' <> 'go_ahead_with_changes' or j ->> 'note' <> 'Avoid nut oils' then
    raise exception 'SPA CONSULT TEST FAILED: C1 decision not returned';
  end if;
  if public.spa_consult_status(org_a, a1) <> 'decided' then
    raise exception 'SPA CONSULT TEST FAILED: C1 status';
  end if;
  reset role;
  select string_agg(action, ',' order by id) into s from private.spa_access_log where appointment_id = a1;
  if s is distinct from 'entered,opened,decided,opened' then
    raise exception 'SPA CONSULT TEST FAILED: C1 log %', s;
  end if;
  npass := npass + 1;

  -- C2 The same therapist on a one-step session: every call refused, nothing logged
  select count(*) into n from private.spa_access_log;
  perform set_config('request.jwt.claims', c_t1, true);
  set local role authenticated;
  foreach f in array array['enter', 'open', 'decide', 'export', 'erase'] loop
    ok := false;
    begin
      case f
        when 'enter' then perform public.spa_consult_enter(org_a, a2, answers);
        when 'open' then perform public.spa_consult_open(org_a, a1);
        when 'decide' then perform public.spa_consult_decide(org_a, a1, 'go_ahead', null);
        when 'export' then perform public.spa_consult_export(org_a, a1);
        else perform public.spa_consult_erase(org_a, a1);
      end case;
    exception when insufficient_privilege then ok := true;
    end;
    if not ok then raise exception 'SPA CONSULT TEST FAILED: C2 % allowed at aal1', f; end if;
  end loop;
  reset role;
  if (select count(*) from private.spa_access_log) <> n then
    raise exception 'SPA CONSULT TEST FAILED: C2 refused calls were logged';
  end if;
  npass := npass + 1;

  -- C3 The Spa manager (spa.view, aal2) without spa.consult cannot open answers, but sees the stage
  perform set_config('request.jwt.claims', c_m2, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_consult_open(org_a, a1);
  exception when insufficient_privilege then ok := true;
  end;
  if public.spa_consult_status(org_a, a1) <> 'decided' then
    raise exception 'SPA CONSULT TEST FAILED: C3 status not visible to the manager';
  end if;
  reset role;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C3 manager opened answers'; end if;
  npass := npass + 1;

  -- C5 Stored encrypted; never in the history, the event log, the status or error text
  if exists (select 1 from private.spa_consultations
             where appointment_id = a1
               and (encode(answers_enc, 'escape') like '%XX-HEALTH-XX%' or encode(decision_note_enc, 'escape') like '%nut oils%')) then
    raise exception 'SPA CONSULT TEST FAILED: C5 answers stored in plain text';
  end if;
  if exists (select 1 from public.spa_appointment_events e
             where e.organisation_id = org_a and (e::text like '%XX-HEALTH-XX%' or e::text like '%nut oils%'))
     or exists (select 1 from public.business_events e
                where e.organisation_id = org_a and (e::text like '%XX-HEALTH-XX%' or e::text like '%nut oils%'))
     or exists (select 1 from private.spa_access_log l where l::text like '%XX-HEALTH-XX%') then
    raise exception 'SPA CONSULT TEST FAILED: C5 answers outside the store';
  end if;
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_consult_enter(org_a, a2, '{"q9": "XX-HEALTH-XX"}'::jsonb);
  exception when invalid_parameter_value then
    get stacked diagnostics s = message_text; ok := s not like '%XX-HEALTH-XX%';
  end;
  reset role;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C5 unknown question accepted or echoed'; end if;
  npass := npass + 1;

  -- C8 Retention: purge_after = entry date + retention months; the purge clears answers and logs it
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  perform public.spa_consult_enter(org_a, a3, answers);
  reset role;
  select purge_after into v_purge from private.spa_consultations where appointment_id = a3;
  if v_purge <> ((now() at time zone 'Europe/London')::date + interval '24 months')::date then
    raise exception 'SPA CONSULT TEST FAILED: C8 purge date %', v_purge;
  end if;
  -- keep the first guest's answers for C6–C7 (entered the same day)
  update private.spa_consultations set purge_after = v_purge + 1 where appointment_id = a1;
  n := private.spa_consult_purge(v_purge - 1);
  if n <> 0 then raise exception 'SPA CONSULT TEST FAILED: C8 purged early'; end if;
  n := private.spa_consult_purge(v_purge);
  if n < 1 or exists (select 1 from private.spa_consultations where appointment_id = a3 and answers_enc is not null)
     or not exists (select 1 from private.spa_access_log where appointment_id = a3 and action = 'purged') then
    raise exception 'SPA CONSULT TEST FAILED: C8 not purged';
  end if;
  npass := npass + 1;

  -- C6 Switched off later: new entries and decisions refused; reading, export and erase still work
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.spa_set_consultations(org_a, loc, false, 24, false);
  reset role;
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_consult_enter(org_a, a2, answers);
  exception when object_not_in_prerequisite_state then ok := true;
  end;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C6 entry while off'; end if;
  ok := false;
  begin
    perform public.spa_consult_decide(org_a, a1, 'do_not_treat', null);
  exception when object_not_in_prerequisite_state then ok := true;
  end;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C6 decision while off'; end if;
  j := public.spa_consult_open(org_a, a1);
  if j -> 'answers' is distinct from answers then
    raise exception 'SPA CONSULT TEST FAILED: C6 answers unreadable while off';
  end if;
  reset role;
  npass := npass + 1;

  -- C7 Export (subject access) and erase (on request): both logged; the decision stays
  perform set_config('request.jwt.claims', c_t2, true);
  set local role authenticated;
  j := public.spa_consult_export(org_a, a1);
  if j -> 'answers' is distinct from answers or j ->> 'guest_name' <> 'Guest One' then
    raise exception 'SPA CONSULT TEST FAILED: C7 export';
  end if;
  perform public.spa_consult_erase(org_a, a1);
  j := public.spa_consult_open(org_a, a1);
  if j -> 'answers' <> 'null'::jsonb or j -> 'note' <> 'null'::jsonb or j ->> 'decision' <> 'go_ahead_with_changes' then
    raise exception 'SPA CONSULT TEST FAILED: C7 erase';
  end if;
  reset role;
  select count(*) filter (where action = 'exported'), count(*) filter (where action = 'erased') into n, n2
  from private.spa_access_log where appointment_id = a1;
  if n <> 1 or n2 <> 1 then raise exception 'SPA CONSULT TEST FAILED: C7 log % %', n, n2; end if;
  npass := npass + 1;

  -- C9 Another business, direct table access, the log is append-only and read with audit.view + aal2
  perform set_config('request.jwt.claims', c_bt2, true);
  set local role authenticated;
  ok := false;
  begin
    perform public.spa_consult_open(org_a, a1);
  exception when insufficient_privilege then ok := true;
  end;
  reset role;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C9 other business opened answers'; end if;
  foreach s in array array['private.spa_consultations', 'private.spa_access_log'] loop
    if has_table_privilege('authenticated', s, 'select') or has_table_privilege('authenticated', s, 'insert')
       or has_table_privilege('authenticated', s, 'update') or has_table_privilege('authenticated', s, 'delete')
       or has_table_privilege('anon', s, 'select') then
      raise exception 'SPA CONSULT TEST FAILED: C9 grants on %', s;
    end if;
  end loop;
  ok := false;
  begin
    update private.spa_access_log set action = 'opened' where appointment_id = a1;
  exception when others then ok := true;
  end;
  if not ok then raise exception 'SPA CONSULT TEST FAILED: C9 log changed'; end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select count(*) into n from public.spa_consult_log(org_a, current_date - 1, current_date + 1);
  reset role;
  if n < 8 then raise exception 'SPA CONSULT TEST FAILED: C9 owner reads % log rows', n; end if;
  foreach s in array array[c_o1, c_t2] loop
    perform set_config('request.jwt.claims', s, true);
    set local role authenticated;
    ok := false;
    begin
      perform public.spa_consult_log(org_a, current_date - 1, current_date + 1);
    exception when insufficient_privilege then ok := true;
    end;
    reset role;
    if not ok then raise exception 'SPA CONSULT TEST FAILED: C9 log read without audit.view and aal2'; end if;
  end loop;
  select string_agg(p.proname, ',') into s from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname like 'spa\_consult%' and has_function_privilege('anon', p.oid, 'execute');
  if s is not null then raise exception 'SPA CONSULT TEST FAILED: C9 anon can run %', s; end if;
  npass := npass + 1;

  -- C10 The daily purge job
  select count(*) into n from cron.job where jobname = 'spa-consult-purge' and schedule = '33 4 * * *'
    and command = 'select private.spa_consult_purge(current_date)';
  if n <> 1 then raise exception 'SPA CONSULT TEST FAILED: C10 purge job missing'; end if;
  npass := npass + 1;

  raise exception 'SPA CONSULT TESTS PASSED (%/10)', npass;
end
$t$;
