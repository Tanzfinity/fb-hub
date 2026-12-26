-- Taventra Hub · Finance Part 1 (5/6): wages, employer costs and pay privacy (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 5.
--
-- Wages are an estimate from clocked hours and pay rates until payroll results are entered (Part 2).
--  * Hourly people: finished entries (approved or not) x the rate on the day of clocking in, plus the 12.07%
--    of rolled-up holiday pay where the business pays it, paid leave, and Statutory Sick Pay. Sick pay is
--    merged into wages, and never added where sick days are already paid as leave. Cover is already in the hours.
--  * Salaried people: a twelfth of the yearly salary, by days in contract for a part month; never their hours.
--    The contract starts on the start date entered for them, else on the date of their first pay rate.
--  * Part of the business: the shift's department, else the person's main department there, else "shared"
--    with the source clock_no_department. Salary, leave and sick pay follow the hours worked in the month,
--    else the main property and department.
--  * Employer costs: worked out once for each person on all their pay in the business, then shared like the pay.
--    National Insurance uses the month's threshold, or the upper one for people under 21 (at the end of the
--    month) and apprentices under 25; without a date of birth the full rate applies. Pension is the business's
--    percentage of the pay between the qualifying limits, for everyone: opting out is not recorded.
--    The Employment Allowance (£10,500 a year) is NOT taken off and the apprenticeship levy is NOT added.
--    Weekly pay periods are not modelled.
--  * A month uses the rates in force on its last day (April 2026 uses the rates from 06/04/2026). A month with no
--    published rates says "missing": an old rate is never carried forward.
--  * Agency people: their own line without employer costs, until an agency bill covers the month there.
--  * Someone without a pay rate makes the wages of that part of the business "missing", not £0.
--
-- Pay privacy (private.fin_apply_pay_privacy), for readers who cannot see pay. Stored rows stay whole.
--  * "people" counts each person once a month, in the one place where most of their pay falls. So the counts of
--    several groups can be added, and somebody who helps out for an hour does not make a small group look big.
--  * A group = one part of one property: wages, employer costs and clocked agency together. A group smaller than
--    the limit is hidden. While the hidden groups of a property together are smaller than the limit, the next
--    smallest is hidden too, so that the property's total less what is shown never covers fewer people.
--  * Hidden groups come back without an amount, plus one row for them together (area "all"), so that the property's
--    profit is still right. If even all groups together are too few, that row is hidden as well.
--  * Whole business: a property whose total is hidden must not come out as the business less the other properties.
--    While such properties together are too small, the next smallest property's total is hidden too. The answer is
--    the same when the same reader asks for one property, so the two can never be compared.
--  * Within a shown group, employer costs or agency paid for fewer people than the limit are shown inside wages:
--    if only one person earns enough for National Insurance, that line would give their pay away.
--  * No people counts are ever returned.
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
returns table (membership_id uuid, area text, wages_pence numeric, employer_pence numeric, agency boolean, counted boolean,
               uncosted boolean, no_department boolean)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with months as (
    select date_trunc('month', p_month)::date as m0, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m1
  ), cfg as (
    select m.m0, m.m1, m.m1 - m.m0 + 1 as days, m.m0::timestamp at time zone 'Europe/London' as t0,
      (m.m1 + 1)::timestamp at time zone 'Europe/London' as t1, (private.fin_settings_of(p_org)).pension_bp as pension_bp,
      (select case when count(*) = 1 then (array_agg(l.id))[1] end from public.locations l
       where l.organisation_id = p_org and l.archived_at is null) as only_location
    from months m
  ), dep as materialized (
    select d.id, private.fin_department_area(d.id) as area from public.departments d where d.organisation_id = p_org
  ), person as materialized (
    select m.id,
      -- a start date nobody entered is only the day the person was added to Taventra: the pay rate's date counts then
      case when sp.start_date is not null or m.starts_on <> (m.joined_at at time zone 'Europe/London')::date then m.starts_on end as starts_on,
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
    from public.employee_assignments ea left join dep on dep.id = ea.department_id
    where ea.organisation_id = p_org
    order by ea.membership_id, ea.location_id, ea.is_main_department desc, (ea.department_id is not null) desc, ea.is_primary desc, ea.created_at, ea.id
  ), entry as (
    select te.membership_id, te.location_id, coalesce(sd.area, pl.area, 'shared') as area, sd.area is null and pl.area is null as no_dep,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins,
      (te.clock_in_at at time zone 'Europe/London')::date as day
    from cfg c
    join public.time_entries te on te.organisation_id = p_org and te.clock_in_at >= c.t0 and te.clock_in_at < c.t1
      and te.clock_out_at is not null and te.status in ('completed', 'approved')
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
    -- salaries: a twelfth of the year, for the days of the month in contract
    select r.membership_id, r.amount_pence / 12.0
      * greatest(0, least(r.to_day, coalesce(p.last_day, c.m1), c.m1) - greatest(r.from_day, coalesce(p.starts_on, c.m0), c.m0) + 1) / c.days as pence
    from cfg c join rate r on r.pay_type = 'salary' and r.from_day <= c.m1 and r.to_day >= c.m0
    join person p on p.id = r.membership_id
    union all
    -- paid leave of hourly people, priced as the payroll file does (irregular hours at the 52-week average)
    select l.membership_id, l.minutes * l.multiplier / 60.0 * case
        when private.holiday_basis(l.membership_id, l.leave_date) = 'irregular' and not private.rolled_up_on(p_org, l.leave_date)
        then coalesce((select h.rate_pence from private.holiday_rate(l.membership_id, c.m0) h), r.amount_pence) else r.amount_pence end
    from cfg c cross join lateral private.paid_leave_days(p_org, c.m0, c.m1) l
    cross join lateral private.rate_on(l.membership_id, l.leave_date) r
    where r.pay_type = 'hourly'
    union all
    -- sick pay of hourly people, unless the business already pays sick days as leave
    select s.membership_id, s.ssp_pence
    from cfg c cross join lateral private.ssp_estimate(p_org, c.m0, c.m1) s
    cross join lateral private.rate_on(s.membership_id, c.m1) r
    where s.ssp_pence > 0 and r.pay_type = 'hourly'
      and not exists (select 1 from public.leave_types lt where lt.organisation_id = p_org and lt.system_key = 'sick' and lt.pay_type = 'paid')
  ), extras as (
    select x.membership_id, sum(x.pence) as pence from extra x group by x.membership_id having sum(x.pence) > 0
  ), part as (
    select k.membership_id, k.location_id, k.area, k.no_dep, k.uncosted,
      k.pence + case when sum(k.mins) over w > 0 then coalesce(x.pence, 0) * k.mins / sum(k.mins) over w
                     else coalesce(x.pence, 0) / count(*) over w end as pence
    from clocked k left join extras x on x.membership_id = k.membership_id
    window w as (partition by k.membership_id)
    union all
    select x.membership_id, coalesce(pl.location_id, c.only_location), coalesce(pl.area, 'shared'), pl.area is null, false, x.pence
    from cfg c cross join extras x
    left join place pl on pl.membership_id = x.membership_id and pl.location_id = pl.main_location
    where not exists (select 1 from clocked k where k.membership_id = x.membership_id)
  ), costed as (
    select q.*, p.agency, sum(q.pence) over (partition by q.membership_id) as gross, p.reduced_ni,
      row_number() over (partition by q.membership_id order by q.pence desc, q.location_id nulls last, q.area) = 1 as counted
    from part q join person p on p.id = q.membership_id
  )
  select q.membership_id, q.area, q.pence,
    case when q.agency then 0 when q.gross = 0 then 0
         else (e.ni_bp / 10000.0 * greatest(0, q.gross - case when q.reduced_ni then e.ni_upper_month_pence else e.ni_month_threshold_pence end)
               + c.pension_bp / 10000.0 * greatest(0, least(q.gross, e.pension_high_month_pence) - e.pension_low_month_pence)) * q.pence / q.gross end,
    q.agency, q.counted, q.uncosted, q.no_dep
  from cfg c cross join costed q
  left join private.fin_employer_rates e on c.m1 between e.from_date and e.to_date
  where q.location_id is not distinct from p_location and (q.pence <> 0 or q.uncosted);
