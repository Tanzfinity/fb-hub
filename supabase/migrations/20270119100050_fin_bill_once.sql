-- Taventra Hub · Finance Part 4 (5/8): a delivery and its bill, or a repair and its bill, are counted once.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 5.
--
-- Where Stock counts the purchases, a joined bill leaves the bills and corrects Stock's figure instead:
--   what a line cost = what the bill says for what was delivered. What never came is not a cost, unless nobody asks for a credit for it.
-- A repair's bill replaces its estimate. Where bills are counted, nothing changes: the bill was the cost already.
-- The month is the delivery's own; when that was closed, the first open one after it (fin_bill_lines.counts_in, kept when it was joined).
-- Tests: supabase/tests/fin_bill_once_test.sql, and fin_example_month_test and fin_cash_flow_test stay the same to the penny.

-- Lines of these joined bills whose goods Stock counts, with the line of the profit that the item belonged to on the day.
create function private.fin_counted_lines(p_org uuid, p_location uuid, p_bills uuid[])
returns table (line_id uuid, bill_id uuid, line text, delivered_in date, counts_in date, net_pence bigint, missing_pence bigint, booked_pence numeric)
language sql stable security definer set search_path = '' as $$
  with l as materialized (
    select l.id, l.bill_id, private.fin_stock_line(private.st_category_at(i.id, i.category, m.occurred_at)) as line, date_trunc('month', m.occurred_at at time zone 'Europe/London')::date as delivered_in,
           l.counts_in, l.net_pence, l.missing_pence, m.quantity_change * m.unit_cost_exact as booked
    from private.fin_bill_lines l join private.fin_bills b on b.id = l.bill_id join public.st_movements m on m.id = l.movement_id join public.st_items i on i.id = l.item_id
    where l.bill_id = any (p_bills) and l.organisation_id = p_org and l.live and b.voided_at is null and b.location_id = p_location
  ), c as materialized (select x.*, private.fin_counted(p_org, p_location, private.fin_line_figure(x.line), x.delivered_in) as yes from (select distinct l.line, l.delivered_in from l) x)
  select l.id, l.bill_id, l.line, l.delivered_in, l.counts_in, l.net_pence, l.missing_pence, l.booked from l join c on c.line = l.line and c.delivered_in = l.delivered_in where c.yes;
$$;

-- The part of a credit note that was never in the costs: goods that were billed, never came and were asked back.
create function private.fin_credit_never(b private.fin_bills)
returns bigint
language sql stable security definer set search_path = '' as $$
  select case when b.is_credit then coalesce((
    select sum(least(a.pence, c.missing_pence)) from private.fin_credits_asked a join private.fin_bill_lines l on l.id = a.line_id
    cross join lateral private.fin_counted_lines(b.organisation_id, b.location_id, array[l.bill_id]) c
    where a.credit_bill_id = b.id and a.part = 'short' and c.line_id = l.id), 0)::bigint else 0 end;
$$;

-- Joined bills that reach a month. whole: its own line is one that the module counts, so the module takes all of it; else only `pence` of it.
create function private.fin_joined(p_org uuid, p_location uuid, p_month date)
returns table (bill_id uuid, whole boolean, pence bigint)
language sql stable security definer set search_path = '' as $$
  with k as materialized (
    select b.id, b.line, b.from_month, b.net_pence, min(q.kind) as kind from private.fin_bill_links q join private.fin_bills b on b.id = q.bill_id
    where q.organisation_id = p_org and q.live and b.location_id = p_location and b.voided_at is null and p_month between b.from_month and b.to_month group by b.id)
  select k.id, private.fin_counted(p_org, p_location, private.fin_line_figure(k.line), k.from_month), case k.kind when 'repair' then k.net_pence else coalesce(c.pence, 0) end::bigint
  from k left join (select x.bill_id, sum(x.net_pence) as pence from private.fin_counted_lines(p_org, p_location, array(select k.id from k)) x group by 1) c on c.bill_id = k.id
  union all
  select b.id, false, private.fin_credit_never(b) from private.fin_bills b
  where b.organisation_id = p_org and b.location_id = p_location and b.is_credit and b.voided_at is null and p_month between b.from_month and b.to_month
    and exists (select 1 from private.fin_credits_asked a where a.credit_bill_id = b.id);
