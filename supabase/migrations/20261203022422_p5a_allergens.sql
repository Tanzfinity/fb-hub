-- F&B Hub · Phase 5a · Allergen management (staff-facing)
--
-- Sources and product rules: docs/ALLERGEN_SOURCES.md.
--  * Ingredients record each of the 14 allergens as contains / may contain /
--    not present / not checked, with where the information came from.
--  * Recipes and sub-recipes combine their ingredients into a SUGGESTED allergen
--    list. Nothing is published until a person allowed to approve allergens
--    (allergens.approve, and Kitchen or every-department scope) approves it.
--  * An approval is an immutable snapshot (allergen_dish_versions). Any later
--    change to an ingredient, supplier, sub-recipe or recipe marks the dishes
--    that use it "Needs review"; the last approved version stays live.
--  * The app never certifies a dish as safe or allergen-free.

-- Module and permissions -------------------------------------------------------
update public.modules
  set status = 'available', depends_on = '{}',
      description = 'The 14 UK allergens per ingredient, recipes and approved dish allergen records for staff.'
  where key = 'allergens';

insert into public.permissions (key, module_key, description) values
  ('allergens.manage', 'allergens', 'Keep ingredients, suppliers and recipes up to date'),
  ('allergens.approve', 'allergens', 'Approve dish allergen information (Kitchen managers or managers of every department)');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, k.key
from (values
  ('owner', array['allergens.manage','allergens.approve']),
  ('admin', array['allergens.manage','allergens.approve']),
  ('general_manager', array['allergens.manage','allergens.approve']),
  ('department_manager', array['allergens.manage','allergens.approve'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key);

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('allergens.manage', 'allergens.approve')
on conflict do nothing;

-- The 14 allergens (Annex II, Regulation 1169/2011). Names live in the message
-- files; "kinds" are the named cereals and nuts that must be given in words.
create table public.allergens (
  key text primary key,
  sort_order int not null,
  kinds text[] not null default '{}'
);

insert into public.allergens (key, sort_order, kinds) values
  ('celery', 10, '{}'),
  ('gluten', 20, '{wheat,spelt,khorasan,rye,barley,oats}'),
  ('crustaceans', 30, '{}'),
  ('eggs', 40, '{}'),
  ('fish', 50, '{}'),
  ('lupin', 60, '{}'),
  ('milk', 70, '{}'),
  ('molluscs', 80, '{}'),
  ('mustard', 90, '{}'),
  ('peanuts', 100, '{}'),
  ('sesame', 110, '{}'),
  ('soybeans', 120, '{}'),
  ('sulphites', 130, '{}'),
  ('tree_nuts', 140, '{almond,hazelnut,walnut,cashew,pecan,brazil,pistachio,macadamia}');

-- Who may approve: the permission, and either every department somewhere
-- (owners, admins, general managers, whole-property assignments) or a Kitchen
-- department assignment. Owner decision 03/12/2026.
create or replace function private.can_approve_allergens(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(org, 'allergens.approve')
    and (
      private.has_permission(org, 'departments.access_all')
      or private.has_permission(org, 'locations.access_all')
      or exists (
        select 1
        from public.memberships m
        join public.employee_assignments ea on ea.membership_id = m.id
        left join public.departments d on d.id = ea.department_id
        where m.organisation_id = org and m.user_id = (select auth.uid()) and m.status = 'active'
          and (ea.department_id is null or d.kind = 'kitchen')
      )
    );
$$;

revoke all on function private.can_approve_allergens(uuid) from public;
grant execute on function private.can_approve_allergens(uuid) to authenticated;

-- Tables -----------------------------------------------------------------------
create table public.allergen_suppliers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  contact text check (contact is null or char_length(contact) <= 200),
  notes text check (notes is null or char_length(notes) <= 1000),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name),
  unique (id, organisation_id)
);

create table public.allergen_ingredients (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  supplier_id uuid,
  product_code text check (product_code is null or char_length(product_code) <= 60),
  -- The full ingredients list as printed on the label or spec sheet, so staff
  -- can answer questions about other allergens without guessing.
  ingredients_text text check (ingredients_text is null or char_length(ingredients_text) <= 4000),
  source text check (source is null or source in ('spec_sheet', 'label', 'supplier', 'other')),
  spec_path text check (spec_path is null or char_length(spec_path) <= 300),
  checked_by uuid references auth.users (id) on delete set null,
  checked_at timestamptz,
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name),
  unique (id, organisation_id),
  foreign key (supplier_id, organisation_id) references public.allergen_suppliers (id, organisation_id)
    on delete set null (supplier_id)
);

create table public.allergen_ingredient_allergens (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  ingredient_id uuid not null,
  allergen_key text not null references public.allergens (key),
  status text not null default 'not_checked'
    check (status in ('not_checked', 'contains', 'may_contain', 'not_present')),
  kinds text[] not null default '{}',
  note text check (note is null or char_length(note) <= 300),
  primary key (ingredient_id, allergen_key),
  foreign key (ingredient_id, organisation_id) references public.allergen_ingredients (id, organisation_id) on delete cascade
);

create table public.allergen_recipes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  is_sub_recipe boolean not null default false,
  category text check (category is null or char_length(category) <= 60),
  description text check (description is null or char_length(description) <= 500),
  approved_version_id uuid,
  review_reason text check (review_reason is null or review_reason in
    ('ingredient_allergens', 'ingredient_details', 'recipe_items', 'cross_contact', 'recipe_details')),
  review_subject text check (review_subject is null or char_length(review_subject) <= 120),
  review_since timestamptz,
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name),
  unique (id, organisation_id)
);

