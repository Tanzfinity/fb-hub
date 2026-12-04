-- Taventra Hub · Phase 7C · Stock functions. Signed-in users have no INSERT, UPDATE or
-- DELETE grants on the stock tables: every change goes through these functions, which
-- check the module, the permission and the property, and write the movement ledger.
--
--  * st_save_supplier / st_set_supplier_archived (stock.manage)
--  * st_save_item / st_set_item_archived (stock.manage): an opening quantity on a new
--    item is recorded as an 'opening' movement.
--  * st_record_waste (stock.count): out of stock with a reason; device ids make retries safe.
--  * st_book_delivery (stock.count): several lines from one supplier in one go. Only
--    managers can update the cost per unit while booking in.
--  * st_adjust (stock.manage): a correction or transfer, with a note.
--  * st_start_stocktake / st_record_count / st_submit_stocktake / st_cancel_stocktake
--    (stock.count): counts are append-only, the latest per item counts; submitting sets
--    each counted item to its count with a 'count' movement for the difference.
--  * st_approve_stocktake (stock.manage): sign-off.
--  * st_item_costs / st_stocktake_lines: costs and values for managers only.

create or replace function private.st_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.module_member(p_org, 'stock')
    and private.has_permission(p_org, p_perm)
    and case when p_location is null then true
             else private.can_access_location(p_org, p_location) end;
$$;
revoke all on function private.st_can(uuid, uuid, text) from public;

