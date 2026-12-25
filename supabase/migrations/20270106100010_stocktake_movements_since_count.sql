-- Stocktakes: stock that moved after a line was counted is kept (functional test, 25/12/2026).
-- Before, submitting set stock on hand to the count alone, so a delivery booked in while people were counting
-- disappeared and showed as a loss. Now:
--   stock on hand = the count + deliveries, waste, transfers and other movements after that line was counted;
--   difference    = the count − what the records expected at the moment of counting.
-- What counts as "after": the movement happened (occurred_at) later than the count. A count is never later than when it
-- reached the server, so a phone whose clock runs fast cannot hide a delivery. A movement recorded late but dated
-- before the count was already on the shelf, so it is expected, not added.
-- Left out: counts (this stocktake's or another's) and "Correction" adjustments. They put the record right; nothing
-- moved on the shelf.

create function private.st_moved_since(p_item uuid, p_at timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(m.quantity_change), 0)
  from public.st_movements m
  where m.item_id = p_item and m.occurred_at > p_at
    and (m.kind in ('delivery', 'waste') or (m.kind = 'adjustment' and m.reason is distinct from 'correction'));
$$;
revoke all on function private.st_moved_since(uuid, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.st_submit_stocktake(p_organisation_id uuid, p_stocktake_id uuid, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.st_stocktakes;
  it public.st_items;
  c record;
  v_counted integer := 0;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into s from public.st_stocktakes where id = p_stocktake_id and organisation_id = p_organisation_id for update;
  if s.id is null or not private.st_can_count(p_organisation_id, s.location_id) then
    raise exception 'You cannot submit this stocktake.' using errcode = '42501';
  end if;
  if s.status <> 'in_progress' then
    raise exception 'This stocktake has already been submitted or cancelled.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'The note must be 1,000 characters or fewer.' using errcode = 'P0001';
  end if;
  for c in
    select distinct on (x.item_id) x.item_id, x.quantity, x.counted_at, least(x.counted_at, x.received_at) as at
    from public.st_stocktake_counts x
    join public.st_items i on i.id = x.item_id and i.archived_at is null
    where x.stocktake_id = s.id
    order by x.item_id, x.counted_at desc, x.received_at desc
  loop
    -- The lock first, then the movements: a delivery being booked now is waited for and seen.
    select * into it from public.st_items where id = c.item_id for update;
    perform private.st_move(it, 'count', c.quantity + private.st_moved_since(it.id, c.at) - it.on_hand,
                            null, null, null, null, s.id, null, null, c.counted_at);
    v_counted := v_counted + 1;
  end loop;
  if v_counted = 0 then
    raise exception 'Count at least one item before you submit.' using errcode = 'P0001';
  end if;
  update public.st_stocktakes set status = 'submitted', submitted_by = (select auth.uid()), submitted_at = now(),
    note = v_note, items_counted = v_counted,
    items_not_counted = (select count(*) from public.st_items i where i.location_id = s.location_id
                         and i.archived_at is null and (s.category is null or i.category = s.category)) - v_counted
  where id = s.id;
end;
$function$;

-- The results: what was expected when the line was counted, the count, and what moved between the count and submitting.
-- A new column at the end, so the function is dropped and made again with the same grants.
drop function public.st_stocktake_lines(uuid, uuid);
CREATE FUNCTION public.st_stocktake_lines(p_organisation_id uuid, p_stocktake_id uuid)
 RETURNS TABLE(item_id uuid, expected numeric, counted numeric, difference numeric, value_pence bigint, moved numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with s as materialized (
    select t.id, private.st_can(p_organisation_id, t.location_id, 'stock.manage') as costs
    from public.st_stocktakes t
    where t.id = p_stocktake_id and t.organisation_id = p_organisation_id
      and private.st_can_count(p_organisation_id, t.location_id)
  ),
  c as (
    select distinct on (x.item_id) x.item_id, x.quantity
    from s join public.st_stocktake_counts x on x.stocktake_id = s.id
    order by x.item_id, x.counted_at desc, x.received_at desc
  )
  select m.item_id, coalesce(c.quantity, m.quantity_after) - m.quantity_change, coalesce(c.quantity, m.quantity_after),
         m.quantity_change,
         case when s.costs then round(m.quantity_change * m.unit_cost_pence)::bigint end,
         m.quantity_after - coalesce(c.quantity, m.quantity_after)
  from s
  join public.st_movements m on m.stocktake_id = s.id
  left join c on c.item_id = m.item_id
  where m.organisation_id = p_organisation_id and m.kind = 'count';
$function$;
revoke all on function public.st_stocktake_lines(uuid, uuid) from public, anon;
grant execute on function public.st_stocktake_lines(uuid, uuid) to authenticated, service_role;