create table public.allergen_recipe_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  recipe_id uuid not null,
  ingredient_id uuid,
  sub_recipe_id uuid,
  component text check (component is null or char_length(component) <= 60),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (num_nonnulls(ingredient_id, sub_recipe_id) = 1),
  check (sub_recipe_id is distinct from recipe_id),
  foreign key (recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id) on delete cascade,
  foreign key (ingredient_id, organisation_id) references public.allergen_ingredients (id, organisation_id),
  foreign key (sub_recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id)
);

-- Cross-contact the kitchen cannot control (FSA: "may contain" only after a risk
-- assessment, naming the allergen). Applies to the recipe and anything using it.
create table public.allergen_recipe_cross_contact (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  recipe_id uuid not null,
  allergen_key text not null references public.allergens (key),
  kinds text[] not null default '{}',
  note text not null check (char_length(btrim(note)) between 3 and 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (recipe_id, allergen_key),
  foreign key (recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id) on delete cascade
);

-- Approved allergen information for a dish. Immutable: no update or delete grants,
-- written only by public.allergen_approve().
create table public.allergen_dish_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  recipe_id uuid not null,
  version_no int not null check (version_no > 0),
  name text not null,
  category text,
  description text,
  -- [{key, status: contains|may_contain, kinds: [], sources: []}]
  allergens jsonb not null,
  -- [{label, contains: [{key, kinds}], may_contain: [{key, kinds}]}]
  components jsonb not null,
  change_note text check (change_note is null or char_length(change_note) <= 500),
  approved_by uuid default auth.uid() references auth.users (id) on delete set null,
  approved_by_name text not null,
  approved_at timestamptz not null default now(),
  unique (recipe_id, version_no),
  unique (id, organisation_id),
  foreign key (recipe_id, organisation_id) references public.allergen_recipes (id, organisation_id) on delete cascade
);

alter table public.allergen_recipes
  add foreign key (approved_version_id) references public.allergen_dish_versions (id) on delete set null;

create table public.allergen_acknowledgements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version_id uuid not null,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  unique (version_id, user_id),
  foreign key (version_id, organisation_id) references public.allergen_dish_versions (id, organisation_id) on delete cascade
);

create index allergen_suppliers_org_idx on public.allergen_suppliers (organisation_id);
create index allergen_ingredients_org_idx on public.allergen_ingredients (organisation_id);
create index allergen_ingredients_supplier_idx on public.allergen_ingredients (supplier_id);
create index allergen_ingredient_allergens_org_idx on public.allergen_ingredient_allergens (organisation_id);
create index allergen_recipes_org_idx on public.allergen_recipes (organisation_id);
create index allergen_recipes_version_idx on public.allergen_recipes (approved_version_id);
create index allergen_recipe_items_recipe_idx on public.allergen_recipe_items (recipe_id);
create index allergen_recipe_items_ingredient_idx on public.allergen_recipe_items (ingredient_id);
create index allergen_recipe_items_sub_idx on public.allergen_recipe_items (sub_recipe_id);
create index allergen_recipe_items_org_idx on public.allergen_recipe_items (organisation_id);
create index allergen_cross_contact_org_idx on public.allergen_recipe_cross_contact (organisation_id);
create index allergen_dish_versions_recipe_idx on public.allergen_dish_versions (recipe_id);
create index allergen_dish_versions_org_idx on public.allergen_dish_versions (organisation_id);
create index allergen_acknowledgements_version_idx on public.allergen_acknowledgements (version_id);
create index allergen_acknowledgements_user_idx on public.allergen_acknowledgements (user_id);
create index allergen_acknowledgements_org_idx on public.allergen_acknowledgements (organisation_id);

create trigger allergen_suppliers_set_updated_at before update on public.allergen_suppliers
  for each row execute function private.set_updated_at();
create trigger allergen_ingredients_set_updated_at before update on public.allergen_ingredients
  for each row execute function private.set_updated_at();
create trigger allergen_recipes_set_updated_at before update on public.allergen_recipes
  for each row execute function private.set_updated_at();

create trigger allergen_suppliers_audit after insert or update on public.allergen_suppliers
  for each row execute function private.audit_row_change('organisation_id');
create trigger allergen_ingredients_audit after insert or update on public.allergen_ingredients
  for each row execute function private.audit_row_change('organisation_id');
create trigger allergen_recipes_audit after insert or update on public.allergen_recipes
  for each row execute function private.audit_row_change('organisation_id');
create trigger allergen_dish_versions_audit after insert on public.allergen_dish_versions
  for each row execute function private.audit_row_change('organisation_id');
create trigger allergen_acknowledgements_audit after insert on public.allergen_acknowledgements
  for each row execute function private.audit_row_change('organisation_id');

-- Change control ---------------------------------------------------------------

