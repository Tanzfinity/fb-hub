-- Taventra Hub · Phase 7C · Stock (basic, no till link): module, permissions, tables, RLS.
--
--  * st_suppliers: who the business buys from (shared by every property).
--  * st_items: what is kept at each property, with its unit, storage area, usual
--    supplier, cost per unit, par level and reorder level. on_hand is kept by the
--    stock functions from the movements below.
--  * st_movements: an append-only ledger of every change to a quantity: the opening
--    quantity, deliveries in, waste out (with a reason), stocktake counts and
--    manager adjustments. Each row keeps the quantity after the change, so the
--    history explains every number. Rows are never changed or removed.
--  * st_stocktakes / st_stocktake_counts: a count of a property (or one category of
--    it). Counts are append-only with device ids (the latest one per item counts);
--    submitting applies them as count movements, a manager then signs the stocktake off.
-- Costs are commercial information: signed-in users have no SELECT on the cost columns;
-- managers read them through st_item_costs() and the stock report. Signed-in users have
-- SELECT only: every write goes through the SECURITY DEFINER functions in the next
-- migration. RLS uses the set-based private.rls_* helpers.

-- Module and permissions -----------------------------------------------------------
update public.modules
  set status = 'available', depends_on = '{}',
      description = 'Stock items and suppliers per property, deliveries in, waste with reasons, stocktakes with variance, low-stock order lists. Not linked to a till.'
  where key = 'stock';

insert into public.permissions (key, module_key, description) values
  ('stock.count', 'stock', 'See stock levels, book deliveries in, record waste and count stock at their properties'),
  ('stock.manage', 'stock', 'Set up stock items and suppliers, see costs, adjust stock, sign off stocktakes and use the order list')
on conflict (key) do nothing;

-- Everyone who records food safety checks counts stock; the people who set up checks manage it.
insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'stock.count' from public.role_template_permissions where permission_key = 'food_safety.record'
union
select role_key, 'stock.manage' from public.role_template_permissions where permission_key = 'checklists.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('stock.count', 'stock.manage')
on conflict do nothing;

-- Suppliers ---------------------------------------------------------------------------
create table public.st_suppliers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 200),
  account_ref text check (account_ref is null or char_length(account_ref) <= 60),
  order_days text check (order_days is null or char_length(order_days) <= 200),
  notes text check (notes is null or char_length(notes) <= 1000),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id)
);
create unique index st_suppliers_name_key on public.st_suppliers (organisation_id, lower(btrim(name)))
  where archived_at is null;

-- Items -------------------------------------------------------------------------------
create table public.st_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  category text not null default 'food' check (category in
    ('food', 'soft_drinks', 'alcohol', 'cleaning', 'packaging', 'other')),
  unit text not null default 'each' check (unit in
    ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion')),
  storage_area text check (storage_area is null or char_length(storage_area) <= 60),
  supplier_id uuid,
  supplier_code text check (supplier_code is null or char_length(supplier_code) <= 60),
  unit_cost_pence integer not null default 0 check (unit_cost_pence between 0 and 10000000),
  par_level numeric(12, 3) check (par_level is null or par_level >= 0),
  reorder_level numeric(12, 3) check (reorder_level is null or reorder_level >= 0),
  on_hand numeric(12, 3) not null default 0,
  last_counted_at timestamptz,
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  check (par_level is null or reorder_level is null or reorder_level <= par_level),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (supplier_id, organisation_id) references public.st_suppliers (id, organisation_id)
);
create unique index st_items_name_key on public.st_items (location_id, lower(btrim(name)))
  where archived_at is null;
comment on table public.st_items is
  'Stock kept at a property. on_hand is what the records say, not a physical count; it is only as good as the deliveries, waste and counts recorded.';

-- Stocktakes ----------------------------------------------------------------------------
create table public.st_stocktakes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  category text check (category is null or category in
    ('food', 'soft_drinks', 'alcohol', 'cleaning', 'packaging', 'other')), -- null = everything
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'approved', 'cancelled')),
  client_id uuid,
  started_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz not null default now(),
  submitted_by uuid references public.profiles (id) on delete set null,
  submitted_at timestamptz,
  note text check (note is null or char_length(note) <= 1000),
  items_counted integer check (items_counted is null or items_counted >= 0),
  items_not_counted integer check (items_not_counted is null or items_not_counted >= 0),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  approval_note text check (approval_note is null or char_length(approval_note) <= 1000),
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz,
  unique (id, organisation_id),
  unique (organisation_id, client_id),
  check ((status in ('submitted', 'approved')) = (submitted_at is not null)),
  check ((status = 'approved') = (approved_at is not null)),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
-- One count at a time per property.
create unique index st_stocktakes_one_open on public.st_stocktakes (location_id) where status = 'in_progress';

create table public.st_stocktake_counts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null unique, -- generated on the device; a retry is ignored
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  stocktake_id uuid not null,
  item_id uuid not null,
  quantity numeric(12, 3) not null check (quantity >= 0 and quantity <= 1000000),
  counted_by uuid references public.profiles (id) on delete set null,
  counted_at timestamptz not null default now(),
  received_at timestamptz not null default now(),
  foreign key (stocktake_id, organisation_id) references public.st_stocktakes (id, organisation_id) on delete cascade,
  foreign key (item_id, organisation_id) references public.st_items (id, organisation_id) on delete cascade
);

