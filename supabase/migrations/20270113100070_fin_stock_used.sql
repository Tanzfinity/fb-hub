-- Taventra Hub · Finance Part 3, 7/8: what was used of the stock, and the gross profit of food and drink.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 6.
--
--  * Used = what was there at the start + bought − sent back ± moved to or from another property − what was there at the end. Only with both ends known, every
--    cost known and the month over; otherwise it is what was bought, marked as an estimate, with the count that is missing. Waste, staff meals and free items
--    are inside what was used and never taken off again.
--  * An end comes from a count in Stock: every item of the line, signed, within the days that the business allows. What moved between midnight and the count is
--    put back, by its own date. A business without Stock types the value of its stock instead. The end of a month is the start of the next one.
--  * "Bought" follows the business's own source: deliveries in Stock, or bills. Never both. A credit note for goods that Stock already sent back counts once.
--  * A closed month keeps how it was worked out, beside its rows. A closed month made before this keeps its rows.
--  * Bills for stock without counts were "ok" and are now estimates; the amounts are the same, and a closed month is not called changed for it.
-- Tests: supabase/tests/fin_stock_used_test.sql

-- What a business without counts says that its stock was worth at the end of a month, without VAT.
create table private.fin_stock_values (
  location_id uuid not null,
  line text not null references private.fin_lines (key) check (line in ('stock_food', 'stock_drink', 'stock_other')),
  on_day date not null check (extract(day from on_day + 1) = 1),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pence bigint not null check (pence between 0 and 100000000000),
  entered_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (location_id, line, on_day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_stock_values_location_idx on private.fin_stock_values (location_id, organisation_id);
create index fin_stock_values_org_idx on private.fin_stock_values (organisation_id);
create index fin_stock_values_line_idx on private.fin_stock_values (line);
create index fin_stock_values_by_idx on private.fin_stock_values (entered_by);

-- How the food and drink sales of a month divide, where the days don't say it.
create table private.fin_food_split (
  location_id uuid not null,
  month date not null check (extract(day from month) = 1),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  food_pence bigint not null check (food_pence between 0 and 100000000000),
  drink_pence bigint not null check (drink_pence between 0 and 100000000000),
  entered_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (location_id, month),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_food_split_location_idx on private.fin_food_split (location_id, organisation_id);
create index fin_food_split_org_idx on private.fin_food_split (organisation_id);
create index fin_food_split_by_idx on private.fin_food_split (entered_by);

alter table private.fin_stock_values enable row level security;
alter table private.fin_food_split enable row level security;
revoke all on private.fin_stock_values, private.fin_food_split from public, anon, authenticated;

alter table private.fin_months add column stock jsonb;   -- private.fin_stock_month() when it was locked; null: closed before stock was counted, or the business itself

create function private.fin_stock_line(p_category text)
returns text
language sql immutable set search_path = '' as $$
  select case p_category when 'food' then 'stock_food' when 'alcohol' then 'stock_drink' when 'soft_drinks' then 'stock_drink' when 'cleaning' then 'cleaning' else 'stock_other' end;
$$;

-- Brought in from outside, sent back or moved between properties. Waste, counts and corrections are not.
create function private.st_is_bought(p_kind text, p_reason text)
returns boolean
language sql immutable set search_path = '' as $$
  select p_kind = 'delivery' or p_kind = 'adjustment' and p_reason in ('supplier_return', 'transfer');
$$;

-- For comparing a closed month with the records of today: purchases were "ok" until they could be told from what was used.
create function private.fin_status_kept(p_line text, p_status text)
returns text
language sql immutable set search_path = '' as $$
  select case when p_line like 'stock\_%' and p_status = 'ok' then 'estimate' else p_status end;
$$;

create function private.fin_stock_delivered(p_org uuid, p_location uuid, p_month date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.st_movements m join public.st_items i on i.id = m.item_id
                 where m.organisation_id = p_org and m.location_id = p_location and m.kind = 'delivery' and i.category <> 'cleaning'
                   and m.occurred_at >= date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London'
                   and m.occurred_at < (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London');
$$;

-- What the stock of a line was worth at the end of a day.
-- state: counted, typed; and without an amount: not_over (the day), no_count, not_typed (no Stock here), not_signed, left_out (an item), no_cost (of an item).
create function private.fin_stock_ends(p_org uuid, p_location uuid, p_line text, p_on date)
returns table (pence bigint, state text, counted_on date, signed_alone boolean)
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  t constant timestamptz := (p_on + 1)::timestamp at time zone 'Europe/London';
  v_days constant integer := (private.fin_close_settings_of(p_org, p_location)).count_window_days;
  v_stock constant boolean := private.module_enabled(p_org, 'stock');
begin
  state := case when v_stock then 'no_count' else 'not_typed' end; signed_alone := false;
  if t > now() then state := 'not_over'; return next; return; end if;
  if v_stock then
    with cats as (
      -- a category is asked for when it had an item by the last day on which it could have been counted
      select i.category from public.st_items i
      where i.organisation_id = p_org and i.location_id = p_location and private.fin_stock_line(i.category) = p_line
        and i.created_at < t + make_interval(days => v_days) and (i.archived_at is null or i.archived_at > t)
      group by i.category
    ), takes as (
      -- of the counts in time, a whole and signed one first, then the nearest
      select c.category, k.*, case when k.id is null then 'no_count' when k.left_out then 'left_out' when k.status = 'submitted' then 'not_signed' else 'counted' end as says
      from cats c left join lateral (
        select s.id, s.status, s.submitted_at, s.approved_by is not null and s.approved_by = s.submitted_by as alone, (w.at at time zone 'Europe/London')::date as day,
          exists (select 1 from public.st_items i where i.location_id = p_location and i.category = c.category and i.created_at <= s.submitted_at and (i.archived_at is null or i.archived_at > s.submitted_at)
                    and not exists (select 1 from public.st_stocktake_counts n where n.stocktake_id = s.id and n.item_id = i.id)) as left_out, w.at
        from public.st_stocktakes s
        cross join lateral (select coalesce(max(least(n.counted_at, n.received_at)), s.submitted_at) as at from public.st_stocktake_counts n join public.st_items i on i.id = n.item_id
                            where n.stocktake_id = s.id and i.category = c.category) w
        where s.organisation_id = p_org and s.location_id = p_location and s.status in ('submitted', 'approved') and (s.category is null or s.category = c.category)
          and s.submitted_at between t - make_interval(days => v_days + 8) and t + make_interval(days => v_days + 8)
          and (w.at at time zone 'Europe/London')::date between p_on - v_days and p_on + v_days) k on true
      order by k.left_out or k.status = 'submitted', abs(extract(epoch from k.at - t)), k.submitted_at desc
    ), one as (
      select distinct on (x.category) x.* from (select y.*, row_number() over () as n from takes y) x order by x.category, x.n
    ), held as (
      -- counted, and what moved since or before: midnight is what we want to know
      select n.quantity + coalesce((select sum(case when m.occurred_at > n.at then m.quantity_change else -m.quantity_change end) from public.st_movements m
                 where m.item_id = n.item_id and (m.occurred_at > n.at and m.occurred_at <= t or m.occurred_at > t and m.occurred_at <= n.at)
                   and (m.kind in ('delivery', 'waste') or (m.kind = 'adjustment' and m.reason is distinct from 'correction'))), 0) as quantity,
             coalesce((select m.unit_cost_exact from public.st_movements m where m.stocktake_id = o.id and m.item_id = n.item_id and m.kind = 'count' limit 1), 0) as cost
      from one o cross join lateral (
        select distinct on (c.item_id) c.item_id, c.quantity, least(c.counted_at, c.received_at) as at from public.st_stocktake_counts c
        join public.st_items i on i.id = c.item_id and i.category = o.category where c.stocktake_id = o.id order by c.item_id, c.counted_at desc, c.received_at desc) n
      union all
      -- added after the count and before midnight: what Stock has of it
      select coalesce(sum(m.quantity_change), 0), coalesce((array_agg(m.unit_cost_exact order by m.occurred_at desc))[1], 0)
      from one o join public.st_items i on i.location_id = p_location and i.category = o.category and i.created_at > o.submitted_at and i.created_at <= t
      join public.st_movements m on m.item_id = i.id and m.occurred_at <= t group by i.id
    )
    select case when s.n = 0 then 'no_count' when s.bad is not null then s.bad when h.no_cost then 'no_cost' else 'counted' end, case when s.bad is null and s.n > 0 and not h.no_cost then h.pence end, s.day, coalesce(s.alone, false)
      into state, pence, counted_on, signed_alone
    from (select count(*) as n, (array_agg(o.says order by array_position(array['no_count', 'left_out', 'not_signed'], o.says)) filter (where o.says <> 'counted'))[1] as bad,
                 max(o.day) as day, bool_or(o.alone) as alone from one o) s
    cross join (select coalesce(round(sum(q.quantity * q.cost)), 0)::bigint as pence, coalesce(bool_or(q.quantity <> 0 and q.cost = 0), false) as no_cost from held q) h;
  end if;
  if state <> 'counted' then
    select x.pence into pence from private.fin_stock_values x where x.location_id = p_location and x.organisation_id = p_org and x.line = p_line and x.on_day = p_on;
    if found then state := 'typed'; counted_on := p_on; signed_alone := false; end if;
  end if;
  return next;
end;
$$;

-- What was used of each line in the food and drink part of a property. p_owner: what says what was bought, "stock" or "bills".
-- status: ok (counted), estimate (what was bought), missing (bought, and not one cost is known), none (nothing is known). below: more was there at the end than there was to use.
create function private.fin_stock_used(p_org uuid, p_location uuid, p_month date, p_owner text)
returns table (line text, start_pence bigint, start_state text, start_on date, start_alone boolean, bought_pence bigint, returned_pence bigint, moved_pence bigint,
               end_pence bigint, end_state text, end_on date, end_alone boolean, used_pence bigint, status text, source text, costs_missing boolean, below boolean)
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
#variable_conflict use_column
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_stock constant boolean := private.module_enabled(p_org, 'stock');
  v_kept jsonb;
  v_line text;
  s record; e record; q record; b record; v_any boolean;
begin
  -- the end of a month that is closed is the start of this one
  select m.stock into v_kept from private.fin_latest_months(p_org) m where m.location_id = p_location and m.month = (m0 - interval '1 month')::date and m.status = 'locked';
  foreach v_line in array array['stock_food', 'stock_drink', 'stock_other'] loop
    line := v_line;
    select * into s from private.fin_stock_ends(p_org, p_location, v_line, m0 - 1);
    select * into e from private.fin_stock_ends(p_org, p_location, v_line, m1 - 1);
    start_pence := s.pence; start_state := s.state; start_on := s.counted_on; start_alone := s.signed_alone;
    end_pence := e.pence; end_state := e.state; end_on := e.counted_on; end_alone := e.signed_alone;
    if v_kept #>> array['lines', v_line, 'end_state'] in ('counted', 'typed') then
      start_pence := (v_kept #>> array['lines', v_line, 'end_pence'])::bigint; start_state := v_kept #>> array['lines', v_line, 'end_state'];
      start_on := (v_kept #>> array['lines', v_line, 'end_on'])::date; start_alone := coalesce((v_kept #>> array['lines', v_line, 'end_alone'])::boolean, false);
    end if;
    select coalesce(round(sum(m.quantity_change * m.unit_cost_exact) filter (where m.kind = 'delivery')), 0)::bigint as bought,
           coalesce(round(sum(-m.quantity_change * m.unit_cost_exact) filter (where m.reason = 'supplier_return')), 0)::bigint as returned,
           coalesce(round(sum(m.quantity_change * m.unit_cost_exact) filter (where m.reason = 'transfer')), 0)::bigint as moved,
           coalesce(bool_or(m.unit_cost_exact = 0 and m.kind = 'delivery'), false) as no_cost, count(*) filter (where m.kind = 'delivery' or m.reason = 'supplier_return') as n, count(*) filter (where m.reason = 'transfer') as moves
      into q
    from public.st_movements m join public.st_items i on i.id = m.item_id
    where v_stock and m.organisation_id = p_org and m.location_id = p_location and private.fin_stock_line(i.category) = v_line and private.st_is_bought(m.kind, m.reason)
      and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < m1::timestamp at time zone 'Europe/London';
    select coalesce(sum(k.pence - k.credit_pence), 0)::bigint as bought, coalesce(-sum(k.credit_pence), 0)::bigint as credit, min(k.source) as source, count(*) as n into b
    from private.fin_cost_rows(p_org, p_location, m0) k where k.line = v_line and k.area = 'food_drink';
    moved_pence := q.moved;
    if p_owner = 'stock' then
      bought_pence := q.bought; returned_pence := greatest(q.returned, b.credit); costs_missing := q.no_cost; v_any := q.n > 0 or q.moves > 0 or b.credit <> 0; source := 'stock';
    else
      bought_pence := b.bought; returned_pence := b.credit; costs_missing := false; v_any := b.n > 0 or q.moves > 0; source := coalesce(b.source, 'bills');
    end if;
    used_pence := start_pence + bought_pence - returned_pence + moved_pence - end_pence;
    below := coalesce(used_pence < 0, false);
    if used_pence >= 0 and start_state in ('counted', 'typed') and end_state in ('counted', 'typed') and not costs_missing and (v_any or start_pence <> 0 or end_pence <> 0) then
      status := 'ok'; source := source || '_counted';
    elsif not v_any then
      status := 'none'; used_pence := null;
    elsif costs_missing and bought_pence = 0 then
      status := 'missing'; used_pence := null;
    else
      status := 'estimate'; used_pence := bought_pence - returned_pence + moved_pence;
      if costs_missing then source := 'stock_some_costs_missing'; end if;
    end if;
    return next;
  end loop;
end;
$$;

-- Stock that bills say was bought. Food for an event stays with the event; what the counts change is food and drink.
create function private.fin_bill_stock_rows(p_org uuid, p_location uuid, p_month date)
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$
  with u as materialized (select * from private.fin_stock_used(p_org, p_location, p_month, 'bills') where p_location is not null)
  select p_location, p_month, 'food_drink'::text, u.line, u.used_pence, u.status, u.source from u where u.status <> 'none'
  union all
  select p_location, p_month, k.area, k.line, k.pence, case when u.status = 'ok' then 'ok' else 'estimate' end, k.source || case when u.status = 'ok' then '_counted' else '' end
  from private.fin_cost_rows(p_org, p_location, p_month) k left join u on u.line = k.line
  where private.fin_line_figure(k.line) = 'stock' and (p_location is null or k.area <> 'food_drink');
$$;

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
    return query select p_location, p_month, 'food_drink'::text, u.line, case when u.status <> 'missing' then u.used_pence end, u.status, u.source
                 from private.fin_stock_used(p_org, p_location, p_month, 'stock') u where u.status <> 'none';
  elsif p_figure = 'cleaning' then
    return query
    -- nothing here is sold, so it is what was bought, less what went back, and what was moved
    select p_location, p_month, 'shared'::text, 'cleaning'::text, case when round(d.bought) <> 0 or not d.no_cost then round(d.pence)::bigint end,
           case when round(d.bought) = 0 and d.no_cost then 'missing' else 'estimate' end,
           case when d.no_cost and round(d.bought) <> 0 then 'stock_some_costs_missing' else 'stock' end
    from (select sum(m.quantity_change * m.unit_cost_exact) as pence, coalesce(sum(m.quantity_change * m.unit_cost_exact) filter (where m.kind = 'delivery'), 0) as bought,
                 coalesce(bool_or(m.unit_cost_exact = 0 and m.kind = 'delivery'), false) as no_cost
          from public.st_movements m join public.st_items i on i.id = m.item_id
          where m.organisation_id = p_org and m.location_id = p_location and private.st_is_bought(m.kind, m.reason) and m.occurred_at >= t0 and m.occurred_at < t1
            and i.category = 'cleaning'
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
$function$;

CREATE OR REPLACE FUNCTION private.fin_work_out_month(p_org uuid, p_location uuid, p_month date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  s private.fin_settings := private.fin_settings_of(p_org);
  v_seen bigint;
  v_records text;
  x record;
  f record;
  c record;
  v_mod private.fin_row[];
  v_clock private.fin_row[];
  v_out private.fin_row[] := '{}';
  v_one_off bigint; v_one_offs integer := 0; v_one_off_sum bigint := 0;
  v_bills boolean;
  v_sum numeric;
  v_n integer;
  v_systems integer;
  v_ever boolean;
  v_beside boolean;
  v_had text[];
  v_typed bigint;
  v_owner text;
  v_closed boolean;
  v_area text;
  v_status text;
  v_source text;
  v_accounts boolean;
  v_asked text[] := '{}';
begin
  perform pg_advisory_xact_lock(private.fin_refresh_key(p_org));
  -- the business's own figures look at its properties first
  if p_location is null then
    for x in select z.location_id as id from private.fin_scope(p_org, null, m0, m0) z where z.location_id is not null loop
      if not private.fin_is_fresh(p_org, x.id, m0, null) then perform private.fin_work_out_month(p_org, x.id, m0); end if;
    end loop;
  end if;
  -- before anything is read: a change saved from here on makes this month out of date again
  v_seen := coalesce((select max(h.number) from private.fin_month_changes h where h.organisation_id = p_org), 0);
  v_records := private.fin_records_stamp(p_org, p_location, m0);
  delete from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0;

  v_accounts := private.fin_has_accounts(p_org, p_location, m0);
  if v_accounts then
    insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
    select p_org, a.location_id, a.month, a.area, a.line, a.amount_pence, a.status, a.source from private.fin_account_rows(p_org, p_location, m0) a;
  else
  if p_location is null then
    -- A cost of the whole business on a line that a property's accounts have too: perhaps the same money. Like bills beside
    -- the clock, neither is added until the business has said for that property: 'both', or 'business_wide' (then the
    -- property's own line asks, below). Or the account is left out. Food, drink and other stock are one figure here.
    v_asked := array(
      select distinct k.line from private.fin_cost_rows(p_org, null, m0) k
      join private.fin_month_rows r on r.organisation_id = p_org and r.location_id is not null and r.month = m0 and r.source ~ '^accounts' and r.amount_pence is not null
        and coalesce(private.fin_line_figure(r.line), r.line) = coalesce(private.fin_line_figure(k.line), k.line)
      where private.fin_line_state(p_org, r.location_id, k.line, m0) not in ('both', 'business_wide'));
  end if;
  -- Costs that nothing else in Taventra counts
  select array_agg(row(p_location, m0, k.area, k.line, k.pence, 'ok', k.source)::private.fin_row) into v_out
  from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) is null;
  v_out := coalesce(v_out, '{}');
  select coalesce(sum(k.one_off_pence), 0), count(k.one_off_pence) into v_one_off_sum, v_one_offs
  from private.fin_cost_rows(p_org, p_location, m0) k join private.fin_lines l on l.key = k.line
  where private.fin_line_figure(k.line) is null and l.section <> 'below' and k.line <> all (v_asked);

  -- Figures that bills or a module can count: one of them, never both
  for x in select * from (values ('stock', 'stock', 'bills_and_stock'), ('cleaning', 'stock', 'bills_and_stock'), ('repairs', 'maintenance', 'bills_and_maintenance'),
                                 ('wages', 'clock', 'bills_and_clock'), ('agency', 'clock', 'bills_and_clock')) k(figure, module, both_names) loop
    select * into f from private.fin_source(p_org, p_location, x.figure, m0);
    v_mod := '{}';
    if x.module = 'clock' then
      v_clock := coalesce(v_clock, array(select row(p_location, m0, w.area, w.line, w.pence, w.status, w.source)::private.fin_row
                                         from private.fin_wage_rows(p_org, p_location, m0) w));
      v_mod := array(select r from unnest(v_clock) r where (r.line = 'agency') = (x.figure = 'agency'));
    elsif f.owner = x.module and f.connected and p_location is not null then
      v_mod := array(select r from private.fin_module_rows(p_org, p_location, m0, x.figure) r);
    end if;
    v_bills := exists (select 1 from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure and k.bills > 0);
    -- a count, a credit note or goods moved here is no purchase that Stock knows of: beside bills only a delivery is
    if x.figure = 'stock' and v_bills and not f.chosen and not private.fin_stock_delivered(p_org, p_location, m0) then v_mod := '{}'; end if;
    if v_bills and not f.chosen and (cardinality(v_mod) > 0 or (p_location is null and exists (
         select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not null and r.month = m0
           and case when r.line in ('stock_food', 'stock_drink', 'stock_other') then 'stock' when r.line = 'employer_costs' then 'wages' else r.line end = x.figure
           and (r.source ~ ('^' || x.module) or r.source = x.both_names) and r.status <> 'not_connected'))) then
      v_out := v_out || array(
        select row(p_location, m0, u.area, u.line, null, 'choose_source', x.both_names)::private.fin_row
        from (select k.area, k.line from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure
              union select r.area, r.line from unnest(v_mod) r) u);
      continue;
    end if;
    if f.owner = x.module and not f.connected then
      -- chosen, and switched off since. Wages say so further down, for each part of the business.
      if x.figure <> 'wages' then
        v_out := v_out || row(p_location, m0, case when x.figure = 'stock' then 'food_drink' else 'shared' end,
                              case when x.figure = 'stock' then 'stock_food' else x.figure end, null, 'not_connected', x.module)::private.fin_row;
      end if;
      continue;
    end if;
    if f.owner = 'bills' or (not f.chosen and cardinality(v_mod) = 0 and v_bills) then
      v_out := v_out || case when x.figure = 'stock' then array(select b from private.fin_bill_stock_rows(p_org, p_location, m0) b)
                             else array(select row(p_location, m0, k.area, k.line, k.pence, 'ok', k.source)::private.fin_row
                                        from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure) end;
      select coalesce(sum(k.one_off_pence), 0), count(k.one_off_pence) into v_one_off, v_n
      from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure and k.line <> all (v_asked);
      -- never wages: the memo would give them away
      if x.figure <> 'wages' then v_one_off_sum := v_one_off_sum + v_one_off; v_one_offs := v_one_offs + v_n; end if;
    elsif f.owner = x.module then
      -- the module's figures, less credit notes for the same line and area; a line without a cost stays missing
      v_out := v_out || array(
        select row(p_location, m0, coalesce(r.area, k.area), coalesce(r.line, k.line),
                   case when r.status = 'missing' then null else coalesce(r.amount_pence, 0) + coalesce(k.credit_pence, 0) end,
                   coalesce(r.status, 'estimate'), coalesce(r.source, x.module))::private.fin_row
        from unnest(v_mod) r
        full join (select h.area, h.line, h.credit_pence from private.fin_cost_rows(p_org, p_location, m0) h
                   where private.fin_line_figure(h.line) = x.figure and h.credit_pence <> 0 and (x.figure = 'stock' or not f.chosen)
                     -- those of food and drink are in the stock used already
                     and not (x.figure = 'stock' and h.area = 'food_drink')) k on k.area = r.area and k.line = r.line);
    end if;
  end loop;

  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, r.location_id, r.month, r.area, r.line, case when r.amount_pence is null or r.line <> all (v_asked) then r.amount_pence end,
         case when r.amount_pence is null or r.line <> all (v_asked) then r.status else 'choose_source' end,
         case when r.amount_pence is null or r.line <> all (v_asked) then r.source else 'business_and_accounts' end from unnest(v_out) r;
  if v_one_offs > 0 then
    insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
    values (p_org, p_location, m0, 'shared', 'memo_one_off', v_one_off_sum, 'ok', 'bills');
  end if;
  -- Costs that somebody said were nothing this month: a £0 that counts as entered, until there is an amount
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, case when n.line in ('stock_food', 'stock_drink') then 'food_drink' else 'shared' end, n.line, 0, 'ok', 'nothing_spent'
  from private.fin_nothing_spent n
  where n.organisation_id = p_org and n.location_id is not distinct from p_location and n.month = m0
    and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.line = n.line);
  end if;

  -- Depreciation, interest and tax that the business said it does not have: a £0 somebody confirmed
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, 'shared', u.key, 0, 'ok', 'not_used'
  from private.fin_lines u where u.section = 'below' and private.fin_line_state(p_org, p_location, u.key, m0) = 'not_used'
  on conflict do nothing;

  if v_accounts and p_location is null then
    -- the accounts of the whole business answer for every property: what any of them uses must be in them
    for x in select l.key from private.fin_lines l
             where (l.needed or (l.key = 'stock_food' and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null
                                                                    and r.month = m0 and r.line = 'sales_food_drink')))
               and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = m0
                               and (r.line = l.key or (l.key = 'stock_food' and r.line like 'stock\_%')))
               and exists (select 1 from private.fin_scope(p_org, null, m0, m0) z
                           cross join lateral private.fin_source(p_org, z.location_id, coalesce(private.fin_line_figure(l.key), ''), m0) o
                           where z.location_id is not null and private.fin_line_state(p_org, z.location_id, l.key, m0) <> 'not_used' and o.owner <> 'none') loop
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      select p_org, null, m0, a, x.key, 'missing', 'not_in_accounts'
      from unnest(case x.key when 'stock_food' then array['food_drink'] when 'wages' then array(
             select distinct r.area from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = m0
               and r.line like 'sales\_%' union select 'shared') else array['shared'] end) a;
    end loop;
    insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
    select p_org, null, m0, 'other', 'sales_other', 'missing', 'not_in_accounts'
    where not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is null and r.month = m0 and r.line like 'sales\_%');
  end if;

  if p_location is not null then
    -- Sales
    v_had := array(select distinct 'sales_' || r.stream from public.sales_records r
                   where r.organisation_id = p_org and r.location_id = p_location and r.source !~ '^mock_' and r.net_pence is not null
                   union select h.figure from private.fin_sales h where h.organisation_id = p_org and h.location_id = p_location);
    v_ever := cardinality(v_had) > 0;
    v_closed := (select count(*) from private.fin_closed_days d where d.location_id = p_location and d.day between m0 and m1) = m1 - m0 + 1;
    for x in select k as stream, 'sales_' || k as line, k as area
             from unnest(array['rooms', 'food_drink', 'events', 'spa', 'other']) k loop
      select * into f from private.fin_source(p_org, p_location, x.line, m0);
      if v_accounts then
        -- sales on another line are the answer for all; with none at all, the types sold here are missing
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        select p_org, p_location, m0, x.area, x.line, 'missing', 'not_in_accounts'
        where f.owner <> 'none' and not v_closed and (not v_ever or f.chosen or x.line = any (v_had))
          and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                          and r.line like 'sales\_%' and r.amount_pence is not null);
        continue;
      end if;
      -- not chosen: takings and the month's typed amount are both looked at, whichever is the usual one here
      v_owner := case when f.owner = 'typed' and not f.chosen then 'takings' else f.owner end;
      v_status := null; v_sum := null; v_n := 0; v_source := coalesce(f.provider, v_owner);
      select h.net_pence into v_typed from private.fin_sales h where h.location_id = p_location and h.figure = x.line and h.month = m0;
      if exists (select 1 from private.fin_sources h where h.location_id = p_location and h.figure = x.line and h.from_day > m0 and h.from_day <= m1 and h.owner <> f.owner) then
        -- a till that starts mid-month in a figure something else counts by now
        v_status := 'choose_source';
      elsif v_owner = 'takings' then
        select sum(t.net_pence), count(*), count(distinct t.source) filter (where t.source <> 'manual' and not t.chosen) into v_sum, v_n, v_systems
        from private.fin_takings(p_org, p_location, x.stream, m0, m1, s.day_ends_at) t;
        v_status := case
          when v_systems > 1 then 'choose_source'
          when v_n > 0 then 'ok'
          when v_closed then null
          -- nothing was ever recorded here: say so for every figure until the first sale arrives
          when not v_ever and not f.connected then 'not_connected'
          when not v_ever or x.line = any (v_had) or f.chosen then 'missing' end;
        if v_n = 0 and f.owner = 'typed' then v_source := 'not_entered'; end if;
      elsif v_owner = 'typed' then
        v_sum := v_typed;
        v_status := case when v_typed is not null then 'ok' when not v_closed then 'missing' end;
        if v_typed is null then v_source := 'not_entered'; end if;
      elsif f.owner in ('events', 'spa') and not f.connected then
        v_status := 'not_connected';
      elsif f.owner in ('events', 'spa') then
        select b.pence, b.status, b.source into c from private.fin_booked_sales(p_org, p_location, m0, f.owner) b;
        if found then v_sum := c.pence; v_status := c.status; v_source := c.source; v_n := 1; end if;
      end if;
      if v_typed is not null and not f.chosen then
        if v_n > 0 then
          v_status := 'choose_source'; v_source := 'typed_and_' || v_owner;
        elsif v_status is distinct from 'choose_source' then
          v_sum := v_typed; v_status := 'ok'; v_source := 'typed';
        end if;
      end if;
      if v_status is not null then
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
        values (p_org, p_location, m0, x.area, x.line, case when v_status in ('ok', 'estimate') then round(v_sum)::bigint end, v_status, v_source);
      end if;
    end loop;

    select * into f from private.fin_source(p_org, p_location, 'stock', m0);
    if f.owner = 'stock' and f.connected and not v_accounts then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
      select p_org, p_location, m0, 'food_drink', 'memo_waste', round(w.pence)::bigint, 'estimate', 'stock'
      from (select sum(-m.quantity_change * m.unit_cost_exact) as pence from public.st_movements m
            where m.organisation_id = p_org and m.location_id = p_location and private.st_is_waste(m.kind, m.reason)
              and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < (m1 + 1)::timestamp at time zone 'Europe/London') w
      where w.pence is not null;
    end if;
    -- Food or drink was sold and no stock was bought by any route: that is missing, not free.
    if f.owner <> 'none'
       and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                   and r.line = 'sales_food_drink' and r.amount_pence is not null)
       and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                       and r.line like 'stock\_%')
       and not private.fin_covered(p_org, p_location, 'stock_food', m0) then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      -- a bill would be refused where Stock counts the purchases
      values (p_org, p_location, m0, 'food_drink', 'stock_food', 'missing', 
              case when v_accounts and private.fin_line_state(p_org, p_location, 'stock_food', m0) <> 'business_wide' then 'not_in_accounts'
                   when f.owner = 'stock' then 'stock_not_entered' else 'not_entered' end);
    end if;

    -- Costs that every business has: missing until entered, marked as not used here, or covered by the whole business.
    for x in select l.key from private.fin_lines l
             where l.needed and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location
                               and r.month = m0 and r.line = l.key) loop
      if private.fin_covered(p_org, p_location, x.key, m0) then continue; end if;
      if x.key <> 'wages' then
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, 'shared', x.key, 'missing',
                case when v_accounts and private.fin_line_state(p_org, p_location, x.key, m0) <> 'business_wide' then 'not_in_accounts' else 'not_entered' end);
        continue;
      end if;
      select * into f from private.fin_source(p_org, p_location, 'wages', m0);
      if f.owner = 'none' then continue; end if;
      -- Everybody who works here comes from an agency, and what that cost is entered: nobody's wages are missing. With one other person who has no hours or pay they
      -- can be: a salary that was never entered looks the same. So the month stays open until somebody who can see pay says that nothing was spent.
      v_beside := not v_accounts and f.connected
         and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.line = 'agency' and r.amount_pence is not null);
      if v_beside and (select coalesce(bool_and(coalesce(sp.employment_type = 'agency', false)), false)
              from public.employee_assignments ea join public.memberships m on m.id = ea.membership_id and m.deleted_at is null and (m.ends_on is null or m.ends_on >= m0)
              left join public.staff_profiles sp on sp.membership_id = m.id where ea.organisation_id = p_org and ea.location_id = p_location) then continue; end if;
      -- one row for each part of the business that sold something, so that no part shows a profit without wages
      foreach v_area in array array(select distinct r.area from private.fin_month_rows r
          where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.line like 'sales\_%' and r.amount_pence is not null
          union select 'shared') loop
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, v_area, 'wages', case when f.connected or v_accounts then 'missing' else 'not_connected' end,
                case when v_accounts then 'not_in_accounts' when v_beside then 'beside_agency' else 'not_entered' end);
      end loop;
    end loop;

    -- A line that is not used here is not asked for. A choice between two sources stays: there is money in both.
    delete from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
      and r.status in ('missing', 'not_connected') and private.fin_line_state(p_org, p_location, r.line, m0) = 'not_used';

    -- Costs that the business holds for this property: said here, counted there.
    for x in select l.key, case when l.key in ('stock_food', 'stock_drink') then 'food_drink' else 'shared' end as area from private.fin_lines l
             where private.fin_line_state(p_org, p_location, l.key, m0) = 'business_wide' and private.fin_covered(p_org, p_location, l.key, m0) loop
      insert into private.fin_month_rows as r (organisation_id, location_id, month, area, line, status, source)
      values (p_org, p_location, m0, x.area, x.key, 'held_by_business', 'business_wide')
      on conflict (organisation_id, location_id, month, area, line) do update set source = r.source || '_partly_held_by_business'
        where r.amount_pence is not null and private.fin_line_figure(r.line) is distinct from 'wages';
    end loop;
    -- In the property's accounts and paid by the business too: perhaps the same money. The business says which.
    if v_accounts then
      update private.fin_month_rows r set status = 'choose_source', source = 'accounts_and_business', amount_pence = null
      where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.source ~ '^accounts' and r.amount_pence is not null
        and private.fin_line_state(p_org, p_location, r.line, m0) = 'business_wide' and private.fin_covered(p_org, p_location, r.line, m0);
    end if;
  end if;

  insert into private.fin_month_runs (organisation_id, location_id, month, seen, records)
  values (p_org, p_location, m0, v_seen, v_records)
  on conflict (organisation_id, location_id, month) do update set worked_out_at = now(), seen = excluded.seen, records = excluded.records;
