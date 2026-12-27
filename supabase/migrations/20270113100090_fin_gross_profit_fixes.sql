-- Taventra Hub · Finance Part 3 (9): what an independent review of the stock used and the gross profit found (27/12/2026).
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, tasks 6 and 7.
--  * Gross profit follows Profit and loss: the business's own accounts answer for its properties. Its rows and how they came about are read in one statement, and a closed month keeps both from one.
--  * Goods sent back come off in the month they went back, whatever says what was bought. A credit note first settles what went back in its month and the three before, oldest first; only the rest comes off too.
--  * An item added in Stock without a delivery is used stock too where Stock says what was bought; beside bills it is in the bill. The month is an estimate both times.
--  * Goods moved in or sent back without a cost make an estimate that says which. Nothing bought, and goods held, moved or sent back: the line is "not_known", which is no £0 and no minus; the totals leave it out and are estimates.
--  * A count belongs to the day it was made, and is whole when everything that was there then was counted.
--  * An item's earlier categories are kept from now on (and read back from the audit log), so what it was worth stays with the category it had.
--  * A month closed before stock was counted is compared the way it was worked out then: only another amount is a change.
-- Tests: supabase/tests/fin_gross_profit_fixes_test.sql, fin_stock_used_test.sql

create table private.st_item_categories (
  item_id uuid not null references public.st_items (id) on delete cascade,
  until timestamptz not null,
  category text not null,   -- what it was until then
  primary key (item_id, until)
);
alter table private.st_item_categories enable row level security;
revoke all on private.st_item_categories from public, anon, authenticated;

