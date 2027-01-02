-- Taventra Hub · Finance Part 5, 3/5: bank balances, and bills that are kept in Xero. Plan: docs/superpowers/plans/2026-12-31-finance-part-5-xero.md, task 6.
--  * Bank: the balance at the end of yesterday of each bank account, as the books there have it. It is a row of fin_bank_balances like a typed one, and what a person
--    typed for a day stays for that day. An account without a balance has none: never £0. No account that was typed is ever closed by a reading: one with the same
--    name joins, and about each other one that could be an account of Xero a person is asked. Until the answer there is no figure, since it may count money twice.
--  * Bills: from a day that the business chooses, a company's bills are kept there. Each night all of them come again (open ones, and those paid in the last six
--    months, so that what left the bank, the VAT and the budget stay right). Bills of that day and later that were typed here don't count, and none can be added.
--  * Which bill is a wage is told by the matching of its accounts. Only the cash flow shows these bills, and it asks for finance.cash, the whole business and pay access.
-- Nothing here calls anybody and nothing is scheduled.

alter table private.fin_links
  add column bills_from date,                -- bills of this day and later are kept there
  add column bills_read_at timestamptz,
  add column bills_problem text check (bills_problem in ('unreadable', 'permission')),
  add column bills_skipped integer not null default 0 check (bills_skipped >= 0),
  add column bills_back_at timestamptz,      -- moved back to here, with so many that were not paid
  add column bills_back integer not null default 0 check (bills_back >= 0),
  add column bank_read_at timestamptz,
  add column bank_problem text check (bank_problem in ('unreadable', 'permission')),
  add constraint fin_links_bills_from_a_day check ((bills_in = 'provider') = (bills_from is not null));

alter table private.fin_bank_accounts
  add column link_id uuid references private.fin_links (id) on delete set null,
  add column external_id text check (char_length(external_id) between 1 and 200),   -- stays after disconnecting, so that connecting again finds the account
  add column from_link boolean not null default false,   -- made by a reading; false: a person typed it, and only a person closes it
  add column gone_at timestamptz,            -- no longer in use there. One that a reading made is closed in the same moment
  add column not_there_at timestamptz;       -- a person said that it is not in the accounting software
create unique index fin_bank_accounts_external_once on private.fin_bank_accounts (company_id, external_id) where external_id is not null;
create index fin_bank_accounts_link_idx on private.fin_bank_accounts (link_id);
alter table private.fin_bank_balances add column from_link boolean not null default false;

create table private.fin_link_bills (
  link_id uuid not null references private.fin_links (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 200),
  supplier_name text not null check (char_length(supplier_name) between 1 and 200),
  number text check (char_length(number) between 1 and 200),
  bill_date date not null,
  due_date date,
  total_pence bigint not null check (total_pence between 1 and 100000000000),
  vat_pence bigint not null check (vat_pence between 0 and total_pence),
  owed_pence bigint not null check (owed_pence between 0 and total_pence),
  status text not null generated always as (case when owed_pence = 0 then 'paid' else 'open' end) stored,
  lines jsonb not null default '[]',         -- [{account, pence}], without VAT
  payments jsonb not null default '[]',      -- [{day, pence, seen}]; seen: it came without a day, so this is the day on which it was first read
  read_at timestamptz not null,
  primary key (link_id, external_id)
);
create index fin_link_bills_org_idx on private.fin_link_bills (organisation_id);
alter table private.fin_link_bills enable row level security;
revoke all on private.fin_link_bills from public, anon, authenticated, service_role;
create trigger aa_shared_demo before insert or update or delete on private.fin_link_bills for each row execute function private.shared_demo_read_only();

-- A bill, or the part of it that is on one line. Its share of any amount of the bill is round(amount * hi) - round(amount * lo), so that the parts add up.
-- line: null when an account is not matched, or in two ways. counts: not a wage or a cost below the profit, which the forecast has from elsewhere.
create type private.fin_link_part as (bill text, supplier text, bill_date date, due date, line text, counts boolean, total bigint, vat bigint, owed bigint, payments jsonb, lo numeric, hi numeric);

-- A delivery that has no bill typed here: covered is what the bills of the accounting software take off it.
create type private.fin_link_delivery as (batch_id uuid, location_id uuid, supplier_id uuid, at timestamptz, stock_line text, pence bigint, covered bigint);

-- From which day this company's bills are kept in the accounting software; never: infinity.
create function private.fin_kept_from(p_company uuid)
returns date
language sql stable security definer set search_path = '' as $$
  select coalesce((select l.bills_from from private.fin_links l where l.company_id = p_company and l.status <> 'disconnected' and l.bills_in = 'provider'), 'infinity'::date);
$$;

-- What is switched on and was not allowed when somebody signed in. The practice system has no permissions.
create function private.fin_link_lacks(l private.fin_links)
returns text[]
language sql immutable security definer set search_path = '' as $$
  select array(select x.part from (values (1, 'bank', l.reads_bank and not l.scopes && array['accounting.reports.banksummary.read']),
    (2, 'bills', l.bills_in = 'provider' and not l.scopes && array['accounting.invoices.read', 'accounting.invoices'])) x(n, part, lacks) where x.lacks and l.provider <> 'mock_xero' order by x.n);
$$;

create function private.fin_link_bill_parts(p_company uuid, p_supplier_days integer)
returns setof private.fin_link_part
language sql stable security definer set search_path = '' as $$
  -- a bill goes along with its parts: joined to them afterwards, all bills were walked once for each part whenever the database took the table to be empty
  with k as (select l.id, l.organisation_id, l.bills_from from private.fin_links l where l.company_id = p_company and l.status <> 'disconnected' and l.bills_in = 'provider'),
  m as materialized (
    select a.account_key, case when bool_or(private.fin_line_figure(a.line) = 'wages') then 'wages' when not bool_or(a.left_out) and count(distinct a.line) = 1 then min(a.line) end as line
    from k join private.fin_account_map a on a.organisation_id = k.organisation_id
    where a.location_id is null or a.location_id in (select p.location_id from k j cross join lateral private.fin_cash_places(j.organisation_id, p_company) p) group by a.account_key),
  b as materialized (select z.* from k join private.fin_link_bills z on z.link_id = k.id and z.bill_date >= k.bills_from),
  g as materialized (
    select b.external_id, m.line, sum(coalesce(x.pence, 0)) as net, b.supplier_name, b.bill_date, b.due_date, b.total_pence, b.vat_pence, b.owed_pence, (array_agg(b.payments))[1] as payments
    from b left join lateral jsonb_to_recordset(b.lines) x(account text, pence bigint) on true left join m on m.account_key = x.account
    group by b.external_id, m.line, b.supplier_name, b.bill_date, b.due_date, b.total_pence, b.vat_pence, b.owed_pence),
  s as materialized (
    select g.*, sum(g.net) over w as upto, sum(g.net) over (partition by g.external_id) as total, bool_or(g.line = 'wages') over (partition by g.external_id) as pay, row_number() over w as n
    from g window w as (partition by g.external_id order by g.line nulls last rows unbounded preceding)),
  p as (
    select s.*, s.line as part, (s.upto - s.net) / s.total as lo, s.upto / s.total as hi from s where s.total <> 0
    -- lines that come to nothing say nothing about the parts
    union all select s.*, case when s.pay then 'wages' end, 0, 1 from s where s.total = 0 and s.n = 1)
  select p.external_id, p.supplier_name, p.bill_date, coalesce(p.due_date, p.bill_date + p_supplier_days), p.part,
    private.fin_line_figure(p.part) is distinct from 'wages' and not exists (select 1 from private.fin_lines l where l.key = p.part and l.section = 'below'),
    p.total_pence, p.vat_pence, p.owed_pence, p.payments, p.lo, p.hi
  from p;
