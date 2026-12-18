-- Taventra Hub · Sickness cost (roadmap idea-03).
--
-- public.sickness_cost(org, from, to): per month and site, for pay managers with two-step sign-in
-- (private.hr_can 'pay.manage', HR & Pay and Rota on):
-- * Statutory Sick Pay: people off sick, qualifying days, days with an estimate and the
--   estimated SSP, from the existing estimate (private.ssp_estimate: GOV.UK linked periods,
--   average weekly earnings, 28 weeks, dated rates; agency workers and people without a pay rate
--   are counted in ssp_unknown, not guessed). Each person's month goes to the site where their
--   shifts on those sick days were, else their home site (primary assignment), else no site.
-- * Cover: published shifts on a sick day that were given from the sick person to someone else
--   (a 'changed' shift_history row whose before names the sick person), costed at the cover
--   person's cost rate for budgets (private.cost_rate_on); no rate → cover_uncosted. Counted at
--   the shift's own site and month.
-- * Not covered: published shifts still on the rota for someone off sick that day.
-- Periods of up to a year. Rows only for sites the caller can reach; "no site" rows only with
-- locations.access_all. Estimates for planning, not payroll: the payroll provider confirms SSP.
-- Tests: supabase/tests/sickness_cost_test.sql.

create or replace function public.sickness_cost(p_org uuid, p_from date, p_to date)
returns table (month_start date, location_id uuid, people int, sick_days int, ssp_days int, ssp_pence bigint,
               ssp_unknown int, covered_shifts int, cover_minutes int, cover_pence bigint, cover_uncosted int,
               uncovered_shifts int)
language plpgsql
stable
security definer
set search_path = ''
-- The planner's row guesses for the set-returning helpers are far too high, which made JIT
-- compilation take over a second on a tiny query (measured on the local harness). Off here only.
set jit = off
as $$
#variable_conflict use_column
declare
  v_tz text;
  v_all boolean;
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'rota') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_all := private.has_permission(p_org, 'locations.access_all');

  return query
  with months as (
    select g::date as m, greatest(g::date, p_from) as f,
           least((g + interval '1 month - 1 day')::date, p_to) as t
    from generate_series(date_trunc('month', p_from), p_to, interval '1 month') g
  ),
  sick as (
    select distinct lr.membership_id as mid, d::date as day
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
    where lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
  ),
  shift_days as (
    select s.id, s.location_id as loc, s.membership_id as now_mid, s.status,
           (s.starts_at at time zone v_tz)::date as day,
           greatest(0, round(extract(epoch from (s.ends_at - s.starts_at)) / 60) - coalesce(s.break_minutes, 0))::int as mins
    from public.shifts s
    where s.organisation_id = p_org
      and s.starts_at >= (p_from::timestamp at time zone v_tz)
      and s.starts_at < ((p_to + 1)::timestamp at time zone v_tz)
  ),
  covered as (
    select distinct on (sd.id) sd.id, sd.loc, sd.day, sd.now_mid, sd.mins, sk.mid as sick_mid
    from shift_days sd
    join public.shift_history h on h.shift_id = sd.id and h.action = 'changed'
    join sick sk on sk.mid = nullif(h.before ->> 'membership_id', '')::uuid and sk.day = sd.day
    where sd.status = 'published' and sd.now_mid is not null and sd.now_mid <> sk.mid
    order by sd.id, h.changed_at desc
  ),
  costed as (
    select c.*, private.cost_rate_on(c.now_mid, c.day) as rate from covered c
  ),
  uncovered as (
    select sd.id, sd.loc, sd.day, sd.now_mid as sick_mid
    from shift_days sd
    join sick sk on sk.mid = sd.now_mid and sk.day = sd.day
    where sd.status = 'published'
  ),
  worked_site as (
    select date_trunc('month', w.day)::date as m, w.sick_mid as mid, w.loc, count(*) as n
    from (select sick_mid, loc, day from covered union all select sick_mid, loc, day from uncovered) w
    group by 1, 2, 3
  ),
  ssp as (
    select mo.m, e.membership_id as mid, e.sick_days as sd, e.ssp_days as pd, e.ssp_pence as pence
    from months mo
    cross join lateral private.ssp_estimate(p_org, mo.f, mo.t) e
    where e.sick_days > 0
  ),
  ssp_site as (
    select s.*, coalesce(
      (select w.loc from worked_site w where w.m = s.m and w.mid = s.mid order by w.n desc, w.loc limit 1),
      (select ea.location_id from public.employee_assignments ea
       where ea.membership_id = s.mid and ea.organisation_id = p_org
       order by ea.is_primary desc, ea.created_at, ea.id limit 1)) as loc
    from ssp s
  ),
  ssp_agg as (
    select s.m, s.loc, count(*)::int as people, sum(s.sd)::int as sd, sum(s.pd)::int as pd,
           coalesce(sum(s.pence), 0)::bigint as pence, count(*) filter (where s.pence is null)::int as unknown
    from ssp_site s group by 1, 2
  ),
  cover_agg as (
    select date_trunc('month', c.day)::date as m, c.loc, count(*)::int as n, sum(c.mins)::int as mins,
           coalesce(round(sum(c.mins * c.rate / 60.0)), 0)::bigint as pence,
           count(*) filter (where c.rate is null)::int as uncosted
    from costed c group by 1, 2
  ),
  open_agg as (
    select date_trunc('month', u.day)::date as m, u.loc, count(*)::int as n
    from uncovered u group by 1, 2
  ),
  keys as (
    select m, loc from ssp_agg union select m, loc from cover_agg union select m, loc from open_agg
  )
  select k.m, k.loc, coalesce(a.people, 0), coalesce(a.sd, 0), coalesce(a.pd, 0), coalesce(a.pence, 0)::bigint,
         coalesce(a.unknown, 0), coalesce(c.n, 0), coalesce(c.mins, 0), coalesce(c.pence, 0)::bigint,
         coalesce(c.uncosted, 0), coalesce(o.n, 0)
  from keys k
  left join ssp_agg a on a.m = k.m and a.loc is not distinct from k.loc
  left join cover_agg c on c.m = k.m and c.loc = k.loc
  left join open_agg o on o.m = k.m and o.loc = k.loc
  where (k.loc is null and v_all)
     or (k.loc is not null and (v_all or private.can_access_location(p_org, k.loc)))
  order by k.m, k.loc;
end;
$$;
revoke all on function public.sickness_cost(uuid, date, date) from public, anon;
grant execute on function public.sickness_cost(uuid, date, date) to authenticated;
comment on function public.sickness_cost(uuid, date, date) is
  'Sickness cost per month and site: SSP days and estimate, cost of covering shifts, shifts not covered. Pay managers with two-step sign-in. Estimates only.';
