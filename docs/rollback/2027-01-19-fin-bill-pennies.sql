-- Undo supabase/migrations/20270119140020_fin_bill_pennies.sql. Run the rollbacks of what comes after it first.
drop function private.fin_billed_more(uuid, uuid, date);
CREATE OR REPLACE FUNCTION private.fin_billed_more(p_org uuid, p_location uuid, p_month date)
 RETURNS TABLE(line text, pence bigint, late bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  s record; e record; q record; b record; v_any boolean; v_ends boolean; v_added bigint; v_opened bigint; v_became bigint; v_credit bigint; v_bought bigint; v_used bigint; v_more jsonb;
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
      select c.category, m.kind, m.reason, sum(m.quantity_change * m.unit_cost_exact) as pence, bool_or(m.unit_cost_exact = 0 and not (m.kind = 'delivery' and exists (select 1 from private.fin_bill_lines l where l.movement_id = m.id and l.live))) as no_cost, count(*) as n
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
  if p_owner = 'stock' then select jsonb_object_agg(x.line, x.pence) into v_more from private.fin_billed_more(p_org, p_location, m0) x; end if;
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
      bought_pence := q.bought + coalesce((v_more ->> v_line)::bigint, 0); no_cost := to_jsonb(q.no_cost); v_any := q.deliveries + q.moves > 0 or b.n > 0 or coalesce((v_more ->> v_line)::bigint, 0) <> 0; source := 'stock';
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
revoke all on function private.fin_billed_more(uuid, uuid, date) from public, anon, authenticated;
delete from supabase_migrations.schema_migrations where version = '20270119140020';