-- Marks every approved dish that uses an ingredient or recipe (directly or
-- through sub-recipes) as needing review. The last approved version stays live.
create or replace function private.allergen_flag(
  p_org uuid, p_ingredient uuid, p_recipe uuid, p_reason text, p_subject text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Nothing to do while the organisation itself is being deleted.
  if not exists (select 1 from public.organisations where id = p_org) then
    return;
  end if;
  with recursive up(recipe_id) as (
    select ri.recipe_id from public.allergen_recipe_items ri
    where p_ingredient is not null and ri.ingredient_id = p_ingredient
    union
    select p_recipe where p_recipe is not null
    union
    select ri.recipe_id from public.allergen_recipe_items ri join up on ri.sub_recipe_id = up.recipe_id
  )
  update public.allergen_recipes r
    set review_reason = p_reason,
        review_subject = left(p_subject, 120),
        review_since = coalesce(r.review_since, now())
    where r.id in (select recipe_id from up)
      and r.organisation_id = p_org
      and r.approved_version_id is not null
      and not r.is_sub_recipe;
end;
$$;

revoke all on function private.allergen_flag(uuid, uuid, uuid, text, text) from public;

-- Every new ingredient starts with all 14 allergens "not checked".
create or replace function private.allergen_ingredient_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.allergen_ingredient_allergens (organisation_id, ingredient_id, allergen_key)
  select new.organisation_id, new.id, a.key from public.allergens a;
  return null;
end;
$$;

revoke all on function private.allergen_ingredient_after_insert() from public;
create trigger allergen_ingredients_seed after insert on public.allergen_ingredients
  for each row execute function private.allergen_ingredient_after_insert();

create or replace function private.allergen_ingredient_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.archived_at is not null and old.archived_at is null and exists (
    select 1 from public.allergen_recipe_items ri
    join public.allergen_recipes r on r.id = ri.recipe_id and r.archived_at is null
    where ri.ingredient_id = new.id
  ) then
    raise exception 'This ingredient is used in a recipe. Remove it from the recipe first.' using errcode = 'P0001';
  end if;
  -- Who checked it and when are set only by allergen_save_ingredient().
  if current_user = 'authenticated' then
    new.checked_by := old.checked_by;
    new.checked_at := old.checked_at;
  end if;
  return new;
end;
$$;

revoke all on function private.allergen_ingredient_before_update() from public;
create trigger allergen_ingredients_before_update before update on public.allergen_ingredients
  for each row execute function private.allergen_ingredient_before_update();

create or replace function private.allergen_ingredient_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.name, new.supplier_id, new.product_code, new.ingredients_text)
     is distinct from (old.name, old.supplier_id, old.product_code, old.ingredients_text) then
    perform private.allergen_flag(new.organisation_id, new.id, null, 'ingredient_details', new.name);
  end if;
  return null;
end;
$$;

revoke all on function private.allergen_ingredient_after_update() from public;
create trigger allergen_ingredients_after_update after update on public.allergen_ingredients
  for each row execute function private.allergen_ingredient_after_update();

-- Recipes: a sub-recipe in use can't become a dish; edits mark it for review.
create or replace function private.allergen_recipe_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    -- Approval state is written only by allergen_approve() and allergen_flag().
    new.approved_version_id := old.approved_version_id;
    new.review_reason := old.review_reason;
    new.review_subject := old.review_subject;
    new.review_since := old.review_since;
  end if;
  if old.is_sub_recipe and not new.is_sub_recipe
     and exists (select 1 from public.allergen_recipe_items where sub_recipe_id = new.id) then
    raise exception 'This sub-recipe is used in other recipes.' using errcode = 'P0001';
  end if;
  if new.is_sub_recipe and not old.is_sub_recipe and old.approved_version_id is not null then
    raise exception 'An approved dish can''t become a sub-recipe.' using errcode = 'P0001';
  end if;
  if new.archived_at is not null and old.archived_at is null
     and exists (select 1 from public.allergen_recipe_items ri
                 join public.allergen_recipes r on r.id = ri.recipe_id and r.archived_at is null
                 where ri.sub_recipe_id = new.id) then
    raise exception 'This sub-recipe is used in a recipe. Remove it from the recipe first.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.allergen_recipe_before_update() from public;
create trigger allergen_recipes_before_update before update on public.allergen_recipes
  for each row execute function private.allergen_recipe_before_update();

create or replace function private.allergen_recipe_after_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.name, new.description, new.category) is distinct from (old.name, old.description, old.category) then
    perform private.allergen_flag(new.organisation_id, null, new.id, 'recipe_details', new.name);
  end if;
  return null;
end;
$$;

revoke all on function private.allergen_recipe_after_update() from public;
create trigger allergen_recipes_after_update after update on public.allergen_recipes
  for each row execute function private.allergen_recipe_after_update();

-- Recipe lines: only sub-recipes can be nested, and never in a loop.
create or replace function private.allergen_item_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sub_recipe_id is not null then
    if not exists (select 1 from public.allergen_recipes
                   where id = new.sub_recipe_id and is_sub_recipe and archived_at is null) then
      raise exception 'Choose a sub-recipe.' using errcode = 'P0001';
    end if;
    if exists (
      with recursive down(recipe_id) as (
        select new.sub_recipe_id
        union
        select ri.sub_recipe_id from public.allergen_recipe_items ri
        join down on ri.recipe_id = down.recipe_id
        where ri.sub_recipe_id is not null
      )
      select 1 from down where recipe_id = new.recipe_id
    ) then
      raise exception 'A recipe can''t include itself.' using errcode = 'P0001';
    end if;
  end if;
  if new.ingredient_id is not null and not exists (
    select 1 from public.allergen_ingredients where id = new.ingredient_id and archived_at is null
  ) then
    raise exception 'Choose an ingredient.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function private.allergen_item_before_write() from public;
create trigger allergen_recipe_items_before_write before insert or update on public.allergen_recipe_items
  for each row execute function private.allergen_item_before_write();

