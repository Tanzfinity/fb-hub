-- Taventra Hub · Finance Part 2 (1/9): what the first screens are worked out from (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 0A.
--
--  * public.fin_so_far(): for one month, what each property sold and paid up to the last day with sales, and what a usual week
--    looks like there. A month that is not over is compared with the same part of its budget (src/modules/finance/month-so-far.ts).
--    - last_day: yesterday, or the day before the first one whose usual sales have not arrived when nothing arrived after it. Days without
--      sales before it are named in "missing", never counted as £0. Today is not over, so it never counts.
--    - streams: only sales that come by day (takings). A month typed as one amount, or from the accounts, has no days: it is not here.
--      weekday: the average of each weekday (Monday first) over the 13 weeks before the month; null with sales in fewer than 4 weeks.
--    - wages: clocked pay up to the same day, for people with pay access and nobody else. "See wage totals" opens closed months only, so
--      a month that is going on says null to them: a total that changes every day would give one person's pay away.
--  * private.fin_wage_parts_to() and private.fin_wage_rows_to() are the wage calculation up to a day. The month's own functions call them
--    with no day, so there is one calculation. Up to a day, a salary and the monthly National Insurance and pension limits count
--    for that share of the month's days.
--  * Three settings: from how much a difference is listed under "Needs you", which groups are left out of the profit that a
--    property's manager controls, and which first screen a role opens with. The last one is a preference and gives no access.
-- Tests: supabase/tests/fin_views_test.sql, and every earlier Finance suite.

alter table private.fin_settings
  add column needs_you_from_pence bigint not null default 25000 check (needs_you_from_pence between 0 and 100000000),
  add column site_profit_leaves_out text[] not null default '{property}' check (site_profit_leaves_out <@ array['shared', 'property']),
  add column first_views jsonb not null default '{}' check (jsonb_typeof(first_views) = 'object');

create or replace function private.fin_settings_of(p_org uuid)
returns private.fin_settings
language plpgsql stable security definer set search_path = '' as $$
declare s private.fin_settings;
begin
  select * into s from private.fin_settings x where x.organisation_id = p_org;
  if not found then
    s.organisation_id := p_org; s.data_in := 'typed'; s.year_start_month := 1; s.day_ends_at := '05:00';
    s.min_pay_group := 5; s.pension_bp := 300; s.steps_done := '{}';
    s.needs_you_from_pence := 25000; s.site_profit_leaves_out := '{property}'; s.first_views := '{}';
  end if;
  return s;
end;
$$;

create or replace function public.fin_save_settings(p_org uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  s private.fin_settings;
  v_keys constant text[] := array['accounts_in', 'data_in', 'year_start_month', 'day_ends_at', 'capex_min_pence', 'min_pay_group', 'pension_bp', 'set_up', 'step_done',
                                  'needs_you_from_pence', 'site_profit_leaves_out', 'first_views'];
  v_changed text[];
  v_limit integer;
  v_pension integer;
begin
  perform private.require_finance(p_org, 'finance.manage', null);
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  if p ? 'first_views' then
    if jsonb_typeof(p -> 'first_views') is distinct from 'object' or exists (
         select 1 from jsonb_each(p -> 'first_views') v
         where jsonb_typeof(v.value) <> 'string' or v.value #>> '{}' <> all (array['month', 'week', 'business', 'work'])
            or not exists (select 1 from public.roles r where r.organisation_id = p_org and r.id::text = v.key)) then
      raise exception 'Those settings are not valid.' using errcode = '22023';
    end if;
  end if;
  if p ? 'site_profit_leaves_out' and jsonb_typeof(p -> 'site_profit_leaves_out') is distinct from 'array' then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  perform private.fin_ensure_company(p_org);
  insert into private.fin_settings (organisation_id) values (p_org) on conflict do nothing;
  select * into s from private.fin_settings x where x.organisation_id = p_org for update;
  select array_agg(k order by k) into v_changed from jsonb_object_keys(p) k;
  begin
    update private.fin_settings x set
      accounts_in = case when p ? 'accounts_in' then p ->> 'accounts_in' else x.accounts_in end,
      data_in = case when p ? 'data_in' then p ->> 'data_in' else x.data_in end,
      year_start_month = case when p ? 'year_start_month' then (p ->> 'year_start_month')::integer else x.year_start_month end,
      day_ends_at = case when p ? 'day_ends_at' then (p ->> 'day_ends_at')::time else x.day_ends_at end,
      capex_min_pence = case when p ? 'capex_min_pence' then (p ->> 'capex_min_pence')::bigint else x.capex_min_pence end,
      min_pay_group = case when p ? 'min_pay_group' then (p ->> 'min_pay_group')::integer else x.min_pay_group end,
      pension_bp = case when p ? 'pension_bp' then (p ->> 'pension_bp')::integer else x.pension_bp end,
      needs_you_from_pence = case when p ? 'needs_you_from_pence' then (p ->> 'needs_you_from_pence')::bigint else x.needs_you_from_pence end,
      site_profit_leaves_out = case when p ? 'site_profit_leaves_out' then array(select jsonb_array_elements_text(p -> 'site_profit_leaves_out')) else x.site_profit_leaves_out end,
      first_views = case when p ? 'first_views' then p -> 'first_views' else x.first_views end,
      set_up_at = case when coalesce((p ->> 'set_up')::boolean, false) then coalesce(x.set_up_at, now()) else x.set_up_at end,
      steps_done = case when p ? 'step_done' and p ->> 'step_done' <> all (x.steps_done) then x.steps_done || (p ->> 'step_done') else x.steps_done end,
      updated_by = (select auth.uid()), updated_at = now()
    where x.organisation_id = p_org returning x.min_pay_group, x.pension_bp into v_limit, v_pension;
  exception
    when check_violation or not_null_violation or data_exception then
      raise exception 'Those settings are not valid.' using errcode = '22023';
  end;
  -- A lower number shows more pay. Compared as saved, so that no way of writing the number gets round it.
  if v_limit < s.min_pay_group and private.fin_sees_pay(p_org) is not true then
    raise exception 'Only somebody who can see pay can lower this number. It is % now.', s.min_pay_group using errcode = '22023';
  end if;
  -- The percentage is in every wage total: two months at different ones, taken from one another, gave one person's pay.
  if v_pension <> s.pension_bp and private.fin_sees_pay(p_org) is not true then
    raise exception 'Only somebody who can see pay can change the pension percentage. It is % now.', (s.pension_bp / 100.0)::float8 || '%' using errcode = '22023';
  end if;
  if p ?| array['day_ends_at', 'pension_bp'] then
    perform private.fin_mark_stale(p_org, true, null, null, null);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_settings', null, v_changed);
end;
$$;

-- As private.fin_wage_parts() was in 20270110100050, up to p_last (null: the whole month).
create function private.fin_wage_parts_to(p_org uuid, p_month date, p_pension_bp integer, p_last date)
returns table (location_id uuid, membership_id uuid, area text, wages_pence numeric, employer_pence numeric, agency boolean,
               uncosted boolean, no_department boolean, minutes bigint)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with months as (
    select date_trunc('month', p_month)::date as m0, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m1
  ), cfg as (
    select m.m0, m.m1, u.last, (u.last - m.m0 + 1)::numeric / (m.m1 - m.m0 + 1) as so_far, m.m1 - m.m0 + 1 as days, m.m0::timestamp at time zone 'Europe/London' as t0,
      (u.last + 1)::timestamp at time zone 'Europe/London' as t1, coalesce(p_pension_bp, (private.fin_settings_of(p_org)).pension_bp) as pension_bp,
      (select case when count(*) = 1 then (array_agg(l.id))[1] end from public.locations l
       where l.organisation_id = p_org and (l.archived_at is null or l.archived_at >= m.m0::timestamp at time zone 'Europe/London')) as only_location
    from months m cross join lateral (select least(m.m1, coalesce(p_last, m.m1)) as last) u
    where u.last >= m.m0
  ), property as materialized (
    -- open for at least part of the month
    select l.id from cfg c join public.locations l on l.organisation_id = p_org and (l.archived_at is null or l.archived_at >= c.t0)
  ), dep as materialized (
    select d.id, private.fin_department_area(d.id) as area from public.departments d where d.organisation_id = p_org
  ), person as materialized (
    select m.id,
      -- a start date nobody entered is only the day the person was added to Taventra: an earlier pay rate counts then
      case when sp.start_date is not null or m.starts_on <> (m.joined_at at time zone 'Europe/London')::date then m.starts_on
           else least(m.starts_on, (select min(pr.effective_from) from private.pay_rates pr where pr.membership_id = m.id)) end as starts_on,
      coalesce(m.ends_on, case when m.deleted_at is not null then (m.deleted_at at time zone 'Europe/London')::date
                               when m.status <> 'active' then (m.updated_at at time zone 'Europe/London')::date end) as last_day,
      coalesce(sp.employment_type = 'agency', false) as agency,
      -- under 21, or an apprentice under 25, on the last day of the month
      coalesce(pd.date_of_birth > (c.m1 - interval '21 years')
               or (sp.employment_type = 'apprentice' and pd.date_of_birth > (c.m1 - interval '25 years')), false) as reduced_ni
    from cfg c join public.memberships m on m.organisation_id = p_org
    left join public.staff_profiles sp on sp.membership_id = m.id
    left join private.staff_personal pd on pd.membership_id = m.id
  ), place as materialized (
    -- each person's main department at each property, and their main property
    select distinct on (ea.membership_id, ea.location_id) ea.membership_id, ea.location_id, dep.area,
      first_value(ea.location_id) over (partition by ea.membership_id order by ea.is_primary desc, ea.created_at, ea.id) as main_location
    from public.employee_assignments ea join property on property.id = ea.location_id left join dep on dep.id = ea.department_id
    where ea.organisation_id = p_org
    order by ea.membership_id, ea.location_id, ea.is_main_department desc, (ea.department_id is not null) desc, ea.is_primary desc, ea.created_at, ea.id
  ), entry as (
    select te.membership_id, coalesce(op.id, mp.main_location, c.only_location) as location_id, coalesce(sd.area, pl.area, 'shared') as area, sd.area is null and pl.area is null as no_dep,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins,
      (te.clock_in_at at time zone 'Europe/London')::date as day
    from cfg c
    join public.time_entries te on te.organisation_id = p_org and te.clock_in_at >= c.t0 and te.clock_in_at < c.t1
      and te.clock_out_at is not null and te.status in ('completed', 'approved')
    left join property op on op.id = te.location_id
    left join lateral (select p.main_location from place p where p.membership_id = te.membership_id limit 1) mp on op.id is null
    left join public.shifts sh on sh.id = te.shift_id
    left join dep sd on sd.id = sh.department_id
    left join place pl on pl.membership_id = te.membership_id and pl.location_id = te.location_id
  ), rate as materialized (
    -- the rate in force between two dates; of two set for the same day, the later one counts (as private.rate_on)
    select pr.membership_id, pr.pay_type, pr.amount_pence, pr.effective_from as from_day,
      coalesce(lead(pr.effective_from) over (partition by pr.membership_id order by pr.effective_from, pr.created_at) - 1, 'infinity'::date) as to_day
    from private.pay_rates pr where pr.organisation_id = p_org
  ), rolled as materialized (
    select g::date as day from cfg c cross join generate_series(c.m0, c.last, interval '1 day') g where private.rolled_up_on(p_org, g::date)
  ), clocked as materialized (
    -- joins, not a function for each entry: a busy month has thousands
    select e.membership_id, e.location_id, e.area, bool_or(e.no_dep) as no_dep, sum(e.mins) as mins, bool_or(r.pay_type is null) as uncosted,
      coalesce(sum(e.mins * r.amount_pence / 60.0
        * case when d.day is not null and private.holiday_basis(e.membership_id, e.day) = 'irregular' then 1.1207 else 1 end)
        filter (where r.pay_type = 'hourly'), 0) as pence
    from entry e
    left join rate r on r.membership_id = e.membership_id and e.day between r.from_day and r.to_day
    left join rolled d on d.day = e.day
    group by e.membership_id, e.location_id, e.area
  ), extra as (
    -- salaries: a twelfth of the year, for the days of the month in contract that were not unpaid leave
    select r.membership_id, r.amount_pence / 12.0 * greatest(0, d.last_day - d.first_day + 1 - coalesce(u.days, 0)) / c.days as pence, false as uncosted
    from cfg c join rate r on r.pay_type = 'salary' and r.from_day <= c.last and r.to_day >= c.m0
    join person p on p.id = r.membership_id
    cross join lateral (select greatest(r.from_day, coalesce(p.starts_on, c.m0), c.m0) as first_day, least(r.to_day, coalesce(p.last_day, c.last), c.last) as last_day) d
    left join lateral (
      select count(distinct g)::int as days from public.leave_requests lr join public.leave_types lt on lt.id = lr.leave_type_id
      cross join generate_series(greatest(lr.starts_on, d.first_day)::timestamp, least(lr.ends_on, d.last_day)::timestamp, interval '1 day') g
      where lr.membership_id = r.membership_id and lr.organisation_id = p_org and lr.status = 'approved' and lt.pay_type = 'unpaid' and lr.start_time is null
        and lr.starts_on <= d.last_day and lr.ends_on >= d.first_day) u on true
    union all
    -- in contract before the first pay rate, and that rate is a salary: nobody knows what these days cost
    select r.membership_id, 0, true
    from cfg c join (select distinct on (x.membership_id) x.* from rate x order by x.membership_id, x.from_day) r on r.pay_type = 'salary' and r.from_day > c.m0
    join person p on p.id = r.membership_id
    where p.starts_on <= c.last and p.starts_on < r.from_day and coalesce(p.last_day, c.last) >= greatest(p.starts_on, c.m0)
    union all
    -- paid leave of hourly people, priced as the payroll file does (irregular hours at the 52-week average)
    select l.membership_id, l.minutes * l.multiplier / 60.0 * case
        when private.holiday_basis(l.membership_id, l.leave_date) = 'irregular' and not private.rolled_up_on(p_org, l.leave_date)
        then coalesce((select h.rate_pence from private.holiday_rate(l.membership_id, c.m0) h), r.amount_pence) else r.amount_pence end, false
    from cfg c cross join lateral private.paid_leave_days(p_org, c.m0, c.last) l
    cross join lateral private.rate_on(l.membership_id, l.leave_date) r
    where r.pay_type = 'hourly'
    union all
    -- sick pay of hourly people, unless the business already pays sick days as leave
    select s.membership_id, s.ssp_pence, false
    from cfg c cross join lateral private.ssp_estimate(p_org, c.m0, c.last) s
    cross join lateral private.rate_on(s.membership_id, c.last) r
    where s.ssp_pence > 0 and r.pay_type = 'hourly'
      and not exists (select 1 from public.leave_types lt where lt.organisation_id = p_org and lt.system_key = 'sick' and lt.pay_type = 'paid')
  ), extras as (
    select x.membership_id, sum(x.pence) as pence, bool_or(x.uncosted) as uncosted from extra x
    group by x.membership_id having sum(x.pence) > 0 or bool_or(x.uncosted)
  ), part as (
    select k.membership_id, k.location_id, k.area, k.no_dep, k.uncosted or coalesce(x.uncosted, false) as uncosted,
      k.mins, k.pence + case when sum(k.mins) over w > 0 then coalesce(x.pence, 0) * k.mins / sum(k.mins) over w
                     else coalesce(x.pence, 0) / count(*) over w end as pence
    from clocked k left join extras x on x.membership_id = k.membership_id
    window w as (partition by k.membership_id)
    union all
    select x.membership_id, coalesce(pl.location_id, c.only_location), coalesce(pl.area, 'shared'), pl.area is null, x.uncosted, 0, x.pence
    from cfg c cross join extras x
    left join place pl on pl.membership_id = x.membership_id and pl.location_id = pl.main_location
    where not exists (select 1 from clocked k where k.membership_id = x.membership_id)
  ), costed as (
    select q.*, p.agency, sum(q.pence) over (partition by q.membership_id) as gross, p.reduced_ni
    from part q join person p on p.id = q.membership_id
  )
  select q.location_id, q.membership_id, q.area, q.pence,
    case when q.agency then 0 when q.gross = 0 then 0
         else (e.ni_bp / 10000.0 * greatest(0, q.gross - c.so_far * case when q.reduced_ni then e.ni_upper_month_pence else e.ni_month_threshold_pence end)
               + c.pension_bp / 10000.0 * greatest(0, least(q.gross, c.so_far * e.pension_high_month_pence) - c.so_far * e.pension_low_month_pence)) * q.pence / q.gross end,
    q.agency, q.uncosted, q.no_dep, q.mins
  from cfg c cross join costed q
  left join private.fin_employer_rates e on c.m1 between e.from_date and e.to_date
  where q.pence <> 0 or q.uncosted;
$$;

create or replace function private.fin_wage_parts(p_org uuid, p_month date, p_pension_bp integer default null)
returns table (location_id uuid, membership_id uuid, area text, wages_pence numeric, employer_pence numeric, agency boolean,
               uncosted boolean, no_department boolean, minutes bigint)
language sql stable security definer set search_path = '' as $$
  select * from private.fin_wage_parts_to(p_org, p_month, p_pension_bp, null);
$$;

create function private.fin_wage_rows_to(p_org uuid, p_location uuid, p_month date, p_pension_bp integer, p_last date)
returns table (area text, line text, pence bigint, status text, source text)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with o as (
    select (select s.owner = 'clock' and s.connected from private.fin_source(p_org, p_location, 'wages', p_month) s) as wages,
           (select s.owner = 'clock' and s.connected from private.fin_source(p_org, p_location, 'agency', p_month) s) as agency
  ), w as materialized (
    select x.* from o cross join lateral private.fin_wage_parts_to(p_org, p_month, p_pension_bp, p_last) x
    where (o.wages or o.agency) and x.location_id is not distinct from p_location and case when x.agency then o.agency else o.wages end
  ), a as (
    select w.area, w.agency, sum(w.wages_pence) as pence, bool_or(w.uncosted) as uncosted,
      sum(w.employer_pence) as employer, bool_or(w.employer_pence is null) as no_rates, bool_or(w.no_department) as no_department
    from w group by w.area, w.agency
  )
  select a.area, case when a.agency then 'agency' else 'wages' end, case when not a.uncosted then round(a.pence)::bigint end,
    case when a.uncosted then 'missing' else 'estimate' end, case when a.no_department then 'clock_no_department' else 'clock' end
  from a
  union all
  select a.area, 'employer_costs', case when not (a.uncosted or a.no_rates) then round(a.employer)::bigint end,
    case when a.uncosted or a.no_rates then 'missing' else 'estimate' end, 'clock'
  from a where not a.agency;
$$;

create or replace function private.fin_wage_rows(p_org uuid, p_location uuid, p_month date, p_pension_bp integer default null)
returns table (area text, line text, pence bigint, status text, source text)
language sql stable security definer set search_path = '' as $$
  select * from private.fin_wage_rows_to(p_org, p_location, p_month, p_pension_bp, null);
$$;

create function public.fin_so_far(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  -- the last day that is over: the day before the month when none is
  v_over date;
  v_ends time;
  v_pay boolean;
  v_last date;
  v_most date;
  v_missing jsonb;
  v_streams jsonb;
  v_places jsonb := '[]';
  z record;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_month, p_month, 1);
  v_over := greatest(m0 - 1, least(m1, private.org_today(p_org) - 1));
  v_ends := (private.fin_settings_of(p_org)).day_ends_at;
  v_pay := coalesce(private.fin_sees_pay(p_org), false);

  for z in select x.location_id as id from private.fin_scope(p_org, p_location, m0, m0) x order by x.location_id nulls last loop
    if z.id is null then
      -- the business itself sells nothing by day: its pay goes as far as the property that is furthest
      v_last := coalesce(v_most, v_over);
      v_missing := '[]'; v_streams := '[]';
    else
      with kinds as (
        select k.k, 'sales_' || k.k as line, k.n
        from unnest(array['rooms', 'food_drink', 'events', 'spa', 'other']) with ordinality k(k, n)
        cross join lateral private.fin_source(p_org, z.id, 'sales_' || k.k, m0) f
        where (f.owner = 'takings' or (f.owner = 'typed' and not f.chosen))
          and (f.chosen or not exists (select 1 from private.fin_sales s where s.location_id = z.id and s.figure = 'sales_' || k.k and s.month = m0))
          and not exists (select 1 from private.fin_sources h where h.location_id = z.id and h.figure = 'sales_' || k.k and h.from_day > m0 and h.from_day <= m1 and h.owner <> f.owner)
          and not private.fin_has_accounts(p_org, z.id, m0)
      ), sold as materialized (
        select k.line, k.n, t.day, sum(t.net_pence)::bigint as pence, count(distinct t.source) filter (where t.source <> 'manual' and not t.chosen) as systems
        from kinds k cross join lateral private.fin_takings(p_org, z.id, k.k, m0 - 91, v_over, v_ends) t
        group by k.line, k.n, t.day
      ), gone as materialized (
        select d.day, d.sales from private.fin_days_without_takings(p_org, z.id, m0) d where not private.fin_has_accounts(p_org, z.id, m0)
      ), l as materialized (
        select coalesce((select min(g.day) - 1 from gone g where g.day > coalesce((select max(s.day) from sold s where s.day >= m0), m0 - 1)), v_over) as day
      ), usual as (
        select s.line, jsonb_agg(coalesce(a.pence, 0) order by w) as weekday
        from (select x.line, min(x.day) as first_day from sold x where x.day < m0 group by x.line having count(distinct date_trunc('week', x.day)) >= 4) s
        cross join generate_series(1, 7) w
        left join lateral (
          select round(sum(coalesce(x.pence, 0)) / count(*))::bigint as pence
          from generate_series(s.first_day, m0 - 1, interval '1 day') d left join sold x on x.line = s.line and x.day = d::date
          where extract(isodow from d) = w and not exists (select 1 from private.fin_closed_days c where c.location_id = z.id and c.day = d::date)) a on true
        group by s.line
      ), stream as (
        select k.line, k.n, u.weekday, d.days, d.pence, d.systems
        from kinds k left join usual u on u.line = k.line
        left join lateral (select jsonb_agg(jsonb_build_object('day', s.day, 'pence', s.pence) order by s.day) as days, sum(s.pence)::bigint as pence, max(s.systems) as systems
                           from sold s where s.line = k.line and s.day between m0 and (select l.day from l)) d on true
        where u.weekday is not null or d.days is not null
      )
      select (select l.day from l),
        (select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'sales', g.sales) order by g.day), '[]') from gone g where g.day <= (select l.day from l)),
        -- two systems for the same sales: the business has to say which, so there is no amount
        (select coalesce(jsonb_agg(jsonb_build_object('line', s.line, 'pence', case when s.systems > 1 then null else coalesce(s.pence, 0) end,
                  'days', case when s.systems > 1 then '[]' else coalesce(s.days, '[]') end, 'weekday', s.weekday) order by s.n), '[]') from stream s)
      into v_last, v_missing, v_streams;
      v_most := greatest(v_most, v_last);
    end if;
    v_places := v_places || jsonb_build_object(
      'location_id', z.id, 'last_day', v_last, 'missing', v_missing, 'streams', v_streams,
      'closed', (select coalesce(jsonb_agg(c.day order by c.day), '[]') from private.fin_closed_days c where c.location_id = z.id and c.day between m0 and m1),
      'wages', case when v_pay then (
        select coalesce(jsonb_agg(jsonb_build_object('area', w.area, 'line', w.line, 'pence', w.pence, 'status', w.status, 'source', w.source) order by w.line, w.area), '[]')
        from private.fin_wage_rows_to(p_org, z.id, m0, null, v_last) w) end);
  end loop;
  return jsonb_build_object('month', m0, 'over_to', v_over, 'places', v_places);
end;
$$;

revoke all on function private.fin_wage_parts_to(uuid, date, integer, date), private.fin_wage_rows_to(uuid, uuid, date, integer, date),
  public.fin_so_far(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.fin_so_far(uuid, uuid, date) to authenticated;
