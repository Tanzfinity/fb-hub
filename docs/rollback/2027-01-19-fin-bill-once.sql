-- Undo supabase/migrations/20270119100050_fin_bill_once.sql. Run the rollbacks of what comes after it first.
-- Until 20270119100040 is undone too, a delivery and its joined bill are both counted: undo the two together.
CREATE OR REPLACE FUNCTION private.fin_cost_rows(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(line text, area text, pence bigint, source text, one_off_pence bigint, credit_pence bigint, bills integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with listed as (select coalesce(p_month >= (select s.assets_from from private.fin_settings s where s.organisation_id = p_org), false) as yes),
  parts as (
    select b.line, b.area, case when b.is_credit then -s.pence else s.pence end as pence, 'bills' as kind, b.one_off, b.is_credit
    from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
    where b.organisation_id = p_org and b.location_id is not distinct from p_location and b.voided_at is null and not b.is_capital
      and p_month between b.from_month and b.to_month and s.month = p_month
    union all
    select c.line, c.area, c.net_pence, 'regular', false, false
    from private.fin_regular_costs c
    where c.organisation_id = p_org and c.location_id is not distinct from p_location
      and c.from_month <= p_month and (c.to_month is null or c.to_month >= p_month)
  ),
  every as (
    select x.* from parts x cross join listed l where not (l.yes and x.line in ('depreciation', 'amortisation'))
    union all
    select r.line, 'shared', r.pence, 'assets', false, false from listed l cross join lateral private.fin_asset_rows(p_org, p_location, p_month) r where l.yes
  )
  select x.line, x.area, sum(x.pence)::bigint, case when count(distinct x.kind) = 2 then 'bills_and_regular' else min(x.kind) end,
         sum(x.pence) filter (where x.one_off)::bigint, coalesce(sum(x.pence) filter (where x.is_credit), 0)::bigint,
         count(*) filter (where not x.is_credit)::integer
  from every x
  group by x.line, x.area;
$function$
;

CREATE OR REPLACE FUNCTION private.fin_credit_left(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(line text, pence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  m0 constant date := date_trunc('month', p_month)::date;
  v_line text; x record; v_owed bigint[]; v_left bigint; v_took bigint;
begin
  for v_line in select distinct b.line from private.fin_bills b where b.organisation_id = p_org and b.location_id = p_location and b.is_credit and b.voided_at is null and not b.is_capital
                  and b.area = 'food_drink' and b.line like 'stock\_%' and m0 between b.from_month and b.to_month loop
    v_owed := array[0, 0, 0, 0]; v_left := 0;
    for x in
      with c as (
        select s.month, sum(s.pence)::bigint as pence from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
        where b.organisation_id = p_org and b.location_id = p_location and b.is_credit and b.voided_at is null and not b.is_capital and b.area = 'food_drink' and b.line = v_line and s.month <= m0 group by s.month
      ), g as (
        select date_trunc('month', m.occurred_at at time zone 'Europe/London')::date as month, round(sum(-m.quantity_change * m.unit_cost_exact))::bigint as pence
        from public.st_movements m join public.st_items i on i.id = m.item_id
        where m.organisation_id = p_org and m.location_id = p_location and m.reason = 'supplier_return' and m.occurred_at < (m0 + interval '1 month')::date::timestamp at time zone 'Europe/London'
          and private.fin_stock_line(private.st_category_at(i.id, i.category, m.occurred_at)) = v_line and private.module_enabled(p_org, 'stock') group by 1
      ), k as (
        select m.month, coalesce((m.stock #>> array['lines', v_line, 'back_pence'])::bigint, 0) as pence from private.fin_latest_months(p_org) m
        where m.location_id = p_location and m.status = 'locked' and m.stock is not null and m.month < m0
      )
      select d.month, coalesce(k.pence, g.pence, 0) as back, coalesce(c.pence, 0) as credit
      from (select n::date as month from generate_series((select min(u.month) from (select c.month from c union all select g.month from g) u), m0, interval '1 month') n) d
      left join c on c.month = d.month left join g on g.month = d.month left join k on k.month = d.month order by d.month
    loop
      v_owed := v_owed[2:4] || x.back; v_left := x.credit;
      for i in 1..4 loop
        v_took := least(v_owed[i], v_left); v_owed[i] := v_owed[i] - v_took; v_left := v_left - v_took;
      end loop;
    end loop;
    line := v_line; pence := v_left; return next;
  end loop;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.fin_stock_used(p_org uuid, p_location uuid, p_month date, p_owner text)
 RETURNS TABLE(line text, start_pence bigint, start_state text, start_on date, start_alone boolean, bought_pence bigint, returned_pence bigint, moved_pence bigint, end_pence bigint, end_state text, end_on date, end_alone boolean, used_pence bigint, status text, source text, costs_missing boolean, below boolean, added_pence bigint, items_added boolean, back_pence bigint, end_opened_pence bigint, by_counts boolean, no_cost jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_stock constant boolean := private.module_enabled(p_org, 'stock');
  v_kept jsonb; v_moves jsonb; v_credits jsonb;
  v_line text;
  s record; e record; q record; b record; v_any boolean; v_ends boolean; v_added bigint; v_opened bigint; v_became bigint; v_credit bigint; v_bought bigint; v_used bigint;
begin
  -- the end of a month that is closed is the start of this one
  select m.stock into v_kept from private.fin_latest_months(p_org) m where m.location_id = p_location and m.month = (m0 - interval '1 month')::date and m.status = 'locked';
  if v_stock then
    with c as materialized (
      -- each item with the category it had, from one change to the next
      select h.item_id as id, h.category, coalesce(lag(h.until) over (partition by h.item_id order by h.until), '-infinity') as since, h.until
      from private.st_item_categories h join public.st_items i on i.id = h.item_id where i.organisation_id = p_org and i.location_id = p_location
      union all
      select i.id, i.category, coalesce((select max(h.until) from private.st_item_categories h where h.item_id = i.id), '-infinity'), 'infinity'
      from public.st_items i where i.organisation_id = p_org and i.location_id = p_location
    ), g as materialized (   -- or the lines would be asked for every movement after all
      select c.category, m.kind, m.reason, sum(m.quantity_change * m.unit_cost_exact) as pence, bool_or(m.unit_cost_exact = 0) as no_cost, count(*) as n
      from public.st_movements m join c on c.id = m.item_id and m.occurred_at >= c.since and m.occurred_at < c.until
      where m.organisation_id = p_org and m.location_id = p_location and (m.kind <> 'opening' or m.quantity_change <> 0)
        and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < m1::timestamp at time zone 'Europe/London'
      group by c.category, m.kind, m.reason
    ), k as (
      select private.fin_stock_line(g.category) as line, g.pence, g.no_cost, g.n,
        case when g.kind = 'delivery' then 'bought' when g.kind = 'opening' then 'added' when g.reason = 'transfer' then 'moved' else 'returned' end as what
      from g where private.st_is_bought(g.kind, g.reason) or g.kind = 'opening'
    )
    select jsonb_object_agg(x.line, to_jsonb(x)) into v_moves from (
      select k.line, round(sum(k.pence) filter (where k.what = 'bought')) as bought, round(-sum(k.pence) filter (where k.what = 'returned')) as back,
        round(sum(k.pence) filter (where k.what = 'moved')) as moved, round(sum(k.pence) filter (where k.what = 'added')) as opened,
        array_agg(distinct k.what) filter (where k.no_cost) as no_cost, sum(k.n) filter (where k.what = 'bought') as deliveries, sum(k.n) filter (where k.what in ('returned', 'moved')) as moves
      from k group by k.line) x;
  end if;
  select jsonb_object_agg(c.line, c.pence) into v_credits from private.fin_credit_left(p_org, p_location, m0) c;
  foreach v_line in array array['stock_food', 'stock_drink', 'stock_other'] loop
    line := v_line;
    select * into s from private.fin_stock_ends(p_org, p_location, v_line, m0 - 1);
    select * into e from private.fin_stock_ends(p_org, p_location, v_line, m1 - 1);
    start_pence := s.pence; start_state := s.state; start_on := s.counted_on; start_alone := s.signed_alone; v_opened := s.opened_pence;
    end_pence := e.pence; end_state := e.state; end_on := e.counted_on; end_alone := e.signed_alone;
    if v_kept #>> array['lines', v_line, 'end_state'] in ('counted', 'typed') then
      start_pence := (v_kept #>> array['lines', v_line, 'end_pence'])::bigint; start_state := v_kept #>> array['lines', v_line, 'end_state'];
      start_on := (v_kept #>> array['lines', v_line, 'end_on'])::date; start_alone := coalesce((v_kept #>> array['lines', v_line, 'end_alone'])::boolean, false);
      v_opened := coalesce((v_kept #>> array['lines', v_line, 'end_opened_pence'])::bigint, 0);
    end if;
    select coalesce(x.bought, 0) as bought, coalesce(x.back, 0) as back, coalesce(x.moved, 0) as moved, coalesce(x.opened, 0) as opened, coalesce(x.deliveries, 0) as deliveries, coalesce(x.moves, 0) as moves,
           array(select u.k from unnest(array['bought', 'returned', 'moved', 'added']) with ordinality u(k, n) where u.k = any (x.no_cost) order by u.n) as no_cost
      into q
    from jsonb_to_record(coalesce(v_moves -> v_line, '{}')) x(bought bigint, back bigint, moved bigint, opened bigint, deliveries bigint, moves bigint, no_cost text[]);
    -- an item that changed its category took what there was of it along
    select coalesce(round(sum(x.pence * case when x.now_line = v_line then 1 else -1 end)), 0)::bigint into v_became
    from (select private.fin_stock_line(h.category) as was_line, private.fin_stock_line(private.st_category_at(i.id, i.category, h.until)) as now_line,
            (select m.quantity_after * m.unit_cost_exact from public.st_movements m where m.item_id = i.id and m.occurred_at <= h.until order by m.occurred_at desc, m.recorded_at desc limit 1) as pence
          from private.st_item_categories h join public.st_items i on i.id = h.item_id
          where v_stock and i.organisation_id = p_org and i.location_id = p_location and h.until >= m0::timestamp at time zone 'Europe/London' and h.until < m1::timestamp at time zone 'Europe/London') x
    where x.was_line <> x.now_line and v_line in (x.was_line, x.now_line);
    select coalesce(sum(k.pence - k.credit_pence), 0)::bigint as bought, min(k.source) as source, count(*) as n into b
    from private.fin_cost_rows(p_org, p_location, m0) k where k.line = v_line and k.area = 'food_drink';
    v_credit := coalesce((v_credits ->> v_line)::bigint, 0);
    -- what was added between midnight and a count is in the count, so it belongs to the month before
    v_added := q.opened - v_opened + e.opened_pence; end_opened_pence := e.opened_pence;
    back_pence := q.back; returned_pence := q.back + v_credit;
    if p_owner = 'stock' then
      bought_pence := q.bought; no_cost := to_jsonb(q.no_cost); v_any := q.deliveries + q.moves > 0 or b.n > 0; source := 'stock';
    else
      -- the bill says what these cost
      bought_pence := b.bought; no_cost := to_jsonb(array_remove(array_remove(q.no_cost, 'bought'), 'added')); v_any := b.n > 0 or q.moves > 0; source := coalesce(b.source, 'bills');
    end if;
    costs_missing := no_cost <> '[]'; items_added := v_added <> 0 or 'added' = any (q.no_cost);
    v_bought := bought_pence - returned_pence + q.moved;
    v_ends := start_state in ('counted', 'typed') and end_state in ('counted', 'typed');
    v_used := start_pence + case when p_owner = 'stock' then v_added else 0 end + v_bought + v_became - end_pence;
    below := v_ends and v_used < 0; by_counts := false; used_pence := null;
    if v_ends and v_used >= 0 and not costs_missing and (v_any or start_pence <> 0 or end_pence <> 0) then
      by_counts := true;
      status := case when items_added then 'estimate' else 'ok' end; source := source || case when items_added then '_added' else '_counted' end;
    elsif not v_any and coalesce(start_pence, 0) = 0 and coalesce(end_pence, 0) = 0 then
      status := 'none';
    elsif bought_pence = 0 and no_cost ? 'bought' then
      status := 'missing';
    elsif v_bought > 0 then
      status := 'estimate'; used_pence := v_bought;
    elsif v_ends and v_used > 0 then
      by_counts := true; status := 'estimate';
    else
      -- held, moved or sent back, and nothing that says how much was used: never £0 and never minus
      status := 'not_known';
    end if;
    if by_counts then used_pence := v_used; end if;
    if status = 'estimate' and costs_missing then source := case when p_owner = 'stock' then 'stock' else 'bills' end || '_some_costs_missing'; end if;
    moved_pence := q.moved + case when by_counts then v_became else 0 end;
    added_pence := case when by_counts and p_owner = 'stock' then v_added else 0 end;
    return next;
  end loop;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.fin_module_rows(p_org uuid, p_location uuid, p_month date, p_figure text)
 RETURNS SETOF private.fin_row
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  t0 constant timestamptz := date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London';
  t1 constant timestamptz := (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London';
begin
  if p_figure = 'stock' then
    return query select p_location, p_month, 'food_drink'::text, u.line, u.used_pence, u.status, u.source
                 from private.fin_stock_used(p_org, p_location, p_month, 'stock') u where u.status <> 'none';
  elsif p_figure = 'cleaning' then
    return query
    -- nothing here is sold, so it is what was bought, less what went back, and what was moved
    select p_location, p_month, 'shared'::text, 'cleaning'::text, case when round(d.bought) <> 0 or not d.no_cost then round(d.pence)::bigint end,
           case when round(d.bought) = 0 and d.no_cost then 'missing' else 'estimate' end,
           case when d.no_cost and round(d.bought) <> 0 then 'stock_some_costs_missing' else 'stock' end
    from (with g as materialized (
            select m.kind, m.reason, sum(m.quantity_change * m.unit_cost_exact) as pence, bool_or(m.unit_cost_exact = 0) as no_cost
            from public.st_movements m join public.st_items i on i.id = m.item_id
            where m.organisation_id = p_org and m.location_id = p_location and m.occurred_at >= t0 and m.occurred_at < t1 and i.category = 'cleaning' group by m.kind, m.reason)
          select sum(g.pence) as pence, coalesce(sum(g.pence) filter (where g.kind = 'delivery'), 0) as bought, coalesce(bool_or(g.no_cost and g.kind = 'delivery'), false) as no_cost
          from g where private.st_is_bought(g.kind, g.reason)
          having count(*) > 0) d;
  elsif p_figure = 'repairs' then
    -- each cost is stored on the job and again on its note, so only the job's own row counts
    return query
    select p_location, p_month, 'shared'::text, 'repairs'::text, sum(c.cost_pence)::bigint, 'estimate'::text, 'maintenance'::text
    from public.mt_job_costs c join public.mt_jobs j on j.id = c.job_id
    where c.organisation_id = p_org and j.location_id = p_location and c.note_id is null and j.status = 'fixed'
      and j.fixed_at >= t0 and j.fixed_at < t1
    having count(*) > 0;
  end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.fin_cash_moves(p_org uuid, p_company uuid)
 RETURNS SETOF private.fin_cash_move
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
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
    select f.paid_on, f.paid_on, 'events', i.number, case when f.refund then -f.amount_pence else f.amount_pence end::bigint, null::bigint, 'known', 'event_payment', i.id, null::text, 'ahead', private.fin_event_expected_on(v.status, (v.starts_at at time zone 'Europe/London')::date, t)
    from public.ev_invoice_payments f join public.ev_invoices i on i.id = f.invoice_id join public.ev_events v on v.id = i.event_id
    where f.organisation_id = p_org and f.reversed_at is null and f.method <> 'moved' and (f.refund or f.method <> 'cash') and f.paid_on >= v_open and i.location_id = any (v_places);
    v_moves := v_moves || array(
    with m as materialized (select q.*, v.status, private.fin_event_expected_on(v.status, (v.starts_at at time zone 'Europe/London')::date, t) as event_day from private.ev_invoice_money(p_org, null, null, null) q join public.ev_events v on v.id = q.event_id where q.location_id = any (v_places)),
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
$function$
;

CREATE OR REPLACE FUNCTION private.fin_stock_month(p_org uuid, p_location uuid, p_month date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
  with m as (select date_trunc('month', p_month)::date as m0),
  s as (select o.owner, o.connected, coalesce((select bool_or(r.source ~ '^bills|^regular') from private.fin_rows_of(p_org, p_location, m.m0) r where r.line like 'stock\_%'), false) as billed
        from m cross join lateral private.fin_source(p_org, p_location, 'stock', m.m0) o),
  w as (
    select private.fin_stock_line(g.category) as line, coalesce(round(sum(g.pence) filter (where private.st_is_waste(g.kind, g.reason))), 0)::bigint as waste,
           coalesce(round(sum(g.pence) filter (where not private.st_is_waste(g.kind, g.reason))), 0)::bigint as given
    from (select i.category, x.kind, x.reason, sum(-x.quantity_change * x.unit_cost_exact) as pence from m join public.st_movements x on x.organisation_id = p_org and x.location_id = p_location and x.kind = 'waste'
      and x.occurred_at >= m.m0::timestamp at time zone 'Europe/London' and x.occurred_at < (m.m0 + interval '1 month')::date::timestamp at time zone 'Europe/London'
    join public.st_items i on i.id = x.item_id where private.module_enabled(p_org, 'stock') group by i.category, x.kind, x.reason) g group by 1
  )
  select jsonb_build_object(
    'owner', case when s.billed then 'bills' else s.owner end, 'counts', private.module_enabled(p_org, 'stock'), 'types', not (s.owner = 'stock' and s.connected), 'window_days', (private.fin_close_settings_of(p_org, p_location)).count_window_days,
    'lines', (select jsonb_object_agg(u.line, to_jsonb(u) - 'line' || jsonb_build_object('waste_pence', coalesce(w.waste, 0), 'given_pence', coalesce(w.given, 0)))
              from private.fin_stock_used(p_org, p_location, m.m0, case when s.billed or s.owner <> 'stock' then 'bills' else 'stock' end) u left join w on w.line = u.line),
    'split', private.fin_food_of_month(p_org, p_location, m.m0, (select sum(r.amount_pence)::bigint from private.fin_rows_of(p_org, p_location, m.m0) r where r.line = 'sales_food_drink')))
  from m cross join s;
$function$
;

CREATE OR REPLACE FUNCTION private.fin_bill_checked(b private.fin_bills)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'lines', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('quantities', jsonb_build_array(c.ordered::text, c.arrived::text, c.billed::text), 'prices', jsonb_build_array(c.ordered_price::text, c.billed_price::text),
                'claims', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'part', a.part, 'pence', a.pence, 'asked_on', a.asked_on, 'joined', a.credit_bill_id, 'dropped', a.dropped_reason, 'dropped_in', a.dropped_in)), '[]')
                           from private.fin_credits_asked a where a.line_id = c.line_id)) order by c.occurred_at, c.name, c.line_id), '[]')
              from private.fin_bill_checks(b.id) c),
    'deliveries', (select coalesce(jsonb_agg(jsonb_build_object('batch_id', k.batch_id, 'at', m.at, 'reference', m.reference, 'ordered_on', o.ordered_on) order by m.at, k.batch_id), '[]')
                   from private.fin_bill_links k
                   cross join lateral (select min(x.occurred_at) as at, min(x.reference) as reference from public.st_movements x where x.batch_id = k.batch_id and x.organisation_id = b.organisation_id) m
                   left join public.st_order_deliveries y on y.batch_id = k.batch_id and y.organisation_id = b.organisation_id left join public.st_orders o on o.id = y.order_id
                   where k.bill_id = b.id and k.kind = 'delivery'),
    'repair', (select jsonb_build_object('job_id', j.id, 'title', j.title, 'estimate_pence', (select sum(c.cost_pence) from public.mt_job_costs c where c.job_id = j.id and c.note_id is null), 'counts_in', k.counts_in, 'fixed_at', j.fixed_at)
               from private.fin_bill_links k join public.mt_jobs j on j.id = k.job_id where k.bill_id = b.id and k.kind = 'repair' limit 1),
    -- a credit note: the credits that it closes
    'closes', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'pence', a.pence, 'bill_id', a.bill_id, 'item', i.name) order by a.asked_on, a.id), '[]')
               from private.fin_credits_asked a join private.fin_bill_lines l on l.id = a.line_id join public.st_items i on i.id = l.item_id where a.credit_bill_id = b.id));
$function$
;

CREATE OR REPLACE FUNCTION public.fin_save_bill(p_org uuid, p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  o private.fin_bills;
  n private.fin_bills;
  v_keys constant text[] := array['id', 'seen', 'location_id', 'company_id', 'supplier_id', 'supplier_name', 'reference', 'bill_date', 'due_date',
    'from_month', 'to_month', 'line', 'area', 'net_pence', 'vat_pence', 'is_credit', 'is_capital', 'one_off', 'one_off_reason', 'note', 'people', 'photo_id', 'pages', 'same_ok', 'deliveries', 'repair', 'closes'];
  v_joined text;
  ph private.fin_bill_photos;
  v_same private.fin_bills;
  v_new text[] := '{}';
begin
  -- Before anything is said about the content: the module, the permission and two-step sign-in.
  if not coalesce(private.fin_can(p_org, 'finance.bills'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p) k where k <> all (v_keys)) then
    raise exception 'This bill is not valid.' using errcode = '22023';
  end if;
  n := jsonb_populate_record(null::private.fin_bills, p - array['photo_id', 'pages', 'same_ok', 'deliveries', 'repair', 'closes']);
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
  if p ->> 'photo_id' is not null then
    if o.id is not null then raise exception 'This bill is not valid.' using errcode = '22023'; end if;
    ph := private.require_fin_photo(p_org, private.try_uuid(p ->> 'photo_id'));
    if ph.status = 'typed_in' then
      select * into v_same from private.fin_bills b where b.id = ph.bill_id;
      if not private.fin_sees_bill(v_same) then raise exception 'This photo was typed in already.' using errcode = '22023'; end if;
      raise exception 'This photo was typed in already: %.', private.fin_bill_name(v_same) using errcode = '22023';
    end if;
    if ph.status <> 'waiting' then raise exception 'This photo was put aside. Put it back on the list first.' using errcode = '22023'; end if;
  end if;
  if p ? 'pages' then v_new := private.fin_new_pages(p_org, p -> 'pages'); end if;
  n.pages := coalesce(o.pages, '{}') || coalesce(ph.pages, '{}') || v_new;
  if cardinality(n.pages) > 20 then raise exception 'A bill can have 20 pages at most.' using errcode = '22023'; end if;
  -- joined to its delivery or repair, it replaces what the module counts, so it is not refused beside it
  v_joined := (select k.kind from private.fin_bill_links k where k.bill_id = o.id and k.live limit 1);
  if v_joined is not null and (n.is_credit or n.is_capital or n.location_id is distinct from o.location_id or private.fin_same_words(n.supplier_name) <> private.fin_same_words(o.supplier_name)) then
    raise exception 'This bill is joined to a %. Take it off first, then change the supplier, the property or the kind of bill.', case v_joined when 'repair' then 'repair' else 'delivery' end using errcode = '22023';
  end if;
  if v_joined is not null then n.supplier_id := o.supplier_id; end if;
  if n.net_pence < (select sum(l.net_pence) from private.fin_bill_lines l where l.bill_id = o.id and l.live) then
    raise exception 'The lines beside the delivery come to more than this. Change the lines first.' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'deliveries') = 'array' and p -> 'deliveries' <> '[]' then v_joined := 'delivery'; elsif p ->> 'repair' is not null then v_joined := 'repair'; end if;
  perform private.fin_check_cost(p_org, n.location_id, n.line, n.area, not n.is_capital and not coalesce(private.fin_line_figure(n.line) = 'repairs' and v_joined = 'repair' or private.fin_line_figure(n.line) in ('stock', 'cleaning') and v_joined = 'delivery', false),
    n.is_credit, n.from_month, n.to_month);
  -- one supplier has this name: then it is that one
  if n.supplier_id is null then
    select case when count(*) = 1 then min(x.id::text)::uuid end into n.supplier_id from public.suppliers x where x.organisation_id = p_org and private.fin_same_words(x.name) = private.fin_same_words(n.supplier_name);
  end if;
  if n.supplier_id is not null then
    select coalesce(n.supplier_name, s.name) into n.supplier_name from public.suppliers s where s.id = n.supplier_id and s.organisation_id = p_org;
    if not found then raise exception 'That supplier was not found.' using errcode = '22023'; end if;
  end if;
  perform private.fin_ensure_company(p_org);
  n.company_id := coalesce(n.company_id, private.fin_company_of(p_org, n.location_id));
  if n.company_id is null then raise exception 'Choose which company this bill belongs to.' using errcode = '22023'; end if;
  if not n.is_capital then perform private.fin_check_open(p_org, n.location_id, n.from_month, n.to_month); end if;
  -- The same bill twice, whatever the spaces and capitals. Only a bill that this person can see is named.
  if n.reference is not null then
    select * into v_same from private.fin_bills b
    where b.organisation_id = p_org and b.voided_at is null and b.id is distinct from o.id and b.is_credit = n.is_credit
      and private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name) and private.fin_same_words(b.reference) = private.fin_same_words(n.reference)
      and private.fin_sees_bill(b)
    order by b.created_at limit 1;
    if found then raise exception 'This bill is already entered: %.', private.fin_bill_name(v_same) using errcode = '22023'; end if;
  end if;
  -- The same supplier, day and amount, and one of the two has no reference to tell them apart: the person is asked.
  if not coalesce((p ->> 'same_ok')::boolean, false)
     and (o.id is null or (o.bill_date, o.net_pence + o.vat_pence, private.fin_same_words(o.supplier_name), o.reference) is distinct from
                          (n.bill_date, n.net_pence + n.vat_pence, private.fin_same_words(n.supplier_name), n.reference)) then
    select * into v_same from private.fin_bills b
    where b.organisation_id = p_org and b.voided_at is null and b.id is distinct from o.id and b.is_credit = n.is_credit and b.bill_date = n.bill_date
      and b.net_pence + b.vat_pence = n.net_pence + n.vat_pence and (b.reference is null or n.reference is null)
      and private.fin_same_words(b.supplier_name) = private.fin_same_words(n.supplier_name) and private.fin_sees_bill(b)
    order by b.created_at limit 1;
    if found then
      raise exception 'A bill with the same date and amount is already entered: %. Is this another one?', private.fin_bill_name(v_same) using errcode = '22023', detail = 'same_bill';
    end if;
  end if;

  if o.id is null then
    insert into private.fin_bills (organisation_id, location_id, company_id, supplier_id, supplier_name, reference, bill_date, due_date,
      from_month, to_month, line, area, net_pence, vat_pence, is_credit, is_capital, one_off, one_off_reason, note, people, pages, created_by)
    values (p_org, n.location_id, n.company_id, n.supplier_id, n.supplier_name, n.reference, n.bill_date, n.due_date,
      n.from_month, n.to_month, n.line, n.area, n.net_pence, n.vat_pence, n.is_credit, n.is_capital, n.one_off, n.one_off_reason,
      n.note, n.people, n.pages, (select auth.uid()))
    returning id into n.id;
  else
    update private.fin_bills b set location_id = n.location_id, company_id = n.company_id, supplier_id = n.supplier_id,
      supplier_name = n.supplier_name, reference = n.reference, bill_date = n.bill_date, due_date = n.due_date,
      from_month = n.from_month, to_month = n.to_month, line = n.line, area = n.area, net_pence = n.net_pence, vat_pence = n.vat_pence,
      is_credit = n.is_credit, is_capital = n.is_capital, one_off = n.one_off, one_off_reason = n.one_off_reason,
      note = n.note, people = n.people, pages = n.pages, updated_at = clock_timestamp()
    where b.id = o.id;
    perform private.fin_mark_stale(p_org, o.location_id is null, o.location_id, o.from_month, o.to_month);
  end if;
  if ph.id is not null then
    update private.fin_bill_photos x set status = 'typed_in', bill_id = n.id, location_id = n.location_id, supplier_id = coalesce(n.supplier_id, x.supplier_id) where x.id = ph.id;
  end if;
  if cardinality(v_new) > 0 then
    insert into private.fin_bill_photos (organisation_id, location_id, supplier_id, pages, client_id, status, bill_id, sent_by)
    values (p_org, n.location_id, n.supplier_id, v_new, gen_random_uuid(), 'typed_in', n.id, (select auth.uid()));
  end if;
  if p ? 'deliveries' or p ? 'repair' then
    select * into n from private.fin_bills b where b.id = n.id;
    perform private.fin_put_check(n, case when p ? 'deliveries' then jsonb_build_object('deliveries', p -> 'deliveries') else jsonb_build_object('repair', p -> 'repair') end);
  end if;
  if p ? 'closes' then
    select * into n from private.fin_bills b where b.id = n.id;
    perform private.fin_put_credits(n, p -> 'closes');
  elsif exists (select 1 from private.fin_credits_asked a where a.credit_bill_id = o.id) and
        (not n.is_credit or n.location_id is distinct from o.location_id or n.net_pence < (select sum(a.pence) from private.fin_credits_asked a where a.credit_bill_id = o.id)) then
    raise exception 'This credit note closes credits that were asked for. Take them off first.' using errcode = '22023';
  end if;
  -- a cost of the whole business can cover any property
  perform private.fin_mark_stale(p_org, n.location_id is null, n.location_id, n.from_month, n.to_month);
  perform private.fin_audit(p_org, case when o.id is null then 'insert' else 'update' end, 'fin_bills', n.id,
    array(select k from jsonb_object_keys(p) k where k not in ('id', 'seen', 'same_ok') order by k));
  return n.id;
exception
  when check_violation or not_null_violation or foreign_key_violation or data_exception then
    -- our own messages come through as they are
    if sqlstate = '22023' then raise; end if;
    raise exception 'Check the bill: supplier, dates, up to 36 months, an amount above £0, and a reason if it is a one-off. A number of people is for wages only.' using errcode = '22023';
end;
$function$
;


drop function private.fin_delivered(uuid, uuid, date), private.fin_billed_more(uuid, uuid, date), private.fin_joined(uuid, uuid, date), private.fin_credit_never(private.fin_bills), private.fin_counted_lines(uuid, uuid, uuid[]);