insert into private.st_item_categories (item_id, until, category)
select a.entity_id, a.occurred_at, max(a.changes #>> '{category,old}') from public.audit_logs a join public.st_items i on i.id = a.entity_id
where a.entity_type = 'st_items' and a.action = 'update' and a.changes #>> '{category,old}' is not null group by a.entity_id, a.occurred_at;

create function private.st_keep_category()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.st_item_categories (item_id, until, category) values (new.id, now(), old.category) on conflict do nothing;
  return null;
end;
$$;
create trigger st_items_category after update of category on public.st_items for each row when (old.category is distinct from new.category) execute function private.st_keep_category();

-- The category that an item had at a moment. p_now: the one it has.
create function private.st_category_at(p_item uuid, p_now text, p_at timestamptz)
returns text
language sql stable as $$
  select coalesce((select h.category from private.st_item_categories h where h.item_id = p_item and h.until > p_at order by h.until limit 1), p_now);
$$;

create index st_movements_returns_idx on public.st_movements (location_id, occurred_at) where reason = 'supplier_return';

alter table private.fin_month_rows drop constraint fin_month_rows_amount_check, drop constraint fin_month_rows_status_check,
  add constraint fin_month_rows_status_check check (status in ('ok', 'missing', 'not_connected', 'choose_source', 'estimate', 'held_by_business', 'not_known')),
  add constraint fin_month_rows_amount_check check ((amount_pence is null) = (status in ('missing', 'not_connected', 'choose_source', 'held_by_business', 'not_known')));

-- What is left of the credit notes of a month after they settled the goods sent back: those of the month and of the three before, oldest first. Goods sent back in a closed month are what it kept.
create function private.fin_credit_left(p_org uuid, p_location uuid, p_month date)
returns table (line text, pence bigint)
language plpgsql stable security definer set search_path = '' as $$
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
$$;

drop function private.fin_stock_ends(uuid, uuid, text, date);
drop function private.fin_stock_used(uuid, uuid, date, text);

-- What the stock of a line was worth at the end of a day.
-- state: counted, typed; and without an amount: not_over (the day), no_count, not_typed (no Stock here), not_signed, left_out (an item), no_cost (of an item).
-- opened_pence: what of it was added without a delivery after that day, before the count.
create function private.fin_stock_ends(p_org uuid, p_location uuid, p_line text, p_on date)
returns table (pence bigint, state text, counted_on date, signed_alone boolean, opened_pence bigint)
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  t constant timestamptz := (p_on + 1)::timestamp at time zone 'Europe/London';
  v_days constant integer := (private.fin_close_settings_of(p_org, p_location)).count_window_days;
  v_stock constant boolean := private.module_enabled(p_org, 'stock');
begin
  state := case when v_stock then 'no_count' else 'not_typed' end; signed_alone := false; opened_pence := 0;
  if t > now() then state := 'not_over'; return next; return; end if;
  if v_stock then
    with cats as (
      -- a category is asked for when it had an item that day; one that began in the days after it only when it was counted
      select g.category, min(i.created_at) <= t as asked from public.st_items i cross join lateral (select private.st_category_at(i.id, i.category, t) as category) g
      where i.organisation_id = p_org and i.location_id = p_location and private.fin_stock_line(g.category) = p_line
        and i.created_at < t + make_interval(days => v_days + 1) and (i.archived_at is null or i.archived_at > t)
      group by g.category
    ), takes as (
      -- of the counts in time, a whole and signed one first, then the nearest
      select c.category, c.asked, k.*, case when k.id is null then 'no_count' when k.left_out then 'left_out' when k.status = 'submitted' then 'not_signed' else 'counted' end as says
      from cats c left join lateral (
        select s.id, s.status, s.submitted_at, s.approved_by is not null and s.approved_by = s.submitted_by as alone, (w.at at time zone 'Europe/London')::date as day,
          -- by the time of counting: what was added before the count was handed in could not be counted
          exists (select 1 from public.st_items i where i.location_id = p_location and private.st_category_at(i.id, i.category, w.at) = c.category and i.created_at <= w.at and (i.archived_at is null or i.archived_at > w.at)
                    and not exists (select 1 from public.st_stocktake_counts n where n.stocktake_id = s.id and n.item_id = i.id)) as left_out, w.at
        from public.st_stocktakes s
        cross join lateral (select coalesce(max(least(n.counted_at, n.received_at)), s.submitted_at) as at from public.st_stocktake_counts n join public.st_items i on i.id = n.item_id
                            where n.stocktake_id = s.id and private.st_category_at(i.id, i.category, t) = c.category) w
        where s.organisation_id = p_org and s.location_id = p_location and s.status in ('submitted', 'approved') and (s.category is null or s.category = c.category)
          -- the day that it was made counts, however late it was handed in
          and s.submitted_at >= t - make_interval(days => v_days + 1) and s.started_at < t + make_interval(days => v_days + 1)
          and (w.at at time zone 'Europe/London')::date between p_on - v_days and p_on + v_days) k on true
      order by k.left_out or k.status = 'submitted', abs(extract(epoch from k.at - t)), k.submitted_at desc
    ), one as (
      select distinct on (x.category) x.* from (select y.*, row_number() over () as n from takes y) x where x.asked or x.says <> 'no_count' order by x.category, x.n
    ), held as (
      -- counted, and what moved since or before: midnight is what we want to know
      select coalesce((select sum(m.quantity_change * m.unit_cost_exact) from public.st_movements m where m.item_id = n.item_id and m.kind = 'opening' and m.occurred_at > t and m.occurred_at <= n.at), 0) as opened,
             n.quantity + coalesce((select sum(case when m.occurred_at > n.at then m.quantity_change else -m.quantity_change end) from public.st_movements m
                 where m.item_id = n.item_id and (m.occurred_at > n.at and m.occurred_at <= t or m.occurred_at > t and m.occurred_at <= n.at)
                   and (m.kind in ('delivery', 'waste') or (m.kind = 'adjustment' and m.reason is distinct from 'correction'))), 0) as quantity,
             coalesce((select m.unit_cost_exact from public.st_movements m where m.stocktake_id = o.id and m.item_id = n.item_id and m.kind = 'count' limit 1), 0) as cost
      from one o cross join lateral (
        select distinct on (c.item_id) c.item_id, c.quantity, least(c.counted_at, c.received_at) as at from public.st_stocktake_counts c
        join public.st_items i on i.id = c.item_id and private.st_category_at(i.id, i.category, t) = o.category where c.stocktake_id = o.id order by c.item_id, c.counted_at desc, c.received_at desc) n
      union all
      -- added after the count and before midnight: what Stock has of it
      select 0, coalesce(sum(m.quantity_change), 0), coalesce((array_agg(m.unit_cost_exact order by m.occurred_at desc))[1], 0)
      from one o join public.st_items i on i.location_id = p_location and private.st_category_at(i.id, i.category, t) = o.category and i.created_at > o.at and i.created_at <= t
        and not exists (select 1 from public.st_stocktake_counts c where c.stocktake_id = o.id and c.item_id = i.id)
      join public.st_movements m on m.item_id = i.id and m.occurred_at <= t group by i.id
    )
    select case when s.n = 0 then 'no_count' when s.bad is not null then s.bad when h.no_cost then 'no_cost' else 'counted' end, case when s.bad is null and s.n > 0 and not h.no_cost then h.pence end, s.day, coalesce(s.alone, false), h.opened
      into state, pence, counted_on, signed_alone, opened_pence
    from (select count(*) as n, (array_agg(o.says order by array_position(array['no_count', 'left_out', 'not_signed'], o.says)) filter (where o.says <> 'counted'))[1] as bad,
                 max(o.day) as day, bool_or(o.alone) as alone from one o) s
    cross join (select coalesce(round(sum(q.quantity * q.cost)), 0)::bigint as pence, coalesce(round(sum(q.opened)), 0)::bigint as opened, coalesce(bool_or(q.quantity <> 0 and q.cost = 0), false) as no_cost from held q) h;
  end if;
  if state <> 'counted' then
    opened_pence := 0;
    select x.pence into pence from private.fin_stock_values x where x.location_id = p_location and x.organisation_id = p_org and x.line = p_line and x.on_day = p_on;
    if found then state := 'typed'; counted_on := p_on; signed_alone := false; end if;
  end if;
  return next;
end;
$$;

-- What was used of each line in the food and drink part of a property. p_owner: what says what was bought, "stock" or "bills".
-- status: ok (counted), estimate, missing (bought, and not one cost is known), not_known (held, moved or sent back, and nothing says how much was used), none (there is nothing). by_counts: from
-- what was there at both ends, so the parts add up to it. below: more was there at the end than there was to use. no_cost: which kinds have an item without one. back_pence: of returned_pence, the goods that went back.
create function private.fin_stock_used(p_org uuid, p_location uuid, p_month date, p_owner text)
returns table (line text, start_pence bigint, start_state text, start_on date, start_alone boolean, bought_pence bigint, returned_pence bigint, moved_pence bigint,
               end_pence bigint, end_state text, end_on date, end_alone boolean, used_pence bigint, status text, source text, costs_missing boolean, below boolean,
               added_pence bigint, items_added boolean, back_pence bigint, end_opened_pence bigint, by_counts boolean, no_cost jsonb)
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
#variable_conflict use_column
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_stock constant boolean := private.module_enabled(p_org, 'stock');
  v_kept jsonb;
  v_line text;
  s record; e record; q record; b record; v_any boolean; v_ends boolean; v_added bigint; v_opened bigint; v_became bigint; v_credit bigint; v_bought bigint; v_used bigint;
begin
  -- the end of a month that is closed is the start of this one
  select m.stock into v_kept from private.fin_latest_months(p_org) m where m.location_id = p_location and m.month = (m0 - interval '1 month')::date and m.status = 'locked';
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
    select coalesce(round(sum(m.quantity_change * m.unit_cost_exact) filter (where m.kind = 'delivery')), 0)::bigint as bought,
           coalesce(round(sum(-m.quantity_change * m.unit_cost_exact) filter (where m.reason = 'supplier_return')), 0)::bigint as back,
           coalesce(round(sum(m.quantity_change * m.unit_cost_exact) filter (where m.reason = 'transfer')), 0)::bigint as moved,
           coalesce(round(sum(m.quantity_change * m.unit_cost_exact) filter (where m.kind = 'opening')), 0)::bigint as opened,
           array(select k from unnest(array['bought', 'returned', 'moved', 'added']) with ordinality u(k, n) where k = any (array_agg(case when m.kind = 'delivery' then 'bought' when m.kind = 'opening' then 'added' when m.reason = 'transfer' then 'moved' else 'returned' end)
                                                                                                                           filter (where m.unit_cost_exact = 0)) order by u.n) as no_cost,
           count(*) filter (where m.kind = 'delivery') as deliveries, count(*) filter (where m.reason in ('supplier_return', 'transfer')) as moves
      into q
    from public.st_movements m join public.st_items i on i.id = m.item_id
    where v_stock and m.organisation_id = p_org and m.location_id = p_location and (private.st_is_bought(m.kind, m.reason) or m.kind = 'opening' and m.quantity_change <> 0)
      and private.fin_stock_line(private.st_category_at(i.id, i.category, m.occurred_at)) = v_line
      and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < m1::timestamp at time zone 'Europe/London';
    -- an item that changed its category took what there was of it along
    select coalesce(round(sum(x.pence * case when x.now_line = v_line then 1 else -1 end)), 0)::bigint into v_became
    from (select private.fin_stock_line(h.category) as was_line, private.fin_stock_line(private.st_category_at(i.id, i.category, h.until)) as now_line,
            (select m.quantity_after * m.unit_cost_exact from public.st_movements m where m.item_id = i.id and m.occurred_at <= h.until order by m.occurred_at desc, m.recorded_at desc limit 1) as pence
          from private.st_item_categories h join public.st_items i on i.id = h.item_id
          where v_stock and i.organisation_id = p_org and i.location_id = p_location and h.until >= m0::timestamp at time zone 'Europe/London' and h.until < m1::timestamp at time zone 'Europe/London') x
    where x.was_line <> x.now_line and v_line in (x.was_line, x.now_line);
    select coalesce(sum(k.pence - k.credit_pence), 0)::bigint as bought, min(k.source) as source, count(*) as n into b
    from private.fin_cost_rows(p_org, p_location, m0) k where k.line = v_line and k.area = 'food_drink';
    select coalesce(sum(c.pence), 0)::bigint into v_credit from private.fin_credit_left(p_org, p_location, m0) c where c.line = v_line;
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
$$;

-- The rows of a month as they were worked out before stock was counted, for comparing them with a month that was closed then: what was delivered, at whole pence for one unit, less credit notes; or the bills.
create function private.fin_rows_before(p_org uuid, p_location uuid, p_month date, p_kept private.fin_row[], p_live private.fin_row[])
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$
  with t as (select date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London' as t0, (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London' as t1),
  f as (select k.figure, coalesce((select min(left(a.source, 5)) from unnest(p_kept) a where private.fin_line_figure(a.line) = k.figure and a.amount_pence is not null and a.source ~ '^(stock|bills|regular)'),
                                  (select min(left(a.source, 5)) from unnest(p_live) a where private.fin_line_figure(a.line) = k.figure and a.source ~ '^(stock|bills|regular)')) as owner
        from unnest(array['stock', 'cleaning']) k(figure) where not exists (select 1 from unnest(p_live) a where a.source ~ '^accounts')),
  m as (select private.fin_stock_line(i.category) as line, m.kind, m.reason, m.quantity_change * m.unit_cost_pence as pence
        from t join public.st_movements m on m.organisation_id = p_org and m.location_id = p_location and m.occurred_at >= t.t0 and m.occurred_at < t.t1 join public.st_items i on i.id = m.item_id),
  c as (select k.* from private.fin_cost_rows(p_org, p_location, p_month) k where private.fin_line_figure(k.line) in ('stock', 'cleaning')),
  n as (
    select case when m.line = 'cleaning' then 'shared' else 'food_drink' end as area, m.line, round(sum(m.pence)) as pence from m join f on f.figure = private.fin_line_figure(m.line) and f.owner = 'stock' where m.kind = 'delivery' group by m.line
    union all select c.area, c.line, c.credit_pence from c join f on f.figure = private.fin_line_figure(c.line) and f.owner = 'stock'
    union all select c.area, c.line, c.pence from c join f on f.figure = private.fin_line_figure(c.line) and f.owner is distinct from 'stock'
    union all select 'food_drink', 'memo_waste', round(sum(-m.pence)) from m where private.st_is_waste(m.kind, m.reason) and exists (select 1 from unnest(p_live) a where a.line = 'memo_waste')
  )
  select a.* from unnest(p_live) a where a.line <> 'memo_waste' and coalesce(private.fin_line_figure(a.line), '') not in (select f.figure from f)
  union all
  select p_location, p_month, n.area, n.line, sum(n.pence)::bigint, 'ok', 'before' from n group by n.area, n.line;
$$;

-- Stock, cleaning and waste by amount alone: how they are called has changed since.
create function private.fin_amounts_before(p_rows private.fin_row[])
returns private.fin_row[]
language sql stable security definer set search_path = '' as $$
  select array(
    select row(a.location_id, a.month, a.area, a.line, a.amount_pence, 'ok', 'before')::private.fin_row from unnest(p_rows) a where (private.fin_line_figure(a.line) in ('stock', 'cleaning') or a.line = 'memo_waste') and coalesce(a.amount_pence, 0) <> 0
    union all select a from unnest(p_rows) a where coalesce(private.fin_line_figure(a.line), '') not in ('stock', 'cleaning') and a.line <> 'memo_waste');
$$;

do $patch$
declare
  r record;
  v_fn text; v_def text;
begin
  -- all the changes of one function, then the function
  for r in select * from (values
    ('private.fin_module_rows(uuid, uuid, date, text)', $a$case when u.status <> 'missing' then u.used_pence end$a$, $b$u.used_pence$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$              union select r.area, r.line from unnest(v_mod) r) u);$a$, $b$              union select r.area, r.line from unnest(v_mod) r where r.status <> 'not_known') u);$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$case when r.status = 'missing' then null else$a$, $b$case when r.status in ('missing', 'not_known') then null else$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, case when n.line in ('stock_food', 'stock_drink')$a$, $b$  delete from private.fin_month_rows r using private.fin_nothing_spent n where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.status = 'not_known'
    and n.organisation_id = p_org and n.location_id is not distinct from p_location and n.month = m0 and n.line = r.line;
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, case when n.line in ('stock_food', 'stock_drink')$b$),
    -- a line that is not known is no answer for what was sold
    ('private.fin_work_out_month(uuid, uuid, date)', $a$                       and r.line like 'stock\_%')
       and not private.fin_covered$a$, $b$                       and r.line like 'stock\_%' and r.status <> 'not_known')
       and not private.fin_covered$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$when f.owner = 'stock' then 'stock_not_entered' else 'not_entered' end);$a$, $b$when f.owner = 'stock' then 'stock_not_entered' else 'not_entered' end)
      on conflict (organisation_id, location_id, month, area, line) do update set status = excluded.status, source = excluded.source;$b$),
    ('private.fin_work_out_month(uuid, uuid, date)', $a$and r.status in ('missing', 'not_connected') and private.fin_line_state$a$, $b$and r.status in ('missing', 'not_connected', 'not_known') and private.fin_line_state$b$),
    -- a count belongs to the day it was made; credit notes settle what went back months before; an item can be new, gone or in another category
    ('private.fin_records_stamp(uuid, uuid, date)', $a$select concat_ws('|', k.id, k.status, k.category, (select$a$, $b$select concat_ws('|', k.id, k.status, k.category, k.submitted_at, (select sum(hashtextextended(concat_ws('|', y.id, y.unit_cost_exact), 0)::numeric) from public.st_movements y where y.stocktake_id = k.id), (select$b$),
    ('private.fin_records_stamp(uuid, uuid, date)', $a$k.submitted_at >= t.t0 - interval '15 days' and k.submitted_at < t.t1 + interval '15 days'$a$, $b$k.submitted_at >= t.t0 - interval '15 days' and k.started_at < t.t1 + interval '15 days'$b$),
    ('private.fin_records_stamp(uuid, uuid, date)', $a$    union all
    select concat_ws('|', e.id,$a$, $b$    union all
    select concat_ws('|', i.id, i.created_at, i.archived_at) from t join public.st_items i on i.organisation_id = p_org and (p_location is null or i.location_id = p_location)
      and (i.created_at >= t.t0 - interval '15 days' and i.created_at < t.t1 + interval '15 days' or i.archived_at >= t.t0 - interval '15 days' and i.archived_at < t.t1 + interval '15 days')
    union all
    select concat_ws('|', h.item_id, h.until, h.category) from private.st_item_categories h join public.st_items i on i.id = h.item_id where i.organisation_id = p_org and (p_location is null or i.location_id = p_location)
    union all
    select concat_ws('|', 'credit', c.line, c.pence) from private.fin_credit_left(p_org, p_location, p_month) c
    union all
    select concat_ws('|', e.id,$b$),
    ('private.fin_keep_stock()', $a$new.stock := private.fin_stock_month(new.organisation_id, new.location_id, new.month);$a$, $b$new.stock := coalesce(new.stock, private.fin_stock_month(new.organisation_id, new.location_id, new.month));$b$),
    ('public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean)', $a$v_rows jsonb;$a$, $b$v_rows jsonb; v_stock jsonb;$b$),
    -- how the stock came about is read with the rows, and both are of the records as they are at that moment
    ('public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean)', $a$select k.k, private.fin_clock_same(p_org, p_location, m0, k.k),$a$, $b$select k.k, case when p_location is not null then private.fin_stock_month(p_org, p_location, m0) end, private.fin_clock_same(p_org, p_location, m0, k.k) and private.fin_is_fresh(p_org, p_location, m0, interval '100 years'),$b$),
    ('public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean)', $a$into v_rows, v_same,$a$, $b$into v_rows, v_stock, v_same,$b$),
    ('public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean)', $a$missing_days, open_days, closed_by, reason)$a$, $b$missing_days, open_days, closed_by, reason, stock)$b$),
    ('public.fin_set_month_status(uuid, uuid, date, text, text, boolean, text, boolean)', $a$(select auth.uid()), v_reason) returning id$a$, $b$(select auth.uid()), v_reason, v_stock) returning id$b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$m.rows, m.closed_at,$a$, $b$m.rows, m.stock, m.closed_at,$b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$  ), c as materialized (
    select w.*,$a$, $b$  ), o as materialized (
    -- a month closed before stock was counted, or of the business itself: compared the way it was worked out then, and only by its amounts
    select w.location_id, w.month, w.status, w.kept, w.live from w where w.status = 'locked' and w.stock is not null
    union all
    select w.location_id, w.month, w.status, private.fin_amounts_before(w.kept), private.fin_amounts_before(array(select b from private.fin_rows_before(p_org, w.location_id, w.month, w.kept, w.live) b)) from w where w.status = 'locked' and w.stock is null
  ), c as materialized (
    select w.*,$b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$as accounts, w.status = 'locked' and exists ($a$, $b$as accounts, exists (select 1 from o where o.location_id is not distinct from w.location_id and o.month = w.month and exists ($b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$private.fin_status_kept(a.line, a.status) from unnest(w.kept) a where v_pay$a$, $b$private.fin_status_kept(a.line, a.status) from unnest(o.kept) a where v_pay$b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$private.fin_status_kept(b.line, b.status) from unnest(w.live) b)$a$, $b$private.fin_status_kept(b.line, b.status) from unnest(o.live) b)$b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$private.fin_status_kept(b.line, b.status) from unnest(w.live) b where v_pay$a$, $b$private.fin_status_kept(b.line, b.status) from unnest(o.live) b where v_pay$b$),
    ('public.fin_profit_and_loss(uuid, uuid, date, date)', $a$private.fin_status_kept(a.line, a.status) from unnest(w.kept) a)) as changed$a$, $b$private.fin_status_kept(a.line, a.status) from unnest(o.kept) a))) as changed$b$)
  ) v(fn, old_text, new_text) loop
    if r.fn is distinct from v_fn then
      if v_fn is not null then execute v_def; end if;
      v_fn := r.fn; v_def := pg_get_functiondef(r.fn::regprocedure);
    end if;
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once: %', r.fn, left(r.old_text, 80);
    end if;
    v_def := replace(v_def, r.old_text, r.new_text);
  end loop;
  execute v_def;
