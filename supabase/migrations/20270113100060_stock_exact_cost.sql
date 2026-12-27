-- Taventra Hub · Finance Part 3, 6/8: what stock costs, exactly.
-- Plan: docs/superpowers/plans/2026-12-27-finance-part-3-daily-close-gross-profit.md, task 5.
--
--  * st_items.unit_cost_exact and st_movements.unit_cost_exact: the cost per unit in pence, to a ten-thousandth. unit_cost_pence stays and is always that cost
--    rounded; a trigger keeps the two in step whichever one is written. Every old row starts with its whole-pence cost, so every figure made before stays the same.
--  * Every value is worked out from the exact cost: 500 g at 0.4p a gram is £2.00, where whole pence made it nothing.
--  * supplier_return: goods sent back to a supplier. Only takes stock off, only by the people who run stock. It is less bought, never waste.
--  * staff_meal and free_item: recorded like waste, taken off the stock like waste, shown apart, and in no waste figure.
--  * Costs stay out of reach of people who only count: the new columns are not granted to anyone.
-- Tests: supabase/tests/stock_cost_test.sql; stock_test, waste_week_test, recipe_costing_test and performance_summary_test are unchanged.

alter table public.st_items add column unit_cost_exact numeric(14, 4);
alter table public.st_movements add column unit_cost_exact numeric(14, 4);
update public.st_items set unit_cost_exact = unit_cost_pence;
update public.st_movements set unit_cost_exact = unit_cost_pence;

create function private.st_cost_in_step()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.unit_cost_exact is null or (tg_op = 'UPDATE' and new.unit_cost_exact is not distinct from old.unit_cost_exact and new.unit_cost_pence is distinct from old.unit_cost_pence) then
    new.unit_cost_exact := new.unit_cost_pence;
  end if;
  new.unit_cost_pence := round(new.unit_cost_exact);
  return new;
end;
$$;
revoke all on function private.st_cost_in_step() from public, anon, authenticated;
create trigger st_items_cost before insert or update of unit_cost_pence, unit_cost_exact on public.st_items for each row execute function private.st_cost_in_step();
create trigger st_movements_cost before insert or update of unit_cost_pence, unit_cost_exact on public.st_movements for each row execute function private.st_cost_in_step();

alter table public.st_items alter column unit_cost_exact set not null, add constraint st_items_cost_check check (unit_cost_pence = round(unit_cost_exact) and unit_cost_exact between 0 and 10000000);
alter table public.st_movements alter column unit_cost_exact set not null, add constraint st_movements_cost_check check (unit_cost_pence = round(unit_cost_exact) and unit_cost_exact >= 0);

drop trigger st_items_audit on public.st_items;
create trigger st_items_audit after insert or update of name, category, unit, storage_area, supplier_id,
  supplier_code, unit_cost_pence, unit_cost_exact, par_level, reorder_level, archived_at, location_id on public.st_items
  for each row execute function private.audit_row_change('organisation_id');

alter table public.st_movements drop constraint st_movements_reason_check, drop constraint st_movements_check, drop constraint st_movements_check2;
alter table public.st_movements
  add constraint st_movements_reason_check check (reason is null or reason in
    ('out_of_date', 'spoiled', 'damaged', 'over_production', 'returned', 'staff_meal', 'free_item', 'correction', 'transfer', 'supplier_return', 'other')),
  add constraint st_movements_check check (kind <> 'waste' or (quantity_change < 0 and reason in ('out_of_date', 'spoiled', 'damaged', 'over_production', 'returned', 'staff_meal', 'free_item', 'other'))),
  add constraint st_movements_check2 check (kind <> 'adjustment' or (reason in ('correction', 'transfer', 'supplier_return', 'other') and quantity_change <> 0 and (reason <> 'supplier_return' or quantity_change < 0)));

