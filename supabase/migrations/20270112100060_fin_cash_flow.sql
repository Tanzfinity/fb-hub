-- Taventra Hub · Finance Part 2 (7/9): the next 13 weeks (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-2-capex-cash.md, task 7.
--
-- private.fin_cash_moves() is every amount that is expected to come into the bank or leave it, with VAT, on its day. It is worked out each time and
-- never kept. The rules, in short:
--  * Money in counts late, money out counts early: a weekend or bank holiday moves money out to the working day before and money in to the one after.
--    Money in that nobody has given a day (a late invoice, a credit note) is named, not added.
--  * What is recorded wins over the budget: an invoice, a bill, an order. The budget only fills what they don't cover yet.
--  * What was paid or received after the day of the balance still counts, on its own day: the balance doesn't have it.
--  * What was due before the balance and leaves by itself (wages, tax, VAT, monthly costs, plans) is asked about: until somebody says that it has left,
--    it is counted this week. Money in is the other way round: it is in the balance until somebody says that it hasn't come.
--  * Depreciation, interest and tax of the profit never enter: they are plans (a loan's whole payment, company tax).
--  * A budget of the whole business holds everything of it, as for CAPEX; it is used only when there is one company.
--  * Wages are one amount for each pay day. The parts of the business and employer costs are not told apart here.
-- Tests: supabase/tests/fin_cash_flow_test.sql

create type private.fin_cash_move as (
  on_day date,          -- when it is counted
  due_on date,          -- when it was or is due, moved to a working day
  part text,            -- sales_rooms, sales_food_drink, sales_spa, sales_other, events, wages, hmrc, suppliers, overheads, vat, purchases, loans, owner, other
  what text,
  pence bigint,         -- in: above £0, out: below £0
  vat_pence bigint,     -- of it
  sure text,            -- known, expected, budget
  source_kind text,
  source_id uuid,
  item_key text,        -- for "Has this left the bank?"
  state text,           -- ahead, ask (due before the balance, nobody has said), kept (somebody said no), left (somebody said yes: not counted), unsure (money in, nobody has said: not counted)
  event_day date
);

-- The balance of a day as it was entered, and what was expected for the days after it.
create table private.fin_cash_copies (
  company_id uuid not null,
  organisation_id uuid not null,
  made_on date not null,
  days jsonb not null,                       -- {"2027-01-04": pence}
  primary key (company_id, made_on),
  foreign key (company_id, organisation_id) references private.fin_companies (id, organisation_id) on delete cascade
);
create index fin_cash_copies_company_idx on private.fin_cash_copies (company_id, organisation_id);
create index fin_cash_copies_org_idx on private.fin_cash_copies (organisation_id);
alter table private.fin_cash_copies enable row level security;
revoke all on private.fin_cash_copies from public, anon, authenticated;

-- The working day itself, or the one before (p_way -1) or after it (1). p_more: that many working days further.
create function private.fin_workday(p_org uuid, p_day date, p_way integer, p_more integer default 0)
returns date
language plpgsql stable security definer set search_path = '' as $$
declare d date := p_day; n integer := p_more;
begin
  if d is null then return null; end if;
  loop
    if extract(isodow from d) < 6 and not exists (select 1 from public.bank_holidays h where h.organisation_id = p_org and h.holiday_on = d) then
      if n = 0 then return d; end if;
      n := n - 1;
    end if;
    d := d + p_way;
  end loop;
end;
$$;

create function private.fin_cash_vat_bp(p_company uuid, p_line text)
returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.sales_vat_bp ->> p_line)::integer from private.fin_cash_settings s where s.company_id = p_company), 2000);
$$;

create function private.fin_cash_places(p_org uuid, p_company uuid)
returns table (location_id uuid, open boolean, sole boolean)
language sql stable security definer set search_path = '' as $$
  -- sole: the only company, so what belongs to the whole business belongs to it (a row without a place)
  with s as (select count(*) = 1 as sole from private.fin_companies c where c.organisation_id = p_org and c.archived_at is null)
  select l.id, l.archived_at is null, s.sole from public.locations l cross join s where l.organisation_id = p_org and private.fin_company_of(p_org, l.id) = p_company
  union all select null, true, true from s where s.sole;
$$;

-- What the months say, for one company: the copy of a closed month, and only the accounts where they are of the whole business.
create function private.fin_cash_records(p_org uuid, p_company uuid, p_from date, p_to date)
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$
  with z as materialized (
    select s.location_id, s.month, m.status, m.rows from private.fin_scope(p_org, null, p_from, p_to) s
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from s.location_id and m.month = s.month
    where exists (select 1 from private.fin_cash_places(p_org, p_company) p where p.location_id is not distinct from s.location_id)
  ), r as materialized (
    select k as r from z cross join lateral (
      select x from jsonb_populate_recordset(null::private.fin_row, case when z.status = 'locked' then z.rows else '[]' end) x
      union all select y from private.fin_rows_of(p_org, z.location_id, z.month) y where z.status is distinct from 'locked') k(k)
  )
  select (r.r).* from r
  where (r.r).location_id is null or not exists (select 1 from r a where (a.r).location_id is null and (a.r).month = (r.r).month and ((a.r).source ~ '^accounts' or (a.r).source = 'not_in_accounts'));
$$;

-- The approved budget of one month: the whole business in one when there is one, else each property's.
create function private.fin_cash_budget(p_org uuid, p_company uuid, p_month date)
returns table (location_id uuid, area text, line text, section text, pence bigint)
language sql stable security definer set search_path = '' as $$
  with p as (select * from private.fin_cash_places(p_org, p_company)),
  w as (select private.fin_budget_of(p_org, null, p_month) as id where exists (select 1 from p where p.location_id is null)),
  b as (select null::uuid as location_id, w.id from w where w.id is not null
        union all select p.location_id, private.fin_budget_of(p_org, p.location_id, p_month) from p where p.location_id is not null and p.open and not exists (select 1 from w where w.id is not null))
  select b.location_id, case l.area when 'business' then 'shared' else l.area end, l.line, k.section, sum(l.amount_pence)::bigint
  from b join private.fin_budget_lines l on l.budget_id = b.id and l.month = p_month join private.fin_lines k on k.key = l.line
  where l.amount_pence is not null group by 1, 2, 3, 4;
$$;

-- Sales of each day without VAT, other than events: from the budget, or from the takings of the last weeks and of the same weeks last year.
create function private.fin_cash_sales(p_org uuid, p_company uuid, p_from date, p_to date)
returns table (day date, line text, net numeric, how text)
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  v_how constant text := (select s.sales_from from private.fin_cash_settings s where s.company_id = p_company);
  v_today constant date := private.org_today(p_org);
  v_end constant date := date_trunc('week', v_today)::date - 1;                -- the last full week
  v_first constant date := least(p_from, v_end - 55);