end;
$patch$;

create or replace function public.fin_gross_profit(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '5s' set jit = 'off' as $$
declare m0 constant date := date_trunc('month', p_month)::date; r jsonb; v_same boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, m0, m0, 1);
  -- again when something arrived in between: the rows and how they came about are read in one statement and belong together
  for i in 1..3 loop
    begin
      perform private.fin_ensure(p_org, p_location, m0, m0, interval '100 years');
    exception when lock_not_available then
      raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
    end;
    with z as materialized (
      select x.location_id, m.id, m.closed_at, m.stock, array(select k from jsonb_populate_recordset(null::private.fin_row, m.rows) k union all select l from private.fin_rows_of(p_org, x.location_id, m0) l where m.id is null) as rows
      from private.fin_scope(p_org, p_location, m0, m0) x
      left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month and m.status = 'locked'
    )
    select jsonb_build_object('month', m0, 'properties', coalesce(jsonb_agg(jsonb_build_object('location_id', z.location_id, 'locked', z.id is not null,
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('line', a.line, 'area', a.area, 'amount_pence', a.amount_pence, 'status', a.status, 'source', a.source) order by a.line, a.area), '[]')
                 from unnest(z.rows) a where a.line like 'stock\_%' or a.line = 'sales_food_drink'),
        'late', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'day', (x.occurred_at at time zone 'Europe/London')::date, 'pence', round(x.quantity_change * x.unit_cost_exact)::bigint, 'line', private.fin_stock_line(i.category))
                                           order by x.occurred_at, i.name, x.id), '[]')
                 from public.st_movements x join public.st_items i on i.id = x.item_id
                 where z.id is not null and x.organisation_id = p_org and x.location_id = z.location_id and x.recorded_at > z.closed_at and private.st_is_bought(x.kind, x.reason) and i.category <> 'cleaning'
                   and x.occurred_at >= m0::timestamp at time zone 'Europe/London' and x.occurred_at < (m0 + interval '1 month')::date::timestamp at time zone 'Europe/London'))
      || case when z.location_id is null then '{}' when z.id is null then private.fin_stock_month(p_org, z.location_id, m0) else coalesce(z.stock, '{}') end
      order by z.location_id nulls last), '[]')), coalesce(bool_and(z.id is not null or private.fin_is_fresh(p_org, z.location_id, m0, interval '100 years')), true)
      into r, v_same
    from z
    -- the accounts of the whole business are the whole business, as in fin_profit_and_loss()
    where p_location is not null or z.location_id is null
      or not exists (select 1 from z b cross join unnest(b.rows) a where b.location_id is null and (a.source ~ '^accounts' or a.source = 'not_in_accounts'));
    exit when v_same;
  end loop;
  return r;
end;
$$;

revoke all on function private.st_keep_category(), private.st_category_at(uuid, text, timestamptz), private.fin_credit_left(uuid, uuid, date), private.fin_stock_ends(uuid, uuid, text, date), private.fin_stock_used(uuid, uuid, date, text),
  private.fin_rows_before(uuid, uuid, date, private.fin_row[], private.fin_row[]), private.fin_amounts_before(private.fin_row[]) from public, anon, authenticated;

-- Every month is worked out again when somebody looks.
insert into private.fin_month_changes (organisation_id, location_id, everywhere, from_month, to_month)
select distinct r.organisation_id, null::uuid, true, date '2000-01-01', date '2100-01-01' from private.fin_month_runs r
on conflict (organisation_id, location_id, everywhere, from_month, to_month) do update set number = excluded.number;
