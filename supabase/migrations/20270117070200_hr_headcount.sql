-- Taventra Hub · Headcount (plan "HR: the 7 pillars", task 21): the places planned for each position at each property, beside the people in
-- post and the open vacancies, and what the plan would cost.
--  * A plan starts in a month and goes on until the next change. It says positions, never people.
--  * The cost is the middle of the pay band and the employer costs Finance uses. Nobody's own pay is ever read. Only pay.manage at that
--    property gets it, for a whole year, to the nearest £100, never for fewer than five places, and no total that would give a hidden
--    line away. A position without a pay band has no cost: it says so, and there is no total.
--  * Into a budget (when Finance is on) only for somebody who may see pay and change that budget, while it is a draft, through Finance's own
--    function, so its rules and its hiding of wages hold. The budget then keeps its numbers: a later change of the plan is said, not made.
-- Test: supabase/tests/hr_plan_test.sql. Rollback: docs/rollback/2027-01-17-hr-plan.sql.
insert into private.hr_log_actions (action) values ('save_headcount'), ('headcount_to_budget') on conflict do nothing;

create table private.hr_headcount (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  position_id uuid not null,
  from_month date not null check (extract(day from from_month) = 1),
  places integer not null check (places between 0 and 1000),
  hours_week numeric(4, 1) not null check (hours_week between 1 and 80),
  pay_type text not null check (pay_type in ('hourly', 'salary')),
  department_id uuid,                                        -- where Finance puts the cost
  unique (location_id, position_id, from_month),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (position_id, organisation_id) references public.job_positions (id, organisation_id) on delete cascade,
  foreign key (department_id, organisation_id) references public.departments (id, organisation_id) on delete set null (department_id)
);
create index hr_headcount_org_idx on private.hr_headcount (organisation_id);
create index hr_headcount_location_idx on private.hr_headcount (location_id, organisation_id);
create index hr_headcount_position_idx on private.hr_headcount (position_id, organisation_id);
create index hr_headcount_department_idx on private.hr_headcount (department_id, organisation_id);

