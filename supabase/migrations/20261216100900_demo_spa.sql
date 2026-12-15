-- Oakmere showcase demo: Spa & Wellness (step 35 of the builder, 16/12/2026).
--
-- private.demo_spa(p_org, p_a, p_users) gives Oakmere House a small spa for today:
--  * a Spa department, two therapists (new demo people) with today's published shifts, two
--    treatment rooms and a nail bar, and four treatments (two with a booking-system code; the
--    facial is marked as needing a consultation);
--  * a published consent form and consultation questions (questions only). Consultations stay
--    OFF: they need the business's own DPIA sign-off, so the demo holds no health answers at all;
--  * today's diary, booked through spa_book as the demo Owner: completed, checked-in and booked
--    appointments, one cancellation and one no-show, consent recorded for the first two;
--  * the practice booking system (mock_spa_booking) connected at Oakmere House and one imported
--    booking that lands in a room already in use, so the diary and Action Centre show a clash,
--    and one with a treatment code Taventra does not know ("needs mapping").
-- Guest names are made up. The step acts as the demo Owner through the spa_* functions, so the
-- module's checks hold; only the therapists' shifts and the earlier statuses are written directly.
--
-- The builder's call is wrapped in its own block: if the step fails, it is skipped with a warning
-- ("demo spa step skipped: ...") and the rest of the rebuild carries on. Nothing here rebuilds the
-- demo: the owner asks for rebuilds.

