-- Oakmere showcase demo: an Events staff department (step 36 of the builder, 17/12/2026).
--
-- Events is now its own header area (Phase A1, owner approved 17/12/2026), so the demo needs an
-- Events team to go with it. private.demo_events_staff(p_org, p_a, p_users) gives Oakmere House:
--  * an "Events" department (kind events) in green, a rota colour no other Oakmere House
--    department uses;
--  * three events staff (new demo people, made-up names) with published shifts today and on the
--    next six days, so the rota shows the colour across the week.
-- The step is safe to run on a demo that already has it: it reuses the department and adds the
-- people only once. The builder's call is wrapped in its own block: if the step fails, it is
-- skipped with a warning ("demo events staff step skipped: ...") and the rest of the rebuild
-- carries on. Nothing here rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_events_staff(p_org uuid, p_a uuid, p_users jsonb)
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
  v_u uuid;
  v_m uuid;
  d int;
  i int := 0;
  p record;
begin
  if v_login is null then
    return;
  end if;

  select id into v_dep from public.departments
  where organisation_id = p_org and location_id = p_a and name = 'Events';
  if v_dep is null then
    insert into public.departments (organisation_id, location_id, name, kind, colour)
    values (p_org, p_a, 'Events', 'events', 'green') returning id into v_dep;
  else
    update public.departments set kind = 'events', colour = 'green' where id = v_dep;
  end if;

  if exists (select 1 from auth.users where email = 'events-team-1' || c_domain) then
    return;
  end if;

  select id into v_role from public.roles where organisation_id = p_org and key = 'team_member';
  for p in select * from (values ('Priya Castell', 'Events Manager', time '10:00', time '18:30', 2000),
                                 ('Tom Ashdown', 'Events Coordinator', time '12:00', time '20:30', 900),
                                 ('Grace Mbeki', 'Events Supervisor', time '15:00', time '23:30', 420))
                          x(full_name, title, s, e, days_in)
  loop
    i := i + 1;
    v_u := gen_random_uuid();
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data,
                            raw_user_meta_data, created_at, updated_at)
    values (v_u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'events-team-' || i || c_domain, now(), '{"provider":"email","providers":["email"]}',
            jsonb_build_object('full_name', p.full_name), now(), now());
    insert into public.memberships (organisation_id, user_id, role_id)
    values (p_org, v_u, v_role) returning id into v_m;
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id, job_title, is_primary)
    values (p_org, v_m, p_a, v_dep, p.title, true);
    insert into public.staff_profiles (membership_id, organisation_id, job_title, employment_type, start_date)
    values (v_m, p_org, p.title, 'full_time', v_today - p.days_in);
    -- Five shifts in the next seven days, each person with two different days off.
    for d in 0..6 loop
      continue when (d + i) % 7 in (5, 6);
      insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at,
                                 break_minutes, role_label, status, created_by)
      values (p_org, p_a, v_dep, v_m, (v_today + d + p.s) at time zone 'Europe/London',
              (v_today + d + p.e) at time zone 'Europe/London', 30, p.title, 'published', v_login::uuid);
    end loop;
  end loop;
end;
$$;
revoke all on function private.demo_events_staff(uuid, uuid, jsonb) from public, anon, authenticated;

-- Step 36 of the builder, before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo events staff step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 36. Events staff department (17/12/2026). If it fails, the step is skipped with a\n'
    || E'  -- warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_events_staff(v_org, v_a, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo events staff step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
