-- Taventra Hub · Finance Part 1 (4/8): a month worked out from Taventra's own records (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 4.
--
--  * private.fin_month_rows: one stored row for each property, month, area and line. Whole pence without
--    VAT, rounded half away from zero once per row. No row = nothing to report; a row without an amount says
--    why: missing, not_connected, choose_source or held_by_business. A missing figure is never stored as £0.
--  * Rows are kept whole here. What a reader without pay access may see is decided when reading (6/7).
--  * One source per figure, property and month: the owner chosen in Finance settings. While the business has not
--    chosen, whichever has figures counts; when bills and a module both have them the row says "choose_source" and
--    names both, and has no amount. The same goes for a cost of the whole business (stock, cleaning, repairs, wages,
--    agency) when a module counted that figure at any property in that month. Two real systems for one sales figure
--    are never added either; when a till is replaced, each day has the till chosen for that day.
--  * Sales typed for the month (private.fin_sales) follow the same rule: chosen, they are the only source; not chosen,
--    they count alone, and beside takings, events or treatments the row says choose_source (typed_and_takings, ...).
--  * Practice data (mock_%) never counts.
--  * Trading day: an hour of sales belongs to the London day it falls in after taking off the time the trading
--    day ends (05:00 to start with). An end from midday onwards means that evening. Typed and whole-day
--    takings keep their day, and typed takings count on the trading days that no system covers. Events,
--    treatments, deliveries and repairs count on their London day.
--  * Events: every invoice of a completed event, less credits. Paid in full by deposits counts; with only an interim
--    invoice it is an estimate. A confirmed event or a booked treatment that is more than a day past and was never
--    marked as completed makes the figure an estimate with the source events_not_completed or spa_not_completed.
--  * Stock is what was bought, not what was used: there is no month-end count yet, so its status is "estimate".
--    Credit notes for stock come off it. Deliveries without a cost: missing if none has one, else an estimate with the
--    source stock_some_costs_missing. Repairs from Maintenance are an estimate too: it is not recorded whether they
--    include VAT.
--  * Costs every business has are "missing" until entered, marked as not used, or covered: the business has said that
--    a cost of the whole business covers this property AND there is one that month (private.fin_not_used). Then the
--    property has a row "held_by_business" without an amount, or its own part with a source that ends in
--    _partly_held_by_business: its profit is before that cost.
--  * Days without takings are looked for in each type of sales on its own (private.fin_days_without_takings).
--  * Waste and one-off costs are memos: they are already inside other lines.
--  * One person at a time works months out for a business (private.fin_refresh_key); saving does not wait for it.
--  * private.fin_wage_rows is empty here and completed in 5/7; private.fin_account_rows in 7/7.
--  * Accounts from a file (7/7) are the final figures of a property, or of the business itself, for a month. That month
--    then has nothing else: no takings, bills or hours are added. What the accounts do not have is missing with the source
--    not_in_accounts. Accounts that nobody has matched are one row, accounts_not_matched, as a cost.
-- Tests: supabase/tests/fin_month_test.sql.

