-- Taventra Hub · Details of ingredients and dishes: a save from an out-of-date page is refused (code audit M1).
-- The ingredients text on a product's label is allergen information, and the forms saved every field they held.
-- p_details and p_seen hold the same keys; p_seen is what the page showed. Both are needed.
create function public.allergen_update_ingredient(p_ingredient uuid, p_details jsonb, p_seen jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.allergen_ingredients;
begin
  select * into v from public.allergen_ingredients where id = p_ingredient for update;
  if not found or not private.module_member(v.organisation_id, 'allergens') then
    raise exception 'Ingredient not found.' using errcode = 'P0001';
  end if;
  if not private.has_permission(v.organisation_id, 'allergens.manage') then
    raise exception 'You don''t have permission to change ingredients.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_seen) is distinct from 'object' then
    raise exception '%', private.seen_missing_text() using errcode = 'P0001';
  end if;
  if p_seen <> jsonb_build_object('name', v.name, 'supplier_id', v.supplier_id, 'product_code', v.product_code,
                                  'source', v.source, 'ingredients_text', v.ingredients_text) then
    raise exception '%', private.changed_since_text(v.organisation_id, 'allergen_ingredients', v.id,
      array['name', 'supplier_id', 'product_code', 'source', 'ingredients_text']) using errcode = 'P0001';
  end if;
  update public.allergen_ingredients set
    name = btrim(p_details ->> 'name'),
    supplier_id = (p_details ->> 'supplier_id')::uuid,
    product_code = nullif(btrim(p_details ->> 'product_code'), ''),
    source = p_details ->> 'source',
    ingredients_text = nullif(btrim(p_details ->> 'ingredients_text'), '')
  where id = v.id;
end;
$$;
revoke all on function public.allergen_update_ingredient(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.allergen_update_ingredient(uuid, jsonb, jsonb) to authenticated;

create function public.allergen_update_recipe(p_recipe uuid, p_details jsonb, p_seen jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.allergen_recipes;
begin
  select * into v from public.allergen_recipes where id = p_recipe for update;
  if not found or not private.module_member(v.organisation_id, 'allergens') then
    raise exception 'Dish not found.' using errcode = 'P0001';
  end if;
  if not private.has_permission(v.organisation_id, 'allergens.manage') then
    raise exception 'You don''t have permission to change dishes.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_seen) is distinct from 'object' then
    raise exception '%', private.seen_missing_text() using errcode = 'P0001';
  end if;
  if p_seen <> jsonb_build_object('name', v.name, 'category', v.category, 'description', v.description) then
    raise exception '%', private.changed_since_text(v.organisation_id, 'allergen_recipes', v.id,
      array['name', 'category', 'description']) using errcode = 'P0001';
  end if;
  update public.allergen_recipes set
    name = btrim(p_details ->> 'name'),
    category = nullif(btrim(p_details ->> 'category'), ''),
    description = nullif(btrim(p_details ->> 'description'), '')
  where id = v.id;
end;
$$;
revoke all on function public.allergen_update_recipe(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.allergen_update_recipe(uuid, jsonb, jsonb) to authenticated;