begin
  if v_how = 'budget' then
    return query
    select g.d::date, b.line, sum(round(b.pence * extract(day from g.d) / t.n) - round(b.pence * (extract(day from g.d) - 1) / t.n)), 'budget'
    from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m
    cross join lateral (select extract(day from m + interval '1 month - 1 day') as n) t
    cross join lateral private.fin_cash_budget(p_org, p_company, m::date) b
    cross join lateral generate_series(m, m + interval '1 month - 1 day', interval '1 day') g(d)
    where b.section = 'sales' and b.line <> 'sales_events' and g.d between p_from and p_to
    group by g.d, b.line;
  elsif v_how = 'recent' then
    return query
    with p as (select x.location_id as id from private.fin_cash_places(p_org, p_company) x where x.location_id is not null and x.open),
    t as materialized (
      select p.id, q.stream, k.day, sum(k.net_pence) as net
      from p cross join unnest(array['rooms', 'food_drink', 'spa', 'other']) q(stream)
      cross join lateral (values (v_first - 364, least(p_to - 364, v_first - 1)), (v_first, v_today - 1)) r(a, b)
      cross join lateral private.fin_takings(p_org, p.id, q.stream, r.a, r.b, (private.fin_settings_of(p_org)).day_ends_at) k
      group by 1, 2, 3),
    s as (
      select t.id, t.stream, sum(t.net) filter (where t.day between v_end - 55 and v_end) as l8, case when count(*) filter (where t.net > 0 and t.day between v_end - 55 - 364 and v_end - 364) * 2 >= count(*) filter (where t.net > 0 and t.day between v_end - 55 and v_end)
        then sum(t.net) filter (where t.day between v_end - 55 - 364 and v_end - 364) end as p8   -- a place that had only just opened last year says nothing about its seasons
      from t group by 1, 2)
    select g.d::date, 'sales_' || s.stream,
      sum(case when g.d::date < v_today then coalesce(a.net, 0) when s.p8 > 0 then round(coalesce(y.net, 0) * s.l8 / s.p8) else round(s.l8 / 56) end),
      case when bool_or(s.p8 is null or s.p8 = 0) then 'no_last_year' else 'last_year' end
    from s cross join generate_series(p_from, p_to, interval '1 day') g(d)
    left join t a on a.id = s.id and a.stream = s.stream and a.day = g.d::date
    left join t y on y.id = s.id and y.stream = s.stream and y.day = g.d::date - 364
    where s.l8 > 0
    group by g.d, s.stream;
  end if;
end;
$$;

-- What one of several companies pays for itself, without a property. With one company this is what belongs to the whole business: a place of its own.
create function private.fin_cash_own(p_org uuid, p_company uuid, p_month date)
returns table (line text, pence bigint, monthly bigint)      -- monthly: of it, monthly costs
language sql stable security definer set search_path = '' as $$
  select q.line, sum(q.pence)::bigint, coalesce(sum(q.pence) filter (where q.monthly), 0)::bigint from (
    select b.line, case when b.is_credit then -s.pence else s.pence end as pence, false as monthly
    from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
    where b.organisation_id = p_org and b.location_id is null and b.company_id = p_company and b.voided_at is null and not b.is_capital and p_month between b.from_month and b.to_month and s.month = p_month
    union all
    select c.line, c.net_pence, true from private.fin_regular_costs c
    where c.organisation_id = p_org and c.location_id is null and c.company_id = p_company and c.from_month <= p_month and (c.to_month is null or c.to_month >= p_month)) q
  where not exists (select 1 from private.fin_cash_places(p_org, p_company) p where p.location_id is null) group by q.line;
$$;

