-- Taventra Hub · Showcase demo: this round's staff and guest features (owner request 22/12/2026).
--
-- private.demo_staff_and_guest(org, a, users) adds to the Oakmere demo:
--   * people who work in two departments (one main department each);
--   * courses and qualifications to do: overdue, to do, and done with a certificate;
--   * guest complaints put right (area, cause, recovery, cost, outcome). No guest names.
-- Patched into private.build_showcase_demo() as the last step. Fictional data only; nothing runs
-- until the owner asks for a rebuild. No grants: platform only.

create or replace function private.demo_staff_and_guest(p_org uuid, p_a uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_domain constant text := '%@team.oakmere-demo.test';
  v_login uuid := (p_users ->> 'login')::uuid;
  v_today date := private.org_today(p_org);
  v_m uuid;
  v_type uuid;
  v_cert uuid;
  v_dep uuid;
  v_issue uuid;
  p record;
begin
  if v_login is null then
    return;
  end if;

  -- Second departments. The first department stays the home and main one.
  for p in select * from (values ('Callum Ward', 'Bar'), ('Maya Ali', 'Restaurant'),
                                 ('Ellie Collins', 'Reception'), ('Grace Mbeki', 'Restaurant'))
                          x(full_name, dept)
  loop
    select m.id into v_m from public.memberships m
    join public.profiles pr on pr.id = m.user_id join auth.users u on u.id = m.user_id
    where m.organisation_id = p_org and pr.full_name = p.full_name and u.email like c_domain
    order by m.id limit 1;
    select d.id into v_dep from public.departments d
    where d.organisation_id = p_org and d.location_id = p_a and d.name = p.dept;
    continue when v_m is null or v_dep is null;
    update public.employee_assignments ea set is_main_department = true
    where ea.id = (select e.id from public.employee_assignments e
                   where e.membership_id = v_m and e.location_id = p_a and e.department_id is not null
                   order by e.is_primary desc, e.created_at, e.id limit 1)
      and not exists (select 1 from public.employee_assignments e
                      where e.membership_id = v_m and e.location_id = p_a and e.is_main_department);
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select p_org, v_m, p_a, v_dep
    where not exists (select 1 from public.employee_assignments e
                      where e.membership_id = v_m and e.location_id = p_a and e.department_id = v_dep);
  end loop;

  -- Courses to do: days from today until due; done_ago = days since the certificate was issued.
  for p in select * from (values
      ('Kwame Clarke',   'Level 2 Food Safety and Hygiene', 'Level 2 Food Safety and Hygiene', -6,   null::int),
      ('Callum Ward',    'Allergen Awareness',              'Allergen Awareness',               9,   null),
      ('Niamh Evans',    'Personal Licence (alcohol)',      'Personal Licence (alcohol)',       28,  null),
      ('Grace Mbeki',    'Wedding and banqueting service',  null,                               21,  null),
      ('Holly Shaw',     'Manual Handling',                 'Manual Handling',                  -2,  12),
      ('Marcus Cooper',  'Emergency First Aid at Work',     'Emergency First Aid at Work',      5,   3))
                          x(full_name, course, type_name, due_in, done_ago)
  loop
    select m.id into v_m from public.memberships m
    join public.profiles pr on pr.id = m.user_id join auth.users u on u.id = m.user_id
    where m.organisation_id = p_org and pr.full_name = p.full_name and u.email like c_domain
    order by m.id limit 1;
    continue when v_m is null;
    select q.id into v_type from public.qualification_types q
    where q.organisation_id = p_org and q.name = p.type_name;
    v_cert := null;
    if p.done_ago is not null then
      insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on,
                                       qualification_type_id, created_by)
      values (p_org, v_m, p.course, 'Example Training Ltd', v_today - p.done_ago,
              v_today - p.done_ago + 1095, v_type, v_login)
      returning id into v_cert;
    end if;
    insert into public.assigned_qualifications (organisation_id, membership_id, name, provider, due_on,
                                                qualification_type_id, certificate_id, created_by)
    values (p_org, v_m, p.course, 'Example Training Ltd', v_today + p.due_in, v_type, v_cert, v_login);
  end loop;

  -- Guest complaints put right this week.
  for p in select * from (values
      ('Main course arrived cold', 'Restaurant', 'restaurant', 'food_quality', array['apology', 'replacement'], 0,    'happy',     1),
      ('Long wait for the bill',   'Restaurant', 'restaurant', 'wait_time',    array['apology', 'discount'],    1200, 'happy',     2),
      ('Noise from the bar below', 'Reception',  'rooms',      'noise',        array['apology', 'room_move'],   0,    'happy',     3),
      ('Long wait at the bar',     'Bar',        'bar',        'wait_time',    array['apology', 'free_item'],   850,  'not_happy', 4))
                          x(title, dept, area, cause, recovery, cost, outcome, days_ago)
  loop
    select d.id into v_dep from public.departments d
    where d.organisation_id = p_org and d.location_id = p_a and d.name = p.dept;
    insert into public.incident_reports (organisation_id, location_id, department_id, kind, severity, title, reported_by)
    values (p_org, p_a, v_dep, 'guest', 'low', p.title, v_login) returning id into v_issue;
    insert into public.guest_recoveries (incident_id, organisation_id, location_id, department_id, area, cause,
                                         recovery, cost_pence, outcome, handled_by)
    values (v_issue, p_org, p_a, v_dep, p.area, p.cause, p.recovery, p.cost, p.outcome, v_login);
    update public.incident_reports
    set status = 'resolved', resolution_notes = 'Put right with the guest at the time.' where id = v_issue;
    update public.incident_reports
    set reported_at = now() - make_interval(days => p.days_ago, hours => 1),
        resolved_at = now() - make_interval(days => p.days_ago) where id = v_issue;
  end loop;
end;
$$;
revoke all on function private.demo_staff_and_guest(uuid, uuid, jsonb) from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_close text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
begin
  if position('demo staff and guest step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_close in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  v_def := replace(v_def, v_close,
    E'  -- 37. Two departments, courses to do, guest complaints put right (22/12/2026). If it\n'
    || E'  -- fails, the step is skipped with a warning and the rest of the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_staff_and_guest(v_org, v_a, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo staff and guest step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_close);
  execute v_def;
end;
$$;