create table private.fin_month_rows (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  month date not null check (extract(day from month) = 1),
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  line text not null references private.fin_lines (key),
  amount_pence bigint,
  status text not null check (status in ('ok', 'missing', 'not_connected', 'choose_source', 'estimate', 'held_by_business')),
  source text not null,
  worked_out_at timestamptz not null default now(),
  constraint fin_month_rows_amount_check check ((amount_pence is null) = (status in ('missing', 'not_connected', 'choose_source', 'held_by_business'))),
  constraint fin_month_rows_once unique nulls not distinct (organisation_id, location_id, month, area, line),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_month_rows_location_idx on private.fin_month_rows (location_id, organisation_id);
create index fin_month_rows_line_idx on private.fin_month_rows (line);

create table private.fin_closed_days (
  location_id uuid not null,
  day date not null,
  organisation_id uuid not null,
  reason text not null check (char_length(btrim(reason)) between 2 and 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (location_id, day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
create index fin_closed_days_location_idx on private.fin_closed_days (location_id, organisation_id);
create index fin_closed_days_created_by_idx on private.fin_closed_days (created_by);

-- The months in which a property, or the people without a property, ever had an amount of pay when they were worked out. Only that
-- fact: no amount, no name, no property. Nothing removes a row but the end of the business: the business's own pay stays hidden in
-- that month for readers without pay access (6/7), whoever moves a start date or a shift away afterwards.
create table private.fin_pay_months (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  primary key (organisation_id, month)
);

alter table private.fin_month_rows enable row level security;
alter table private.fin_closed_days enable row level security;
alter table private.fin_pay_months enable row level security;
revoke all on private.fin_month_rows, private.fin_closed_days, private.fin_pay_months from public, anon, authenticated;

create function private.fin_trading_day(p_at timestamptz, p_ends time)
returns date
language sql immutable set search_path = '' as $$
  select ((p_at at time zone 'Europe/London') - (p_ends - time '00:00')
          + case when p_ends >= time '12:00' then interval '1 day' else interval '0' end)::date;
$$;

-- Takings that can count, for each trading day: the till chosen for that day, real systems before typed, hours before
-- the same system's day total. chosen is false when no till was chosen for that day: then every real system is
-- returned, and the caller refuses to add two.
create function private.fin_takings(p_org uuid, p_location uuid, p_stream text, p_from date, p_to date, p_ends time)
returns table (day date, source text, net_pence bigint, chosen boolean, covers integer)
language sql stable security definer set search_path = '' as $$
  with r as (
    select coalesce(private.fin_trading_day(s.starts_at, p_ends), s.day) as day, s.starts_at, s.source, s.net_pence, s.covers,
      bool_or(s.starts_at is not null) over (partition by s.day, s.source) as has_hours
    from public.sales_records s
    where s.organisation_id = p_org and s.location_id = p_location and s.stream = p_stream and s.net_pence is not null
      and s.source !~ '^mock_' and s.day between p_from - 1 and p_to + 1
  ), k as (
    select r.*, c.provider is not null as chosen, bool_or(r.source <> 'manual') over (partition by r.day) as has_system
    from r left join lateral (select x.provider from private.fin_sources x
                              where x.location_id = p_location and x.figure = 'sales_' || p_stream and x.from_day <= r.day
                              order by x.from_day desc limit 1) c on true
    where r.day between p_from and p_to and not (r.has_hours and r.starts_at is null)
      and (c.provider is null or r.source in ('manual', c.provider))
  )
  select k.day, k.source, k.net_pence, k.chosen, k.covers from k where not (k.has_system and k.source = 'manual');
$$;

-- One row of a profit and loss, as it is stored, kept when a month is locked, and returned.
create type private.fin_row as (
  location_id uuid, month date, area text, line text, amount_pence bigint, status text, source text);
revoke all on type private.fin_row from public;

-- Whether an amount could be somebody's pay. An agency's own bill is not: private.fin_bills shows it already.
create function private.fin_is_pay(p private.fin_row)
returns boolean
language sql immutable set search_path = '' as $$
  select p.amount_pence is not null and (p.line in ('wages', 'employer_costs', 'accounts_not_matched')
    or (p.line = 'agency' and p.source ~ '^(clock|accounts)'));
$$;

-- Wages, employer costs and agency from clocked hours and pay: completed in 5/7.
create function private.fin_wage_rows(p_org uuid, p_location uuid, p_month date)
returns table (area text, line text, pence bigint, status text, source text)
language sql stable security definer set search_path = '' as $$
  select null::text, null::text, null::bigint, null::text, null::text where false;
$$;

-- How many people the pay of one property and month is for; no names and no amounts. Completed in 5/7.
create function private.fin_pay_people(p_org uuid, p_location uuid, p_month date)
returns integer[]
language sql stable security definer set search_path = '' as $$ select null::integer[]; $$;

-- What Stock or Maintenance counted for one figure in one month, whoever owns the figure.
create function private.fin_module_rows(p_org uuid, p_location uuid, p_month date, p_figure text)
returns setof private.fin_row
language plpgsql stable security definer set search_path = '' set jit = 'off' as $$
declare
  t0 constant timestamptz := date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London';
  t1 constant timestamptz := (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London';
begin
  if p_figure in ('stock', 'cleaning') then
    return query
    select p_location, p_month, case when d.line = 'cleaning' then 'shared' else 'food_drink' end, d.line,
           nullif(round(d.pence), 0)::bigint, case when round(d.pence) = 0 then 'missing' else 'estimate' end,
           case when d.no_cost and round(d.pence) <> 0 then 'stock_some_costs_missing' else 'stock' end
    from (select case i.category when 'food' then 'stock_food' when 'alcohol' then 'stock_drink' when 'soft_drinks' then 'stock_drink'
                                 when 'cleaning' then 'cleaning' else 'stock_other' end as line,
                 sum(m.quantity_change * coalesce(m.unit_cost_pence, 0)) as pence,
                 bool_or(coalesce(m.unit_cost_pence, 0) = 0 and m.quantity_change > 0) as no_cost
          from public.st_movements m join public.st_items i on i.id = m.item_id
          where m.organisation_id = p_org and m.location_id = p_location and m.kind = 'delivery' and m.occurred_at >= t0 and m.occurred_at < t1
            and (i.category = 'cleaning') = (p_figure = 'cleaning')
          group by 1) d;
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
$$;

-- Events and treatments of one month. pence null: nothing can be counted.
create function private.fin_booked_sales(p_org uuid, p_location uuid, p_month date, p_owner text)
returns table (pence numeric, status text, source text)
language sql stable security definer set search_path = '' as $$
  with t as (
    select date_trunc('month', p_month)::date::timestamp at time zone 'Europe/London' as t0,
           (date_trunc('month', p_month) + interval '1 month')::date::timestamp at time zone 'Europe/London' as t1
  ), e as (
    -- A final invoice is only what was left to pay, so every invoice of the event is added, less credits.
    -- Paid in full by deposits: no final invoice can be made, and nothing is left to invoice.
    select e.status = 'completed' as done, coalesce(i.net, 0) as net,
      case when coalesce(i.final, false) or i.gross >= v.value then 'ok' when i.interim then 'estimate' end as billed
    from t cross join public.ev_events e
    left join lateral (
      select sum(case when x.kind = 'credit' then -1 else 1 end * coalesce((x.content -> 'vat' ->> 'net_pence')::numeric, x.total_pence)) as net,
             sum(case when x.kind = 'credit' then -1 else 1 end * x.total_pence) as gross,
             bool_or(x.kind = 'final') as final, bool_or(x.kind = 'interim') as interim
      from public.ev_invoices x where x.event_id = e.id and x.organisation_id = p_org) i on true
    left join lateral (
      -- what the event costs the client: the final invoice being prepared, else the quote
      select nullif(coalesce(
        (select sum((l ->> 'price_pence')::numeric * (l ->> 'quantity')::numeric) from public.ev_invoice_drafts d
         cross join lateral jsonb_array_elements(case when jsonb_typeof(d.content -> 'lines') = 'array' then d.content -> 'lines' else '[]' end) l
         where d.event_id = e.id and d.kind = 'final'),
        (select q.quoted_total_pence from public.ev_event_details q where q.event_id = e.id)), 0) as value) v on true
    where p_owner = 'events' and e.organisation_id = p_org and e.location_id = p_location and e.starts_at >= t.t0 and e.starts_at < t.t1
      and (e.status = 'completed' or (e.status = 'confirmed' and e.ends_at < now() - interval '1 day'))
    union all
    select a.status = 'completed', coalesce(a.price_pence * 10000.0 / (10000 + a.vat_rate_bp), 0),
      case when a.price_pence is not null and a.vat_rate_bp is not null then 'ok' end
    from t cross join public.spa_appointments a
    left join public.integration_connections c on c.id = a.connection_id
    where p_owner = 'spa' and a.organisation_id = p_org and a.location_id = p_location and a.starts_at >= t.t0 and a.starts_at < t.t1
      and (a.status = 'completed' or (a.status in ('booked', 'checked_in') and a.ends_at < now() - interval '1 day'))
      -- a treatment from an outside system counts only while we know that system is a real one
      and (a.source <> 'integration' or c.provider !~ '^mock_')
  )
  select case when not x.bad and x.known then x.net end,
    case when x.bad or not x.known then 'missing' when x.guess or x.late then 'estimate' else 'ok' end,
    case when x.late then p_owner || '_not_completed' else p_owner end
  from (select sum(e.net) filter (where e.billed is not null) as net, bool_or(e.done and e.billed is null) as bad,
               bool_or(e.billed is not null) as known, bool_or(e.billed = 'estimate') as guess, bool_or(not e.done) as late,
               count(*) as n from e) x
  where x.n > 0;
$$;

-- The business has said that a cost line is not entered here: not used, or covered by a cost of the whole business that month.
-- Completed in 7/7, when accounts can be imported.
create function private.fin_has_accounts(p_org uuid, p_location uuid, p_month date)
returns boolean
language sql stable security definer set search_path = '' as $$ select false; $$;

-- How many people the wages in those accounts are for: null when nobody has said. (7/7)
create function private.fin_account_people(p_org uuid, p_location uuid, p_month date)
returns integer
language sql stable security definer set search_path = '' as $$ select null::integer; $$;

create function private.fin_account_rows(p_org uuid, p_location uuid, p_month date)
returns setof private.fin_row
language sql stable security definer set search_path = '' as $$ select * from unnest('{}'::private.fin_row[]); $$;

create function private.fin_covered(p_org uuid, p_location uuid, p_line text, p_month date)
returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.fin_line_state(p_org, p_location, p_line, p_month) when 'not_used' then true
    when 'business_wide' then case when private.fin_has_accounts(p_org, null, p_month)
      then exists (select 1 from private.fin_account_rows(p_org, null, p_month) a where a.line = p_line)
      else exists (select 1 from private.fin_cost_rows(p_org, null, p_month) c where c.line = p_line) end
    else false end;
$$;

create function private.fin_work_out_month(p_org uuid, p_location uuid, p_month date)
returns void
language plpgsql security definer set search_path = '' set jit = 'off' as $$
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
      v_out := v_out || array(select row(p_location, m0, k.area, k.line, k.pence, 'ok', k.source)::private.fin_row
                              from private.fin_cost_rows(p_org, p_location, m0) k where private.fin_line_figure(k.line) = x.figure);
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
                   where private.fin_line_figure(h.line) = x.figure and h.credit_pence <> 0 and (x.figure = 'stock' or not f.chosen)) k on k.area = r.area and k.line = r.line);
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
      from (select sum(-m.quantity_change * coalesce(m.unit_cost_pence, 0)) as pence from public.st_movements m
            where m.organisation_id = p_org and m.location_id = p_location and m.kind = 'waste'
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
      -- one row for each part of the business that sold something, so that no part shows a profit without wages
      foreach v_area in array array(select distinct r.area from private.fin_month_rows r
          where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.line like 'sales\_%' and r.amount_pence is not null
          union select 'shared') loop
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, v_area, 'wages', case when f.connected or v_accounts then 'missing' else 'not_connected' end,
                case when v_accounts then 'not_in_accounts' else 'not_entered' end);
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

  insert into private.fin_month_runs (organisation_id, location_id, month, seen, records, pay_people)
  values (p_org, p_location, m0, v_seen, v_records, private.fin_pay_people(p_org, p_location, m0))
  on conflict (organisation_id, location_id, month) do update set worked_out_at = now(), seen = excluded.seen, records = excluded.records, pay_people = excluded.pay_people;
  -- people with pay by the clock, or typed or uploaded pay of a property (private.fin_is_pay)
  insert into private.fin_pay_months (organisation_id, month)
  select p_org, m0
  where exists (select 1 from private.fin_month_runs r where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.pay_people[67] > 0)
     or (p_location is not null and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
           and private.fin_is_pay(row(r.location_id, r.month, r.area, r.line, r.amount_pence, r.status, r.source)::private.fin_row)))
  on conflict do nothing;
end;
$$;

-- The properties and months to work out or read. p_location null: the business itself and every property.
-- A property that closed for good is left out from the month after.
create function private.fin_scope(p_org uuid, p_location uuid, p_from date, p_to date)
returns table (location_id uuid, month date)
language sql stable security definer set search_path = '' as $$
  select p.id, g::date
  from (select l.id, l.archived_at from public.locations l where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        union all select null::uuid, null::timestamptz where p_location is null) p
  cross join generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') g
  where p.archived_at is null or p.archived_at >= g;
$$;

-- Works out the months that were never worked out, are out of date, or are older than p_older.
-- p_location null: the business itself and every property. Returns how many were worked out.
create function private.fin_ensure(p_org uuid, p_location uuid, p_from date, p_to date, p_older interval)
returns integer
language plpgsql security definer set search_path = '' as $$
declare x record; n integer := 0;
begin
  for x in
    select z.location_id as id, z.month from private.fin_scope(p_org, p_location, p_from, p_to) z order by z.month, z.location_id nulls last
  loop
    if private.fin_is_fresh(p_org, x.id, x.month, p_older) then continue; end if;
    perform pg_advisory_xact_lock(private.fin_refresh_key(p_org));
    -- someone else may have done it while we waited
    if private.fin_is_fresh(p_org, x.id, x.month, p_older) then continue; end if;
    perform private.fin_work_out_month(p_org, x.id, x.month);
    n := n + 1;
  end loop;
  return n;
end;
$$;

create function private.fin_check_months(p_org uuid, p_from date, p_to date, p_most integer)
returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.fin_check_day(p_from), private.fin_check_day(p_to);
  if p_from is null or p_to is null or date_trunc('month', p_to) < date_trunc('month', p_from)
     or date_trunc('month', p_to) >= date_trunc('month', p_from) + make_interval(months => p_most)
     or date_trunc('month', p_to) > date_trunc('month', private.org_today(p_org)) then
    raise exception 'Choose up to % months, none of them in the future.', p_most using errcode = '22023';
  end if;
end;
$$;

-- One month at a time: the app asks for each month in turn. 'worked_out'; 'recent': worked out less than 15 minutes ago
-- (2 minutes when forced), and no cost, takings, stock, event, treatment or repair has changed since; 'running': somebody else is doing it, ask again in a moment.
create function public.fin_refresh(p_org uuid, p_location uuid, p_month date, p_force boolean default false)
returns text
language plpgsql security definer set search_path = '' as $$
declare v_older constant interval := case when coalesce(p_force, false) then interval '2 minutes' else interval '15 minutes' end;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_month, p_month, 1);
  if not exists (select 1 from private.fin_scope(p_org, p_location, p_month, p_month) z where not private.fin_is_fresh(p_org, z.location_id, z.month, v_older)) then
    return 'recent';
  end if;
  if not pg_try_advisory_xact_lock(private.fin_refresh_key(p_org)) then return 'running'; end if;
  perform private.fin_ensure(p_org, p_location, p_month, p_month, v_older);
  return 'worked_out';
end;
$$;

-- Days up to yesterday, not marked closed, without takings of a type of sales that is normally sold on them. Only types that
-- takings count here, and that had takings before, were chosen, or (nothing ever recorded) all of them.
-- Which days are normal for a type: the 8 weeks before the month if it was sold in 4 different weeks of them, else the month
-- itself on the same condition. A day of the week is normal when the type was sold on at least half of them, counted from its
-- first sale there, without closed days. With less than that to go by, every day is: a gap is asked about, never assumed.
create function private.fin_days_without_takings(p_org uuid, p_location uuid, p_month date)
returns table (day date, sales text[])
language sql stable security definer set search_path = '' as $$
  with t as (
    select date_trunc('month', p_month)::date as m0,
      least((date_trunc('month', p_month) + interval '1 month - 1 day')::date, private.org_today(p_org) - 1) as last_day,
      (private.fin_settings_of(p_org)).day_ends_at as ends_at
  ), closed as (
    select c.day from private.fin_closed_days c where c.location_id = p_location
  ), had as (
    select distinct r.stream as k from public.sales_records r
    where r.organisation_id = p_org and r.location_id = p_location and r.source !~ '^mock_' and r.net_pence is not null
  ), counted as (
    -- without the Rota module takings are not the usual source: they matter in the months that have them
    select u.k, u.n, f.owner = 'takings' and (f.chosen or u.k in (select had.k from had)
      or not (exists (select 1 from had) or exists (select 1 from private.fin_sales s where s.organisation_id = p_org and s.location_id = p_location))) as asked
    from t cross join unnest(array['rooms', 'food_drink', 'events', 'spa', 'other']) with ordinality u(k, n)
    cross join lateral private.fin_source(p_org, p_location, 'sales_' || u.k, t.m0) f
    where (f.owner = 'takings' or (f.owner = 'typed' and not f.chosen))
      and (f.chosen or not exists (select 1 from private.fin_sales s where s.location_id = p_location and s.figure = 'sales_' || u.k and s.month = t.m0))
  ), sold as materialized (
    select distinct c.k, x.day from t cross join counted c
    cross join lateral private.fin_takings(p_org, p_location, c.k, t.m0 - 56, t.last_day, t.ends_at) x
  ), kinds as (
    select c.k, c.n, w.a, case when w.a < t.m0 then t.m0 - 1 else t.last_day end as b
    from t cross join counted c
    cross join lateral (
      select case when count(distinct date_trunc('week', s.day)) filter (where s.day < t.m0) >= 4 then min(s.day) filter (where s.day < t.m0)
                  when count(distinct date_trunc('week', s.day)) filter (where s.day >= t.m0) >= 4 then min(s.day) filter (where s.day >= t.m0) end as a,
             count(*) filter (where s.day >= t.m0) > 0 as this_month
      from sold s where s.k = c.k) w
    where c.asked or w.this_month
  ), unusual as (
    select k.k, extract(isodow from g) as weekday
    from kinds k cross join lateral generate_series(k.a, k.b, interval '1 day') g
    left join sold s on s.k = k.k and s.day = g::date
    where g::date not in (select closed.day from closed)
    group by k.k, extract(isodow from g) having 2 * count(s.day) < count(*)
  )
  select g::date, array_agg('sales_' || k.k order by k.n)
  from t cross join generate_series(t.m0, t.last_day, interval '1 day') g cross join kinds k
  where g::date not in (select closed.day from closed)
    and not exists (select 1 from sold s where s.k = k.k and s.day = g::date)
    and not exists (select 1 from unusual u where u.k = k.k and u.weekday = extract(isodow from g))
  group by g order by g;
$$;

-- sales: which types have no takings that day (sales_rooms, ...).
create function public.fin_missing_days(p_org uuid, p_location uuid, p_month date)
returns table (day date, sales text[])
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_month, p_month, 1);
  -- takings do not count in a month that comes from the accounts
  return query select d.day, d.sales from private.fin_days_without_takings(p_org, p_location, p_month) d
               where not private.fin_has_accounts(p_org, p_location, p_month);