-- The wages, tax and pension of a month together. For each place (a property, or the business itself) and line: what is recorded, else the budget;
-- the largest of what is recorded, typed and budgeted while the place is open: a later month, a running clock, an amount that is missing, or monthly
-- costs alone, which are not the payroll. A closed month, uploaded accounts and "nothing spent" are what they say. A bill of the whole business
-- covers what the budgets of the properties still leave. Without a budget and without a payroll: the last full month.
create function private.fin_cash_wages(p_org uuid, p_company uuid, p_from date, p_to date)
returns table (month date, pence bigint, sure text)
language sql stable security definer set search_path = '' as $$
  with n as (select date_trunc('month', private.org_today(p_org))::date as now),
  places as materialized (select * from private.fin_cash_places(p_org, p_company)),
  one as (select exists (select 1 from places where location_id is null) as sole),
  every as (select x::date as month from n cross join lateral generate_series(least(date_trunc('month', p_from), n.now - interval '1 month'), p_to, interval '1 month') x),
  -- in_one: the budget is of the whole business, so everything is compared with it together
  g as materialized (select e.month, one.sole and private.fin_budget_of(p_org, null, e.month) is not null as in_one from every e cross join one),
  a as materialized (
    select g.month, case when g.in_one then null else x.location_id end as place, x.line, x.location_id, x.amount_pence as pence, x.source
    from n cross join lateral private.fin_cash_records(p_org, p_company, (select min(month) from g), n.now) x join g on g.month = x.month where private.fin_line_figure(x.line) = 'wages'),
  b as materialized (
    select g.month, q.location_id as place, q.line, sum(q.pence) as pence from g cross join lateral private.fin_cash_budget(p_org, p_company, g.month) q
    where private.fin_line_figure(q.line) = 'wages' group by 1, 2, 3 having sum(q.pence) <> 0),
  c as materialized (   -- what is typed: bills and monthly costs. bills: of the business itself
    select k.month, k.place, k.line, sum(k.pence) as pence, sum(k.bills) as bills from (
      select g.month, case when g.in_one then null else p.location_id end as place, q.line, q.pence,
        case when p.location_id is null then q.pence - coalesce((select sum(r.net_pence) from private.fin_regular_costs r where r.organisation_id = p_org and r.location_id is null and r.line = q.line and r.area = q.area
                                                                  and r.from_month <= g.month and (r.to_month is null or r.to_month >= g.month)), 0) end as bills
      from g cross join places p cross join lateral private.fin_cost_rows(p_org, p.location_id, g.month) q
      union all select g.month, null, q.line, q.pence, q.pence - q.monthly from g cross join lateral private.fin_cash_own(p_org, p_company, g.month) q) k
    where private.fin_line_figure(k.line) = 'wages' group by 1, 2, 3),
  f as materialized (
    select a.month, a.place, bool_or(a.source ~ 'clock' and a.month = n.now or a.pence is null and a.source <> 'business_wide') as waits, bool_and(a.source = 'regular') as monthly_only,
      bool_or(a.source ~ '^accounts' or a.source = 'nothing_spent' and a.line = 'wages')
        or bool_and((a.pence is not null or a.source = 'business_wide') and private.fin_month_locked(p_org, a.location_id, a.month, a.month)) as settled,
      bool_or(a.source ~ '^accounts' and a.location_id is null) as all_accounts
    from a cross join n group by 1, 2),
  v as (
    select k.month, k.place, k.line, sum(k.rec) as rec, sum(k.typed) as typed, sum(k.bud) as bud, sum(k.bills) as bills, sum(k.clock) as clock from (
      select a.month, a.place, a.line, a.pence as rec, null::numeric as typed, null::numeric as bud, null::numeric as bills, case when a.source ~ 'clock' then a.pence end as clock from a
      union all select b.month, b.place, b.line, null, null, b.pence, null, null from b
      union all select c.month, c.place, c.line, null, c.pence, null, c.bills, null from c) k group by 1, 2, 3),
  q as (
    select v.*, z.open, coalesce(f.settled, false) as settled,
      case when z.open then greatest(v.rec, v.typed, v.bud) when f.settled then v.rec else coalesce(v.rec, v.typed, v.bud) end as pence
    from v cross join n left join f on f.month = v.month and f.place is not distinct from v.place
    cross join lateral (select v.month > n.now or coalesce(f.waits or f.monthly_only and not f.settled, false) as open) z
    where v.rec is not null or not exists (select 1 from f y where y.month = v.month and y.all_accounts)),
  l as (   -- left: of the budgets of the properties. clash: a payroll bill of the business beside the clocks, and nobody has chosen between them
    select q.month, q.line, sum(q.pence) as pence, coalesce(greatest(0, sum(q.bills) filter (where q.place is null)), 0) as bills,
      coalesce(sum(case when q.settled then 0 when q.open then greatest(0, q.bud - coalesce(greatest(q.rec, q.typed), 0)) when q.rec is null and q.typed is null then q.bud end) filter (where q.place is not null), 0) as left,
      (select sole from one) and bool_or(q.place is null and q.rec is null and q.typed is not null) as clash, coalesce(sum(q.clock) filter (where q.place is not null), 0) as clock
    from q group by 1, 2),
  m as materialized (select l.month, (sum(l.pence - least(l.bills, l.left)) - case when bool_or(l.clash) then least(sum(l.bills - least(l.bills, l.left)), sum(l.clock)) else 0 end)::bigint as pence from l group by 1),
  z as (
    select g.month, m.pence, exists (select 1 from b where b.month = g.month) as planned, exists (select 1 from v where v.month = g.month and coalesce(v.rec, v.typed) is not null) as known,
      -- no payroll yet, or not all of it
      g.month > n.now or exists (select 1 from f where f.month = g.month and f.waits) or not exists (select 1 from f where f.month = g.month and (f.settled or not f.monthly_only)) as more,
      (select y.pence from m y where y.month < n.now and y.month < g.month and y.pence > 0 and exists (select 1 from a where a.month = y.month and a.pence > 0) order by y.month desc limit 1) as last
    from g cross join n left join m on m.month = g.month where g.month >= date_trunc('month', p_from))
  select z.month, case when z.more and not z.planned then greatest(z.pence, z.last) else coalesce(z.pence, z.last) end, case when z.planned and not z.known then 'budget' else 'expected' end from z;
$$;

create function private.fin_cash_part(p_line text)
returns text
language sql stable security definer set search_path = '' as $$
  select case when l.section in ('stock', 'direct') or l.key = 'agency' then 'suppliers' else 'overheads' end from private.fin_lines l where l.key = p_line;
$$;

-- What a confirmed event is still to be invoiced for, and the working day that it is expected on: the day of the event. Once there is a final invoice,
-- that is all: a credit note on it doesn't bring the quote back, unless it takes off all of it.
create function private.fin_cash_events(p_org uuid, p_company uuid)
returns table (id uuid, event_type text, event_day date, pay_day date, rest bigint)
language sql stable security definer set search_path = '' as $$
  with m as materialized (select q.* from private.ev_invoice_money(p_org, null, null, null) q where q.kind <> 'credit'),
  r as (
    select v.id, v.event_type, (v.starts_at at time zone 'Europe/London')::date as event_day,
      coalesce((select sum((l ->> 'price_pence')::numeric * (l ->> 'quantity')::numeric) from public.ev_invoice_drafts d
                cross join lateral jsonb_array_elements(case when jsonb_typeof(d.content -> 'lines') = 'array' then d.content -> 'lines' else '[]' end) l where d.event_id = v.id and d.kind = 'final'),
               (select d.quoted_total_pence from public.ev_event_details d where d.event_id = v.id))
      - coalesce((select sum(m.total_pence - m.credited_pence) from m where m.event_id = v.id), 0) as rest
    from public.ev_events v where v.organisation_id = p_org and v.status in ('confirmed', 'completed') and v.starts_at > now() - interval '400 days' and private.module_enabled(p_org, 'events')
      and v.location_id in (select p.location_id from private.fin_cash_places(p_org, p_company) p)
      and not exists (select 1 from m where m.event_id = v.id and m.kind = 'final' and m.credited_pence < m.total_pence))
  select r.id, r.event_type, r.event_day, private.fin_workday(p_org, r.event_day, 1), r.rest::bigint from r where r.rest > 0;
$$;

create function private.fin_cash_moves(p_org uuid, p_company uuid)
returns setof private.fin_cash_move
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  t constant date := private.org_today(p_org);
  e constant date := date_trunc('week', private.org_today(p_org))::date + 90;     -- the last day of 13 weeks
  s private.fin_cash_settings;
  v_day date;                -- the day of the balance: t-1 without one, so that everything is still ahead
  v_has boolean := true;
  v_ask date;                -- what was due after this day, and before the balance, is asked about
  v_open date;               -- the first day that is not in the balance
  v_from date := (private.fin_settings_of(p_org)).payments_from;
  v_sole boolean := exists (select 1 from private.fin_cash_places(p_org, p_company) p where p.location_id is null);
  v_events boolean := coalesce(private.module_enabled(p_org, 'events'), false);
  v_places uuid[] := array(select p.location_id from private.fin_cash_places(p_org, p_company) p where p.location_id is not null);
  v_moves private.fin_cash_move[] := '{}';
  v_line_vat jsonb;
  x record;
  v_net bigint;
  v_vat numeric;
  v_due date;
  p0 date;