create or replace function private.demo_spa(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_domain constant text := '@team.oakmere-demo.test';
  v_login text := p_users ->> 'login';
  v_today date := private.org_today(p_org);
  v_dep uuid;
  v_role uuid;
  v_t1 uuid; v_t2 uuid;          -- therapist memberships
  v_u uuid;
  v_r1 uuid; v_r2 uuid; v_nail uuid;
  v_massage uuid; v_facial uuid; v_hot uuid; v_mani uuid;
  v_conn uuid;
  v_id uuid;
  at_ timestamptz;
  i int := 0;
  p record;
begin
  if v_login is null then
    return;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  values (p_org, 'spa') on conflict do nothing;

  select id into v_dep from public.departments
  where organisation_id = p_org and location_id = p_a and name = 'Spa';
  if v_dep is null then
    insert into public.departments (organisation_id, location_id, name, kind)
    values (p_org, p_a, 'Spa', 'other') returning id into v_dep;
  end if;

  -- Two therapists with today's shifts (09:00–17:30 and 11:00–19:30).
  select id into v_role from public.roles where organisation_id = p_org and key = 'team_member';
  for p in select * from (values ('Isla Fernandes', time '09:00', time '17:30'),
                                 ('Noah Whitfield', time '11:00', time '19:30')) x(full_name, s, e)
  loop
    i := i + 1;
    v_u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                            raw_user_meta_data, created_at, updated_at)
    values (v_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'spa-therapist-' || i || c_domain, now(), '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', p.full_name), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    values (p_org, v_u, v_role) returning id into v_id;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
    values (p_org, v_id, p_a, v_dep, 'Spa Therapist', true);
    insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
    values (v_id, p_org, 'Spa Therapist', 'full_time', v_today - (200 * i));
    insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                               break_minutes, role_label, status, created_by)
    values (p_org, p_a, v_dep, v_id, (v_today + p.s) at time zone 'Europe/London',
            (v_today + p.e) at time zone 'Europe/London', 30, 'Spa Therapist', 'published', v_login::uuid);
    if i = 1 then v_t1 := v_id; else v_t2 := v_id; end if;
  end loop;

  -- Set-up, as the Owner.
  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  perform public.spa_save_settings(p_org, p_a, v_dep, 10);
  v_r1 := public.spa_save_room(p_org, null, p_a, 'Willow Room', 'treatment', false);
  v_r2 := public.spa_save_room(p_org, null, p_a, 'Birch Room', 'treatment', false);
  v_nail := public.spa_save_room(p_org, null, p_a, 'Nail bar', 'nail_bar', false);
  v_massage := public.spa_save_treatment(p_org, null, p_a, 'Swedish massage', 60, false, 'MAS60', false);
  v_facial := public.spa_save_treatment(p_org, null, p_a, 'Signature facial', 75, true, 'FAC75', false);
  v_hot := public.spa_save_treatment(p_org, null, p_a, 'Hot stone massage', 90, false, null, false);
  v_mani := public.spa_save_treatment(p_org, null, p_a, 'Manicure', 45, false, null, false);
  perform public.spa_set_therapist_treatments(p_org, v_t1, array[v_massage, v_facial, v_hot]);
  perform public.spa_set_therapist_treatments(p_org, v_t2, array[v_massage, v_hot, v_mani]);
  perform public.spa_publish_consent_form(p_org, p_a, 'Treatment consent',
    'I have told my therapist about anything that may affect my treatment, and I agree to the treatment described to me. I can stop the treatment at any time.');
  perform public.spa_publish_consult_form(p_org, p_a,
    '[{"id":"q1","text":"Are you pregnant or could you be?","type":"yes_no"},
      {"id":"q2","text":"Do you have any allergies or skin sensitivities?","type":"text"},
      {"id":"q3","text":"Have you had a skin treatment or sunburn in the last two weeks?","type":"yes_no"}]'::jsonb);

  -- Today's diary. Bookings are made now and dated to the build day; statuses earlier in the day
  -- are set as the therapist would have set them.
  for p in select * from (values
      (1, v_t1, v_r1, v_massage, time '09:30', 'Grace Holloway', '214', 'completed', true),
      (2, v_t1, v_r1, v_facial, time '11:00', 'Priya Nair', '108', 'checked_in', true),
      (3, v_t1, v_r1, v_hot, time '14:00', 'Tom Ashworth', 'Day guest', 'booked', false),
      (4, v_t2, v_r2, v_massage, time '11:30', 'Hannah Clarke', '305', 'no_show', false),
      (5, v_t2, v_nail, v_mani, time '13:00', 'Ellie Brooks', '221', 'booked', false),
      (6, v_t2, v_r2, v_hot, time '16:00', 'Marcus Webb', '117', 'cancelled', false),
      (7, v_t2, v_r2, v_massage, time '17:45', 'Sofia Romano', 'Day guest', 'booked', false)
    ) x(n, ther, room, tr, st, guest, stay, status, consent)
  loop
    at_ := (v_today + p.st) at time zone 'Europe/London';
    v_id := public.spa_book(p_org, p_a, p.tr, p.ther, p.room, at_, p.guest, p.stay);
    if p.consent then
      perform public.spa_record_consent(p_org, v_id, true);
    end if;
    if p.status <> 'booked' then
      if p.status = 'completed' then
        perform public.spa_set_status(p_org, v_id, 'checked_in');
      end if;
      perform public.spa_set_status(p_org, v_id, p.status);
    end if;
  end loop;

  -- The practice booking system: one booking in the Willow Room at 14:30 (a clash with the hot
  -- stone massage) and one with a code Taventra does not know.
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (p_org, p_a, 'mock_spa_booking', 'spa_booking', 'active') returning id into v_conn;
  perform public.spa_import(p_org, v_conn, p_a, jsonb_build_array(
    jsonb_build_object('externalId', 'DEMO-SPA-1', 'date', v_today::text, 'start', '14:30', 'minutes', 60,
                       'treatmentCode', 'MAS60', 'status', 'booked', 'roomRef', 'Willow Room'),
    jsonb_build_object('externalId', 'DEMO-SPA-2', 'date', v_today::text, 'start', '15:30', 'minutes', 30,
                       'treatmentCode', 'SCALP30', 'status', 'booked')));

  perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
end;
$$;
revoke all on function private.demo_spa(uuid, uuid, jsonb) from public, anon, authenticated;

-- Step 35 of the builder, before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo spa step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 35. Spa & Wellness (16/12/2026). If it fails, the step is skipped with a warning and\n'
    || E'  -- the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_spa(v_org, v_a, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo spa step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