end;
$function$;

CREATE OR REPLACE FUNCTION private.fin_records_stamp(p_org uuid, p_location uuid, p_month date)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with t as (
    select date_trunc('month', p_month)::date as m0, (date_trunc('month', p_month) + interval '1 month')::date as m1,
           date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London' as t0,
           (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London' as t1
  ), x as (
    select concat_ws('|', r.id, r.day, r.starts_at, r.stream, r.source, r.net_pence) as v
    from t join public.sales_records r on r.organisation_id = p_org and r.day between t.m0 - 1 and t.m1
    where p_location is null or r.location_id = p_location
    union all
    -- a count up to seven days from the end of a month says what was there, less what moved in between
    select concat_ws('|', m.id, m.quantity_change, m.quantity_after, m.unit_cost_exact, m.reason, m.occurred_at, i.category)
    from t join public.st_movements m on m.organisation_id = p_org and m.occurred_at >= t.t0 - interval '8 days' and m.occurred_at < t.t1 + interval '8 days'
    join public.st_items i on i.id = m.item_id
    where p_location is null or m.location_id = p_location
    union all
    select concat_ws('|', k.id, k.status, k.category, (select sum(hashtextextended(concat_ws('|', c.id, c.quantity, c.counted_at), 0)::numeric) from public.st_stocktake_counts c where c.stocktake_id = k.id))
    from t join public.st_stocktakes k on k.organisation_id = p_org and k.submitted_at >= t.t0 - interval '15 days' and k.submitted_at < t.t1 + interval '15 days'
    where p_location is null or k.location_id = p_location
    union all
    select concat_ws('|', e.id, e.status, d.quoted_total_pence, md5(f.content::text),
                     (select sum(i.total_pence) || '/' || count(*) from public.ev_invoices i where i.event_id = e.id and i.organisation_id = p_org))
    from t join public.ev_events e on e.organisation_id = p_org and e.starts_at >= t.t0 and e.starts_at < t.t1
    left join public.ev_event_details d on d.event_id = e.id
    left join public.ev_invoice_drafts f on f.event_id = e.id and f.kind = 'final'
    where p_location is null or e.location_id = p_location
    union all
    select concat_ws('|', a.id, a.status, a.price_pence, 'vat', a.vat_rate_bp)
    from t join public.spa_appointments a on a.organisation_id = p_org and a.starts_at >= t.t0 and a.starts_at < t.t1
    where p_location is null or a.location_id = p_location
    union all
    select concat_ws('|', j.id, c.id, c.cost_pence)
    from t join public.mt_jobs j on j.organisation_id = p_org and j.fixed_at >= t.t0 and j.fixed_at < t.t1
    join public.mt_job_costs c on c.job_id = j.id
    where j.status = 'fixed' and (p_location is null or j.location_id = p_location)
  )
  select count(*) || ' ' || coalesce(sum(hashtextextended(x.v, 0)::numeric), 0) from x;
$function$;

CREATE OR REPLACE FUNCTION public.fin_profit_and_loss(p_org uuid, p_location uuid DEFAULT NULL::uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(location_id uuid, month date, area text, line text, amount_pence bigint, status text, source text, month_status text, changed_since_lock boolean, worked_out_at timestamp with time zone, lock_missing_days integer, wage_totals text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
#variable_conflict use_column
declare
  v_pay boolean;
  v_totals boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  v_totals := coalesce(private.fin_sees_wage_totals(p_org), false);
  begin
    perform private.fin_ensure(p_org, p_location, p_from, p_to, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;

  return query
  with z as (
    select x.location_id, x.month, coalesce(m.status, 'open') as status, m.rows, m.closed_at, m.missing_days, run.worked_out_at as run_at, m.status = 'locked' and w.month_id is not null as released, w.cells,
      exists (select 1 from private.fin_releases g join private.fin_months h on h.id = g.month_id where h.organisation_id = p_org and h.location_id is not distinct from x.location_id and h.month = x.month) as given_out
    from private.fin_scope(p_org, p_location, p_from, p_to) x
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month
    left join private.fin_releases w on w.month_id = m.id
    left join private.fin_month_runs run on run.organisation_id = p_org and run.location_id is not distinct from x.location_id and run.month = x.month
  ), w as materialized (
    select z.*, case when z.status = 'locked' then array(select k from jsonb_populate_recordset(null::private.fin_row, z.rows) k) end as kept,
      array(select l from private.fin_rows_of(p_org, z.location_id, z.month) l) as live
    from z
  ), c as materialized (
    select w.*,
      exists (select 1 from unnest(coalesce(w.kept, w.live)) a where a.source ~ '^accounts' or a.source = 'not_in_accounts') as accounts, w.status = 'locked' and exists (
        -- pay is left out for readers who cannot see it: "nothing has changed" could confirm a guess
        (select a.area, a.line, a.amount_pence, private.fin_status_kept(a.line, a.status) from unnest(w.kept) a where v_pay or a.line not in ('wages', 'employer_costs', 'agency', 'accounts_not_matched')
         except select b.area, b.line, b.amount_pence, private.fin_status_kept(b.line, b.status) from unnest(w.live) b)
        union all
        (select b.area, b.line, b.amount_pence, private.fin_status_kept(b.line, b.status) from unnest(w.live) b where v_pay or b.line not in ('wages', 'employer_costs', 'agency', 'accounts_not_matched')
         except select a.area, a.line, a.amount_pence, private.fin_status_kept(a.line, a.status) from unnest(w.kept) a)) as changed
    from w
  )
  select c.location_id, c.month, f.area, f.line, f.amount_pence, f.status, f.source, c.status, c.changed,
    case when c.status = 'locked' then c.closed_at else c.run_at end,
    case when c.status = 'locked' and c.location_id is not null then coalesce(cardinality(c.missing_days), 0) end, case when c.released then case when v_pay or v_totals then split_part(private.fin_release_says(c.cells), ' ', 1) else 'shown' end when c.given_out then 'ended' else 'none' end
  from c cross join lateral (
    select a.* from unnest(coalesce(c.kept, c.live)) a where v_pay
    union all
    select b.* from unnest(coalesce(c.kept, c.live)) b where not v_pay and not private.fin_is_pay(b)
    union all
    -- accounts that nobody has matched could be wages
    select b.location_id, b.month, b.area, b.line, null, 'hidden', b.line from unnest(coalesce(c.kept, c.live)) b where not v_pay and b.line = 'accounts_not_matched'
    union all
    select k.* from jsonb_populate_recordset(null::private.fin_row, c.cells) k where not v_pay and v_totals and c.released
    union all
    -- no release: the whole and every part are hidden, by place and month alone. Never by what is in them: a part with wages and nothing else would seem to have none.
    select c.location_id, c.month, a.a, 'wages', null, 'hidden', case when c.given_out then 'reopened' else 'not_released' end
    from unnest(array['all', 'rooms', 'food_drink', 'events', 'spa', 'other', 'shared']) a(a) where not v_pay and v_totals and not c.released
    union all
    select c.location_id, c.month, a.a, 'wages', null, 'hidden', 'no_wage_totals'
    from (select b.area as a from unnest(coalesce(c.kept, c.live)) b where private.fin_is_pay(b) union select 'all' from unnest(coalesce(c.kept, c.live)) b where private.fin_is_pay(b)) a where not v_pay and not v_totals
  ) f
  left join private.fin_lines l on l.key = f.line
  -- the accounts of the whole business are the whole business: nothing of its properties is added
  where p_location is not null or c.location_id is null or not exists (select 1 from c b where b.location_id is null and b.month = c.month and b.accounts)
  order by c.month, c.location_id nulls last, l.sort, f.area, f.status;
end;
$function$;

-- How the food and drink sales of a month divide: from the days when every day with sales says it, else typed for the month. Only when it adds up to p_sales.
create function private.fin_food_of_month(p_org uuid, p_location uuid, p_month date, p_sales bigint)
returns jsonb
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with m as (select date_trunc('month', p_month)::date as m0, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m1),
  d as (
    select sum(s.food_pence)::bigint as food, sum(s.drink_pence)::bigint as drink, bool_and(s.food_pence is not null and s.drink_pence is not null) as every
    from m cross join lateral private.fin_sales_of_days(p_org, p_location, m.m0, m.m1) s
    where s.stream = 'food_drink' and s.net_pence <> 0 and exists (select 1 from private.fin_day_sales x where x.location_id = p_location and x.day between m.m0 and m.m1 and x.food_pence is not null)
  )
  select x.j from (
    select 1 as n, jsonb_build_object('food_pence', d.food, 'drink_pence', d.drink, 'from', 'days') as j from d where d.every and d.food + d.drink = p_sales
    union all
    select 2, jsonb_build_object('food_pence', f.food_pence, 'drink_pence', f.drink_pence, 'from', 'typed') from m join private.fin_food_split f on f.location_id = p_location and f.organisation_id = p_org and f.month = m.m0
    where f.food_pence + f.drink_pence = p_sales) x
  order by x.n limit 1;
$$;

-- Everything behind the gross profit of one property and month, as its rows are now: kept with a closed month, like the rows.
create function private.fin_stock_month(p_org uuid, p_location uuid, p_month date)
returns jsonb
language sql stable security definer set search_path = '' set jit = 'off' as $$
  with m as (select date_trunc('month', p_month)::date as m0),
  s as (select o.owner, o.connected, coalesce((select bool_or(r.source ~ '^bills|^regular') from private.fin_rows_of(p_org, p_location, m.m0) r where r.line like 'stock\_%'), false) as billed
        from m cross join lateral private.fin_source(p_org, p_location, 'stock', m.m0) o),
  w as (
    select private.fin_stock_line(i.category) as line, coalesce(round(sum(-x.quantity_change * x.unit_cost_exact) filter (where private.st_is_waste(x.kind, x.reason))), 0)::bigint as waste,
           coalesce(round(sum(-x.quantity_change * x.unit_cost_exact) filter (where not private.st_is_waste(x.kind, x.reason))), 0)::bigint as given
    from m join public.st_movements x on x.organisation_id = p_org and x.location_id = p_location and x.kind = 'waste'
      and x.occurred_at >= m.m0::timestamp at time zone 'Europe/London' and x.occurred_at < (m.m0 + interval '1 month')::date::timestamp at time zone 'Europe/London'
    join public.st_items i on i.id = x.item_id where private.module_enabled(p_org, 'stock') group by 1
  )
  select jsonb_build_object(
    'owner', case when s.billed then 'bills' else s.owner end, 'counts', private.module_enabled(p_org, 'stock'), 'types', not (s.owner = 'stock' and s.connected), 'window_days', (private.fin_close_settings_of(p_org, p_location)).count_window_days,
    'lines', (select jsonb_object_agg(u.line, to_jsonb(u) - 'line' || jsonb_build_object('waste_pence', coalesce(w.waste, 0), 'given_pence', coalesce(w.given, 0)))
              from private.fin_stock_used(p_org, p_location, m.m0, case when s.billed or s.owner <> 'stock' then 'bills' else 'stock' end) u left join w on w.line = u.line),
    'split', private.fin_food_of_month(p_org, p_location, m.m0, (select sum(r.amount_pence)::bigint from private.fin_rows_of(p_org, p_location, m.m0) r where r.line = 'sales_food_drink')))
  from m cross join s;
$$;

create function private.fin_keep_stock()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'locked' then
    new.stock := private.fin_stock_month(new.organisation_id, new.location_id, new.month);
  elsif exists (select 1 from private.fin_latest_months(new.organisation_id) m where m.location_id = new.location_id and m.month = new.month and m.status = 'locked') then
    -- the next month started where this one ended when it was closed
    perform private.fin_mark_stale(new.organisation_id, false, new.location_id, (new.month + interval '1 month')::date, (new.month + interval '1 month')::date);
  end if;
  return new;
end;
$$;
create trigger fin_months_stock before insert on private.fin_months for each row when (new.location_id is not null) execute function private.fin_keep_stock();

-- The gross profit of food and drink for one month: for each property its rows of the profit and loss, how the stock used was worked out, how the sales divide, and
-- what arrived after a month was closed. Null location: the business itself, for accounts and bills of the whole business. lines null: closed before stock was counted.
create function public.fin_gross_profit(p_org uuid, p_location uuid, p_month date)
returns jsonb
language plpgsql security definer set search_path = '' set lock_timeout = '5s' set jit = 'off' as $$
declare m0 constant date := date_trunc('month', p_month)::date;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, m0, m0, 1);
  begin
    perform private.fin_ensure(p_org, p_location, m0, m0, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;
  return jsonb_build_object('month', m0, 'properties', (
    select coalesce(jsonb_agg(jsonb_build_object('location_id', z.location_id, 'locked', m.id is not null,
        'rows', (select coalesce(jsonb_agg(jsonb_build_object('line', r.line, 'area', r.area, 'amount_pence', r.amount_pence, 'status', r.status, 'source', r.source) order by r.line, r.area), '[]')
                 from (select * from jsonb_populate_recordset(null::private.fin_row, m.rows) union all select * from private.fin_rows_of(p_org, z.location_id, m0) where m.id is null) r
                 where r.line like 'stock\_%' or r.line = 'sales_food_drink'),
        'late', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'day', (x.occurred_at at time zone 'Europe/London')::date, 'pence', round(x.quantity_change * x.unit_cost_exact)::bigint, 'line', private.fin_stock_line(i.category))
                                           order by x.occurred_at, i.name, x.id), '[]')
                 from public.st_movements x join public.st_items i on i.id = x.item_id
                 where m.id is not null and x.organisation_id = p_org and x.location_id = z.location_id and x.recorded_at > m.closed_at and private.st_is_bought(x.kind, x.reason) and i.category <> 'cleaning'
                   and x.occurred_at >= m0::timestamp at time zone 'Europe/London' and x.occurred_at < (m0 + interval '1 month')::date::timestamp at time zone 'Europe/London'))
      || case when z.location_id is null then '{}' when m.id is null then private.fin_stock_month(p_org, z.location_id, m0) else coalesce(m.stock, '{}') end
      order by z.location_id nulls last), '[]')
    from private.fin_scope(p_org, p_location, m0, m0) z
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from z.location_id and m.month = z.month and m.status = 'locked'));
end;
$$;