begin
  select * into s from private.fin_cash_settings q where q.company_id = p_company;
  s.card_days := coalesce(s.card_days, 2); s.supplier_days := coalesce(s.supplier_days, 30);
  select b.on_day, b.has_day into v_day, v_has from private.fin_cash_balance(p_company) b;
  if v_day is null then v_day := t - 1; v_has := true; end if;
  -- from a week before the first balance, for five weeks: a new balance doesn't make a question go away
  select greatest(least(min(b.on_day), v_day) - 7, v_day - 35) into v_ask from private.fin_bank_balances b join private.fin_bank_accounts a on a.id = b.account_id where a.company_id = p_company;
  v_open := case when v_has then v_day + 1 else v_day end;

  -- money that was paid or received since the balance
  return query
  select f.paid_on, f.paid_on, case when b.is_capital then 'purchases' else private.fin_cash_part(b.line) end, b.supplier_name, case when b.is_credit then f.amount_pence else -f.amount_pence end,
    round((case when b.is_credit then f.amount_pence else -f.amount_pence end)::numeric * b.vat_pence / (b.net_pence + b.vat_pence))::bigint, 'known', 'payment', b.id, null::text, 'ahead', null::date
  from private.fin_bill_payments f join private.fin_bills b on b.id = f.bill_id
  where f.organisation_id = p_org and f.reversed_at is null and f.credit_bill_id is null and f.paid_on >= v_open
    and coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) = p_company and private.fin_line_figure(b.line) is distinct from 'wages'
    and not exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below');

  -- bills: what is left to pay
  v_moves := v_moves || array(
  select row(greatest(t, k.due), k.due, case when b.is_capital then 'purchases' else private.fin_cash_part(b.line) end, b.supplier_name, -q.left, -round(q.left::numeric * b.vat_pence / (b.net_pence + b.vat_pence))::bigint,
    'known', 'bill', b.id, null, 'ahead', null)::private.fin_cash_move
  from private.fin_bills b
  cross join lateral private.fin_bill_state(b, v_from, t) z
  cross join lateral (select private.fin_workday(p_org, coalesce(b.due_date, b.bill_date + s.supplier_days), -1) as due) k
  cross join lateral (select case when v_from is null then case when k.due >= v_open then b.net_pence + b.vat_pence else 0 end else z.owed end::bigint as left) q
  where b.organisation_id = p_org and b.voided_at is null and not b.is_credit and coalesce(z.state, 'unpaid') not in ('paid', 'before') and q.left > 0
    and coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) = p_company and k.due <= e
    and private.fin_line_figure(b.line) is distinct from 'wages' and not exists (select 1 from private.fin_lines l where l.key = b.line and l.section = 'below'));

  -- event invoices, and the rest of a confirmed event's price on its day. A budget of event sales is never added
  if v_events then
    return query
    select f.paid_on, f.paid_on, 'events', i.number, case when f.refund then -f.amount_pence else f.amount_pence end::bigint, null::bigint, 'known', 'event_payment', i.id, null::text, 'ahead', (v.starts_at at time zone 'Europe/London')::date
    from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id join public.ev_events v on v.id = i.event_id
    where f.organisation_id = p_org and f.reversed_at is null and f.method <> 'moved' and (f.refund or f.method <> 'cash') and f.paid_on >= v_open and i.location_id = any (v_places);
    v_moves := v_moves || array(
    with m as materialized (select q.*, v.status, (v.starts_at at time zone 'Europe/London')::date as event_day from private.ev_invoice_money(p_org, null, null, null) q join public.ev_events v on v.id = q.event_id where q.location_id = any (v_places)),
    o as (
      select m.*, i.content, case when m.balance_pence < 0 then t when w.day >= t then w.day else a.day end as day
      from m join public.ev_invoices i on i.id = m.invoice_id
      -- due at a weekend: on the Monday, and it is late after that
      cross join lateral (select private.fin_workday(p_org, m.due_on, 1) as day) w
      left join lateral (select y.day from private.fin_expected_on n cross join lateral (select private.fin_workday(p_org, n.on_day, 1) as day) y where n.invoice_id = m.invoice_id and y.day >= t) a on true
      where m.kind <> 'credit' and m.balance_pence <> 0 and (m.balance_pence < 0 or m.status <> 'cancelled'))
    select row(o.day, o.day, 'events', o.number, o.balance_pence::bigint, round(o.balance_pence * (1 - coalesce((o.content -> 'vat' ->> 'net_pence')::numeric, o.total_pence) / o.total_pence))::bigint, 'known', 'invoice', o.invoice_id, null, 'ahead', o.event_day)::private.fin_cash_move
    from o where o.day <= e
    union all
    select row(k.day, k.day, 'events', r.event_type, r.rest::bigint, round(r.rest * w.bp / (10000 + w.bp))::bigint, 'expected', 'event', r.id, null, 'ahead', r.event_day)::private.fin_cash_move
    from private.fin_cash_events(p_org, p_company) r cross join (select private.fin_cash_vat_bp(p_company, 'sales_events') as bp) w cross join lateral (select r.pay_day as day) k where k.day between t and e);
  end if;

  -- other sales
  return query
  select k.day, k.day, q.line, q.line, sum(q.net + q.vat)::bigint, sum(q.vat)::bigint, case when min(q.how) = 'budget' then 'budget' else 'expected' end, 'sales', null::uuid, null::text, 'ahead', null::date
  from (select c.*, round(c.net * private.fin_cash_vat_bp(p_company, c.line) / 10000) as vat from private.fin_cash_sales(p_org, p_company, v_day - s.card_days - 7, e) c) q
  cross join lateral (select private.fin_workday(p_org, q.day + s.card_days, 1) as day) k
  where k.day >= v_open and k.day <= e and q.net > 0 group by k.day, q.line;

  -- purchases: ordered and not billed, then what is approved and not ordered. Its bills are above
  return query
  with p as materialized (
    select u.*, c.still_needed from private.fin_purchases u cross join lateral private.fin_purchase_cost(u) c
    where u.organisation_id = p_org and u.stage in ('approved', 'ordered', 'in_use') and coalesce(u.company_id, private.fin_company_of(p_org, u.location_id)) = p_company)
  select greatest(t, k.due), k.due, 'purchases', p.name, -round(q.net * (1 + o.vat_pence::numeric / o.net_pence))::bigint, -round(q.net * o.vat_pence::numeric / o.net_pence)::bigint, 'known', 'purchase', p.id, null::text, 'ahead', null::date
  from p join private.fin_purchase_orders o on o.purchase_id = p.id and o.ended_at is null
  join private.fin_order_left(p.id) q on q.order_id = o.id
  cross join lateral (select private.fin_workday(p_org, coalesce(o.pay_on, o.ordered_on + s.supplier_days), -1) as due) k
  where q.net > 0 and k.due <= e
  union all
  select greatest(t, k.due), k.due, 'purchases', p.name, -round(p.still_needed * (1 + w.share))::bigint, -round(p.still_needed * w.share)::bigint, 'expected', 'purchase', p.id, null, 'ahead', null
  from p cross join lateral (select case when p.vat_pence is null then 0.2 else p.vat_pence::numeric / p.cost_pence end as share) w
  cross join lateral (select private.fin_workday(p_org, coalesce(p.needed_by, p.planned_month), -1) as due) k
  where p.still_needed > 0 and k.due <= e;

  -- costs of the budget that no bill or monthly cost has covered yet, at the end of their month and the supplier's days. Those paid after the 13 weeks
  -- are here for their VAT, and left out at the end
  select coalesce(jsonb_object_agg(q.line, q.share), '{}') into v_line_vat from (
    select b.line, sum(b.vat_pence)::numeric / sum(b.net_pence) as share from private.fin_bills b
    where b.organisation_id = p_org and b.voided_at is null and not b.is_credit and not b.is_capital and b.bill_date > t - 365 group by b.line) q;
  for x in
    with m as materialized (
      select g::date as month, private.fin_workday(p_org, (g + interval '1 month - 1 day')::date + s.supplier_days, -1) as due
      from generate_series(date_trunc('month', v_open - s.supplier_days - 35), date_trunc('month', e), interval '1 month') g),
    b as materialized (
      select m.month, k.location_id, k.line, sum(k.pence) as pence from m cross join lateral private.fin_cash_budget(p_org, p_company, m.month) k
      where m.due >= v_open and (k.line = 'agency' or k.section not in ('sales', 'wages', 'below', 'memo', 'unmatched'))
        -- a closed month has every bill that it will have, unless its costs come from uploaded accounts
        and (not private.fin_month_locked(p_org, k.location_id, m.month, m.month)
             or exists (select 1 from private.fin_cash_records(p_org, p_company, m.month, m.month) a where a.line = k.line and a.location_id is not distinct from k.location_id and a.source ~ '^accounts'))
      group by 1, 2, 3),
    c as materialized (   -- bills and monthly costs, whichever part of the business they are for
      select m.month, p.location_id, k.line, sum(k.pence) as pence from m cross join private.fin_cash_places(p_org, p_company) p cross join lateral private.fin_cost_rows(p_org, p.location_id, m.month) k
      where m.due >= v_open group by 1, 2, 3
      union all select m.month, null, k.line, k.pence from m cross join lateral private.fin_cash_own(p_org, p_company, m.month) k where m.due >= v_open)
    select m.month, m.due, b.line, greatest(0, sum(greatest(0, b.pence - coalesce(case when b.location_id is null then (select sum(c.pence) from c where c.month = b.month and c.line = b.line)
                                                                                       else (select c.pence from c where c.month = b.month and c.line = b.line and c.location_id = b.location_id) end, 0)))
      -- one of the whole business covers what is left of the properties
      - case when bool_and(b.location_id is not null) then coalesce((select greatest(0, c.pence) from c where c.month = m.month and c.line = b.line and c.location_id is null), 0) else 0 end)::bigint as pence
    from b join m on m.month = b.month group by m.month, m.due, b.line
  loop
    if x.pence > 0 then
      v_net := x.pence; v_vat := round(v_net * coalesce((v_line_vat ->> x.line)::numeric, 0));
      v_moves := v_moves || row(x.due, x.due, private.fin_cash_part(x.line), x.line, -(v_net + v_vat), -v_vat, 'budget', 'budget', null, null, 'ahead', x.month)::private.fin_cash_move;
    end if;
  end loop;

  -- what leaves by itself: monthly costs and plans
  v_moves := v_moves || array(
    select row(d.due, d.due, private.fin_cash_part(c.line), c.name, -d.pence, -round(d.pence::numeric * coalesce(c.vat_pence, 0) / (c.net_pence + coalesce(c.vat_pence, 0)))::bigint, 'expected', 'regular', c.id, 'regular:' || c.id, null, null)::private.fin_cash_move
    from private.fin_regular_costs c cross join lateral (select private.fin_workday(p_org, q.due, -1) as due, q.pence from private.fin_regular_due(c, v_ask - 92, e + 10) q) d
    where c.organisation_id = p_org and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company and private.fin_line_figure(c.line) is distinct from 'wages'
      and not exists (select 1 from private.fin_lines l where l.key = c.line and l.section = 'below'));
  v_moves := v_moves || array(
    select row(k.due, k.due, case n.kind when 'loan' then 'loans' when 'company_tax' then 'company_tax' when 'vat_return' then 'vat' when 'other' then 'other' else 'owner' end, n.name,
      case when n.money_in then n.amount_pence else -n.amount_pence end, 0, 'known', 'plan', n.id, 'plan:' || n.id, null, null)::private.fin_cash_move
    from private.fin_cash_plans n
    cross join lateral (
      select n.first_on as d where n.repeats = 'once'
      union all select g::date from generate_series(0, 600) i cross join lateral (select n.first_on + i * case n.repeats when 'week' then interval '7 days' when 'month' then interval '1 month' when 'quarter' then interval '3 months' else interval '1 year' end as g) y
      where n.repeats <> 'once' and g <= least(coalesce(n.last_on, 'infinity'), e + 10)) o
    cross join lateral (select private.fin_workday(p_org, o.d, case when n.money_in then 1 else -1 end) as due) k
    where n.company_id = p_company and n.ended_at is null and o.d > v_ask - 92);

  -- wages on every pay day, and the share for HMRC on the 22nd after the tax month (6th to 5th) that the pay day is in
  p0 := (date_trunc('month', v_ask) - interval '4 months')::date;
  v_moves := v_moves || array(
    with w as materialized (select * from private.fin_cash_wages(p_org, p_company, p0, e)),
    d as (   -- each pay day with the days that it pays for
      select case when coalesce(s.pay_day, 31) >= 28 then least(w.month + coalesce(s.pay_day, 31) - 1, (w.month + interval '1 month - 1 day')::date) else w.month + s.pay_day - 1 end as pay, w.month as a, (w.month + interval '1 month - 1 day')::date as b
      from w where s.pay_every is null or s.pay_every = 'month'
      union all
      select g::date, g::date - n.days + 1, g::date from (select case s.pay_every when 'week' then 7 when 'two_weeks' then 14 when 'four_weeks' then 28 end as days) n
      cross join lateral generate_series(s.pay_start - ((s.pay_start - p0 - 28) / n.days) * n.days, e + 10, make_interval(days => n.days)) g where n.days is not null),
    q as (   -- a part of a month: up to its last day less up to the day before its first
      select d.pay, max(w.sure) as sure,
        sum(round(w.pence::numeric * (least(d.b, w.month + m.n - 1) - w.month + 1) / m.n) - round(w.pence::numeric * (greatest(d.a, w.month) - w.month) / m.n))::bigint as pence
      from d join w on w.month <= d.b and w.month + interval '1 month' > d.a cross join lateral (select extract(day from w.month + interval '1 month - 1 day')::integer as n) m
      where w.pence is not null group by d.pay),
    h as (
      select q.*, round(q.pence::numeric * coalesce(s.hmrc_share_bp, 0) / 10000)::bigint as tax,
        date_trunc('month', case when extract(day from q.pay) > 5 then q.pay + interval '1 month' else q.pay end)::date as month
      from q)
    select row(k.due, k.due, 'wages', null, -(h.pence - h.tax), 0, h.sure, 'wages', null, 'wages', null, null)::private.fin_cash_move
    from h cross join lateral (select private.fin_workday(p_org, h.pay, -1) as due) k where h.pence > h.tax
    union all
    select row(k.due, k.due, 'hmrc', null, -g.tax, 0, g.sure, 'wages', null, 'hmrc', null, null)::private.fin_cash_move
    from (select case when s.hmrc_every = 'quarter' then (h.month + ((13 - extract(month from h.month)::integer) % 3) * interval '1 month')::date else h.month end as month, sum(h.tax)::bigint as tax, max(h.sure) as sure from h group by 1) g
    cross join lateral (select private.fin_workday(p_org, g.month + 21, case when s.hmrc_paid_by = 'direct_debit' then 1 else -1 end) as due) k where g.tax > 0);

  -- VAT of every period that is due: on sales, less on bills and costs, by their dates or by when they are paid
  if s.vat_scheme in ('standard', 'cash') then
    for x in
      select g::date as last, (g - (s.vat_every - 1) * interval '1 month')::date as first, (g + interval '1 month - 1 day')::date as ends, (g + interval '2 months')::date + 6 as due
      from generate_series(date_trunc('month', v_ask) - interval '3 months', date_trunc('month', e), interval '1 month') g
      where s.vat_every = 1 or extract(month from g)::integer % 3 = s.vat_quarter % 3
    loop
      v_due := case when s.vat_paid_by = 'direct_debit' then private.fin_workday(p_org, x.due, 1, case when private.fin_workday(p_org, x.due, 1) = x.due then 3 else 2 end) else private.fin_workday(p_org, x.due, -1) end;
      continue when v_due > e or exists (select 1 from private.fin_cash_plans n where n.company_id = p_company and n.ended_at is null and n.vat_period between x.first and x.last);
      select coalesce(sum(q.vat), 0) into v_vat from (
        -- sales: the full months as they are recorded, the rest as they are expected. A line without takings, or with days missing, is not taken as none
        select coalesce(case when r.part then greatest(r.net, c.net) else r.net end, c.net) * private.fin_cash_vat_bp(p_company, coalesce(r.line, c.line)) / 10000.0 as vat
        from generate_series(x.first, x.last, interval '1 month') g
        cross join lateral (
          select * from (select k.line, sum(k.amount_pence)::numeric as net, bool_or(k.amount_pence is null) as part from private.fin_cash_records(p_org, p_company, g::date, g::date) k
                         where g < date_trunc('month', t) and k.line like 'sales\_%' and k.line <> 'sales_events' group by k.line) r
          full join (select q.line, sum(q.net) as net from private.fin_cash_sales(p_org, p_company, g::date, (g + interval '1 month - 1 day')::date) q group by q.line) c using (line)) z(line, net_r, part, net_c)
        cross join lateral (select z.line, z.net_r as net, z.part) r cross join lateral (select z.line, z.net_c as net) c
        union all
        -- event invoices
        select case when i.kind = 'credit' then -1 else 1 end * (i.total_pence - coalesce((i.content -> 'vat' ->> 'net_pence')::numeric, i.total_pence))
        from public.ev_invoices i where v_events and s.vat_scheme = 'standard' and i.organisation_id = p_org and i.location_id = any (v_places) and i.issued_on between x.first and x.ends
        union all
        select case when f.refund then -1 else 1 end * f.amount_pence * (1 - coalesce((i.content -> 'vat' ->> 'net_pence')::numeric, i.total_pence) / i.total_pence)
        from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id
        where v_events and s.vat_scheme = 'cash' and f.organisation_id = p_org and f.reversed_at is null and i.location_id = any (v_places) and f.paid_on between x.first and x.ends
        union all
        -- bills and credit notes
        select case when b.is_credit then 1 else -1 end * b.vat_pence from private.fin_bills b
        where s.vat_scheme = 'standard' and b.organisation_id = p_org and b.voided_at is null and b.bill_date between x.first and x.ends and coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) = p_company
        union all
        select case when b.is_credit then 1 else -1 end * f.amount_pence::numeric * b.vat_pence / (b.net_pence + b.vat_pence) from private.fin_bill_payments f join private.fin_bills b on b.id = f.bill_id
        where s.vat_scheme = 'cash' and f.organisation_id = p_org and f.reversed_at is null and f.credit_bill_id is null and f.paid_on between x.first and x.ends and coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) = p_company
        union all
        -- by payments: a bill that nobody recorded a payment for, because it was due before they were recorded, counts on the day that it was due
        select case when b.is_credit then 1 else -1 end * b.vat_pence from private.fin_bills b cross join lateral private.fin_bill_state(b, v_from, t) z
        cross join lateral (select case when v_from is null then private.fin_workday(p_org, coalesce(b.due_date, b.bill_date + s.supplier_days), -1) else coalesce(b.due_date, b.bill_date) end as due) k
        where s.vat_scheme = 'cash' and b.organisation_id = p_org and b.voided_at is null and k.due between x.first and x.ends and (z.state = 'before' or v_from is null and (b.is_credit or k.due < v_open))
          and coalesce(b.company_id, private.fin_company_of(p_org, b.location_id)) = p_company
        union all
        -- monthly costs, and what is still only expected
        select -d.pence::numeric * c.vat_pence / (c.net_pence + c.vat_pence) from private.fin_regular_costs c cross join lateral private.fin_regular_due(c, x.first, x.ends) d
        where c.organisation_id = p_org and c.vat_pence > 0 and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company
        union all
        select k.vat_pence from unnest(v_moves) k where s.vat_scheme = 'cash' and k.source_kind = 'bill' and k.on_day between x.first and x.ends
        union all
        select k.vat_pence from unnest(v_moves) k where k.source_kind = 'budget' and case when s.vat_scheme = 'cash' then k.on_day between x.first and x.ends else k.event_day between x.first and x.last end
        union all
        -- events that are still to be invoiced, or to be paid
        select k.vat_pence from unnest(v_moves) k where k.part = 'events' and case when s.vat_scheme = 'cash' then k.on_day between x.first and x.ends else k.source_kind = 'event' and k.event_day between x.first and x.ends end) q;
      if round(v_vat) <> 0 then
        v_moves := v_moves || row(v_due, v_due, 'vat', to_char(x.last, 'YYYY-MM-DD'), -round(v_vat)::bigint, 0, 'expected', 'vat', null, 'vat', case when v_vat < 0 then 'back' end, null)::private.fin_cash_move;
      end if;
    end loop;
  end if;

  -- before the balance: left the bank, or not, or nobody has said
  return query
  select case when z.state in ('ahead', 'back') then greatest(m.on_day, v_day) else t end, m.due_on, m.part, m.what, m.pence, m.vat_pence, m.sure, m.source_kind, m.source_id, m.item_key, z.state, case when m.source_kind = 'budget' then null else m.event_day end
  from unnest(v_moves) m
  left join private.fin_cash_ticks k on k.company_id = p_company and k.item_key = m.item_key and k.due_on = m.due_on
  cross join lateral (select case when m.state is not null then m.state when m.due_on >= v_open then 'ahead' when k.left_bank then 'left' when k.left_bank = false then 'kept' when m.pence > 0 then 'unsure' else 'ask' end as state) z
  where m.due_on <= e and (m.part = 'events' or m.source_kind = 'bill' or m.due_on >= v_open or (m.item_key is not null and (m.due_on > v_ask or z.state = 'kept') and m.state is null));
