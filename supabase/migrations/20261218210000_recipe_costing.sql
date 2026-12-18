-- Taventra Hub · Recipe costing and gross profit per dish (roadmap, owner approved 18/12/2026).
-- Design: docs/superpowers/specs/2026-12-18-recipe-costing-design.md.
-- Costs each Allergens dish from current stock prices and shows the expected gross profit per site
-- against a target. It never touches the allergen records: no writes to allergen_* tables and no
-- review marks.
--
-- * rc_costings: per dish or sub-recipe, how many portions the recipe makes and the target GP %.
-- * rc_lines: what goes into it, each a quantity of a stock item or a number of portions of a
--   sub-recipe. A line points at one stock item; at another site it uses the active stock item with
--   the same name (case and spaces ignored). No such item, or a unit that does not convert (only
--   g↔kg and ml↔litre convert), leaves the line unmatched and the dish incomplete at that site.
-- * rc_prices: the selling price per site, including VAT (0, 5 or 20%), and the cost when it was set.
-- * rc_costing(org, site): one row per costed recipe: cost per portion, GP % = (net − cost) ÷ net,
--   food cost % = cost ÷ net, net = price ÷ (1 + VAT), against the target; no GP when incomplete.
--   Sub-recipes nest up to 5 levels; a loop or deeper nesting makes the recipe incomplete.
-- Access: Stock and Allergens modules on, stock.manage, and access to the site. Writes only through
-- these functions. No personal data.
-- Tests: supabase/tests/recipe_costing_test.sql.

create table public.rc_costings (
  recipe_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  yield_portions integer not null default 1 check (yield_portions between 1 and 1000),
  target_gp_pct numeric(4, 1) not null default 70 check (target_gp_pct between 1 and 95),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  unique (recipe_id, organisation_id),
  foreign key (recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id) on delete cascade
);
comment on table public.rc_costings is
  'Recipe costing per Allergens recipe: portions made and target GP %. Written only by rc_save_costing(); read by holders of stock.manage.';
create index rc_costings_org on public.rc_costings (organisation_id);
create index rc_costings_updated_by on public.rc_costings (updated_by);

create table public.rc_lines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  recipe_id uuid not null,
  st_item_id uuid,
  sub_recipe_id uuid,
  quantity numeric(12, 3) not null check (quantity > 0 and quantity <= 100000),
  unit text not null check (unit in ('each', 'kg', 'g', 'litre', 'ml', 'bottle', 'case', 'pack', 'box', 'portion')),
  note text check (note is null or (char_length(note) between 1 and 60 and note = btrim(note))),
  sort_order integer not null default 0,
  check (num_nonnulls(st_item_id, sub_recipe_id) = 1),
  check (sub_recipe_id is null or unit = 'portion'),
  check (sub_recipe_id is distinct from recipe_id),
  foreign key (recipe_id, organisation_id) references public.rc_costings (recipe_id, organisation_id) on delete cascade,
  foreign key (st_item_id, organisation_id) references public.st_items (id, organisation_id),
  foreign key (sub_recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id)
);
comment on table public.rc_lines is
  'What goes into a costed recipe: a quantity of a stock item or portions of a sub-recipe. Written only by rc_save_costing().';
create index rc_lines_org on public.rc_lines (organisation_id);
create index rc_lines_recipe_org on public.rc_lines (recipe_id, organisation_id, sort_order);
create index rc_lines_item_org on public.rc_lines (st_item_id, organisation_id);
create index rc_lines_sub_org on public.rc_lines (sub_recipe_id, organisation_id);

create table public.rc_prices (
  recipe_id uuid not null,
  location_id uuid not null,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  price_pence integer not null check (price_pence between 1 and 100000000),
  vat_rate smallint not null default 20 check (vat_rate in (0, 5, 20)),
  cost_at_set numeric(14, 4),
  set_at timestamptz not null default now(),
  set_by uuid references auth.users (id) on delete set null,
  primary key (recipe_id, location_id),
  foreign key (recipe_id, organisation_id) references public.rc_costings (recipe_id, organisation_id) on delete cascade,
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.rc_prices is
  'Selling price of a costed dish per site, including VAT, and its cost per portion when the price was set. Written only by rc_save_price().';
create index rc_prices_org on public.rc_prices (organisation_id);
create index rc_prices_recipe_org on public.rc_prices (recipe_id, organisation_id);
create index rc_prices_location_org on public.rc_prices (location_id, organisation_id);
create index rc_prices_set_by on public.rc_prices (set_by);

alter table public.rc_costings enable row level security;
alter table public.rc_lines enable row level security;
alter table public.rc_prices enable row level security;
revoke all on public.rc_costings from public, anon, authenticated;
revoke all on public.rc_lines from public, anon, authenticated;
revoke all on public.rc_prices from public, anon, authenticated;
grant select on public.rc_costings to authenticated;
grant select on public.rc_lines to authenticated;
grant select on public.rc_prices to authenticated;

create policy "Stock managers can read recipe costings" on public.rc_costings for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
         and coalesce(organisation_id in (select private.rls_module_orgs('allergens')), false)
         and coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false));
