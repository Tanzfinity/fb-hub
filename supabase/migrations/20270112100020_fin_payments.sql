-- Taventra Hub · Finance Part 2 (3/9): which bills are paid (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 2.
--
--  * Taventra never pays anybody: a payment here is a record of one that was made. It holds no account number.
--  * A payment has no effect on the profit, so a closed month allows it and nothing is worked out again.
--  * A bill owes its amount with VAT. private.fin_bill_state() says what was paid, what is left and in which state the bill is:
--      paid, part_paid, unpaid; late (its last day to pay has passed); before (its last day to pay, or its own date without one, is
--      before the month the business started recording payments: settled, unless somebody marks it unpaid). Null: payments are not
--      recorded, or the bill is voided.
--  * A credit note is used on a bill of the same supplier and company (method "credit"), or paid back by the supplier (a payment on it).
--  * Several bills are paid in one call, all or nothing. Each comes with the version the person saw.
--  * Nothing is deleted. A payment is undone with a reason. While a payment or a use of a credit counts, the bill keeps its amount, kind,
--    supplier and company, and can't be voided (trigger).
--  * Wages without pay access: every function says "not found", as for a bill that does not exist.
--  * Regular costs say when they are paid: the day, and every 1, 3, 6 or 12 months. The profit still counts them each month.
-- Tests: supabase/tests/fin_payments_test.sql, and every earlier Finance suite.

create table private.fin_bill_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  bill_id uuid not null references private.fin_bills (id) on delete cascade,
  paid_on date not null,
  amount_pence bigint not null check (amount_pence > 0),
  method text not null check (method in ('bank', 'card', 'cash', 'direct_debit', 'credit', 'other')),
  reference text check (char_length(btrim(reference)) between 1 and 80),
  credit_bill_id uuid references private.fin_bills (id) on delete cascade,
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  reversed_at timestamptz,
  reversed_by uuid references public.profiles (id) on delete set null,
  reversed_reason text check (char_length(btrim(reversed_reason)) between 2 and 300),
  constraint fin_bill_payments_credit_check check ((method = 'credit') = (credit_bill_id is not null) and credit_bill_id is distinct from bill_id),
  constraint fin_bill_payments_reversed_check check ((reversed_at is null) = (reversed_reason is null))
);
create index fin_bill_payments_bill_idx on private.fin_bill_payments (bill_id);
create index fin_bill_payments_credit_idx on private.fin_bill_payments (credit_bill_id);
create index fin_bill_payments_org_idx on private.fin_bill_payments (organisation_id, paid_on);
create index fin_bill_payments_recorded_by_idx on private.fin_bill_payments (recorded_by);
create index fin_bill_payments_reversed_by_idx on private.fin_bill_payments (reversed_by);
alter table private.fin_bill_payments enable row level security;
revoke all on private.fin_bill_payments from public, anon, authenticated;

-- Somebody said that a bill from before payments were recorded is still to be paid.
alter table private.fin_bills add column still_owed boolean not null default false;

-- vat_pence and pay_day null: nobody has said.
alter table private.fin_regular_costs
  add column vat_pence bigint check (vat_pence between 0 and 100000000000),
  add column pay_day integer check (pay_day between 1 and 31),
  add column pay_every integer not null default 1 check (pay_every in (1, 3, 6, 12)),
  add column pay_month integer check (pay_month between 1 and 12),
  add constraint fin_regular_costs_pay_check check ((pay_every = 1) = (pay_month is null));

create or replace function private.fin_payments_started(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.fin_bill_payments p where p.organisation_id = p_org and p.reversed_at is null);
$$;

