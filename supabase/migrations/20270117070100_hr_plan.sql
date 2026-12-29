-- Taventra Hub · HR plan (plan "HR: the 7 pillars", task 21): HR's own goals, and thirteen months of trends.
--  * An HR goal is a goal of the business with the area "people": everybody who reads the business's goals reads it. HR of the
--    whole business (hr.view and every property) writes one and says how it goes; other business goals need staff.reviews as before.
--  * The trends count only the people the reader's hr.view reaches. Turnover is that of the Staff page (20270116200060). Fewer than
--    five people: no hours and no sick days. Reasons for leaving with fewer than five people are counted together, unnamed.
--  * Staff cost is a function of its own, for pay.manage only: never for fewer than five people, and never beside a month whose
--    people differ by one to four, or the difference would be somebody's pay. To the nearest £100. Nothing here is ever £0 for "not known".
-- Test: supabase/tests/hr_plan_test.sql. Rollback: docs/rollback/2027-01-17-hr-plan.sql.
alter table private.hr_goals add column area text check (area = 'people'), add constraint hr_goals_area_business check (area is null or level = 'business');

create function public.hr_add_hr_goal(p_org uuid, p_title text, p_due date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_title text := btrim(coalesce(p_title, '')); v_id uuid;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') or not private.has_permission(p_org, 'locations.access_all') then
    raise exception 'You cannot set goals for the business.' using errcode = '42501';
  end if;
  if char_length(v_title) not between 3 and 200 then raise exception 'Write the goal in 3 to 200 characters.' using errcode = 'P0001'; end if;
  if p_due is not null and (p_due < private.org_today(p_org) or p_due > private.org_today(p_org) + 1830) then
    raise exception 'Choose a date from today, up to five years ahead.' using errcode = 'P0001';
  end if;
  perform 1 from public.organisations where id = p_org for update;
  if (select count(*) from private.hr_goals g where g.organisation_id = p_org and g.level = 'business' and g.state not in ('done', 'stopped')) >= 50 then
    raise exception 'There are enough open goals here. Finish or stop one first.' using errcode = 'P0001';
  end if;
  insert into private.hr_goals (organisation_id, level, area, title, due_on, by_user, by_name)
  values (p_org, 'business', 'people', v_title, p_due, (select auth.uid()), private.my_name()) returning id into v_id;
  return v_id;
end;
$$;

-- As in 20270117030100, and an HR goal also with hr.view
CREATE OR REPLACE FUNCTION public.hr_update_goal(p_goal uuid, p_state text, p_due date, p_words text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  g private.hr_goals;
  v_side text; v_words text := nullif(btrim(coalesce(p_words, '')), '');
  v_state text; v_due date; v_last uuid;
begin
  select * into g from private.hr_goals where id = p_goal for update;
  perform private.require_known(g.organisation_id);
  if g.level = 'person' then
    v_side := private.require_growing_goal(g);
  elsif not (g.level = 'team' and private.hr_can_team_goal(g.organisation_id, g.location_id, g.department_id)
          or g.level = 'business' and private.has_permission(g.organisation_id, 'locations.access_all')
             and (private.hr_can(g.organisation_id, 'staff.reviews') or g.area is not distinct from 'people' and private.hr_can(g.organisation_id, 'hr.view'))) then
    raise exception 'You cannot change this goal.' using errcode = '42501';
  end if;
  if p_state is not null and p_state not in ('not_started', 'on_the_way', 'needs_help', 'done', 'stopped') then
    raise exception 'Please check the details and try again.' using errcode = 'P0001';
  end if;
  if char_length(v_words) not between 2 and 1000 then raise exception 'Write 2 to 1,000 characters.' using errcode = 'P0001'; end if;
  v_state := case when p_state is distinct from g.state then p_state end;
  v_due := case when p_due is distinct from g.due_on then p_due end;
  if v_due is not null and (v_due < private.org_today(g.organisation_id) or v_due > private.org_today(g.organisation_id) + 1830) then
    raise exception 'Choose a date from today, up to five years ahead.' using errcode = 'P0001';
  end if;
  if num_nonnulls(v_state, v_due, v_words) = 0 then return; end if;
  if g.level <> 'person' and v_words is not null then
    -- a goal many people read is no place for words about one of them
    raise exception 'Words can be added to a person''s own goals only.' using errcode = 'P0001';
  end if;
  if (select count(*) from private.hr_goal_updates u where u.goal_id = g.id) >= 200 then
    raise exception 'This goal has enough updates. Start a new one.' using errcode = 'P0001';
  end if;
  select coalesce((select u.by_user from private.hr_goal_updates u where u.goal_id = g.id and not u.from_person order by u.id desc limit 1),
                  case when not g.from_person then g.by_user end) into v_last;
  insert into private.hr_goal_updates (goal_id, from_person, by_user, by_name, state, due_on, body)
  values (g.id, coalesce(v_side = 'self', false), (select auth.uid()), private.my_name(), v_state, v_due, v_words);
  update private.hr_goals set state = coalesce(v_state, state), due_on = coalesce(v_due, due_on) where id = g.id;
  if g.level = 'person' then
    if v_side = 'manager' then perform private.hr_log(g.organisation_id, g.membership_id, 'save_growing', null); end if;
    perform private.hr_growing_tell(g.membership_id, v_side, v_last);
  end if;
end;
$function$;

create function public.hr_plan(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date; v_all boolean; v_rota boolean; v_time boolean; v_months jsonb; v_year jsonb; v_reasons jsonb; v_goals jsonb; v_filled jsonb;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  v_all := private.has_permission(p_org, 'locations.access_all');
  v_rota := private.module_enabled(p_org, 'rota');
  v_time := private.module_enabled(p_org, 'time_attendance');

  with people as materialized (
    select m.id, coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date) as first_day, coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as last_day
    from public.memberships m where m.organisation_id = p_org and m.id in (select private.rls_hr_people('hr.view'))
  ), months as (
    select g::date as m, least((g + interval '1 month - 1 day')::date, v_today) as t
    from generate_series(date_trunc('month', v_today) - interval '12 months', date_trunc('month', v_today), interval '1 month') g
  ), counted as (
    select x.m, x.t, count(*) filter (where p.first_day <= x.m and (p.last_day is null or p.last_day >= x.m)) as start,
      count(*) filter (where p.first_day <= x.t and (p.last_day is null or p.last_day >= x.t)) as people,
      count(*) filter (where p.first_day between x.m and x.t) as joined, count(*) filter (where p.last_day between x.m and x.t) as gone
    from months x left join people p on true group by x.m, x.t
  ), hours as (
    select x.m, sum(c.contracted_hours) as contracted, count(*) filter (where coalesce(c.contracted_hours, 0) = 0) as none
    from months x join people p on p.first_day <= x.t and (p.last_day is null or p.last_day >= x.t)
    left join lateral private.contract_on(p.id, x.t) c on true group by x.m
  ), worked as (
    select date_trunc('month', te.clock_in_at at time zone 'Europe/London')::date as m,
      sum(greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int - coalesce(te.break_minutes_override,
        (select coalesce(sum(round(extract(epoch from (b.ended_at - b.started_at)) / 60)), 0)::int from public.time_breaks b where b.entry_id = te.id and b.ended_at is not null)))) as mins
    from public.time_entries te
    where v_time and te.organisation_id = p_org and te.clock_out_at is not null and te.status in ('completed', 'approved') and te.membership_id in (select p.id from people p)
      and te.clock_in_at >= (select min(x.m) from months x)::timestamp at time zone 'Europe/London' and te.clock_in_at < (v_today + 1)::timestamp at time zone 'Europe/London'
    group by 1
  ), sick as (
    select x.m, count(distinct (lr.membership_id, d::date)) as days
    from months x join public.leave_requests lr on lr.organisation_id = p_org and lr.status = 'approved' and lr.starts_on <= x.t and lr.ends_on >= x.m
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    cross join lateral generate_series(greatest(lr.starts_on, x.m), least(lr.ends_on, x.t), interval '1 day') d
    left join lateral private.contract_on(lr.membership_id, d::date) c on true
    where v_rota and lr.membership_id in (select p.id from people p) and private.leave_counts_on(c.working_days, lr.starts_on, lr.ends_on, d::date)
    group by x.m
  )
  select jsonb_agg(jsonb_build_object('month', c.m, 'start', c.start, 'people', c.people, 'joined', c.joined, 'left', c.gone, 'few', w.few,
           'contracted_hours', case when not w.few and h.contracted > 0 then h.contracted end, 'no_hours', case when not w.few then h.none end,
           'worked_minutes', case when not w.few then k.mins end, 'sick_days', case when not w.few and v_rota then coalesce(s.days, 0) end) order by c.m)
    into v_months
  from counted c cross join lateral (select least(c.start, c.people) < 5 as few) w
  left join hours h on h.m = c.m left join worked k on k.m = c.m left join sick s on s.m = c.m;

  with people as materialized (
    select m.id, coalesce(m.starts_on, (m.joined_at at time zone 'Europe/London')::date) as first_day, coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as last_day
    from public.memberships m where m.organisation_id = p_org and m.id in (select private.rls_hr_people('hr.view'))
  ), year as (select (v_today - interval '12 months' + interval '1 day')::date as f), gone as (
    select coalesce(r.reason, 'not_recorded') as reason, count(*) as n from people p cross join year y left join private.leaving_reasons r on r.membership_id = p.id
    where p.last_day between y.f and v_today group by 1
  )
  select jsonb_build_object('from', y.f, 'start', count(*) filter (where p.first_day <= y.f and (p.last_day is null or p.last_day >= y.f)),
           'end', count(*) filter (where p.first_day <= v_today and (p.last_day is null or p.last_day >= v_today)), 'leavers', count(*) filter (where p.last_day between y.f and v_today)),
         jsonb_build_object('left', (select coalesce(sum(g.n), 0) from gone g),
           'rows', case when (select sum(g.n) from gone g) >= 5 then (select coalesce(jsonb_agg(jsonb_build_object('reason', g.reason, 'n', g.n) order by g.n desc, g.reason), '[]') from gone g where g.n >= 5) end,
           'others', case when (select sum(g.n) from gone g) >= 5 then (select coalesce(sum(g.n), 0) from gone g where g.n < 5) end)
    into v_year, v_reasons
  from year y left join people p on true group by y.f;

  if private.hr_part_on(p_org, 'applicants') or exists (select 1 from private.hr_vacancies v where v.organisation_id = p_org) then
    select jsonb_build_object('n', count(*), 'days', round(avg(v.ended_on - v.opened_on))) into v_filled
    from private.hr_vacancies v
    where v.organisation_id = p_org and v.state = 'filled' and v.opened_on is not null and v.ended_on > (v_today - interval '12 months')::date and private.hr_place_ok(p_org, 'hr.view', v.location_id, v.department_id);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'level', g.level, 'title', g.title, 'due_on', g.due_on, 'state', g.state, 'team', null, 'helps', null,
           'by_name', g.by_name, 'at', g.created_at, 'can_change', v_all, 'mine', false,
           'updates', (select coalesce(jsonb_agg(jsonb_build_object('by_name', u.by_name, 'at', u.created_at, 'state', u.state, 'due_on', u.due_on, 'body', null) order by u.id desc), '[]')
                       from (select * from private.hr_goal_updates z where z.goal_id = g.id order by z.id desc limit 20) u))
         order by g.state in ('done', 'stopped'), g.due_on nulls last, g.id), '[]') into v_goals
  from private.hr_goals g
  where g.organisation_id = p_org and g.level = 'business' and g.area = 'people' and (g.state not in ('done', 'stopped') or coalesce(g.due_on, g.created_at::date) >= v_today - 365);

  return jsonb_build_object('today', v_today, 'whole', v_all, 'rota', v_rota, 'time', v_time, 'months', v_months, 'year', v_year, 'reasons', v_reasons, 'filled', v_filled, 'goals', v_goals);