end;
$$;

-- p_reason null: the day was open after all.
create function public.fin_set_closed_day(p_org uuid, p_location uuid, p_day date, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_location is null or p_day is null then raise exception 'Choose a property and a day.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
  perform private.fin_check_day(p_day);
  if p_reason is null then
    delete from private.fin_closed_days c where c.location_id = p_location and c.day = p_day;
  else
    insert into private.fin_closed_days (location_id, day, organisation_id, reason, created_by)
    values (p_location, p_day, p_org, btrim(p_reason), (select auth.uid()))
    on conflict (location_id, day) do update set reason = excluded.reason, created_by = excluded.created_by;
  end if;
  perform private.fin_mark_stale(p_org, false, p_location, p_day, p_day);
  perform private.fin_audit(p_org, 'update', 'fin_closed_days', p_location, array['day', 'reason']);
exception
  when check_violation then
    raise exception 'Say why the property was closed, in up to 200 letters.' using errcode = '22023';
end;
$$;

revoke all on function private.fin_is_pay(private.fin_row), private.fin_trading_day(timestamptz, time), private.fin_takings(uuid, uuid, text, date, date, time),
  private.fin_wage_rows(uuid, uuid, date), private.fin_pay_people(uuid, uuid, date), private.fin_module_rows(uuid, uuid, date, text), private.fin_booked_sales(uuid, uuid, date, text),
  private.fin_covered(uuid, uuid, text, date), private.fin_has_accounts(uuid, uuid, date), private.fin_account_people(uuid, uuid, date), private.fin_account_rows(uuid, uuid, date), private.fin_work_out_month(uuid, uuid, date), private.fin_ensure(uuid, uuid, date, date, interval),
  private.fin_scope(uuid, uuid, date, date), private.fin_check_months(uuid, date, date, integer), private.fin_days_without_takings(uuid, uuid, date),
  public.fin_refresh(uuid, uuid, date, boolean), public.fin_missing_days(uuid, uuid, date),
  public.fin_set_closed_day(uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function public.fin_refresh(uuid, uuid, date, boolean), public.fin_missing_days(uuid, uuid, date),
  public.fin_set_closed_day(uuid, uuid, date, text) to authenticated;
