-- Taventra Hub · minimum-wage age checks (owner approval 09/12/2026).
-- docs/superpowers/specs/2026-12-09-minimum-wage-checks-design.md.
--
-- The payroll export is blocked when an hourly rate on a paid day (approved time or paid
-- leave) is below the National Minimum Wage / National Living Wage for the person's age that
-- day. A missing date of birth, or an apprentice aged 19+ with no start date, only warns:
-- the system never blocks on a guess. Salaried staff are not checked. Under-16s are not
-- entitled to the minimum wage and are never flagged.
--
-- Rates: [V] GOV.UK, https://www.gov.uk/national-minimum-wage-rates (checked 09/12/2026):
--   from 01/04/2025: 21 and over £12.21, 18 to 20 £10.00, under 18 £7.55, apprentice £7.55
--   from 01/04/2026: 21 and over £12.71, 18 to 20 £10.85, under 18 £8.00, apprentice £8.00
-- New rates are added by a migration each April, only once GOV.UK publishes them as final.
-- The apprentice rate applies to apprentices under 19, or 19 and over in the first year of
-- their apprenticeship. This is a check on records kept here, not legal advice.
-- Test: supabase/tests/minimum_wage_test.sql.

create table private.minimum_wage_rates (
  band text not null check (band in ('adult', 'age_18_20', 'under_18', 'apprentice')),
  effective_from date not null,
  rate_pence int not null check (rate_pence > 0),
  primary key (band, effective_from)
);
alter table private.minimum_wage_rates enable row level security;
revoke all on private.minimum_wage_rates from public, anon, authenticated;
comment on table private.minimum_wage_rates is
  'Official National Minimum Wage / National Living Wage rates by band (pence per hour), from GOV.UK. Read only through private.minimum_wage_on.';

insert into private.minimum_wage_rates (band, effective_from, rate_pence) values
  ('adult', date '2025-04-01', 1221), ('age_18_20', date '2025-04-01', 1000),
  ('under_18', date '2025-04-01', 755), ('apprentice', date '2025-04-01', 755),
  ('adult', date '2026-04-01', 1271), ('age_18_20', date '2026-04-01', 1085),
  ('under_18', date '2026-04-01', 800), ('apprentice', date '2026-04-01', 800);

-- The minimum that applies on a day. min_pence is null when the date of birth is unknown;
-- for an apprentice aged 19+ with no start date it is the lowest possible (the apprentice
-- rate) and certain is false. No row for under-16s.
create function private.minimum_wage_on(p_dob date, p_apprentice boolean, p_app_start date, p_day date)
returns table (min_pence int, adult_pence int, band_pence int, certain boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select
      (select mr.rate_pence from private.minimum_wage_rates mr
        where mr.band = 'adult' and mr.effective_from <= p_day order by mr.effective_from desc limit 1) as adult,
      (select mr.rate_pence from private.minimum_wage_rates mr
        where mr.band = 'age_18_20' and mr.effective_from <= p_day order by mr.effective_from desc limit 1) as a1820,
      (select mr.rate_pence from private.minimum_wage_rates mr
        where mr.band = 'under_18' and mr.effective_from <= p_day order by mr.effective_from desc limit 1) as u18,
      (select mr.rate_pence from private.minimum_wage_rates mr
        where mr.band = 'apprentice' and mr.effective_from <= p_day order by mr.effective_from desc limit 1) as app,
      extract(year from age(p_day, p_dob))::int as yrs
  ),
  b as (
    select r.*,
      case when r.yrs >= 21 then r.adult when r.yrs >= 18 then r.a1820 else r.u18 end as band,
      coalesce(p_apprentice, false) and r.yrs >= 19 and p_app_start is null as app_unknown,
      coalesce(p_apprentice, false)
        and (r.yrs < 19 or (p_app_start is not null and p_day >= p_app_start
                            and p_day < p_app_start + interval '1 year')) as app_applies
    from r
  )
  select
    case when p_dob is null then null
         when b.app_applies or b.app_unknown then least(b.app, b.band)
         else b.band end,
    b.adult,
    case when p_dob is null then null else b.band end,
    p_dob is not null and not b.app_unknown
  from b
  where p_dob is null or b.yrs >= 16;
$$;
revoke all on function private.minimum_wage_on(date, boolean, date, date) from public, anon, authenticated;

-- Apprenticeship start date (optional; only meaningful for employment type apprentice).
alter table public.staff_profiles add column apprenticeship_start date
  check (apprenticeship_start is null or apprenticeship_start >= date '1990-01-01');
comment on column public.staff_profiles.apprenticeship_start is
  'When the apprenticeship began; the apprentice minimum wage applies in its first year for apprentices aged 19 and over.';
grant insert (apprenticeship_start) on public.staff_profiles to authenticated;
grant update (apprenticeship_start) on public.staff_profiles to authenticated;

