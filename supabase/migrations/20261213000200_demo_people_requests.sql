-- Oakmere showcase demo: job positions, requests at every stage, sickness, contracts and business
-- default layouts (step 28 of the builder; demo plan approved by the owner 10/12/2026).
--
-- private.demo_people_requests(p_org, p_users):
--  1. Job positions on people. Front-of-house "Server" job titles become Waiter or Waitress (owner:
--     never "Server"); every job title gets a matching position (missing ones are added to the
--     business's list) and each assignment points at it.
--  2. Requests at every stage, made through the same functions the app uses, acting as each person
--     and as the demo login (so the request history is written by the real triggers): a question
--     waiting for an answer, a question answered and then approved, a withdrawn request, a declined
--     request with a manager-only note, a part-day request, and one-off unavailability waiting and
--     withdrawn.
--  3. Sickness: one person reports themselves off sick today ("I'm off sick", no reason), and one
--     past sick period that has ended (recorded by a manager, back at work since).
--  4. Contracts: part-time people get contracted hours and working days; casual staff are
--     zero-hours (0 contracted hours, irregular hours for holiday).
--  5. Business default Overview layouts for department managers and for team members.
-- Each part runs in its own block: if one fails it is skipped with a warning and the rest carries
-- on. Nothing here rebuilds the demo: the owner asks for rebuilds.

create or replace function private.demo_people_requests(p_org uuid, p_users jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_login uuid := (p_users ->> 'login')::uuid;
  v_today date := private.org_today(p_org);
  v_holiday uuid;
  v_sick uuid;
  v_id uuid;
  v_role uuid;
  p record;
  -- Fictional demo first names given the "Waitress" title; everyone else in the role is a Waiter.
  c_waitress text[] := array['Amelia','Priya','Sophie','Grace','Chloe','Isla','Emily','Aisha','Hannah','Zara',
    'Megan','Leah','Fatima','Ellie','Niamh','Lucy','Maya','Freya','Ruby','Katie','Jessica','Olivia','Holly',
    'Abigail','Laura','Bethany','Charlotte','Rosie','Anna','Imogen','Lily','Eleanor','Molly','Alice','Erin'];
begin
  if v_login is null then
    return;
  end if;
  select id into v_holiday from public.leave_types where organisation_id = p_org and system_key = 'holiday';
  select id into v_sick from public.leave_types where organisation_id = p_org and system_key = 'sick';

  -- 1. Job positions ------------------------------------------------------------------------------
  begin
    update public.employee_assignments a
    set job_title = case when split_part(pr.full_name, ' ', 1) = any (c_waitress) then 'Waitress' else 'Waiter' end
    from public.memberships m
    join public.profiles pr on pr.id = m.user_id
    where a.organisation_id = p_org and a.job_title = 'Server' and m.id = a.membership_id;
    update public.staff_profiles s
    set job_title = a.job_title
    from public.employee_assignments a
    where s.organisation_id = p_org and s.job_title = 'Server'
      and a.membership_id = s.membership_id and a.is_primary;

    -- A position for every job title in use, in the kind of department it sits in.
    insert into public.job_positions (organisation_id, name, department_kind)
    select distinct on (lower(a.job_title)) p_org, a.job_title, d.kind
    from public.employee_assignments a
    left join public.departments d on d.id = a.department_id
    where a.organisation_id = p_org and a.job_title is not null
    order by lower(a.job_title), d.kind nulls last
    on conflict (organisation_id, lower(name)) do nothing;
    update public.job_positions jp set department_kind = 'management'
    where jp.organisation_id = p_org and jp.department_kind is null
      and jp.name in ('Operations Director', 'General Manager', 'Duty Manager');

    update public.employee_assignments a
    set job_position_id = jp.id
    from public.job_positions jp
    where a.organisation_id = p_org and jp.organisation_id = p_org
      and lower(jp.name) = lower(a.job_title) and jp.archived_at is null;
  exception when others then
    raise warning 'demo job positions skipped: %', sqlerrm;
  end;

  -- 2. Requests at every stage ----------------------------------------------------------------------
  -- People are picked by job title and order, away from those the earlier steps gave leave to.
  begin
    for p in
      select x.k, x.user_id, x.membership_id from (
        select row_number() over (order by m.created_at, m.id) as k, m.user_id, m.id as membership_id
        from public.memberships m
        join public.employee_assignments a on a.membership_id = m.id and a.is_primary
        join public.roles r on r.id = m.role_id
        where m.organisation_id = p_org and m.status = 'active' and m.deleted_at is null
          and r.key = 'team_member'
          and not exists (select 1 from public.leave_requests l
                          where l.membership_id = m.id and l.status in ('pending', 'approved')
                            and l.ends_on >= v_today)
          and not exists (select 1 from public.availability v
                          where v.membership_id = m.id and v.weekday is null)
      ) x
      where x.k in (2, 6, 10, 14, 18, 22, 26, 30, 34)
    loop
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', p.user_id, 'role', 'authenticated')::text, true);
        case p.k
          when 2 then
            -- A question from the manager, waiting for the person's answer.
            v_id := public.request_leave(p_org, v_holiday, v_today + 40, v_today + 44, null, null,
                                         'Cousin''s wedding in Dublin');
            perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
            perform public.request_clarification('leave', v_id,
              'Can you find someone to swap your Saturday shift with before I approve this?');
          when 6 then
            -- Asked, answered, then approved: the whole history on one request.
            v_id := public.request_leave(p_org, v_holiday, v_today + 50, v_today + 53, null, null, 'Half-term with the children');
            perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
            perform public.request_clarification('leave', v_id, 'Is the Friday a full day or could you do the morning?');
            perform set_config('request.jwt.claims', json_build_object('sub', p.user_id, 'role', 'authenticated')::text, true);
            perform public.respond_clarification('leave', v_id, 'Full day please, we fly at 10:00.');
            perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
            perform public.decide_request('leave', v_id, true, 'Enjoy the break.', null);
          when 10 then
            -- Withdrawn by the person before a decision.
            v_id := public.request_leave(p_org, v_holiday, v_today + 33, v_today + 34, null, null, 'Festival weekend');
            perform public.withdraw_request('leave', v_id);
          when 14 then
            -- Declined, with a note for the person and a manager-only note they never see.
            v_id := public.request_leave(p_org, v_holiday, v_today + 26, v_today + 27, null, null, 'Concert in Manchester');
            perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
            perform public.decide_request('leave', v_id, false,
              'Sorry, two people are already off that weekend. Could you pick another date?',
              'Third Saturday asked for this month.');
          when 18 then
            -- Part of a day: a morning off, waiting for a manager.
            perform public.request_leave(p_org, v_holiday, v_today + 29, v_today + 29, time '09:00', time '13:00',
                                         'Dentist in the morning');
          when 22 then
            -- One-off unavailability over a few days, waiting for a manager.
            perform public.request_unavailability(p_org, null, v_today + 15, v_today + 17, null, null, 'College exams');
          when 26 then
            -- One-off unavailability the person withdrew.
            v_id := public.request_unavailability(p_org, null, v_today + 22, v_today + 22, null, null, 'Moving house');
            perform public.withdraw_request('unavailability', v_id);
          when 30 then
            -- 3. Off sick today, reported by the person themselves: no reason, no note.
            perform public.report_sick(p_org);
          when 34 then
            -- 3. A past sick period, recorded by a manager; back at work since.
            perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
            perform set_config('fbhub.leave_for', p.membership_id::text, true);
            insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
            values (p_org, v_sick, v_today - 23, v_today - 21);
            perform set_config('fbhub.leave_for', '', true);
          else
            null;
        end case;
      exception when others then
        raise warning 'demo request % skipped: %', p.k, sqlerrm;
      end;
    end loop;
    perform set_config('fbhub.leave_for', '', true);
    perform set_config('request.jwt.claims', json_build_object('sub', v_login, 'role', 'authenticated')::text, true);
  exception when others then
    raise warning 'demo requests skipped: %', sqlerrm;
  end;

  -- 4. Contracts ----------------------------------------------------------------------------------
  begin
    insert into public.rota_people (membership_id, organisation_id, contracted_hours, working_days, holiday_basis)
    select s.membership_id, p_org,
           case s.employment_type when 'part_time' then 24 else 0 end,
           case s.employment_type when 'part_time' then array[1, 3, 5, 6]::smallint[] end,
           case s.employment_type when 'part_time' then 'fixed' else 'irregular' end
    from public.staff_profiles s
    join public.memberships m on m.id = s.membership_id and m.status = 'active' and m.deleted_at is null
    where s.organisation_id = p_org and s.employment_type in ('part_time', 'casual')
    on conflict (membership_id) do update
      set contracted_hours = excluded.contracted_hours,
          working_days = excluded.working_days,
          holiday_basis = excluded.holiday_basis;
  exception when others then
    raise warning 'demo contracts skipped: %', sqlerrm;
  end;

  -- 5. Business default Overview layouts ------------------------------------------------------------
  begin
    select id into v_role from public.roles where organisation_id = p_org and key = 'department_manager';
    if v_role is not null then
      insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
      values (p_org, 'role', v_role::text, 'dashboard',
              '{"order":["needs_you_now","priorities","plan","today_glance","checks_week","food_safety","calendar"],"hidden":["rooms_week","covers_forecast"]}')
      on conflict (organisation_id, scope, scope_key, surface) do update set doc = excluded.doc;
    end if;
    select id into v_role from public.roles where organisation_id = p_org and key = 'team_member';
    if v_role is not null then
      insert into public.workspace_templates (organisation_id, scope, scope_key, surface, doc)
      values (p_org, 'role', v_role::text, 'dashboard',
              '{"order":["next_shifts","clock","my_tasks","briefings","my_requests","checks"]}')
      on conflict (organisation_id, scope, scope_key, surface) do update set doc = excluded.doc;
    end if;
  exception when others then
    raise warning 'demo layouts skipped: %', sqlerrm;
  end;
end;
$$;

revoke all on function private.demo_people_requests(uuid, jsonb) from public, anon, authenticated;

-- Step 28 of the builder, after the clock-in tablet (27) and before the builder signs out.
do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
  v_old text := E'  perform set_config(''request.jwt.claims'', '''', true);\n'
    || E'  update private.showcase_demo set organisation_id = v_org, built_at = now();\n';
  v_new text := E'  -- 28. Job positions, requests at every stage, sickness, contracts and default layouts\n'
    || E'  -- (10/12/2026). If it fails, the step is skipped with a warning and the rebuild carries on.\n'
    || E'  begin\n'
    || E'    perform private.demo_people_requests(v_org, v_users);\n'
    || E'  exception when others then\n'
    || E'    raise warning ''demo people and requests step skipped: %'', sqlerrm;\n'
    || E'  end;\n\n'
    || v_old;
begin
  if position('demo people and requests step skipped' in v_def) > 0 then
    return;
  end if;
  if position(v_old in v_def) = 0 then
    raise exception 'demo builder: the closing sign-out was not found';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;
