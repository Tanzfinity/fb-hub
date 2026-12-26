-- Taventra Hub · Finance Part 1 (4/6): a month worked out from Taventra's own records (26/12/2026).
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 4.
--
--  * private.fin_month_rows: one stored row for each property, month, area and line. Whole pence without
--    VAT, rounded half away from zero once per row. No row = nothing to report; a row without an amount says
--    why: missing, not_connected or choose_source. A missing figure is never stored as £0.
--  * Rows are kept whole here. What a reader without pay access may see is decided when reading (6/6).
--  * One source per line, property and month: the owner chosen in Finance settings. Two real systems for one
--    sales figure are never added: the business chooses one. A bill or regular cost replaces the estimate
--    from Stock for cleaning materials.
--  * Practice data (mock_%) never counts.
--  * Trading day: an hour of sales belongs to the London day it falls in after taking off the time the trading
--    day ends (05:00 to start with). An end from midday onwards means that evening. Typed and whole-day
--    takings keep their day. Events, treatments, deliveries and repairs count on their London day.
--  * Stock is purchases, not stock used: there is no month-end count yet, so its status is "estimate".
--    Repairs from Maintenance are an estimate too: it is not recorded whether they include VAT.
--  * Waste and one-off costs are memos: they are already inside other lines.
--  * private.fin_wage_rows is empty here and completed in 5/6.
-- Tests: supabase/tests/fin_month_test.sql.

