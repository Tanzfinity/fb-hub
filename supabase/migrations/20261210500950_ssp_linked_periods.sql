-- Leave by contract type, review C fixes (4/5): the SSP estimate the GOV.UK way, as far as it can
-- be modelled (I2, I3, I4, minors 3 and 5), and the absence report without planned unpaid leave
-- (minor 13). GOV.UK "Work out your employee's SSP manually" (checked 10/12/2026):
-- * Linked periods: confirmed sickness records 8 weeks (56 days) or less apart are one linked
--   period. Average weekly earnings (AWE) are worked out once, at the first day of the linked
--   period, and carry to every later record in it (a continuation record included).
-- * 28 weeks: SSP stops after 28 weeks' worth of qualifying days in a linked period (28 × the
--   qualifying days a week at its start); later days show "max_28_weeks".
-- * AWE: earnings in the relevant period, which ends on the last normal payday before the
--   sickness and starts the day after the last payday at least 8 weeks earlier. Paydays are
--   taken as the end of each pay period (rota settings: Sundays, or the last day of the month).
--   Earnings are worked pay, paid leave (holiday pay included) and rolled-up holiday pay, all
--   counted when earned. Weekly: ÷ weeks; monthly: ÷ months × 12 ÷ 52. New starters (started
--   after the relevant period began): earnings from their start to the last payday ÷ days × 7;
--   no payday yet: contractual pay (hourly rate × contracted hours). Salary: yearly ÷ 52.
-- * Qualifying days: the person's working days under the contract in force that day; Monday
--   to Friday when none are set.
-- * Labelled, not estimated: agency workers ("agency": the agency pays), linked periods that
--   began before 06/04/2026 ("before_2026_rules"), no pay rate ("no_pay_rate").
-- * Not modelled (always an estimate; the payroll provider confirms): earnings paid on dates
--   other than the period end, the 3-year limit, the "worked part of the day" rule, HMRC's
--   unrounded daily rates.
-- Called only inside public.payroll_export (pay.manage with a verified session).