-- p_from: the month payments start (null: not recorded). owed is never null; it is 0 when nothing is to be paid.
create function private.fin_bill_state(b private.fin_bills, p_from date, p_today date)
returns table (paid bigint, owed bigint, state text)
language sql stable security definer set search_path = '' as $$
  select case when s.state is null then null else p.paid end,
         case when s.state is null then null when s.state = 'before' then 0 else b.net_pence + b.vat_pence - p.paid end, s.state
  from (select coalesce(sum(x.amount_pence), 0)::bigint as paid from private.fin_bill_payments x
        where x.reversed_at is null and (x.bill_id = b.id or x.credit_bill_id = b.id)) p
  cross join lateral (select case
    when p_from is null or b.voided_at is not null then null
    when p.paid >= b.net_pence + b.vat_pence then 'paid'
    when not b.still_owed and p.paid = 0 and coalesce(b.due_date, b.bill_date) < p_from then 'before'
    when b.due_date < p_today and not b.is_credit then 'late'
    when p.paid > 0 then 'part_paid'
    else 'unpaid' end as state) s;
$$;

create function private.fin_bill_left(b private.fin_bills)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.owed from private.fin_bill_state(b, (private.fin_settings_of(b.organisation_id)).payments_from, private.org_today(b.organisation_id)) s), 0);
$$;

-- May the caller see this bill: its property, wages only with pay access, and what stands below EBITDA only with the whole business.
create function private.fin_sees_bill(b private.fin_bills)
returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(b.id is not null
    and case when b.location_id is null then private.fin_whole_business(b.organisation_id) else b.location_id in (select private.fin_locations(b.organisation_id)) end
    and (private.fin_line_figure(b.line) is distinct from 'wages' or private.fin_sees_pay(b.organisation_id))
    and (not exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below') or private.fin_whole_business(b.organisation_id)), false);
$$;

-- A bill that the caller may record payments for, locked. p_seen null: any version.
create function private.fin_bill_to_pay(p_org uuid, p_id uuid, p_seen text)
returns private.fin_bills
language plpgsql security definer set search_path = '' as $$
declare b private.fin_bills;
begin
  select * into b from private.fin_bills x where x.id = p_id and x.organisation_id = p_org for update;
  if not private.fin_sees_bill(b) then
    raise exception 'That bill was not found.' using errcode = '22023';
  end if;
  if b.voided_at is not null then raise exception 'The bill from % was voided.', b.supplier_name using errcode = '22023'; end if;
  if p_seen is not null and p_seen is distinct from b.updated_at::text then
    raise exception 'Someone changed the bill from % after you opened this page. Nothing was saved. Look at it as it is now, then try again.', b.supplier_name using errcode = '22023';
  end if;
  return b;
end;
$$;

create function private.require_fin_paying(p_org uuid)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if (private.fin_settings_of(p_org)).payments_from is null then
    raise exception 'Payments are not recorded yet. Choose the month they start in Finance set-up.' using errcode = '22023';
  end if;
end;
$$;

-- p_items: [{"bill_id", "amount_pence", "seen"}], 200 at most. How many payments were saved.
create function public.fin_pay_bills(p_org uuid, p_paid_on date, p_method text, p_reference text, p_items jsonb)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  i record;
  b private.fin_bills;
  v_left bigint;
  v_count integer := 0;
begin
  perform private.require_fin_paying(p_org);
  if p_method is null or p_method not in ('bank', 'card', 'cash', 'direct_debit', 'other') then
    raise exception 'Choose how it was paid.' using errcode = '22023';
  end if;
  perform private.fin_check_day(p_paid_on);
  if p_paid_on is null or p_paid_on > private.org_today(p_org) then
    raise exception 'Choose the day it was paid, not later than today.' using errcode = '22023';
  end if;
  if char_length(btrim(p_reference)) > 80 then raise exception 'The reference can have 80 characters.' using errcode = '22023'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'Choose from 1 to 200 bills.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'amount_pence') is distinct from 'number'
             or jsonb_typeof(e -> 'bill_id') is distinct from 'string' or jsonb_typeof(e -> 'seen') is distinct from 'string') then
    raise exception 'These payments are not valid.' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct e ->> 'bill_id') from jsonb_array_elements(p_items) e) then
    raise exception 'The same bill is there twice. Nothing was saved.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  -- always in the same order, so two people paying at once wait and never block each other
  for i in select (e ->> 'bill_id')::uuid as id, (e ->> 'amount_pence')::numeric as pence, e ->> 'seen' as seen from jsonb_array_elements(p_items) e order by 1 loop
    b := private.fin_bill_to_pay(p_org, i.id, i.seen);
    v_left := private.fin_bill_left(b);
    if v_left = 0 then
      raise exception '%', private.fin_nothing_left(b) using errcode = '22023';
    end if;
    if i.pence <> trunc(i.pence) or i.pence < 1 or i.pence > v_left then
      raise exception 'The bill from % has % left to pay. Enter an amount up to that.', b.supplier_name, private.fin_pounds(v_left) using errcode = '22023';
    end if;
    insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, reference, recorded_by)
    values (p_org, b.id, p_paid_on, i.pence::bigint, p_method, nullif(btrim(p_reference), ''), (select auth.uid()));
    update private.fin_bills x set updated_at = clock_timestamp() where x.id = b.id;
    v_count := v_count + 1;
  end loop;
  perform private.fin_audit(p_org, 'insert', 'fin_bill_payments', case when v_count = 1 then b.id end, array['paid_on', 'amount_pence', 'method']);
  return v_count;