-- A budget whose wages came from the plan: a print of the plan and one of the lines as they were then, no amount
create table private.hr_headcount_budgets (
  budget_id uuid primary key references private.fin_budgets (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  plan_print text not null,
  lines_print text not null,
  at timestamptz not null default now(),
  by_name text not null check (char_length(by_name) between 1 and 200)
);
create index hr_headcount_budgets_org_idx on private.hr_headcount_budgets (organisation_id);
alter table private.hr_headcount enable row level security;
alter table private.hr_headcount_budgets enable row level security;
revoke all on private.hr_headcount, private.hr_headcount_budgets from public, anon, authenticated, service_role;

create function private.hr_headcount_print(p_location uuid, p_position uuid) returns text
language sql stable security definer set search_path = '' as $$
  select md5(string_agg(concat_ws('|', h.from_month, h.places, h.hours_week, h.pay_type, h.department_id), ',' order by h.from_month)) from private.hr_headcount h where h.location_id = p_location and h.position_id = p_position;
$$;

-- Each planned position, month by month. pence null: no pay band. The band is the one of today, or of the month when that is later.
create function private.hr_headcount_months(p_org uuid, p_from date, p_location uuid)
returns table (location_id uuid, position_id uuid, department_id uuid, pay_type text, month date, places integer, hours_week numeric, wage_pence numeric, employer_pence numeric)
language sql stable security definer set search_path = '' as $$
  select h.location_id, h.position_id, h.department_id, h.pay_type, m.month, h.places, h.hours_week, w.pence,
    e.ni_bp / 10000.0 * greatest(0, w.pence - e.ni_month_threshold_pence)
      + (case when private.module_enabled(p_org, 'finance') then (private.fin_settings_of(p_org)).pension_bp else 300 end) / 10000.0 * greatest(0, least(w.pence, e.pension_high_month_pence) - e.pension_low_month_pence)
  from (select (p_from + make_interval(months => g))::date as month from generate_series(0, 11) g) m
  cross join (select distinct x.location_id, x.position_id from private.hr_headcount x where x.organisation_id = p_org and (p_location is null or x.location_id = p_location)) k
  cross join lateral (select * from private.hr_headcount y where y.location_id = k.location_id and y.position_id = k.position_id and y.from_month <= m.month order by y.from_month desc limit 1) h
  left join lateral private.pay_band_on(h.position_id, h.location_id, h.pay_type, greatest((m.month + interval '1 month - 1 day')::date, private.org_today(p_org))) b on true
  cross join lateral (select case h.pay_type when 'hourly' then (b.min_pence + b.max_pence) / 2.0 * h.hours_week * 365 / 84 else (b.min_pence + b.max_pence) / 24.0 end as pence) w
  -- the rates of that month; before the first and after the last ones known, those
  left join lateral (select * from private.fin_employer_rates r order by (r.from_date <= m.month) desc, abs(r.from_date - m.month) limit 1) e on true;
$$;

create function public.hr_headcount(p_org uuid, p_year date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date; v_first int := 1; v_y date; v_now date; v_places uuid[]; v_pay uuid[]; v_rows jsonb; v_cost jsonb; v_until date; v_none int;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  if private.module_enabled(p_org, 'finance') then v_first := (private.fin_settings_of(p_org)).year_start_month; end if;
  -- always a whole year of the business: two views never overlap, so nothing can be taken from one another
  v_now := date_trunc('month', v_today);
  v_y := date_trunc('month', least(greatest(coalesce(p_year, v_today), v_today - 366), v_today + 731));
  v_y := (v_y - make_interval(months => (extract(month from v_y)::int - v_first + 12) % 12))::date;
  v_places := array(select l.id from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.hr_place_ok(p_org, 'hr.view', l.id, null));
  if private.hr_can(p_org, 'pay.manage') then
    v_pay := array(select l from unnest(v_places) l where private.hr_place_ok(p_org, 'pay.manage', l, null));
  end if;

  with post as (
    select a.location_id, a.position_id, count(*) as n from public.memberships m cross join lateral private.pay_position(m.id) a
    where m.organisation_id = p_org and m.deleted_at is null and coalesce(m.starts_on, v_today) <= v_today and (m.ends_on is null or m.ends_on >= v_today) and a.location_id = any (v_places)
    group by 1, 2
  ), hiring as (
    select v.location_id, v.position_id, sum(case when v.state = 'open' then greatest(0, v.places - private.hr_vacancy_hired(v.id)) else 0 end) as open,
      sum((select count(*) from private.hr_applicants a where a.vacancy_id = v.id and a.stage = 'hired' and a.joined_on is null)) as coming
    from private.hr_vacancies v where v.organisation_id = p_org and v.state in ('open', 'filled', 'closed') and v.location_id = any (v_places) group by 1, 2
  ), plan as materialized (
    select * from private.hr_headcount_months(p_org, v_y, null) h where h.location_id = any (v_places)
  ), keys as (
    select location_id, position_id from post union select location_id, position_id from hiring where open + coming > 0 union select h.location_id, h.position_id from private.hr_headcount h where h.location_id = any (v_places)
  ), cost as (
    -- places: the fewest of the months that have any
    select p.location_id, p.position_id, min(p.places) filter (where p.places > 0) as fewest, bool_or(p.places > 0 and p.wage_pence is null) as no_band,
      sum(p.places * (p.wage_pence + p.employer_pence)) as pence
    from plan p where p.location_id = any (v_pay) group by 1, 2
  ), judged as (
    select c.*, case when c.fewest is null then 'none' when c.no_band then 'no_band' when c.fewest < 5 then 'few' end as why from cost c
  ), total as (
    select case when not exists (select 1 from judged where why is distinct from 'none') then 'none' when exists (select 1 from judged where why = 'no_band') then 'no_band'
        when (select min(x.n) from (select sum(p.places) as n from plan p join judged j using (location_id, position_id) group by p.month) x where x.n > 0) < 5
          -- what is left when the shown lines are taken away is five places or none
          or (select min(x.n) from (select sum(p.places) as n from plan p join judged j using (location_id, position_id) where j.why = 'few' group by p.month) x where x.n > 0) < 5 then 'few' end as why
  )
  select coalesce(jsonb_agg(jsonb_build_object('location_id', k.location_id, 'place', l.name, 'position_id', k.position_id, 'position', j.name,
             'in_post', coalesce(post.n, 0), 'open', coalesce(h.open, 0), 'coming', coalesce(h.coming, 0), 'seen', private.hr_headcount_print(k.location_id, k.position_id),
             'department_id', d.department_id, 'hours_week', d.hours_week, 'pay_type', d.pay_type,
             'now', (select x.places from private.hr_headcount x where x.location_id = k.location_id and x.position_id = k.position_id and x.from_month <= v_now order by x.from_month desc limit 1),
             'planned', (select jsonb_agg(case when p.places is not null then jsonb_build_object('places', p.places, 'hours', p.places * p.hours_week) end order by g)
                         from generate_series(0, 11) g left join plan p on p.location_id = k.location_id and p.position_id = k.position_id and p.month = (v_y + make_interval(months => g))::date),
             'changes', (select coalesce(jsonb_agg(jsonb_build_object('from', x.from_month, 'places', x.places) order by x.from_month), '[]') from private.hr_headcount x where x.location_id = k.location_id and x.position_id = k.position_id))
           || case when k.location_id = any (v_pay) then jsonb_build_object('cost', case when c.why is null then (round(c.pence / 10000) * 10000)::bigint end, 'cost_why', case when c.location_id is null then 'none' else c.why end) else '{}' end
           order by l.name, j.name, k.position_id), '[]'),
         case when cardinality(v_pay) > 0 then (select jsonb_build_object('why', t.why, 'total', case when t.why is null then (select (round(sum(z.pence) / 10000) * 10000)::bigint from judged z) end) from total t) end
    into v_rows, v_cost
  from keys k join public.locations l on l.id = k.location_id join public.job_positions j on j.id = k.position_id
  left join post using (location_id, position_id) left join hiring h using (location_id, position_id) left join judged c using (location_id, position_id)
  left join lateral (select * from private.hr_headcount x where x.location_id = k.location_id and x.position_id = k.position_id order by x.from_month desc limit 1) d on true;

  select count(*) into v_none from public.memberships m
  where m.organisation_id = p_org and m.deleted_at is null and coalesce(m.starts_on, v_today) <= v_today and (m.ends_on is null or m.ends_on >= v_today)
    and m.id in (select private.rls_hr_people('hr.view')) and not exists (select 1 from private.pay_position(m.id));
  select max(r.to_date) into v_until from private.fin_employer_rates r;
  return jsonb_build_object('year', v_y, 'today', v_today, 'finance', private.module_enabled(p_org, 'finance'), 'no_position', v_none, 'rows', v_rows,
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name), '[]') from public.locations l where l.id = any (v_places)),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name), '[]') from public.job_positions x where x.organisation_id = p_org and x.archived_at is null),
    'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'location_id', x.location_id) order by x.name), '[]') from public.departments x
                    where x.organisation_id = p_org and x.archived_at is null and (x.location_id is null or x.location_id = any (v_places))))
    || case when v_cost is not null then jsonb_build_object('cost', v_cost || jsonb_build_object('rates_until', case when v_until < (v_y + interval '1 year')::date then v_until end)) else '{}' end;
