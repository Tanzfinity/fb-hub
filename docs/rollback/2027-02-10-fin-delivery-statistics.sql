-- Rollback of 20270210100050_fin_delivery_statistics.sql: deliveries and their bills are found as before, which is slow while the database counts a full table as empty.
-- Nothing is stored, and the answers are the same. It can be undone with or without the files of Xero (20270211…).
create or replace function private.fin_unbilled(p_org uuid, p_locations uuid[])
returns table (batch_id uuid, location_id uuid, supplier_id uuid, reference text, at timestamptz, lines integer, billed integer, pence bigint, stock_line text)
language sql stable security definer set search_path = '' as $$
  with m as materialized (
    select x.id, x.batch_id, x.location_id, x.supplier_id, x.reference, x.occurred_at, x.unit_cost_exact, private.fin_stock_line(i.category) as line, l.id is not null as billed
    from public.st_movements x join public.st_items i on i.id = x.item_id left join private.fin_bill_lines l on l.movement_id = x.id and l.live
    where x.organisation_id = p_org and x.location_id = any (p_locations) and x.kind = 'delivery' and x.batch_id is not null
      and x.occurred_at >= (private.org_today(p_org) - 90)::timestamp at time zone 'Europe/London' and coalesce(private.module_enabled(p_org, 'stock'), false)
  ), a as materialized (select * from private.fin_arrived(array(select m.id from m where not m.billed)))
  select m.batch_id, m.location_id, m.supplier_id, min(m.reference), min(m.occurred_at), count(*)::integer, (count(*) filter (where m.billed))::integer,
         coalesce(round(sum(a.arrived * m.unit_cost_exact)), 0)::bigint, m.line
  from m left join a on a.movement_id = m.id group by m.batch_id, m.location_id, m.supplier_id, m.line
  having bool_or(coalesce(a.arrived, 0) > 0);
$$;

create or replace function private.fin_counted_lines(p_org uuid, p_location uuid, p_bills uuid[])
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

do $p$
declare s text; x record;
begin
  for x in select * from (values
    (1, 'private.fin_delivered(uuid,uuid,date)', 1, $q$from public.st_movements m cross join lateral (select y.bill_id, y.live from private.fin_bill_lines y where y.movement_id = m.id offset 0) l
      where l.live and m.$q$, $q$from public.st_movements m join private.fin_bill_lines l on l.movement_id = m.id and l.live
      where m.$q$),
    (2, 'private.fin_cash_moves(uuid,uuid)', 1, $q$
  from private.fin_bill_payments f cross join lateral (select y.* from private.fin_bills y where y.id = f.bill_id offset 0) b
$q$, $q$
  from private.fin_bill_payments f join private.fin_bills b on b.id = f.bill_id
$q$),
    (3, 'private.fin_cash_moves(uuid,uuid)', 1, $q$from private.fin_bill_payments f cross join lateral (select y.* from private.fin_bills y where y.id = f.bill_id offset 0) b
        where s.vat_scheme = 'cash'$q$, $q$from private.fin_bill_payments f join private.fin_bills b on b.id = f.bill_id
        where s.vat_scheme = 'cash'$q$),
    -- whether somebody sees a bill is asked only of the bills that are looked at, not of every bill that there is
    (4, 'public.fin_bill(uuid,uuid)', 2, $q$cross join lateral (select y from private.fin_bills y where y.id = t.id offset 0) x where private.fin_sees_bill(x.y))$q$, $q$join private.fin_bills x on x.id = t.id where private.fin_sees_bill(x))$q$),
    -- what is asked back, of its own bill and line
    (5, 'public.fin_credits_to_chase(uuid,uuid,text)', 1, $q$from private.fin_credits_asked a cross join lateral (select y as b from private.fin_bills y where y.id = a.bill_id offset 0) o
    cross join lateral (select (o.b).id, (o.b).location_id, (o.b).supplier_name, (o.b).reference, (o.b).voided_at) b
    cross join lateral (select y.item_id, y.movement_id, y.quantity from private.fin_bill_lines y where y.id = a.line_id offset 0) l cross join lateral (select y.name, y.unit from public.st_items y where y.id = l.item_id offset 0) i
    cross join lateral$q$, $q$from private.fin_credits_asked a join private.fin_bills b on b.id = a.bill_id join private.fin_bill_lines l on l.id = a.line_id join public.st_items i on i.id = l.item_id
    cross join lateral$q$),
    (6, 'public.fin_credits_to_chase(uuid,uuid,text)', 1, $q$private.fin_sees_bill(o.b)$q$, $q$private.fin_sees_bill(b)$q$)
  ) v(n, fn, times, a, b) order by v.n loop
    s := pg_get_functiondef(x.fn::regprocedure);
    -- each text has to be there as often as it was, or nothing changes
    if length(s) - length(replace(s, x.a, '')) <> x.times * length(x.a) then raise exception '% has changed: read it again (%).', x.fn, x.n; end if;
    execute replace(s, x.a, x.b);
  end loop;
end $p$;
