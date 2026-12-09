-- Leave by contract type, review C fixes (2/5): contracts and rolled-up holiday pay are dated
-- (I5, I6), so past pay periods never change when a manager changes them.
-- * private.rota_contract_history: each person's contracted hours, working days and holiday
--   basis from a date. Written only by a trigger on rota_people. The first row (and every
--   existing person's) applies from 01/01/1900, i.e. as far back as anything was recorded.
--   rota_people.contract_from: the date a change applies from (set by the manager on the form;
--   default today). It may not be before the start of the current pay period, so a pay
--   period already worked keeps its contract. Changing other columns records nothing.
-- * private.rolled_up_holiday_pay_changes: rolled-up holiday pay on or off from a pay period's
--   first day. Written only by a trigger on rota_settings when rolled_up_holiday_pay changes;
--   rota_settings.rolled_up_from is the date it applies from (default: the next pay period),
--   which must be a pay period's first day and not before the current one. Settings show it.
-- * Helpers (all definer, search_path ''): private.pay_period_start(org, day),
--   private.rolled_up_on(org, day), private.contract_on(membership, day),
--   private.holiday_basis(membership, day), private.leave_day_hours(membership, day).
-- Both history tables: RLS on, no grants (only definer functions read them).

-- Pay periods ---------------------------------------------------------------------------------
create or replace function private.pay_period_start(p_org uuid, p_day date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce((select s.holiday_pay_period from public.rota_settings s where s.organisation_id = p_org), 'monthly')
    when 'weekly' then p_day - (extract(isodow from p_day)::int - 1)
    else date_trunc('month', p_day)::date end;
$$;
revoke all on function private.pay_period_start(uuid, date) from public, anon, authenticated;

-- Contracts ------------------------------------------------------------------------------------
create table private.rota_contract_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  membership_id uuid not null references public.memberships (id) on delete cascade,
  effective_from date not null,
  contracted_hours numeric,
  working_days smallint[],
  holiday_basis text,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (membership_id, effective_from)
);
comment on table private.rota_contract_history is
  'Contracted hours, working days and holiday basis from a date (review C, I6). Trigger-written.';
create index rota_contract_history_org_idx on private.rota_contract_history (organisation_id);
alter table private.rota_contract_history enable row level security;
revoke all on private.rota_contract_history from public, anon, authenticated;

alter table public.rota_people add column contract_from date;
comment on column public.rota_people.contract_from is
  'The date the current contract (hours, working days, holiday basis) applies from.';
grant insert (contract_from) on public.rota_people to authenticated;
grant update (contract_from) on public.rota_people to authenticated;

insert into private.rota_contract_history (organisation_id, membership_id, effective_from, contracted_hours,
                                           working_days, holiday_basis)
select rp.organisation_id, rp.membership_id, date '1900-01-01', rp.contracted_hours, rp.working_days, rp.holiday_basis
from public.rota_people rp
on conflict do nothing;

create or replace function private.rota_contract_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from date;
  v_min date;
begin
  if tg_op = 'INSERT' then
    v_from := date '1900-01-01';
  else
    if new.contracted_hours is not distinct from old.contracted_hours
       and new.working_days is not distinct from old.working_days
       and new.holiday_basis is not distinct from old.holiday_basis then
      new.contract_from := old.contract_from;
      return new;
    end if;
    v_min := private.pay_period_start(new.organisation_id, private.org_today(new.organisation_id));
    v_from := case when new.contract_from is distinct from old.contract_from and new.contract_from is not null
                   then new.contract_from else private.org_today(new.organisation_id) end;
    if v_from < v_min then
      raise exception 'A contract change can apply from % at the earliest (the current pay period).',
        to_char(v_min, 'DD/MM/YYYY') using errcode = 'P0001';
    end if;
  end if;
  new.contract_from := case when tg_op = 'INSERT' then new.contract_from else v_from end;
  delete from private.rota_contract_history where membership_id = new.membership_id and effective_from >= v_from;
  insert into private.rota_contract_history (organisation_id, membership_id, effective_from, contracted_hours,
                                             working_days, holiday_basis, created_by)
  values (new.organisation_id, new.membership_id, v_from, new.contracted_hours, new.working_days,
          new.holiday_basis, (select auth.uid()));
  return new;
end;
$$;
revoke all on function private.rota_contract_record() from public;
create trigger rota_people_contract_history before insert or update on public.rota_people
  for each row execute function private.rota_contract_record();

-- The contract on a day: the latest history row from on or before it, else today's.
create or replace function private.contract_on(p_membership uuid, p_day date)
returns table (contracted_hours numeric, working_days smallint[], holiday_basis text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.contracted_hours, x.working_days, x.holiday_basis
  from (
    select h.contracted_hours, h.working_days, h.holiday_basis, h.effective_from as at
    from private.rota_contract_history h
    where h.membership_id = p_membership and h.effective_from <= p_day
    union all
    select rp.contracted_hours, rp.working_days, rp.holiday_basis, date '0001-01-01'
    from public.rota_people rp
    where rp.membership_id = p_membership
  ) x
  order by x.at desc
  limit 1;
$$;
revoke all on function private.contract_on(uuid, date) from public, anon, authenticated;

-- The basis on a day: agency always agency; else the contract's basis; casual → irregular.
create or replace function private.holiday_basis(p_membership uuid, p_day date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when sp.employment_type = 'agency' then 'agency'
    when c.holiday_basis is not null then c.holiday_basis
    when sp.employment_type = 'casual' then 'irregular'
    else 'fixed' end
  from public.memberships m
  left join public.staff_profiles sp on sp.membership_id = m.id
  left join lateral private.contract_on(m.id, p_day) c on true
  where m.id = p_membership;
$$;
revoke all on function private.holiday_basis(uuid, date) from public, anon, authenticated;

-- A normal day's hours on a day: contracted hours ÷ days a week under the contract then; else
-- the business's leave day hours, else 8.
create or replace function private.leave_day_hours(p_membership uuid, p_day date)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select round(c.contracted_hours / coalesce(nullif(cardinality(c.working_days), 0), 5), 2)
       from private.contract_on(p_membership, p_day) c where c.contracted_hours > 0),
    (select s.leave_day_hours from public.rota_settings s
      join public.memberships m on m.organisation_id = s.organisation_id where m.id = p_membership),
    8);
$$;
revoke all on function private.leave_day_hours(uuid, date) from public, anon, authenticated;

-- Rolled-up holiday pay ----------------------------------------------------------------------
create table private.rolled_up_holiday_pay_changes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  effective_from date not null,
  rolled_up boolean not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (organisation_id, effective_from)
);
comment on table private.rolled_up_holiday_pay_changes is
  'Rolled-up holiday pay on or off from a pay period''s first day (review C, I5). Trigger-written.';