create table private.fin_month_rows (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid,                       -- null = the business itself
  month date not null check (extract(day from month) = 1),
  area text not null check (area in ('rooms', 'food_drink', 'events', 'spa', 'other', 'shared')),
  line text not null references private.fin_lines (key),
  amount_pence bigint,
  people integer,
  status text not null check (status in ('ok', 'missing', 'not_connected', 'choose_source', 'estimate')),
  source text not null,
  worked_out_at timestamptz not null default now(),
  constraint fin_month_rows_amount_check check ((amount_pence is null) = (status in ('missing', 'not_connected', 'choose_source'))),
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

alter table private.fin_month_rows enable row level security;
alter table private.fin_closed_days enable row level security;
revoke all on private.fin_month_rows, private.fin_closed_days from public, anon, authenticated;

create function private.fin_trading_day(p_at timestamptz, p_ends time)
returns date
language sql immutable set search_path = '' as $$
  select ((p_at at time zone 'Europe/London') - (p_ends - time '00:00')
          + case when p_ends >= time '12:00' then interval '1 day' else interval '0' end)::date;
$$;

-- Takings that can count, for each trading day: real systems before typed, hours before the same system's
-- day total. p_provider null: every real system (the caller refuses the sum of two).
create function private.fin_takings(p_org uuid, p_location uuid, p_stream text, p_provider text, p_from date, p_to date, p_ends time)
returns table (day date, source text, net_pence bigint)
language sql stable security definer set search_path = '' as $$
  with r as (
    select s.day as calendar_day, s.starts_at, s.source, s.net_pence,
      bool_or(s.starts_at is not null) over (partition by s.day, s.source) as has_hours,
      bool_or(s.source <> 'manual') over (partition by s.day) as has_system
    from public.sales_records s
    where s.organisation_id = p_org and s.location_id = p_location and s.stream = p_stream and s.net_pence is not null
      and s.source !~ '^mock_' and s.day between p_from - 1 and p_to + 1
      and (p_provider is null or s.source in ('manual', p_provider))
  ), d as (
    select coalesce(private.fin_trading_day(r.starts_at, p_ends), r.calendar_day) as day, r.source, r.net_pence
    from r
    where not (r.has_system and r.source = 'manual') and not (r.has_hours and r.starts_at is null)
  )
  select d.day, d.source, d.net_pence from d where d.day between p_from and p_to;
$$;

-- Wages, employer costs and agency from clocked hours and pay: completed in 5/6.
create function private.fin_wage_rows(p_org uuid, p_location uuid, p_month date)
returns table (area text, line text, pence bigint, people integer, status text, source text)
language sql stable security definer set search_path = '' as $$
  select null::text, null::text, null::bigint, null::integer, null::text, null::text where false;
$$;

create function private.fin_work_out_month(p_org uuid, p_location uuid, p_month date)
returns void
language plpgsql security definer set search_path = '' set jit = 'off' as $$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  m1 constant date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  t0 constant timestamptz := m0::timestamp at time zone 'Europe/London';
  t1 constant timestamptz := (m1 + 1)::timestamp at time zone 'Europe/London';
  s private.fin_settings := private.fin_settings_of(p_org);
  x record;
  f record;
  v_sum numeric;
  v_n integer;
  v_bad integer;
  v_systems integer;
  v_ever text[];
  v_closed boolean;
  v_area text;
  v_status text;
begin
  perform private.fin_lock(p_org);
  delete from private.fin_month_rows r where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0;

  -- Bills and regular costs first: they win over any estimate below.
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, people, status, source)
  select p_org, p_location, m0, c.area, c.line, c.pence, c.people, 'ok', c.source
  from private.fin_cost_rows(p_org, p_location, m0) c;
  -- One-off costs above EBITDA, as a memo. Never wages: that would give a hidden group away.
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
  select p_org, p_location, m0, 'shared', 'memo_one_off', sum(c.one_off_pence)::bigint, 'ok', 'bills'
  from private.fin_cost_rows(p_org, p_location, m0) c join private.fin_lines l on l.key = c.line
  where c.one_off_pence is not null and l.section not in ('wages', 'below')
  having count(*) > 0;

  -- Wages from the clock and pay; agency hours only while no agency bill covers the month here.
  insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, people, status, source)
  select p_org, p_location, m0, w.area, w.line, w.pence, w.people, w.status, w.source
  from private.fin_wage_rows(p_org, p_location, m0) w
  where w.line <> 'agency' or not exists (
    select 1 from private.fin_month_rows r
    where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.line = 'agency');

  if p_location is not null then
    -- Sales
    v_ever := array(select distinct r.stream from public.sales_records r
                    where r.organisation_id = p_org and r.location_id = p_location and r.source !~ '^mock_' and r.net_pence is not null);
    v_closed := (select count(*) from private.fin_closed_days c where c.location_id = p_location and c.day between m0 and m1) = m1 - m0 + 1;
    for x in select k as stream, 'sales_' || k as line, k as area
             from unnest(array['rooms', 'food_drink', 'events', 'spa', 'other']) k loop
      select * into f from private.fin_source(p_org, p_location, x.line);
      v_status := null; v_sum := null;
      if f.owner = 'takings' then
        select sum(t.net_pence), count(*), count(distinct t.source) filter (where t.source <> 'manual') into v_sum, v_n, v_systems
        from private.fin_takings(p_org, p_location, x.stream, f.provider, m0, m1, s.day_ends_at) t;
        v_status := case
          when f.provider is null and v_systems > 1 then 'choose_source'
          when v_n > 0 then 'ok'
          when v_closed then null
          -- nothing was ever recorded here: say so for every figure until the first sale arrives
          when cardinality(v_ever) = 0 then case when f.connected then 'missing' else 'not_connected' end
          when x.stream = any (v_ever) or f.chosen then 'missing' end;
      elsif f.owner in ('events', 'spa') and not f.connected then
        v_status := 'not_connected';
      elsif f.owner = 'events' then
        -- A final invoice is only what was left to pay, so every invoice of the event is added, less credits.
        select sum(coalesce(i.net, 0)), count(*), count(*) filter (where not coalesce(i.billed, false)) into v_sum, v_n, v_bad
        from public.ev_events e
        left join lateral (
          select sum(case when v.kind = 'credit' then -1 else 1 end * coalesce((v.content -> 'vat' ->> 'net_pence')::numeric, v.total_pence)) as net,
                 bool_or(v.kind in ('interim', 'final')) as billed
          from public.ev_invoices v where v.event_id = e.id and v.organisation_id = p_org) i on true
        where e.organisation_id = p_org and e.location_id = p_location and e.status = 'completed' and e.starts_at >= t0 and e.starts_at < t1;
        v_status := case when v_bad > 0 then 'missing' when v_n > 0 then 'ok' end;
      elsif f.owner = 'spa' then
        select sum(a.price_pence * 10000.0 / (10000 + a.vat_rate_bp)), count(*), count(*) filter (where a.price_pence is null or a.vat_rate_bp is null)
        into v_sum, v_n, v_bad
        from public.spa_appointments a
        left join public.integration_connections c on c.id = a.connection_id
        where a.organisation_id = p_org and a.location_id = p_location and a.status = 'completed' and a.starts_at >= t0 and a.starts_at < t1
          -- a treatment from an outside system counts only while we know that system is a real one
          and (a.source <> 'integration' or c.provider !~ '^mock_');
        v_status := case when v_bad > 0 then 'missing' when v_n > 0 then 'ok' end;
      end if;
      if v_status is not null then
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
        values (p_org, p_location, m0, x.area, x.line, case when v_status = 'ok' then round(v_sum)::bigint end, v_status, coalesce(f.provider, f.owner));
      end if;
    end loop;

    -- Stock: what was booked in, and the waste memo
    select * into f from private.fin_source(p_org, p_location, 'stock');
    if f.owner = 'stock' and not f.connected then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      values (p_org, p_location, m0, 'food_drink', 'stock_food', 'not_connected', 'stock') on conflict do nothing;
    elsif f.owner = 'stock' then
      -- deliveries that add up to nothing have no cost entered: missing, not £0
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
      select p_org, p_location, m0, case when d.line = 'cleaning' then 'shared' else 'food_drink' end, d.line,
             nullif(round(d.pence), 0)::bigint, case when round(d.pence) = 0 then 'missing' else 'estimate' end, 'stock'
      from (select case i.category when 'food' then 'stock_food' when 'alcohol' then 'stock_drink' when 'soft_drinks' then 'stock_drink'
                                   when 'cleaning' then 'cleaning' else 'stock_other' end as line,
                   sum(m.quantity_change * coalesce(m.unit_cost_pence, 0)) as pence
            from public.st_movements m join public.st_items i on i.id = m.item_id
            where m.organisation_id = p_org and m.location_id = p_location and m.kind = 'delivery' and m.occurred_at >= t0 and m.occurred_at < t1
            group by 1) d
      on conflict do nothing;
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
      select p_org, p_location, m0, 'food_drink', 'memo_waste', round(w.pence)::bigint, 'estimate', 'stock'
      from (select sum(-m.quantity_change * coalesce(m.unit_cost_pence, 0)) as pence from public.st_movements m
            where m.organisation_id = p_org and m.location_id = p_location and m.kind = 'waste' and m.occurred_at >= t0 and m.occurred_at < t1) w
      where w.pence is not null;
    end if;
    -- Food or drink was sold and no stock was bought by any route: that is missing, not free.
    if f.owner <> 'none'
       and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                   and r.line = 'sales_food_drink' and r.amount_pence is not null)
       and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                       and r.line like 'stock\_%')
       and not exists (select 1 from private.fin_not_used u where u.location_id = p_location and u.line = 'stock_food') then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      values (p_org, p_location, m0, 'food_drink', 'stock_food', 'missing', f.owner);
    end if;

    -- Repairs: each cost is stored on the job and again on its note, so only the job's own row counts.
    select * into f from private.fin_source(p_org, p_location, 'repairs');
    if f.owner = 'maintenance' and not f.connected then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      values (p_org, p_location, m0, 'shared', 'repairs', 'not_connected', 'maintenance');
    elsif f.owner = 'maintenance' then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, amount_pence, status, source)
      select p_org, p_location, m0, 'shared', 'repairs', sum(c.cost_pence)::bigint, 'estimate', 'maintenance'
      from public.mt_job_costs c join public.mt_jobs j on j.id = c.job_id
      where c.organisation_id = p_org and j.location_id = p_location and c.note_id is null and j.status = 'fixed'
        and j.fixed_at >= t0 and j.fixed_at < t1
      having count(*) > 0;
    end if;

    -- Costs that every business has: missing until entered, or marked as not used here.
    for x in select l.key from private.fin_lines l
             where l.needed and not exists (select 1 from private.fin_not_used u where u.location_id = p_location and u.line = l.key)
               and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location
                               and r.month = m0 and r.line = l.key) loop
      if x.key <> 'wages' then
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, 'shared', x.key, 'missing', 'bills');
        continue;
      end if;
      select * into f from private.fin_source(p_org, p_location, 'wages');
      if f.owner = 'none' then continue; end if;
      -- one row for each part of the business that sold something, so that no part shows a profit without wages
      foreach v_area in array array(select distinct r.area from private.fin_month_rows r
          where r.organisation_id = p_org and r.location_id = p_location and r.month = m0 and r.line like 'sales\_%' and r.amount_pence is not null
          union select 'shared') loop
        insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
        values (p_org, p_location, m0, v_area, 'wages', case when f.connected then 'missing' else 'not_connected' end, f.owner);
      end loop;
    end loop;
  end if;

  insert into private.fin_month_runs (organisation_id, location_id, month) values (p_org, p_location, m0)
  on conflict (organisation_id, location_id, month) do update set worked_out_at = now();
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
    if exists (select 1 from private.fin_month_runs r where r.organisation_id = p_org and r.location_id is not distinct from x.id
               and r.month = x.month and (p_older is null or r.worked_out_at > now() - p_older)) then continue; end if;
    perform private.fin_lock(p_org);
    -- someone else may have done it while we waited
    if exists (select 1 from private.fin_month_runs r where r.organisation_id = p_org and r.location_id is not distinct from x.id
               and r.month = x.month and (p_older is null or r.worked_out_at > now() - p_older)) then continue; end if;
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
  if p_from is null or p_to is null or date_trunc('month', p_to) < date_trunc('month', p_from)
     or date_trunc('month', p_to) >= date_trunc('month', p_from) + make_interval(months => p_most)
     or date_trunc('month', p_to) > date_trunc('month', private.org_today(p_org)) then
    raise exception 'Choose up to % months, none of them in the future.', p_most using errcode = '22023';
  end if;