create or replace function private.allergen_item_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := case when tg_op = 'DELETE' then old.organisation_id else new.organisation_id end;
  v_recipe uuid := case when tg_op = 'DELETE' then old.recipe_id else new.recipe_id end;
  v_name text;
begin
  select name into v_name from public.allergen_recipes where id = v_recipe;
  if v_name is not null then
    perform private.allergen_flag(v_org, null, v_recipe, 'recipe_items', v_name);
  end if;
  return null;
end;
$$;

revoke all on function private.allergen_item_after_write() from public;
create trigger allergen_recipe_items_after_write after insert or update or delete on public.allergen_recipe_items
  for each row execute function private.allergen_item_after_write();

create or replace function private.allergen_cross_contact_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := case when tg_op = 'DELETE' then old.organisation_id else new.organisation_id end;
  v_recipe uuid := case when tg_op = 'DELETE' then old.recipe_id else new.recipe_id end;
  v_name text;
begin
  select name into v_name from public.allergen_recipes where id = v_recipe;
  if v_name is not null then
    perform private.allergen_flag(v_org, null, v_recipe, 'cross_contact', v_name);
  end if;
  return null;
end;
$$;

revoke all on function private.allergen_cross_contact_after_write() from public;
create trigger allergen_cross_contact_after_write after insert or update or delete on public.allergen_recipe_cross_contact
  for each row execute function private.allergen_cross_contact_after_write();

create or replace function private.allergen_cross_contact_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.kinds <@ (select kinds from public.allergens where key = new.allergen_key) then
    raise exception 'Choose a listed cereal or nut.' using errcode = 'P0001';
  end if;
  new.note := btrim(new.note);
  return new;
end;
$$;

revoke all on function private.allergen_cross_contact_before_write() from public;
create trigger allergen_cross_contact_before_write before insert or update on public.allergen_recipe_cross_contact
  for each row execute function private.allergen_cross_contact_before_write();

-- Suggested allergens ------------------------------------------------------------

-- Every allergen row reached from a recipe: its ingredients, the ingredients of
-- its sub-recipes (any depth) and cross-contact recorded on any of them.
-- top_item/top_label say which line of the recipe it came through (null for
-- cross-contact recorded on the recipe itself).
create or replace function private.allergen_tree(p_recipe uuid)
returns table (top_item uuid, top_label text, source_name text, allergen_key text, status text, kinds text[], note text)
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive tree as (
    select ri.id as top_item,
           coalesce(nullif(btrim(ri.component), ''), i.name, r.name) as top_label,
           ri.ingredient_id, ri.sub_recipe_id, r.name as sub_name, 1 as depth
    from public.allergen_recipe_items ri
    left join public.allergen_ingredients i on i.id = ri.ingredient_id
    left join public.allergen_recipes r on r.id = ri.sub_recipe_id
    where ri.recipe_id = p_recipe
    union all
    select t.top_item, t.top_label, c.ingredient_id, c.sub_recipe_id, r.name, t.depth + 1
    from tree t
    join public.allergen_recipe_items c on c.recipe_id = t.sub_recipe_id
    left join public.allergen_recipes r on r.id = c.sub_recipe_id
    where t.depth < 12
  )
  select t.top_item, t.top_label, i.name, ia.allergen_key, ia.status, ia.kinds, ia.note
  from tree t
  join public.allergen_ingredients i on i.id = t.ingredient_id
  join public.allergen_ingredient_allergens ia on ia.ingredient_id = i.id
  union all
  select t.top_item, t.top_label, t.sub_name, cc.allergen_key, 'may_contain', cc.kinds, cc.note
  from tree t
  join public.allergen_recipe_cross_contact cc on cc.recipe_id = t.sub_recipe_id
  union all
  select null, null, null, cc.allergen_key, 'may_contain', cc.kinds, cc.note
  from public.allergen_recipe_cross_contact cc
  where cc.recipe_id = p_recipe;
$$;

revoke all on function private.allergen_tree(uuid) from public;
grant execute on function private.allergen_tree(uuid) to authenticated;

-- The SUGGESTED allergen status of a recipe, one row per allergen. "contains"
-- wins; anything not checked makes the allergen "not_checked" (approval is
-- blocked); then "may_contain"; otherwise "not_present". RLS applies.
create or replace function public.allergen_suggestion(p_recipe uuid)
returns table (allergen_key text, status text, kinds text[], sources text[])
language sql
stable
security invoker
set search_path = ''
as $$
  with r as (select * from private.allergen_tree(p_recipe)),
  s as (
    select a.key, a.sort_order,
      case
        when bool_or(r.status = 'contains') then 'contains'
        when bool_or(r.status = 'not_checked') or count(r.status) = 0 then 'not_checked'
        when bool_or(r.status = 'may_contain') then 'may_contain'
        else 'not_present'
      end as status
    from public.allergens a
    left join r on r.allergen_key = a.key
    group by a.key, a.sort_order
  )
  select s.key, s.status,
    coalesce((select array_agg(distinct k order by k)
              from r, unnest(r.kinds) k
              where r.allergen_key = s.key and r.status = s.status), '{}'),
    coalesce((select array_agg(distinct coalesce(r.source_name, '') order by coalesce(r.source_name, ''))
              from r
              where r.allergen_key = s.key and r.status = s.status), '{}')
  from s
  order by s.sort_order;
$$;