-- Waste, and not a meal for staff or something given away. Every waste figure asks this.
create function private.st_is_waste(p_kind text, p_reason text)
returns boolean
language sql immutable set search_path = '' as $$ select p_kind = 'waste' and p_reason is distinct from 'staff_meal' and p_reason is distinct from 'free_item'; $$;
revoke all on function private.st_is_waste(text, text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.st_move(p_item st_items, p_kind text, p_change numeric, p_reason text, p_note text, p_supplier uuid, p_reference text, p_stocktake uuid, p_batch uuid, p_client_id uuid, p_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
  v_after numeric := p_item.on_hand + p_change;
begin
  if abs(v_after) > 100000000 then
    raise exception 'That quantity is too large.' using errcode = 'P0001';
  end if;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after,
    unit_cost_exact, reason, note, supplier_id, reference, stocktake_id, batch_id, client_id, recorded_by, occurred_at)
  values (p_item.organisation_id, p_item.location_id, p_item.id, p_kind, p_change, v_after,
    p_item.unit_cost_exact, p_reason, p_note, p_supplier, p_reference, p_stocktake, p_batch, p_client_id,
    (select auth.uid()), coalesce(p_at, now()))
  returning id into v_id;
  update public.st_items set on_hand = v_after,
    last_counted_at = case when p_kind = 'count' then coalesce(p_at, now()) else last_counted_at end
  where id = p_item.id;
  return v_id;
end;
$function$;

drop function public.st_save_item(uuid, uuid, uuid, text, text, text, text, uuid, text, integer, numeric, numeric, numeric);
CREATE OR REPLACE FUNCTION public.st_save_item(p_organisation_id uuid, p_item_id uuid, p_location_id uuid, p_name text, p_category text, p_unit text, p_storage_area text, p_supplier_id uuid, p_supplier_code text, p_unit_cost_pence integer, p_par_level numeric, p_reorder_level numeric, p_opening_quantity numeric DEFAULT NULL::numeric, p_unit_cost_exact numeric DEFAULT NULL::numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  it public.st_items;
  v_id uuid := p_item_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_location uuid := p_location_id;
  -- without an exact cost the whole pence count, as before; the trigger keeps the exact one when they did not change
  v_cost numeric := coalesce(round(p_unit_cost_exact, 4), p_unit_cost_pence);
begin
  if p_item_id is not null then
    select * into it from public.st_items where id = p_item_id and organisation_id = p_organisation_id for update;
    if it.id is null then
      raise exception 'Stock item not found.' using errcode = 'P0002';
    end if;
    v_location := it.location_id; -- an item stays at its property
  end if;
  if v_location is null or not private.st_can(p_organisation_id, v_location, 'stock.manage') then
    raise exception 'You cannot change stock items at this property.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Give the item a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if p_category not in ('food', 'soft_drinks', 'alcohol', 'cleaning', 'packaging', 'other') then
    raise exception 'Choose a category.' using errcode = 'P0001';
  end if;
  if p_unit not in ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion') then
    raise exception 'Choose a unit.' using errcode = 'P0001';
  end if;
  if p_unit_cost_exact > 0 and v_cost = 0 then
    raise exception 'That cost for one unit is too small to keep. Count the item in a larger unit.' using errcode = 'P0001';
  end if;
  if v_cost is null or v_cost not between 0 and 10000000 then
    raise exception 'The cost per unit must be between £0 and £100,000.' using errcode = 'P0001';
  end if;
  if (p_par_level is not null and p_par_level not between 0 and 1000000)
     or (p_reorder_level is not null and p_reorder_level not between 0 and 1000000) then
    raise exception 'Levels must be between 0 and 1,000,000.' using errcode = 'P0001';
  end if;
  if p_par_level is not null and p_reorder_level is not null and p_reorder_level > p_par_level then
    raise exception 'The reorder level cannot be above the par level.' using errcode = 'P0001';
  end if;
  if p_supplier_id is not null and not exists (select 1 from public.suppliers s
      where s.id = p_supplier_id and s.organisation_id = p_organisation_id and s.archived_at is null) then
    raise exception 'Choose a current supplier.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.st_items x where x.location_id = v_location and x.archived_at is null
             and lower(btrim(x.name)) = lower(v_name) and x.id is distinct from p_item_id) then
    raise exception 'There is already an item called % at this property.', v_name using errcode = 'P0001';
  end if;

  if v_id is null then
    if p_opening_quantity is not null and p_opening_quantity not between 0 and 1000000 then
      raise exception 'The opening quantity must be between 0 and 1,000,000.' using errcode = 'P0001';
    end if;
    insert into public.st_items (organisation_id, location_id, name, category, unit, storage_area, supplier_id,
      supplier_code, unit_cost_exact, par_level, reorder_level, created_by)
    values (p_organisation_id, v_location, v_name, p_category, p_unit, nullif(btrim(coalesce(p_storage_area, '')), ''),
      p_supplier_id, nullif(btrim(coalesce(p_supplier_code, '')), ''), v_cost, p_par_level, p_reorder_level,
      (select auth.uid()))
    returning * into it;
    v_id := it.id;
    if coalesce(p_opening_quantity, 0) > 0 then
      perform private.st_move(it, 'opening', p_opening_quantity, null, null, null, null, null, null, null, now());
    end if;
  else
    update public.st_items set name = v_name, category = p_category, unit = p_unit,
      storage_area = nullif(btrim(coalesce(p_storage_area, '')), ''), supplier_id = p_supplier_id,
      supplier_code = nullif(btrim(coalesce(p_supplier_code, '')), ''), unit_cost_exact = case when p_unit_cost_exact is null and v_cost = unit_cost_pence then unit_cost_exact else v_cost end,
      par_level = p_par_level, reorder_level = p_reorder_level, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$function$;
revoke all on function public.st_save_item(uuid, uuid, uuid, text, text, text, text, uuid, text, integer, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.st_save_item(uuid, uuid, uuid, text, text, text, text, uuid, text, integer, numeric, numeric, numeric, numeric) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.st_book_delivery(p_organisation_id uuid, p_location_id uuid, p_supplier_id uuid, p_reference text, p_lines jsonb, p_client_id uuid, p_occurred_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  it public.st_items;
  v_line jsonb;
  v_qty numeric;
  v_cost numeric;
  v_manager boolean;
  v_at timestamptz := private.st_when(p_occurred_at);
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  if p_client_id is null then
    raise exception 'Missing device id.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.st_movements m where m.batch_id = p_client_id and m.organisation_id = p_organisation_id) then
    return p_client_id; -- a retry from the device
  end if;
  if not private.st_can_count(p_organisation_id, p_location_id) then
    raise exception 'You cannot book deliveries in at this property.' using errcode = '42501';
  end if;
  v_manager := private.st_can(p_organisation_id, p_location_id, 'stock.manage');
  if p_supplier_id is not null and not exists (select 1 from public.suppliers s
      where s.id = p_supplier_id and s.organisation_id = p_organisation_id) then
    raise exception 'Supplier not found.' using errcode = 'P0001';
  end if;
  if char_length(v_ref) > 60 then
    raise exception 'The invoice or delivery note reference must be 60 characters or fewer.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Add between 1 and 200 lines.' using errcode = 'P0001';
  end if;
  if (select count(distinct x ->> 'item_id') from jsonb_array_elements(p_lines) x) <> jsonb_array_length(p_lines) then
    raise exception 'Each item can only be on the delivery once.' using errcode = 'P0001';
  end if;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    select * into it from public.st_items
      where id = private.try_uuid(v_line ->> 'item_id') and organisation_id = p_organisation_id
        and location_id = p_location_id
      for update;
    if it.id is null then
      raise exception 'An item on the delivery is not stocked at this property.' using errcode = 'P0001';
    end if;
    if it.archived_at is not null then
      raise exception '% is archived.', it.name using errcode = 'P0001';
    end if;
    v_qty := (v_line ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 1000000 then
      raise exception 'Enter how much of % came in.', it.name using errcode = 'P0001';
    end if;
    v_cost := round((v_line ->> 'unit_cost_exact')::numeric, 4);
    if v_manager and v_cost = 0 and (v_line ->> 'unit_cost_exact')::numeric > 0 then
      raise exception 'The cost for one unit of % is too small to keep. Count the item in a larger unit.', it.name using errcode = 'P0001';
    end if;
    -- whole pence that did not change leave the exact cost alone
    if v_cost is null and (v_line ->> 'unit_cost_pence')::integer <> it.unit_cost_pence then v_cost := (v_line ->> 'unit_cost_pence')::integer; end if;
    if v_cost is not null and v_manager and v_cost <> it.unit_cost_exact then
      if v_cost not between 0 and 10000000 then
        raise exception 'The cost per unit of % must be between £0 and £100,000.', it.name using errcode = 'P0001';
      end if;
      update public.st_items set unit_cost_exact = v_cost, updated_at = now() where id = it.id returning * into it;
    end if;
    perform private.st_move(it, 'delivery', v_qty, null, null, p_supplier_id, v_ref, null, p_client_id, null, v_at);
  end loop;
  return p_client_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.st_record_waste(p_organisation_id uuid, p_item_id uuid, p_quantity numeric, p_reason text, p_note text, p_client_id uuid, p_occurred_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  it public.st_items;
  v_existing uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_client_id is null then
    raise exception 'Missing device id.' using errcode = 'P0001';
  end if;
  select id into v_existing from public.st_movements where client_id = p_client_id;
  if v_existing is not null then
    return v_existing; -- a retry from the device
  end if;
  select * into it from public.st_items where id = p_item_id and organisation_id = p_organisation_id for update;
  if it.id is null or not private.st_can_count(p_organisation_id, it.location_id) then
    raise exception 'You cannot record waste for this item.' using errcode = '42501';
  end if;
  if it.archived_at is not null then
    raise exception 'This item is archived.' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > 1000000 then
    raise exception 'Enter how much was wasted.' using errcode = 'P0001';
  end if;
  if p_reason not in ('out_of_date', 'spoiled', 'damaged', 'over_production', 'returned', 'staff_meal', 'free_item', 'other') then
    raise exception 'Choose a reason.' using errcode = 'P0001';
  end if;
  if p_reason = 'other' and char_length(coalesce(v_note, '')) < 3 then
    raise exception 'Say what happened.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'The note must be 500 characters or fewer.' using errcode = 'P0001';
  end if;
  return private.st_move(it, 'waste', -p_quantity, p_reason, v_note, null, null, null, null, p_client_id,
                         private.st_when(p_occurred_at));
end;
$function$;

CREATE OR REPLACE FUNCTION public.st_adjust(p_organisation_id uuid, p_item_id uuid, p_change numeric, p_reason text, p_note text, p_client_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  it public.st_items;
  v_existing uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_client_id is null then
    raise exception 'Missing device id.' using errcode = 'P0001';
  end if;
  select id into v_existing from public.st_movements where client_id = p_client_id;
  if v_existing is not null then
    return v_existing;
  end if;
  select * into it from public.st_items where id = p_item_id and organisation_id = p_organisation_id for update;
  if it.id is null or not private.st_can(p_organisation_id, it.location_id, 'stock.manage') then
    raise exception 'You cannot adjust this stock item.' using errcode = '42501';
  end if;
  if p_change is null or p_change = 0 or abs(p_change) > 1000000 then
    raise exception 'Enter how much to add or take off.' using errcode = 'P0001';
  end if;
  if p_reason not in ('correction', 'transfer', 'supplier_return', 'other') then
    raise exception 'Choose a reason.' using errcode = 'P0001';
  end if;
  if p_reason = 'supplier_return' and p_change > 0 then
    raise exception 'Goods sent back to a supplier are taken off the stock.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) not between 3 and 500 then
    raise exception 'Say why the stock is being adjusted (3 to 500 characters).' using errcode = 'P0001';
  end if;
  return private.st_move(it, 'adjustment', p_change, p_reason, v_note, null, null, null, null, p_client_id, now());
end;
$function$;

drop function public.st_item_costs(uuid, uuid);
CREATE OR REPLACE FUNCTION public.st_item_costs(p_organisation_id uuid, p_location_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(item_id uuid, unit_cost_pence integer, unit_cost_exact numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select i.id, i.unit_cost_pence, i.unit_cost_exact
  from public.st_items i
  where i.organisation_id = p_organisation_id
    and (p_location_id is null or i.location_id = p_location_id)
    and (select private.st_can(p_organisation_id, null, 'stock.manage'))
    and i.location_id in (select k.location_id from private.rls_stock_locations() k
                          where k.organisation_id = p_organisation_id);
$function$;
revoke all on function public.st_item_costs(uuid, uuid) from public, anon;
grant execute on function public.st_item_costs(uuid, uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.st_stocktake_lines(p_organisation_id uuid, p_stocktake_id uuid)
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
         case when s.costs then round(m.quantity_change * m.unit_cost_exact)::bigint end,
         m.quantity_after - coalesce(c.quantity, m.quantity_after)
  from s
  join public.st_movements m on m.stocktake_id = s.id
  left join c on c.item_id = m.item_id
  where m.organisation_id = p_organisation_id and m.kind = 'count';
$function$;

CREATE OR REPLACE FUNCTION public.st_waste_week(p_organisation_id uuid, p_location_id uuid, p_week_start date)
 RETURNS TABLE(item_id uuid, records integer, quantity numeric, value_pence bigint, prev_value_pence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
declare
  v_tz text;
begin
  if p_location_id is null or not private.st_can(p_organisation_id, p_location_id, 'stock.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Choose a week starting on a Monday.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_organisation_id;

  return query
  with mv as (
    select m.item_id, -m.quantity_change as qty, round(-m.quantity_change * m.unit_cost_exact) as value,
           m.occurred_at >= (p_week_start::timestamp at time zone v_tz) as this_week
    from public.st_movements m
    where m.organisation_id = p_organisation_id and m.location_id = p_location_id and private.st_is_waste(m.kind, m.reason)
      and m.occurred_at >= ((p_week_start - 7)::timestamp at time zone v_tz)
      and m.occurred_at < ((p_week_start + 7)::timestamp at time zone v_tz)
  )
  select mv.item_id,
         (count(*) filter (where mv.this_week))::int,
         coalesce(sum(mv.qty) filter (where mv.this_week), 0)::numeric,
         coalesce(sum(mv.value) filter (where mv.this_week), 0)::bigint,
         coalesce(sum(mv.value) filter (where not mv.this_week), 0)::bigint
  from mv
  group by mv.item_id
  order by 4 desc, 5 desc, mv.item_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.performance_summary(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(location_id uuid, takings_pence bigint, labour_pence bigint, labour_uncosted integer, sick_days integer, sickness_pence bigint, waste_pence bigint, waste_uncosted integer, waste_top jsonb, complaints integer, checks_due integer, checks_missed integer, recovery_pence bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
#variable_conflict use_column
declare
  v_tz text;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
  v_takings boolean;
  v_pay boolean;
  v_sick boolean;
  v_sick_cost boolean;
  v_waste boolean;
  v_complaints boolean;
  v_checks boolean;
  v_recovery boolean;
  v_sc jsonb := '{}'::jsonb;
  v_whole uuid[];
  v_plans uuid[];
  v_stock uuid[];
begin
  if not (private.module_member(p_org, 'reporting') and private.has_permission(p_org, 'reports.view')) then
    raise exception 'You do not have access to reports.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = '22023';
  end if;
  select coalesce(o.timezone, 'Europe/London') into v_tz from public.organisations o where o.id = p_org;
  v_today := private.org_today(p_org);
  v_start := (p_from::timestamp) at time zone v_tz;
  v_end := ((p_to + 1)::timestamp) at time zone v_tz;

  v_takings := private.module_enabled(p_org, 'rota') and private.has_permission(p_org, 'takings.manage');
  v_pay := private.module_enabled(p_org, 'time_attendance') and private.hr_can(p_org, 'pay.manage');
  v_sick := private.module_enabled(p_org, 'rota') and private.has_permission(p_org, 'rota.manage');
  v_sick_cost := private.module_enabled(p_org, 'rota') and private.hr_can(p_org, 'pay.manage');
  v_waste := private.module_enabled(p_org, 'stock') and private.has_permission(p_org, 'stock.manage');
  -- Property-wide figures only for the people they belong to: empty for anyone else, not zero.
  v_whole := array(select w.location_id from private.rls_whole_property_locations() w where w.organisation_id = p_org);
  v_plans := array(select w.location_id from private.rota_property_locations() w where w.organisation_id = p_org);
  v_stock := array(select w.location_id from private.rls_stock_locations() w where w.organisation_id = p_org);
  v_complaints := private.module_enabled(p_org, 'incidents');
  v_checks := private.module_enabled(p_org, 'daily_operations');
  v_recovery := private.module_enabled(p_org, 'incidents') and private.has_permission(p_org, 'incidents.manage');

  if v_sick_cost then
    select coalesce(jsonb_object_agg(s.loc, s.pence), '{}'::jsonb) into v_sc
    from (select sc.location_id::text as loc, sum(coalesce(sc.ssp_pence, 0) + coalesce(sc.cover_pence, 0))::bigint as pence
          from public.sickness_cost(p_org, p_from, p_to) sc
          where sc.location_id is not null
          group by 1) s;
  end if;

  return query
  with
  sites as (
    select l.id, l.created_at, l.archived_at
    from public.locations l
    where l.organisation_id = p_org
      and (l.archived_at is null or l.archived_at >= v_start)
      and private.can_access_location(p_org, l.id)
  ),
  sales as (
    select s.location_id as loc, s.day, s.stream, s.source, s.net_pence,
           bool_or(s.source <> 'manual') over (partition by s.location_id, s.day, s.stream) as has_system
    from public.sales_records s
    where v_takings and s.organisation_id = p_org and s.day between p_from and p_to
  ),
  takings as (
    select loc, sum(net_pence)::bigint as pence from sales
    where not (has_system and source = 'manual') group by loc
  ),
  entries as (
    select te.location_id as loc, te.membership_id,
      (te.clock_in_at at time zone v_tz)::date as d,
      greatest(0, round(extract(epoch from (te.clock_out_at - te.clock_in_at)) / 60)::int
        - coalesce(te.break_minutes_override,
            (select coalesce(sum(round(extract(epoch from (tb.ended_at - tb.started_at)) / 60)), 0)::int
             from public.time_breaks tb where tb.entry_id = te.id and tb.ended_at is not null))) as mins
    from public.time_entries te
    where v_pay and te.organisation_id = p_org and te.clock_out_at is not null
      and te.clock_in_at >= v_start and te.clock_in_at < v_end
  ),
  labour as (
    select e.loc, coalesce(sum(round(e.mins * r.rate / 60.0)) filter (where r.rate is not null), 0)::bigint as pence,
           count(*) filter (where r.rate is null)::int as uncosted
    from entries e
    left join lateral (select private.cost_rate_on(e.membership_id, e.d) as rate) r on true
    group by e.loc
  ),
  sick_people as (
    select distinct lr.membership_id as mid, d::date as day
    from public.leave_requests lr
    join public.leave_types lt on lt.id = lr.leave_type_id and lt.system_key = 'sick'
    cross join lateral generate_series(greatest(lr.starts_on, p_from), least(lr.ends_on, p_to), interval '1 day') d
    where v_sick and lr.organisation_id = p_org and lr.status = 'approved'
      and lr.starts_on <= p_to and lr.ends_on >= p_from
  ),
  sick as (
    select h.loc, count(*)::int as days
    from sick_people sp
    cross join lateral (
      select ea.location_id as loc from public.employee_assignments ea
      where ea.membership_id = sp.mid and ea.organisation_id = p_org
      order by ea.is_primary desc, ea.created_at, ea.id limit 1) h
    group by h.loc
  ),
  waste_rows as (
    select m.location_id as loc, m.item_id, -m.quantity_change as qty, nullif(m.unit_cost_exact, 0) as cost
    from public.st_movements m
    where v_waste and m.organisation_id = p_org and private.st_is_waste(m.kind, m.reason)
      and m.occurred_at >= v_start and m.occurred_at < v_end
  ),
  waste_items as (
    select w.loc, i.name, coalesce(sum(round(w.qty * w.cost)) filter (where w.cost is not null), 0)::bigint as pence,
           sum(w.qty) as quantity,
           row_number() over (partition by w.loc order by coalesce(sum(round(w.qty * w.cost)) filter (where w.cost is not null), 0) desc,
                              sum(w.qty) desc, i.name) as rn
    from waste_rows w join public.st_items i on i.id = w.item_id
    group by w.loc, i.name
  ),
  waste as (
    select w.loc, sum(round(w.qty * w.cost)) filter (where w.cost is not null)::bigint as pence,
           count(*) filter (where w.cost is null)::int as uncosted
    from waste_rows w group by w.loc
  ),
  waste_top as (
    select wi.loc, jsonb_agg(jsonb_build_object('name', wi.name, 'pence', wi.pence, 'quantity', wi.quantity) order by wi.rn) as top
    from waste_items wi where wi.rn <= 3 group by wi.loc
  ),
  complaints as (
    select ir.location_id as loc, count(*)::int as n
    from public.incident_reports ir
    where v_complaints and ir.organisation_id = p_org
      and (ir.kind = 'guest' or ir.food_category = 'complaint')
      and private.can_access_department(p_org, ir.location_id, ir.department_id)
      and ir.reported_at >= v_start and ir.reported_at < v_end
    group by 1
  ),
  recovery as (
    select g.location_id as loc, sum(g.cost_pence)::bigint as pence
    from public.guest_recoveries g
    join public.incident_reports ir on ir.id = g.incident_id
    where v_recovery and g.organisation_id = p_org
      and private.can_access_department(p_org, g.location_id, g.department_id)
      and ir.reported_at >= v_start and ir.reported_at < v_end
    group by 1
  ),
  -- Scheduled checklists due each day before today (the report_operations rule), and whether done.
  days as (
    select g::date as d from generate_series(p_from, least(p_to, v_today - 1), interval '1 day') g
    where v_checks
  ),
  due as (
    select dy.d, t.id as template_id, s.id as loc
    from days dy
    join public.checklist_templates t
      on t.organisation_id = p_org and t.current_version_id is not null
     and t.frequency in ('daily', 'weekly')
     and extract(isodow from dy.d)::smallint = any (t.weekdays)
     and (t.created_at at time zone v_tz)::date <= dy.d
     and (t.archived_at is null or (t.archived_at at time zone v_tz)::date > dy.d)
    join sites s
      on (t.location_id is null or t.location_id = s.id)
     and (s.created_at at time zone v_tz)::date <= dy.d
     and (s.archived_at is null or (s.archived_at at time zone v_tz)::date > dy.d)
  ),
  checks as (
    select du.loc, count(*)::int as due,
           count(*) filter (where not exists (
             select 1 from public.checklist_runs r
             where r.template_id = du.template_id and r.location_id = du.loc and r.run_date = du.d
               and r.is_scheduled and r.status = 'completed'))::int as missed
    from due du group by du.loc
  )
  select s.id,
    case when v_takings and s.id = any (v_whole) then coalesce(tk.pence, 0) end,
    case when v_pay then coalesce(lb.pence, 0) end,
    case when v_pay then coalesce(lb.uncosted, 0) end,
    case when v_sick and s.id = any (v_plans) then coalesce(sk.days, 0) end,
    case when v_sick_cost then coalesce((v_sc ->> s.id::text)::bigint, 0) end,
    case when v_waste and s.id = any (v_stock) then coalesce(ws.pence, 0) end,
    case when v_waste and s.id = any (v_stock) then coalesce(ws.uncosted, 0) end,
    case when v_waste and s.id = any (v_stock) then coalesce(wt.top, '[]'::jsonb) end,
    case when v_complaints then coalesce(cp.n, 0) end,
    case when v_checks then coalesce(ck.due, 0) end,
    case when v_checks then coalesce(ck.missed, 0) end,
    case when v_recovery then coalesce(rc.pence, 0) end
  from sites s
  left join takings tk on tk.loc = s.id
  left join labour lb on lb.loc = s.id
  left join sick sk on sk.loc = s.id
  left join waste ws on ws.loc = s.id
  left join waste_top wt on wt.loc = s.id
  left join complaints cp on cp.loc = s.id
  left join checks ck on ck.loc = s.id
  left join recovery rc on rc.loc = s.id
  order by s.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.report_stock(p_org uuid, p_from date, p_to date, p_location uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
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
  -- Refused, not zero: the figures exist, they are just not this person's to see.
  if not exists (select 1 from private.rls_stock_locations() k
                 where k.organisation_id = p_org and (p_location is null or k.location_id = p_location)) then
    raise exception 'Stock figures are for the people who run stock at this property.' using errcode = '42501';
  end if;
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;

  return (
    with locs as (
      select l.id, l.name from public.locations l
      where l.organisation_id = p_org and (p_location is null or l.id = p_location)
        and private.can_access_location(p_org, l.id)
        and l.id in (select k.location_id from private.rls_stock_locations() k where k.organisation_id = p_org)
    ),
    mv as (
      select m.location_id, m.item_id, m.kind, m.reason, m.stocktake_id,
             round(m.quantity_change * m.unit_cost_exact)::bigint as value
      from public.st_movements m
      where m.organisation_id = p_org and m.location_id in (select id from locs)
        and (m.occurred_at at time zone v_tz)::date between p_from and p_to
    ),
    per_location as (
      select location_id,
             coalesce(sum(value) filter (where kind = 'delivery'), 0) as delivered,
             count(*) filter (where kind = 'delivery') as delivery_lines,
             coalesce(-sum(value) filter (where private.st_is_waste(kind, reason)), 0) as wasted,
             count(*) filter (where private.st_is_waste(kind, reason)) as waste_records,
             coalesce(-sum(value) filter (where reason = 'supplier_return'), 0) as returned,
             coalesce(-sum(value) filter (where reason = 'staff_meal'), 0) as staff_meals,
             coalesce(-sum(value) filter (where reason = 'free_item'), 0) as free_items,
             count(*) filter (where reason in ('staff_meal', 'free_item')) as given_records,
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
      select i.location_id, sum(round(greatest(i.on_hand, 0) * i.unit_cost_exact))::bigint as stock_value,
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
                 'returned_pence', coalesce(p.returned, 0), 'bought_pence', coalesce(p.delivered, 0) - coalesce(p.returned, 0),
                 'staff_meal_pence', coalesce(p.staff_meals, 0), 'free_item_pence', coalesce(p.free_items, 0), 'given_records', coalesce(p.given_records, 0),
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
        from (select reason, -sum(value) as value, count(*) as records from mv where private.st_is_waste(kind, reason) group by reason) r),
        '[]'::jsonb),
      'top_waste', coalesce((
        select jsonb_agg(jsonb_build_object('item_id', w.item_id, 'name', i.name, 'location', l.name,
                                            'value_pence', w.value, 'records', w.records)
               order by w.value desc, i.name)
        from (select item_id, -sum(value) as value, count(*) as records from mv where private.st_is_waste(kind, reason)
              group by item_id order by 2 desc limit 5) w
        join public.st_items i on i.id = w.item_id
        join public.locations l on l.id = i.location_id), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.rc_recipe_cost(p_org uuid, p_recipe uuid, p_location uuid, p_path uuid[])
 RETURNS TABLE(portion_cost numeric, unmatched integer, broken boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_yield integer;
  v_total numeric := 0;
  v_unmatched integer := 0;
  v_lines integer := 0;
  v_factor numeric;
  l record;
  s record;
begin
  if p_recipe = any (p_path) or cardinality(p_path) > 5 then
    return query select 0::numeric, 0, true;
    return;
  end if;
  select c.yield_portions into v_yield
  from public.rc_costings c
  join public.allergen_recipes r on r.id = c.recipe_id and r.organisation_id = c.organisation_id and r.archived_at is null
  where c.recipe_id = p_recipe and c.organisation_id = p_org;
  if v_yield is null then
    return query select 0::numeric, 0, true;
    return;
  end if;
  for l in
    select ln.quantity, ln.unit, ln.sub_recipe_id, m.unit as item_unit, m.unit_cost_exact
    from public.rc_lines ln
    left join public.st_items i0 on i0.id = ln.st_item_id
    left join lateral (
      select i.unit, i.unit_cost_exact
      from public.st_items i
      where i.organisation_id = p_org and i.location_id = p_location and i.archived_at is null
        and lower(btrim(i.name)) = lower(btrim(i0.name))
      limit 1
    ) m on ln.st_item_id is not null
    where ln.recipe_id = p_recipe and ln.organisation_id = p_org
  loop
    v_lines := v_lines + 1;
    if l.sub_recipe_id is null then
      v_factor := private.rc_unit_factor(l.unit, l.item_unit);
      if l.item_unit is null or v_factor is null then
        v_unmatched := v_unmatched + 1;
      else
        v_total := v_total + l.quantity * v_factor * l.unit_cost_exact;
      end if;
    else
      select * into s from private.rc_recipe_cost(p_org, l.sub_recipe_id, p_location, p_path || p_recipe);
      if s.broken then
        return query select 0::numeric, v_unmatched, true;
        return;
      end if;
      v_unmatched := v_unmatched + s.unmatched;
      v_total := v_total + l.quantity * s.portion_cost;
    end if;
  end loop;
  return query select v_total / v_yield, v_unmatched, v_lines = 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rc_dish_lines(p_org uuid, p_recipe uuid, p_location uuid)
 RETURNS TABLE(line_id uuid, st_item_id uuid, sub_recipe_id uuid, label text, quantity numeric, unit text, note text, item_unit text, unit_cost_pence numeric, line_cost_pence numeric, matched boolean, sort_order integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET jit TO 'off'
AS $function$
begin
  perform private.check_rc_site(p_org, p_location);
  if p_recipe is null or not exists (
    select 1 from public.rc_costings c where c.recipe_id = p_recipe and c.organisation_id = p_org
  ) then
    raise exception 'Unknown dish' using errcode = '22023';
  end if;
  return query
  select ln.id, ln.st_item_id, ln.sub_recipe_id, coalesce(i0.name, sr.name), ln.quantity::numeric, ln.unit, ln.note,
         case when ln.sub_recipe_id is null then m.unit else 'portion' end,
         case when ln.sub_recipe_id is null then m.unit_cost_exact::numeric
              when not s.broken and s.unmatched = 0 then round(s.portion_cost, 2) end,
         case when ln.sub_recipe_id is null then round(ln.quantity * private.rc_unit_factor(ln.unit, m.unit) * m.unit_cost_exact, 2)
              when not s.broken and s.unmatched = 0 then round(ln.quantity * s.portion_cost, 2) end,
         case when ln.sub_recipe_id is null then m.unit is not null and private.rc_unit_factor(ln.unit, m.unit) is not null
              else not s.broken and s.unmatched = 0 end,
         ln.sort_order
  from public.rc_lines ln
  left join public.st_items i0 on i0.id = ln.st_item_id
  left join public.allergen_recipes sr on sr.id = ln.sub_recipe_id
  left join lateral (
    select i.unit, i.unit_cost_exact
    from public.st_items i
    where i.organisation_id = p_org and i.location_id = p_location and i.archived_at is null
      and lower(btrim(i.name)) = lower(btrim(i0.name))
    limit 1
  ) m on ln.st_item_id is not null
  left join lateral private.rc_recipe_cost(p_org, ln.sub_recipe_id, p_location, array[p_recipe]) s on ln.sub_recipe_id is not null
  where ln.recipe_id = p_recipe and ln.organisation_id = p_org
  order by ln.sort_order;
end;
$function$;
