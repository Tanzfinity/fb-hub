-- Taventra Hub · labour cost: only for a property the person can open (26/12/2026).
-- labour_cost() and labour_cost_actual() checked pay.manage and two-step sign-in but not the
-- property, so somebody limited to one property could read another property's daily wage total
-- by calling them directly. labour_cost_breakdown() already checks. Only that check is new.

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
  if not coalesce(private.can_access_location(p_org, p_location), false) then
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
  if not coalesce(private.can_access_location(p_org, p_location), false) then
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