create or replace function private.earnings_between(p_org uuid, p_membership uuid, p_from date, p_to date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  with worked as (
    select (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where te.membership_id = p_membership and te.organisation_id = p_org
      and te.status = 'approved' and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  ),
  w as (
    select coalesce(sum(w.mins * r.amount_pence / 60.0 *
             case when private.rolled_up_on(p_org, w.d) and private.holiday_basis(p_membership, w.d) = 'irregular'
                  then 1.1207 else 1 end) filter (where r.pay_type = 'hourly'), 0) as p
    from worked w
    left join lateral private.rate_on(p_membership, w.d) r on true
  ),
  l as (
    select coalesce(sum(l.minutes * r.amount_pence * l.multiplier / 60.0) filter (where r.pay_type = 'hourly'), 0) as p
    from private.paid_leave_days(p_org, p_from, p_to) l
    left join lateral private.rate_on(l.membership_id, l.leave_date) r on true
    where l.membership_id = p_membership
  )
  select (select p from w) + (select p from l);
$$;
revoke all on function private.earnings_between(uuid, uuid, date, date) from public, anon, authenticated;

-- Average weekly earnings at the first day of a linked period, with a note when it is not known.
create or replace function private.ssp_awe(p_org uuid, p_membership uuid, p_start date, out awe numeric, out note text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_weekly boolean := coalesce((select s.holiday_pay_period from public.rota_settings s
                                where s.organisation_id = p_org), 'monthly') = 'weekly';
  r record;
  v_p1 date;
  v_p0 date;
  v_x date;
  v_start date;
  v_months int;
  v_hours numeric;
begin
  select x.pay_type, x.amount_pence into r from private.rate_on(p_membership, p_start - 1) x;
  if r.pay_type is null then
    note := 'no_pay_rate';
    return;
  end if;
  if r.pay_type = 'salary' then
    awe := r.amount_pence / 52.0;
    return;
  end if;
  if v_weekly then
    v_p1 := p_start - extract(isodow from p_start)::int;            -- the Sunday before
    v_p0 := v_p1 - 56;
  else
    v_p1 := date_trunc('month', p_start)::date - 1;                -- the last month end before
    v_x := v_p1 - 56;
    v_p0 := case when v_x = (date_trunc('month', v_x) + interval '1 month - 1 day')::date
                 then v_x else date_trunc('month', v_x)::date - 1 end;
  end if;
  select m.starts_on into v_start from public.memberships m where m.id = p_membership;
  if v_start is not null and v_start > v_p0 and v_start <= p_start then
    if v_start > v_p1 then
      select c.contracted_hours into v_hours from private.contract_on(p_membership, p_start) c;
      if coalesce(v_hours, 0) > 0 then
        awe := v_hours * r.amount_pence;
        note := 'contractual';
      else
        note := 'no_earnings';
      end if;
      return;
    end if;
    awe := private.earnings_between(p_org, p_membership, v_start, v_p1) / (v_p1 - v_start + 1) * 7;
  elsif v_weekly then
    awe := private.earnings_between(p_org, p_membership, v_p0 + 1, v_p1) / ((v_p1 - v_p0) / 7.0);
  else
    v_months := (extract(year from v_p1)::int * 12 + extract(month from v_p1)::int)
              - (extract(year from v_p0)::int * 12 + extract(month from v_p0)::int);
    awe := private.earnings_between(p_org, p_membership, v_p0 + 1, v_p1) / v_months * 12 / 52;
  end if;
  if awe = 0 then note := 'no_earnings'; end if;
end;
$$;
revoke all on function private.ssp_awe(uuid, uuid, date) from public, anon, authenticated;

drop function private.ssp_estimate(uuid, date, date);
create function private.ssp_estimate(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, sick_days int, ssp_days int, ssp_pence bigint, notes text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p record;
  rec record;
  v_group_start date;
  v_group_end date;
  v_awe numeric;
  v_note text;
  v_cap int;
  v_used int;
  v_days int;
  v_paid int;
  v_pence numeric;
  v_notes text[];
  v_agency boolean;
  v_wd smallint[];
  v_rate record;
  d date;
begin
  for p in
    select distinct lr.membership_id as mid
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    where lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
  loop
    v_days := 0; v_paid := 0; v_pence := 0; v_notes := '{}';
    v_group_start := null; v_group_end := null;
    v_agency := private.holiday_basis(p.mid, p_to) = 'agency';
    if v_agency then v_notes := array['agency']; end if;
    for rec in
      select lr.starts_on, lr.ends_on
      from public.leave_requests lr
      join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
      where lr.membership_id = p.mid and lr.organisation_id = p_org and lr.status = 'approved'
        and lr.starts_on <= p_to
      order by lr.starts_on
    loop
      -- A new linked period when more than 56 days after the last one ended.
      if v_group_end is null or rec.starts_on - v_group_end - 1 > 56 then
        v_group_start := rec.starts_on;
        v_used := 0;
        v_awe := null; v_note := null;
        if not v_agency and v_group_start >= date '2026-04-06' then
          select a.awe, a.note into v_awe, v_note from private.ssp_awe(p_org, p.mid, v_group_start) a;
        end if;
        select coalesce(nullif(cardinality(c.working_days), 0), 5) * 28 into v_cap
        from (select 1) one left join lateral private.contract_on(p.mid, v_group_start) c on true;
      end if;
      v_group_end := greatest(coalesce(v_group_end, rec.ends_on), rec.ends_on);
      d := rec.starts_on;
      while d <= rec.ends_on and d <= p_to loop
        select c.working_days into v_wd from (select 1) one left join lateral private.contract_on(p.mid, d) c on true;
        if extract(isodow from d)::smallint = any (coalesce(v_wd, '{1,2,3,4,5}'::smallint[])) then
          v_used := v_used + 1;
          if d >= p_from then
            v_days := v_days + 1;
            if v_agency then
              null;
            elsif v_group_start < date '2026-04-06' then
              v_notes := array(select distinct unnest(v_notes || 'before_2026_rules'::text));
            elsif v_awe is null then
              v_notes := array(select distinct unnest(v_notes || coalesce(v_note, 'no_earnings')));
            elsif v_used > v_cap then
              v_notes := array(select distinct unnest(v_notes || 'max_28_weeks'::text));
            else
              select r.weekly_pence, r.percent_of_earnings into v_rate from private.statutory_pay_rates r
              where r.kind = 'ssp' and r.effective_from <= d order by r.effective_from desc limit 1;
              if v_rate.weekly_pence is not null then
                v_paid := v_paid + 1;
                v_pence := v_pence + least(v_rate.weekly_pence, v_rate.percent_of_earnings / 100.0 * v_awe)
                  / coalesce(nullif(cardinality(v_wd), 0), 5);
                if v_note is not null then
                  v_notes := array(select distinct unnest(v_notes || v_note));
                end if;
              end if;
            end if;
          end if;
        end if;
        d := d + 1;
      end loop;
    end loop;
    membership_id := p.mid;
    sick_days := v_days;
    ssp_days := v_paid;
    ssp_pence := case when v_agency or (v_paid = 0 and v_days > 0 and cardinality(v_notes) > 0
                                        and not ('max_28_weeks' = any (v_notes))) then null
                      else round(v_pence)::bigint end;
    notes := v_notes;
    return next;
  end loop;
end;
$$;
revoke all on function private.ssp_estimate(uuid, date, date) from public, anon, authenticated;

-- Absence report: unplanned absence only (attendance types and sickness), working days under
-- the contract in force each day. Rebuilt from 20261210500600; planned unpaid leave left out.
create or replace function public.absence_report(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, full_name text, leave_type_id uuid, type_name text, system_key text,
               occurrences int, days int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.my_membership(p_org);
begin
  if v_me is null or not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  with recs as (
    select lr.id, lr.membership_id, lr.leave_type_id, lr.starts_on, lr.ends_on
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id
    where lr.organisation_id = p_org
      and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
      and (lt.attendance_kind is not null or lt.system_key = 'sick')
      and lr.membership_id <> v_me
      and lr.membership_id in (select private.rls_manageable_members('rota.manage'))
  ),
  per_rec as (
    select r.membership_id, r.leave_type_id,
      (select count(*) from generate_series(greatest(r.starts_on, p_from), least(r.ends_on, p_to), interval '1 day') d
       left join lateral private.contract_on(r.membership_id, d::date) c on true
       where private.leave_counts_on(c.working_days, r.starts_on, r.ends_on, d::date))::int as days
    from recs r
  )
  select pr.membership_id,
    coalesce(p.preferred_name, p.full_name, p.email)::text,
    pr.leave_type_id, lt.name, lt.system_key,
    count(*)::int, sum(pr.days)::int
  from per_rec pr
  join public.leave_types lt on lt.id = pr.leave_type_id
  join public.memberships m on m.id = pr.membership_id
  join public.profiles p on p.id = m.user_id
  group by pr.membership_id, p.preferred_name, p.full_name, p.email, pr.leave_type_id, lt.name, lt.system_key, lt.sort_order
  order by 2, lt.sort_order, lt.name;
end;
$$;
revoke all on function public.absence_report(uuid, date, date) from public, anon;
grant execute on function public.absence_report(uuid, date, date) to authenticated;