-- Ready for payroll? ---------------------------------------------------------------
-- 'block' stops the CSV export; 'warn' is for a manager to look at.
-- 20261211000200: three minimum-wage branches added (below_minimum, min_wage_no_dob,
-- apprentice_year); everything else as in 20261203000605.
create or replace function public.payroll_checks(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns table (severity text, check_key text, membership_id uuid, full_name text, work_date date, detail int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Choose a period of up to two months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.*, (te.clock_in_at at time zone 'Europe/London')::date as d,
      coalesce(te.break_minutes_override,
        (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
         from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null)) as brk
    from public.time_entries te
    where te.organisation_id = p_org
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and (p_location is null or te.location_id = p_location)
  ),
  -- Minimum wage: each paid day (the same days as the pay-rate check) with the hourly rate
  -- in force and the minimum for the person's age that day (under-16s have no row).
  mw as (
    select x.mid, x.day, r.amount_pence as rate, sp.date_of_birth as dob,
           w.min_pence, w.adult_pence, w.band_pence, w.certain
    from (
      select e.membership_id as mid, e.d as day from e where e.status = 'approved'
      union
      select l.membership_id, l.leave_date from private.paid_leave_days(p_org, p_from, p_to) l
       where p_location is null or private.member_at_location(l.membership_id, p_location)
    ) x
    cross join lateral private.rate_on(x.mid, x.day) r
    left join private.staff_personal sp on sp.membership_id = x.mid
    left join public.staff_profiles pf on pf.membership_id = x.mid
    cross join lateral private.minimum_wage_on(sp.date_of_birth, coalesce(pf.employment_type = 'apprentice', false),
                                               pf.apprenticeship_start, x.day) w
    where r.pay_type = 'hourly'
  ),
  issues as (
    -- Still clocked in.
    select 'block'::text as sev, 'not_clocked_out'::text as k, e.membership_id as mid, e.d as day, null::int as n
      from e where e.clock_out_at is null
    union all
    -- Finished but not approved (one line per person).
    select 'block', 'unapproved', e.membership_id, null, count(*)::int
      from e where e.status = 'completed' group by e.membership_id
    union all
    -- Approved hours or paid leave but no pay rate on the day.
    select 'block', 'no_rate', x.mid, min(x.day), count(*)::int from (
      select e.membership_id as mid, e.d as day from e where e.status = 'approved'
      union all
      select l.membership_id, l.leave_date from private.paid_leave_days(p_org, p_from, p_to) l
       where p_location is null or private.member_at_location(l.membership_id, p_location)
    ) x
    where not exists (select 1 from private.rate_on(x.mid, x.day) r where r.membership_id is not null)
    group by x.mid
    union all
    -- Worked time differs from the shift by more than 30 minutes.
    select 'warn', 'variance', e.membership_id, e.d,
      ((round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int - e.brk)
       - (round(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes))::int
      from e join public.shifts s on s.id = e.shift_id
      where e.clock_out_at is not null
        and abs((round(extract(epoch from e.clock_out_at - e.clock_in_at) / 60)::int - e.brk)
                - (round(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes)) > 30
    union all
    -- Time worked without a shift on the rota.
    select 'warn', 'not_on_rota', e.membership_id, e.d, null from e where e.shift_id is null and e.method <> 'manager'
    union all
    -- More than 6 hours with under 20 minutes' break (Working Time Regulations).
    select 'warn', 'short_break', e.membership_id, e.d, e.brk
      from e where e.clock_out_at is not null
        and extract(epoch from e.clock_out_at - e.clock_in_at) > 6 * 3600 and e.brk < 20
    union all
    -- A finished published shift with no time and no approved leave that day.
    select 'warn', 'no_timesheet', s.membership_id, (s.starts_at at time zone 'Europe/London')::date, null
      from public.shifts s
      where s.organisation_id = p_org and s.status = 'published' and s.membership_id is not null
        and s.ends_at < now()
        and (s.starts_at at time zone 'Europe/London')::date between p_from and p_to
        and (p_location is null or s.location_id = p_location)
        and not exists (select 1 from public.time_entries t where t.membership_id = s.membership_id
                        and (t.shift_id = s.id or tstzrange(t.clock_in_at, coalesce(t.clock_out_at, now()))
                                                   && tstzrange(s.starts_at, s.ends_at)))
        and not exists (select 1 from public.leave_requests lr where lr.membership_id = s.membership_id
                        and lr.status = 'approved'
                        and (s.starts_at at time zone 'Europe/London')::date between lr.starts_on and lr.ends_on)
    union all
    -- Paid below the minimum wage for their age (certain: known age and apprenticeship year).
    select 'block', 'below_minimum', w.mid, min(w.day), ((array_agg(w.min_pence order by w.day))[1])::int
      from mw w where w.min_pence is not null and w.rate < w.min_pence group by w.mid
    union all
    -- No date of birth, and below the 21-and-over rate: the age band cannot be told.
    select 'warn', 'min_wage_no_dob', w.mid, min(w.day), ((array_agg(w.adult_pence order by w.day))[1])::int
      from mw w where w.dob is null and w.rate < w.adult_pence group by w.mid
    union all
    -- Apprentice aged 19 or over with no start date, paid the apprentice rate or more but below
    -- their age band: fine only in the first year of the apprenticeship.
    select 'warn', 'apprentice_year', w.mid, min(w.day), ((array_agg(w.band_pence order by w.day))[1])::int
      from mw w where not w.certain and w.dob is not null
        and w.rate >= w.min_pence and w.rate < w.band_pence group by w.mid
  )
  select i.sev, i.k, i.mid, coalesce(p.full_name, '')::text, i.day, i.n
  from issues i
  join public.memberships m on m.id = i.mid
  join public.profiles p on p.id = m.user_id
  order by case i.sev when 'block' then 0 else 1 end, p.full_name, i.day nulls first;
end;
$$;
revoke all on function public.payroll_checks(uuid, date, date, uuid) from public, anon;
grant execute on function public.payroll_checks(uuid, date, date, uuid) to authenticated;