end;
$$;

-- From a month on. p_places null takes that month's change out again.
create function public.hr_save_headcount(p_org uuid, p_location uuid, p_position uuid, p_month date, p_places integer, p_hours numeric, p_pay_type text, p_department uuid, p_seen text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_month date := date_trunc('month', p_month); v_today date;
begin
  if p_org is null or not private.hr_can(p_org, 'hr.view') then raise exception 'You cannot see this.' using errcode = '42501'; end if;
  v_today := private.org_today(p_org);
  -- one answer for what isn't there, what belongs to another business and what is out of reach
  if p_location is null or p_position is null or not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org and l.archived_at is null)
     or not private.hr_place_ok(p_org, 'hr.view', p_location, null) or not exists (select 1 from public.job_positions j where j.id = p_position and j.organisation_id = p_org)
     or p_department is not null and not exists (select 1 from public.departments d where d.id = p_department and d.organisation_id = p_org and coalesce(d.location_id, p_location) = p_location) then
    raise exception 'Not found.' using errcode = 'P0002';
  end if;
  if v_month is null or v_month < v_today - 366 or v_month > v_today + 1096 then raise exception 'Choose a month up to three years ahead.' using errcode = 'P0001'; end if;
  perform 1 from public.locations l where l.id = p_location for no key update;
  if p_seen is null and private.hr_headcount_print(p_location, p_position) is not null then
    raise exception 'This position already has a plan at this property. Open it in the list to change it.' using errcode = 'P0001';
  end if;
  if private.hr_headcount_print(p_location, p_position) is distinct from p_seen then
    raise exception 'Somebody else has changed this since you opened it. Load the page again.' using errcode = 'P0001';
  end if;
  if p_places is null then
    delete from private.hr_headcount h where h.location_id = p_location and h.position_id = p_position and h.from_month = v_month;
  else
    if p_places not between 0 and 1000 or p_hours is null or p_hours not between 1 and 80 or p_pay_type is null or p_pay_type not in ('hourly', 'salary') then
      raise exception 'Please check the details and try again.' using errcode = 'P0001';
    end if;
    if (select count(*) from private.hr_headcount h where h.location_id = p_location and h.position_id = p_position) >= 60 then raise exception 'Please check the details and try again.' using errcode = 'P0001'; end if;
    insert into private.hr_headcount as h (organisation_id, location_id, position_id, from_month, places, hours_week, pay_type, department_id)
    values (p_org, p_location, p_position, v_month, p_places, p_hours, p_pay_type, p_department)
    on conflict (location_id, position_id, from_month) do update set places = excluded.places, hours_week = excluded.hours_week, pay_type = excluded.pay_type, department_id = excluded.department_id;
  end if;
  perform private.hr_log(p_org, null, 'save_headcount', null);
