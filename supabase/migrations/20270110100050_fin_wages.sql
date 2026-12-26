-- Taventra Hub · Finance Part 1 (5/8): wages, employer costs and pay privacy (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 5.
--
-- Wages are an estimate from clocked hours and pay rates until payroll results are entered (Part 2).
--  * Hourly people: finished entries (approved or not) x the rate on the day of clocking in, plus the 12.07%
--    of rolled-up holiday pay where the business pays it, paid leave, and Statutory Sick Pay. Sick pay is
--    merged into wages, and never added where sick days are already paid as leave. Cover is already in the hours.
--  * Salaried people: a twelfth of the yearly salary, by days in contract for a part month; never their hours.
--    The contract starts on the start date entered for them, else on the day they joined or their first pay rate,
--    whichever is earlier. Days in contract before a first salary make the month "missing", not smaller.
--    Whole days of approved unpaid leave take their share of the calendar month off; part days do not.
--  * Part of the business: the shift's department, else the person's main department there, else "shared"
--    with the source clock_no_department. Salary, leave and sick pay follow the hours worked in the month,
--    else the main property and department. A property closed before the month is never chosen: another one of theirs,
--    else the only one that is open, else the business itself.
--  * Employer costs: worked out once for each person on all their pay in the business, then shared like the pay.
--    National Insurance uses the month's threshold, or the upper one for people under 21 (at the end of the
--    month) and apprentices under 25; without a date of birth the full rate applies. Pension is the business's
--    percentage of the pay between the qualifying limits, for everyone: opting out is not recorded.
--    The Employment Allowance (£10,500 a year) is NOT taken off and the apprenticeship levy is NOT added.
--    Weekly pay periods are not modelled.
--  * A month uses the rates in force on its last day (April 2026 uses the rates from 06/04/2026). A month with no
--    published rates says "missing": an old rate is never carried forward.
--  * Agency people: their own line without employer costs. The clock or bills, never both (private.fin_source, figure 'agency').
--  * Someone without a pay rate makes the wages of that part of the business "missing", not £0.
--
--  * Who may see any of this: 20270110100060_fin_periods.sql.
-- Tests: supabase/tests/fin_wages_test.sql.