$$;

-- Deliveries without a bill typed here. Their bills may be in the accounting software: those of the same supplier and kind of goods take them off, the oldest first.
-- A supplier that has another name there is held against the bills of all whose name is not known here.
create function private.fin_link_unbilled(p_org uuid, p_places uuid[], p_parts private.fin_link_part[], p_not text[])
returns setof private.fin_link_delivery
language sql stable security definer set search_path = '' as $$
  with u as materialized (select u.*, private.fin_supplier_key(h.name) as who from private.fin_unbilled(p_org, p_places) u left join public.suppliers h on h.id = u.supplier_id),
  b as materialized (select p.line, private.fin_supplier_key(p.supplier) as who, sum(round((p.total - p.vat) * (p.hi - p.lo))) as pence from unnest(p_parts) p where p.counts and p.line is not null and p.bill <> all (p_not) group by 1, 2),
  c as (select b.line, k.who, sum(b.pence) as pence from b cross join lateral (select case when exists (select 1 from u where u.stock_line = b.line and u.who = b.who) then b.who else '' end as who) k group by 1, 2),
  q as (select u.*, k.who as held, sum(u.pence) over (partition by u.stock_line, k.who order by u.at, u.batch_id, u.location_id) as upto
        from u cross join lateral (select case when exists (select 1 from b where b.line = u.stock_line and b.who = u.who) then u.who else '' end as who) k)
  select q.batch_id, q.location_id, q.supplier_id, q.at, q.stock_line, q.pence - x.covered, x.covered
  from q left join c on c.line = q.stock_line and c.who = q.held cross join lateral (select greatest(0, least(q.pence, coalesce(c.pence, 0) - (q.upto - q.pence)))::bigint as covered) x;
$$;

-- Moved back to here, or disconnected: nothing of the other side stays.
create function private.tg_fin_link_money()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'disconnected' then new.bills_in := 'taventra'; new.bills_from := null; new.reads_bank := false; end if;
  if new.bills_in = 'taventra' and old.bills_in = 'provider' then
    new.bills_read_at := null; new.bills_problem := null; new.bills_skipped := 0;
    -- without those that were typed here as well: they count again
    new.bills_back_at := now();
    new.bills_back := (select count(*) from private.fin_link_bills b where b.link_id = new.id and b.status = 'open' and b.bill_date >= old.bills_from
      and not exists (select 1 from private.fin_bills c where c.organisation_id = new.organisation_id and c.voided_at is null and not c.is_credit and c.bill_date = b.bill_date and c.net_pence + c.vat_pence = b.total_pence
        and private.fin_supplier_key(c.supplier_name) = private.fin_supplier_key(b.supplier_name) and coalesce(c.company_id, private.fin_company_of(new.organisation_id, c.location_id)) = new.company_id));
  elsif new.bills_in = 'provider' then
    new.bills_back_at := null; new.bills_back := 0;
    -- an earlier first day: what lies between was not read
    if new.bills_from < old.bills_from then new.bills_read_at := null; end if;
  end if;
  if not new.reads_bank then new.bank_problem := null; end if;
  return new;
end;
$$;
create trigger fin_links_rules_of_money before update on private.fin_links for each row execute function private.tg_fin_link_money();
create function private.tg_fin_link_money_gone()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bills_in = 'taventra' then delete from private.fin_link_bills b where b.link_id = new.id; end if;
  if new.status = 'disconnected' then update private.fin_bank_accounts a set link_id = null where a.link_id = new.id; end if;
  return null;
end;
$$;
create trigger fin_links_money_gone after update on private.fin_links for each row
  when ((old.bills_in = 'provider' and new.bills_in = 'taventra') or (new.status = 'disconnected' and old.status <> 'disconnected')) execute function private.tg_fin_link_money_gone();

-- The accounts of a company that a person has to say something about: one that was typed and could be an account that the reading brought in, or is no longer in use there.
create function private.fin_accounts_open(p_company uuid)
returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from private.fin_links k join private.fin_bank_accounts a on a.company_id = k.company_id
  where k.company_id = p_company and k.status <> 'disconnected' and k.reads_bank and a.archived_at is null and a.link_id is null and a.not_there_at is null
    and (a.gone_at is not null or exists (select 1 from private.fin_bank_accounts t where t.link_id = k.id and t.from_link and t.archived_at is null));
$$;

-- The day of the balance: the newest. Of accounts that are read, the newest on which they were read or all have one: a balance that somebody typed for one of them today waits for the others.
create function private.fin_cash_day(p_company uuid)
returns date
language sql stable security definer set search_path = '' as $$
  with k as (select l.id from private.fin_links l where l.company_id = p_company and l.status <> 'disconnected' and l.reads_bank),
  a as (select x.id from private.fin_bank_accounts x join k on k.id = x.link_id where x.company_id = p_company and x.archived_at is null),
  d as (select b.on_day, bool_or(b.from_link) or count(distinct b.account_id) = (select count(*) from a) as good from private.fin_bank_balances b join a on a.id = b.account_id group by 1)
  select case when exists (select 1 from a) then (select coalesce(max(d.on_day) filter (where d.good), max(d.on_day)) from d)
    else (select max(b.on_day) from private.fin_bank_balances b join private.fin_bank_accounts x on x.id = b.account_id where x.company_id = p_company and x.archived_at is null) end;
$$;

