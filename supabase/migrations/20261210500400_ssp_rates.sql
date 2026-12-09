-- Leave by contract type (stream C), 5/7: statutory sick pay rates as dated data, and the SSP
-- estimate the payroll export shows.
-- * private.statutory_pay_rates: one row per rate and start date (not reachable through the API;
--   changed only by a migration). Next year's rate is a new row, not a code change.
--   Seeded with the owner's 2026 to 2027 figures: from 06/04/2026, the lower of £123.25 a week
--   or 80% of average weekly earnings, paid from the first day, no lower earnings limit.
-- * private.ssp_estimate(org, from, to): per person, days of confirmed (approved) sick-type leave
--   in the period on qualifying days (the person's working days; else weekdays), and an estimate:
--   each such day on or after a rate's start is min(weekly rate, percentage × AWE) ÷ qualifying
--   days a week. AWE (average weekly earnings) is worked out per spell from pay data the payroll
--   export already reads: hourly, approved worked pay in the 8 weeks before the spell ÷ 8;
--   salary, the yearly amount ÷ 52. No pay rate: no estimate. Called only inside
--   public.payroll_export (pay.manage with a verified session). An estimate only: linked
--   spells, waiting days before 06/04/2026 and other rules are for the payroll provider.

create table private.statutory_pay_rates (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ssp')),
  effective_from date not null,
  weekly_pence int not null check (weekly_pence > 0 and weekly_pence <= 1000000),
  percent_of_earnings numeric(5, 2) not null check (percent_of_earnings > 0 and percent_of_earnings <= 100),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  unique (kind, effective_from)
);
comment on table private.statutory_pay_rates is
  'Dated statutory pay rates (SSP). A new rate is a new row from its start date. Estimates only.';
alter table private.statutory_pay_rates enable row level security;
revoke all on private.statutory_pay_rates from public, anon, authenticated;

insert into private.statutory_pay_rates (kind, effective_from, weekly_pence, percent_of_earnings, note)
values ('ssp', date '2026-04-06', 12325, 80,
        '2026 to 2027: lower of £123.25 a week or 80% of AWE, from day one, no lower earnings limit (owner, 09/12/2026).');

create or replace function private.ssp_estimate(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, sick_days int, ssp_days int, ssp_pence bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with spells as (
    select lr.id, lr.membership_id, lr.starts_on, lr.ends_on, rp.working_days,
      coalesce(nullif(cardinality(rp.working_days), 0), 5) as qdays
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    left join public.rota_people rp on rp.membership_id = lr.membership_id
    where lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
  ),
  awe as (
    select s.id,
      case r.pay_type
        when 'salary' then r.amount_pence / 52.0
        when 'hourly' then coalesce((
          select sum(e.mins * er.amount_pence / 60.0) filter (where er.pay_type = 'hourly')
          from (
            select te.membership_id, (te.clock_in_at at time zone 'Europe/London')::date as d,
              greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
                - coalesce(te.break_minutes_override,
                    (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
                     from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
            from public.time_entries te
            where te.membership_id = s.membership_id and te.organisation_id = p_org
              and te.status = 'approved' and te.clock_out_at is not null
              and (te.clock_in_at at time zone 'Europe/London')::date between s.starts_on - 56 and s.starts_on - 1
          ) e
          left join lateral private.rate_on(e.membership_id, e.d) er on true), 0) / 8.0
      end as awe
    from spells s
    left join lateral private.rate_on(s.membership_id, s.starts_on - 1) r on true
  ),
  days as (
    select s.membership_id, s.qdays, a.awe, x.weekly_pence, x.percent_of_earnings
    from spells s
    join awe a on a.id = s.id
    cross join lateral generate_series(greatest(s.starts_on, p_from), least(s.ends_on, p_to), interval '1 day') d
    left join lateral (
      select r.weekly_pence, r.percent_of_earnings from private.statutory_pay_rates r
      where r.kind = 'ssp' and r.effective_from <= d::date
      order by r.effective_from desc limit 1
    ) x on true
    where private.leave_counts_on(s.working_days, s.starts_on, s.ends_on, d::date)
  )
  select d.membership_id,
    count(*)::int,
    count(*) filter (where d.weekly_pence is not null and d.awe is not null)::int,
    round(sum(least(d.weekly_pence, d.percent_of_earnings / 100.0 * d.awe) / d.qdays)
      filter (where d.weekly_pence is not null and d.awe is not null))::bigint
  from days d
  group by d.membership_id;
$$;
revoke all on function private.ssp_estimate(uuid, date, date) from public, anon, authenticated;
