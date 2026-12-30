-- Taventra Hub · Finance Part 4 (3/8): orders that are written down before the goods come.
-- Plan: docs/superpowers/plans/2026-12-29-finance-part-4-bills.md, task 3.
--
--  * st_orders, st_order_lines: what was ordered from a supplier, how much, and at what price. Nothing is sent to the supplier.
--    The price has no grant: st_open_orders() gives it to people with stock.manage.
--  * st_order_deliveries: which delivery (a batch of st_movements) belongs to which order. An order can come in several deliveries.
--  * st_book_delivery(): from the version in the database, with an optional p_order_id. Calls without it do what they did.
-- Test: supabase/tests/stock_orders_test.sql

create table public.st_orders (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  supplier_id uuid not null,
  ordered_on date not null,
  expected_on date,
  status text not null default 'ordered' check (status in ('ordered', 'arrived', 'cancelled')),
  client_id uuid not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check ((status = 'ordered') = (closed_at is null)),
  unique (organisation_id, client_id),
  unique (id, organisation_id),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (supplier_id, organisation_id) references public.suppliers (id, organisation_id)
);
create index st_orders_location_idx on public.st_orders (location_id, organisation_id, status);
create index st_orders_supplier_idx on public.st_orders (supplier_id, organisation_id);
create index st_orders_created_by_idx on public.st_orders (created_by);

create table public.st_order_lines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  location_id uuid not null,
  order_id uuid not null,
  item_id uuid not null,
  quantity numeric(12,3) not null check (quantity > 0 and quantity <= 1000000),
  unit_cost_exact numeric(14,4) not null check (unit_cost_exact between 0 and 10000000),
  unique (order_id, item_id),
  foreign key (order_id, organisation_id) references public.st_orders (id, organisation_id) on delete cascade,
  foreign key (item_id, organisation_id) references public.st_items (id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (organisation_id) references public.organisations (id) on delete cascade
);
create index st_order_lines_item_idx on public.st_order_lines (item_id, organisation_id);
create index st_order_lines_org_idx on public.st_order_lines (organisation_id);
create index st_order_lines_order_idx on public.st_order_lines (order_id, organisation_id);
create index st_order_lines_location_idx on public.st_order_lines (location_id, organisation_id);

create table public.st_order_deliveries (
  batch_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  order_id uuid not null,
  foreign key (order_id, organisation_id) references public.st_orders (id, organisation_id) on delete cascade
);
create index st_order_deliveries_order_idx on public.st_order_deliveries (order_id, organisation_id);
create index st_order_deliveries_org_idx on public.st_order_deliveries (organisation_id);

alter table public.st_orders enable row level security;
alter table public.st_order_lines enable row level security;
alter table public.st_order_deliveries enable row level security;
revoke all on public.st_orders, public.st_order_lines, public.st_order_deliveries from public, anon, authenticated;
grant select on public.st_orders, public.st_order_deliveries to authenticated;
grant select (id, organisation_id, location_id, order_id, item_id, quantity) on public.st_order_lines to authenticated;
create policy "Stock users can view orders at their properties" on public.st_orders for select to authenticated using
  (organisation_id in (select private.rls_module_orgs('stock'))
    and (organisation_id in (select private.rls_permission_orgs('stock.count')) or organisation_id in (select private.rls_permission_orgs('stock.manage')))
    and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
         or (organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a)));
create policy "Stock users can view what was ordered at their properties" on public.st_order_lines for select to authenticated using
  (organisation_id in (select private.rls_module_orgs('stock'))
    and (organisation_id in (select private.rls_permission_orgs('stock.count')) or organisation_id in (select private.rls_permission_orgs('stock.manage')))
    and (organisation_id in (select private.rls_permission_orgs('locations.access_all'))
         or (organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a)));
create policy "Stock users can view which delivery an order came in" on public.st_order_deliveries for select to authenticated using
  (order_id in (select o.id from public.st_orders o));

create trigger st_orders_audit after insert or update on public.st_orders for each row execute function private.audit_row_change('organisation_id');

-- Per line: ordered, arrived so far, and still to come. More than was ordered is not "minus to come".
create function private.st_order_state(p_order uuid)
returns table (item_id uuid, quantity numeric, unit_cost_exact numeric, arrived numeric, to_come numeric)
language sql stable security definer set search_path = '' as $$
  select l.item_id, l.quantity, l.unit_cost_exact, coalesce(a.q, 0), greatest(l.quantity - coalesce(a.q, 0), 0)
  from public.st_order_lines l
  left join lateral (select sum(m.quantity_change) as q from public.st_order_deliveries d join public.st_movements m on m.batch_id = d.batch_id and m.organisation_id = d.organisation_id and m.kind = 'delivery'
                     where d.order_id = l.order_id and m.item_id = l.item_id) a on true
  where l.order_id = p_order;
$$;