-- The balance of a company: every account has one on the last day. Beside accounts that are read, one that is typed counts with its last one of that day or before.
-- None while it isn't known whether two accounts are one.
create or replace function private.fin_cash_balance(p_company uuid)
returns table (on_day date, pence bigint, has_day boolean, overdraft bigint, entered_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with k as (select l.id from private.fin_links l where l.company_id = p_company and l.status <> 'disconnected' and l.reads_bank),
  a as materialized (select x.id, x.overdraft_pence, x.link_id is null and exists (select 1 from k join private.fin_bank_accounts y on y.link_id = k.id where y.archived_at is null) as beside
             from private.fin_bank_accounts x where x.company_id = p_company and x.archived_at is null),
  d as (select private.fin_cash_day(p_company) as day),
  l as (select a.id, a.overdraft_pence, q.amount_pence, a.beside or q.has_day as has_day, q.entered_at from a cross join d
        left join lateral (select b.* from private.fin_bank_balances b where b.account_id = a.id and (b.on_day = d.day or a.beside)
                           order by b.on_day > d.day, case when b.on_day > d.day then b.on_day - d.day else d.day - b.on_day end, b.number desc limit 1) q on true)
  select d.day, sum(l.amount_pence)::bigint, bool_and(l.has_day), sum(l.overdraft_pence)::bigint, max(l.entered_at) from l cross join d
  where not exists (select 1 from private.fin_accounts_open(p_company))
  group by d.day having count(*) > 0 and count(*) = count(l.amount_pence);
$$;

do $p$
declare s text; v text; x record;
begin
  for x in select * from (values
    (1, 'private.fin_cash_moves(uuid,uuid)', $q$  v_due date;
  p0 date;
begin
$q$, $q$  v_due date;
  p0 date;
  v_kept constant date := private.fin_kept_from(p_company);     -- bills of this day and later are kept in the accounting software
  v_parts private.fin_link_part[] := '{}';
  v_once text[] := '{}';     -- what a monthly cost would take on a day, and a bill of the accounting software takes already
  v_stands text[] := '{}';   -- and that bill
  v_orders uuid[] := '{}';   -- an order that is billed there
  v_bought text[] := '{}';   -- and its bill
  v_left private.fin_link_delivery[];   -- deliveries, less what its bills cover
begin
$q$),
    (2, 'private.fin_cash_moves(uuid,uuid)', $q$f.credit_bill_id is null and f.paid_on >= v_open
$q$, $q$f.credit_bill_id is null and f.paid_on >= v_open and b.bill_date < v_kept
$q$),
    (3, 'private.fin_cash_moves(uuid,uuid)', $q$b.voided_at is null and not b.is_credit and coalesce(z.state$q$, $q$b.voided_at is null and not b.is_credit and b.bill_date < v_kept and coalesce(z.state$q$),
    (4, 'private.fin_cash_moves(uuid,uuid)', $q$  -- event invoices, and the rest of a confirmed event's price on its day.$q$, $q$  -- bills that are kept in the accounting software: what is left to pay, and what was paid since the balance
  if v_kept < 'infinity' then
    v_parts := array(select p from private.fin_link_bill_parts(p_company, s.supplier_days) p);
    -- a monthly cost that was typed here and its bill there are one cost: the same line and price, a month apart at most, the nearest first, each once. Not a bill from before it began
    for x in
      with d as materialized (
        select c.id, c.name, c.line, c.net_pence, c.vat_pence, c.from_month, q.due, q.pence from private.fin_regular_costs c cross join lateral private.fin_regular_due(c, v_ask - 185, e + 10) q
        where c.organisation_id = p_org and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company)
      select p.bill, d.id || '/' || d.due as cost from unnest(v_parts) p join d on d.line = p.line and abs(d.due - p.due) <= 31 and p.due >= d.from_month - 7 and (d.pence = p.total or d.vat_pence is null and d.pence = p.total - p.vat)
      where p.counts and p.lo = 0 and p.hi = 1 order by abs(d.due - p.due), p.due, p.bill, d.due, d.name, d.id
    loop
      if x.bill <> all (v_stands) and x.cost <> all (v_once) then v_stands := v_stands || x.bill; v_once := v_once || x.cost; end if;
    end loop;
    -- an order of a purchase and its bill there: the same supplier and price, each once
    for x in
      select p.bill, o.id from (select z.bill, min(z.supplier) as supplier, min(z.bill_date) as day, min(z.total) as total, min(z.vat) as vat from unnest(v_parts) z group by z.bill having bool_and(z.counts)) p
      join private.fin_purchases u on u.organisation_id = p_org and u.stage in ('approved', 'ordered', 'in_use') and coalesce(u.company_id, private.fin_company_of(p_org, u.location_id)) = p_company
      cross join lateral private.fin_order_left(u.id) q join private.fin_purchase_orders o on o.id = q.order_id
      where q.net > 0 and p.bill <> all (v_stands) and p.day >= o.ordered_on - 31 and private.fin_supplier_key(p.supplier) = private.fin_supplier_key(o.supplier_name)
        and (p.total = round(q.net * (1 + o.vat_pence::numeric / o.net_pence)) or p.total - p.vat = q.net)
      order by abs(p.day - o.ordered_on), p.day, p.bill, o.ordered_on, o.id
    loop
      if x.bill <> all (v_bought) and x.id <> all (v_orders) then v_bought := v_bought || x.bill; v_orders := v_orders || x.id; end if;
    end loop;
    v_moves := v_moves || array(
      select row(greatest(t, k.due), k.due, coalesce(private.fin_cash_part(p.line), 'other'), p.supplier, -q.pence, -round(q.pence::numeric * p.vat / p.total)::bigint, 'known', 'link_bill', null, null, 'ahead', null)::private.fin_cash_move
      from unnest(v_parts) p cross join lateral (select private.fin_workday(p_org, p.due, -1) as due) k cross join lateral (select (round(p.owed * p.hi) - round(p.owed * p.lo))::bigint as pence) q
      where p.counts and q.pence <> 0 and k.due <= e
      union all
      select row(y.day, y.day, coalesce(private.fin_cash_part(p.line), 'other'), p.supplier, -q.pence, -round(q.pence::numeric * p.vat / p.total)::bigint, 'known', 'link_payment', null, null, 'ahead', null)::private.fin_cash_move
      from unnest(v_parts) p cross join lateral jsonb_to_recordset(p.payments) y(day date, pence bigint) cross join lateral (select (round(y.pence * p.hi) - round(y.pence * p.lo))::bigint as pence) q
      where p.counts and q.pence <> 0 and y.day >= v_open);
  end if;
  v_left := array(select u from private.fin_link_unbilled(p_org, v_places, v_parts, v_stands || v_bought) u);

  -- event invoices, and the rest of a confirmed event's price on its day.$q$),
    (5, 'private.fin_cash_moves(uuid,uuid)', $q$    c as materialized (   -- bills and monthly costs,$q$, $q$    c0 as materialized (   -- bills and monthly costs,$q$),
    (6, 'private.fin_cash_moves(uuid,uuid)', $q$k.line, k.pence from m cross join lateral private.fin_cash_own(p_org, p_company, m.month) k where m.due >= v_open)
$q$, $q$k.line, k.pence from m cross join lateral private.fin_cash_own(p_org, p_company, m.month) k where m.due >= v_open),
    c as materialized (   -- and the bills of the accounting software, or what its accounts of that month say, if that is more
      select * from c0
      union all
      select q.month, null, q.line, greatest(sum(q.books) - coalesce((select sum(c0.pence) from c0 where c0.month = q.month and c0.line = q.line), 0), sum(q.bills), 0)
      from (select m.month, p.line, 0::numeric as books, round((p.total - p.vat) * (p.hi - p.lo)) as bills from m join unnest(v_parts) p on date_trunc('month', p.bill_date)::date = m.month where p.counts and p.line is not null and p.bill <> all (v_stands || v_bought)
            union all select m.month, a.line, a.amount_pence, 0 from m cross join lateral private.fin_cash_records(p_org, p_company, m.month, m.month) a where v_kept < 'infinity' and m.due >= v_open and a.source ~ '^accounts' and a.amount_pence is not null) q
      group by q.month, q.line)
$q$),
    (23, 'private.fin_cash_moves(uuid,uuid)', $q$where m.due >= v_open and p.location_id is not null) q
$q$, $q$where m.due >= v_open and p.location_id is not null
        -- not what the bills of the accounting software cover, and not what was typed here for a day on which they are kept there
        union all select m.month, u.location_id, u.stock_line, -u.covered from m join unnest(v_left) u on u.covered > 0 and date_trunc('month', u.at at time zone 'Europe/London')::date = m.month
          where m.due >= v_open and private.fin_counted(p_org, u.location_id, private.fin_line_figure(u.stock_line), m.month)
        union all select m.month, f.location_id, f.line, case when f.is_credit then y.pence else -y.pence end from m join private.fin_bills f on f.organisation_id = p_org and f.bill_date >= v_kept and f.voided_at is null and not f.is_capital and m.month between f.from_month and f.to_month
          cross join lateral private.fin_spread(f.net_pence, f.from_month, f.to_month) y where m.due >= v_open and y.month = m.month and coalesce(f.company_id, private.fin_company_of(p_org, f.location_id)) = p_company) q
$q$),
    (24, 'private.fin_cash_moves(uuid,uuid)', $q$  where q.net > 0 and k.due <= e
$q$, $q$  where q.net > 0 and k.due <= e and o.id <> all (v_orders)
$q$),
    (25, 'private.fin_cash_moves(uuid,uuid)', $q$from private.fin_unbilled(p_org, v_places) u$q$, $q$from unnest(v_left) u$q$),
    (7, 'private.fin_cash_moves(uuid,uuid)', $q$from private.fin_regular_due(c, v_ask - 92, e + 10) q) d
$q$, $q$from private.fin_regular_due(c, v_ask - 92, e + 10) q where c.id || '/' || q.due <> all (v_once)) d
$q$),
    (8, 'private.fin_cash_moves(uuid,uuid)', $q$b.voided_at is null and b.bill_date between x.first and x.ends and$q$, $q$b.voided_at is null and b.bill_date < v_kept and b.bill_date between x.first and x.ends and$q$),
    (9, 'private.fin_cash_moves(uuid,uuid)', $q$f.credit_bill_id is null and f.paid_on between x.first and x.ends and$q$, $q$f.credit_bill_id is null and b.bill_date < v_kept and f.paid_on between x.first and x.ends and$q$),
    (10, 'private.fin_cash_moves(uuid,uuid)', $q$b.voided_at is null and k.due between x.first and x.ends and$q$, $q$b.voided_at is null and b.bill_date < v_kept and k.due between x.first and x.ends and$q$),
    (11, 'private.fin_cash_moves(uuid,uuid)', $q$        -- monthly costs, and what is still only expected
$q$, $q$        -- bills of the accounting software: by their dates, or what was paid
        select -p.vat * (p.hi - p.lo) from unnest(v_parts) p where s.vat_scheme = 'standard' and p.bill_date between x.first and x.ends
        union all
        select -y.pence::numeric * p.vat / p.total * (p.hi - p.lo) from unnest(v_parts) p cross join lateral jsonb_to_recordset(p.payments) y(day date, pence bigint) where s.vat_scheme = 'cash' and y.day between x.first and x.ends
        union all
        -- monthly costs, and what is still only expected
$q$),
    (12, 'private.fin_cash_moves(uuid,uuid)', $q$c.vat_pence > 0 and coalesce(c.company_id$q$, $q$c.vat_pence > 0 and c.id || '/' || d.due <> all (v_once) and coalesce(c.company_id$q$),
    (13, 'private.fin_cash_moves(uuid,uuid)', $q$s.vat_scheme = 'cash' and k.source_kind = 'bill'$q$, $q$s.vat_scheme = 'cash' and k.source_kind in ('bill', 'link_bill')$q$),
    (14, 'private.fin_cash_moves(uuid,uuid)', $q$(m.part = 'events' or m.source_kind = 'bill' or$q$, $q$(m.part = 'events' or m.source_kind in ('bill', 'link_bill') or$q$),
    (15, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$  b as (select * from private.fin_cash_balance(p_company)),
$q$, $q$  b as (select * from private.fin_cash_balance(p_company)),
  k as (select l.* from private.fin_links l where l.company_id = p_company and l.status <> 'disconnected'),
  -- where bills are kept here again: moved back, or disconnected
  w as (select l.* from private.fin_links l where l.company_id = p_company and l.bills_back_at > now() - interval '30 days' and (l.status <> 'disconnected' or not exists (select 1 from k)) order by l.bills_back_at desc limit 1),
  -- accounts that are typed beside those that are read, and that somebody has to say something about
  n as (select a.id, a.name, exists (select 1 from private.fin_accounts_open(p_company) o where o = a.id) as open from k join private.fin_bank_accounts a on a.company_id = k.company_id and a.link_id is null and a.archived_at is null
        where k.reads_bank and exists (select 1 from private.fin_bank_accounts y where y.link_id = k.id)),
$q$),
    (26, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$where not exists (select 1 from b)
$q$, $q$where not exists (select 1 from b) and not exists (select 1 from n where n.open)
$q$),
    (16, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$    -- events that took place, and are not invoiced for all of their price
$q$, $q$    -- the accounting software: what it has not said, or says in a way that is not counted
    union all select 20, 'link_not_read', null, 1 from k where k.bills_in = 'provider' and k.bills_read_at is null
    union all select 20, 'link_old', ((k.bills_read_at at time zone 'Europe/London')::date)::text, floor(extract(epoch from now() - k.bills_read_at) / 86400)::bigint from k where k.bills_in = 'provider' and k.bills_read_at < now() - interval '2 days'
    union all select 21, 'link_no_balance', a.name, 1 from k join private.fin_bank_accounts a on a.link_id = k.id and a.archived_at is null where k.reads_bank
      and not exists (select 1 from private.fin_bank_balances q where q.account_id = a.id and q.on_day = private.fin_cash_day(p_company))
    union all select 1, 'link_accounts', string_agg(n.name, ', ' order by n.name), count(*) from n where n.open having count(*) > 0
    union all select 21, 'link_beside', n.name, t.today - q.day from n cross join t cross join lateral (select max(y.on_day) as day from private.fin_bank_balances y where y.account_id = n.id) q where not n.open and t.today - q.day > 7
    union all select 22, 'link_unmatched', null, count(distinct z.bill) from k cross join t cross join lateral private.fin_link_bill_parts(p_company, 30) z where z.line is null and z.owed > 0 and z.due <= t.today + 90 having count(*) > 0
    union all select 23, 'link_skipped', null, k.bills_skipped from k where k.bills_skipped > 0
    union all select 23, 'link_orders', null, count(distinct m.source_id) from k cross join unnest(p_moves) m where k.bills_in = 'provider' and m.source_kind = 'purchase' having count(*) > 0
    union all select 23, 'link_deliveries', null, count(distinct m.source_id) from k cross join unnest(p_moves) m where k.bills_in = 'provider' and m.source_kind = 'delivery' having count(*) > 0
    -- the same kind of cost at another price: one cost, by its name or because the prices are close
    union all select distinct 23, 'link_monthly', c.name, 1::bigint from k cross join unnest(p_moves) m join private.fin_regular_costs c on c.id = m.source_id
      join lateral private.fin_link_bill_parts(p_company, 30) z on z.line = c.line and z.counts and abs(z.due - m.due_on) <= 31
      cross join lateral (select private.fin_supplier_key(c.name) as here, private.fin_supplier_key(z.supplier) as there) y
      where k.bills_in = 'provider' and m.source_kind = 'regular' and m.state <> 'left' and z.total <> -m.pence and z.total - z.vat <> c.net_pence
        and (char_length(least(y.here, y.there)) > 3 and (strpos(y.here, y.there) > 0 or strpos(y.there, y.here) > 0) or abs(z.total + m.pence) * 5 <= -m.pence)
    union all select 24, 'link_credits', null, 1 from k where k.bills_in = 'provider'
    union all select 25, 'link_typed', k.bills_from::text, count(*) from k join private.fin_bills c on c.organisation_id = p_org and c.voided_at is null and c.bill_date >= k.bills_from and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company group by k.bills_from
    union all select 26, 'link_back', null, q.n from w cross join lateral (select w.bills_back - count(*) as n from private.fin_bills c where c.organisation_id = p_org and c.voided_at is null and not c.is_credit and c.created_at >= w.bills_back_at and c.bill_date <= w.bills_back_at::date and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company) q
      where q.n > 0
    -- events that took place, and are not invoiced for all of their price
$q$),
    (17, 'public.fin_cash_setup(uuid,uuid)', $q$'on_day', q.on_day, 'pence', q.amount_pence)$q$, $q$'on_day', q.on_day, 'pence', q.amount_pence, 'from', case when q.from_link then 'xero' end,
            'read', exists (select 1 from private.fin_links l where l.id = a.link_id and l.status <> 'disconnected' and l.reads_bank))$q$),
    (18, 'public.fin_cash_setup(uuid,uuid)', $q$left join lateral (select b.on_day, b.amount_pence from$q$, $q$left join lateral (select b.on_day, b.amount_pence, b.from_link from$q$),
    (19, 'public.fin_cash_setup(uuid,uuid)', $q$    'plans', coalesce($q$, $q$    -- every account of the balance was read from the accounting software
    'balance_from', (select case when bool_and(coalesce(q.from_link, false)) then 'xero' end from private.fin_cash_balance(v_company) d join private.fin_bank_accounts a on a.company_id = v_company and a.archived_at is null
      left join lateral (select b.from_link from private.fin_bank_balances b where b.account_id = a.id and b.on_day = d.on_day order by b.number desc limit 1) q on true),
    'to_sort', coalesce((select jsonb_agg(a.name order by a.name) from private.fin_accounts_open(v_company) o join private.fin_bank_accounts a on a.id = o), '[]'),
    'plans', coalesce($q$),
    (27, 'public.fin_save_balances(uuid,uuid,date,jsonb,boolean)', $q$a.organisation_id = p_org and a.archived_at is null order by 1) then
$q$, $q$a.organisation_id = p_org and a.archived_at is null
          -- those that are read may be left out: all of them, or one that has a balance of that day
          and not (a.link_id is not null and not exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'account_id' = a.id::text)
                   and exists (select 1 from private.fin_links l where l.id = a.link_id and l.status <> 'disconnected' and l.reads_bank)
                   and (exists (select 1 from private.fin_bank_balances b where b.account_id = a.id and b.on_day = p_day)
                        or not exists (select 1 from jsonb_array_elements(p_items) i join private.fin_bank_accounts z on z.id::text = i ->> 'account_id' where z.link_id = a.link_id))) order by 1) then
$q$),
    (20, 'public.fin_links(uuid)', $q$'bills_in', l.bills_in, 'use_figures'$q$, $q$'bills_in', l.bills_in, 'bills_from', l.bills_from, 'sign_in_for', to_jsonb(private.fin_link_lacks(l)), 'bank_read_at', l.bank_read_at, 'bank_problem', l.bank_problem, 'bills_read_at', l.bills_read_at, 'bills_problem', l.bills_problem,
               'use_figures'$q$),
    (21, 'public.fin_link_claim(text,uuid,uuid)', $q$'split', l.split_id, 'months', ($q$, $q$'split', l.split_id,
    -- the end of yesterday: a whole day, so that what is paid today is still ahead
    'bank_day', case when (l.bank_read_at >= l.round_at) is not true and l.reads_bank and 'bank' <> all (private.fin_link_lacks(l)) then private.org_today(l.organisation_id) - 1 end,
    'bills_from', case when (l.bills_read_at >= l.round_at) is not true and l.bills_in = 'provider' and 'bills' <> all (private.fin_link_lacks(l)) then l.bills_from end,
    -- the first time everything since the first day there: later it is known which months have bills that are only there
    'paid_from', (date_trunc('month', private.org_today(l.organisation_id)) - interval '6 months')::date - case when l.bills_read_at is null then 366 else 0 end, 'months', ($q$),
    (22, 'public.fin_save_bill(uuid,jsonb)', $q$  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
$q$, $q$  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
  -- its bills are kept in the accounting software from a day on: one that is here already can be corrected, and none is added
  if n.bill_date >= private.fin_kept_from(n.company_id) and exists (select 1 from private.fin_companies c where c.id = n.company_id and c.organisation_id = p_org) and (o.id is null or o.bill_date < private.fin_kept_from(coalesce(o.company_id, private.fin_company_of(p_org, o.location_id)))) then
    raise exception 'The bills of % from % on are kept in Xero, so this one can''t be added here. Enter it in Xero: the cash flow reads it from there.', (select c.name from private.fin_companies c where c.id = n.company_id), to_char(private.fin_kept_from(n.company_id), 'DD/MM/YYYY') using errcode = '22023';
  end if;
$q$)) y(n, f, a, b) order by n loop
    s := pg_get_functiondef(x.f::regprocedure);
    v := replace(s, x.a, x.b);
    if (length(s) - length(replace(s, x.a, ''))) <> length(x.a) then raise exception '% has changed: read it again (%).', x.f, x.n; end if;
    execute v;
  end loop;
end $p$;

-- The choices, for a person ----------------------------------------------------------------------------------------------------------------------------

-- As it was, and: keeping the bills there is chosen with the day from which.
create or replace function public.fin_link_options(p_org uuid, p_link uuid, p_seen text, p_options jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links := private.require_fin_link(p_org, p_link); o jsonb := p_options; v_bad boolean; v_from date; v_today date := private.org_today(p_org);
begin
  perform private.fin_link_check_on(p_org, l.provider);
  if l.status = 'disconnected' then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  if jsonb_typeof(o) is distinct from 'object' then v_bad := true;
  else
    select count(*) = 0 or bool_or(not case when x.key in ('can_send', 'reads_bank') then jsonb_typeof(x.value) = 'boolean'
      when x.key = 'bills_in' then x.value in ('"taventra"', '"provider"') when x.key = 'bills_from' then o ->> 'bills_in' is not distinct from 'provider'
      when x.key = 'use_figures' then x.value in ('"ask"', '"open_months"') else false end) into v_bad from jsonb_each(o) x;
  end if;
  if v_bad then raise exception 'Choose from the list.' using errcode = '22023'; end if;
  if o ->> 'bills_in' = 'provider' then
    if jsonb_typeof(o -> 'bills_from') = 'string' and o ->> 'bills_from' ~ '^\d{4}-\d{2}-\d{2}$' then
      begin v_from := (o ->> 'bills_from')::date; exception when datetime_field_overflow or invalid_datetime_format then v_from := null; end;
    end if;
    if v_from is null or v_from not between v_today - 366 and v_today + 31 then raise exception 'Choose the day from which the bills are kept there: in the last year, or in the next month.' using errcode = '22023'; end if;
  end if;
  if l.updated_at::text is distinct from p_seen then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  update private.fin_links x set can_send = coalesce((o ->> 'can_send')::boolean, x.can_send), reads_bank = coalesce((o ->> 'reads_bank')::boolean, x.reads_bank), bills_in = coalesce(o ->> 'bills_in', x.bills_in),
    bills_from = case when o ? 'bills_in' then v_from else x.bills_from end, use_figures = coalesce(o ->> 'use_figures', x.use_figures),
    -- what was just switched on is read tonight, also when the company was read today
    read_on = case when o ?| array['bills_in', 'reads_bank'] then null else x.read_on end, round_at = case when o ?| array['bills_in', 'reads_bank'] then null else x.round_at end, tries = case when o ?| array['bills_in', 'reads_bank'] then 0 else x.tries end,
    -- and a reading that is under way asked for less: what it brings is not taken
    read_worker = case when o ?| array['bills_in', 'reads_bank'] then null else x.read_worker end, reading_until = case when o ?| array['bills_in', 'reads_bank'] then null else x.reading_until end, updated_at = clock_timestamp()
  where x.id = l.id returning * into l;
  perform private.fin_audit(p_org, 'update', 'fin_links', l.id, array(select k from jsonb_object_keys(o) k order by k));
  return l.updated_at::text;
end;
$$;

-- Why a bill can't be typed: the companies whose bills are kept in the accounting software, for everybody who may type bills.
create function public.fin_bills_kept(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('company', c.id, 'name', c.name, 'provider', l.provider, 'from', l.bills_from) order by c.created_at, c.name, c.id), '[]')
    from private.fin_links l join private.fin_companies c on c.id = l.company_id where l.organisation_id = p_org and l.status <> 'disconnected' and l.bills_in = 'provider' and c.archived_at is null
      -- who works for some properties types bills for their companies only
      and (private.fin_whole_business(p_org) or c.id in (select private.fin_company_of(p_org, x) from private.fin_locations(p_org) x)));
end;
$$;

-- The bank accounts that somebody has to say something about, and those of the accounting software that they could be. For who has the cash flow.
create function public.fin_link_accounts(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fin_cash_can(p_org) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('company', c.id,
      'accounts', (select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'gone', a.gone_at is not null) order by a.created_at, a.id) from private.fin_accounts_open(c.id) o join private.fin_bank_accounts a on a.id = o),
      'there', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name, t.id) from private.fin_bank_accounts t join private.fin_links l on l.id = t.link_id where t.company_id = c.id and t.from_link and t.archived_at is null), '[]')) order by c.created_at, c.id), '[]')
    from private.fin_companies c where c.organisation_id = p_org and c.archived_at is null and exists (select 1 from private.fin_accounts_open(c.id)));
