-- Taventra Hub · Finance: deliveries and their bills are found quickly whatever the database's statistics say (02/01/2027).
--
-- A table that was emptied and counted then is taken to hold no rows, however many come, until it is counted again. PostgreSQL then walks a whole index, or compares every
-- delivery with every other, once for each row: with 3,000 bills and 3,000 deliveries the cash flow took 54 seconds instead of 8, without any accounting software.
-- Two functions of 20270119100040 and 20270119100050 did that. They give the same rows as before; each row now looks its own up (OFFSET 0 keeps PostgreSQL from turning
-- that into a join again), by its key alone: with more conditions it may walk an index that is kept for one of those.
-- Undo: docs/rollback/2027-02-10-fin-delivery-statistics.sql. Test: supabase/tests/fin_statistics_test.sql.

create or replace function private.fin_unbilled(p_org uuid, p_locations uuid[])
returns table (batch_id uuid, location_id uuid, supplier_id uuid, reference text, at timestamptz, lines integer, billed integer, pence bigint, stock_line text)
language sql stable security definer set search_path = '' as $$
  with m as materialized (
    select x.batch_id, x.location_id, x.supplier_id, x.reference, x.occurred_at, x.unit_cost_exact, i.line, l.yes is not null as billed, a.arrived
    from public.st_movements x cross join lateral (select private.fin_stock_line(y.category) as line from public.st_items y where y.id = x.item_id offset 0) i
      left join lateral (select true as yes from (select y.live from private.fin_bill_lines y where y.movement_id = x.id offset 0) z where z.live) l on true
      left join lateral (select y.arrived from private.fin_arrived(array[x.id]) y where l.yes is null offset 0) a on true
    where x.organisation_id = p_org and x.location_id = any (p_locations) and x.kind = 'delivery' and x.batch_id is not null
      and x.occurred_at >= (private.org_today(p_org) - 90)::timestamp at time zone 'Europe/London' and coalesce(private.module_enabled(p_org, 'stock'), false)
  )
  select m.batch_id, m.location_id, m.supplier_id, min(m.reference), min(m.occurred_at), count(*)::integer, (count(*) filter (where m.billed))::integer,
         coalesce(round(sum(m.arrived * m.unit_cost_exact)), 0)::bigint, m.line
  from m group by m.batch_id, m.location_id, m.supplier_id, m.line
  having bool_or(coalesce(m.arrived, 0) > 0);
$$;

create or replace function private.fin_counted_lines(p_org uuid, p_location uuid, p_bills uuid[])
returns table (line_id uuid, bill_id uuid, line text, delivered_in date, counts_in date, net_pence bigint, missing_pence bigint, booked_pence numeric)
language sql stable security definer set search_path = '' as $$
  with l as materialized (
    select l.id, l.bill_id, private.fin_stock_line(private.st_category_at(i.id, i.category, m.occurred_at)) as line, date_trunc('month', m.occurred_at at time zone 'Europe/London')::date as delivered_in,
           l.counts_in, l.net_pence, l.missing_pence, m.quantity_change * m.unit_cost_exact as booked
    from (select distinct u as id from unnest(p_bills) u) k cross join lateral (select y.voided_at, y.location_id from private.fin_bills y where y.id = k.id offset 0) b
      cross join lateral (select y.* from private.fin_bill_lines y where y.bill_id = k.id offset 0) l
      cross join lateral (select y.occurred_at, y.quantity_change, y.unit_cost_exact from public.st_movements y where y.id = l.movement_id offset 0) m
      cross join lateral (select y.id, y.category from public.st_items y where y.id = l.item_id offset 0) i
    where b.voided_at is null and b.location_id = p_location and l.organisation_id = p_org and l.live
  ), c as materialized (select x.*, private.fin_counted(p_org, p_location, private.fin_line_figure(x.line), x.delivered_in) as yes from (select distinct l.line, l.delivered_in from l) x)
  select l.id, l.bill_id, l.line, l.delivered_in, l.counts_in, l.net_pence, l.missing_pence, l.booked from l join c on c.line = l.line and c.delivered_in = l.delivered_in where c.yes;
$$;

do $p$
declare s text; x record;
begin
  for x in select * from (values
    -- the bills of a month's deliveries
    (1, 'private.fin_delivered(uuid,uuid,date)', 1, $q$from public.st_movements m join private.fin_bill_lines l on l.movement_id = m.id and l.live
      where m.$q$, $q$from public.st_movements m cross join lateral (select y.bill_id, y.live from private.fin_bill_lines y where y.movement_id = m.id offset 0) l
      where l.live and m.$q$),
    -- the bill of a payment
    (2, 'private.fin_cash_moves(uuid,uuid)', 1, $q$
  from private.fin_bill_payments f join private.fin_bills b on b.id = f.bill_id
$q$, $q$
  from private.fin_bill_payments f cross join lateral (select y.* from private.fin_bills y where y.id = f.bill_id offset 0) b
$q$),
    (3, 'private.fin_cash_moves(uuid,uuid)', 1, $q$from private.fin_bill_payments f join private.fin_bills b on b.id = f.bill_id
        where s.vat_scheme = 'cash'$q$, $q$from private.fin_bill_payments f cross join lateral (select y.* from private.fin_bills y where y.id = f.bill_id offset 0) b
        where s.vat_scheme = 'cash'$q$),
    -- whether somebody sees a bill is asked only of the bills that are looked at, not of every bill that there is
    (4, 'public.fin_bill(uuid,uuid)', 2, $q$join private.fin_bills x on x.id = t.id where private.fin_sees_bill(x))$q$, $q$cross join lateral (select y from private.fin_bills y where y.id = t.id offset 0) x where private.fin_sees_bill(x.y))$q$),
    -- what is asked back, of its own bill and line
    (5, 'public.fin_credits_to_chase(uuid,uuid,text)', 1, $q$from private.fin_credits_asked a join private.fin_bills b on b.id = a.bill_id join private.fin_bill_lines l on l.id = a.line_id join public.st_items i on i.id = l.item_id
    cross join lateral$q$, $q$from private.fin_credits_asked a cross join lateral (select y as b from private.fin_bills y where y.id = a.bill_id offset 0) o
    cross join lateral (select (o.b).id, (o.b).location_id, (o.b).supplier_name, (o.b).reference, (o.b).voided_at) b
    cross join lateral (select y.item_id, y.movement_id, y.quantity from private.fin_bill_lines y where y.id = a.line_id offset 0) l cross join lateral (select y.name, y.unit from public.st_items y where y.id = l.item_id offset 0) i
    cross join lateral$q$),
    (6, 'public.fin_credits_to_chase(uuid,uuid,text)', 1, $q$private.fin_sees_bill(b)$q$, $q$private.fin_sees_bill(o.b)$q$)
  ) v(n, fn, times, a, b) order by v.n loop
    s := pg_get_functiondef(x.fn::regprocedure);
    -- each text has to be there as often as it was, or nothing changes
    if length(s) - length(replace(s, x.a, '')) <> x.times * length(x.a) then raise exception '% has changed: read it again (%).', x.fn, x.n; end if;
    execute replace(s, x.a, x.b);
  end loop;
end $p$;