revoke all on function public.allergen_suggestion(uuid) from public, anon;
grant execute on function public.allergen_suggestion(uuid) to authenticated;

-- Writes ---------------------------------------------------------------------

-- Records the 14 allergen statuses of an ingredient. p_items is
-- [{key, status, kinds: [], note}] for all 14 allergens.
create or replace function public.allergen_save_ingredient(p_ingredient uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.allergen_ingredients;
  it jsonb;
  v_key text;
  v_status text;
  v_kinds text[];
  v_note text;
  v_changed boolean := false;
  v_all_checked boolean;
begin
  select * into v from public.allergen_ingredients where id = p_ingredient for update;
  if not found or not private.module_member(v.organisation_id, 'allergens') then
    raise exception 'Ingredient not found.' using errcode = 'P0001';
  end if;
  if not private.has_permission(v.organisation_id, 'allergens.manage') then
    raise exception 'You don''t have permission to change ingredients.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) <> (select count(*) from public.allergens) then
    raise exception 'Record all 14 allergens.' using errcode = 'P0001';
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_key := it ->> 'key';
    v_status := it ->> 'status';
    v_kinds := coalesce(array(select jsonb_array_elements_text(coalesce(it -> 'kinds', '[]'::jsonb))), '{}');
    v_note := nullif(btrim(coalesce(it ->> 'note', '')), '');
    if not exists (select 1 from public.allergens where key = v_key) then
      raise exception 'Unknown allergen.' using errcode = 'P0001';
    end if;
    if v_status not in ('not_checked', 'contains', 'may_contain', 'not_present') then
      raise exception 'Choose a status for every allergen.' using errcode = 'P0001';
    end if;
    if not v_kinds <@ (select kinds from public.allergens where key = v_key) then
      raise exception 'Choose a listed cereal or nut.' using errcode = 'P0001';
    end if;
    if v_status = 'contains' and cardinality((select kinds from public.allergens where key = v_key)) > 0
       and cardinality(v_kinds) = 0 then
      raise exception 'Say which cereal or nut it contains.' using errcode = 'P0001';
    end if;
    if v_status = 'may_contain' and v_note is null then
      raise exception 'Give the reason for each "may contain" (for example the supplier''s label).' using errcode = 'P0001';
    end if;
    if v_status in ('not_checked', 'not_present') then
      v_kinds := '{}';
    end if;
    if char_length(coalesce(v_note, '')) > 300 then
      raise exception 'Keep notes under 300 characters.' using errcode = 'P0001';
    end if;

    update public.allergen_ingredient_allergens
      set status = v_status, kinds = v_kinds, note = v_note
      where ingredient_id = v.id and allergen_key = v_key
        and (status, kinds, note) is distinct from (v_status, v_kinds, v_note);
    if found then
      v_changed := true;
    end if;
  end loop;

  select bool_and(status <> 'not_checked') into v_all_checked
  from public.allergen_ingredient_allergens where ingredient_id = v.id;

  update public.allergen_ingredients
    set checked_by = case when v_all_checked then (select auth.uid()) end,
        checked_at = case when v_all_checked then now() end
    where id = v.id;

  if v_changed then
    perform private.allergen_flag(v.organisation_id, v.id, null, 'ingredient_allergens', v.name);
    insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
    values (v.organisation_id, (select auth.uid()), 'update', 'allergen_ingredient_allergens', v.id,
            jsonb_build_object('items', p_items));
  end if;
end;
$$;

revoke all on function public.allergen_save_ingredient(uuid, jsonb) from public, anon;
grant execute on function public.allergen_save_ingredient(uuid, jsonb) to authenticated;

-- Approves the current suggested allergen information for a dish, as an
-- immutable version. Blocked while any allergen is not checked.
create or replace function public.allergen_approve(p_recipe uuid, p_note text default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.allergen_recipes;
  v_no int;
  v_unchecked text;
  v_allergens jsonb;
  v_components jsonb;
  v_version uuid;
  v_name text;
  v_member uuid;
begin
  select * into v from public.allergen_recipes where id = p_recipe for update;
  if not found or not private.module_member(v.organisation_id, 'allergens') then
    raise exception 'Dish not found.' using errcode = 'P0001';
  end if;
  if not private.can_approve_allergens(v.organisation_id) then
    raise exception 'You don''t have permission to approve allergen information.' using errcode = '42501';
  end if;
  if v.is_sub_recipe or v.archived_at is not null then
    raise exception 'Only current dishes can be approved.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.allergen_recipe_items where recipe_id = v.id) then
    raise exception 'Add the dish''s ingredients first.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Keep the note under 500 characters.' using errcode = 'P0001';
  end if;

  select string_agg(distinct t.source_name, ', ' order by t.source_name) into v_unchecked
  from private.allergen_tree(v.id) t
  where t.status = 'not_checked';
  if v_unchecked is not null then
    raise exception 'These ingredients still have allergens that have not been checked: %', v_unchecked
      using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('key', s.allergen_key, 'status', s.status,
                                               'kinds', to_jsonb(s.kinds), 'sources', to_jsonb(s.sources))
                            order by a.sort_order), '[]'::jsonb)
    into v_allergens
  from public.allergen_suggestion(v.id) s
  join public.allergens a on a.key = s.allergen_key
  where s.status in ('contains', 'may_contain');

  with tr as materialized (select * from private.allergen_tree(v.id)),
  lines as (
    select ri.id, ri.sort_order, ri.created_at,
           coalesce(nullif(btrim(ri.component), ''), i.name, r.name) as label
    from public.allergen_recipe_items ri
    left join public.allergen_ingredients i on i.id = ri.ingredient_id
    left join public.allergen_recipes r on r.id = ri.sub_recipe_id
    where ri.recipe_id = v.id
  ),
  per0 as (
    select t.top_item, t.allergen_key,
      case when bool_or(t.status = 'contains') then 'contains' else 'may_contain' end as status
    from tr t
    where t.top_item is not null and t.status in ('contains', 'may_contain')
    group by t.top_item, t.allergen_key
  ),
  per as (
    select p0.top_item, p0.allergen_key, p0.status,
      coalesce((select array_agg(distinct k order by k) from tr t2, unnest(t2.kinds) k
                where t2.top_item = p0.top_item and t2.allergen_key = p0.allergen_key
                  and t2.status = p0.status), '{}') as kinds
    from per0 p0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'label', l.label,
      'contains', coalesce((select jsonb_agg(jsonb_build_object('key', p.allergen_key, 'kinds', to_jsonb(p.kinds)) order by a.sort_order)
                            from per p join public.allergens a on a.key = p.allergen_key
                            where p.top_item = l.id and p.status = 'contains'), '[]'::jsonb),
      'may_contain', coalesce((select jsonb_agg(jsonb_build_object('key', p.allergen_key, 'kinds', to_jsonb(p.kinds)) order by a.sort_order)
                               from per p join public.allergens a on a.key = p.allergen_key
                               where p.top_item = l.id and p.status = 'may_contain'), '[]'::jsonb)
    ) order by l.sort_order, l.created_at), '[]'::jsonb)
    into v_components
  from lines l;

  select coalesce(max(version_no), 0) + 1 into v_no from public.allergen_dish_versions where recipe_id = v.id;
  select coalesce(p.preferred_name, p.full_name, p.email::text, '') into v_name
  from public.profiles p where p.id = (select auth.uid());

  insert into public.allergen_dish_versions
    (organisation_id, recipe_id, version_no, name, category, description, allergens, components,
     change_note, approved_by, approved_by_name)
  values (v.organisation_id, v.id, v_no, v.name, v.category, v.description, v_allergens, v_components,
          nullif(btrim(coalesce(p_note, '')), ''), (select auth.uid()), coalesce(v_name, ''))
  returning id into v_version;

  update public.allergen_recipes
    set approved_version_id = v_version, review_reason = null, review_subject = null, review_since = null
    where id = v.id;

  -- Tell everyone when approved information changes (first approvals show in
  -- the allergen list without a notification each).
  if v_no > 1 then
    for v_member in
      select m.user_id from public.memberships m
      where m.organisation_id = v.organisation_id and m.status = 'active'
    loop
      perform private.notify(v.organisation_id, v_member, 'allergen.updated',
        'Allergen information changed: ' || v.name,
        coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Please read the updated allergen information.'),
        '/allergens/dishes/' || v.id);
    end loop;
  end if;

  return v_no;