end;
$$;

-- p_answers: [{account, is: there | not | closed, there}], all that are asked about at once: what is right for one depends on the others.
-- there: the same account as one that the reading made. It goes on under the name that was typed, with the balances of both.
create function public.fin_link_sort_accounts(p_org uuid, p_company uuid, p_answers jsonb)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare x record; t private.fin_bank_accounts; v_bad boolean;
begin
  if p_company is null then raise exception 'That company was not found.' using errcode = '22023'; end if;
  perform private.require_cash(p_org, p_company);
  perform private.fin_lock(p_org);
  if jsonb_typeof(p_answers) is distinct from 'array'
     or array(select i ->> 'account' from jsonb_array_elements(p_answers) i order by 1) is distinct from array(select o::text from private.fin_accounts_open(p_company) o order by 1) then
    raise exception 'The accounts have changed since you opened the page. Look at them again.' using errcode = '22023';
  end if;
  select bool_or(case i ->> 'is' when 'there' then not exists (select 1 from private.fin_bank_accounts z join private.fin_links l on l.id = z.link_id where z.id::text = i ->> 'there' and z.company_id = p_company and z.from_link and z.archived_at is null)
      when 'not' then false when 'closed' then false else true end) into v_bad from jsonb_array_elements(p_answers) i;
  if coalesce(v_bad, false) then raise exception 'Say of each account which one it is.' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_answers) i where i ->> 'is' = 'there' group by i ->> 'there' having count(*) > 1) then
    raise exception 'Two accounts can''t be the same one in Xero.' using errcode = '22023';
  end if;
  for x in select (i ->> 'account')::uuid as id, i ->> 'is' as how, case when i ->> 'is' = 'there' then (i ->> 'there')::uuid end as there from jsonb_array_elements(p_answers) i order by 1 loop
    if x.how = 'there' then
      select * into t from private.fin_bank_accounts z where z.id = x.there;
      insert into private.fin_bank_balances (account_id, on_day, amount_pence, has_day, entered_by, entered_at, from_link)
      select x.id, b.on_day, b.amount_pence, b.has_day, b.entered_by, b.entered_at, b.from_link from private.fin_bank_balances b where b.account_id = t.id
        and not exists (select 1 from private.fin_bank_balances y where y.account_id = x.id and y.on_day = b.on_day and not y.from_link) order by b.number;
      delete from private.fin_bank_accounts z where z.id = t.id;
      update private.fin_bank_accounts z set link_id = t.link_id, external_id = t.external_id, overdraft_pence = greatest(z.overdraft_pence, t.overdraft_pence), gone_at = null, not_there_at = null where z.id = x.id;
      perform private.fin_audit(p_org, 'update', 'fin_bank_accounts', x.id, array['external_id']);
    else
      update private.fin_bank_accounts z set not_there_at = now(), archived_at = case when x.how = 'closed' then clock_timestamp() end where z.id = x.id;
      perform private.fin_audit(p_org, 'update', 'fin_bank_accounts', x.id, array[case x.how when 'closed' then 'closed' else 'not_there_at' end]);
    end if;
  end loop;
  perform private.fin_cash_keep(p_org, p_company);
