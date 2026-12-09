-- Leave by contract type (stream C), 1/7: contract fields, settings and the helpers that use them.
-- * rota_people.holiday_basis: 'fixed' or 'irregular' (irregular hours and part-year workers);
--   null follows staff_profiles.employment_type (casual → irregular, anything else → fixed).
--   Agency workers (employment_type 'agency') are always 'agency': the agency pays their holiday.
-- * rota_people.working_days: the person's normal working days (ISO weekdays, 1 = Monday); null =
--   five days a week, counted the old way (weekdays; leave falling only at a weekend counts).
-- * rota_people.leave_hours: a manager's entitlement figure in hours (replaces leave_days, whose
--   values are copied across as days × the person's normal day; leave_days is no longer read).
-- * rota_settings.rolled_up_holiday_pay: rolled-up holiday pay for irregular-hours workers (off);
--   rota_settings.holiday_pay_period: the pay period accrual is worked out in (weekly or monthly).
-- * private.leave_day_hours: contracted hours ÷ days worked a week (was ÷ 5).
-- * private.paid_leave_days: only the person's working days when known; allowance leave is not
--   paid by the business for agency workers, nor for irregular-hours workers on rolled-up pay.
-- Writes keep the existing rota_people / rota_settings policies (rota managers only).

create or replace function private.valid_weekdays(p_days smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_days is null
    or (cardinality(p_days) between 1 and 7
        and p_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]
        and (select count(distinct d) from unnest(p_days) d) = cardinality(p_days));
$$;
revoke all on function private.valid_weekdays(smallint[]) from public, anon;
-- Used by a check constraint on a table signed-in managers write.
grant execute on function private.valid_weekdays(smallint[]) to authenticated;

-- Old per-person days (read before leave_day_hours changes below).
alter table public.rota_people
  add column holiday_basis text check (holiday_basis is null or holiday_basis in ('fixed', 'irregular')),
  add column working_days smallint[] check (private.valid_weekdays(working_days)),
  add column leave_hours numeric(6, 2) check (leave_hours is null or leave_hours between 0 and 2000);
comment on column public.rota_people.holiday_basis is
  'fixed or irregular (irregular hours / part-year). Null: from staff_profiles.employment_type. Agency workers are always agency.';
comment on column public.rota_people.working_days is
  'Normal working days, ISO weekdays (1 = Monday). Null: five days a week, weekdays.';
comment on column public.rota_people.leave_hours is
  'A manager''s annual holiday entitlement in hours; null = calculated by contract type.';
comment on column public.rota_people.leave_days is
  'Deprecated (20261210500000): copied to leave_hours; no longer read.';

update public.rota_people rp
set leave_hours = round(rp.leave_days * private.leave_day_hours(rp.membership_id), 2)
where rp.leave_days is not null;

grant insert (holiday_basis, working_days, leave_hours) on public.rota_people to authenticated;
grant update (holiday_basis, working_days, leave_hours) on public.rota_people to authenticated;

alter table public.rota_settings
  add column rolled_up_holiday_pay boolean not null default false,
  add column holiday_pay_period text not null default 'monthly'
    check (holiday_pay_period in ('weekly', 'monthly'));
comment on column public.rota_settings.rolled_up_holiday_pay is
  'Irregular-hours and part-year workers get rolled-up holiday pay (12.07% added to pay) and have no balance.';
comment on column public.rota_settings.holiday_pay_period is
  'Pay period for irregular-hours accrual: weekly (from Monday) or calendar monthly.';
grant insert (rolled_up_holiday_pay, holiday_pay_period) on public.rota_settings to authenticated;
grant update (rolled_up_holiday_pay, holiday_pay_period) on public.rota_settings to authenticated;

-- The person's holiday basis: agency, fixed or irregular.
create or replace function private.holiday_basis(p_membership uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when sp.employment_type = 'agency' then 'agency'
    when rp.holiday_basis is not null then rp.holiday_basis
    when sp.employment_type = 'casual' then 'irregular'
    else 'fixed' end
  from public.memberships m
  left join public.staff_profiles sp on sp.membership_id = m.id
  left join public.rota_people rp on rp.membership_id = m.id
  where m.id = p_membership;
$$;
revoke all on function private.holiday_basis(uuid) from public, anon, authenticated;

-- Whether a day of leave counts (pay and balance): the person's working days when known;
-- otherwise weekdays, or every day of leave that falls only at a weekend.
create or replace function private.leave_counts_on(p_days smallint[], p_from date, p_to date, p_day date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_days is not null then extract(isodow from p_day)::smallint = any (p_days)
    else extract(isodow from p_day) < 6
      or not exists (select 1 from generate_series(p_from, p_to, interval '1 day') w
                     where extract(isodow from w) < 6)
  end;
$$;
revoke all on function private.leave_counts_on(smallint[], date, date, date) from public, anon, authenticated;

-- Hours a day of leave counts for: contracted hours ÷ days worked a week, else the business's
-- leave day hours, else 8.
create or replace function private.leave_day_hours(p_membership uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select round(rp.contracted_hours / coalesce(nullif(cardinality(rp.working_days), 0), 5), 2)
       from public.rota_people rp
      where rp.membership_id = p_membership and rp.contracted_hours > 0),
    (select s.leave_day_hours from public.rota_settings s
      join public.memberships m on m.organisation_id = s.organisation_id where m.id = p_membership),
    8);
$$;
revoke all on function private.leave_day_hours(uuid) from public;

-- Paid leave hours on each day of a period (approved, paid types only).
create or replace function private.paid_leave_days(p_org uuid, p_from date, p_to date)
returns table (membership_id uuid, leave_date date, minutes int, multiplier numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select lr.membership_id, d::date,
    round(coalesce(lr.hours_per_day, private.leave_day_hours(lr.membership_id)) * 60)::int,
    lt.pay_multiplier
  from public.leave_requests lr
  join public.leave_types lt on lt.id = lr.leave_type_id
  left join public.rota_people rp on rp.membership_id = lr.membership_id
  cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
  where lr.organisation_id = p_org
    and lr.status = 'approved'
    and lt.pay_type = 'paid'
    and lr.starts_on <= p_to and lr.ends_on >= p_from
    and private.leave_counts_on(rp.working_days, lr.starts_on, lr.ends_on, d::date)
    and not (lt.uses_allowance and (
      private.holiday_basis(lr.membership_id) = 'agency'
      or (private.holiday_basis(lr.membership_id) = 'irregular'
          and coalesce((select s.rolled_up_holiday_pay from public.rota_settings s
                        where s.organisation_id = p_org), false))));
$$;
revoke all on function private.paid_leave_days(uuid, date, date) from public, anon, authenticated;