end;
$$;

create function public.fin_refresh(p_org uuid, p_location uuid, p_from date, p_to date, p_force boolean default false)
returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  return private.fin_ensure(p_org, p_location, p_from, p_to, case when coalesce(p_force, false) then interval '0' else interval '15 minutes' end);
end;
$$;

-- Days up to yesterday with no takings and not marked closed. Nothing when takings count no figure here.
create function public.fin_missing_days(p_org uuid, p_location uuid, p_month date)
returns table (day date)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  m0 constant date := date_trunc('month', p_month)::date;
  v_last date := least((date_trunc('month', p_month) + interval '1 month - 1 day')::date, private.org_today(p_org) - 1);
  s private.fin_settings;
begin
  if p_location is null then raise exception 'Choose a property.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.view', p_location);
  s := private.fin_settings_of(p_org);
  return query
  with mine as (
    select k, f.provider from unnest(array['rooms', 'food_drink', 'events', 'spa', 'other']) k
    cross join lateral private.fin_source(p_org, p_location, 'sales_' || k) f where f.owner = 'takings'
  )
  select g::date from generate_series(m0, v_last, interval '1 day') g
  where exists (select 1 from mine)
    and not exists (select 1 from private.fin_closed_days c where c.location_id = p_location and c.day = g::date)
    and g::date not in (select t.day from mine cross join lateral
                        private.fin_takings(p_org, p_location, mine.k, mine.provider, m0, v_last, s.day_ends_at) t)
  order by 1;
end;
$$;

-- p_reason null: the day was open after all.
create function public.fin_set_closed_day(p_org uuid, p_location uuid, p_day date, p_reason text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_location is null or p_day is null then raise exception 'Choose a property and a day.' using errcode = '22023'; end if;
  perform private.require_finance(p_org, 'finance.bills', p_location);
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

revoke all on function private.fin_trading_day(timestamptz, time), private.fin_takings(uuid, uuid, text, text, date, date, time),
  private.fin_wage_rows(uuid, uuid, date), private.fin_work_out_month(uuid, uuid, date), private.fin_ensure(uuid, uuid, date, date, interval),
  private.fin_scope(uuid, uuid, date, date),
  private.fin_check_months(uuid, date, date, integer), public.fin_refresh(uuid, uuid, date, date, boolean),
  public.fin_missing_days(uuid, uuid, date), public.fin_set_closed_day(uuid, uuid, date, text) from public, anon, authenticated;
grant execute on function public.fin_refresh(uuid, uuid, date, date, boolean), public.fin_missing_days(uuid, uuid, date),
  public.fin_set_closed_day(uuid, uuid, date, text) to authenticated;