-- p_pence null: take the value away. p_was_pence: what the person had in front of them (null: nothing).
create function public.fin_save_stock_value(p_org uuid, p_location uuid, p_line text, p_on date, p_pence bigint, p_was_pence bigint default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_now bigint; s record; v_next constant date := p_on + 1;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_day(p_on);
  if p_line is null or p_line not in ('stock_food', 'stock_drink', 'stock_other') then raise exception 'Choose food, drink or other goods.' using errcode = '22023'; end if;
  if p_on is null or extract(day from v_next) <> 1 or p_on >= private.org_today(p_org) then raise exception 'Choose the last day of a month that is over.' using errcode = '22023'; end if;
  if p_pence not between 0 and 100000000000 then raise exception 'Enter what the stock was worth without VAT, £0 or more.' using errcode = '22023'; end if;
  perform private.fin_lock(p_org);
  select * into s from private.fin_source(p_org, p_location, 'stock', p_on);
  if p_pence is not null and s.owner = 'stock' and s.connected then raise exception 'Your stock is counted in Stock. Count it there.' using errcode = '22023'; end if;
  -- it is the end of one month and the start of the next
  perform private.fin_check_open(p_org, p_location, v_next, v_next);
  if exists (select 1 from private.fin_latest_months(p_org) m where m.location_id = p_location and m.month = date_trunc('month', p_on)::date and m.status = 'locked' and m.stock #>> array['lines', p_line, 'end_state'] in ('counted', 'typed')) then
    perform private.fin_check_open(p_org, p_location, p_on, p_on);
  end if;
  select x.pence into v_now from private.fin_stock_values x where x.location_id = p_location and x.line = p_line and x.on_day = p_on;
  if v_now is distinct from p_was_pence and v_now is distinct from p_pence then
    raise exception 'Someone changed this amount after you opened the page. Look at what is saved now, then save again.' using errcode = '22023';
  end if;
  if v_now is not distinct from p_pence then return; end if;
  if p_pence is null then
    delete from private.fin_stock_values x where x.location_id = p_location and x.line = p_line and x.on_day = p_on;
  else
    perform private.fin_check_closed(p_org, p_location, date_trunc('month', p_on)::date);
    insert into private.fin_stock_values (organisation_id, location_id, line, on_day, pence, entered_by) values (p_org, p_location, p_line, p_on, p_pence, (select auth.uid()))
    on conflict (location_id, line, on_day) do update set pence = excluded.pence, entered_by = excluded.entered_by, updated_at = now();
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, p_on, v_next);
  perform private.fin_audit(p_org, case when p_pence is null then 'delete' when v_now is null then 'insert' else 'update' end, 'fin_stock_values', p_location, array[p_line]);
end;
$$;

-- Both null: take it away.
create function public.fin_save_food_split(p_org uuid, p_location uuid, p_month date, p_food_pence bigint, p_drink_pence bigint)
returns void
language plpgsql security definer set search_path = '' set lock_timeout = '5s' as $$
declare m0 constant date := date_trunc('month', p_month)::date; v_sales bigint; v_found boolean;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_months(p_org, m0, m0, 1);
  if (p_food_pence is null) <> (p_drink_pence is null) or p_food_pence not between 0 and 100000000000 or p_drink_pence not between 0 and 100000000000 then
    raise exception 'Enter food and drink, without VAT, £0 or more.' using errcode = '22023';
  end if;
  begin
    perform private.fin_ensure(p_org, p_location, m0, m0, null);
  exception when lock_not_available then
    raise exception 'Finance is working out these months. Try again in a moment.' using errcode = '55P03';
  end;
  perform private.fin_lock(p_org);
  perform private.fin_check_open(p_org, p_location, m0, m0);
  if p_food_pence is not null then
    select sum(r.amount_pence) into v_sales from private.fin_rows_of(p_org, p_location, m0) r where r.line = 'sales_food_drink';
    if v_sales is null then raise exception 'Enter the food and drink sales of this month first.' using errcode = '22023'; end if;
    if p_food_pence + p_drink_pence <> v_sales then
      raise exception 'Food and drink have to add up to the sales of the month: £%.', to_char(v_sales / 100.0, 'FM999,999,999,990.00') using errcode = '22023';
    end if;
  end if;
  delete from private.fin_food_split f where f.location_id = p_location and f.month = m0;
  v_found := found;
  if p_food_pence is not null then
    insert into private.fin_food_split (organisation_id, location_id, month, food_pence, drink_pence, entered_by) values (p_org, p_location, m0, p_food_pence, p_drink_pence, (select auth.uid()));
  elsif not v_found then return;
  end if;
  perform private.fin_audit(p_org, case when p_food_pence is null then 'delete' when v_found then 'update' else 'insert' end, 'fin_food_split', p_location, array['food_pence', 'drink_pence']);
end;
$$;

-- The day by which stock has to be counted, in the last five days of the month, where the business counts it and hasn't yet. Null: nothing to do.
create function private.fin_stock_due_on(p_org uuid, p_location uuid, p_today date)
returns date
language sql stable security definer set search_path = '' as $$
  select x.last from (select (date_trunc('month', p_today) + interval '1 month - 1 day')::date as last) x
  cross join lateral private.fin_source(p_org, p_location, 'stock', p_today) s
  where p_today > x.last - 5 and s.owner = 'stock' and s.connected
    -- a business that has signed a count lately is one that counts
    and exists (select 1 from public.st_stocktakes k where k.organisation_id = p_org and k.location_id = p_location and k.status = 'approved' and k.submitted_at > x.last - 100 and coalesce(k.category, 'food') <> 'cleaning')
    and not exists (select 1 from public.st_stocktakes k where k.organisation_id = p_org and k.location_id = p_location and k.status in ('submitted', 'approved') and coalesce(k.category, 'food') <> 'cleaning'
                      and (k.submitted_at at time zone 'Europe/London')::date between x.last - (private.fin_close_settings_of(p_org, p_location)).count_window_days and x.last);
$$;

create function public.fin_stock_due(p_org uuid)
returns table (location_id uuid, count_by date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then raise exception 'You do not have permission to do that.' using errcode = '42501'; end if;
  return query select l.id, d.on_day from public.locations l cross join lateral (select private.fin_stock_due_on(p_org, l.id, private.org_today(p_org)) as on_day) d
               where l.organisation_id = p_org and l.archived_at is null and d.on_day is not null and l.id in (select private.fin_locations(p_org)) order by l.name, l.id;
end;
$$;

revoke all on function private.fin_stock_line(text), private.st_is_bought(text, text), private.fin_status_kept(text, text), private.fin_stock_delivered(uuid, uuid, date), private.fin_stock_ends(uuid, uuid, text, date),
  private.fin_stock_used(uuid, uuid, date, text), private.fin_bill_stock_rows(uuid, uuid, date), private.fin_food_of_month(uuid, uuid, date, bigint), private.fin_stock_month(uuid, uuid, date), private.fin_keep_stock(),
  private.fin_stock_due_on(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.fin_gross_profit(uuid, uuid, date), public.fin_save_stock_value(uuid, uuid, text, date, bigint, bigint), public.fin_save_food_split(uuid, uuid, date, bigint, bigint), public.fin_stock_due(uuid) from public, anon;
grant execute on function public.fin_gross_profit(uuid, uuid, date), public.fin_save_stock_value(uuid, uuid, text, date, bigint, bigint), public.fin_save_food_split(uuid, uuid, date, bigint, bigint), public.fin_stock_due(uuid) to authenticated;

-- Months worked out before this are worked out again when somebody looks: stock from bills is an estimate from now on.
insert into private.fin_month_changes (organisation_id, location_id, everywhere, from_month, to_month)
select distinct r.organisation_id, null::uuid, true, date '2000-01-01', date '2100-01-01' from private.fin_month_runs r
on conflict (organisation_id, location_id, everywhere, from_month, to_month) do update set number = excluded.number;