alter table private.rolled_up_holiday_pay_changes enable row level security;
revoke all on private.rolled_up_holiday_pay_changes from public, anon, authenticated;

alter table public.rota_settings add column rolled_up_from date;
comment on column public.rota_settings.rolled_up_from is
  'The pay period from which the current rolled-up holiday pay setting applies.';
grant insert (rolled_up_from) on public.rota_settings to authenticated;
grant update (rolled_up_from) on public.rota_settings to authenticated;

-- Businesses that already turned it on (never applied to the live database): as before.
insert into private.rolled_up_holiday_pay_changes (organisation_id, effective_from, rolled_up)
select s.organisation_id, date '1900-01-01', true from public.rota_settings s where s.rolled_up_holiday_pay;
update public.rota_settings set rolled_up_from = date '1900-01-01' where rolled_up_holiday_pay;

create or replace function private.rolled_up_on(p_org uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.rolled_up from private.rolled_up_holiday_pay_changes c
                   where c.organisation_id = p_org and c.effective_from <= p_day
                   order by c.effective_from desc limit 1), false);
$$;
revoke all on function private.rolled_up_on(uuid, date) from public, anon, authenticated;

create or replace function private.rolled_up_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old boolean := case when tg_op = 'UPDATE' then old.rolled_up_holiday_pay else false end;
  v_now date;
  v_min date;
  v_from date;
begin
  if new.rolled_up_holiday_pay is not distinct from v_old then
    new.rolled_up_from := case when tg_op = 'UPDATE' then old.rolled_up_from else null end;
    return new;
  end if;
  v_now := private.org_today(new.organisation_id);
  -- The pay period in force for the new setting (it may change in the same save).
  v_min := case new.holiday_pay_period
    when 'weekly' then v_now - (extract(isodow from v_now)::int - 1)
    else date_trunc('month', v_now)::date end;
  v_from := coalesce(
    case when tg_op = 'INSERT' or new.rolled_up_from is distinct from old.rolled_up_from then new.rolled_up_from end,
    case new.holiday_pay_period when 'weekly' then v_min + 7 else (v_min + interval '1 month')::date end);
  if v_from < v_min then
    raise exception 'Rolled-up holiday pay can change from % at the earliest (the current pay period).',
      to_char(v_min, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if (new.holiday_pay_period = 'weekly' and extract(isodow from v_from) <> 1)
     or (new.holiday_pay_period = 'monthly' and extract(day from v_from) <> 1) then
    raise exception 'Choose the first day of a pay period.' using errcode = 'P0001';
  end if;
  new.rolled_up_from := v_from;
  delete from private.rolled_up_holiday_pay_changes
    where organisation_id = new.organisation_id and effective_from >= v_from;
  insert into private.rolled_up_holiday_pay_changes (organisation_id, effective_from, rolled_up, created_by)
  values (new.organisation_id, v_from, new.rolled_up_holiday_pay, (select auth.uid()));
  return new;
end;
$$;
revoke all on function private.rolled_up_record() from public;
create trigger rota_settings_rolled_up_history before insert or update on public.rota_settings
  for each row execute function private.rolled_up_record();
