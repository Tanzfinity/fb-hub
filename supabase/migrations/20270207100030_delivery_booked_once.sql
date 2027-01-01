-- Taventra Hub · A delivery sent twice at the same moment is booked once.
-- Before: the device's id was looked up without a lock, and st_movements has no unique rule on a delivery, so both were booked. Race check R41.
-- Roll back: docs/rollback/2027-02-07-delivery-booked-once.sql
CREATE OR REPLACE FUNCTION public.st_book_delivery(p_organisation_id uuid, p_location_id uuid, p_supplier_id uuid, p_reference text, p_lines jsonb, p_client_id uuid, p_occurred_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_order_id uuid DEFAULT NULL::uuid)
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
  o public.st_orders;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  if p_client_id is null then
    raise exception 'Missing device id.' using errcode = 'P0001';
  end if;
  -- the same delivery sent twice at the same moment: the second waits here, then finds the first
  perform pg_advisory_xact_lock(hashtextextended(p_client_id::text, 0));
  if exists (select 1 from public.st_movements m where m.batch_id = p_client_id and m.organisation_id = p_organisation_id) then
    return p_client_id; -- a retry from the device
  end if;
  if not private.st_can_count(p_organisation_id, p_location_id) then
    raise exception 'You cannot book deliveries in at this property.' using errcode = '42501';
  end if;
  if p_order_id is not null then
    select * into o from public.st_orders x where x.id = p_order_id and x.organisation_id = p_organisation_id and x.location_id = p_location_id for update;
    if o.id is null then raise exception 'That order was not found.' using errcode = 'P0001'; end if;
    if o.status = 'cancelled' then raise exception 'This order was cancelled. Book the delivery in without it.' using errcode = 'P0001'; end if;
    if o.status = 'arrived' then raise exception 'This order has arrived already. Book the delivery in without it.' using errcode = 'P0001'; end if;
    if p_supplier_id is distinct from o.supplier_id and p_supplier_id is not null then raise exception 'This order is from another supplier.' using errcode = 'P0001'; end if;
    p_supplier_id := o.supplier_id;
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
    -- nobody with a price booked it in: it came at the price it was ordered at. The item keeps its usual cost.
    if o.id is not null and not (v_manager and v_line ? 'unit_cost_exact') then
      it.unit_cost_exact := coalesce((select x.unit_cost_exact from public.st_order_lines x where x.order_id = o.id and x.item_id = it.id), it.unit_cost_exact);
    end if;
    perform private.st_move(it, 'delivery', v_qty, null, null, p_supplier_id, v_ref, null, p_client_id, null, v_at);
  end loop;
  if o.id is not null then
    insert into public.st_order_deliveries (batch_id, organisation_id, order_id) values (p_client_id, p_organisation_id, o.id);
    if not exists (select 1 from private.st_order_state(o.id) s where s.to_come > 0) then
      update public.st_orders set status = 'arrived', closed_at = now() where id = o.id;
    end if;
  end if;
  return p_client_id;
end;
$function$
;