end;
$$;

revoke all on function public.allergen_approve(uuid, text) from public, anon;
grant execute on function public.allergen_approve(uuid, text) to authenticated;

-- Row Level Security --------------------------------------------------------------
alter table public.allergens enable row level security;
alter table public.allergen_suppliers enable row level security;
alter table public.allergen_ingredients enable row level security;
alter table public.allergen_ingredient_allergens enable row level security;
alter table public.allergen_recipes enable row level security;
alter table public.allergen_recipe_items enable row level security;
alter table public.allergen_recipe_cross_contact enable row level security;
alter table public.allergen_dish_versions enable row level security;
alter table public.allergen_acknowledgements enable row level security;

revoke all on public.allergens, public.allergen_suppliers, public.allergen_ingredients,
  public.allergen_ingredient_allergens, public.allergen_recipes, public.allergen_recipe_items,
  public.allergen_recipe_cross_contact, public.allergen_dish_versions, public.allergen_acknowledgements
  from anon, authenticated;

grant select on public.allergens, public.allergen_suppliers, public.allergen_ingredients,
  public.allergen_ingredient_allergens, public.allergen_recipes, public.allergen_recipe_items,
  public.allergen_recipe_cross_contact, public.allergen_dish_versions, public.allergen_acknowledgements
  to authenticated;
grant insert (organisation_id, name, contact, notes) on public.allergen_suppliers to authenticated;
grant update (name, contact, notes, archived_at) on public.allergen_suppliers to authenticated;
grant insert (organisation_id, name, supplier_id, product_code, ingredients_text, source, spec_path)
  on public.allergen_ingredients to authenticated;
grant update (name, supplier_id, product_code, ingredients_text, source, spec_path, archived_at)
  on public.allergen_ingredients to authenticated;
grant insert (organisation_id, name, is_sub_recipe, category, description) on public.allergen_recipes to authenticated;
grant update (name, is_sub_recipe, category, description, archived_at) on public.allergen_recipes to authenticated;
grant insert (organisation_id, recipe_id, ingredient_id, sub_recipe_id, component, sort_order)
  on public.allergen_recipe_items to authenticated;
grant update (component, sort_order) on public.allergen_recipe_items to authenticated;
grant delete on public.allergen_recipe_items to authenticated;
grant insert (organisation_id, recipe_id, allergen_key, kinds, note) on public.allergen_recipe_cross_contact to authenticated;
grant update (kinds, note) on public.allergen_recipe_cross_contact to authenticated;
grant delete on public.allergen_recipe_cross_contact to authenticated;
grant insert (organisation_id, version_id) on public.allergen_acknowledgements to authenticated;