end;
$$;

-- What the forecast doesn't know, by name.
create function private.fin_cash_gaps(p_org uuid, p_company uuid, p_moves private.fin_cash_move[])
returns table (gap text, detail text, n bigint)
language sql stable security definer set search_path = '' as $$
  with t as (select private.org_today(p_org) as today, date_trunc('month', private.org_today(p_org))::date as month),
  s as (select q.* from (select 1) o left join private.fin_cash_settings q on q.company_id = p_company),
  p as (select * from private.fin_cash_places(p_org, p_company)),
  b as (select * from private.fin_cash_balance(p_company)),
  g as (
    select 1 as i, 'balance' as gap, null::text as detail, 1::bigint as n where not exists (select 1 from b)
    union all select 2, 'balance_old', b.on_day::text, t.today - b.on_day from b cross join t where t.today - b.on_day > 7
    union all select 3, 'lowest', null, 1 from s where s.lowest_pence is null
    union all select 4, 'sales', null, 1 where not exists (select 1 from unnest(p_moves) m where m.source_kind = 'sales')
    union all select 5, 'no_last_year', null, 1 from s cross join t where s.sales_from = 'recent' and exists (select 1 from private.fin_cash_sales(p_org, p_company, t.today, t.today) c where c.how = 'no_last_year')
    -- takings that nobody has entered for more than three days count as none, and make the average lower
    union all select 5, 'sales_old', l.name, t.today - 1 - max(k.day) from s cross join t cross join p join public.locations l on l.id = p.location_id
      cross join unnest(array['rooms', 'food_drink', 'spa', 'other']) x(stream) cross join lateral private.fin_takings(p_org, p.location_id, x.stream, t.today - 63, t.today - 1, (private.fin_settings_of(p_org)).day_ends_at) k
      where s.sales_from = 'recent' and p.open and k.net_pence > 0 group by l.name, p.location_id, t.today having t.today - 1 - max(k.day) > 3
    union all select 6, 'vat_rates', null, 1 from s where coalesce(s.sales_vat_bp, '{}') = '{}' and exists (select 1 from unnest(p_moves) m where m.source_kind = 'sales')
    union all select 7, 'pay_day', null, 1 from s where s.pay_every is null
    union all select 8, 'wages', min(w.month)::text, count(*) from t cross join lateral private.fin_cash_wages(p_org, p_company, t.month, (date_trunc('week', t.today) + interval '90 days')::date) w where w.pence is null having count(*) > 0
    union all select 9, 'hmrc', null, 1 from s where s.hmrc_share_bp is null
    union all select 10, 'vat', null, 1 from s where s.vat_scheme is null
    union all select 11, 'vat_other', null, 1 from s where s.vat_scheme = 'other'
    union all select 12, 'vat_back', m.what, m.pence from unnest(p_moves) m where m.state = 'back'
    -- a property without a budget this month or in the next two: its costs are only the bills and monthly costs that are there
    union all select 13, 'budget', l.name, 1 from p cross join t join public.locations l on l.id = p.location_id
      where p.open and exists (select 1 from generate_series(t.month, (date_trunc('week', t.today) + interval '90 days')::date, interval '1 month') i cross join lateral (select i::date as m) k where private.fin_budget_of(p_org, p.location_id, k.m) is null and not (p.sole and private.fin_budget_of(p_org, null, k.m) is not null))
    union all select 14, 'whole_budget', null, 1 from t where not exists (select 1 from p where p.location_id is null) and private.fin_budget_of(p_org, null, t.month) is not null
    union all select 15, 'payments', null, 1 where (private.fin_settings_of(p_org)).payments_from is null
    union all select 16, 'credits', null, count(*) from private.fin_bills c cross join t cross join lateral private.fin_bill_state(c, (private.fin_settings_of(p_org)).payments_from, t.today) z
      where c.organisation_id = p_org and c.is_credit and c.voided_at is null and z.owed > 0 and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) = p_company having count(*) > 0
    union all select 17, 'late_invoices', null, count(*) from t cross join lateral private.ev_invoice_money(p_org, null, null, null) m join p on p.location_id = m.location_id
      where private.module_enabled(p_org, 'events') and m.balance_pence > 0 and m.kind <> 'credit' and private.fin_workday(p_org, m.due_on, 1) < t.today and not exists (select 1 from private.fin_expected_on x where x.invoice_id = m.invoice_id and private.fin_workday(p_org, x.on_day, 1) >= t.today)
        and not exists (select 1 from public.ev_events v where v.id = m.event_id and v.status = 'cancelled') having count(*) > 0
    union all select 18, 'no_company', null, q.n from (select (select count(*) from private.fin_bills c where c.organisation_id = p_org and c.voided_at is null and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) is null)
      + (select count(*) from private.fin_regular_costs c where c.organisation_id = p_org and c.to_month is null and coalesce(c.company_id, private.fin_company_of(p_org, c.location_id)) is null)
      + (select count(*) from private.fin_purchases u where u.organisation_id = p_org and u.stage in ('asked', 'approved', 'ordered', 'in_use') and coalesce(u.company_id, private.fin_company_of(p_org, u.location_id)) is null)
      + (select count(*) from public.locations l where l.organisation_id = p_org and l.archived_at is null and private.fin_company_of(p_org, l.id) is null) as n) q where q.n > 0
    -- events that took place, and are not invoiced for all of their price
    union all select 19, 'not_invoiced', null, count(*) from t cross join private.fin_cash_events(p_org, p_company) v where v.pay_day < t.today having count(*) > 0)
  select g.gap, g.detail, g.n from g order by g.i, g.detail;