create policy "Stock managers can read recipe costing lines" on public.rc_lines for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
         and coalesce(organisation_id in (select private.rls_module_orgs('allergens')), false)
         and coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false));
create policy "Stock managers can read dish prices at their properties" on public.rc_prices for select to authenticated
  using (coalesce(organisation_id in (select private.rls_module_orgs('stock')), false)
         and coalesce(organisation_id in (select private.rls_module_orgs('allergens')), false)
         and coalesce(organisation_id in (select private.rls_permission_orgs('stock.manage')), false)
         and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
              or coalesce((organisation_id, location_id) in (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)));

-- Converts a line's unit to the stock item's unit: g↔kg and ml↔litre; otherwise the units must match.
create function private.rc_unit_factor(p_line_unit text, p_item_unit text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_line_unit = p_item_unit then 1::numeric
    when p_line_unit = 'g' and p_item_unit = 'kg' then 0.001
    when p_line_unit = 'kg' and p_item_unit = 'g' then 1000
    when p_line_unit = 'ml' and p_item_unit = 'litre' then 0.001
    when p_line_unit = 'litre' and p_item_unit = 'ml' then 1000
  end;
$$;
revoke all on function private.rc_unit_factor(text, text) from public, anon, authenticated;

-- The caller may cost dishes: Stock and Allergens on, stock.manage, and (for a site) access to it.
create function private.rc_can(p_org uuid, p_location uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select auth.uid()) is not null
     and private.module_member(p_org, 'stock')
     and private.module_member(p_org, 'allergens')
     and private.has_permission(p_org, 'stock.manage')
     and (p_location is null or private.can_access_location(p_org, p_location));
end;
$$;
revoke all on function private.rc_can(uuid, uuid) from public, anon, authenticated;

-- Checks the caller and the site; raises 42501 (not allowed) or 22023 (unknown site).
create function private.check_rc_site(p_org uuid, p_location uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.rc_can(p_org, null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_location is null or not exists (
    select 1 from public.locations l where l.id = p_location and l.organisation_id = p_org and l.archived_at is null
  ) then
    raise exception 'Unknown site' using errcode = '22023';
  end if;
  if not private.can_access_location(p_org, p_location) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.check_rc_site(uuid, uuid) from public, anon, authenticated;

-- Cost per portion of a costed recipe at a site. p_path holds the recipes above it, to stop loops
-- and nesting deeper than 5 sub-recipe levels. broken: loop, too deep, not costed, archived or no
-- lines; unmatched: lines (here or below) with no usable stock item at the site.
create function private.rc_recipe_cost(p_org uuid, p_recipe uuid, p_location uuid, p_path uuid[])
returns table (portion_cost numeric, unmatched integer, broken boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    select ln.quantity, ln.unit, ln.sub_recipe_id, m.unit as item_unit, m.unit_cost_pence
    from public.rc_lines ln
    left join public.st_items i0 on i0.id = ln.st_item_id
    left join lateral (
      select i.unit, i.unit_cost_pence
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
        v_total := v_total + l.quantity * v_factor * l.unit_cost_pence;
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
$$;
revoke all on function private.rc_recipe_cost(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;

-- Saves a recipe's costing and replaces all its lines.
-- p_lines: [{"item_id" | "sub_recipe_id", "quantity", "unit", "note"}], at most 60.
create function public.rc_save_costing(p_org uuid, p_recipe uuid, p_yield integer, p_target numeric, p_lines jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  e jsonb;
  i integer := 0;
  v_item uuid;
  v_sub uuid;
  v_qty numeric;
  v_unit text;
  v_note text;
  v_item_unit text;
  v_item_loc uuid;
begin
  if not private.rc_can(p_org, null) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_recipe is null or not exists (
    select 1 from public.allergen_recipes r where r.id = p_recipe and r.organisation_id = p_org and r.archived_at is null
  ) then
    raise exception 'Unknown recipe' using errcode = '22023';
  end if;
  if p_yield is null or p_yield not between 1 and 1000 then
    raise exception 'Portions must be between 1 and 1000' using errcode = '22023';
  end if;
  if p_target is null or p_target not between 1 and 95 or p_target <> round(p_target, 1) then
    raise exception 'Target GP must be between 1 and 95%%' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 60 then
    raise exception 'At most 60 lines' using errcode = '22023';
  end if;

  insert into public.rc_costings (recipe_id, organisation_id, yield_portions, target_gp_pct, updated_by)
  values (p_recipe, p_org, p_yield, p_target, (select auth.uid()))
  on conflict (recipe_id) do update
    set yield_portions = excluded.yield_portions, target_gp_pct = excluded.target_gp_pct,
        updated_at = now(), updated_by = excluded.updated_by;
  delete from public.rc_lines where recipe_id = p_recipe and organisation_id = p_org;

  for e in select value from jsonb_array_elements(p_lines) loop
    i := i + 1;
    if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'quantity') is distinct from 'number'
       or jsonb_typeof(e -> 'unit') is distinct from 'string' then
      raise exception 'Line % is not valid', i using errcode = '22023';
    end if;
    begin
      v_item := nullif(e ->> 'item_id', '')::uuid;
      v_sub := nullif(e ->> 'sub_recipe_id', '')::uuid;
    exception when invalid_text_representation then
      raise exception 'Line % is not valid', i using errcode = '22023';
    end;
    v_qty := (e ->> 'quantity')::numeric;
    v_unit := e ->> 'unit';
    v_note := nullif(btrim(coalesce(e ->> 'note', '')), '');
    if num_nonnulls(v_item, v_sub) <> 1 then
      raise exception 'Line % needs a stock item or a sub-recipe', i using errcode = '22023';
    end if;
    if v_qty <= 0 or v_qty > 100000 or v_qty <> round(v_qty, 3) then
      raise exception 'Line % quantity must be more than 0 and at most 100000', i using errcode = '22023';
    end if;
    if v_note is not null and char_length(v_note) > 60 then
      raise exception 'Line % note too long', i using errcode = '22023';
    end if;
    if v_item is not null then
      select it.unit, it.location_id into v_item_unit, v_item_loc
      from public.st_items it
      where it.id = v_item and it.organisation_id = p_org and it.archived_at is null;
      if v_item_unit is null or not private.can_access_location(p_org, v_item_loc) then
        raise exception 'Line % stock item not found', i using errcode = '22023';
      end if;
      if private.rc_unit_factor(v_unit, v_item_unit) is null then
        raise exception 'Line % unit does not match the stock item', i using errcode = '22023';
      end if;
    else
      if v_sub = p_recipe or not exists (
        select 1 from public.allergen_recipes r
        where r.id = v_sub and r.organisation_id = p_org and r.is_sub_recipe and r.archived_at is null
      ) then
        raise exception 'Line % sub-recipe not found', i using errcode = '22023';
      end if;
      if v_unit <> 'portion' then
        raise exception 'Line % sub-recipes are counted in portions', i using errcode = '22023';
      end if;
    end if;
    insert into public.rc_lines (organisation_id, recipe_id, st_item_id, sub_recipe_id, quantity, unit, note, sort_order)
    values (p_org, p_recipe, v_item, v_sub, v_qty, v_unit, v_note, i);
  end loop;
end;
$$;
revoke all on function public.rc_save_costing(uuid, uuid, integer, numeric, jsonb) from public, anon;
grant execute on function public.rc_save_costing(uuid, uuid, integer, numeric, jsonb) to authenticated;

-- Sets (or, with a null price, removes) a costed dish's selling price at a site, remembering its cost now.
create function public.rc_save_price(p_org uuid, p_recipe uuid, p_location uuid, p_price_pence integer, p_vat smallint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cost numeric;
begin
  perform private.check_rc_site(p_org, p_location);
  if p_recipe is null or not exists (
    select 1 from public.rc_costings c
    join public.allergen_recipes r on r.id = c.recipe_id and r.archived_at is null
    where c.recipe_id = p_recipe and c.organisation_id = p_org
  ) then
    raise exception 'Unknown dish' using errcode = '22023';
  end if;
  if p_price_pence is null then
    delete from public.rc_prices where recipe_id = p_recipe and location_id = p_location and organisation_id = p_org;
    return;
  end if;
  if p_price_pence not between 1 and 100000000 then
    raise exception 'Price must be between 1p and £1,000,000' using errcode = '22023';
  end if;
  if p_vat is null or p_vat not in (0, 5, 20) then
    raise exception 'VAT must be 0, 5 or 20%%' using errcode = '22023';
  end if;
  select case when not x.broken and x.unmatched = 0 then x.portion_cost end into v_cost
  from private.rc_recipe_cost(p_org, p_recipe, p_location, '{}') x;
  insert into public.rc_prices (recipe_id, location_id, organisation_id, price_pence, vat_rate, cost_at_set, set_by)
  values (p_recipe, p_location, p_org, p_price_pence, p_vat, round(v_cost, 4), (select auth.uid()))
  on conflict (recipe_id, location_id) do update
    set price_pence = excluded.price_pence, vat_rate = excluded.vat_rate, cost_at_set = excluded.cost_at_set,
        set_at = now(), set_by = excluded.set_by;
end;
$$;
revoke all on function public.rc_save_price(uuid, uuid, uuid, integer, smallint) from public, anon;
grant execute on function public.rc_save_price(uuid, uuid, uuid, integer, smallint) to authenticated;

-- Every costed recipe at a site with its cost per portion, price, GP and food cost.
create function public.rc_costing(p_org uuid, p_location uuid)
returns table (
  recipe_id uuid, name text, category text, is_sub_recipe boolean, cost_pence numeric, complete boolean,
  unmatched integer, price_pence integer, vat_rate smallint, gp_pct numeric, food_cost_pct numeric,
  target_gp_pct numeric, below_target boolean, cost_moved_pct numeric)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
begin
  perform private.check_rc_site(p_org, p_location);
  return query
  with c as (
    select r.id, r.name, r.category, r.is_sub_recipe, k.target_gp_pct,
           x.portion_cost, x.unmatched, (not x.broken and x.unmatched = 0) as complete,
           p.price_pence, p.vat_rate, p.cost_at_set,
           p.price_pence / (1 + p.vat_rate / 100.0) as net
    from public.rc_costings k
    join public.allergen_recipes r on r.id = k.recipe_id and r.organisation_id = k.organisation_id and r.archived_at is null
    left join public.rc_prices p on p.recipe_id = k.recipe_id and p.location_id = p_location
    cross join lateral private.rc_recipe_cost(p_org, k.recipe_id, p_location, '{}') x
    where k.organisation_id = p_org
  )
  select c.id, c.name, c.category, c.is_sub_recipe,
         case when c.complete then round(c.portion_cost, 2) end,
         c.complete, c.unmatched, c.price_pence, c.vat_rate,
         case when c.complete and c.net > 0 then round((c.net - c.portion_cost) / c.net * 100, 1) end,
         case when c.complete and c.net > 0 then round(c.portion_cost / c.net * 100, 1) end,
         c.target_gp_pct::numeric,
         coalesce(c.complete and c.net > 0 and round((c.net - c.portion_cost) / c.net * 100, 1) < c.target_gp_pct, false),
         case when c.complete and c.cost_at_set > 0 then round((c.portion_cost - c.cost_at_set) / c.cost_at_set * 100, 1) end
  from c
  order by c.is_sub_recipe, lower(c.name);
end;
$$;
revoke all on function public.rc_costing(uuid, uuid) from public, anon;
grant execute on function public.rc_costing(uuid, uuid) to authenticated;

-- One costed recipe's lines at a site, with the stock item used there and each line's cost.
create function public.rc_dish_lines(p_org uuid, p_recipe uuid, p_location uuid)
returns table (
  line_id uuid, st_item_id uuid, sub_recipe_id uuid, label text, quantity numeric, unit text, note text,
  item_unit text, unit_cost_pence numeric, line_cost_pence numeric, matched boolean, sort_order integer)
language plpgsql
stable
security definer
set search_path = ''
set jit = off
as $$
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
         case when ln.sub_recipe_id is null then m.unit_cost_pence::numeric
              when not s.broken and s.unmatched = 0 then round(s.portion_cost, 2) end,
         case when ln.sub_recipe_id is null then round(ln.quantity * private.rc_unit_factor(ln.unit, m.unit) * m.unit_cost_pence, 2)
              when not s.broken and s.unmatched = 0 then round(ln.quantity * s.portion_cost, 2) end,
         case when ln.sub_recipe_id is null then m.unit is not null and private.rc_unit_factor(ln.unit, m.unit) is not null
              else not s.broken and s.unmatched = 0 end,
         ln.sort_order
  from public.rc_lines ln
  left join public.st_items i0 on i0.id = ln.st_item_id
  left join public.allergen_recipes sr on sr.id = ln.sub_recipe_id
  left join lateral (
    select i.unit, i.unit_cost_pence
    from public.st_items i
    where i.organisation_id = p_org and i.location_id = p_location and i.archived_at is null
      and lower(btrim(i.name)) = lower(btrim(i0.name))
    limit 1
  ) m on ln.st_item_id is not null
  left join lateral private.rc_recipe_cost(p_org, ln.sub_recipe_id, p_location, array[p_recipe]) s on ln.sub_recipe_id is not null
  where ln.recipe_id = p_recipe and ln.organisation_id = p_org
  order by ln.sort_order;
end;
$$;
revoke all on function public.rc_dish_lines(uuid, uuid, uuid) from public, anon;
grant execute on function public.rc_dish_lines(uuid, uuid, uuid) to authenticated;
