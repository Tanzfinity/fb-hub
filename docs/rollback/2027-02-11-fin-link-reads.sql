-- Roll back 20270211100020_fin_link_reads.sql. Roll back the later parts of Finance Part 5 first.
-- Accounts that came from a link stop counting and are deleted: what Taventra Hub recorded itself, or nothing, counts again in those months. A spreadsheet that they
-- replaced has to be uploaded again. Closed months keep their figures. Matches stay. Links and their keys are not touched.
do $p$
declare x record;
begin
  for x in select distinct i.organisation_id, i.month from private.fin_imports i where i.source = 'link' and i.ended_at is null loop
    perform private.fin_mark_stale(x.organisation_id, true, null, x.month, x.month);
  end loop;
  delete from private.fin_imports i where i.source = 'link';
end $p$;

-- The functions of other parts, as they were before.
drop function private.fin_counting_costs(uuid, uuid, date), private.fin_cost_rows(uuid, uuid, date, uuid[]), private.fin_asset_rows(uuid, uuid, date, uuid[]), private.fin_part_companies(uuid, date), private.fin_part_rows(uuid, uuid, date, date), public.fin_imports(uuid, uuid);
CREATE OR REPLACE FUNCTION private.fin_asset_rows(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(line text, pence bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with a as (select x, x.location_id as place from private.fin_assets x where x.organisation_id = p_org)
  select case when (a.x).intangible then 'amortisation' else 'depreciation' end, k.pence
  from a cross join lateral (select private.fin_asset_month(a.x, p_month) as pence offset 0) k   -- offset 0: worked out once
  where a.place is not distinct from p_location and k.pence <> 0
  union all
  select 'asset_sales', private.fin_asset_result(a.x) from a where a.place is not distinct from p_location and date_trunc('month', (a.x).gone_on)::date = p_month
  union all
  -- a property without items has none. The business itself says so too, but not beside accounts of a property with depreciation: that would ask which one counts.
  select 'depreciation', 0 where p_month >= (private.fin_settings_of(p_org)).assets_from and exists (select 1 from a)
    and (p_location is not null or not exists (
      select 1 from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
      join private.fin_account_map m on m.organisation_id = i.organisation_id and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
      where i.organisation_id = p_org and i.location_id is not null and i.month = p_month and i.ended_at is null and m.line = 'depreciation' and not coalesce(m.left_out, false)));
$function$
;
CREATE OR REPLACE FUNCTION private.fin_cost_rows(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(line text, area text, pence bigint, source text, one_off_pence bigint, credit_pence bigint, bills integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with listed as (select coalesce(p_month >= (select s.assets_from from private.fin_settings s where s.organisation_id = p_org), false) as yes),
  parts as (
    select b.line, b.area, case when b.is_credit then -s.pence else s.pence end as pence, 'bills' as kind, b.one_off, b.is_credit
    from private.fin_bills b left join private.fin_joined(p_org, p_location, p_month) j on j.bill_id = b.id
    cross join lateral private.fin_spread(b.net_pence - coalesce(j.pence, 0), b.from_month, b.to_month) s
    where not coalesce(j.whole or j.pence = b.net_pence, false) and b.organisation_id = p_org and b.location_id is not distinct from p_location and b.voided_at is null and not b.is_capital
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
CREATE OR REPLACE FUNCTION private.fin_account_rows(p_org uuid, p_location uuid, p_month date)
 RETURNS SETOF private.fin_row
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
  select i.location_id, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched'),
         sum(case when m.line like 'sales\_%' or m.line in ('interest_received', 'asset_sales') then 1 else -1 end
             * private.fin_account_effect(r.amount_pence, r.assumed, m.line, false))::bigint, 'ok', 'accounts'
  from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
  left join private.fin_account_map m on m.organisation_id = i.organisation_id and m.location_id is not distinct from i.location_id and m.account_key = r.account_key
  where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = date_trunc('month', p_month)::date and i.ended_at is null
    and not coalesce(m.left_out, false)
  group by i.location_id, i.month, coalesce(m.area, 'shared'), coalesce(m.line, 'accounts_not_matched');
$function$
;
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
  v_records text; v_modules text;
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
  v_modules := private.fin_modules_on(p_org);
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
              union select r.area, r.line from unnest(v_mod) r where r.status <> 'not_known') u);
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
                   case when r.status in ('missing', 'not_known') then null else coalesce(r.amount_pence, 0) + coalesce(k.credit_pence, 0) end,
                   coalesce(r.status, 'estimate'), coalesce(r.source, x.module))::private.fin_row
        from unnest(v_mod) r
        full join (select h.area, h.line, h.credit_pence from private.fin_cost_rows(p_org, p_location, m0) h
                   where private.fin_line_figure(h.line) = x.figure and h.credit_pence <> 0 and (x.figure = 'stock' or not f.chosen)
                     -- those of food and drink are in the stock used already
                     and not (x.figure = 'stock' and h.area = 'food_drink')
                   union all select h.area, h.line, h.credit_pence from private.fin_joined_credits(p_org, p_location, m0, x.figure) h where f.chosen and x.figure in ('cleaning', 'repairs')) k on k.area = r.area and k.line = r.line);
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
  delete from private.fin_month_rows r using private.fin_nothing_spent n where r.organisation_id = p_org and r.location_id is not distinct from p_location and r.month = m0 and r.status = 'not_known'
    and n.organisation_id = p_org and n.location_id is not distinct from p_location and n.month = m0 and n.line = r.line;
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
      from (with g as materialized (
              select m.kind, m.reason, sum(-m.quantity_change * m.unit_cost_exact) as pence from public.st_movements m
              where m.organisation_id = p_org and m.location_id = p_location
                and m.occurred_at >= m0::timestamp at time zone 'Europe/London' and m.occurred_at < (m1 + 1)::timestamp at time zone 'Europe/London' group by m.kind, m.reason)
            select sum(g.pence) as pence from g where private.st_is_waste(g.kind, g.reason)) w
      where w.pence is not null;
    end if;
    -- Food or drink was sold and no stock was bought by any route: that is missing, not free.
    if f.owner <> 'none'
       and exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                   and r.line = 'sales_food_drink' and r.amount_pence is not null)
       and not exists (select 1 from private.fin_month_rows r where r.organisation_id = p_org and r.location_id = p_location and r.month = m0
                       and r.line like 'stock\_%' and r.status <> 'not_known')
       and not private.fin_covered(p_org, p_location, 'stock_food', m0) then
      insert into private.fin_month_rows (organisation_id, location_id, month, area, line, status, source)
      -- a bill would be refused where Stock counts the purchases
      values (p_org, p_location, m0, 'food_drink', 'stock_food', 'missing', 
              case when v_accounts and private.fin_line_state(p_org, p_location, 'stock_food', m0) <> 'business_wide' then 'not_in_accounts'
                   when f.owner = 'stock' then 'stock_not_entered' else 'not_entered' end)
      on conflict (organisation_id, location_id, month, area, line) do update set status = excluded.status, source = excluded.source;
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
      and r.status in ('missing', 'not_connected', 'not_known') and private.fin_line_state(p_org, p_location, r.line, m0) = 'not_used';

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

  insert into private.fin_month_runs (organisation_id, location_id, month, seen, records, modules)
  values (p_org, p_location, m0, v_seen, v_records, v_modules)
  on conflict (organisation_id, location_id, month) do update set worked_out_at = now(), seen = excluded.seen, records = excluded.records, modules = excluded.modules;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.fin_budget_records(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(area text, line text, pence bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with z as (
    select s.location_id, m.status, m.rows from private.fin_scope(p_org, p_location, p_month, p_month) s
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from s.location_id and m.month = s.month
  ), r as (
    select z.location_id as place, k.* from z cross join lateral (
      select * from jsonb_populate_recordset(null::private.fin_row, case when z.status = 'locked' then z.rows else '[]' end)
      union all select * from private.fin_rows_of(p_org, z.location_id, p_month) where z.status is distinct from 'locked') k
  )
  select r.area, r.line, case when count(*) = count(r.amount_pence) then sum(r.amount_pence)::bigint end
  from r join private.fin_lines l on l.key = r.line
  where l.section not in ('memo', 'unmatched') and l.key <> 'asset_sales' and r.status <> 'held_by_business'
    and (p_location is not null or r.place is null or not exists (select 1 from r a where a.place is null and (a.source ~ '^accounts' or a.source = 'not_in_accounts')))
  group by r.area, r.line;
$function$
;
CREATE OR REPLACE FUNCTION private.fin_cash_records(p_org uuid, p_company uuid, p_from date, p_to date)
 RETURNS SETOF private.fin_row
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION private.fin_cash_wages(p_org uuid, p_company uuid, p_from date, p_to date)
 RETURNS TABLE(month date, pence bigint, sure text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION private.fin_typed_people(p_org uuid, p_location uuid, p_month date)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION private.fin_covered(p_org uuid, p_location uuid, p_line text, p_month date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case private.fin_line_state(p_org, p_location, p_line, p_month) when 'not_used' then true
    when 'business_wide' then case when private.fin_has_accounts(p_org, null, p_month)
      then exists (select 1 from private.fin_account_rows(p_org, null, p_month) a where a.line = p_line)
      else exists (select 1 from private.fin_cost_rows(p_org, null, p_month) c where c.line = p_line) end
    else false end;
$function$
;
CREATE OR REPLACE FUNCTION private.fin_bill_stock_rows(p_org uuid, p_location uuid, p_month date)
 RETURNS SETOF private.fin_row
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with u as materialized (select * from private.fin_stock_used(p_org, p_location, p_month, 'bills') where p_location is not null)
  select p_location, p_month, 'food_drink'::text, u.line, u.used_pence, u.status, u.source from u where u.status <> 'none'
  union all
  select p_location, p_month, k.area, k.line, k.pence, case when u.status = 'ok' then 'ok' else 'estimate' end, k.source || case when u.status = 'ok' then '_counted' else '' end
  from private.fin_cost_rows(p_org, p_location, p_month) k left join u on u.line = k.line
  where private.fin_line_figure(k.line) = 'stock' and (p_location is null or k.area <> 'food_drink');
$function$
;
CREATE OR REPLACE FUNCTION private.fin_account_people(p_org uuid, p_location uuid, p_month date)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select i.people from private.fin_imports i where i.organisation_id = p_org and i.location_id is not distinct from p_location
    and i.month = date_trunc('month', p_month)::date and i.ended_at is null;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_set_month_status(p_org uuid, p_location uuid, p_month date, p_status text, p_reason text, p_confirm_missing_days boolean DEFAULT false, p_hidden text DEFAULT NULL::text, p_confirm_open_days boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
AS $function$
declare
  m0 constant date := date_trunc('month', p_month)::date;
  o private.fin_months;
  v_from text;
  v_missing text;
  v_rows jsonb; v_stock jsonb; v_counts jsonb; v_typed integer; v_accounts integer; v_pension integer; v_same boolean := false;
  v_days date[]; v_open date[]; v_changed date[];
  v_id uuid; v_says text;
  v_reason constant text := nullif(btrim(p_reason), '');
begin
  perform private.require_finance(p_org, 'finance.bills', p_location);
  if m0 is null or p_status is null or p_status not in ('open', 'provisional', 'locked') then
    raise exception 'Choose a month, and open, provisional or closed.' using errcode = '22023';
  end if;
  perform private.fin_check_months(p_org, m0, m0, 1);
  -- always in this order: working months out, then saving
  perform pg_advisory_xact_lock(private.fin_refresh_key(p_org));
  perform private.fin_lock(p_org);
  select * into o from private.fin_latest_months(p_org) m where m.location_id is not distinct from p_location and m.month = m0;
  v_from := coalesce(o.status, 'open');
  if exists (select 1 from private.fin_releases r join private.fin_months m on m.id = r.month_id where m.organisation_id = p_org and m.location_id is not distinct from p_location and m.month = m0)
     and not coalesce(private.fin_sees_pay(p_org), false) then
    raise exception 'The wage totals of this month were decided. Only somebody who can see pay can reopen or close it.' using errcode = '42501';
  end if;
  if v_from = p_status then raise exception 'The month already has this status.' using errcode = '22023'; end if;
  if v_from = 'locked' then
    perform private.require_finance(p_org, 'finance.manage', p_location);
    if v_reason is null then raise exception 'Say why the month is reopened.' using errcode = '22023'; end if;
  end if;
  if char_length(v_reason) < 2 then raise exception 'Give a reason of at least 2 letters.' using errcode = '22023'; end if;
  if char_length(v_reason) > 300 then raise exception 'The reason can have up to 300 letters.' using errcode = '22023'; end if;
  if p_status = 'locked' then
    if m0 >= date_trunc('month', private.org_today(p_org)) then
      raise exception 'A month can be closed once it has ended.' using errcode = '22023';
    end if;
    -- again when hours or pay were changed at that moment: everything that is kept comes from one statement
    for i in 1..3 loop
      perform private.fin_work_out_month(p_org, p_location, m0);
      select string_agg(distinct r.line, ', ') into v_missing from private.fin_rows_of(p_org, p_location, m0) r where r.status in ('choose_source', 'missing', 'not_connected') or r.line = 'accounts_not_matched';
      if v_missing is not null then
        raise exception 'This month cannot be closed yet: some figures are missing, not connected or need a choice.' using errcode = '22023', detail = v_missing;
      end if;
      if p_location is not null and not private.fin_has_accounts(p_org, p_location, m0) then
        v_days := nullif(array(select d.day from private.fin_days_without_takings(p_org, p_location, m0) d), '{}');
        if v_days is not null and not coalesce(p_confirm_missing_days, false) then
          raise exception 'Some days have no takings for sales that are usually made on them. Add them, mark the days as closed, or confirm that the month is right without them.'
            using errcode = '22023', detail = array_to_string(v_days, ', ');
        end if;
        -- the daily close: a day that changed after it was signed stops the month, and days that nobody closed are asked about
        select nullif(x.changed, '{}'), nullif(x.open, '{}') into v_changed, v_open from private.fin_days_left(p_org, p_location, m0) x;
        if v_changed is not null then
          raise exception 'Sales changed after these days were closed: %. Open each day again, look at it and close it.', private.fin_day_list(v_changed) using errcode = '22023';
        end if;
        if v_open is not null and not coalesce(p_confirm_open_days, false) then
          raise exception 'These days are not closed: %. Close them, mark them as days when the property was closed, or confirm that the month is right without them.', private.fin_day_list(v_open) using errcode = '22023';
        end if;
      end if;
      select k.k, case when p_location is not null then private.fin_stock_month(p_org, p_location, m0) end, private.fin_clock_same(p_org, p_location, m0, k.k) and private.fin_is_fresh(p_org, p_location, m0, interval '100 years'), case when p_location is not null then private.fin_count_month(p_org, p_location, m0) end,
        private.fin_typed_people(p_org, p_location, m0), private.fin_account_people(p_org, p_location, m0), (private.fin_settings_of(p_org)).pension_bp
      into v_rows, v_stock, v_same, v_counts, v_typed, v_accounts, v_pension from (select coalesce(jsonb_agg(to_jsonb(r)), '[]') as k from private.fin_rows_of(p_org, p_location, m0) r offset 0) k;
      exit when v_same;
    end loop;
    if not v_same then raise lock_not_available; end if;
  end if;
  insert into private.fin_months (organisation_id, location_id, month, version, status, rows, typed_people, account_people, pension_bp, counts, missing_days, open_days, closed_by, reason, stock)
  values (p_org, p_location, m0, coalesce(o.version, 0) + 1, p_status, v_rows, v_typed, v_accounts, v_pension, v_counts, v_days, v_open,
          (select auth.uid()), v_reason, v_stock) returning id into v_id;
  if p_status = 'locked' and private.fin_sees_pay(p_org) then
    v_says := private.fin_release(v_id);
    if v_says is null then raise lock_not_available; end if;
    perform private.fin_accept_hidden(v_says, p_hidden);
  end if;
  perform private.fin_audit(p_org, 'update', 'fin_months', p_location, array['status'] || case when v_days is not null then array['missing_days'] else '{}' end || case when v_open is not null then array['open_days'] else '{}' end);
exception
  when lock_not_available then
    raise exception 'Finance is working out months for this business. Try again in a moment.' using errcode = '55P03';
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_gross_profit(p_org uuid, p_location uuid, p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET lock_timeout TO '5s'
 SET jit TO 'off'
AS $function$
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
$function$
;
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
    select x.location_id, x.month, coalesce(m.status, 'open') as status, m.rows, m.stock, m.closed_at, m.missing_days, run.worked_out_at as run_at, m.status = 'locked' and w.month_id is not null as released, w.cells,
      exists (select 1 from private.fin_releases g join private.fin_months h on h.id = g.month_id where h.organisation_id = p_org and h.location_id is not distinct from x.location_id and h.month = x.month) as given_out
    from private.fin_scope(p_org, p_location, p_from, p_to) x
    left join private.fin_latest_months(p_org) m on m.location_id is not distinct from x.location_id and m.month = x.month
    left join private.fin_releases w on w.month_id = m.id
    left join private.fin_month_runs run on run.organisation_id = p_org and run.location_id is not distinct from x.location_id and run.month = x.month
  ), w as materialized (
    select z.*, case when z.status = 'locked' then array(select k from jsonb_populate_recordset(null::private.fin_row, z.rows) k) end as kept,
      array(select l from private.fin_rows_of(p_org, z.location_id, z.month) l) as live
    from z
  ), o as materialized (
    -- a month closed before stock was counted, or of the business itself: compared the way it was worked out then, and only by its amounts
    select w.location_id, w.month, w.status, w.kept, w.live from w where w.status = 'locked' and w.stock is not null
    union all
    select w.location_id, w.month, w.status, private.fin_amounts_before(w.kept), private.fin_amounts_before(array(select b from private.fin_rows_before(p_org, w.location_id, w.month, w.kept, w.live) b)) from w where w.status = 'locked' and w.stock is null
  ), c as materialized (
    select w.*,
      exists (select 1 from unnest(coalesce(w.kept, w.live)) a where a.source ~ '^accounts' or a.source = 'not_in_accounts') as accounts, exists (select 1 from o where o.location_id is not distinct from w.location_id and o.month = w.month and exists (
        -- pay is left out for readers who cannot see it: "nothing has changed" could confirm a guess
        (select a.area, a.line, a.amount_pence, private.fin_status_kept(a.line, a.status) from unnest(o.kept) a where v_pay or a.line not in ('wages', 'employer_costs', 'agency', 'accounts_not_matched')
         except select b.area, b.line, b.amount_pence, private.fin_status_kept(b.line, b.status) from unnest(o.live) b)
        union all
        (select b.area, b.line, b.amount_pence, private.fin_status_kept(b.line, b.status) from unnest(o.live) b where v_pay or b.line not in ('wages', 'employer_costs', 'agency', 'accounts_not_matched')
         except select a.area, a.line, a.amount_pence, private.fin_status_kept(a.line, a.status) from unnest(o.kept) a))) as changed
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
$function$
;
CREATE OR REPLACE FUNCTION public.fin_unentered(p_org uuid, p_location uuid, p_from date, p_to date)
 RETURNS TABLE(location_id uuid, anywhere boolean, month date, line text, area text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_pay boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  perform private.fin_check_months(p_org, p_from, p_to, 13);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  with z as materialized (
    select s.location_id, s.month from private.fin_scope(p_org, p_location, p_from, p_to) s where s.month <= private.org_today(p_org)
  ), r as materialized (
    select z.location_id, z.month, k.line, k.source ~ '^accounts' or k.source = 'not_in_accounts' as accounts
    from z left join private.fin_latest_months(p_org) m on m.location_id is not distinct from z.location_id and m.month = z.month
    cross join lateral (
      select a.line, a.source from jsonb_populate_recordset(null::private.fin_row, case when m.status = 'locked' then m.rows else '[]' end) a
      union all select b.line, b.source from private.fin_rows_of(p_org, z.location_id, z.month) b where m.status is distinct from 'locked') k
  ), b as (
    select z.location_id, false as anywhere, z.month, l.line, l.area
    from z join private.fin_budget_lines l on l.budget_id = private.fin_budget_of(p_org, z.location_id, z.month) and l.month = z.month and l.amount_pence > 0
    where z.location_id is not null
    union all
    -- the budget of the whole business: its own costs, and those that it holds for its properties
    select null, l.area <> 'business', z.month, l.line, case l.area when 'business' then 'shared' else l.area end
    from z join private.fin_budget_lines l on l.budget_id = private.fin_budget_of(p_org, null, z.month) and l.month = z.month and l.amount_pence > 0
    where z.location_id is null
  ), o as (
    select distinct b.* from b join private.fin_lines k on k.key = b.line and k.section not in ('sales', 'memo', 'unmatched')
    where (k.section <> 'wages' or v_pay)
      and not exists (select 1 from r where r.month = b.month and r.accounts and (r.location_id is null or r.location_id is not distinct from b.location_id))
      and not exists (select 1 from r where r.month = b.month and r.line = b.line and (b.anywhere or r.location_id is not distinct from b.location_id))
      and case when b.anywhere
            -- somebody has to have it
            then not exists (select 1 from z where z.month = b.month and z.location_id is not null) or exists (
              select 1 from z
              where z.month = b.month and z.location_id is not null and not private.fin_source_none(p_org, z.location_id, private.fin_line_figure(b.line), z.month) and private.fin_line_state(p_org, z.location_id, b.line, z.month) <> 'not_used'
                and not exists (select 1 from r where r.month = b.month and r.accounts and r.location_id = z.location_id))
            when b.location_id is null then private.fin_line_state(p_org, null, b.line, b.month) = 'used'
            else private.fin_line_state(p_org, b.location_id, b.line, b.month) in ('used', 'both')
              and not private.fin_source_none(p_org, b.location_id, private.fin_line_figure(b.line), b.month) end
  )
  select o.location_id, o.anywhere, o.month, o.line, o.area from o
  where not (o.anywhere and exists (select 1 from o x where not x.anywhere and x.month = o.month and x.line = o.line))
  order by o.month, o.location_id nulls first, o.line, o.area;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_accounts_places(p_org uuid, p_month date)
 RETURNS TABLE(location_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare v_mine uuid[]; v_whole boolean;
begin
  if not coalesce(private.fin_can(p_org, 'finance.view'), false) then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  v_mine := array(select private.fin_locations(p_org));
  v_whole := coalesce(private.fin_whole_business(p_org), false);
  return query
  select i.location_id from private.fin_imports i
  where i.organisation_id = p_org and i.month = p_month and i.ended_at is null and (i.location_id = any (v_mine) or (i.location_id is null and v_whole))
  order by 1;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_import(p_org uuid, p_location uuid, p_file_name text, p_accounts jsonb, p_matches jsonb DEFAULT '[]'::jsonb, p_seen text DEFAULT NULL::text, p_check boolean DEFAULT false, p_own jsonb DEFAULT '{}'::jsonb, p_people integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
declare
  v_months jsonb;
  v_changed integer;
  v_id uuid;
  v_new uuid;
  v_ids uuid[] := '{}';
  v_today date;
  n integer := 0;
  x record;
begin
  perform private.fin_require_accounts(p_org, p_location);
  perform private.fin_check_people(p_people);
  if p_accounts is null or jsonb_typeof(p_accounts) <> 'array' or jsonb_array_length(p_accounts) > 5000 or jsonb_typeof(coalesce(p_own, '{}')) <> 'object' then
    raise exception 'The accounts could not be read, or there are more than 5,000 of them.' using errcode = '22023';
  end if;
  perform private.fin_lock(p_org);
  v_today := private.org_today(p_org);
  if (select coalesce(bool_or(extract(day from a.month) <> 1 or a.month < date '2000-01-01' or a.month > v_today
                or a.account_key is null or a.name is null or a.amount_pence not between -100000000000 and 100000000000
                or char_length(a.account_key) not between 1 and 450 or char_length(a.name) not between 1 and 200 or char_length(a.code) > 40), false)
             or count(*) <> count(distinct (a.month, a.account_key)) or count(distinct a.month) > 24
      from private.fin_read_accounts(p_accounts) a) then
    raise exception 'The accounts could not be read. Check the months and amounts in the file.' using errcode = '22023';
  end if;
  select count(*) into v_changed from private.fin_read_matches(p_org, p_location, p_matches);

  with a as materialized (
    select * from private.fin_read_accounts(p_accounts)
  )
  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'imported_at', i.imported_at, 'state',
      case when exists (select 1 from public.locations l where l.id = p_location and l.archived_at is not null and m.month > l.archived_at::date) then 'closed'
           when private.fin_month_locked(p_org, p_location, m.month, m.month) then 'locked'
           when i.id is null then 'new'
           when (select count(*) from private.fin_import_rows r where r.import_id = i.id) = (select count(*) from a where a.month = m.month)
                and not exists (select 1 from a left join private.fin_import_rows r on r.import_id = i.id and r.account_key = a.account_key
                                where a.month = m.month and (r.amount_pence, r.assumed) is distinct from (a.amount_pence, a.assumed)) then 'same'
           else 'replaces' end) order by m.month), '[]') into v_months
  from (select distinct a.month from a) m
  left join private.fin_imports i on i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = m.month and i.ended_at is null;

  if p_check then
    return jsonb_build_object('months', v_months, 'seen', private.fin_import_seen(p_org, p_location), 'matches',
      (select coalesce(jsonb_agg(jsonb_build_object('key', m.account_key, 'line', case when m.left_out then 'left_out' else m.line end, 'area', coalesce(m.area, 'shared'))), '[]')
       from private.fin_account_map m where m.organisation_id = p_org and m.location_id is not distinct from p_location
         and m.account_key in (select e ->> 'key' from jsonb_array_elements(p_accounts) e)));
  end if;
  if v_months = '[]' then raise exception 'The file has no accounts to import.' using errcode = '22023'; end if;

  -- the same accounts and matches again: there is nothing to do, whatever has happened since
  if v_changed = 0 and not exists (select 1 from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same')
     and (p_people is null or not exists (select 1 from jsonb_array_elements(v_months) m
            where private.fin_account_people(p_org, p_location, (m ->> 'month')::date) is distinct from p_people)) then
    return jsonb_build_object('imported', 0, 'unchanged', jsonb_array_length(v_months), 'matched', 0);
  end if;
  for x in select (m ->> 'month')::date as month from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same' order by 1 loop
    perform private.fin_check_closed(p_org, p_location, x.month);
    perform private.fin_check_open(p_org, p_location, x.month, x.month);
  end loop;
  if p_seen is distinct from private.fin_import_seen(p_org, p_location) then
    raise exception 'Someone changed these accounts, their matches or a closed month after you checked the file. Check it again.' using errcode = '22023';
  end if;

  v_changed := private.fin_save_matches(p_org, p_location, p_matches);
  for x in select (m ->> 'month')::date as month from jsonb_array_elements(v_months) m where m ->> 'state' <> 'same' order by 1 loop
    update private.fin_imports i set ended_at = now(), ended_by = (select auth.uid())
    where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.month = x.month and i.ended_at is null
    returning i.id into v_id;
    insert into private.fin_imports (organisation_id, location_id, month, file_name, own_pence, imported_by)
    values (p_org, p_location, x.month, left(coalesce(nullif(btrim(p_file_name), ''), 'accounts'), 120), (p_own ->> x.month::text)::bigint, (select auth.uid()))
    returning id into v_new;
    update private.fin_imports i set replaced_by = v_new where i.id = v_id;
    v_ids := v_ids || v_new;
    perform private.fin_mark_stale(p_org, true, null, x.month, x.month);
    perform private.fin_audit(p_org, case when v_id is null then 'insert' else 'update' end, 'fin_imports', v_new, array['accounts']);
    v_id := null;
    n := n + 1;
  end loop;
  -- all months at once: the accounts are read one time, not once for each month
  insert into private.fin_import_rows (import_id, account_key, code, name, amount_pence, assumed)
  select i.id, a.account_key, a.code, a.name, a.amount_pence, a.assumed
  from private.fin_read_accounts(p_accounts) a join private.fin_imports i on i.id = any (v_ids) and i.month = a.month;
  if p_people is not null then
    for x in update private.fin_imports i set people = p_people
             where i.organisation_id = p_org and i.location_id is not distinct from p_location and i.ended_at is null and i.people is distinct from p_people
               and i.month in (select (m ->> 'month')::date from jsonb_array_elements(v_months) m) and private.fin_import_has_wages(i.id)
             returning i.id, i.month loop
      perform private.fin_mark_stale(p_org, true, null, x.month, x.month);
      perform private.fin_audit(p_org, 'update', 'fin_imports', x.id, array['people']);
    end loop;
  end if;
  return jsonb_build_object('imported', n, 'unchanged', jsonb_array_length(v_months) - n, 'matched', v_changed);
exception
  -- a shape or a number that is not one
  when invalid_parameter_value then
    if sqlerrm ~ '^cannot ' then raise exception 'The accounts could not be read. Check the file again.' using errcode = '22023'; end if;
    raise;
  when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception 'The accounts could not be read. Check the file again.' using errcode = '22023';
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_remove_import(p_org uuid, p_import uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare i private.fin_imports;
begin
  select * into i from private.fin_imports x where x.id = p_import and x.organisation_id = p_org;
  if i.id is null then raise exception 'Those accounts were not found.' using errcode = '22023'; end if;
  perform private.fin_require_accounts(p_org, i.location_id);
  perform private.fin_lock(p_org);
  perform private.fin_check_open(p_org, i.location_id, i.month, i.month);
  update private.fin_imports x set ended_at = now(), ended_by = (select auth.uid()) where x.id = i.id and x.ended_at is null;
  if not found then raise exception 'Those accounts do not count any more. Open the page again.' using errcode = '22023'; end if;
  perform private.fin_mark_stale(p_org, true, null, i.month, i.month);
  perform private.fin_audit(p_org, 'delete', 'fin_imports', i.id, array['accounts']);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.fin_imports(p_org uuid, p_location uuid)
 RETURNS TABLE(id uuid, month date, status text, month_locked boolean, file_name text, imported_by text, imported_at timestamp with time zone, ended_at timestamp with time zone, accounts integer, not_matched integer, total_pence bigint, own_pence bigint, hidden boolean, people integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET enable_nestloop TO 'off'
AS $function$
#variable_conflict use_column
declare v_pay boolean;
begin
  perform private.require_finance(p_org, 'finance.view', p_location);
  v_pay := coalesce(private.fin_sees_pay(p_org), false);
  return query
  with t as (
    select r.import_id, count(*)::integer as n, (count(*) filter (where m.id is null))::integer as open,
           coalesce(sum(private.fin_account_effect(r.amount_pence, r.assumed, m.line, m.left_out)), 0)::bigint as total
    from private.fin_imports i join private.fin_import_rows r on r.import_id = i.id
    left join private.fin_account_map m on m.organisation_id = p_org and m.location_id is not distinct from p_location and m.account_key = r.account_key
    where v_pay and i.organisation_id = p_org and i.location_id is not distinct from p_location
    group by r.import_id
  )
  select i.id, i.month, case when i.ended_at is null then 'counts' when i.replaced_by is null then 'removed' else 'replaced' end,
         private.fin_month_locked(p_org, p_location, i.month, i.month),
         case when v_pay then i.file_name end, p.full_name, i.imported_at, i.ended_at,
         case when v_pay then coalesce(t.n, 0) end, case when v_pay then coalesce(t.open, 0) end, case when v_pay then coalesce(t.total, 0) end, case when v_pay then i.own_pence end, not v_pay, case when v_pay then i.people end
  from private.fin_imports i
  left join public.profiles p on p.id = i.imported_by
  left join t on t.import_id = i.id
  where i.organisation_id = p_org and i.location_id is not distinct from p_location
  order by i.month desc, i.imported_at desc, i.id;
end;
$function$
;
revoke all on function private.fin_cost_rows(uuid, uuid, date), private.fin_asset_rows(uuid, uuid, date) from public, anon, authenticated;
revoke all on function public.fin_imports(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fin_imports(uuid, uuid) to authenticated;

drop function public.fin_use_read(uuid, uuid, text, jsonb, jsonb), public.fin_link_waiting(uuid), public.fin_link_read_accounts(uuid, uuid), public.fin_link_places(uuid, date), public.fin_link_split(uuid, uuid, text, jsonb),
  public.fin_link_read_now(uuid, uuid), public.fin_link_claim(text, uuid, uuid), public.fin_link_save_read(uuid, text, date, jsonb, bigint, text), public.fin_link_read_done(uuid, text, text);
drop function private.fin_link_night(), private.fin_link_asks_a_day(), private.fin_link_due(private.fin_links), private.fin_link_use_alone(uuid), private.fin_link_apply(uuid, jsonb, jsonb), private.fin_link_seen(uuid), private.fin_link_blocked(uuid, date), private.fin_link_parts(uuid, date), private.fin_link_read_every(),
  private.fin_import_run(uuid, uuid, text, jsonb, jsonb, text, boolean, jsonb, integer, uuid, boolean, date), private.fin_accounts_are_part(uuid, uuid, date), private.fin_import_current(uuid, uuid, uuid, boolean);
drop trigger fin_links_reads_gone on private.fin_links;
drop function private.tg_fin_link_reads_gone();
drop table private.fin_link_reads, private.fin_link_splits;
drop index private.fin_imports_one_counts_idx;
alter table private.fin_imports drop column part, drop column link_id, drop column source;      -- their checks and indexes go with them
create unique index fin_imports_one_counts_idx on private.fin_imports using btree (organisation_id, location_id, month) nulls not distinct where ended_at is null;
alter table private.fin_links drop column split_id, drop column split_name, drop column all_at, drop column all_at_name, drop column round_at, drop column asks_on, drop column asks, drop column used_at, drop column asked_at, drop column read_at, drop column read_on, drop column tried_on, drop column tries,
  drop column job_id, drop column job_at, drop column read_worker, drop column reading_until, drop column read_problem;