$$;

create or replace function private.fin_wage_rows(p_org uuid, p_location uuid, p_month date)
returns table (area text, line text, pence bigint, people integer, status text, source text)
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with w as materialized (
    select x.* from private.fin_source(p_org, p_location, 'wages') s
    cross join lateral private.fin_wage_people(p_org, p_location, p_month) x
    where s.owner = 'clock' and s.connected
  ), a as (
    select w.area, w.agency, sum(w.wages_pence) as pence, count(*) filter (where w.counted)::integer as people, bool_or(w.uncosted) as uncosted,
      sum(w.employer_pence) as employer, bool_or(w.employer_pence is null) as no_rates,
      count(*) filter (where w.counted and w.employer_pence > 0)::integer as payers, bool_or(w.no_department) as no_department
    from w group by w.area, w.agency
  )
  select a.area, case when a.agency then 'agency' else 'wages' end, case when not a.uncosted then round(a.pence)::bigint end, a.people,
    case when a.uncosted then 'missing' else 'estimate' end, case when a.no_department then 'clock_no_department' else 'clock' end
  from a
  union all
  select a.area, 'employer_costs', case when not (a.uncosted or a.no_rates) then round(a.employer)::bigint end, a.payers,
    case when a.uncosted or a.no_rates then 'missing' else 'estimate' end, 'clock'
  from a where not a.agency;