end;
$$;

-- What the people the reader's pay.manage reaches cost in wages, month by month: Finance's own sum of wages (clocked hours, salaries, paid leave
-- and sick pay), without agency staff and employer costs. The last whole month is shown first; each other one only beside those already shown.
create function public.hr_plan_cost(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date; v_now date; v_mine uuid[]; v_shown jsonb := '[]'; v_out jsonb := '{}'; v_ids uuid[]; v_other uuid[]; v_pence numeric; v_unknown boolean; v_why text; v_month date; i int;
begin
  if p_org is null or not private.hr_can(p_org, 'pay.manage') or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  v_now := date_trunc('month', v_today);
  v_mine := array(select private.rls_hr_people('pay.manage'));
  foreach i in array array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0] loop
    v_month := (v_now - make_interval(months => i))::date;
    select coalesce(array_agg(distinct w.membership_id) filter (where w.wages_pence > 0), '{}'), sum(w.wages_pence), coalesce(bool_or(w.uncosted), false) into v_ids, v_pence, v_unknown
    from private.fin_wage_parts_to(p_org, v_month, 0, v_today) w where w.membership_id = any (v_mine) and not w.agency;
    v_why := case when cardinality(v_ids) = 0 then 'none' when cardinality(v_ids) < 5 then 'few' end;
    if v_why is null then
      for v_other in select array(select jsonb_array_elements_text(s)::uuid) from jsonb_array_elements(v_shown) s loop
        if (select count(*) from (select unnest(v_ids) as x) a full join (select unnest(v_other) as x) b using (x) where a.x is null or b.x is null) between 1 and 4 then v_why := 'near'; end if;
      end loop;
    end if;
    if v_why is null then v_shown := v_shown || jsonb_build_array(to_jsonb(v_ids)); end if;
    v_out := v_out || jsonb_build_object(v_month::text, jsonb_build_object('month', v_month, 'pence', case when v_why is null then (round(v_pence / 10000) * 10000)::bigint end,
      'why', v_why, 'unknown', case when v_why is null then v_unknown end));
  end loop;
  return (select jsonb_agg(e.value order by e.key) from jsonb_each(v_out) e);
end;
$$;

revoke all on function public.hr_add_hr_goal(uuid, text, date), public.hr_plan(uuid), public.hr_plan_cost(uuid) from public, anon;
grant execute on function public.hr_add_hr_goal(uuid, text, date), public.hr_plan(uuid), public.hr_plan_cost(uuid) to authenticated;