create policy "Anyone signed in can read the 14 allergens"
  on public.allergens for select to authenticated using (true);

create policy "Members can view suppliers"
  on public.allergen_suppliers for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));
create policy "Allergen managers can add suppliers"
  on public.allergen_suppliers for insert to authenticated
  with check ((select private.module_member(organisation_id, 'allergens'))
              and (select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can change suppliers"
  on public.allergen_suppliers for update to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')))
  with check ((select private.has_permission(organisation_id, 'allergens.manage')));

create policy "Members can view ingredients"
  on public.allergen_ingredients for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));
create policy "Allergen managers can add ingredients"
  on public.allergen_ingredients for insert to authenticated
  with check ((select private.module_member(organisation_id, 'allergens'))
              and (select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can change ingredients"
  on public.allergen_ingredients for update to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')))
  with check ((select private.has_permission(organisation_id, 'allergens.manage')));

create policy "Members can view ingredient allergens"
  on public.allergen_ingredient_allergens for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));

create policy "Members can view recipes"
  on public.allergen_recipes for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));
create policy "Allergen managers can add recipes"
  on public.allergen_recipes for insert to authenticated
  with check ((select private.module_member(organisation_id, 'allergens'))
              and (select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can change recipes"
  on public.allergen_recipes for update to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')))
  with check ((select private.has_permission(organisation_id, 'allergens.manage')));

create policy "Members can view recipe lines"
  on public.allergen_recipe_items for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));
create policy "Allergen managers can add recipe lines"
  on public.allergen_recipe_items for insert to authenticated
  with check ((select private.module_member(organisation_id, 'allergens'))
              and (select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can change recipe lines"
  on public.allergen_recipe_items for update to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')))
  with check ((select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can remove recipe lines"
  on public.allergen_recipe_items for delete to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')));

create policy "Members can view cross-contact notes"
  on public.allergen_recipe_cross_contact for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));
create policy "Allergen managers can add cross-contact notes"
  on public.allergen_recipe_cross_contact for insert to authenticated
  with check ((select private.module_member(organisation_id, 'allergens'))
              and (select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can change cross-contact notes"
  on public.allergen_recipe_cross_contact for update to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')))
  with check ((select private.has_permission(organisation_id, 'allergens.manage')));
create policy "Allergen managers can remove cross-contact notes"
  on public.allergen_recipe_cross_contact for delete to authenticated
  using ((select private.module_member(organisation_id, 'allergens'))
         and (select private.has_permission(organisation_id, 'allergens.manage')));

create policy "Members can view approved allergen information"
  on public.allergen_dish_versions for select to authenticated
  using ((select private.module_member(organisation_id, 'allergens')));

create policy "People see their own read confirmations; allergen managers see all"
  on public.allergen_acknowledgements for select to authenticated
  using (
    (select private.module_member(organisation_id, 'allergens'))
    and (
      user_id = (select auth.uid())
      or (select private.has_permission(organisation_id, 'allergens.manage'))
      or (select private.has_permission(organisation_id, 'allergens.approve'))
    )
  );
create policy "People confirm they have read the current allergen information"
  on public.allergen_acknowledgements for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select private.module_member(organisation_id, 'allergens'))
    and exists (select 1 from public.allergen_recipes r
                where r.approved_version_id = allergen_acknowledgements.version_id and r.archived_at is null)
  );

-- Spec sheets: private bucket, paths "<org id>/<ingredient id>/<file>", signed URLs only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('allergen-specs', 'allergen-specs', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Allergen managers can upload spec sheets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'allergen-specs'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'allergens')
    and private.has_permission(private.try_uuid((storage.foldername(name))[1]), 'allergens.manage')
    and exists (select 1 from public.allergen_ingredients i
                where i.id = private.try_uuid((storage.foldername(name))[2])
                  and i.organisation_id = private.try_uuid((storage.foldername(name))[1]))
  );

create policy "Members can view spec sheets"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'allergen-specs'
    and private.try_uuid((storage.foldername(name))[1]) is not null
    and private.module_member(private.try_uuid((storage.foldername(name))[1]), 'allergens')
  );

