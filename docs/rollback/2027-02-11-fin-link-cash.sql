-- Roll back 20270211100030_fin_link_cash.sql. Roll back the later parts of Finance Part 5 first.
-- Bills that were read from Xero are deleted, and every company's bills are kept here again: type the unpaid ones. Balances that were read stay as balances without
-- a person's name, and the accounts stay: after this each of them has to be typed, or closed.
alter table private.fin_links disable trigger fin_links_money_gone;
update private.fin_links set bills_in = 'taventra', bills_from = null where bills_in = 'provider';
drop trigger fin_links_money_gone on private.fin_links;
drop trigger fin_links_rules_of_money on private.fin_links;

do $p$
declare s text; v text; x record;
begin
  for x in select * from (values
    (1, 'public.fin_save_balances(uuid,uuid,date,jsonb,boolean)', $q$a.organisation_id = p_org and a.archived_at is null order by 1) then
$q$, $q$a.organisation_id = p_org and a.archived_at is null
          -- those that are read may be left out: all of them, or one that has a balance of that day
          and not (a.link_id is not null and not exists (select 1 from jsonb_array_elements(p_items) i where i ->> 'account_id' = a.id::text)
                   and exists (select 1 from private.fin_links l where l.id = a.link_id and l.status <> 'disconnected' and l.reads_bank)
                   and (exists (select 1 from private.fin_bank_balances b where b.account_id = a.id and b.on_day = p_day)
                        or not exists (select 1 from jsonb_array_elements(p_items) i join private.fin_bank_accounts z on z.id::text = i ->> 'account_id' where z.link_id = a.link_id))) order by 1) then
$q$),
    (2, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$where not exists (select 1 from b)
$q$, $q$where not exists (select 1 from b) and not exists (select 1 from n where n.open)
$q$),
    (3, 'private.fin_cash_moves(uuid,uuid)', $q$from private.fin_unbilled(p_org, v_places) u$q$, $q$from unnest(v_left) u$q$),
    (4, 'private.fin_cash_moves(uuid,uuid)', $q$  where q.net > 0 and k.due <= e
$q$, $q$  where q.net > 0 and k.due <= e and o.id <> all (v_orders)
$q$),
    (5, 'private.fin_cash_moves(uuid,uuid)', $q$where m.due >= v_open and p.location_id is not null) q
$q$, $q$where m.due >= v_open and p.location_id is not null
        -- not what the bills of the accounting software cover, and not what was typed here for a day on which they are kept there
        union all select m.month, u.location_id, u.stock_line, -u.covered from m join unnest(v_left) u on u.covered > 0 and date_trunc('month', u.at at time zone 'Europe/London')::date = m.month
          where m.due >= v_open and private.fin_counted(p_org, u.location_id, private.fin_line_figure(u.stock_line), m.month)
        union all select m.month, f.location_id, f.line, case when f.is_credit then y.pence else -y.pence end from m join private.fin_bills f on f.organisation_id = p_org and f.bill_date >= v_kept and f.voided_at is null and not f.is_capital and m.month between f.from_month and f.to_month
          cross join lateral private.fin_spread(f.net_pence, f.from_month, f.to_month) y where m.due >= v_open and y.month = m.month and coalesce(f.company_id, private.fin_company_of(p_org, f.location_id)) = p_company) q
