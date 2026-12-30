-- Undo supabase/migrations/20270119100030_stock_orders.sql. Run docs/rollback/2027-01-19-fin-bill-check.sql and what comes after it first.
-- The orders are lost; the deliveries stay. Publish the app from before this change first: it books deliveries without an order.
drop function if exists public.st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz, uuid);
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
revoke all on function public.st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz) from public, anon;
grant execute on function public.st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz) to authenticated;
drop function if exists public.st_open_orders(uuid, uuid), public.st_cancel_order(uuid, uuid), public.st_save_order(uuid, uuid, uuid, jsonb, date, uuid), private.st_order_state(uuid);
drop table if exists public.st_order_deliveries, public.st_order_lines, public.st_orders;