-- Action Centre -------------------------------------------------------------------
create or replace function public.action_items(p_organisation_id uuid)
returns table (kind text, severity integer, title text, detail text, due_at timestamptz, link text, ref_id uuid)
language sql
stable
set search_path = ''
as $$
  with org as (
    select id, coalesce(timezone, 'Europe/London') as tz from public.organisations where id = p_organisation_id
  )
  select 'checklist_overdue', case when tc.category = 'food_safety' then 1 else 2 end,
         tc.template_name, tc.location_name,
         ((private.org_today(p_organisation_id) + tc.due_time) at time zone org.tz),
         '/checklists', tc.template_id
  from public.todays_checklists(p_organisation_id) tc
  cross join org
  where tc.is_overdue
    and (private.has_permission(p_organisation_id, 'checklists.complete')
         or private.has_permission(p_organisation_id, 'checklists.manage'))

  union all
  select 'corrective_action', 1, ca.title, coalesce(l.name, ''), ca.due_at, '/actions', ca.id
  from public.corrective_actions ca
  left join public.locations l on l.id = ca.location_id
  where ca.organisation_id = p_organisation_id and ca.status = 'open'
    and private.has_permission(p_organisation_id, 'actions.resolve')

  union all
  select 'sop_acknowledgement', 3, d.title, coalesce(v.change_summary, ''), v.published_at,
         '/sops/' || d.id, v.id
  from public.sop_documents d
  join public.sop_versions v on v.id = d.current_version_id
  where d.organisation_id = p_organisation_id and d.archived_at is null
    and private.sop_ack_required(v.id, (select auth.uid()))
    and not exists (select 1 from public.sop_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid()))

  union all
  select 'sop_review', 2, d.title, coalesce(v.change_summary, ''), v.submitted_at, '/sops/' || d.id, v.id
  from public.sop_versions v
  join public.sop_documents d on d.id = v.document_id
  where v.organisation_id = p_organisation_id and v.status = 'in_review'
    and private.has_permission(p_organisation_id, 'sops.approve')

  union all
  select 'task_overdue', case when t.priority in ('urgent', 'high') then 1 else 2 end,
         t.title, coalesce(l.name, ''), t.due_at, '/tasks/' || t.id, t.id
  from public.tasks t
  left join public.locations l on l.id = t.location_id
  where t.organisation_id = p_organisation_id and t.status = 'open' and t.due_at < now()

  union all
  select 'handover_unacknowledged', 2, h.shift_label, l.name, h.submitted_at, '/handovers/' || h.id, h.id
  from public.handovers h
  join public.locations l on l.id = h.location_id
  where h.organisation_id = p_organisation_id and h.acknowledged_at is null
    and h.submitted_at > now() - interval '48 hours'
    and h.author_id <> (select auth.uid())
    and private.has_permission(p_organisation_id, 'handovers.acknowledge')

  union all
  -- Certificates expired or expiring within 30 days (mine, or my team's via RLS);
  -- ignored when a later certificate with the same name exists.
  select 'certificate_expiring', case when ce.expires_on < private.org_today(p_organisation_id) then 1 else 2 end,
         ce.name, coalesce(p.preferred_name, p.full_name, p.email, ''),
         (ce.expires_on::timestamp at time zone org.tz), '/staff/' || ce.membership_id, ce.id
  from public.certificates ce
  join public.memberships m on m.id = ce.membership_id and m.status = 'active'
  left join public.profiles p on p.id = m.user_id
  cross join org
  where ce.organisation_id = p_organisation_id
    and ce.expires_on is not null
    and ce.expires_on <= private.org_today(p_organisation_id) + 30
    and not exists (
      select 1 from public.certificates newer
      where newer.membership_id = ce.membership_id and newer.name = ce.name
        and newer.id <> ce.id and (newer.expires_on is null or newer.expires_on > ce.expires_on))

  union all
  -- Issues: open ones for managers at the property, and anything assigned to me.
  select 'incident_open', case when r.severity in ('high', 'critical') then 1 else 2 end,
         r.title, l.name, r.reported_at, '/issues/' || r.id, r.id
  from public.incident_reports r
  join public.locations l on l.id = r.location_id
  where r.organisation_id = p_organisation_id and r.status <> 'resolved'
    and (r.assigned_to = (select auth.uid())
         or (r.assigned_to is null and private.has_permission(p_organisation_id, 'incidents.manage')))

  union all
  -- Briefings for today or yesterday that I still need to read.
  select 'briefing_unread', 2, b.title, coalesce(l.name, ''), b.published_at, '/briefings/' || b.id, b.id
  from public.briefings b
  left join public.locations l on l.id = b.location_id
  where b.organisation_id = p_organisation_id and b.archived_at is null and b.requires_ack
    and b.briefing_date between private.org_today(p_organisation_id) - 1 and private.org_today(p_organisation_id)
    and b.published_by <> (select auth.uid())
    and private.briefing_audience(p_organisation_id, b.location_id, b.department_id, (select auth.uid()))
    and not exists (select 1 from public.briefing_acknowledgements a
                    where a.briefing_id = b.id and a.user_id = (select auth.uid()))

  union all
  -- Approved dishes whose recipe or ingredients changed: the approver must review.
  select 'allergen_review', 1, r.name, coalesce(r.review_subject, ''), r.review_since,
         '/allergens/dishes/' || r.id, r.id
  from public.allergen_recipes r
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and r.review_since is not null
    and private.module_member(p_organisation_id, 'allergens')
    and private.can_approve_allergens(p_organisation_id)

  union all
  -- Dishes never approved yet.
  select 'allergen_unapproved', 2, r.name, coalesce(r.category, ''), r.created_at,
         '/allergens/dishes/' || r.id, r.id
  from public.allergen_recipes r
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and not r.is_sub_recipe and r.approved_version_id is null
    and private.module_member(p_organisation_id, 'allergens')
    and private.can_approve_allergens(p_organisation_id)

  union all
  -- Changed allergen information I have not confirmed reading (one line each).
  select 'allergen_unread', 2, v.name, '', v.approved_at, '/allergens/dishes/' || r.id, v.id
  from public.allergen_recipes r
  join public.allergen_dish_versions v on v.id = r.approved_version_id
  where r.organisation_id = p_organisation_id and r.archived_at is null
    and v.version_no > 1
    and v.approved_by is distinct from (select auth.uid())
    and private.module_member(p_organisation_id, 'allergens')
    and not exists (select 1 from public.allergen_acknowledgements a
                    where a.version_id = v.id and a.user_id = (select auth.uid()))

  order by 2, 5 nulls last;
$$;
