-- Taventra Hub · Finance Part 1 (3/8): bills, regular monthly costs and typed sales (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 3.
--
--  * Amounts are whole pence without VAT. A bill covering several months (36 at most) is split evenly:
--    the parts differ by a penny at most and always add back to the bill (private.fin_spread).
--  * A figure that another part of Taventra counts cannot be billed as well, except a credit note for stock: it comes
--    off what Stock counted. Older bills beside a module are never dropped or added quietly: the business chooses
--    (private.fin_work_out_month).
--  * Nothing is deleted. A bill is voided with a reason; a regular cost whose amount changes ends the
--    month before and a new row starts. A regular cost ended the month before it starts never counts.
--  * Nothing is added to a locked month (private.fin_month_locked, completed in 6/7). Voiding a bill of a
--    locked month is allowed: the month keeps its figures and says "changed since locking".
--  * Typed wages and employer costs need pay access to write or read. The lists leave them out for everybody else,
--    without saying so: a date or a supplier would already say something about one person's pay.
--  * Typed wages say how many people they are for ("people"). private.fin_typed_people() gives the number that decides whether
--    somebody with finance.wage_totals sees the month's typed total (6/7). An empty number keeps it hidden.
--  * The same supplier and reference twice is refused only when the caller may see the first one; a credit note may
--    quote the number of the bill it corrects.
--  * Costs below EBITDA need the whole business. Tax belongs to the company, never to a property.
--  * Sales can be typed as one amount without VAT for a property, type of sales and month (private.fin_sales), so a business
--    with Finance only has a full profit and loss. That is one more source, never added to takings, events or treatments:
--    refused once the business has chosen another source, and the business is asked when a month has both. Days are typed
--    as takings, in the Rota module.
-- Tests: supabase/tests/fin_costs_test.sql.

create table private.fin_bills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the whole business
  company_id uuid,
  supplier_id uuid references public.suppliers (id) on delete set null,
  supplier_name text not null check (char_length(btrim(supplier_name)) between 2 and 120),
  reference text check (char_length(btrim(reference)) between 1 and 80),
  bill_date date not null,
  due_date date,
  from_month date not null check (extract(day from from_month) = 1),
  to_month date not null check (extract(day from to_month) = 1),
  line text not null references private.fin_lines (key),
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  net_pence bigint not null check (net_pence between 1 and 100000000000),
  vat_pence bigint not null default 0 check (vat_pence between 0 and 100000000000),
  is_credit boolean not null default false,
  is_capital boolean not null default false,
  one_off boolean not null default false,
  one_off_reason text check (char_length(btrim(one_off_reason)) between 2 and 300),
  note text check (char_length(note) <= 1000),
  people integer check (people between 1 and 100000),   -- how many people these wages are for
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.profiles (id) on delete set null,
  void_reason text check (char_length(btrim(void_reason)) between 2 and 300),
  constraint fin_bills_months_check check (to_month >= from_month and to_month < from_month + interval '36 months'),
  constraint fin_bills_one_off_check check (not one_off or one_off_reason is not null),
  constraint fin_bills_void_check check ((voided_at is null) = (void_reason is null)),
  constraint fin_bills_people_line_check check (people is null or line in ('wages', 'employer_costs')),
  constraint fin_bills_tax_check check (line <> 'tax' or location_id is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id)
);
create index fin_bills_reference_idx on private.fin_bills (organisation_id, lower(btrim(supplier_name)), lower(btrim(reference)))
  where voided_at is null and reference is not null;
create index fin_bills_months_idx on private.fin_bills (organisation_id, location_id, from_month, to_month);
create index fin_bills_location_idx on private.fin_bills (location_id, organisation_id);
create index fin_bills_company_idx on private.fin_bills (company_id, organisation_id);
create index fin_bills_supplier_idx on private.fin_bills (supplier_id);
create index fin_bills_line_idx on private.fin_bills (line);
create index fin_bills_created_by_idx on private.fin_bills (created_by);
create index fin_bills_voided_by_idx on private.fin_bills (voided_by);

create table private.fin_regular_costs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,
  company_id uuid,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  line text not null references private.fin_lines (key),
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  net_pence bigint not null check (net_pence between 1 and 100000000000),
  from_month date not null check (extract(day from from_month) = 1),
  to_month date check (extract(day from to_month) = 1),
  people integer check (people between 1 and 100000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_by uuid references public.profiles (id) on delete set null,
  -- the row that carries on after a change. It is changed there, never here: two rows would count the same months.
  replaced_by uuid references private.fin_regular_costs (id),
  constraint fin_regular_costs_months_check check (to_month is null or to_month >= from_month - interval '1 month'),
  constraint fin_regular_costs_people_line_check check (people is null or line in ('wages', 'employer_costs')),
  constraint fin_regular_costs_tax_check check (line <> 'tax' or location_id is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id)
);
create index fin_regular_costs_org_idx on private.fin_regular_costs (organisation_id, location_id, from_month);
create index fin_regular_costs_location_idx on private.fin_regular_costs (location_id, organisation_id);
create index fin_regular_costs_company_idx on private.fin_regular_costs (company_id, organisation_id);
create index fin_regular_costs_line_idx on private.fin_regular_costs (line);
create index fin_regular_costs_created_by_idx on private.fin_regular_costs (created_by);
create index fin_regular_costs_ended_by_idx on private.fin_regular_costs (ended_by);
create index fin_regular_costs_replaced_by_idx on private.fin_regular_costs (replaced_by);