$$;

create type private.fin_row as (
  location_id uuid, month date, area text, line text, amount_pence bigint, people integer, status text, source text);

-- p_rows: the whole rows of every property the reader covers (p_whole: all of them and the business itself), or of one
-- property. p_location: the property asked for, null for everything. See the header for the rule.
create function private.fin_apply_pay_privacy(p_rows private.fin_row[], p_limit integer, p_whole boolean, p_location uuid)
returns setof private.fin_row
language plpgsql immutable set search_path = '' as $$
declare
  v_month date;
  c_loc uuid[]; c_area text[]; c_people integer[]; c_hidden boolean[];   -- the groups, smallest first
  p_loc uuid[]; p_people integer[]; p_closed boolean[];                  -- the properties: closed = its total is hidden
  v_sum integer; v_closed integer; v_any boolean;
  i integer; j integer;
  g record;
  o private.fin_row;
begin
  for v_month in select distinct r.month from unnest(p_rows) r order by 1 loop
    select array_agg(x.location_id order by x.people, x.location_id nulls last, x.area), array_agg(x.area order by x.people, x.location_id nulls last, x.area),
           array_agg(x.people order by x.people, x.location_id nulls last, x.area), array_agg(x.people < p_limit order by x.people, x.location_id nulls last, x.area)
    into c_loc, c_area, c_people, c_hidden
    from (
      select r.location_id, r.area,
        case when bool_or(r.line = 'wages' and (r.amount_pence is not null or r.people is not null))
             then coalesce(min(r.people) filter (where r.line = 'wages'), 0)
             else coalesce(min(r.people) filter (where r.line = 'employer_costs'), 0) end
        + coalesce(min(r.people) filter (where r.line = 'agency'), 0) as people
      from unnest(p_rows) r
      where r.month = v_month and (r.line in ('wages', 'employer_costs') or (r.line = 'agency' and r.source like 'clock%'))
        and (r.amount_pence is not null or r.people is not null)
      group by r.location_id, r.area) x;
    c_loc := coalesce(c_loc, '{}'); c_area := coalesce(c_area, '{}'); c_people := coalesce(c_people, '{}'); c_hidden := coalesce(c_hidden, '{}');

    -- Within each property
    select array_agg(x.loc order by x.people, x.loc nulls last), array_agg(x.people order by x.people, x.loc nulls last)
    into p_loc, p_people
    from (select u.loc, sum(u.people)::integer as people from unnest(c_loc, c_people) u(loc, people) group by u.loc) x;
    p_loc := coalesce(p_loc, '{}'); p_people := coalesce(p_people, '{}'); p_closed := '{}';
    v_closed := 0;
    for i in 1..cardinality(p_loc) loop
      v_sum := 0; v_any := false;
      for j in 1..cardinality(c_loc) loop
        if c_loc[j] is distinct from p_loc[i] then continue; end if;
        if c_hidden[j] or (v_any and v_sum < p_limit) then
          c_hidden[j] := true; v_any := true; v_sum := v_sum + c_people[j];
        end if;
      end loop;
      p_closed[i] := v_any and v_sum < p_limit;
      if p_closed[i] then v_closed := v_closed + v_sum; end if;
    end loop;

    -- Between properties, for a reader who can see the business as a whole
    if p_whole and true = any (p_closed) then
      for i in 1..cardinality(p_loc) loop
        exit when v_closed >= p_limit;
        if p_closed[i] then continue; end if;
        p_closed[i] := true;
        select coalesce(sum(u.people), 0), coalesce(bool_or(u.hid), false) into v_sum, v_any
        from unnest(c_loc, c_people, c_hidden) u(loc, people, hid) where u.loc is not distinct from p_loc[i] and u.hid;
        for j in 1..cardinality(c_loc) loop
          exit when v_any and v_closed + v_sum >= p_limit;
          if c_loc[j] is distinct from p_loc[i] or c_hidden[j] then continue; end if;
          c_hidden[j] := true; v_any := true; v_sum := v_sum + c_people[j];
        end loop;
        v_closed := v_closed + v_sum;
      end loop;
    end if;

    -- Everything that is not somebody's pay, and pay that is simply missing for a whole part of the business
    return query
    select r.location_id, r.month, r.area, r.line, r.amount_pence, null::integer, r.status, r.source
    from unnest(p_rows) r
    where r.month = v_month and (p_location is null or r.location_id = p_location)
      and not ((r.line in ('wages', 'employer_costs') or (r.line = 'agency' and r.source like 'clock%'))
               and (r.amount_pence is not null or r.people is not null));

    -- The groups
    for j in 1..cardinality(c_loc) loop
      if p_location is not null and c_loc[j] is distinct from p_location then continue; end if;
      select
        (array_agg(r) filter (where r.line = 'wages'))[1] as w,
        (array_agg(r) filter (where r.line = 'employer_costs'))[1] as e,
        (array_agg(r) filter (where r.line = 'agency'))[1] as a
      into g
      from unnest(p_rows) r
      where r.month = v_month and r.location_id is not distinct from c_loc[j] and r.area = c_area[j]
        and (r.line in ('wages', 'employer_costs') or (r.line = 'agency' and r.source like 'clock%'))
        and (r.amount_pence is not null or r.people is not null);
      if c_hidden[j] then
        foreach o in array array[g.w, g.e, g.a] loop
          if o.line is null then continue; end if;
          o.amount_pence := null; o.people := null; o.status := 'hidden'; o.source := 'pay_privacy';
          return next o;
        end loop;
        continue;
      end if;
      -- Lines paid for too few people go inside wages; if the payroll itself is too small, everything does.
      if (g.w).line is not null and (g.w).amount_pence is not null then
        o := g.w;
        if (g.e).amount_pence is not null and (coalesce((g.e).people, 0) < p_limit or coalesce((g.w).people, 0) < p_limit) then
          if (g.e).amount_pence <> 0 then o.amount_pence := o.amount_pence + (g.e).amount_pence; o.source := 'pay_combined'; end if;
          if (g.e).status = 'estimate' then o.status := 'estimate'; end if;
          g.e := null;
        end if;
        if (g.a).amount_pence is not null and (coalesce((g.a).people, 0) < p_limit or coalesce((g.w).people, 0) < p_limit) then
          o.amount_pence := o.amount_pence + (g.a).amount_pence; o.source := 'pay_combined';
          if (g.a).status = 'estimate' then o.status := 'estimate'; end if;
          g.a := null;
        end if;
        g.w := o;
      end if;
      foreach o in array array[g.w, g.e, g.a] loop
        if o.line is null then continue; end if;
        -- still paid for too few people, with no wages row to go inside
        if o.amount_pence is not null and o.line <> 'wages' and coalesce(o.people, 0) < p_limit then
          o.amount_pence := null; o.status := 'hidden'; o.source := 'pay_privacy';
        end if;
        o.people := null;
        return next o;
      end loop;
    end loop;

    -- The hidden groups together: one row for the property asked for, or one for the whole business
    select coalesce(bool_or(u.hid), false) into v_any from unnest(c_loc, c_hidden) u(loc, hid)
    where u.hid and (p_location is null or u.loc = p_location);
    if v_any then
      if p_location is not null then
        select u.closed into v_any from unnest(p_loc, p_closed) u(loc, closed) where u.loc = p_location;
      else
        v_any := v_closed > 0 and v_closed < p_limit or (true = any (p_closed) and v_closed < p_limit) or (not p_whole and true = any (p_closed));
      end if;
      select sum(r.amount_pence), bool_or(r.amount_pence is null) as missing, bool_or(r.status = 'estimate') as estimate into g
      from unnest(p_rows) r join unnest(c_loc, c_area, c_hidden) u(loc, area, hid)
        on u.hid and r.location_id is not distinct from u.loc and r.area = u.area
      where r.month = v_month and (p_location is null or r.location_id = p_location)
        and (r.line in ('wages', 'employer_costs') or (r.line = 'agency' and r.source like 'clock%'))
        and (r.amount_pence is not null or r.people is not null);
      o := row(p_location, v_month, 'all', 'wages', case when not v_any and not g.missing then g.sum end, null,
               case when v_any then 'hidden' when g.missing then 'missing' when g.estimate then 'estimate' else 'ok' end, 'pay_privacy')::private.fin_row;
      return next o;
    end if;
  end loop;
end;
$$;

revoke all on function private.fin_wage_people(uuid, uuid, date), private.fin_wage_rows(uuid, uuid, date),
  private.fin_apply_pay_privacy(private.fin_row[], integer, boolean, uuid) from public, anon, authenticated;
revoke all on type private.fin_row from public;