-- Movements (ledger) -----------------------------------------------------------------------
create table public.st_movements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  item_id uuid not null,
  kind text not null check (kind in ('opening', 'delivery', 'waste', 'count', 'adjustment')),
  quantity_change numeric(12, 3) not null,
  quantity_after numeric(12, 3) not null,
  unit_cost_pence integer not null default 0 check (unit_cost_pence >= 0), -- cost at the time
  reason text check (reason is null or reason in
    ('out_of_date', 'spoiled', 'damaged', 'over_production', 'returned', 'correction', 'transfer', 'other')),
  note text check (note is null or char_length(note) <= 500),
  supplier_id uuid,
  reference text check (reference is null or char_length(reference) <= 60),
  stocktake_id uuid,
  batch_id uuid,  -- lines booked together (one delivery)
  client_id uuid unique,
  recorded_by uuid references public.profiles (id) on delete set null,
  occurred_at timestamptz not null default now(),
  recorded_at timestamptz not null default now(),
  check (kind <> 'waste' or (quantity_change < 0 and reason in ('out_of_date', 'spoiled', 'damaged', 'over_production', 'returned', 'other'))),
  check (kind <> 'delivery' or quantity_change > 0),
  check (kind <> 'adjustment' or (reason in ('correction', 'transfer', 'other') and quantity_change <> 0)),
  check (kind <> 'count' or stocktake_id is not null),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade,
  foreign key (item_id, organisation_id) references public.st_items (id, organisation_id) on delete cascade,
  foreign key (supplier_id, organisation_id) references public.st_suppliers (id, organisation_id),
  foreign key (stocktake_id, organisation_id) references public.st_stocktakes (id, organisation_id) on delete cascade
);
comment on table public.st_movements is
  'Append-only record of every change to a stock quantity. Never updated or deleted.';

create index st_suppliers_org_idx on public.st_suppliers (organisation_id);
create index st_suppliers_created_by_idx on public.st_suppliers (created_by);
create index st_items_org_location_idx on public.st_items (organisation_id, location_id);
create index st_items_location_idx on public.st_items (location_id);
create index st_items_supplier_idx on public.st_items (supplier_id);
create index st_items_created_by_idx on public.st_items (created_by);
create index st_stocktakes_org_idx on public.st_stocktakes (organisation_id, status, submitted_at desc);
create index st_stocktakes_location_idx on public.st_stocktakes (location_id, started_at desc);
create index st_stocktakes_started_by_idx on public.st_stocktakes (started_by);
create index st_stocktakes_submitted_by_idx on public.st_stocktakes (submitted_by);
create index st_stocktakes_approved_by_idx on public.st_stocktakes (approved_by);
create index st_stocktakes_cancelled_by_idx on public.st_stocktakes (cancelled_by);
create index st_stocktake_counts_take_idx on public.st_stocktake_counts (stocktake_id, item_id, counted_at desc);
create index st_stocktake_counts_org_idx on public.st_stocktake_counts (organisation_id);
create index st_stocktake_counts_item_idx on public.st_stocktake_counts (item_id);
create index st_stocktake_counts_counted_by_idx on public.st_stocktake_counts (counted_by);
create index st_movements_org_idx on public.st_movements (organisation_id, location_id, occurred_at desc);
create index st_movements_item_idx on public.st_movements (item_id, occurred_at desc);
create index st_movements_location_idx on public.st_movements (location_id);
create index st_movements_supplier_idx on public.st_movements (supplier_id);
create index st_movements_stocktake_idx on public.st_movements (stocktake_id);
create index st_movements_batch_idx on public.st_movements (batch_id) where batch_id is not null;
create index st_movements_recorded_by_idx on public.st_movements (recorded_by);

-- Audit log --------------------------------------------------------------------------------
create trigger st_suppliers_audit after insert or update on public.st_suppliers
  for each row execute function private.audit_row_change('organisation_id');
create trigger st_items_audit after insert or update of name, category, unit, storage_area, supplier_id,
  supplier_code, unit_cost_pence, par_level, reorder_level, archived_at, location_id on public.st_items
  for each row execute function private.audit_row_change('organisation_id');
create trigger st_stocktakes_audit after insert or update on public.st_stocktakes
  for each row execute function private.audit_row_change('organisation_id');

-- Grants and RLS: read only (and not the cost columns); writes go through the functions --
alter table public.st_suppliers enable row level security;
alter table public.st_items enable row level security;
alter table public.st_stocktakes enable row level security;
alter table public.st_stocktake_counts enable row level security;
alter table public.st_movements enable row level security;
revoke all on public.st_suppliers, public.st_items, public.st_stocktakes,
  public.st_stocktake_counts, public.st_movements from anon, authenticated;
grant select on public.st_suppliers, public.st_stocktakes, public.st_stocktake_counts to authenticated;
grant select (id, organisation_id, location_id, name, category, unit, storage_area, supplier_id, supplier_code,
  par_level, reorder_level, on_hand, last_counted_at, archived_at, created_by, created_at, updated_at)
  on public.st_items to authenticated;
grant select (id, organisation_id, location_id, item_id, kind, quantity_change, quantity_after, reason, note,
  supplier_id, reference, stocktake_id, batch_id, client_id, recorded_by, occurred_at, recorded_at)
  on public.st_movements to authenticated;

-- Suppliers: anyone with stock access in the organisation.
create policy "Stock users can view suppliers"
  on public.st_suppliers for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('stock.count')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false))
  );

-- Items, stocktakes and movements: stock users at the property.
create policy "Stock users can view items at their properties"
  on public.st_items for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('stock.count')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "Stock users can view stocktakes at their properties"
  on public.st_stocktakes for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('stock.count')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
create policy "People who can see a stocktake can view its counts"
  on public.st_stocktake_counts for select to authenticated
  using (stocktake_id in (select s.id from public.st_stocktakes s));
create policy "Stock users can view stock movements at their properties"
  on public.st_movements for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('stock.count')), false)
         or coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );
