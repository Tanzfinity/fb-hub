-- Taventra Hub · An out-of-date page can no longer remove an allergen a colleague recorded (code audit M1).
-- allergen_save_ingredient replaces all 14 answers. It now needs p_seen, the answers the page showed, as
-- {"milk": ["contains", [], "note or null"], ...}, and refuses when they differ from what is stored.
-- A call without p_seen is refused too. The rest is the definition of 20261203022422.
create function private.allergen_ingredient_seen(p_ingredient uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(a.allergen_key, jsonb_build_array(a.status, to_jsonb(a.kinds), a.note)), '{}'::jsonb)
  from public.allergen_ingredient_allergens a where a.ingredient_id = p_ingredient;
$$;
revoke all on function private.allergen_ingredient_seen(uuid) from public, anon, authenticated;

do $p$
declare
  v_def text := pg_get_functiondef('public.allergen_save_ingredient(uuid, jsonb)'::regprocedure);
  c_head constant text := 'p_items jsonb)';
  c_place constant text := '  for it in select * from jsonb_array_elements(p_items) loop';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.allergen_save_ingredient has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_items jsonb, p_seen jsonb DEFAULT NULL::jsonb)');
  v_def := replace(v_def, c_place, '  -- The row above is locked, so nobody can change the answers between this check and the save.
  if jsonb_typeof(p_seen) is distinct from ''object'' then
    raise exception ''%'', private.seen_missing_text() using errcode = ''P0001'';
  end if;
  if p_seen <> private.allergen_ingredient_seen(v.id) then
    raise exception ''%'', private.changed_since_text(v.organisation_id, ''allergen_ingredient_allergens'', v.id)
      using errcode = ''P0001'';
  end if;

' || c_place);
  drop function public.allergen_save_ingredient(uuid, jsonb);
  execute v_def;
end;
$p$;
revoke all on function public.allergen_save_ingredient(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.allergen_save_ingredient(uuid, jsonb, jsonb) to authenticated;
