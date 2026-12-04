-- Taventra Hub · Phase 7C · Stock in Reports.
-- public.report_stock(org, from, to, location): per property, the value of deliveries
-- booked in, waste (with the reasons and the most-wasted items), stocktakes submitted
-- and their variance, plus today's stock value and the number of items at or below
-- their reorder level. Values use the cost per unit at the time of each movement.
-- Costs are for stock managers only, so this runs as the definer and includes only
-- the properties where the caller has stock.manage.
create or replace function public.report_stock(p_org uuid, p_from date, p_to date, p_location uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 3660 then
    raise exception 'Choose a period of up to ten years.' using errcode = 'P0001';
  end if;
  if not (private.module_member(p_org, 'stock') and private.has_permission(p_org, 'stock.manage')) then
    return jsonb_build_object('properties', '[]'::jsonb, 'reasons', '[]'::jsonb, 'top_waste', '[]'::jsonb);
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
    ),
    mv as (
      select m.location_id, m.item_id, m.kind, m.reason, m.stocktake_id,
             round(m.quantity_change * m.unit_cost_pence)::bigint as value
      from public.st_movements m
      where m.organisation_id = p_org and m.location_id in (select id from locs)
        and (m.occurred_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id,
             coalesce(sum(value) filter (where kind = 'delivery'), 0) as delivered,
             count(*) filter (where kind = 'delivery') as delivery_lines,
             coalesce(-sum(value) filter (where kind = 'waste'), 0) as wasted,
             count(*) filter (where kind = 'waste') as waste_records,
             coalesce(sum(value) filter (where kind = 'count'), 0) as variance,
             coalesce(sum(abs(value)) filter (where kind = 'count'), 0) as variance_abs
      from mv group by location_id
    ),
    takes as (
      select s.location_id, count(*) as stocktakes
      from public.st_stocktakes s
      where s.organisation_id = p_org and s.location_id in (select id from locs)
        and s.status in ('submitted', 'approved')
        and (s.submitted_at at time zone v_tz)::date between p_from and p_to
      group by s.location_id
    ),
    now_stock as (
      select i.location_id, sum(round(greatest(i.on_hand, 0) * i.unit_cost_pence))::bigint as stock_value,
             count(*) filter (where i.reorder_level is not null and i.on_hand <= i.reorder_level) as low_items,
             count(*) as items
      from public.st_items i
      where i.organisation_id = p_org and i.location_id in (select id from locs) and i.archived_at is null
      group by i.location_id
    )
    select jsonb_build_object(
      'properties', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'location_id', l.id, 'name', l.name,
                 'delivered_pence', coalesce(p.delivered, 0), 'delivery_lines', coalesce(p.delivery_lines, 0),
                 'waste_pence', coalesce(p.wasted, 0), 'waste_records', coalesce(p.waste_records, 0),
                 'stocktakes', coalesce(t.stocktakes, 0),
                 'variance_pence', coalesce(p.variance, 0), 'variance_abs_pence', coalesce(p.variance_abs, 0),
                 'stock_value_pence', coalesce(n.stock_value, 0), 'low_items', coalesce(n.low_items, 0),
                 'items', coalesce(n.items, 0))
               order by l.name)
        from locs l
        left join per_location p on p.location_id = l.id
        left join takes t on t.location_id = l.id
        left join now_stock n on n.location_id = l.id
        where n.items is not null or p.location_id is not null), '[]'::jsonb),
      'reasons', coalesce((
        select jsonb_agg(jsonb_build_object('reason', r.reason, 'value_pence', r.value, 'records', r.records)
               order by r.value desc)
        from (select reason, -sum(value) as value, count(*) as records from mv where kind = 'waste' group by reason) r),
        '[]'::jsonb),
      'top_waste', coalesce((
        select jsonb_agg(jsonb_build_object('item_id', w.item_id, 'name', i.name, 'location', l.name,
                                            'value_pence', w.value, 'records', w.records)
               order by w.value desc, i.name)
        from (select item_id, -sum(value) as value, count(*) as records from mv where kind = 'waste'
              group by item_id order by 2 desc limit 5) w
        join public.st_items i on i.id = w.item_id
        join public.locations l on l.id = i.location_id), '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.report_stock(uuid, date, date, uuid) from public, anon;
grant execute on function public.report_stock(uuid, date, date, uuid) to authenticated;