$$;

-- The balance and what is expected on each of the next 35 days, kept with every balance so that the next one can be compared.
create function private.fin_cash_keep(p_org uuid, p_company uuid)
returns void
language sql security definer set search_path = '' as $$
  insert into private.fin_cash_copies (company_id, organisation_id, made_on, days)
  select p_company, p_org, private.org_today(p_org),
    (select jsonb_object_agg(g::date, b.pence + coalesce((select sum(m.pence) from unnest(q.moves) m where m.on_day <= g::date and m.state not in ('left', 'back', 'unsure')), 0)) from generate_series(private.org_today(p_org), private.org_today(p_org) + 35, interval '1 day') g)
  from private.fin_cash_balance(p_company) b cross join lateral (select array(select m from private.fin_cash_moves(p_org, p_company) m) as moves) q
  on conflict (company_id, made_on) do update set days = excluded.days;
$$;

-- Money of guests for events that are still to come, in the bank on the day of the balance. What came after it is among the moves.
create function private.fin_cash_deposits(p_org uuid, p_company uuid)
returns table (event_day date, pence bigint)
language sql stable security definer set search_path = '' as $$
  select (e.starts_at at time zone 'Europe/London')::date, sum(case when f.refund then -f.amount_pence else f.amount_pence end)::bigint
  from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id join public.ev_events e on e.id = i.event_id
  where f.organisation_id = p_org and f.reversed_at is null and (e.starts_at at time zone 'Europe/London')::date >= private.org_today(p_org)
    and i.location_id in (select p.location_id from private.fin_cash_places(p_org, p_company) p) and private.module_enabled(p_org, 'events')
    and f.paid_on < (select case when b.has_day then b.on_day + 1 else b.on_day end from private.fin_cash_balance(p_company) b)
  group by 1;
