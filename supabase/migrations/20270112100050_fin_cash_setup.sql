-- Taventra Hub · Finance Part 2 (6/9): setting up the cash flow (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 6.
--
--  * One set for each company: money in one company's account doesn't pay another's bills.
--  * Everything here needs private.fin_cash_can(): the cash flow, the whole business and access to pay.
--  * A bank account is a name and an overdraft limit. Never a number, never a sign-in.
--  * Balances are typed. All the accounts of a company are entered for the same day, the last one entered for a day counts, and none is changed.
--    An account that has none for that day: there is no balance, so there is no forecast.
--  * What nobody has answered stays empty and is named on the page. Only the days that card money and suppliers take start with an answer.
--  * A plan is money that Taventra can't know about: a loan (its whole payment, interest included), company tax, the owner's money, new money, a VAT return.
-- Tests: supabase/tests/fin_cash_setup_test.sql

create table private.fin_cash_settings (
  company_id uuid primary key,
  organisation_id uuid not null,
  lowest_pence bigint check (lowest_pence between 0 and 100000000000),
  card_days integer not null default 2 check (card_days between 0 and 14),
  supplier_days integer not null default 30 check (supplier_days between 0 and 120),
  pay_every text check (pay_every in ('month', 'four_weeks', 'two_weeks', 'week')),
  pay_day integer check (pay_day between 1 and 31),           -- of the month; 31 = the last day
  pay_start date,                                              -- one pay day, when it is not monthly
  hmrc_share_bp integer check (hmrc_share_bp between 0 and 10000),
  hmrc_every text not null default 'month' check (hmrc_every in ('month', 'quarter')),
  hmrc_paid_by text check (hmrc_paid_by in ('direct_debit', 'transfer')),
  vat_scheme text check (vat_scheme in ('none', 'standard', 'cash', 'other')),
  vat_every integer not null default 3 check (vat_every in (1, 3)),
  vat_quarter integer check (vat_quarter between 1 and 3),     -- 1: ends in January, April, July and October; 2 and 3: one and two months later
  vat_paid_by text check (vat_paid_by in ('direct_debit', 'transfer')),
  sales_vat_bp jsonb not null default '{}',                    -- for each sales line; empty = nobody has checked them, and 20% is used
  sales_from text check (sales_from in ('budget', 'recent')),
  tips_owed_pence bigint check (tips_owed_pence between 0 and 100000000000),
  tips_on date,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint fin_cash_settings_pay_check check (case when pay_every is null then pay_day is null and pay_start is null when pay_every = 'month' then pay_day is not null and pay_start is null
                                                     else pay_day is null and pay_start is not null end),
  constraint fin_cash_settings_vat_check check ((vat_quarter is not null) = (coalesce(vat_scheme in ('standard', 'cash'), false) and vat_every = 3)),
  constraint fin_cash_settings_tips_check check ((tips_owed_pence is null) = (tips_on is null)),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_cash_settings_company_idx on private.fin_cash_settings (company_id, organisation_id);
create index fin_cash_settings_org_idx on private.fin_cash_settings (organisation_id);
create index fin_cash_settings_updated_by_idx on private.fin_cash_settings (updated_by);

create table private.fin_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  organisation_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 60 and regexp_replace(name, '[^0-9[:alpha:]]', '', 'g') !~ '[0-9]{6}'),
  overdraft_pence bigint not null default 0 check (overdraft_pence between 0 and 100000000000),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_bank_accounts_company_idx on private.fin_bank_accounts (company_id, organisation_id);
create index fin_bank_accounts_org_idx on private.fin_bank_accounts (organisation_id);

create table private.fin_bank_balances (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,                  -- the order in which they were entered
  account_id uuid not null references private.fin_bank_accounts (id) on delete cascade,
  on_day date not null,
  amount_pence bigint not null check (amount_pence between -100000000000 and 100000000000),
  has_day boolean not null default true,                       -- what was paid and received on that day is already in it
  entered_by uuid references public.profiles (id) on delete set null,
  entered_at timestamptz not null default now()
);
create index fin_bank_balances_account_idx on private.fin_bank_balances (account_id, on_day desc, number desc);
create index fin_bank_balances_entered_by_idx on private.fin_bank_balances (entered_by);

create table private.fin_cash_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  organisation_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  kind text not null check (kind in ('loan', 'company_tax', 'owner', 'new_money', 'vat_return', 'other')),
  money_in boolean not null,
  amount_pence bigint not null check (amount_pence between 1 and 100000000000),
  first_on date not null,
  repeats text not null default 'once' check (repeats in ('once', 'week', 'month', 'quarter', 'year')),
  last_on date,
  vat_period date check (extract(day from vat_period) = 1),    -- the last month of the period that the return is for
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  constraint fin_cash_plans_way_check check (case kind when 'loan' then not money_in when 'company_tax' then not money_in when 'new_money' then money_in else true end),
  constraint fin_cash_plans_vat_check check ((kind = 'vat_return') = (vat_period is not null) and (kind <> 'vat_return' or repeats = 'once')),
  constraint fin_cash_plans_last_check check (last_on is null or (last_on >= first_on and repeats <> 'once')),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_cash_plans_company_idx on private.fin_cash_plans (company_id, organisation_id);
create index fin_cash_plans_org_idx on private.fin_cash_plans (organisation_id);
create index fin_cash_plans_created_by_idx on private.fin_cash_plans (created_by);
create unique index fin_cash_plans_return_idx on private.fin_cash_plans (company_id, vat_period) where ended_at is null and vat_period is not null;

-- When an event invoice that is late is expected after all. Without a row it is not in the forecast.
create table private.fin_expected_on (
  invoice_id uuid primary key,
  organisation_id uuid not null,
  on_day date not null,
  set_by uuid references public.profiles (id) on delete set null,
  foreign key (invoice_id, organisation_id) references public.ev_invoices (id, organisation_id) on delete cascade
);
create index fin_expected_on_invoice_idx on private.fin_expected_on (invoice_id, organisation_id);
create index fin_expected_on_org_idx on private.fin_expected_on (organisation_id);
create index fin_expected_on_set_by_idx on private.fin_expected_on (set_by);

-- "Has this left the bank?" Something that was due and has not left stays in the first week.
create table private.fin_cash_ticks (
  company_id uuid not null,
  organisation_id uuid not null,
  item_key text not null check (item_key ~ '^[a-z_]{2,30}(:[0-9a-f-]{36})?$'),
  due_on date not null,
  left_bank boolean not null,
  by_person uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now(),
  primary key (company_id, item_key, due_on),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_cash_ticks_company_idx on private.fin_cash_ticks (company_id, organisation_id);
create index fin_cash_ticks_org_idx on private.fin_cash_ticks (organisation_id);
create index fin_cash_ticks_by_person_idx on private.fin_cash_ticks (by_person);

alter table private.fin_cash_settings enable row level security;
alter table private.fin_bank_accounts enable row level security;
alter table private.fin_bank_balances enable row level security;
alter table private.fin_cash_plans enable row level security;
alter table private.fin_expected_on enable row level security;
alter table private.fin_cash_ticks enable row level security;
revoke all on private.fin_cash_settings, private.fin_bank_accounts, private.fin_bank_balances, private.fin_cash_plans, private.fin_expected_on, private.fin_cash_ticks from public, anon, authenticated;

create function private.fin_guard_balance()
returns trigger
language plpgsql set search_path = '' as $$
begin
  -- only the person's name may go, when they are deleted
  if (to_jsonb(new) - 'entered_by') is distinct from (to_jsonb(old) - 'entered_by') or new.entered_by is not null and new.entered_by is distinct from old.entered_by then
    raise exception 'A balance is not changed. Enter it again for the same day.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger fin_bank_balances_guard before update on private.fin_bank_balances for each row execute function private.fin_guard_balance();

-- The same refusal whichever of the three is missing: which one it is would say something about pay.
create function private.require_cash(p_org uuid, p_company uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fin_cash_can(p_org) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  if p_company is not null and not exists (select 1 from private.fin_companies c where c.id = p_company and c.organisation_id = p_org and c.archived_at is null) then
    raise exception 'That company was not found.' using errcode = '22023';
  end if;
end;
$$;

-- The newest day that has a balance of every account in use, and the sum. Nothing when an account has none for that day.
create function private.fin_cash_balance(p_company uuid)
returns table (on_day date, pence bigint, has_day boolean, overdraft bigint, entered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with a as (select x.id, x.overdraft_pence from private.fin_bank_accounts x where x.company_id = p_company and x.archived_at is null),
  d as (select max(b.on_day) as day from private.fin_bank_balances b join a on a.id = b.account_id),
  l as (select a.id, a.overdraft_pence, q.amount_pence, q.has_day, q.entered_at from a cross join d
        left join lateral (select b.* from private.fin_bank_balances b where b.account_id = a.id and b.on_day = d.day order by b.number desc limit 1) q on true)
  select d.day, sum(l.amount_pence)::bigint, bool_and(l.has_day), sum(l.overdraft_pence)::bigint, max(l.entered_at) from l cross join d
  group by d.day having count(*) > 0 and count(*) = count(l.amount_pence);
$$;

create function public.fin_cash_setup(p_org uuid, p_company uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid := p_company;
  s private.fin_cash_settings;
begin
  perform private.require_cash(p_org, p_company);
  if v_company is null then
    select c.id into v_company from private.fin_companies c where c.organisation_id = p_org and c.archived_at is null order by c.created_at, c.id limit 1;
  end if;
  select * into s from private.fin_cash_settings x where x.company_id = v_company;
  if not found then s.card_days := 2; s.supplier_days := 30; s.hmrc_every := 'month'; s.vat_every := 3; s.sales_vat_bp := '{}'; end if;
  return jsonb_build_object(
    'company_id', v_company,
    'companies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.created_at, c.id) from private.fin_companies c where c.organisation_id = p_org and c.archived_at is null), '[]'),
    'settings', to_jsonb(s) - array['company_id', 'organisation_id', 'updated_by'],
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'overdraft_pence', a.overdraft_pence, 'on_day', q.on_day, 'pence', q.amount_pence) order by a.created_at, a.id)
      from private.fin_bank_accounts a left join lateral (select b.on_day, b.amount_pence from private.fin_bank_balances b where b.account_id = a.id order by b.on_day desc, b.number desc limit 1) q on true
      where a.company_id = v_company and a.archived_at is null), '[]'),
    'balance', (select to_jsonb(b) from private.fin_cash_balance(v_company) b),
    'plans', coalesce((select jsonb_agg(to_jsonb(p) - array['company_id', 'organisation_id', 'created_by', 'created_at', 'ended_at'] order by p.first_on, p.name) from private.fin_cash_plans p
      where p.company_id = v_company and p.ended_at is null), '[]'),
    'today', private.org_today(p_org));
end;
$$;

create function public.fin_save_cash_settings(p_org uuid, p_company uuid, p jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_keys constant text[] := array['lowest_pence', 'card_days', 'supplier_days', 'pay_every', 'pay_day', 'pay_start', 'hmrc_share_bp', 'hmrc_every', 'hmrc_paid_by', 'vat_scheme', 'vat_every', 'vat_quarter', 'vat_paid_by',
    'sales_vat_bp', 'sales_from', 'tips_owed_pence', 'tips_on'];
  o private.fin_cash_settings;
  n private.fin_cash_settings;
begin
  perform private.require_cash(p_org, p_company);
  if p_company is null or jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'Those settings are not valid.' using errcode = '22023';
  end if;
  if p ? 'sales_vat_bp' and (jsonb_typeof(p -> 'sales_vat_bp') is distinct from 'object' or exists (
       select 1 from jsonb_each(p -> 'sales_vat_bp') v
       where not exists (select 1 from private.fin_lines l where l.key = v.key and l.section = 'sales')
          or case when jsonb_typeof(v.value) = 'number' then (v.value)::numeric not between 0 and 10000 or (v.value)::numeric % 1 <> 0 else true end)) then
    raise exception 'Enter each VAT rate between 0%% and 100%%.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  insert into private.fin_cash_settings (company_id, organisation_id) values (p_company, p_org) on conflict do nothing;
  select * into o from private.fin_cash_settings x where x.company_id = p_company for update;
  n := jsonb_populate_record(o, p);
  perform private.fin_check_day(d) from unnest(array[n.pay_start, n.tips_on]) d;
  -- an answer that belongs to another choice goes with it
  if n.pay_every is distinct from 'month' then n.pay_day := null; end if;
  if n.pay_every is null or n.pay_every = 'month' then n.pay_start := null; end if;
  if n.vat_scheme is null or n.vat_scheme not in ('standard', 'cash') or n.vat_every = 1 then n.vat_quarter := null; end if;
  if n.pay_every is not null and n.pay_day is null and n.pay_start is null then
    raise exception 'Choose when people are paid.' using errcode = '22023';
  end if;
  if n.vat_scheme in ('standard', 'cash') and n.vat_every = 3 and n.vat_quarter is null then
    raise exception 'Choose the months your VAT quarters end in.' using errcode = '22023';
  end if;
  update private.fin_cash_settings x set lowest_pence = n.lowest_pence, card_days = n.card_days, supplier_days = n.supplier_days, pay_every = n.pay_every, pay_day = n.pay_day, pay_start = n.pay_start,
    hmrc_share_bp = n.hmrc_share_bp, hmrc_every = n.hmrc_every, hmrc_paid_by = n.hmrc_paid_by, vat_scheme = n.vat_scheme, vat_every = n.vat_every, vat_quarter = n.vat_quarter, vat_paid_by = n.vat_paid_by,
    sales_vat_bp = n.sales_vat_bp, sales_from = n.sales_from, tips_owed_pence = n.tips_owed_pence, tips_on = n.tips_on, updated_by = (select auth.uid()), updated_at = now()
  where x.company_id = p_company;
  perform private.fin_audit(p_org, 'update', 'fin_cash_settings', p_company, array(select k from jsonb_object_keys(p) k order by k));
exception
  when check_violation or not_null_violation or data_exception then
    if sqlstate = '22023' and sqlerrm !~ 'invalid|out of range' then raise; end if;
    raise exception 'Check the answers: one of them is not possible.' using errcode = '22023';
end;
$$;

create function public.fin_save_bank_account(p_org uuid, p_company uuid, p_id uuid, p_name text, p_overdraft_pence bigint, p_closed boolean default false)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare v_id uuid;
begin
  perform private.require_cash(p_org, p_company);
  perform private.fin_lock(p_org);
  if regexp_replace(p_name, '[^0-9[:alpha:]]', '', 'g') ~ '[0-9]{6}' then raise exception 'Use a name, not the account number. Taventra doesn''t need it.' using errcode = '22023'; end if;
  if p_id is null then
    if (select count(*) from private.fin_bank_accounts a where a.company_id = p_company and a.archived_at is null) >= 20 then raise exception 'A company can have 20 accounts here.' using errcode = '22023'; end if;
    insert into private.fin_bank_accounts (company_id, organisation_id, name, overdraft_pence) values (p_company, p_org, btrim(p_name), coalesce(p_overdraft_pence, 0)) returning id into v_id;
  else
    update private.fin_bank_accounts a set name = btrim(p_name), overdraft_pence = coalesce(p_overdraft_pence, 0), archived_at = case when p_closed then now() end
    where a.id = p_id and a.company_id = p_company and a.organisation_id = p_org and a.archived_at is null returning a.id into v_id;
    if v_id is null then raise exception 'That account was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_audit(p_org, case when p_id is null then 'insert' else 'update' end, 'fin_bank_accounts', v_id, array['name', 'overdraft_pence'] || case when p_closed then array['closed'] else '{}' end);
  return v_id;
exception
  when check_violation or not_null_violation then
    raise exception 'Enter a name, and an overdraft of £0 or more.' using errcode = '22023';
end;
$$;

-- p_items: [{account_id, amount_pence}], one for every account in use.
create function public.fin_save_balances(p_org uuid, p_company uuid, p_day date, p_items jsonb, p_has_day boolean)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
begin
  perform private.require_cash(p_org, p_company);
  if p_day is null or p_day > private.org_today(p_org) then raise exception 'Choose the day of the balance: today or earlier.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_day);
  perform private.fin_lock(p_org);
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0
     or array(select i ->> 'account_id' from jsonb_array_elements(p_items) i order by 1)
        is distinct from array(select a.id::text from private.fin_bank_accounts a where a.company_id = p_company and a.organisation_id = p_org and a.archived_at is null order by 1) then
    raise exception 'Enter the balance of every account on that day.' using errcode = '22023';
  end if;
  insert into private.fin_bank_balances (account_id, on_day, amount_pence, has_day, entered_by)
  select (i ->> 'account_id')::uuid, p_day, (i ->> 'amount_pence')::bigint, coalesce(p_has_day, true), (select auth.uid()) from jsonb_array_elements(p_items) i;
  perform private.fin_audit(p_org, 'insert', 'fin_bank_balances', p_company, array['on_day', 'amount_pence']);
exception
  when check_violation or not_null_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Enter the balance of every account on that day.' using errcode = '22023';
end;
$$;

-- p: id (to change one), name, kind, money_in, amount_pence, first_on, repeats, last_on, vat_period.
create function public.fin_save_cash_plan(p_org uuid, p_company uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v_id uuid;
  n private.fin_cash_plans;
begin
  perform private.require_cash(p_org, p_company);
  if p_company is null or jsonb_typeof(p) is distinct from 'object'
     or exists (select 1 from jsonb_object_keys(p) k where k <> all (array['id', 'name', 'kind', 'money_in', 'amount_pence', 'first_on', 'repeats', 'last_on', 'vat_period'])) then
    raise exception 'This plan is not valid.' using errcode = '22023';
  end if;
  n := jsonb_populate_record(null::private.fin_cash_plans, p);
  perform private.fin_check_day(d) from unnest(array[n.first_on, n.last_on, n.vat_period]) d;
  perform private.fin_lock(p_org);
  if n.id is null then
    insert into private.fin_cash_plans (company_id, organisation_id, name, kind, money_in, amount_pence, first_on, repeats, last_on, vat_period, created_by)
    values (p_company, p_org, btrim(n.name), n.kind, n.money_in, n.amount_pence, n.first_on, coalesce(n.repeats, 'once'), n.last_on, n.vat_period, (select auth.uid())) returning id into v_id;
  else
    update private.fin_cash_plans x set name = btrim(n.name), kind = n.kind, money_in = n.money_in, amount_pence = n.amount_pence, first_on = n.first_on, repeats = coalesce(n.repeats, 'once'), last_on = n.last_on, vat_period = n.vat_period
    where x.id = n.id and x.company_id = p_company and x.organisation_id = p_org and x.ended_at is null returning x.id into v_id;
    if v_id is null then raise exception 'That plan was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_audit(p_org, case when n.id is null then 'insert' else 'update' end, 'fin_cash_plans', v_id, array(select k from jsonb_object_keys(p) k where k <> 'id' order by k));
  return v_id;
exception
  when unique_violation then
    raise exception 'There is a VAT return for that period already. Change that one.' using errcode = '22023';
  when check_violation or not_null_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the plan: a name, an amount above £0, whether it comes in or goes out, and the first day.' using errcode = '22023';
end;
$$;

create function public.fin_end_cash_plan(p_org uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
begin
  perform private.require_cash(p_org, null);
  perform private.fin_lock(p_org);
  update private.fin_cash_plans x set ended_at = now() where x.id = p_id and x.organisation_id = p_org and x.ended_at is null;
  if not found then raise exception 'That plan was not found.' using errcode = '22023'; end if;
  perform private.fin_audit(p_org, 'delete', 'fin_cash_plans', p_id, array['ended_at']);
end;
$$;

-- p_day null: nobody knows any more, so it is not counted.
create function public.fin_expect_invoice(p_org uuid, p_invoice uuid, p_day date)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
begin
  perform private.require_cash(p_org, null);
  if not exists (select 1 from public.ev_invoices i where i.id = p_invoice and i.organisation_id = p_org and i.kind <> 'credit') then raise exception 'That invoice was not found.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_day);
  if p_day < private.org_today(p_org) then raise exception 'Choose today or a later day.' using errcode = '22023'; end if;
  if p_day is null then
    delete from private.fin_expected_on x where x.invoice_id = p_invoice;
  else
    insert into private.fin_expected_on (invoice_id, organisation_id, on_day, set_by) values (p_invoice, p_org, p_day, (select auth.uid()))
    on conflict (invoice_id) do update set on_day = excluded.on_day, set_by = excluded.set_by;
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_expected_on', p_invoice, array['on_day']);
end;
$$;

create function public.fin_tick_cash(p_org uuid, p_company uuid, p_key text, p_due date, p_left boolean)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
begin
  perform private.require_cash(p_org, p_company);
  if p_left is null or p_due is null or p_due > private.org_today(p_org) then raise exception 'Say yes or no for something that was due.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_due);
  insert into private.fin_cash_ticks (company_id, organisation_id, item_key, due_on, left_bank, by_person) values (p_company, p_org, p_key, p_due, p_left, (select auth.uid()))
  on conflict (company_id, item_key, due_on) do update set left_bank = excluded.left_bank, by_person = excluded.by_person, at = now();
  perform private.fin_audit(p_org, 'update', 'fin_cash_ticks', p_company, array['left_bank']);
exception
  when check_violation or not_null_violation then
    raise exception 'Say yes or no for something that was due.' using errcode = '22023';
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'private' and p.proname in ('fin_guard_balance', 'require_cash', 'fin_cash_balance'))
              or (n.nspname = 'public' and p.proname in ('fin_cash_setup', 'fin_save_cash_settings', 'fin_save_bank_account', 'fin_save_balances', 'fin_save_cash_plan', 'fin_end_cash_plan', 'fin_expect_invoice', 'fin_tick_cash')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '^private\.' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end;
$g$;