create table private.fin_employer_rates (
  from_date date primary key,
  to_date date not null,
  ni_bp integer not null check (ni_bp between 0 and 10000),
  ni_month_threshold_pence bigint not null check (ni_month_threshold_pence >= 0),
  ni_upper_month_pence bigint not null check (ni_upper_month_pence >= ni_month_threshold_pence),
  pension_low_month_pence bigint not null check (pension_low_month_pence >= 0),
  pension_high_month_pence bigint not null check (pension_high_month_pence >= pension_low_month_pence),
  status text not null check (status in ('published')),
  source_url text not null check (source_url like 'https://www.gov.uk/%'),
  check (to_date > from_date)
);
alter table private.fin_employer_rates enable row level security;
revoke all on private.fin_employer_rates from public, anon, authenticated;
-- GOV.UK "Rates and thresholds for employers 2026 to 2027" (page updated 01/12/2026): employer National Insurance 15%,
-- secondary threshold £417 a month, upper secondary threshold (under 21, apprentices under 25) £4,189 a month.
-- Pension qualifying earnings £6,240 to £50,270 a year (https://www.gov.uk/workplace-pensions/what-you-your-employer-and-the-government-pay):
-- the page gives no monthly figures, so these are the yearly ones divided by 12, £520.00 and £4,189.17.
-- No 2027 to 2028 figures are published yet: add a new row in a new migration when they are.
insert into private.fin_employer_rates (from_date, to_date, ni_bp, ni_month_threshold_pence, ni_upper_month_pence,
  pension_low_month_pence, pension_high_month_pence, status, source_url)
values ('2026-04-06', '2027-04-05', 1500, 41700, 418900, 52000, 418917, 'published',
        'https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027');

-- One row for each person and part of the business at this property (null = people who belong to no property).
-- Pence are not rounded here: that happens once, for each stored row. Never return this to a browser.
create function private.fin_wage_people(p_org uuid, p_location uuid, p_month date)
returns table (membership_id uuid, area text, wages_pence numeric, employer_pence numeric, agency boolean,
               uncosted boolean, no_department boolean, minutes bigint)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with months as (
    select date_trunc('month', p_month)::date as m0, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m1
  ), cfg as (
    select m.m0, m.m1, m.m1 - m.m0 + 1 as days, m.m0::timestamp at time zone 'Europe/London' as t0,
      (m.m1 + 1)::timestamp at time zone 'Europe/London' as t1, (private.fin_settings_of(p_org)).pension_bp as pension_bp,
      (select case when count(*) = 1 then (array_agg(l.id))[1] end from public.locations l
       where l.organisation_id = p_org and (l.archived_at is null or l.archived_at >= m.m0::timestamp at time zone 'Europe/London')) as only_location
    from months m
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
    select g::date as day from cfg c cross join generate_series(c.m0, c.m1, interval '1 day') g where private.rolled_up_on(p_org, g::date)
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
    from cfg c join rate r on r.pay_type = 'salary' and r.from_day <= c.m1 and r.to_day >= c.m0
    join person p on p.id = r.membership_id
    cross join lateral (select greatest(r.from_day, coalesce(p.starts_on, c.m0), c.m0) as first_day, least(r.to_day, coalesce(p.last_day, c.m1), c.m1) as last_day) d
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
    where p.starts_on <= c.m1 and p.starts_on < r.from_day and coalesce(p.last_day, c.m1) >= greatest(p.starts_on, c.m0)
    union all
    -- paid leave of hourly people, priced as the payroll file does (irregular hours at the 52-week average)
    select l.membership_id, l.minutes * l.multiplier / 60.0 * case
        when private.holiday_basis(l.membership_id, l.leave_date) = 'irregular' and not private.rolled_up_on(p_org, l.leave_date)
        then coalesce((select h.rate_pence from private.holiday_rate(l.membership_id, c.m0) h), r.amount_pence) else r.amount_pence end, false
    from cfg c cross join lateral private.paid_leave_days(p_org, c.m0, c.m1) l
    cross join lateral private.rate_on(l.membership_id, l.leave_date) r
    where r.pay_type = 'hourly'
    union all
    -- sick pay of hourly people, unless the business already pays sick days as leave
    select s.membership_id, s.ssp_pence, false
    from cfg c cross join lateral private.ssp_estimate(p_org, c.m0, c.m1) s
    cross join lateral private.rate_on(s.membership_id, c.m1) r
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
  select q.membership_id, q.area, q.pence,
    case when q.agency then 0 when q.gross = 0 then 0
         else (e.ni_bp / 10000.0 * greatest(0, q.gross - case when q.reduced_ni then e.ni_upper_month_pence else e.ni_month_threshold_pence end)
               + c.pension_bp / 10000.0 * greatest(0, least(q.gross, e.pension_high_month_pence) - e.pension_low_month_pence)) * q.pence / q.gross end,
    q.agency, q.uncosted, q.no_dep, q.mins
  from cfg c cross join costed q
  left join private.fin_employer_rates e on c.m1 between e.from_date and e.to_date
  where q.location_id is not distinct from p_location and (q.pence <> 0 or q.uncosted);
$$;

create or replace function private.fin_wage_rows(p_org uuid, p_location uuid, p_month date)
returns table (area text, line text, pence bigint, status text, source text)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with o as (
    select (select s.owner = 'clock' and s.connected from private.fin_source(p_org, p_location, 'wages', p_month) s) as wages,
           (select s.owner = 'clock' and s.connected from private.fin_source(p_org, p_location, 'agency', p_month) s) as agency
  ), w as materialized (
    select x.* from o cross join lateral private.fin_wage_people(p_org, p_location, p_month) x
    where (o.wages or o.agency) and case when x.agency then o.agency else o.wages end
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

-- [1] to [63]: people other than agency staff in each set of parts of the business (rooms 1, food_drink 2, events 4, spa 8,
-- other 16, shared 32; 63 is all of them). Somebody who works in two parts is one person of the set. [64]: agency staff.
-- [65]: private.fin_account_people(). [66]: private.fin_typed_people(). Both are numbers that somebody entered, and null when nobody did.
-- [67]: people with an amount of pay recorded, agency staff included.
-- Somebody whose pay is known to be £0 is not paid; somebody whose pay is not known is counted.
create or replace function private.fin_pay_people(p_org uuid, p_location uuid, p_month date)
returns integer[]
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with w as materialized (select x.membership_id, x.area, x.agency, coalesce(x.wages_pence, 0) + coalesce(x.employer_pence, 0) > 0 as paid from private.fin_wage_people(p_org, p_location, p_month) x
                             where x.uncosted or coalesce(x.wages_pence, 0) + coalesce(x.employer_pence, 0) > 0),
  p as materialized (
    select w.membership_id, bit_or(1 << (array_position(array['rooms', 'food_drink', 'events', 'spa', 'other', 'shared'], w.area) - 1)) as parts
    from w where not w.agency group by w.membership_id
  )
  select array(select (select count(*) from p where p.parts & s.s <> 0)::integer from generate_series(1, 63) s(s) order by s.s)
    || (select count(distinct w.membership_id) from w where w.agency)::integer
    || private.fin_account_people(p_org, p_location, p_month)
    || private.fin_typed_people(p_org, p_location, date_trunc('month', p_month)::date)
    || (select count(distinct w.membership_id) from w where w.paid)::integer;
$$;

revoke all on function private.fin_wage_people(uuid, uuid, date), private.fin_wage_rows(uuid, uuid, date) from public, anon, authenticated;