create or replace function private.st_can_count(p_org uuid, p_location uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.st_can(p_org, p_location, 'stock.count') or private.st_can(p_org, p_location, 'stock.manage');
$$;
revoke all on function private.st_can_count(uuid, uuid) from public;

-- A device time is kept when it is plausible (up to 7 days ago); otherwise the server time.
create or replace function private.st_when(p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when p_at is null or p_at > now() + interval '5 minutes' or p_at < now() - interval '7 days'
              then now() else p_at end;
$$;
revoke all on function private.st_when(timestamptz) from public;

-- Writes one movement and moves on_hand. The caller has already checked access and
-- locked the item row.
create or replace function private.st_move(
  p_item public.st_items, p_kind text, p_change numeric, p_reason text, p_note text,
  p_supplier uuid, p_reference text, p_stocktake uuid, p_batch uuid, p_client_id uuid, p_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_after numeric := p_item.on_hand + p_change;
begin
  if abs(v_after) > 100000000 then
    raise exception 'That quantity is too large.' using errcode = 'P0001';
  end if;
  insert into public.st_movements (organisation_id, location_id, item_id, kind, quantity_change, quantity_after,
    unit_cost_pence, reason, note, supplier_id, reference, stocktake_id, batch_id, client_id, recorded_by, occurred_at)
  values (p_item.organisation_id, p_item.location_id, p_item.id, p_kind, p_change, v_after,
    p_item.unit_cost_pence, p_reason, p_note, p_supplier, p_reference, p_stocktake, p_batch, p_client_id,
    (select auth.uid()), coalesce(p_at, now()))
  returning id into v_id;
  update public.st_items set on_hand = v_after,
    last_counted_at = case when p_kind = 'count' then coalesce(p_at, now()) else last_counted_at end
  where id = p_item.id;
  return v_id;
end;
$$;
revoke all on function private.st_move(public.st_items, text, numeric, text, text, uuid, text, uuid, uuid, uuid, timestamptz) from public;

-- Suppliers ---------------------------------------------------------------------------
create or replace function public.st_save_supplier(
  p_organisation_id uuid, p_supplier_id uuid, p_name text, p_contact_name text, p_phone text,
  p_email text, p_account_ref text, p_order_days text, p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_supplier_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
begin
  if not private.st_can(p_organisation_id, null, 'stock.manage') then
    raise exception 'You cannot change suppliers.' using errcode = '42501';
  end if;
  if char_length(v_name) not between 2 and 120 then
    raise exception 'Give the supplier a name (2 to 120 characters).' using errcode = 'P0001';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address, or leave it blank.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.st_suppliers s where s.organisation_id = p_organisation_id
             and s.archived_at is null and lower(btrim(s.name)) = lower(v_name)
             and s.id is distinct from p_supplier_id) then
    raise exception 'There is already a supplier called %.', v_name using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.st_suppliers (organisation_id, name, contact_name, phone, email, account_ref, order_days, notes, created_by)
    values (p_organisation_id, v_name, nullif(btrim(coalesce(p_contact_name, '')), ''), nullif(btrim(coalesce(p_phone, '')), ''),
      v_email, nullif(btrim(coalesce(p_account_ref, '')), ''), nullif(btrim(coalesce(p_order_days, '')), ''),
      nullif(btrim(coalesce(p_notes, '')), ''), (select auth.uid()))
    returning id into v_id;
  else
    update public.st_suppliers set name = v_name,
      contact_name = nullif(btrim(coalesce(p_contact_name, '')), ''), phone = nullif(btrim(coalesce(p_phone, '')), ''),
      email = v_email, account_ref = nullif(btrim(coalesce(p_account_ref, '')), ''),
      order_days = nullif(btrim(coalesce(p_order_days, '')), ''), notes = nullif(btrim(coalesce(p_notes, '')), ''),
      updated_at = now()
    where id = p_supplier_id and organisation_id = p_organisation_id;
    if not found then
      raise exception 'Supplier not found.' using errcode = 'P0002';
    end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.st_set_supplier_archived(p_organisation_id uuid, p_supplier_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.st_suppliers;
begin
  if not private.st_can(p_organisation_id, null, 'stock.manage') then
    raise exception 'You cannot change suppliers.' using errcode = '42501';
  end if;
  select * into s from public.st_suppliers where id = p_supplier_id and organisation_id = p_organisation_id for update;
  if s.id is null then
    raise exception 'Supplier not found.' using errcode = 'P0002';
  end if;
  if not p_archived and exists (select 1 from public.st_suppliers x where x.organisation_id = p_organisation_id
      and x.archived_at is null and lower(btrim(x.name)) = lower(btrim(s.name)) and x.id <> s.id) then
    raise exception 'There is already a supplier called %.', s.name using errcode = 'P0001';
  end if;
  update public.st_suppliers set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
  where id = s.id;
end;
$$;

-- Items -------------------------------------------------------------------------------
create or replace function public.st_save_item(
  p_organisation_id uuid, p_item_id uuid, p_location_id uuid, p_name text, p_category text, p_unit text,
  p_storage_area text, p_supplier_id uuid, p_supplier_code text, p_unit_cost_pence integer,
  p_par_level numeric, p_reorder_level numeric, p_opening_quantity numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.st_items;
  v_id uuid := p_item_id;
  v_name text := btrim(coalesce(p_name, ''));
  v_location uuid := p_location_id;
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
  if p_unit_cost_pence is null or p_unit_cost_pence not between 0 and 10000000 then
    raise exception 'The cost per unit must be between £0 and £100,000.' using errcode = 'P0001';
  end if;
  if (p_par_level is not null and p_par_level not between 0 and 1000000)
     or (p_reorder_level is not null and p_reorder_level not between 0 and 1000000) then
    raise exception 'Levels must be between 0 and 1,000,000.' using errcode = 'P0001';
  end if;
  if p_par_level is not null and p_reorder_level is not null and p_reorder_level > p_par_level then
    raise exception 'The reorder level cannot be above the par level.' using errcode = 'P0001';
  end if;
  if p_supplier_id is not null and not exists (select 1 from public.st_suppliers s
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
      supplier_code, unit_cost_pence, par_level, reorder_level, created_by)
    values (p_organisation_id, v_location, v_name, p_category, p_unit, nullif(btrim(coalesce(p_storage_area, '')), ''),
      p_supplier_id, nullif(btrim(coalesce(p_supplier_code, '')), ''), p_unit_cost_pence, p_par_level, p_reorder_level,
      (select auth.uid()))
    returning * into it;
    v_id := it.id;
    if coalesce(p_opening_quantity, 0) > 0 then
      perform private.st_move(it, 'opening', p_opening_quantity, null, null, null, null, null, null, null, now());
    end if;
  else
    update public.st_items set name = v_name, category = p_category, unit = p_unit,
      storage_area = nullif(btrim(coalesce(p_storage_area, '')), ''), supplier_id = p_supplier_id,
      supplier_code = nullif(btrim(coalesce(p_supplier_code, '')), ''), unit_cost_pence = p_unit_cost_pence,
      par_level = p_par_level, reorder_level = p_reorder_level, updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.st_set_item_archived(p_organisation_id uuid, p_item_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.st_items;
begin
  select * into it from public.st_items where id = p_item_id and organisation_id = p_organisation_id for update;
  if it.id is null or not private.st_can(p_organisation_id, it.location_id, 'stock.manage') then
    raise exception 'You cannot change this stock item.' using errcode = '42501';
  end if;
  if not p_archived and exists (select 1 from public.st_items x where x.location_id = it.location_id
      and x.archived_at is null and lower(btrim(x.name)) = lower(btrim(it.name)) and x.id <> it.id) then
    raise exception 'There is already an item called % at this property.', it.name using errcode = 'P0001';
  end if;
  update public.st_items set archived_at = case when p_archived then coalesce(archived_at, now()) end, updated_at = now()
  where id = it.id;
end;
$$;

-- Waste, deliveries and adjustments -----------------------------------------------------
create or replace function public.st_record_waste(
  p_organisation_id uuid, p_item_id uuid, p_quantity numeric, p_reason text, p_note text,
  p_client_id uuid, p_occurred_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
  if p_reason not in ('out_of_date', 'spoiled', 'damaged', 'over_production', 'returned', 'other') then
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
$$;

-- p_lines: [{item_id, quantity, unit_cost_pence?}]. Returns the delivery's batch id.
create or replace function public.st_book_delivery(
  p_organisation_id uuid, p_location_id uuid, p_supplier_id uuid, p_reference text, p_lines jsonb,
  p_client_id uuid, p_occurred_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  it public.st_items;
  v_line jsonb;
  v_qty numeric;
  v_cost integer;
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
  if p_supplier_id is not null and not exists (select 1 from public.st_suppliers s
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
    v_cost := (v_line ->> 'unit_cost_pence')::integer;
    if v_cost is not null and v_manager and v_cost <> it.unit_cost_pence then
      if v_cost not between 0 and 10000000 then
        raise exception 'The cost per unit of % must be between £0 and £100,000.', it.name using errcode = 'P0001';
      end if;
      update public.st_items set unit_cost_pence = v_cost, updated_at = now() where id = it.id returning * into it;
    end if;
    perform private.st_move(it, 'delivery', v_qty, null, null, p_supplier_id, v_ref, null, p_client_id, null, v_at);
  end loop;
  return p_client_id;
end;
$$;

create or replace function public.st_adjust(
  p_organisation_id uuid, p_item_id uuid, p_change numeric, p_reason text, p_note text, p_client_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
  if p_reason not in ('correction', 'transfer', 'other') then
    raise exception 'Choose a reason.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) not between 3 and 500 then
    raise exception 'Say why the stock is being adjusted (3 to 500 characters).' using errcode = 'P0001';
  end if;
  return private.st_move(it, 'adjustment', p_change, p_reason, v_note, null, null, null, null, p_client_id, now());
end;
$$;

-- Stocktakes ----------------------------------------------------------------------------
create or replace function public.st_start_stocktake(
  p_organisation_id uuid, p_location_id uuid, p_category text, p_client_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.st_can_count(p_organisation_id, p_location_id) then
    raise exception 'You cannot count stock at this property.' using errcode = '42501';
  end if;
  if p_category is not null and p_category not in ('food', 'soft_drinks', 'alcohol', 'cleaning', 'packaging', 'other') then
    raise exception 'Choose a category.' using errcode = 'P0001';
  end if;
  if p_client_id is not null then
    select id into v_id from public.st_stocktakes where organisation_id = p_organisation_id and client_id = p_client_id;
    if v_id is not null then
      return v_id;
    end if;
  end if;
  -- One count at a time: join the one already going.
  select id into v_id from public.st_stocktakes where location_id = p_location_id and status = 'in_progress';
  if v_id is not null then
    return v_id;
  end if;
  if not exists (select 1 from public.st_items i where i.location_id = p_location_id and i.archived_at is null
                 and (p_category is null or i.category = p_category)) then
    raise exception 'There are no stock items to count here yet.' using errcode = 'P0001';
  end if;
  insert into public.st_stocktakes (organisation_id, location_id, category, client_id, started_by)
  values (p_organisation_id, p_location_id, p_category, p_client_id, (select auth.uid()))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.st_record_count(
  p_organisation_id uuid, p_stocktake_id uuid, p_item_id uuid, p_quantity numeric, p_client_id uuid,
  p_counted_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.st_stocktakes;
  it public.st_items;
begin
  if p_client_id is null then
    raise exception 'Missing device id.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.st_stocktake_counts where client_id = p_client_id) then
    return;
  end if;
  select * into s from public.st_stocktakes where id = p_stocktake_id and organisation_id = p_organisation_id;
  if s.id is null or not private.st_can_count(p_organisation_id, s.location_id) then
    raise exception 'You cannot count this stocktake.' using errcode = '42501';
  end if;
  if s.status <> 'in_progress' then
    raise exception 'This stocktake has already been submitted or cancelled.' using errcode = 'P0001';
  end if;
  select * into it from public.st_items where id = p_item_id and organisation_id = p_organisation_id;
  if it.id is null or it.location_id <> s.location_id or it.archived_at is not null
     or (s.category is not null and it.category <> s.category) then
    raise exception 'That item is not part of this stocktake.' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 1000000 then
    raise exception 'Enter a count between 0 and 1,000,000.' using errcode = 'P0001';
  end if;
  insert into public.st_stocktake_counts (client_id, organisation_id, stocktake_id, item_id, quantity, counted_by, counted_at)
  values (p_client_id, p_organisation_id, s.id, it.id, p_quantity, (select auth.uid()), private.st_when(p_counted_at));
end;
$$;

create or replace function public.st_submit_stocktake(p_organisation_id uuid, p_stocktake_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
    select distinct on (x.item_id) x.item_id, x.quantity, x.counted_at
    from public.st_stocktake_counts x
    join public.st_items i on i.id = x.item_id and i.archived_at is null
    where x.stocktake_id = s.id
    order by x.item_id, x.counted_at desc, x.received_at desc
  loop
    select * into it from public.st_items where id = c.item_id for update;
    perform private.st_move(it, 'count', c.quantity - it.on_hand, null, null, null, null, s.id, null, null, c.counted_at);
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
$$;

create or replace function public.st_cancel_stocktake(p_organisation_id uuid, p_stocktake_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.st_stocktakes;
begin
  select * into s from public.st_stocktakes where id = p_stocktake_id and organisation_id = p_organisation_id for update;
  if s.id is null or not (
       (s.started_by = (select auth.uid()) and private.st_can_count(p_organisation_id, s.location_id))
       or private.st_can(p_organisation_id, s.location_id, 'stock.manage')) then
    raise exception 'Only the person who started the stocktake or a manager can cancel it.' using errcode = '42501';
  end if;
  if s.status <> 'in_progress' then
    raise exception 'Only a stocktake in progress can be cancelled.' using errcode = 'P0001';
  end if;
  update public.st_stocktakes set status = 'cancelled', cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = s.id;
end;
$$;

create or replace function public.st_approve_stocktake(p_organisation_id uuid, p_stocktake_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.st_stocktakes;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into s from public.st_stocktakes where id = p_stocktake_id and organisation_id = p_organisation_id for update;
  if s.id is null or not private.st_can(p_organisation_id, s.location_id, 'stock.manage') then
    raise exception 'You cannot sign off this stocktake.' using errcode = '42501';
  end if;
  if s.status <> 'submitted' then
    raise exception 'Only a submitted stocktake can be signed off.' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'The note must be 1,000 characters or fewer.' using errcode = 'P0001';
  end if;
  update public.st_stocktakes set status = 'approved', approved_by = (select auth.uid()), approved_at = now(),
    approval_note = v_note
  where id = s.id;
  if s.submitted_by is not null and s.submitted_by <> (select auth.uid()) then
    perform private.notify(s.organisation_id, s.submitted_by, 'stock.stocktake_approved',
      'Stocktake signed off', 'Your stocktake from ' || to_char(s.submitted_at at time zone 'Europe/London', 'DD/MM/YYYY') || ' has been signed off.',
      '/stock/stocktakes/' || s.id);
  end if;
end;
$$;

-- Costs and values for managers -----------------------------------------------------------
create or replace function public.st_item_costs(p_organisation_id uuid, p_location_id uuid default null)
returns table (item_id uuid, unit_cost_pence integer)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.unit_cost_pence
  from public.st_items i
  where i.organisation_id = p_organisation_id
    and (p_location_id is null or i.location_id = p_location_id)
    and private.st_can(p_organisation_id, i.location_id, 'stock.manage');
$$;

-- Each counted item of a submitted stocktake: what the records said, what was counted,
-- the difference and (managers only) its value at the cost at the time.
create or replace function public.st_stocktake_lines(p_organisation_id uuid, p_stocktake_id uuid)
returns table (item_id uuid, expected numeric, counted numeric, difference numeric, value_pence bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.item_id, m.quantity_after - m.quantity_change, m.quantity_after, m.quantity_change,
         case when private.st_can(p_organisation_id, m.location_id, 'stock.manage')
              then round(m.quantity_change * m.unit_cost_pence)::bigint end
  from public.st_movements m
  where m.organisation_id = p_organisation_id and m.stocktake_id = p_stocktake_id and m.kind = 'count'
    and private.st_can_count(p_organisation_id, m.location_id);
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'st_save_supplier(uuid, uuid, text, text, text, text, text, text, text)',
    'st_set_supplier_archived(uuid, uuid, boolean)',
    'st_save_item(uuid, uuid, uuid, text, text, text, text, uuid, text, integer, numeric, numeric, numeric)',
    'st_set_item_archived(uuid, uuid, boolean)',
    'st_record_waste(uuid, uuid, numeric, text, text, uuid, timestamptz)',
    'st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz)',
    'st_adjust(uuid, uuid, numeric, text, text, uuid)',
    'st_start_stocktake(uuid, uuid, text, uuid)',
    'st_record_count(uuid, uuid, uuid, numeric, uuid, timestamptz)',
    'st_submit_stocktake(uuid, uuid, text)',
    'st_cancel_stocktake(uuid, uuid)',
    'st_approve_stocktake(uuid, uuid, text)',
    'st_item_costs(uuid, uuid)',
    'st_stocktake_lines(uuid, uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