end;
$$;

-- What the Edge Function reads (service role) ----------------------------------------------------------------------------------------------------------

-- p_accounts: [{id, name, pence}], every bank account in use there; pence null: it gave no balance. Returns saved, unreadable, permission, or gone: stop.
create function public.fin_link_save_bank(p_link uuid, p_worker text, p_day date, p_accounts jsonb, p_problem text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; v_bad boolean; v_new boolean := false; v_id uuid; v_name text; x record; v_problem text := p_problem;
begin
  select * into l from private.fin_links z where z.id = p_link;
  if l.id is null then return 'gone'; end if;
  perform private.fin_lock(l.organisation_id);
  select * into l from private.fin_links z where z.id = p_link for update;
  if l.status is distinct from 'connected' or not l.reads_bank or l.read_worker is distinct from p_worker or private.fin_link_off(l.organisation_id, l.provider) is not null then return 'gone'; end if;
  if p_day is null or p_day not between private.org_today(l.organisation_id) - 7 and private.org_today(l.organisation_id) then raise exception 'That is not the day of a balance.' using errcode = '22023'; end if;
  if v_problem is null then
    begin
      select jsonb_typeof(p_accounts) is distinct from 'array' or count(*) > 100 or count(*) <> count(distinct a.id) or coalesce(bool_or(coalesce(char_length(a.id), 0) not between 1 and 200 or a.pence not between -100000000000 and 100000000000), false)
      into v_bad from jsonb_to_recordset(case when jsonb_typeof(p_accounts) = 'array' then p_accounts else '[]' end) a(id text, name text, pence bigint);
    exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range then v_bad := true;
    end;
    if v_bad then v_problem := 'unreadable'; end if;
  end if;
  if v_problem is not null then
    update private.fin_links z set bank_problem = v_problem where z.id = l.id;
    return v_problem;
  end if;
  for x in select a.id, a.pence, btrim(regexp_replace(coalesce(a.name, ''), '\s+', ' ', 'g')) as name from jsonb_to_recordset(p_accounts) a(id text, name text, pence bigint) order by a.name, a.id loop
    select a.id into v_id from private.fin_bank_accounts a where a.company_id = l.company_id and a.external_id = x.id;
    if v_id is null then
      -- exactly the same name: the same account
      select a.id into v_id from private.fin_bank_accounts a where a.company_id = l.company_id and a.archived_at is null and a.link_id is null and private.fin_same_words(a.name) = private.fin_same_words(x.name)
        and not exists (select 1 from jsonb_array_elements(p_accounts) y where y ->> 'id' = a.external_id) order by a.created_at, a.id limit 1;
      update private.fin_bank_accounts a set external_id = x.id where a.id = v_id;
    end if;
    if v_id is null then
      -- never an account number: a name that holds one loses its digits
      v_name := x.name;
      if regexp_replace(v_name, '[^0-9[:alpha:]]', '', 'g') ~ '[0-9]{6}' then v_name := btrim(regexp_replace(v_name, '[0-9]', '', 'g'), ' -/.'); end if;
      v_name := btrim(left(v_name, 60));
      insert into private.fin_bank_accounts (company_id, organisation_id, name, external_id, from_link) values (l.company_id, l.organisation_id, case when char_length(v_name) < 2 then 'Bank account' else v_name end, x.id, true) returning id into v_id;
      v_new := true;
    end if;
    -- closed there and open again: back as it was. One that a person closed here stays closed
    v_new := v_new or exists (select 1 from private.fin_bank_accounts a where a.id = v_id and a.from_link and a.gone_at = a.archived_at);
    update private.fin_bank_accounts a set link_id = l.id, archived_at = case when a.gone_at is distinct from a.archived_at then a.archived_at end, gone_at = null, not_there_at = null where a.id = v_id and (a.link_id is distinct from l.id or a.gone_at is not null);
    insert into private.fin_bank_balances (account_id, on_day, amount_pence, from_link)
    select v_id, p_day, x.pence, true from private.fin_bank_accounts a where a.id = v_id and a.archived_at is null and x.pence is not null
      and not exists (select 1 from private.fin_bank_balances b where b.account_id = v_id and b.on_day = p_day and not b.from_link)
      and x.pence is distinct from (select b.amount_pence from private.fin_bank_balances b where b.account_id = v_id and b.on_day = p_day order by b.number desc limit 1);
  end loop;
  -- no longer in use there: one that a reading made is closed, and one that a person typed is asked about
  for x in update private.fin_bank_accounts a set archived_at = case when a.from_link then now() end, gone_at = now(), link_id = case when a.from_link then a.link_id end, not_there_at = null
    where a.company_id = l.company_id and a.archived_at is null and a.link_id = l.id and not exists (select 1 from jsonb_array_elements(p_accounts) y where y ->> 'id' = a.external_id) returning a.id, a.from_link loop
    perform private.fin_audit(l.organisation_id, 'update', 'fin_bank_accounts', x.id, array[case when x.from_link then 'closed' else 'gone_at' end]);
  end loop;
  -- an account that was not there when somebody answered: it could be one of theirs
  if v_new then update private.fin_bank_accounts a set not_there_at = null where a.company_id = l.company_id and a.archived_at is null and a.link_id is null; end if;
  update private.fin_links z set bank_read_at = now(), bank_problem = null where z.id = l.id;
  perform private.fin_cash_keep(l.organisation_id, l.company_id);
  return 'saved';
end;
$$;

-- p_bills: every bill that is open or was paid lately: [{id, supplier, number, bill_date, due_date, total_pence, vat_pence, owed_pence, paid_pence, lines: [{account, pence}],
-- payments: [{on, pence}]}]. What is not in it is no longer there. One that can't be used is left out and counted. Returns as fin_link_save_bank.
create function public.fin_link_save_bills(p_link uuid, p_worker text, p_bills jsonb, p_skipped integer default 0, p_problem text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare l private.fin_links; v_problem text := p_problem; v_now timestamptz := clock_timestamp(); v_today date; v_kept integer; v_all integer;
begin
  select * into l from private.fin_links z where z.id = p_link;
  if l.id is null then return 'gone'; end if;
  perform private.fin_lock(l.organisation_id);
  select * into l from private.fin_links z where z.id = p_link for update;
  if l.status is distinct from 'connected' or l.bills_in <> 'provider' or l.read_worker is distinct from p_worker or private.fin_link_off(l.organisation_id, l.provider) is not null then return 'gone'; end if;
  v_today := private.org_today(l.organisation_id);
  if v_problem is null and (jsonb_typeof(p_bills) is distinct from 'array' or jsonb_array_length(p_bills) > 20000) then v_problem := 'unreadable'; end if;
  if v_problem is null then
    v_all := jsonb_array_length(p_bills);
    begin
      with n as materialized (
        select distinct on (b.id) b.*, left(btrim(b.supplier), 200) as name from jsonb_to_recordset(p_bills) b(id text, supplier text, number text, bill_date date, due_date date, total_pence bigint, vat_pence bigint, owed_pence bigint, paid_pence bigint, lines jsonb, payments jsonb)
        where char_length(b.id) between 1 and 200 and btrim(b.supplier) <> '' and b.bill_date is not null and b.total_pence between 1 and 100000000000 and b.vat_pence between 0 and b.total_pence and b.owed_pence between 0 and b.total_pence
        order by b.id),
      -- what was paid and has no day keeps the day on which it was first read; what comes on top of it is of today
      -- the bill's own columns come along: joined back to n, every bill would be looked up in the whole list (10,000 bills: 9 seconds)
      p as materialized (
        select n.*, coalesce(d.list, '[]') as dated, greatest(0, coalesce(n.paid_pence, 0) - coalesce(d.sum, 0)) as undated, coalesce(s.list, '[]') as seen, coalesce(s.sum, 0) as seen_sum, s.first
        from n left join lateral (select y.payments from private.fin_link_bills y where y.link_id = l.id and y.external_id = n.id offset 0) o on true   -- by its key, whatever the statistics say
        left join lateral (select jsonb_agg(jsonb_build_object('day', y."on", 'pence', y.pence) order by y."on") as list, sum(y.pence) as sum from jsonb_to_recordset(case when jsonb_typeof(n.payments) = 'array' then n.payments else '[]' end) y("on" date, pence bigint) where y."on" is not null and y.pence > 0) d on true
        left join lateral (select jsonb_agg(y) as list, sum((y ->> 'pence')::bigint) as sum, min((y ->> 'day')::date) as first from jsonb_array_elements(o.payments) y where (y ->> 'seen')::boolean) s on true)
      insert into private.fin_link_bills as t (link_id, organisation_id, external_id, supplier_name, number, bill_date, due_date, total_pence, vat_pence, owed_pence, lines, payments, read_at)
      select l.id, l.organisation_id, p.id, p.name, left(nullif(btrim(p.number), ''), 200), p.bill_date, p.due_date, p.total_pence, p.vat_pence, p.owed_pence,
        coalesce((select jsonb_agg(jsonb_build_object('account', y.account, 'pence', y.pence)) from jsonb_to_recordset(case when jsonb_typeof(p.lines) = 'array' then p.lines else '[]' end) y(account text, pence bigint)), '[]'),
        p.dated || case when p.undated = 0 then '[]' when p.undated = p.seen_sum then p.seen when p.undated > p.seen_sum then p.seen || jsonb_build_object('day', v_today, 'pence', p.undated - p.seen_sum, 'seen', true)
                        else jsonb_build_array(jsonb_build_object('day', p.first, 'pence', p.undated, 'seen', true)) end, v_now
      from p
      on conflict (link_id, external_id) do update set supplier_name = excluded.supplier_name, number = excluded.number, bill_date = excluded.bill_date, due_date = excluded.due_date, total_pence = excluded.total_pence, vat_pence = excluded.vat_pence,
        owed_pence = excluded.owed_pence, lines = excluded.lines, payments = excluded.payments, read_at = excluded.read_at;
      get diagnostics v_kept = row_count;
    exception when invalid_parameter_value or invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format or check_violation then v_problem := 'unreadable';
    end;
  end if;
  if v_problem is not null then
    update private.fin_links z set bills_problem = v_problem where z.id = l.id;
    return v_problem;
  end if;
  delete from private.fin_link_bills b where b.link_id = l.id and b.read_at < v_now;
  update private.fin_links z set bills_read_at = now(), bills_problem = null, bills_skipped = greatest(0, coalesce(p_skipped, 0)) + v_all - v_kept where z.id = l.id;
  return 'saved';
end;
$$;

revoke all on function private.fin_kept_from(uuid), private.fin_link_lacks(private.fin_links), private.fin_link_bill_parts(uuid, integer), private.fin_link_unbilled(uuid, uuid[], private.fin_link_part[], text[]), private.fin_accounts_open(uuid), private.fin_cash_day(uuid),
  private.tg_fin_link_money(), private.tg_fin_link_money_gone() from public, anon, authenticated, service_role;
revoke all on function public.fin_bills_kept(uuid), public.fin_link_accounts(uuid), public.fin_link_sort_accounts(uuid, uuid, jsonb), public.fin_link_save_bank(uuid, text, date, jsonb, text), public.fin_link_save_bills(uuid, text, jsonb, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.fin_bills_kept(uuid), public.fin_link_accounts(uuid), public.fin_link_sort_accounts(uuid, uuid, jsonb) to authenticated;
grant execute on function public.fin_link_save_bank(uuid, text, date, jsonb, text), public.fin_link_save_bills(uuid, text, jsonb, integer, text) to service_role;