create function public.st_save_order(p_organisation_id uuid, p_location_id uuid, p_supplier_id uuid, p_lines jsonb, p_expected_on date, p_client_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_today date; l record; it public.st_items; v_cost numeric;
begin
  if not coalesce(private.st_can(p_organisation_id, p_location_id, 'stock.manage'), false) then
    raise exception 'You cannot save orders at this property.' using errcode = '42501';
  end if;
  if p_client_id is null then raise exception 'Missing device id.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_client_id::text, 0));
  select o.id into v_id from public.st_orders o where o.organisation_id = p_organisation_id and o.client_id = p_client_id;
  if v_id is not null then return v_id; end if;
  if not exists (select 1 from public.suppliers s where s.id = p_supplier_id and s.organisation_id = p_organisation_id and s.archived_at is null) then
    raise exception 'Choose the supplier.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(p_organisation_id);
  if p_expected_on is not null and (p_expected_on < v_today or p_expected_on > v_today + 366) then raise exception 'Choose a day from today, up to a year ahead.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'Add between 1 and 200 items.' using errcode = 'P0001';
  end if;
  insert into public.st_orders (organisation_id, location_id, supplier_id, ordered_on, expected_on, client_id, created_by)
  values (p_organisation_id, p_location_id, p_supplier_id, v_today, p_expected_on, p_client_id, (select auth.uid())) returning id into v_id;
  for l in select private.try_uuid(x ->> 'item_id') as item_id, x ->> 'quantity' as quantity, x ->> 'unit_cost_exact' as cost from jsonb_array_elements(p_lines) x loop
    select * into it from public.st_items i where i.id = l.item_id and i.organisation_id = p_organisation_id and i.location_id = p_location_id and i.archived_at is null;
    if it.id is null then raise exception 'An item on the order is not stocked at this property.' using errcode = 'P0001'; end if;
    if l.quantity is null or l.quantity !~ '^\d{1,7}(\.\d{1,3})?$' or l.quantity::numeric not between 0.001 and 1000000 then
      raise exception 'Enter how much of % was ordered.', it.name using errcode = 'P0001';
    end if;
    if l.cost is not null and (l.cost !~ '^\d{1,8}(\.\d+)?$' or l.cost::numeric > 10000000) then raise exception 'The cost per unit of % must be between £0 and £100,000.', it.name using errcode = 'P0001'; end if;
    v_cost := coalesce(round(l.cost::numeric, 4), it.unit_cost_exact);
    begin
      insert into public.st_order_lines (organisation_id, location_id, order_id, item_id, quantity, unit_cost_exact) values (p_organisation_id, p_location_id, v_id, it.id, l.quantity::numeric, v_cost);
    exception when unique_violation then
      raise exception 'Each item can only be on the order once.' using errcode = 'P0001';
    end;
  end loop;
  return v_id;
end;
$$;

-- Nothing came: cancelled. Something came: nothing more will, so it is done with what there is.
create function public.st_cancel_order(p_organisation_id uuid, p_order_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
declare o public.st_orders; v_to text;
begin
  if not coalesce(private.st_can(p_organisation_id, null, 'stock.manage'), false) then raise exception 'You cannot change orders.' using errcode = '42501'; end if;
  select * into o from public.st_orders x where x.id = p_order_id and x.organisation_id = p_organisation_id for update;
  if o.id is null or not coalesce(private.st_can(p_organisation_id, o.location_id, 'stock.manage'), false) then raise exception 'That order was not found.' using errcode = 'P0001'; end if;
  if o.status <> 'ordered' then raise exception 'This order is closed already.' using errcode = 'P0001'; end if;
  v_to := case when exists (select 1 from public.st_order_deliveries d where d.order_id = o.id) then 'arrived' else 'cancelled' end;
  update public.st_orders set status = v_to, closed_at = now() where id = o.id;
  return v_to;
end;
$$;

create function public.st_open_orders(p_organisation_id uuid, p_location_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_manager boolean;
begin
  if p_location_id is null or not coalesce(private.st_can_count(p_organisation_id, p_location_id), false) then raise exception 'You cannot see orders at this property.' using errcode = '42501'; end if;
  v_manager := coalesce(private.st_can(p_organisation_id, p_location_id, 'stock.manage'), false);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'supplier_id', o.supplier_id, 'supplier', s.name, 'ordered_on', o.ordered_on, 'expected_on', o.expected_on,
      'started', exists (select 1 from public.st_order_deliveries d where d.order_id = o.id),
      'lines', (select jsonb_agg(jsonb_build_object('item_id', x.item_id, 'name', i.name, 'unit', i.unit, 'quantity', x.quantity, 'arrived', x.arrived, 'to_come', x.to_come)
                                 || case when v_manager then jsonb_build_object('unit_cost_exact', x.unit_cost_exact) else '{}' end order by i.name, x.item_id)
                from private.st_order_state(o.id) x join public.st_items i on i.id = x.item_id))
      order by coalesce(o.expected_on, o.ordered_on), o.created_at, o.id), '[]')
    from public.st_orders o join public.suppliers s on s.id = o.supplier_id
    where o.organisation_id = p_organisation_id and o.location_id = p_location_id and o.status = 'ordered');
end;
$$;

drop function public.st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz);
create function public.st_book_delivery(p_organisation_id uuid, p_location_id uuid, p_supplier_id uuid, p_reference text, p_lines jsonb, p_client_id uuid, p_occurred_at timestamptz default null, p_order_id uuid default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
$$;

revoke all on function private.st_order_state(uuid) from public, anon, authenticated;
revoke all on function public.st_save_order(uuid, uuid, uuid, jsonb, date, uuid), public.st_cancel_order(uuid, uuid), public.st_open_orders(uuid, uuid),
  public.st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz, uuid) from public, anon;
grant execute on function public.st_save_order(uuid, uuid, uuid, jsonb, date, uuid), public.st_cancel_order(uuid, uuid), public.st_open_orders(uuid, uuid),
  public.st_book_delivery(uuid, uuid, uuid, text, jsonb, uuid, timestamptz, uuid) to authenticated;