-- Sales of a month typed in Finance: one amount without VAT for each property and type of sales. £0 is an amount.
create table private.fin_sales (
  location_id uuid not null,
  figure text not null check (figure in ('sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other')),
  month date not null check (extract(day from month) = 1),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  net_pence bigint not null check (net_pence between 0 and 100000000000),
  entered_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (location_id, figure, month),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id)
);
create index fin_sales_location_idx on private.fin_sales (location_id, organisation_id);
create index fin_sales_org_idx on private.fin_sales (organisation_id, month);
create index fin_sales_entered_by_idx on private.fin_sales (entered_by);

-- "Nothing was spent": a cost of one month that somebody says was really £0. Something entered later counts instead. What a business
-- never has is 'not_used' (fin_not_used), which goes on in every later month.
create table private.fin_nothing_spent (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  line text not null references private.fin_lines (key),
  month date not null check (extract(day from month) = 1),
  said_by uuid references public.profiles (id) on delete set null,
  said_at timestamptz not null default now(),
  constraint fin_nothing_spent_once unique nulls not distinct (organisation_id, location_id, line, month),
  constraint fin_nothing_spent_tax_check check (line <> 'tax' or location_id is null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_nothing_spent_location_idx on private.fin_nothing_spent (location_id, organisation_id);
create index fin_nothing_spent_line_idx on private.fin_nothing_spent (line);
create index fin_nothing_spent_said_by_idx on private.fin_nothing_spent (said_by);

alter table private.fin_nothing_spent enable row level security;
alter table private.fin_sales enable row level security;
alter table private.fin_bills enable row level security;
alter table private.fin_regular_costs enable row level security;
revoke all on private.fin_bills, private.fin_regular_costs, private.fin_sales, private.fin_nothing_spent from public, anon, authenticated;

create function private.fin_spread(p_pence bigint, p_from date, p_to date)
returns table (month date, pence bigint)
language sql immutable set search_path = '' as $$
  select (date_trunc('month', p_from) + make_interval(months => i - 1))::date,
         (round(p_pence::numeric * i / n) - round(p_pence::numeric * (i - 1) / n))::bigint
  from (select ((extract(year from p_to) - extract(year from p_from)) * 12
                + extract(month from p_to) - extract(month from p_from) + 1)::integer as n) c,
       generate_series(1, c.n) i
  order by 1;
$$;

-- The figure in fin_sources that a cost line belongs to, if any.
create function private.fin_line_figure(p_line text)
returns text
language sql immutable set search_path = '' as $$
  select case when p_line in ('stock_food', 'stock_drink', 'stock_other') then 'stock'
              when p_line in ('cleaning', 'repairs', 'agency') then p_line
              when p_line in ('wages', 'employer_costs') then 'wages' end;
$$;

-- Completed in 6/7, when months can be locked.
create function private.fin_month_locked(p_org uuid, p_location uuid, p_from date, p_to date)
returns boolean
language sql stable security definer set search_path = '' as $$ select false; $$;

create function private.fin_check_open(p_org uuid, p_location uuid, p_from date, p_to date)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.fin_month_locked(p_org, p_location, p_from, p_to) then
    raise exception 'This would change a month that is closed. Reopen the month first, or choose other months.' using errcode = '22023';
  end if;
end;
$$;

-- A cost for a month that no screen can open would be lost.
create function private.fin_check_ahead(p_org uuid, p_month date)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_month > date_trunc('month', private.org_today(p_org)) + make_interval(months => private.fin_months_ahead()) then
    raise exception 'Choose months up to % months from now.', private.fin_months_ahead() using errcode = '22023';
  end if;
end;
$$;

-- A property that closed for good is worked out up to the month it closed: a later amount would never be seen.
-- p_to: the last month it would count (null: no end).
create function private.fin_check_closed(p_org uuid, p_location uuid, p_to date)
returns void
language plpgsql stable security definer set search_path = '' as $$
declare x record;
begin
  select l.name, to_char(l.archived_at, 'FMMonth YYYY') as month into x from public.locations l
  where l.id = p_location and l.organisation_id = p_org and coalesce(p_to, 'infinity'::date) > date_trunc('month', l.archived_at);
  if found then
    raise exception '% closed in %. Nothing can count there after that. Choose % or earlier as the last month.', x.name, x.month, x.month using errcode = '22023';
  end if;
end;
$$;

-- What every bill and regular cost must respect. p_counts false: a purchase kept out of profit.
-- p_from, p_to: the months it covers (p_to null: no end).
create function private.fin_check_cost(p_org uuid, p_location uuid, p_line text, p_area text, p_counts boolean, p_credit boolean, p_from date, p_to date)
returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  l private.fin_lines;
  v_figure text := private.fin_line_figure(p_line);
  x record;
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_closed(p_org, p_location, p_to);
  select * into l from private.fin_lines f where f.key = p_line and f.section not in ('sales', 'unmatched', 'memo');
  if l.key is null then raise exception 'Choose a cost line.' using errcode = '22023'; end if;
  if l.section = 'below' and not private.fin_whole_business(p_org) then
    raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
  end if;
  if p_line = 'tax' and p_location is not null then
    raise exception 'Tax belongs to the company, not to a property.' using errcode = '22023';
  end if;
  if v_figure = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can enter wages.' using errcode = '42501';
  end if;
  if p_area is null or (not l.by_area and p_area <> 'shared') then
    raise exception 'Choose the part of the business this cost belongs to.' using errcode = '22023';
  end if;
  if v_figure is not null and p_counts then
    select loc.name, s.owner into x
    from public.locations loc
    -- as it is when the cost starts, and at each later choice in the months it covers
    cross join lateral (select p_from as day union select c.from_day from private.fin_sources c
                        where c.location_id = loc.id and c.figure = v_figure and c.from_day > p_from and (p_to is null or c.from_day <= p_to)) d
    cross join lateral private.fin_source(p_org, loc.id, v_figure, d.day) s
    where loc.organisation_id = p_org and (loc.id = p_location or (p_location is null and loc.archived_at is null)) and s.owner <> 'bills'
      -- cleaning and agency are often bought both ways: refused only once the business has chosen
      and (s.chosen or v_figure not in ('cleaning', 'agency'))
      and not (p_credit and v_figure = 'stock' and s.owner = 'stock')
    order by loc.name limit 1;
    if found then
      raise exception '% for % %. Change this in Finance settings to use bills instead.',
        case v_figure when 'stock' then 'Stock purchases' when 'repairs' then 'Repairs' when 'cleaning' then 'Cleaning materials'
             when 'agency' then 'Agency costs' else 'Wages' end, x.name,
        case x.owner when 'stock' then 'come from Stock' when 'maintenance' then 'come from Maintenance'
                     when 'clock' then 'come from Time & Attendance and pay' else 'are set as not used' end
        using errcode = '22023';
    end if;
  end if;
end;
$$;

-- To change a bill, "seen" is its version from public.fin_bills(). Somebody else may have saved it since the form was opened.
create function public.fin_save_bill(p_org uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  o private.fin_bills;
  n private.fin_bills;
  v_keys constant text[] := array['id', 'seen', 'location_id', 'company_id', 'supplier_id', 'supplier_name', 'reference', 'bill_date', 'due_date',
    'from_month', 'to_month', 'line', 'area', 'net_pence', 'vat_pence', 'is_credit', 'is_capital', 'one_off', 'one_off_reason', 'note', 'people'];
begin
  -- Before anything is said about the content: the module, the permission and two-step sign-in.
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'This bill is not valid.' using errcode = '22023';
  end if;
  n := jsonb_populate_record(null::private.fin_bills, p);
  perform private.fin_check_day(d) from unnest(array[n.bill_date, n.due_date, n.from_month, n.to_month]) d;
  n.supplier_name := btrim(n.supplier_name);
  n.reference := nullif(btrim(n.reference), '');
  n.one_off_reason := nullif(btrim(n.one_off_reason), '');
  n.note := nullif(btrim(n.note), '');
  n.vat_pence := coalesce(n.vat_pence, 0);
  n.is_credit := coalesce(n.is_credit, false);
  n.is_capital := coalesce(n.is_capital, false);
  n.one_off := coalesce(n.one_off, false);
  n.from_month := date_trunc('month', coalesce(n.from_month, n.bill_date))::date;
  n.to_month := date_trunc('month', coalesce(n.to_month, n.from_month))::date;
  if n.area is null and exists (select 1 from private.fin_lines l where l.key = n.line and not l.by_area) then n.area := 'shared'; end if;
  perform private.fin_check_ahead(p_org, greatest(n.from_month, n.to_month));

  perform private.fin_lock(p_org);
  if n.id is not null then
    select * into o from private.fin_bills b where b.id = n.id and b.organisation_id = p_org for update;
    if o.id is null then raise exception 'That bill was not found.' using errcode = '22023'; end if;
    -- The caller must be allowed to change the bill as it stands, not only as it will be.
    perform private.require_finance(p_org, 'finance.bills', o.location_id);
    if private.fin_line_figure(o.line) = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
      raise exception 'Only someone who can see pay can change wages.' using errcode = '42501';
    end if;
    if exists (select 1 from private.fin_lines l where l.key = o.line and l.section = 'below') and not private.fin_whole_business(p_org) then
      raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
    end if;
    if o.voided_at is not null then raise exception 'This bill was voided and cannot change. Add it again.' using errcode = '22023'; end if;
    if p ->> 'seen' is distinct from o.updated_at::text then
      raise exception 'Someone changed this bill after you opened it. Nothing was saved. Open the bill again to see it as it is now, then make your change.' using errcode = '22023';
    end if;
    if not o.is_capital then perform private.fin_check_open(p_org, o.location_id, o.from_month, o.to_month); end if;
  end if;
  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital, n.is_credit, n.from_month, n.to_month);
  if n.supplier_id is not null then
    select coalesce(n.supplier_name, s.name) into n.supplier_name from public.suppliers s where s.id = n.supplier_id and s.organisation_id = p_org;
    if not found then raise exception 'That supplier was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
  if not n.is_capital then perform private.fin_check_open(p_org, n.location_id, n.from_month, n.to_month); end if;
  if n.reference is not null and exists (
      select 1 from private.fin_bills b
      where b.organisation_id = p_org and b.voided_at is null and b.id is distinct from o.id and b.is_credit = n.is_credit
        and lower(btrim(b.supplier_name)) = lower(n.supplier_name) and lower(btrim(b.reference)) = lower(n.reference)
        and case when b.location_id is null then private.fin_whole_business(p_org) else b.location_id in (select private.fin_locations(p_org)) end
        and (private.fin_line_figure(b.line) is distinct from 'wages' or coalesce(private.fin_sees_pay(p_org), false))) then
    raise exception 'A bill from this supplier with this reference is already entered.' using errcode = '22023';
  end if;

  if o.id is null then
    insert into private.fin_bills (organisation_id, location_id, company_id, supplier_id, supplier_name, reference, bill_date, due_date,
      from_month, to_month, line, area, net_pence, vat_pence, is_credit, is_capital, one_off, one_off_reason, note, people, created_by)
    values (p_org, n.location_id, n.company_id, n.supplier_id, n.supplier_name, n.reference, n.bill_date, n.due_date,
      n.from_month, n.to_month, n.line, n.area, n.net_pence, n.vat_pence, n.is_credit, n.is_capital, n.one_off, n.one_off_reason,
      n.note, n.people, (select auth.uid()))
    returning id into n.id;
  else
    update private.fin_bills b set location_id = n.location_id, company_id = n.company_id, supplier_id = n.supplier_id,
      supplier_name = n.supplier_name, reference = n.reference, bill_date = n.bill_date, due_date = n.due_date,
      from_month = n.from_month, to_month = n.to_month, line = n.line, area = n.area, net_pence = n.net_pence, vat_pence = n.vat_pence,
      is_credit = n.is_credit, is_capital = n.is_capital, one_off = n.one_off, one_off_reason = n.one_off_reason,
      note = n.note, people = n.people, updated_at = clock_timestamp()
    where b.id = o.id;
    perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  end if;
  -- a cost of the whole business can cover any property
  perform private.fin_mark_stale(p_org, n.location_id is null, n.location_id, n.from_month, n.to_month);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_bills', n.id,
    array(select k from jsonb_object_keys(p) k where k not in ('id', 'seen') order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    -- our own messages come through as they are
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the bill: supplier, dates, up to 36 months, an amount above £0, and a reason if it is a one-off. A number of people is for wages only.' using errcode = '22023';
end;
$$;

create function public.fin_void_bill(p_org uuid, p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare o private.fin_bills;
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_lock(p_org);
  select * into o from private.fin_bills b where b.id = p_id and b.organisation_id = p_org for update;
  if o.id is null then raise exception 'That bill was not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', o.location_id);
  if private.fin_line_figure(o.line) = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can change wages.' using errcode = '42501';
  end if;
  if exists (select 1 from private.fin_lines l where l.key = o.line and l.section = 'below') and not private.fin_whole_business(p_org) then
    raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
  end if;
  if o.voided_at is not null then raise exception 'This bill is already voided.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 2 and 300 then
    raise exception 'Say why the bill is voided.' using errcode = '22023';
  end if;
  update private.fin_bills b set voided_at = now(), voided_by = (select auth.uid()), void_reason = btrim(p_reason), updated_at = clock_timestamp() where b.id = p_id;
  perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  perform private.fin_audit(p_org, 'update', 'fin_bills', p_id, array['voided_at', 'void_reason']);
end;
$$;

-- Bills that touch the months asked for, newest first. p_location null: every property the caller covers,
-- and the business-wide bills if they cover the whole business. Wages are left out without pay access.
create function public.fin_bills(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (id uuid, location_id uuid, company_id uuid, supplier_id uuid, supplier_name text, reference text, bill_date date,
  due_date date, from_month date, to_month date, line text, area text, net_pence bigint, vat_pence bigint, is_credit boolean,
  is_capital boolean, one_off boolean, one_off_reason text, note text, created_at timestamptz, voided_at timestamptz,
  void_reason text, seen text, people integer)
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
  perform private.fin_check_day(p_from), private.fin_check_day(p_to);
  v_whole := private.fin_whole_business(p_org);
  v_mine := array(select private.fin_locations(p_org));
  return query
  select b.id, b.location_id, b.company_id, b.supplier_id, b.supplier_name, b.reference, b.bill_date, b.due_date, b.from_month, b.to_month,
    b.line, b.area, b.net_pence, b.vat_pence, b.is_credit, b.is_capital, b.one_off, b.one_off_reason, b.note, b.created_at, b.voided_at, b.void_reason, b.updated_at::text, b.people
  from private.fin_bills b
  where b.organisation_id = p_org and b.from_month <= p_to and b.to_month >= date_trunc('month', p_from)::date
    and (v_pay or private.fin_line_figure(b.line) is distinct from 'wages')
    and case when p_location is not null then b.location_id = p_location
             when b.location_id is null then v_whole
             else b.location_id = any (v_mine) end
  order by b.bill_date desc, b.created_at desc, b.id;
end;
$$;

-- With an id: from the month given, the cost is as described here; the earlier row ends the month before, and so does any
-- row before that one. A row is changed once. After that the row that replaced it is the one to change: a page that was opened
-- earlier, or the same form sent twice, would otherwise count two amounts in the same months.
create function public.fin_save_regular_cost(p_org uuid, p jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  o private.fin_regular_costs;
  n private.fin_regular_costs;
  b private.fin_regular_costs;
  v_keys constant text[] := array['id', 'location_id', 'company_id', 'name', 'line', 'area', 'net_pence', 'from_month', 'to_month', 'people'];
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
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.company_id is null then raise exception 'Choose which company this cost belongs to.' using errcode = '22023'; end if;
  insert into private.fin_regular_costs (organisation_id, location_id, company_id, name, line, area, net_pence, from_month, to_month, people, created_by)
  values (p_org, n.location_id, n.company_id, n.name, n.line, n.area, n.net_pence, n.from_month, n.to_month, n.people, (select auth.uid()))
  returning id into n.id;
  update private.fin_regular_costs c set replaced_by = n.id where c.id = o.id;
  perform private.fin_mark_stale(p_org, n.location_id is null, n.location_id, n.from_month, n.to_month);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_regular_costs', n.id,
    array(select k from jsonb_object_keys(p) k where k <> 'id' order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the cost: a name, a cost line, an amount above £0 and the month it starts. A number of people is for wages only.' using errcode = '22023';
end;
$$;

-- One cost of one month was £0 (p_nothing), or that was a mistake. The month's own rules: open, begun, and the place counts then.
create function public.fin_set_nothing_spent(p_org uuid, p_location uuid, p_line text, p_month date, p_nothing boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
declare m0 constant date := date_trunc('month', p_month)::date; l private.fin_lines;
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_day(p_month);
  select * into l from private.fin_lines f where f.key = p_line and f.section not in ('sales', 'unmatched', 'memo');
  if l.key is null or m0 is null then raise exception 'Choose a cost line and a month.' using errcode = '22023'; end if;
  if l.key = 'tax' and p_location is not null then raise exception 'Tax belongs to the company, not to a property.' using errcode = '22023'; end if;
  if l.section = 'below' and not private.fin_whole_business(p_org) then
    raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
  end if;
  if private.fin_line_figure(l.key) = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can change wages.' using errcode = '42501';
  end if;
  if m0 > private.org_today(p_org) then raise exception 'This month has not begun.' using errcode = '22023'; end if;
  perform private.fin_check_closed(p_org, p_location, m0);
  perform private.fin_lock(p_org);
  perform private.fin_check_open(p_org, p_location, m0, m0);
  if coalesce(p_nothing, true) then
    if private.fin_has_accounts(p_org, p_location, m0) then
      raise exception 'The figures of this month come from the accounts.' using errcode = '22023';
    end if;
    if exists (select 1 from private.fin_cost_rows(p_org, p_location, m0) c where c.line = l.key)
       -- wages are never nothing by accident: not while anybody has hours or pay there
       or (l.key = 'wages' and exists (select 1 from private.fin_wage_rows(p_org, p_location, m0) w where w.line = 'wages')) then
      raise exception 'Something is entered for this cost in this month already.' using errcode = '22023';
    end if;
    insert into private.fin_nothing_spent (organisation_id, location_id, line, month, said_by) values (p_org, p_location, l.key, m0, (select auth.uid()))
    on conflict on constraint fin_nothing_spent_once do nothing;
  else
    delete from private.fin_nothing_spent n
    where n.organisation_id = p_org and n.location_id is not distinct from p_location and n.line = l.key and n.month = m0;
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, m0, m0);
  perform private.fin_audit(p_org, 'update', 'fin_nothing_spent', p_location, array[l.key]);
end;
$$;

create function private.fin_end_cost(p_org uuid, o private.fin_regular_costs, p_last date)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.bills', o.location_id);
  if private.fin_line_figure(o.line) = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'Only someone who can see pay can change wages.' using errcode = '42501';
  end if;
  if exists (select 1 from private.fin_lines l where l.key = o.line and l.section = 'below') and not private.fin_whole_business(p_org) then
    raise exception 'Depreciation, interest and tax need access to the whole business.' using errcode = '42501';
  end if;
  if o.to_month is not null and p_last >= o.to_month then
    if p_last = o.to_month then return; end if;
    raise exception 'This cost has already ended. Add a new one.' using errcode = '22023';
  end if;
  perform private.fin_check_open(p_org, o.location_id, (p_last + interval '1 month')::date, coalesce(o.to_month, 'infinity'::date));
  update private.fin_regular_costs c set to_month = p_last, ended_by = (select auth.uid()) where c.id = o.id;
  perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, p_last, o.to_month);
end;
$$;

-- p_to_month: the last month it counts. The month before it starts means it never counted. Only the newest amount can be ended:
-- ending an earlier one would leave months without a cost while the newer one goes on.
create function public.fin_end_regular_cost(p_org uuid, p_id uuid, p_to_month date)
returns void
language plpgsql security definer set search_path = '' as $$
declare o private.fin_regular_costs; v_last date := date_trunc('month', p_to_month)::date;
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  perform private.fin_check_day(p_to_month);
  perform private.fin_check_ahead(p_org, p_to_month);
  perform private.fin_lock(p_org);
  select * into o from private.fin_regular_costs c where c.id = p_id and c.organisation_id = p_org for update;
  if o.id is null then raise exception 'That cost was not found.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', o.location_id);
  if o.replaced_by is not null then
    raise exception 'This cost was already changed. Nothing was saved. Open it again in the list and end the newest amount.' using errcode = '22023';
  end if;
  perform private.fin_check_closed(p_org, o.location_id, v_last);
  if v_last is null or v_last < o.from_month - interval '1 month' then
    raise exception 'Choose the last month it counts.' using errcode = '22023';
  end if;
  perform private.fin_end_cost(p_org, o, v_last);
  perform private.fin_audit(p_org, 'update', 'fin_regular_costs', p_id, array['to_month']);
end;
$$;

create function public.fin_regular_costs(p_org uuid, p_location uuid)
returns table (id uuid, location_id uuid, company_id uuid, name text, line text, area text, net_pence bigint, from_month date, to_month date, replaced_by uuid, people integer)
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
  select c.id, c.location_id, c.company_id, c.name, c.line, c.area, c.net_pence, c.from_month, c.to_month, c.replaced_by, c.people
  from private.fin_regular_costs c
  where c.organisation_id = p_org and (v_pay or private.fin_line_figure(c.line) is distinct from 'wages')
    and case when p_location is not null then c.location_id = p_location
             when c.location_id is null then v_whole
             else c.location_id = any (v_mine) end
  order by c.line, c.from_month desc, c.id;
end;
$$;

-- Bills and regular costs of one property (null = the business itself) in one month, whoever counts the figure: one row
-- for each line and area. one_off_pence: the part from bills marked as one-off. credit_pence: the part from credit notes.
-- bills: how many parts are not credit notes.
create function private.fin_cost_rows(p_org uuid, p_location uuid, p_month date)
returns table (line text, area text, pence bigint, source text, one_off_pence bigint, credit_pence bigint, bills integer)
language sql stable security definer set search_path = '' as $$
  with parts as (
    select b.line, b.area, case when b.is_credit then -s.pence else s.pence end as pence, 'bills' as kind, b.one_off, b.is_credit
    from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
    where b.organisation_id = p_org and b.location_id is not distinct from p_location and b.voided_at is null and not b.is_capital
      and p_month between b.from_month and b.to_month and s.month = p_month
    union all
    select c.line, c.area, c.net_pence, 'regular', false, false
    from private.fin_regular_costs c
    where c.organisation_id = p_org and c.location_id is not distinct from p_location
      and c.from_month <= p_month and (c.to_month is null or c.to_month >= p_month)
  )
  select x.line, x.area, sum(x.pence)::bigint, case when count(distinct x.kind) = 2 then 'bills_and_regular' else min(x.kind) end,
         sum(x.pence) filter (where x.one_off)::bigint, coalesce(sum(x.pence) filter (where x.is_credit), 0)::bigint,
         count(*) filter (where not x.is_credit)::integer
  from parts x
  group by x.line, x.area;
$$;

-- The largest number of people that one typed wage of this month is for: null when none says. Never added up, because two
-- entries can be for the same people. An entry that the month's credit notes could cancel does not count, and neither does
-- a credit note: what is left could be somebody else's pay.
create function private.fin_typed_people(p_org uuid, p_location uuid, p_month date)
returns integer
language sql stable security definer set search_path = '' as $$
  with parts as (
    select b.people, s.pence, b.is_credit
    from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
    where b.organisation_id = p_org and b.location_id is not distinct from p_location and b.voided_at is null and not b.is_capital
      and private.fin_line_figure(b.line) = 'wages' and p_month between b.from_month and b.to_month and s.month = p_month
    union all
    select c.people, c.net_pence, false from private.fin_regular_costs c
    where c.organisation_id = p_org and c.location_id is not distinct from p_location and private.fin_line_figure(c.line) = 'wages'
      and c.from_month <= p_month and (c.to_month is null or c.to_month >= p_month)
  )
  select max(x.people) filter (where not x.is_credit and x.pence > (select coalesce(sum(k.pence) filter (where k.is_credit), 0) from parts k)) from parts x;
$$;

-- p_net_pence null: take the amount away. Refused when the business has chosen another source for these sales that month, and
-- when p_was_pence, the amount the person had in front of them (null: none), is not the one that is saved.
create function public.fin_save_sales(p_org uuid, p_location uuid, p_figure text, p_month date, p_net_pence bigint, p_was_pence bigint default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  s record;
  v_found boolean;
  v_now bigint;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if p_figure is null or p_figure not in ('sales_rooms', 'sales_food_drink', 'sales_events', 'sales_spa', 'sales_other') then
    raise exception 'Choose the type of sales.' using errcode = '22023';
  end if;
  perform private.fin_check_months(p_org, p_month, p_month, 1);
  if p_net_pence not between 0 and 100000000000 then
    raise exception 'Enter sales without VAT, £0 or more.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  perform private.fin_check_open(p_org, p_location, m0, m0);
  select true, x.net_pence into v_found, v_now from private.fin_sales x where x.location_id = p_location and x.figure = p_figure and x.month = m0;
  if v_now is distinct from p_was_pence and v_now is distinct from p_net_pence then
    raise exception 'Someone changed this amount after you opened the page. Look at what is saved now, then save again.' using errcode = '22023';
  end if;
  if p_net_pence is not null then perform private.fin_check_closed(p_org, p_location, m0); end if;
  if p_net_pence is null then
    if v_found is null then return; end if;
    delete from private.fin_sales x where x.location_id = p_location and x.figure = p_figure and x.month = m0;
  else
    select * into s from private.fin_source(p_org, p_location, p_figure, m0);
    if s.chosen and s.owner <> 'typed' then
      raise exception 'These sales %. Change this in Finance settings to type them instead.',
        case s.owner when 'takings' then 'come from takings' when 'events' then 'come from Events' when 'spa' then 'come from Spa' else 'are set as not used' end
        using errcode = '22023';
    end if;
    insert into private.fin_sales (location_id, figure, month, organisation_id, net_pence, entered_by)
    values (p_location, p_figure, m0, p_org, p_net_pence, (select auth.uid()))
    on conflict (location_id, figure, month) do update set net_pence = excluded.net_pence, entered_by = excluded.entered_by, updated_at = now();
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, m0, m0);
  perform private.fin_audit(p_org, case when p_net_pence is null then 'delete' when v_found then 'update' else 'insert' end, 'fin_sales', p_location, array[p_figure]);
end;
$$;

-- Typed sales of the months asked for. p_location null: every property the caller covers.
create function public.fin_sales(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (location_id uuid, figure text, month date, net_pence bigint, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_mine uuid[];
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_location is not null then perform private.require_finance(p_org, 'finance.view', p_location); end if;
  perform private.fin_check_day(p_from), private.fin_check_day(p_to);
  v_mine := array(select private.fin_locations(p_org));
  return query
  select x.location_id, x.figure, x.month, x.net_pence, x.updated_at from private.fin_sales x
  where x.organisation_id = p_org and x.month between date_trunc('month', p_from)::date and p_to
    and case when p_location is not null then x.location_id = p_location else x.location_id = any (v_mine) end
  order by x.month desc, x.location_id, x.figure;
end;
$$;

-- Whether something typed in counts while this owner has the figure. Not chosen: it counts, or the business is asked.
create function private.fin_counts(p_kind text, p_is_credit boolean, p_figure text, p_owner text, p_chosen boolean)
returns boolean
language sql immutable set search_path = '' as $$
  select not p_chosen or p_owner = case when p_kind = 'sales' then 'typed' else 'bills' end or (p_is_credit and p_figure = 'stock' and p_owner = 'stock');
$$;

-- Bills, regular costs and typed sales of one property that count for a figure in some month from p_from on.
create function private.fin_counting(p_org uuid, p_location uuid, p_figure text, p_from date)
returns setof private.fin_counted
language sql stable security definer set search_path = '' as $$
  with x as (
    select 'bill' as kind, b.id, b.supplier_name as name, b.reference, b.line, b.from_month, b.to_month, b.is_credit
    from private.fin_bills b where b.organisation_id = p_org and b.location_id = p_location and b.voided_at is null and not b.is_capital and private.fin_line_figure(b.line) = p_figure
    union all
    select 'regular', c.id, c.name, null, c.line, c.from_month, c.to_month, false
    from private.fin_regular_costs c where c.organisation_id = p_org and c.location_id = p_location and private.fin_line_figure(c.line) = p_figure
      and (c.to_month is null or c.to_month >= c.from_month)
    union all
    select 'sales', null, null, null, s.figure, s.month, s.month, false from private.fin_sales s where s.organisation_id = p_org and s.location_id = p_location and s.figure = p_figure
  )
  select x.kind, x.id, x.name, x.reference, x.line, x.from_month, x.to_month, x.is_credit from x
  where (x.to_month is null or x.to_month >= date_trunc('month', p_from)::date)
    and exists (select 1
      from (select greatest(x.from_month, p_from) as day union select c.from_day from private.fin_sources c
            where c.location_id = p_location and c.figure = p_figure and c.from_day > greatest(x.from_month, p_from) and (x.to_month is null or c.from_day <= x.to_month)) d
      cross join lateral private.fin_source(p_org, p_location, p_figure, d.day) s
      where private.fin_counts(x.kind, x.is_credit, p_figure, s.owner, s.chosen));
$$;

-- Which of these no longer count, now that the choice from p_from has changed. Null: none. The newest 100, and how many more.
create function private.fin_stops(p_org uuid, p_location uuid, p_figure text, p_from date, p_counted private.fin_counted[])
returns jsonb
language sql stable security definer set search_path = '' as $$
  with x as (
    select c.*, row_number() over (order by c.from_month desc, c.id) as n
    from unnest(p_counted) c cross join lateral private.fin_source(p_org, p_location, p_figure, greatest(c.from_month, p_from)) s
    where not private.fin_counts(c.kind, c.is_credit, p_figure, s.owner, s.chosen)
  ), told as (
    -- typed wages: somebody without pay access hears that there are some, no more
    select x.*, x.n <= 100 and (p_figure <> 'wages' or coalesce(private.fin_sees_pay(p_org), false)) as listed from x
  )
  select jsonb_build_object(
    'bills', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'reference', t.reference, 'line', t.line, 'from_month', t.from_month, 'to_month', t.to_month) order by t.n)
                      filter (where t.listed and t.kind = 'bill'), '[]'),
    'regular_costs', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'line', t.line, 'from_month', t.from_month, 'to_month', t.to_month) order by t.n)
                              filter (where t.listed and t.kind = 'regular'), '[]'),
    'sales_months', coalesce(jsonb_agg(t.from_month order by t.n) filter (where t.listed and t.kind = 'sales'), '[]'),
    'more', case when p_figure = 'wages' and not coalesce(private.fin_sees_pay(p_org), false) then 0 else count(*) filter (where not t.listed) end,
    'pay_costs', p_figure = 'wages' and not coalesce(private.fin_sees_pay(p_org), false))
  from told t having count(*) > 0;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and p.proname like 'fin\_%'
             and (n.nspname = 'private' or p.proname in ('fin_save_bill', 'fin_void_bill', 'fin_bills', 'fin_save_regular_cost', 'fin_end_regular_cost', 'fin_regular_costs', 'fin_save_sales', 'fin_sales', 'fin_set_nothing_spent')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$g$;
grant execute on function public.fin_save_bill(uuid, jsonb), public.fin_void_bill(uuid, uuid, text), public.fin_bills(uuid, uuid, date, date),
  public.fin_save_regular_cost(uuid, jsonb), public.fin_end_regular_cost(uuid, uuid, date), public.fin_regular_costs(uuid, uuid),
  public.fin_save_sales(uuid, uuid, text, date, bigint, bigint), public.fin_sales(uuid, uuid, date, date),
  public.fin_set_nothing_spent(uuid, uuid, text, date, boolean) to authenticated;