$$;

-- What joined bills add to a figure of Stock in a month. late: the part of deliveries of a month that was closed.
create function private.fin_billed_more(p_org uuid, p_location uuid, p_month date)
returns table (line text, pence bigint, late bigint)
language sql stable security definer set search_path = '' as $$
  with c as materialized (select * from private.fin_counted_lines(p_org, p_location, array(
    select l.bill_id from private.fin_bill_lines l where l.organisation_id = p_org and l.live and l.counts_in = p_month
    union select a.bill_id from private.fin_credits_asked a where a.organisation_id = p_org and a.dropped_in = p_month))),
  x as (
    select c.line, c.net_pence - c.missing_pence - c.booked_pence as pence, c.delivered_in <> c.counts_in as late from c where c.counts_in = p_month
    union all
    -- billed, not received, and nobody asks for it back
    select c.line, a.pence, a.dropped_in <> c.delivered_in from private.fin_credits_asked a join c on c.line_id = a.line_id where a.organisation_id = p_org and a.dropped_in = p_month
    union all
    -- carriage and anything else that is on the bill and on no line
    select b.line, s.pence, false from private.fin_joined(p_org, p_location, p_month) j join private.fin_bills b on b.id = j.bill_id
    cross join lateral private.fin_spread(b.net_pence - j.pence, b.from_month, b.to_month) s
    where j.whole and private.fin_line_figure(b.line) in ('stock', 'cleaning') and s.month = p_month)
  select x.line, round(sum(x.pence))::bigint, coalesce(round(sum(x.pence) filter (where x.late)), 0)::bigint from x group by x.line;
$$;

-- What was delivered in a month where Stock counts it: as billed, or at its price until there is a bill. The budget doesn't expect it again.
create function private.fin_delivered(p_org uuid, p_location uuid, p_month date)
returns table (line text, pence bigint)
language sql stable security definer set search_path = '' as $$
  select x.line, sum(x.pence)::bigint from (
    select c.line, c.net_pence as pence from private.fin_counted_lines(p_org, p_location, array(
      select l.bill_id from public.st_movements m join private.fin_bill_lines l on l.movement_id = m.id and l.live
      where m.organisation_id = p_org and m.location_id = p_location and m.kind = 'delivery' and m.occurred_at >= p_month::timestamp at time zone 'Europe/London'
        and m.occurred_at < (p_month + interval '1 month')::date::timestamp at time zone 'Europe/London')) c where c.delivered_in = p_month
    union all
    select u.stock_line, u.pence from private.fin_unbilled(p_org, array[p_location]) u where date_trunc('month', u.at at time zone 'Europe/London')::date = p_month
      and private.fin_counted(p_org, p_location, private.fin_line_figure(u.stock_line), p_month)
    union all
    select b.line, case when k.kind = 'repair' then b.net_pence else s.pence end from private.fin_joined(p_org, p_location, p_month) j join private.fin_bills b on b.id = j.bill_id
    cross join lateral (select q.kind from private.fin_bill_links q where q.bill_id = b.id and q.live limit 1) k
    cross join lateral private.fin_spread(b.net_pence - j.pence, b.from_month, b.to_month) s where j.whole and s.month = p_month) x group by x.line;
$$;

