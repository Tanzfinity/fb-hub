-- Showcase demo: rota planning sample data (R4 tags, R5 planning, R6 regular schedules).
-- Fictional data only. Adds opening hours, time bands, an event and a leave
-- blackout, weekly budgets, daily demand forecasts, manager comments, staff
-- tags, regular schedules (taken from this week's published shifts, two of
-- them fortnightly) and a locked past week. Nothing is published or notified.

create or replace function private.demo_rota_planning(
  p_org uuid, p_a uuid, p_b uuid, p_users jsonb, p_today date
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mon date := p_today - (extract(isodow from p_today)::int - 1);
  v_loc uuid;
  v_w date;
  v_hours numeric;
  v_d date;
  v_base int;
  v_tag uuid;
  v_m record;
  v_n int := 0;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_users ->> 'gm', 'role', 'authenticated')::text, true);

  -- Opening hours: the house is open every day; the brasserie is closed on Mondays.
  insert into public.rota_opening_hours (organisation_id, location_id, weekday, closed, opens_at, closes_at)
  select p_org, p_a, d, false, '07:00', '23:00' from generate_series(1, 7) d;
  insert into public.rota_opening_hours (organisation_id, location_id, weekday, closed, opens_at, closes_at)
  select p_org, p_b, d, d = 1,
         case when d = 1 then null else '12:00'::time end,
         case when d = 1 then null else '22:30'::time end
  from generate_series(1, 7) d;

  -- Time bands shown in the board's day headers.
  insert into public.rota_time_bands (organisation_id, location_id, name, starts_at, ends_at, sort_order) values
    (p_org, p_a, 'Breakfast', '07:00', '10:30', 1),
    (p_org, p_a, 'Lunch', '12:00', '14:30', 2),
    (p_org, p_a, 'Dinner', '18:00', '21:30', 3),
    (p_org, p_b, 'Lunch', '12:00', '15:00', 1),
    (p_org, p_b, 'Dinner', '17:30', '22:00', 2);

  -- An event next week and a leave blackout over the festive peak.
  insert into public.rota_events (organisation_id, location_id, kind, name, starts_on, ends_on, note) values
    (p_org, p_a, 'event', 'Private dinner, 60 guests', v_mon + 11, v_mon + 11,
     'Function room from 18:30. Two extra servers and a bartender.'),
    (p_org, p_b, 'event', 'Wine tasting evening', v_mon + 9, v_mon + 9, null),
    (p_org, p_a, 'blackout', 'Festive peak – no leave', v_mon + 21, v_mon + 34,
     'Leave requests for these dates need the general manager.'),
    (p_org, p_b, 'blackout', 'Festive peak – no leave', v_mon + 21, v_mon + 34, null);

  -- Weekly budgets: close to the hours rota'd, some weeks a little over or under.
  foreach v_loc in array array[p_a, p_b] loop
    for v_w in select generate_series(v_mon - 14, v_mon + 14, interval '7 days')::date loop
      select coalesce(sum(extract(epoch from (s.ends_at - s.starts_at)) / 3600 - s.break_minutes / 60.0), 0)
        into v_hours
      from public.shifts s
      where s.location_id = v_loc
        and s.starts_at >= (v_w::timestamp at time zone 'Europe/London')
        and s.starts_at < ((v_w + 7)::timestamp at time zone 'Europe/London');
      if v_hours = 0 then
        v_hours := case when v_loc = p_a then 1600 else 380 end;
      end if;
      insert into public.rota_budgets (organisation_id, location_id, week_start, hours_budget, cost_budget_pence)
      values (p_org, v_loc, v_w,
              round(v_hours * (case (v_w - v_mon) / 7 when -1 then 0.96 when 1 then 1.03 else 1.0 end) / 5) * 5,
              (round(v_hours * (case (v_w - v_mon) / 7 when -1 then 0.96 when 1 then 1.03 else 1.0 end) / 5) * 5 * 1325)::bigint);
    end loop;
  end loop;

  -- Daily demand forecast: covers and sales (busier on Fridays and Saturdays).
  for v_d in select generate_series(v_mon - 14, v_mon + 20, interval '1 day')::date loop
    v_base := case extract(isodow from v_d)::int when 5 then 190 when 6 then 230 when 7 then 170 else 135 end;
    insert into public.rota_forecasts (organisation_id, location_id, day, covers, sales_pence, note)
    values (p_org, p_a, v_d, v_base + (extract(day from v_d)::int % 7) * 3,
            (v_base + (extract(day from v_d)::int % 7) * 3) * 4200,
            case when v_d = v_mon + 11 then 'Private dinner in the function room' end);
    if extract(isodow from v_d) <> 1 then
      insert into public.rota_forecasts (organisation_id, location_id, day, covers, sales_pence)
      values (p_org, p_b, v_d, (v_base * 6) / 10, ((v_base * 6) / 10) * 3100);
    end if;
  end loop;

  insert into public.rota_settings (organisation_id, covers_per_labour_hour)
  values (p_org, 2.5)
  on conflict (organisation_id) do update set covers_per_labour_hour = excluded.covers_per_labour_hour;

  -- Manager comments on the board.
  insert into public.rota_comments (organisation_id, location_id, day, membership_id, body)
  select p_org, p_a, p_today, null, 'Coach party of 40 arriving for lunch – keep an extra runner on until 15:00.';
  insert into public.rota_comments (organisation_id, location_id, day, membership_id, body)
  select p_org, p_a, p_today + 1, s.membership_id, 'Covering the late bar close this week – please check the cellar on the way out.'
  from public.shifts s
  where s.location_id = p_a and s.membership_id is not null
    and s.starts_at >= ((p_today + 1)::timestamp at time zone 'Europe/London')
    and s.starts_at < ((p_today + 2)::timestamp at time zone 'Europe/London')
  order by s.starts_at desc limit 1;

  -- Staff tags.
  insert into public.rota_tags (organisation_id, name, colour) values (p_org, 'Key holder', 'amber')
  returning id into v_tag;
  insert into public.rota_tag_members (organisation_id, tag_id, membership_id)
  select p_org, v_tag, m.id from public.memberships m join public.roles r on r.id = m.role_id
  where m.organisation_id = p_org and r.key in ('general_manager', 'duty_manager', 'head_chef');

  insert into public.rota_tags (organisation_id, name, colour) values (p_org, 'First aider', 'green')
  returning id into v_tag;
  insert into public.rota_tag_members (organisation_id, tag_id, membership_id)
  select p_org, v_tag, m.id from public.memberships m join public.roles r on r.id = m.role_id
  where m.organisation_id = p_org and r.key in ('supervisor', 'department_manager')
    and m.id::text < '8';

  insert into public.rota_tags (organisation_id, name, colour) values (p_org, 'Personal licence', 'violet')
  returning id into v_tag;
  insert into public.rota_tag_members (organisation_id, tag_id, membership_id)
  select p_org, v_tag, m.id from public.memberships m join public.roles r on r.id = m.role_id
  where m.organisation_id = p_org and r.key in ('general_manager', 'duty_manager');

  -- Regular schedules: this week's published shifts for eight house staff and
  -- four brasserie staff; the first of each group works fortnightly.
  for v_m in
    select x.location_id, x.membership_id, row_number() over (partition by x.location_id order by x.n desc, x.membership_id) rn
    from (
      select s.location_id, s.membership_id, count(*) n
      from public.shifts s
      where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
        and s.starts_at >= (v_mon::timestamp at time zone 'Europe/London')
        and s.starts_at < ((v_mon + 7)::timestamp at time zone 'Europe/London')
      group by 1, 2
    ) x
  loop
    continue when (v_m.location_id = p_a and v_m.rn > 8) or (v_m.location_id = p_b and v_m.rn > 4);
    insert into public.rota_regular_shifts (organisation_id, location_id, membership_id, department_id,
      weekday, start_time, end_time, break_minutes, role_label, every_weeks, anchor_week, starts_on)
    select p_org, s.location_id, s.membership_id, s.department_id,
           extract(isodow from s.starts_at at time zone 'Europe/London')::smallint,
           (s.starts_at at time zone 'Europe/London')::time,
           (s.ends_at at time zone 'Europe/London')::time,
           s.break_minutes, s.role_label,
           case when v_m.rn = 1 then 2 else 1 end, v_mon, v_mon - 28
    from public.shifts s
    where s.location_id = v_m.location_id and s.membership_id = v_m.membership_id
      and s.status = 'published'
      and s.starts_at >= (v_mon::timestamp at time zone 'Europe/London')
      and s.starts_at < ((v_mon + 7)::timestamp at time zone 'Europe/London')
      and (s.starts_at at time zone 'Europe/London')::time <> (s.ends_at at time zone 'Europe/London')::time;
    v_n := v_n + 1;
  end loop;

  -- Lock a finished week at each property (after every shift change above).
  insert into public.rota_week_locks (organisation_id, location_id, week_start)
  values (p_org, p_a, v_mon - 14), (p_org, p_b, v_mon - 14);
end;
$$;

revoke all on function private.demo_rota_planning(uuid, uuid, uuid, jsonb, date)
  from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('private.build_showcase_demo()'::regprocedure);
begin
  if position('private.demo_rota_planning' in v_def) > 0 then
    return;
  end if;
  if position('perform private.demo_countersign(v_org, v_users, v_today);' in v_def) = 0 then
    raise exception 'build_showcase_demo() has changed; patch it by hand';
  end if;
  execute replace(v_def,
    'perform private.demo_countersign(v_org, v_users, v_today);',
    'perform private.demo_countersign(v_org, v_users, v_today);

  -- 14. Rota planning: tags, budgets, forecasts, events, regular schedules (R4–R6).
  perform private.demo_rota_planning(v_org, v_a, v_b, v_users, v_today);');
end;
$$;