$q$),
    (6, 'public.fin_save_bill(uuid,jsonb)', $q$  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
$q$, $q$  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
  -- its bills are kept in the accounting software from a day on: one that is here already can be corrected, and none is added
  if n.bill_date >= private.fin_kept_from(n.company_id) and exists (select 1 from private.fin_companies c where c.id = n.company_id and c.organisation_id = p_org) and (o.id is null or o.bill_date < private.fin_kept_from(coalesce(o.company_id, private.fin_company_of(p_org, o.location_id)))) then
    raise exception 'The bills of % from % on are kept in Xero, so this one can''t be added here. Enter it in Xero: the cash flow reads it from there.', (select c.name from private.fin_companies c where c.id = n.company_id), to_char(private.fin_kept_from(n.company_id), 'DD/MM/YYYY') using errcode = '22023';
  end if;
$q$),
    (7, 'public.fin_link_claim(text,uuid,uuid)', $q$'split', l.split_id, 'months', ($q$, $q$'split', l.split_id,
    -- the end of yesterday: a whole day, so that what is paid today is still ahead
    'bank_day', case when (l.bank_read_at >= l.round_at) is not true and l.reads_bank and 'bank' <> all (private.fin_link_lacks(l)) then private.org_today(l.organisation_id) - 1 end,
    'bills_from', case when (l.bills_read_at >= l.round_at) is not true and l.bills_in = 'provider' and 'bills' <> all (private.fin_link_lacks(l)) then l.bills_from end,
    -- the first time everything since the first day there: later it is known which months have bills that are only there
    'paid_from', (date_trunc('month', private.org_today(l.organisation_id)) - interval '6 months')::date - case when l.bills_read_at is null then 366 else 0 end, 'months', ($q$),
    (8, 'public.fin_links(uuid)', $q$'bills_in', l.bills_in, 'use_figures'$q$, $q$'bills_in', l.bills_in, 'bills_from', l.bills_from, 'sign_in_for', to_jsonb(private.fin_link_lacks(l)), 'bank_read_at', l.bank_read_at, 'bank_problem', l.bank_problem, 'bills_read_at', l.bills_read_at, 'bills_problem', l.bills_problem,
               'use_figures'$q$),
    (9, 'public.fin_cash_setup(uuid,uuid)', $q$    'plans', coalesce($q$, $q$    -- every account of the balance was read from the accounting software
    'balance_from', (select case when bool_and(coalesce(q.from_link, false)) then 'xero' end from private.fin_cash_balance(v_company) d join private.fin_bank_accounts a on a.company_id = v_company and a.archived_at is null
      left join lateral (select b.from_link from private.fin_bank_balances b where b.account_id = a.id and b.on_day = d.on_day order by b.number desc limit 1) q on true),
    'to_sort', coalesce((select jsonb_agg(a.name order by a.name) from private.fin_accounts_open(v_company) o join private.fin_bank_accounts a on a.id = o), '[]'),
    'plans', coalesce($q$),
    (10, 'public.fin_cash_setup(uuid,uuid)', $q$left join lateral (select b.on_day, b.amount_pence from$q$, $q$left join lateral (select b.on_day, b.amount_pence, b.from_link from$q$),
    (11, 'public.fin_cash_setup(uuid,uuid)', $q$'on_day', q.on_day, 'pence', q.amount_pence)$q$, $q$'on_day', q.on_day, 'pence', q.amount_pence, 'from', case when q.from_link then 'xero' end,
            'read', exists (select 1 from private.fin_links l where l.id = a.link_id and l.status <> 'disconnected' and l.reads_bank))$q$),
    (12, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$    -- events that took place, and are not invoiced for all of their price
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
    (13, 'private.fin_cash_gaps(uuid,uuid,private.fin_cash_move[],text[],bigint)', $q$  b as (select * from private.fin_cash_balance(p_company)),
$q$, $q$  b as (select * from private.fin_cash_balance(p_company)),
  k as (select l.* from private.fin_links l where l.company_id = p_company and l.status <> 'disconnected'),
  -- where bills are kept here again: moved back, or disconnected
  w as (select l.* from private.fin_links l where l.company_id = p_company and l.bills_back_at > now() - interval '30 days' and (l.status <> 'disconnected' or not exists (select 1 from k)) order by l.bills_back_at desc limit 1),
  -- accounts that are typed beside those that are read, and that somebody has to say something about
  n as (select a.id, a.name, exists (select 1 from private.fin_accounts_open(p_company) o where o = a.id) as open from k join private.fin_bank_accounts a on a.company_id = k.company_id and a.link_id is null and a.archived_at is null
        where k.reads_bank and exists (select 1 from private.fin_bank_accounts y where y.link_id = k.id)),
$q$),
    (14, 'private.fin_cash_moves(uuid,uuid)', $q$(m.part = 'events' or m.source_kind = 'bill' or$q$, $q$(m.part = 'events' or m.source_kind in ('bill', 'link_bill') or$q$),
    (15, 'private.fin_cash_moves(uuid,uuid)', $q$s.vat_scheme = 'cash' and k.source_kind = 'bill'$q$, $q$s.vat_scheme = 'cash' and k.source_kind in ('bill', 'link_bill')$q$),
    (16, 'private.fin_cash_moves(uuid,uuid)', $q$c.vat_pence > 0 and coalesce(c.company_id$q$, $q$c.vat_pence > 0 and c.id || '/' || d.due <> all (v_once) and coalesce(c.company_id$q$),
    (17, 'private.fin_cash_moves(uuid,uuid)', $q$        -- monthly costs, and what is still only expected
$q$, $q$        -- bills of the accounting software: by their dates, or what was paid
        select -p.vat * (p.hi - p.lo) from unnest(v_parts) p where s.vat_scheme = 'standard' and p.bill_date between x.first and x.ends
        union all
        select -y.pence::numeric * p.vat / p.total * (p.hi - p.lo) from unnest(v_parts) p cross join lateral jsonb_to_recordset(p.payments) y(day date, pence bigint) where s.vat_scheme = 'cash' and y.day between x.first and x.ends
        union all
        -- monthly costs, and what is still only expected
$q$),
    (18, 'private.fin_cash_moves(uuid,uuid)', $q$b.voided_at is null and k.due between x.first and x.ends and$q$, $q$b.voided_at is null and b.bill_date < v_kept and k.due between x.first and x.ends and$q$),
    (19, 'private.fin_cash_moves(uuid,uuid)', $q$f.credit_bill_id is null and f.paid_on between x.first and x.ends and$q$, $q$f.credit_bill_id is null and b.bill_date < v_kept and f.paid_on between x.first and x.ends and$q$),
    (20, 'private.fin_cash_moves(uuid,uuid)', $q$b.voided_at is null and b.bill_date between x.first and x.ends and$q$, $q$b.voided_at is null and b.bill_date < v_kept and b.bill_date between x.first and x.ends and$q$),
    (21, 'private.fin_cash_moves(uuid,uuid)', $q$from private.fin_regular_due(c, v_ask - 92, e + 10) q) d
$q$, $q$from private.fin_regular_due(c, v_ask - 92, e + 10) q where c.id || '/' || q.due <> all (v_once)) d
$q$),
    (22, 'private.fin_cash_moves(uuid,uuid)', $q$k.line, k.pence from m cross join lateral private.fin_cash_own(p_org, p_company, m.month) k where m.due >= v_open)
$q$, $q$k.line, k.pence from m cross join lateral private.fin_cash_own(p_org, p_company, m.month) k where m.due >= v_open),
    c as materialized (   -- and the bills of the accounting software, or what its accounts of that month say, if that is more
      select * from c0
      union all
      select q.month, null, q.line, greatest(sum(q.books) - coalesce((select sum(c0.pence) from c0 where c0.month = q.month and c0.line = q.line), 0), sum(q.bills), 0)
      from (select m.month, p.line, 0::numeric as books, round((p.total - p.vat) * (p.hi - p.lo)) as bills from m join unnest(v_parts) p on date_trunc('month', p.bill_date)::date = m.month where p.counts and p.line is not null and p.bill <> all (v_stands || v_bought)
            union all select m.month, a.line, a.amount_pence, 0 from m cross join lateral private.fin_cash_records(p_org, p_company, m.month, m.month) a where v_kept < 'infinity' and m.due >= v_open and a.source ~ '^accounts' and a.amount_pence is not null) q
      group by q.month, q.line)
$q$),
    (23, 'private.fin_cash_moves(uuid,uuid)', $q$    c as materialized (   -- bills and monthly costs,$q$, $q$    c0 as materialized (   -- bills and monthly costs,$q$),
    (24, 'private.fin_cash_moves(uuid,uuid)', $q$  -- event invoices, and the rest of a confirmed event's price on its day.$q$, $q$  -- bills that are kept in the accounting software: what is left to pay, and what was paid since the balance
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
    (25, 'private.fin_cash_moves(uuid,uuid)', $q$b.voided_at is null and not b.is_credit and coalesce(z.state$q$, $q$b.voided_at is null and not b.is_credit and b.bill_date < v_kept and coalesce(z.state$q$),
    (26, 'private.fin_cash_moves(uuid,uuid)', $q$f.credit_bill_id is null and f.paid_on >= v_open
$q$, $q$f.credit_bill_id is null and f.paid_on >= v_open and b.bill_date < v_kept
$q$),
    (27, 'private.fin_cash_moves(uuid,uuid)', $q$  v_due date;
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
$q$)) y(n, f, a, b) order by n loop
    s := pg_get_functiondef(x.f::regprocedure);
    v := replace(s, x.b, x.a);
    if v = s then raise exception '% has changed: read it again (%).', x.f, x.n; end if;
    execute v;
  end loop;
end $p$;

CREATE OR REPLACE FUNCTION private.fin_cash_balance(p_company uuid)
 RETURNS TABLE(on_day date, pence bigint, has_day boolean, overdraft bigint, entered_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with a as (select x.id, x.overdraft_pence from private.fin_bank_accounts x where x.company_id = p_company and x.archived_at is null),
  d as (select max(b.on_day) as day from private.fin_bank_balances b join a on a.id = b.account_id),
  l as (select a.id, a.overdraft_pence, q.amount_pence, q.has_day, q.entered_at from a cross join d
        left join lateral (select b.* from private.fin_bank_balances b where b.account_id = a.id and b.on_day = d.day order by b.number desc limit 1) q on true)
  select d.day, sum(l.amount_pence)::bigint, bool_and(l.has_day), sum(l.overdraft_pence)::bigint, max(l.entered_at) from l cross join d
  group by d.day having count(*) > 0 and count(*) = count(l.amount_pence);
$function$;

CREATE OR REPLACE FUNCTION public.fin_link_options(p_org uuid, p_link uuid, p_seen text, p_options jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l private.fin_links := private.require_fin_link(p_org, p_link); o jsonb := p_options; v_bad boolean;
begin
  perform private.fin_link_check_on(p_org, l.provider);
  if l.status = 'disconnected' then raise exception 'That connection was not found.' using errcode = '22023'; end if;
  if jsonb_typeof(o) is distinct from 'object' then v_bad := true;
  else
    select count(*) = 0 or bool_or(not case when x.key in ('can_send', 'reads_bank') then jsonb_typeof(x.value) = 'boolean'
      when x.key = 'bills_in' then x.value in ('"taventra"', '"provider"') when x.key = 'use_figures' then x.value in ('"ask"', '"open_months"') else false end) into v_bad from jsonb_each(o) x;
  end if;
  if v_bad then raise exception 'Choose from the list.' using errcode = '22023'; end if;
  if l.updated_at::text is distinct from p_seen then raise exception 'This has changed since you opened the page. Look at it again.' using errcode = '22023'; end if;
  update private.fin_links x set can_send = coalesce((o ->> 'can_send')::boolean, x.can_send), reads_bank = coalesce((o ->> 'reads_bank')::boolean, x.reads_bank), bills_in = coalesce(o ->> 'bills_in', x.bills_in),
    use_figures = coalesce(o ->> 'use_figures', x.use_figures), updated_at = clock_timestamp() where x.id = l.id returning * into l;
  perform private.fin_audit(p_org, 'update', 'fin_links', l.id, array(select k from jsonb_object_keys(o) k order by k));
  return l.updated_at::text;
end;
$function$;

drop function public.fin_bills_kept(uuid), public.fin_link_accounts(uuid), public.fin_link_sort_accounts(uuid, uuid, jsonb), public.fin_link_save_bank(uuid, text, date, jsonb, text), public.fin_link_save_bills(uuid, text, jsonb, integer, text),
  private.tg_fin_link_money(), private.tg_fin_link_money_gone(), private.fin_link_bill_parts(uuid, integer), private.fin_link_unbilled(uuid, uuid[], private.fin_link_part[], text[]), private.fin_accounts_open(uuid), private.fin_cash_day(uuid), private.fin_link_lacks(private.fin_links), private.fin_kept_from(uuid);
drop type private.fin_link_part;
drop type private.fin_link_delivery;
drop table private.fin_link_bills;
alter table private.fin_bank_balances drop column from_link;
alter table private.fin_bank_accounts drop column link_id, drop column external_id, drop column from_link, drop column gone_at, drop column not_there_at;
alter table private.fin_links drop column bills_from, drop column bills_read_at, drop column bills_problem, drop column bills_skipped, drop column bills_back_at, drop column bills_back, drop column bank_read_at, drop column bank_problem;
