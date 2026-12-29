-- Taventra Hub · Cross-contact notes: a save or removal from an out-of-date page is refused (code audit M1).
-- p_seen is every note the page showed, as {"tree_nuts": [["almond"], "reason"], ...}; only the chosen allergen is
-- compared, so a colleague's note about another allergen does not get in the way. Changes are now in the audit log.
create function public.allergen_write_cross_contact(p_recipe uuid, p_allergen text, p_kinds text[], p_note text,
  p_seen jsonb default null, p_remove boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.allergen_recipes;
  v_now jsonb;
  v_kinds text[] := coalesce(p_kinds, '{}');
begin
  -- The dish row is the lock for its notes: two people adding the same allergen wait for each other here.
  select * into r from public.allergen_recipes where id = p_recipe for update;
  if not found or not private.module_member(r.organisation_id, 'allergens') then
    raise exception 'Dish not found.' using errcode = 'P0001';
  end if;
  if not private.has_permission(r.organisation_id, 'allergens.manage') then
    raise exception 'You don''t have permission to change dishes.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.allergens where key = p_allergen) then
    raise exception 'Unknown allergen.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_seen) is distinct from 'object' then
    raise exception '%', private.seen_missing_text() using errcode = 'P0001';
  end if;
  select jsonb_build_array(to_jsonb(c.kinds), c.note) into v_now
  from public.allergen_recipe_cross_contact c where c.recipe_id = r.id and c.allergen_key = p_allergen;
  if (p_seen -> p_allergen) is distinct from v_now then
    raise exception '%', private.changed_since_text(r.organisation_id, 'allergen_recipe_cross_contact', r.id,
      array[p_allergen]) using errcode = 'P0001';
  end if;

  if p_remove then
    delete from public.allergen_recipe_cross_contact where recipe_id = r.id and allergen_key = p_allergen;
  else
    insert into public.allergen_recipe_cross_contact as c (organisation_id, recipe_id, allergen_key, kinds, note)
    values (r.organisation_id, r.id, p_allergen, v_kinds, p_note)
    on conflict (recipe_id, allergen_key) do update set kinds = excluded.kinds, note = excluded.note;
  end if;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (r.organisation_id, (select auth.uid()), case when p_remove then 'delete' else 'update' end,
          'allergen_recipe_cross_contact', r.id,
          jsonb_build_object(p_allergen, jsonb_build_object('old', v_now,
            'new', case when not p_remove then jsonb_build_array(to_jsonb(v_kinds), btrim(p_note)) end)));
end;
$$;
revoke all on function public.allergen_write_cross_contact(uuid, text, text[], text, jsonb, boolean) from public, anon;
grant execute on function public.allergen_write_cross_contact(uuid, text, text[], text, jsonb, boolean) to authenticated;