do $mig$
declare d text; o text; v_missing constant text := ' is not the expected version; nothing changed.';
begin
  d := pg_get_functiondef('private.fin_cost_rows(uuid,uuid,date)'::regprocedure);
  o := $q$from private.fin_bills b cross join lateral private.fin_spread(b.net_pence, b.from_month, b.to_month) s
    where b.organisation_id = p_org$q$;
  if position(o in d) = 0 then raise exception 'fin_cost_rows%', v_missing; end if;
  execute replace(d, o, $q$from private.fin_bills b left join private.fin_joined(p_org, p_location, p_month) j on j.bill_id = b.id
    cross join lateral private.fin_spread(b.net_pence - coalesce(j.pence, 0), b.from_month, b.to_month) s
    where not coalesce(j.whole or j.pence = b.net_pence, false) and b.organisation_id = p_org$q$);

  d := pg_get_functiondef('private.fin_credit_left(uuid,uuid,date)'::regprocedure);
  o := 'private.fin_spread(b.net_pence, b.from_month, b.to_month) s';
  if position(o in d) = 0 then raise exception 'fin_credit_left%', v_missing; end if;
  execute replace(d, o, 'private.fin_spread(b.net_pence - private.fin_credit_never(b), b.from_month, b.to_month) s');

  d := pg_get_functiondef('private.fin_stock_used(uuid,uuid,date,text)'::regprocedure);
  if position('v_used bigint;' || E'\nbegin' in d) = 0 or position('bool_or(m.unit_cost_exact = 0) as no_cost, count(*) as n' in d) = 0 or position('  foreach v_line in array' in d) = 0
     or position('      bought_pence := q.bought; no_cost := to_jsonb(q.no_cost); v_any := q.deliveries + q.moves > 0 or b.n > 0; source := ''stock'';' in d) = 0 then raise exception 'fin_stock_used%', v_missing; end if;
  d := replace(d, 'v_used bigint;' || E'\nbegin', 'v_used bigint; v_more jsonb;' || E'\nbegin');
  -- a delivery without a price has one when its bill is in
  d := replace(d, 'bool_or(m.unit_cost_exact = 0) as no_cost, count(*) as n', 'bool_or(m.unit_cost_exact = 0 and not (m.kind = ''delivery'' and exists (select 1 from private.fin_bill_lines l where l.movement_id = m.id and l.live))) as no_cost, count(*) as n');
  d := replace(d, '  foreach v_line in array', E'  if p_owner = ''stock'' then select jsonb_object_agg(x.line, x.pence) into v_more from private.fin_billed_more(p_org, p_location, m0) x; end if;\n  foreach v_line in array');
  d := replace(d, '      bought_pence := q.bought; no_cost := to_jsonb(q.no_cost); v_any := q.deliveries + q.moves > 0 or b.n > 0; source := ''stock'';',
    '      bought_pence := q.bought + coalesce((v_more ->> v_line)::bigint, 0); no_cost := to_jsonb(q.no_cost); v_any := q.deliveries + q.moves > 0 or b.n > 0 or coalesce((v_more ->> v_line)::bigint, 0) <> 0; source := ''stock'';');
  execute d;

  d := pg_get_functiondef('private.fin_module_rows(uuid,uuid,date,text)'::regprocedure);
  if position('bool_or(m.unit_cost_exact = 0) as no_cost' in d) = 0 or position('          select sum(g.pence) as pence, coalesce(sum(g.pence) filter (where g.kind = ''delivery''), 0) as bought' in d) = 0
     or position('          having count(*) > 0) d;' in d) = 0 or position('    select p_location, p_month, ''shared''::text, ''repairs''::text, sum(c.cost_pence)::bigint, ''estimate''::text, ''maintenance''::text' in d) = 0
     or position('    having count(*) > 0;' in d) = 0 then raise exception 'fin_module_rows%', v_missing; end if;
  d := replace(d, 'bool_or(m.unit_cost_exact = 0) as no_cost', 'bool_or(m.unit_cost_exact = 0 and not (m.kind = ''delivery'' and exists (select 1 from private.fin_bill_lines l where l.movement_id = m.id and l.live))) as no_cost');
  d := replace(d, '          select sum(g.pence) as pence, coalesce(sum(g.pence) filter (where g.kind = ''delivery''), 0) as bought',
    '          , e as (select coalesce((select x.pence from private.fin_billed_more(p_org, p_location, p_month) x where x.line = ''cleaning''), 0) as more)
          select coalesce(sum(g.pence), 0) + (select e.more from e) as pence, coalesce(sum(g.pence) filter (where g.kind = ''delivery''), 0) + (select e.more from e) as bought');
  d := replace(d, '          having count(*) > 0) d;', '          having count(*) > 0 or (select e.more from e) <> 0) d;');
  -- a repair with its bill: the bill instead of the estimate. The estimate of a month that was closed stays there, and comes off where the bill counts
  d := replace(d, '    select p_location, p_month, ''shared''::text, ''repairs''::text, sum(c.cost_pence)::bigint, ''estimate''::text, ''maintenance''::text',
    '    select p_location, p_month, ''shared''::text, ''repairs''::text, sum(q.pence)::bigint, case when bool_or(q.estimate) then ''estimate'' else ''ok'' end, ''maintenance''::text from (
    select b.net_pence as pence, false as estimate from private.fin_bill_links k join private.fin_bills b on b.id = k.bill_id
    where k.organisation_id = p_org and k.live and k.kind = ''repair'' and k.counts_in = p_month and b.location_id = p_location and b.voided_at is null
    union all select -k.estimate_pence, false from private.fin_bill_links k join private.fin_bills b on b.id = k.bill_id
    where k.organisation_id = p_org and k.live and k.estimate_pence is not null and k.counts_in = p_month and b.location_id = p_location
    union all select c.cost_pence, true');
  d := replace(d, '    having count(*) > 0;', '      and not (exists (select 1 from private.fin_bill_links k where k.job_id = j.id and k.live) and not exists (select 1 from private.fin_bill_links k where k.job_id = j.id and k.live and k.estimate_pence is not null))) q
    having count(*) > 0;');
  execute d;

  d := pg_get_functiondef('private.fin_stock_month(uuid,uuid,date)'::regprocedure);
  o := '''given_pence'', coalesce(w.given, 0)))';
  if position(o in d) = 0 then raise exception 'fin_stock_month%', v_missing; end if;
  execute replace(d, o, '''given_pence'', coalesce(w.given, 0), ''late_bills_pence'', case when s.owner = ''stock'' and not s.billed then coalesce((select z.late from private.fin_billed_more(p_org, p_location, m.m0) z where z.line = u.line), 0) else 0 end))');

  d := pg_get_functiondef('private.fin_cash_moves(uuid,uuid)'::regprocedure);
  if position('      select m.month, p.location_id, k.line, sum(k.pence) as pence from m cross join private.fin_cash_places(p_org, p_company) p cross join lateral private.fin_cost_rows(p_org, p.location_id, m.month) k
      where m.due >= v_open group by 1, 2, 3' in d) = 0
     or position('  for x in
    with m as materialized (
      select g::date as month' in d) = 0 or position('where k.source_kind = ''budget'' and case when' in d) = 0 or position('case when m.source_kind = ''budget'' then null else m.event_day end' in d) = 0 then raise exception 'fin_cash_moves%', v_missing; end if;
  d := replace(d, '      select m.month, p.location_id, k.line, sum(k.pence) as pence from m cross join private.fin_cash_places(p_org, p_company) p cross join lateral private.fin_cost_rows(p_org, p.location_id, m.month) k
      where m.due >= v_open group by 1, 2, 3', '      select q.month, q.location_id, q.line, sum(q.pence) as pence from (
        select m.month, p.location_id, k.line, k.pence from m cross join private.fin_cash_places(p_org, p_company) p cross join lateral private.fin_cost_rows(p_org, p.location_id, m.month) k where m.due >= v_open
        union all select m.month, p.location_id, k.line, k.pence from m cross join private.fin_cash_places(p_org, p_company) p cross join lateral private.fin_delivered(p_org, p.location_id, m.month) k where m.due >= v_open and p.location_id is not null) q
      group by 1, 2, 3');
  d := replace(d, '  for x in
    with m as materialized (
      select g::date as month', $q$  -- delivered and no bill yet: at its price, after the supplier's days. Once payments are recorded it can't have been paid without a bill, so it is still to pay
  v_moves := v_moves || array(
    select row(greatest(t, k.due), k.due, private.fin_cash_part(u.stock_line), coalesce(max(h.name), min(u.stock_line)), -round(sum(u.pence * (1 + w.share)))::bigint, -round(sum(u.pence * w.share))::bigint, 'expected', 'delivery', u.batch_id, null, 'ahead', date_trunc('month', k.day)::date)::private.fin_cash_move
    from private.fin_unbilled(p_org, v_places) u left join public.suppliers h on h.id = u.supplier_id
    cross join lateral (select (u.at at time zone 'Europe/London')::date as day) q
    cross join lateral (select q.day, private.fin_workday(p_org, q.day + s.supplier_days, -1) as due) k
    cross join lateral (select coalesce((v_line_vat ->> u.stock_line)::numeric, 0) as share) w
    where u.pence > 0 and (k.due >= v_open or v_from is not null) and k.due <= e and private.fin_counted(p_org, u.location_id, private.fin_line_figure(u.stock_line), q.day)
    group by u.batch_id, k.due, k.day, private.fin_cash_part(u.stock_line));
  for x in
    with m as materialized (
      select g::date as month$q$);
  d := replace(d, 'where k.source_kind = ''budget'' and case when', 'where k.source_kind in (''budget'', ''delivery'') and case when');
  d := replace(d, 'case when m.source_kind = ''budget'' then null else m.event_day end', 'case when m.source_kind in (''budget'', ''delivery'') then null else m.event_day end');
  execute d;

  -- a joined bill stays of a kind that its delivery or repair can have
  d := pg_get_functiondef('public.fin_save_bill(uuid,jsonb)'::regprocedure);
  o := 'private.fin_same_words(n.supplier_name) <> private.fin_same_words(o.supplier_name)) then';
  if position(o in d) = 0 then raise exception 'fin_save_bill%', v_missing; end if;
  execute replace(d, o, 'private.fin_same_words(n.supplier_name) <> private.fin_same_words(o.supplier_name)
     or coalesce(private.fin_line_figure(n.line) = ''repairs'', false) <> (v_joined = ''repair'') or private.fin_line_figure(n.line) in (''wages'', ''agency'')
     or exists (select 1 from private.fin_lines l where l.key = n.line and l.section = ''below'')) then');

  -- what the bill does, for its page
  d := pg_get_functiondef('private.fin_bill_checked(private.fin_bills)'::regprocedure);
  o := '  select jsonb_build_object(' || E'\n';
  if position(o in d) = 0 then raise exception 'fin_bill_checked%', v_missing; end if;
  execute replace(d, o, o || $q$    'counted', exists (select 1 from private.fin_joined(b.organisation_id, b.location_id, b.from_month) j where j.bill_id = b.id and j.pence > 0 and not b.is_credit),
    'late', (select coalesce(jsonb_agg(jsonb_build_object('month', q.counts_in, 'delivered_in', q.delivered_in, 'pence', q.pence) order by q.counts_in), '[]')
             from (select c.counts_in, c.delivered_in, round(sum(c.net_pence - c.missing_pence - c.booked_pence))::bigint as pence from private.fin_counted_lines(b.organisation_id, b.location_id, array[b.id]) c
                   where c.counts_in <> c.delivered_in group by 1, 2) q where q.pence <> 0),
$q$);
end
$mig$;

revoke all on function private.fin_counted_lines(uuid, uuid, uuid[]), private.fin_credit_never(private.fin_bills), private.fin_joined(uuid, uuid, date), private.fin_billed_more(uuid, uuid, date), private.fin_delivered(uuid, uuid, date) from public, anon, authenticated;