end;
$$;

-- The plan as the wages of a budget. Without p_accept nothing changes: it says what would, and whether the plan has changed since last time.
create function public.hr_headcount_to_budget(p_org uuid, p_budget uuid, p_accept boolean default false, p_seen text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b private.fin_budgets; r private.hr_headcount_budgets; v_lines jsonb; v_missing jsonb; v_total bigint; v_fewest int; v_print text; v_now text; v_seen text; v_why text; v_until date;
begin
  if p_org is null or not coalesce(private.hr_can(p_org, 'pay.manage') and private.fin_sees_pay(p_org) and private.fin_can(p_org, 'finance.budget'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  b := private.require_budget(p_org, p_budget);
  if not private.fin_budget_can(b, 'finance.budget') then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;

  with m as materialized (select h.*, coalesce(private.fin_department_area(h.department_id), 'shared') as area from private.hr_headcount_months(p_org, b.year_start, b.location_id) h),
  a as (select x.area, x.month, sum(x.places * x.wage_pence) as w, sum(x.places * x.employer_pence) as e from m x group by 1, 2),
  l as (select a.area, y.line, jsonb_agg(case when a2.month is not null then round(case y.line when 'wages' then a2.w else a2.e end)::bigint end order by g.g) as months
        from (select distinct area from a) a cross join (values ('wages'), ('employer_costs')) y(line) cross join generate_series(0, 11) g
        left join a a2 on a2.area = a.area and a2.month = (b.year_start + make_interval(months => g.g))::date group by 1, 2)
  select (select jsonb_agg(jsonb_build_object('area', l.area, 'line', l.line, 'months', l.months) order by l.area, l.line) from l),
         (select jsonb_agg(distinct j.name) from m x join public.job_positions j on j.id = x.position_id where x.places > 0 and x.wage_pence is null),
         (select min(z.n) from (select sum(x.places) as n from m x group by x.month) z where z.n > 0) into v_lines, v_missing, v_fewest;
  v_print := md5(coalesce(v_lines::text, ''));
  v_total := (select sum(n::bigint) from jsonb_array_elements(v_lines) x, jsonb_array_elements_text(x -> 'months') n);
  v_seen := md5(v_print || b.revision);
  select max(e.to_date) into v_until from private.fin_employer_rates e;
  v_why := case when b.status <> 'draft' then 'not_draft' when v_fewest is null then 'no_plan' when v_missing is not null then 'no_band' when v_fewest < 5 then 'few' end;

  if p_accept then
    if v_why is not null then raise exception 'The headcount plan can''t be used for this budget as it is now. Load the page again to see why.' using errcode = 'P0001'; end if;
    if p_seen is distinct from v_seen then raise exception 'The plan or the budget has changed since you opened this. Load the page again.' using errcode = 'P0001'; end if;
    perform public.fin_save_budget_lines(p_org, p_budget, (
      select jsonb_agg(z.x) from (
        select x || jsonb_build_object('how', 'typed', 'seen', (select max(l.revision) from private.fin_budget_lines l where l.budget_id = b.id and l.area = x ->> 'area' and l.line = x ->> 'line')) as x from jsonb_array_elements(v_lines) x
        union all
        select jsonb_build_object('area', l.area, 'line', l.line, 'remove', true, 'seen', max(l.revision)) from private.fin_budget_lines l
        where l.budget_id = b.id and l.line in ('wages', 'employer_costs') and not exists (select 1 from jsonb_array_elements(v_lines) x where x ->> 'area' = l.area and x ->> 'line' = l.line) group by l.area, l.line) z));
  end if;
  select md5(coalesce(string_agg(concat_ws('|', l.area, l.line, l.month, l.base_pence, l.how), ',' order by l.area, l.line, l.month), '')) into v_now
  from private.fin_budget_lines l where l.budget_id = b.id and l.line in ('wages', 'employer_costs');
  if p_accept then
    insert into private.hr_headcount_budgets as h (budget_id, organisation_id, plan_print, lines_print, by_name) values (b.id, p_org, v_print, v_now, private.my_name())
    on conflict (budget_id) do update set plan_print = excluded.plan_print, lines_print = excluded.lines_print, at = now(), by_name = excluded.by_name;
    perform private.hr_log(p_org, null, 'headcount_to_budget', null);
  end if;
  select * into r from private.hr_headcount_budgets h where h.budget_id = b.id;
  return jsonb_build_object('why', v_why, 'missing', case when v_why = 'no_band' then v_missing end, 'total', case when v_why is null then v_total end, 'seen', v_seen,
    'replaces', exists (select 1 from private.fin_budget_lines l where l.budget_id = b.id and l.line in ('wages', 'employer_costs') and l.amount_pence is not null),
    'rise', exists (select 1 from private.fin_budget_drivers d where d.budget_id = b.id and d.driver = 'pay_rise' and d.value > 0),
    'rates_until', case when v_until < (b.year_start + interval '1 year')::date then v_until end,
    'on', r.at, 'by', r.by_name, 'changed', r.plan_print is distinct from v_print, 'edited', r.lines_print is distinct from v_now);
end;
$$;

revoke all on function private.hr_headcount_print(uuid, uuid), private.hr_headcount_months(uuid, date, uuid) from public, anon, authenticated;
revoke all on function public.hr_headcount(uuid, date), public.hr_save_headcount(uuid, uuid, uuid, date, integer, numeric, text, uuid, text), public.hr_headcount_to_budget(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.hr_headcount(uuid, date), public.hr_save_headcount(uuid, uuid, uuid, date, integer, numeric, text, uuid, text), public.hr_headcount_to_budget(uuid, uuid, boolean, text) to authenticated;
