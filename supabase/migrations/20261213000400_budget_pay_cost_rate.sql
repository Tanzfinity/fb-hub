-- Budget pay for salaried staff (owner approval 10/12/2026).
-- docs/superpowers/specs/2026-12-10-budget-pay-and-reports-design.md (Part A1, A2).
-- * private.cost_rate_on(member, day): pence per hour for cost figures. Hourly: the rate.
--   Salary: yearly ÷ 52 ÷ contracted weekly hours in force that day (private.contract_on).
--   No contracted hours (null or 0) or no rate: null, counted as uncosted. Budgets and reports
--   only: what a person is paid is unchanged (payroll gross stays hourly only).
-- * labour_cost, labour_cost_actual, labour_cost_breakdown and training_report (latest in
--   20261203010718) cost everyone who has a cost rate, not only hourly staff. Same signatures.
create or replace function private.cost_rate_on(p_member uuid, p_day date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case r.pay_type
    when 'hourly' then r.amount_pence::numeric
    when 'salary' then case when c.contracted_hours > 0
      then r.amount_pence / 52.0 / c.contracted_hours end
  end
  from private.rate_on(p_member, p_day) r
  left join lateral private.contract_on(p_member, p_day) c on true
  where r.id is not null;
$$;
revoke all on function private.cost_rate_on(uuid, date) from public, anon, authenticated;
comment on function private.cost_rate_on(uuid, date) is
  'Pence per hour for labour-cost figures (budget only): hourly rate, or salary ÷ 52 ÷ contracted hours on that day; null when unknown.';

create or replace function public.labour_cost(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (work_date date, cost_pence bigint, costed_shifts int, uncosted_shifts int,
               training_pence bigint, training_minutes int)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'rota') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a period of up to a month.' using errcode = 'P0001';
  end if;
  return query
  with s as (
    select (sh.starts_at at time zone 'Europe/London')::date as d, sh.is_training as tr,
      greatest(0, round(extract(epoch from (sh.ends_at - sh.starts_at)) / 60)::int - sh.break_minutes) as mins,
      private.cost_rate_on(sh.membership_id, (sh.starts_at at time zone 'Europe/London')::date) as rate
    from public.shifts sh
    where sh.organisation_id = p_org and sh.location_id = p_location and sh.membership_id is not null
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select s.d,
    coalesce(sum(round(s.mins * s.rate / 60.0)) filter (where s.rate is not null and not s.tr), 0)::bigint,
    count(*) filter (where s.rate is not null)::int,
    count(*) filter (where s.rate is null)::int,
    coalesce(sum(round(s.mins * s.rate / 60.0)) filter (where s.rate is not null and s.tr), 0)::bigint,
    coalesce(sum(s.mins) filter (where s.tr), 0)::int
  from s group by s.d order by s.d;
end;
$$;
revoke all on function public.labour_cost(uuid, uuid, date, date) from public, anon;
grant execute on function public.labour_cost(uuid, uuid, date, date) to authenticated;

create or replace function public.labour_cost_actual(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (work_date date, cost_pence bigint, costed_entries int, uncosted_entries int,
               training_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 31 then
    raise exception 'Choose a period of up to a month.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins,
      te.membership_id, coalesce(sh.is_training, false) as tr
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org and te.location_id = p_location and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select e.d,
    coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null and not e.tr), 0)::bigint,
    count(*) filter (where r.rate is not null)::int,
    count(*) filter (where r.rate is null)::int,
    coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null and e.tr), 0)::bigint
  from e
  left join lateral (select private.cost_rate_on(e.membership_id, e.d) as rate) r on true
  group by e.d order by e.d;
end;
$$;
revoke all on function public.labour_cost_actual(uuid, uuid, date, date) from public, anon;
grant execute on function public.labour_cost_actual(uuid, uuid, date, date) to authenticated;

create or replace function public.labour_cost_breakdown(p_org uuid, p_from date, p_to date)
returns table (location_id uuid, department_id uuid, worked_minutes int, cost_pence bigint,
               uncosted_entries int, training_minutes int, training_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hr_can(p_org, 'pay.manage') or not private.module_enabled(p_org, 'time_attendance') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  return query
  with e as (
    select te.location_id as loc, sh.department_id as dep, te.membership_id,
      coalesce(sh.is_training, false) as tr,
      (te.clock_in_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    left join public.shifts sh on sh.id = te.shift_id
    where te.organisation_id = p_org and te.clock_out_at is not null
      and (te.clock_in_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_access_location(p_org, te.location_id)
  )
  select e.loc, e.dep,
    coalesce(sum(e.mins) filter (where not e.tr), 0)::int,
    coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null and not e.tr), 0)::bigint,
    count(*) filter (where r.rate is null)::int,
    coalesce(sum(e.mins) filter (where e.tr), 0)::int,
    coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null and e.tr), 0)::bigint
  from e
  left join lateral (select private.cost_rate_on(e.membership_id, e.d) as rate) r on true
  group by e.loc, e.dep
  order by 4 desc;
end;
$$;
revoke all on function public.labour_cost_breakdown(uuid, date, date) from public, anon;
grant execute on function public.labour_cost_breakdown(uuid, date, date) to authenticated;

create or replace function public.training_report(p_org uuid, p_from date, p_to date)
returns table (shift_id uuid, membership_id uuid, full_name text, location_id uuid, department_id uuid,
               work_date date, rota_minutes int, worked_minutes int, cost_pence bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pay boolean := private.hr_can(p_org, 'pay.manage');
begin
  if not (private.module_member(p_org, 'rota') and private.has_permission(p_org, 'rota.manage')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 92 then
    raise exception 'Choose a period of up to three months.' using errcode = 'P0001';
  end if;
  if v_pay then
    perform private.hr_log(p_org, null, 'view_pay_list',
      jsonb_build_object('report', 'training', 'from', p_from, 'to', p_to));
  end if;
  return query
  with s as (
    select sh.id, sh.membership_id as mid, sh.location_id as loc, sh.department_id as dep,
      (sh.starts_at at time zone 'Europe/London')::date as d,
      greatest(0, round(extract(epoch from (sh.ends_at - sh.starts_at)) / 60)::int - sh.break_minutes) as rmins
    from public.shifts sh
    where sh.organisation_id = p_org and sh.is_training and sh.membership_id is not null
      and (sh.starts_at at time zone 'Europe/London')::date between p_from and p_to
      and private.can_access_location(p_org, sh.location_id)
      and private.can_manage_department(p_org, sh.location_id, sh.department_id)
  ),
  w as (
    select te.shift_id as sid,
      sum(greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))))::int as mins
    from public.time_entries te
    where te.shift_id in (select s.id from s) and te.clock_out_at is not null
    group by te.shift_id
  )
  select s.id, s.mid, coalesce(p.full_name, '')::text, s.loc, s.dep, s.d, s.rmins, w.mins,
    case when v_pay
      then round(coalesce(w.mins, s.rmins) * private.cost_rate_on(s.mid, s.d) / 60.0)::bigint end
  from s
  join public.memberships m on m.id = s.mid
  join public.profiles p on p.id = m.user_id
  left join w on w.sid = s.id
  order by s.d, p.full_name;
end;
$$;
revoke all on function public.training_report(uuid, date, date) from public, anon;
grant execute on function public.training_report(uuid, date, date) to authenticated;

