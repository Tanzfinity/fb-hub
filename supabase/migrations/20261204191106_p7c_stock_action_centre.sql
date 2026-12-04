-- Taventra Hub · Phase 7C · Action Centre items for stock.
-- Adds, for stock managers: items at or below their reorder level (one line per
-- property, with the count; urgent when something has run out) and submitted
-- stocktakes waiting for sign-off; and, for the person who started it or a manager,
-- a stocktake left in progress for more than 12 hours. The rest of public.action_items
-- is unchanged from 20261204174754_p7b_audit_action_centre.sql: the new branches are
-- added before its final ORDER BY, and the migration stops if that line is not found.
do $m$
declare
  d text;
  marker text := E'\n  order by 2, 5 nulls last;';
  addition text := $add$

  union all
  -- Stock at or below its reorder level: one line per property, with the count (managers).
  select 'stock_low', case when bool_or(i.on_hand <= 0) then 2 else 3 end,
         l.name, count(*)::text, (private.org_today(p_organisation_id)::timestamp at time zone org.tz),
         '/stock/order', md5('stock_low:' || i.location_id || ':' || private.org_today(p_organisation_id))::uuid,
         i.location_id
  from public.st_items i
  join public.locations l on l.id = i.location_id
  cross join org
  where i.organisation_id = p_organisation_id and i.archived_at is null
    and i.reorder_level is not null and i.on_hand <= i.reorder_level
    and private.module_member(p_organisation_id, 'stock')
    and private.has_permission(p_organisation_id, 'stock.manage')
  group by i.location_id, l.name, org.tz

  union all
  -- Submitted stocktakes waiting for a manager to sign them off.
  select 'stocktake_approval', 3, l.name, coalesce(s.category, ''), s.submitted_at,
         '/stock/stocktakes/' || s.id, s.id, s.location_id
  from public.st_stocktakes s
  join public.locations l on l.id = s.location_id
  where s.organisation_id = p_organisation_id and s.status = 'submitted'
    and private.module_member(p_organisation_id, 'stock')
    and private.has_permission(p_organisation_id, 'stock.manage')

  union all
  -- A stocktake left in progress for more than 12 hours (who started it, or managers).
  select 'stocktake_open', 3, l.name, coalesce(s.category, ''), s.started_at,
         '/stock/stocktakes/' || s.id, s.id, s.location_id
  from public.st_stocktakes s
  join public.locations l on l.id = s.location_id
  where s.organisation_id = p_organisation_id and s.status = 'in_progress'
    and s.started_at < now() - interval '12 hours'
    and private.module_member(p_organisation_id, 'stock')
    and (s.started_by = (select auth.uid()) or private.has_permission(p_organisation_id, 'stock.manage'))
$add$;
begin
  d := pg_get_functiondef('public.action_items(uuid)'::regprocedure);
  if position(marker in d) = 0 then
    raise exception 'action_items: final ORDER BY not found';
  end if;
  if position('stock_low' in d) > 0 then
    raise exception 'action_items: stock items already present';
  end if;
  execute replace(d, marker, addition || marker);
end;
$m$;