exception
  when data_exception or check_violation then
    if sqlstate = '22023' then raise; end if;
    raise exception 'These payments are not valid.' using errcode = '22023';
end;
$$;

create function private.fin_bill_paid(p_bill uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.amount_pence), 0)::bigint from private.fin_bill_payments x where x.reversed_at is null and (x.bill_id = p_bill or x.credit_bill_id = p_bill);
$$;

-- Why nothing can be paid or used of a bill that has nothing left.
create function private.fin_nothing_left(b private.fin_bills)
returns text
language sql stable security definer set search_path = '' as $$
  select format(case when private.fin_bill_paid(b.id) > 0 then case when b.is_credit then 'The credit note from %s is used already. Nothing was saved.'
                                                                   else 'The bill from %s is paid already. Nothing was saved.' end
                     when b.is_credit then 'The credit note from %s is from before payments were recorded. Mark it as still to be used first.'
                     else 'The bill from %s is from before payments were recorded. Mark it as still to be paid first.' end, b.supplier_name);
$$;

create function private.fin_pounds(p_pence bigint)
returns text
language sql immutable set search_path = '' as $$ select '£' || to_char(p_pence / 100.0, 'FM999,999,999,990.00'); $$;

-- p_credit_seen and p_bill_seen: both as the page showed them, so the same use is never saved twice.
create function public.fin_use_credit(p_org uuid, p_credit uuid, p_bill uuid, p_amount bigint, p_credit_seen text, p_bill_seen text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare c private.fin_bills; b private.fin_bills; v_most bigint; v_id uuid;
begin
  perform private.require_fin_paying(p_org);
  if p_credit_seen is null or p_bill_seen is null then raise exception 'Open the credit note again, then try once more.' using errcode = '22023'; end if;
  perform private.fin_lock(p_org);
  c := private.fin_bill_to_pay(p_org, p_credit, p_credit_seen);
  b := private.fin_bill_to_pay(p_org, p_bill, p_bill_seen);
  if not c.is_credit or b.is_credit then raise exception 'Choose a credit note, and the bill to use it on.' using errcode = '22023'; end if;
  if lower(btrim(c.supplier_name)) <> lower(btrim(b.supplier_name)) or c.company_id is distinct from b.company_id then
    raise exception 'A credit note can be used on a bill of the same supplier and company.' using errcode = '22023';
  end if;
  v_most := least(private.fin_bill_left(c), private.fin_bill_left(b));
  if v_most = 0 then
    raise exception '%', private.fin_nothing_left(case when private.fin_bill_left(c) = 0 then c else b end) using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > v_most then
    raise exception 'Up to % of this credit note can be used on this bill.', private.fin_pounds(v_most) using errcode = '22023';
  end if;
  insert into private.fin_bill_payments (organisation_id, bill_id, paid_on, amount_pence, method, credit_bill_id, recorded_by)
  values (p_org, b.id, private.org_today(p_org), p_amount, 'credit', c.id, (select auth.uid())) returning id into v_id;
  update private.fin_bills x set updated_at = clock_timestamp() where x.id in (b.id, c.id);
  perform private.fin_audit(p_org, 'insert', 'fin_bill_payments', b.id, array['amount_pence', 'credit_bill_id']);
  return v_id;
end;
$$;

create function public.fin_reverse_payment(p_org uuid, p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare p private.fin_bill_payments;
begin
  perform private.require_fin_paying(p_org);
  perform private.fin_lock(p_org);
  select * into p from private.fin_bill_payments x where x.id = p_id and x.organisation_id = p_org for update;
  begin
    if p.id is null then raise exception '' using errcode = '22023'; end if;
    perform private.fin_bill_to_pay(p_org, x, null) from unnest(array[p.bill_id, p.credit_bill_id]) x where x is not null;
  exception when invalid_parameter_value then
    raise exception 'That payment was not found.' using errcode = '22023';
  end;
  if p.reversed_at is not null then raise exception 'This payment was already undone.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then raise exception 'Say why the payment is undone.' using errcode = '22023'; end if;
  update private.fin_bill_payments x set reversed_at = now(), reversed_by = (select auth.uid()), reversed_reason = btrim(p_reason) where x.id = p_id;
  update private.fin_bills x set updated_at = clock_timestamp() where x.id in (p.bill_id, p.credit_bill_id);
  perform private.fin_audit(p_org, 'update', 'fin_bill_payments', p.bill_id, array['reversed_at', 'reversed_reason']);
end;
$$;

-- p_owed false: that was a mistake; it counts as settled again.
create function public.fin_mark_unpaid(p_org uuid, p_bill uuid, p_owed boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
declare b private.fin_bills;
begin
  perform private.require_fin_paying(p_org);
  perform private.fin_lock(p_org);
  b := private.fin_bill_to_pay(p_org, p_bill, null);
  if coalesce(b.due_date, b.bill_date) >= (private.fin_settings_of(p_org)).payments_from then
    raise exception 'This bill counts as unpaid until a payment is recorded.' using errcode = '22023';
  end if;
  if private.fin_bill_paid(b.id) > 0 then raise exception 'This bill has a payment. Undo the payment first.' using errcode = '22023'; end if;
  update private.fin_bills x set still_owed = coalesce(p_owed, true), updated_at = clock_timestamp() where x.id = b.id;
  perform private.fin_audit(p_org, 'update', 'fin_bills', b.id, array['still_owed']);
end;
$$;

-- The payments of one bill, or the uses of one credit note, also those undone: the newest first. hidden: the other bill is not the
-- caller's to see, so nothing of it is told, and the payment is not theirs to undo.
create function public.fin_bill_payments(p_org uuid, p_bill uuid)
returns table (id uuid, bill_id uuid, paid_on date, amount_pence bigint, method text, reference text, credit_bill_id uuid, other_reference text,
  recorded_by text, recorded_at timestamptz, reversed_at timestamptz, reversed_by text, reversed_reason text, hidden boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare b private.fin_bills;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  select * into b from private.fin_bills x where x.id = p_bill and x.organisation_id = p_org;
  if not private.fin_sees_bill(b) then
    raise exception 'That bill was not found.' using errcode = '22023';
  end if;
  return query
  select p.id, case when p.bill_id = p_bill or o.seen then p.bill_id end, p.paid_on, p.amount_pence, p.method, p.reference,
    case when p.credit_bill_id = p_bill or o.seen then p.credit_bill_id end, case when o.seen then o.reference end,
    (select f.full_name from public.profiles f where f.id = p.recorded_by), p.recorded_at, p.reversed_at,
    (select f.full_name from public.profiles f where f.id = p.reversed_by), p.reversed_reason, not coalesce(o.seen, true)
  from private.fin_bill_payments p
  left join lateral (select x.reference, private.fin_sees_bill(x) as seen from private.fin_bills x
                     where x.id = case when p.bill_id = p_bill then p.credit_bill_id else p.bill_id end) o on true
  where p.organisation_id = p_org and (p.bill_id = p_bill or p.credit_bill_id = p_bill)
  order by p.recorded_at desc, p.id;
end;
$$;

create function private.fin_guard_paid_bill()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.net_pence, new.vat_pence, new.is_credit, new.voided_at, new.company_id, lower(btrim(new.supplier_name)))
     is distinct from (old.net_pence, old.vat_pence, old.is_credit, old.voided_at, old.company_id, lower(btrim(old.supplier_name)))
     and private.fin_bill_paid(old.id) > 0 then
    raise exception 'This bill has a payment. Undo the payment first, then change or void the bill.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger fin_bills_paid before update on private.fin_bills for each row execute function private.fin_guard_paid_bill();

-- The first month of a cost's payments that is not before p_month.
create function private.fin_pay_month_from(p_month date, p_every integer, p_pay_month integer)
returns date
language sql immutable set search_path = '' as $$
  select (p_month + ((coalesce(p_pay_month, 1) - extract(month from p_month)::integer + 12) % p_every) * interval '1 month')::date;
$$;

-- When a regular cost is paid between two days, and how much with VAT. A payment is for the months up to the next one, and every month
-- of a cost is paid once:
--  * months before the first regular payment are paid in the month it starts;
--  * a cost that was changed had its last payment in full, and the new amount starts after the months that this paid. If it is higher,
--    the difference for those months is paid when the change starts. If it is lower, no money back is expected;
--  * a cost that ends is not paid for months after it.
-- A day that nobody has said counts as the 1st, and VAT that nobody has said as none.
create function private.fin_regular_due(c private.fin_regular_costs, p_from date, p_to date)
returns table (due date, pence bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_price constant bigint := c.net_pence + coalesce(c.vat_pence, 0);
  v_last constant date := coalesce(c.to_month, 'infinity'::date);
  v_paid date;
  v_paid_price bigint;
  m date := c.from_month;
  n date;
begin
  if v_last < c.from_month then return; end if;
  with recursive earlier as (
    select x.* from private.fin_regular_costs x where x.replaced_by = c.id
    union all select x.* from earlier e join private.fin_regular_costs x on x.replaced_by = e.id)
  select (private.fin_pay_month_from((e.to_month + interval '1 month')::date, e.pay_every, e.pay_month) - interval '1 month')::date, e.net_pence + coalesce(e.vat_pence, 0)
  into v_paid, v_paid_price
  from earlier e where e.to_month >= e.from_month order by 1 desc, e.from_month limit 1;
  if v_paid >= c.from_month then
    pence := (v_price - v_paid_price) * (select count(*) from generate_series(c.from_month::timestamp, least(v_paid, v_last)::timestamp, interval '1 month'));
    due := least(m + coalesce(c.pay_day, 1) - 1, (m + interval '1 month - 1 day')::date);
    if pence > 0 and due between p_from and p_to then return next; end if;
    m := (v_paid + interval '1 month')::date;
  end if;
  while m <= least(v_last, p_to) loop
    n := private.fin_pay_month_from((m + interval '1 month')::date, c.pay_every, c.pay_month);
    due := least(m + coalesce(c.pay_day, 1) - 1, (m + interval '1 month - 1 day')::date);
    pence := v_price * (select count(*) from generate_series(m::timestamp, (n - interval '1 month')::timestamp, interval '1 month') g(x)
                        where c.replaced_by is not null or g.x <= v_last);
    if due between p_from and p_to then return next; end if;
    m := n;
  end loop;
end;
$$;

create or replace function public.fin_save_regular_cost(p_org uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  o private.fin_regular_costs;
  n private.fin_regular_costs;
  b private.fin_regular_costs;
  v_keys constant text[] := array['id', 'location_id', 'company_id', 'name', 'line', 'area', 'net_pence', 'from_month', 'to_month', 'people',
    'vat_pence', 'pay_day', 'pay_every', 'pay_month'];
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'This cost is not valid.' using errcode = '22023';
  end if;
  n := jsonb_populate_record(null::private.fin_regular_costs, p);
  perform private.fin_check_day(n.from_month), private.fin_check_day(n.to_month);
  n.name := btrim(n.name);
  n.from_month := date_trunc('month', n.from_month)::date;
  n.to_month := date_trunc('month', n.to_month)::date;
  if n.area is null and exists (select 1 from private.fin_lines l where l.key = n.line and not l.by_area) then n.area := 'shared'; end if;
  perform private.fin_check_ahead(p_org, greatest(n.from_month, n.to_month));
  if n.from_month is null or n.to_month < n.from_month then
    raise exception 'Choose the month it starts, and a last month that is not earlier.' using errcode = '22023';
  end if;

  perform private.fin_lock(p_org);
  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, true, false, n.from_month, n.to_month);
  perform private.fin_check_open(p_org, n.location_id, n.from_month, coalesce(n.to_month, 'infinity'::date));
  if n.id is not null then
    select * into o from private.fin_regular_costs c where c.id = n.id and c.organisation_id = p_org for update;
    if o.id is null then raise exception 'That cost was not found.' using errcode = '22023'; end if;
    if o.replaced_by is not null then
      perform private.require_finance(p_org, 'finance.bills', o.location_id);
      raise exception 'This cost was already changed. Nothing was saved. Open it again in the list and change the newest amount.' using errcode = '22023';
    end if;
    perform private.fin_end_cost(p_org, o, (greatest(o.from_month, n.from_month) - interval '1 month')::date);
    for b in with recursive earlier as (
               select c.* from private.fin_regular_costs c where c.replaced_by = o.id
               union all select c.* from earlier e join private.fin_regular_costs c on c.replaced_by = e.id)
             select e.* from earlier e where e.to_month >= greatest(e.from_month, n.from_month) loop
      perform private.fin_end_cost(p_org, b, (greatest(b.from_month, n.from_month) - interval '1 month')::date);
    end loop;
  end if;
  -- An answer that was not sent stays as it was.
  n.vat_pence := case when p ? 'vat_pence' then n.vat_pence else o.vat_pence end;
  n.pay_day := case when p ? 'pay_day' then n.pay_day else o.pay_day end;
  n.pay_month := case when p ? 'pay_month' or p ? 'pay_every' then n.pay_month else o.pay_month end;
  n.pay_every := coalesce(n.pay_every, o.pay_every, 1);
  if n.pay_every = 1 then n.pay_month := null; end if;
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.company_id is null then raise exception 'Choose which company this cost belongs to.' using errcode = '22023'; end if;
  insert into private.fin_regular_costs (organisation_id, location_id, company_id, name, line, area, net_pence, from_month, to_month, people, created_by,
    vat_pence, pay_day, pay_every, pay_month)
  values (p_org, n.location_id, n.company_id, n.name, n.line, n.area, n.net_pence, n.from_month, n.to_month, n.people, (select auth.uid()),
    n.vat_pence, n.pay_day, n.pay_every, n.pay_month)
  returning id into n.id;
  update private.fin_regular_costs c set replaced_by = n.id where c.id = o.id;
  perform private.fin_mark_stale(p_org, n.location_id is null, n.location_id, n.from_month, n.to_month);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_regular_costs', n.id,
    array(select k from jsonb_object_keys(p) k where k <> 'id' order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the cost: a name, a cost line, an amount above £0, the month it starts, and when it is paid. A number of people is for wages only.' using errcode = '22023';
end;
$$;

drop function public.fin_regular_costs(uuid, uuid);
create function public.fin_regular_costs(p_org uuid, p_location uuid)
returns table (id uuid, location_id uuid, company_id uuid, name text, line text, area text, net_pence bigint, from_month date, to_month date, replaced_by uuid, people integer,
  vat_pence bigint, pay_day integer, pay_every integer, pay_month integer)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_pay boolean := coalesce(private.fin_sees_pay(p_org), false);
  v_whole boolean;
  v_mine uuid[];
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  v_whole := private.fin_whole_business(p_org);
  v_mine := array(select private.fin_locations(p_org));
  return query
  select c.id, c.location_id, c.company_id, c.name, c.line, c.area, c.net_pence, c.from_month, c.to_month, c.replaced_by, c.people,
    c.vat_pence, c.pay_day, c.pay_every, c.pay_month
  from private.fin_regular_costs c
  where c.organisation_id = p_org and (v_pay or private.fin_line_figure(c.line) is distinct from 'wages')
    -- what stands below EBITDA is for people who cover the whole business, as on the bills
    and (v_whole or not exists (select 1 from private.fin_lines l where l.key = c.line and l.section = 'below'))
    and case when p_location is not null then c.location_id = p_location
             when c.location_id is null then v_whole
             else c.location_id = any (v_mine) end
  order by c.line, c.from_month desc, c.id;
end;
$$;

-- As before, with what is paid and left. p_list: "months" (bills that count in these months), "due" (to be paid between these days, without
-- those already paid) or "owed" (everything with something left to pay, whatever its months). The last two give the first due first.
drop function public.fin_bills(uuid, uuid, date, date);
create function public.fin_bills(p_org uuid, p_location uuid, p_from date, p_to date, p_list text default 'months')
returns table (id uuid, location_id uuid, company_id uuid, supplier_id uuid, supplier_name text, reference text, bill_date date,
  due_date date, from_month date, to_month date, line text, area text, net_pence bigint, vat_pence bigint, is_credit boolean,
  is_capital boolean, one_off boolean, one_off_reason text, note text, created_at timestamptz, voided_at timestamptz,
  void_reason text, seen text, people integer,
  paid_pence bigint, left_pence bigint, pay_state text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_pay boolean := coalesce(private.fin_sees_pay(p_org), false);
  v_whole boolean;
  v_mine uuid[];
  v_below text[];
  v_from constant date := (private.fin_settings_of(p_org)).payments_from;
  v_today constant date := private.org_today(p_org);
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  if p_list is null or p_list not in ('months', 'due', 'owed') then raise exception 'This list is not valid.' using errcode = '22023'; end if;
  perform private.fin_check_day(p_from), private.fin_check_day(p_to);
  v_whole := private.fin_whole_business(p_org);
  v_mine := array(select private.fin_locations(p_org));
  -- What stands below EBITDA is for people who cover the whole business.
  v_below := case when v_whole then '{}' else array(select l.key from private.fin_lines l where l.section = 'below') end;
  return query
  select b.id, b.location_id, b.company_id, b.supplier_id, b.supplier_name, b.reference, b.bill_date, b.due_date, b.from_month, b.to_month,
    b.line, b.area, b.net_pence, b.vat_pence, b.is_credit, b.is_capital, b.one_off, b.one_off_reason, b.note, b.created_at, b.voided_at, b.void_reason, b.updated_at::text, b.people, q.paid, q.owed, q.state
  from private.fin_bills b
  cross join lateral private.fin_bill_state(b, v_from, v_today) q
  where b.organisation_id = p_org and case p_list when 'owed' then q.owed > 0
                                              when 'due' then b.due_date between p_from and p_to and b.voided_at is null and coalesce(q.owed > 0, true)
                                              else b.from_month <= p_to and b.to_month >= date_trunc('month', p_from)::date end
    and (v_pay or private.fin_line_figure(b.line) is distinct from 'wages') and b.line <> all (v_below)
    and case when p_location is not null then b.location_id = p_location
             when b.location_id is null then v_whole
             else b.location_id = any (v_mine) end
  order by case when p_list <> 'months' then coalesce(b.due_date, 'infinity'::date) end, b.bill_date desc, b.created_at desc, b.id;
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'private' and p.proname in ('fin_payments_started', 'fin_bill_state', 'fin_bill_left', 'fin_bill_to_pay', 'require_fin_paying', 'fin_bill_paid', 'fin_pounds',
                                                          'fin_guard_paid_bill', 'fin_regular_due', 'fin_pay_month_from', 'fin_sees_bill', 'fin_nothing_left'))
              or (n.nspname = 'public' and p.proname in ('fin_pay_bills', 'fin_use_credit', 'fin_reverse_payment', 'fin_mark_unpaid', 'fin_bill_payments', 'fin_bills', 'fin_regular_costs')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$g$;
grant execute on function public.fin_pay_bills(uuid, date, text, text, jsonb), public.fin_use_credit(uuid, uuid, uuid, bigint, text, text), public.fin_reverse_payment(uuid, uuid, text),
  public.fin_mark_unpaid(uuid, uuid, boolean), public.fin_bill_payments(uuid, uuid), public.fin_bills(uuid, uuid, date, date, text), public.fin_regular_costs(uuid, uuid) to authenticated;