$$;
create function private.fin_cash_vouchers(p_org uuid, p_company uuid)
returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(q.balance_pence), 0)::bigint from public.spa_vouchers q
  where q.organisation_id = p_org and q.status = 'active' and q.kind = 'value' and q.expires_on >= private.org_today(p_org) and private.module_enabled(p_org, 'spa')
    and exists (select 1 from private.fin_cash_places(p_org, p_company) p where p.location_id is not distinct from q.location_id);
$$;

-- Everything that the page needs. moves: what is counted, and what was asked about.
create function public.fin_cash_flow(p_org uuid, p_company uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  v jsonb := public.fin_cash_setup(p_org, p_company);
  v_company uuid := (v ->> 'company_id')::uuid;
  v_today constant date := private.org_today(p_org);
  v_moves private.fin_cash_move[];
begin
  if v_company is null then return v || '{"moves": [], "gaps": [{"gap": "balance", "detail": null, "n": 1}], "deposits": [], "vouchers": 0, "asked": [], "late": [], "last": null}'; end if;
  begin
    perform private.fin_ensure(p_org, null, (v_today - interval '4 months')::date, v_today, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;
  v_moves := array(select m from private.fin_cash_moves(p_org, v_company) m);
  return v || jsonb_build_object(
    'moves', coalesce((select jsonb_agg(to_jsonb(m) order by m.on_day, m.part, m.pence) from unnest(v_moves) m where m.state <> 'back'), '[]'),
    'gaps', coalesce((select jsonb_agg(to_jsonb(g)) from private.fin_cash_gaps(p_org, v_company, v_moves) g), '[]'),
    'deposits', coalesce((select jsonb_agg(jsonb_build_object('event_day', d.event_day, 'pence', d.pence) order by d.event_day) from private.fin_cash_deposits(p_org, v_company) d where d.pence <> 0), '[]'),
    'vouchers', private.fin_cash_vouchers(p_org, v_company),
    -- event money that is late: in the forecast only from the day that somebody expects it
    'late', coalesce((select jsonb_agg(jsonb_build_object('id', m.invoice_id, 'event_id', m.event_id, 'number', m.number, 'pence', m.balance_pence, 'due_on', m.due_on, 'on_day', x.on_day) order by m.due_on, m.number)
        from private.ev_invoice_money(p_org, null, null, null) m left join private.fin_expected_on x on x.invoice_id = m.invoice_id and private.fin_workday(p_org, x.on_day, 1) >= v_today
        where private.module_enabled(p_org, 'events') and m.balance_pence > 0 and m.kind <> 'credit' and private.fin_workday(p_org, m.due_on, 1) < v_today and m.location_id in (select p.location_id from private.fin_cash_places(p_org, v_company) p)
          and not exists (select 1 from public.ev_events v where v.id = m.event_id and v.status = 'cancelled')), '[]'),
    -- purchases that wait for somebody's decision: not in the forecast, for "What if?"
    'asked', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'day', coalesce(u.needed_by, u.planned_month), 'pence', round(u.cost_pence * (1 + coalesce(u.vat_pence::numeric / u.cost_pence, 0.2)))::bigint) order by u.planned_month, u.name)
        from private.fin_purchases u where u.organisation_id = p_org and u.stage = 'asked' and coalesce(u.company_id, private.fin_company_of(p_org, u.location_id)) = v_company), '[]'),
    'last', (select jsonb_build_object('made_on', c.made_on, 'on_day', b.on_day, 'expected', (c.days ->> d.day::text)::bigint, 'entered', b.pence) from private.fin_cash_balance(v_company) b
             cross join lateral (select case when b.has_day then b.on_day else b.on_day - 1 end as day) d   -- before that day's payments: the evening before
             join lateral (select k.* from private.fin_cash_copies k where k.company_id = v_company and k.made_on < b.on_day order by k.made_on desc limit 1) c on true where c.days ? d.day::text));
end;
$$;

-- As before (6/9), and the forecast is kept with the balance.
create or replace function public.fin_save_balances(p_org uuid, p_company uuid, p_day date, p_items jsonb, p_has_day boolean)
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
  perform private.fin_cash_keep(p_org, p_company);
  perform private.fin_audit(p_org, 'insert', 'fin_bank_balances', p_company, array['on_day', 'amount_pence']);
exception
  when check_violation or not_null_violation or data_exception then
    if sqlstate = '22023' then raise; end if;
    raise exception 'Enter the balance of every account on that day.' using errcode = '22023';
end;
$$;

do $g$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'private' and (p.proname like 'fin\_cash%' or p.proname = 'fin_workday')) or (n.nspname = 'public' and p.proname in ('fin_cash_flow', 'fin_save_balances')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '^private\.' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end;
$g$;
