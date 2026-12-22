-- Taventra Hub · Stock items, counts sign-off and costs belong to the kitchen and the bar (22/12/2026).
-- Before: anyone with stock.manage at a property added, edited and archived items, adjusted stock,
-- signed off counts and read unit costs, dish costs and GP. Now stock.manage counts for whole-property
-- and all-access people and the property's kitchen and bar departments; at a property with neither,
-- for everyone assigned there who holds it (private.rls_stock_locations). Stock items carry no
-- department. Everyone keeps what stock.count gives them: waste, deliveries and counting, no costs.
-- Suppliers are business-wide: stock.manage must count at one property at least (Food Safety managers
-- keep their own way in, as before).
-- Previous definitions: 20261204190040_p7c_stock_functions (st_can, st_item_costs, st_stocktake_lines),
-- 20261209100600_report_action_plan_settings (report_stock), 20261218210000_recipe_costing (rc_can,
-- check_rc_site, rc_* policies).
-- st_item_costs and st_stocktake_lines now ask once per call, not once per row.
-- Rollback: docs/rollback/2026-12-22-department-home-other-limits.sql.

create or replace function private.st_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_member(p_org, 'stock')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then true
             else private.can_access_location(p_org, p_location) end
    and (p_perm <> 'stock.manage'
         or exists (select 1 from private.rls_stock_locations() k
                    where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)));
$$;

create or replace function public.st_item_costs(p_organisation_id uuid, p_location_id uuid default null)
returns table (item_id uuid, unit_cost_pence integer)
language sql stable security definer set search_path = '' as $$
  select i.id, i.unit_cost_pence
  from public.st_items i
  where i.organisation_id = p_organisation_id
    and (p_location_id is null or i.location_id = p_location_id)
    and (select private.st_can(p_organisation_id, null, 'stock.manage'))
    and i.location_id in (select k.location_id from private.rls_stock_locations() k
                          where k.organisation_id = p_organisation_id);
$$;

create or replace function public.st_stocktake_lines(p_organisation_id uuid, p_stocktake_id uuid)
returns table (item_id uuid, expected numeric, counted numeric, difference numeric, value_pence bigint)
language sql stable security definer set search_path = '' as $$
  with s as materialized (
    select t.id, private.st_can(p_organisation_id, t.location_id, 'stock.manage') as costs
    from public.st_stocktakes t
    where t.id = p_stocktake_id and t.organisation_id = p_organisation_id
      and private.st_can_count(p_organisation_id, t.location_id)
  )
  select m.item_id, m.quantity_after - m.quantity_change, m.quantity_after, m.quantity_change,
         case when s.costs then round(m.quantity_change * m.unit_cost_pence)::bigint end
  from s
  join public.st_movements m on m.stocktake_id = s.id
  where m.organisation_id = p_organisation_id and m.kind = 'count';
$$;

create or replace function private.rc_can(p_org uuid, p_location uuid)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return (select auth.uid()) is not null
     and private.module_member(p_org, 'allergens')
     and private.st_can(p_org, p_location, 'stock.manage');
end;
$$;

alter policy "Stock managers can read recipe costings" on public.rc_costings using (
  coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
  and coalesce(organisation_id in (select private.rls_module_orgs('allergens')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false)
  and coalesce(organisation_id in (select k.organisation_id from private.rls_stock_locations() k), false));
alter policy "Stock managers can read recipe costing lines" on public.rc_lines using (
  coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
  and coalesce(organisation_id in (select private.rls_module_orgs('allergens')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false)
  and coalesce(organisation_id in (select k.organisation_id from private.rls_stock_locations() k), false));
alter policy "Stock managers can read dish prices at their properties" on public.rc_prices using (
  coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
  and coalesce(organisation_id in (select private.rls_module_orgs('allergens')), false)
  and coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false)
  and coalesce((organisation_id, location_id) in
        (select k.organisation_id, k.location_id from private.rls_stock_locations() k), false));

do $patch$
declare
  r record;
  v_def text;
begin
  for r in select * from (values
    ('private.check_rc_site(uuid, uuid)',
     'if not private.can_access_location(p_org, p_location) then', 'if not private.rc_can(p_org, p_location) then'),
    ('public.report_stock(uuid, date, date, uuid)',
     '  select coalesce(timezone, ''Europe/London'') into v_tz from public.organisations where id = p_org;',
     '  -- Refused, not zero: the figures exist, they are just not this person''s to see.
  if not exists (select 1 from private.rls_stock_locations() k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception ''Stock figures are for the people who run stock at this property.'' using errcode = ''42501'';
  end if;
  select coalesce(timezone, ''Europe/London'') into v_tz from public.organisations where id = p_org;'),
    ('public.report_stock(uuid, date, date, uuid)',
     'and private.can_access_location(p_org, l.id)',
     'and private.can_access_location(p_org, l.id)
        and l.id in (select k.location_id from private.rls_stock_locations() k where k.organisation_id = p_org)')
  ) v(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    if length(v_def) - length(replace(v_def, r.old_text, '')) <> length(r.old_text) then
      raise exception '%: expected text not found once', r.fn;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end;
$patch$;
