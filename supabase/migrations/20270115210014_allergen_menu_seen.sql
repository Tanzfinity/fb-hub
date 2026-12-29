-- Taventra Hub · Staff menus: a save from an out-of-date page is refused (code audit M1).
-- Saving a menu removes the dishes that are not ticked, so an old page dropped a dish a colleague had just added.
-- p_seen is {"name": ..., "dishes": [ids]} as the page showed them; needed for an existing menu. Changes are now in
-- the audit log. The rest is the definition of 20261218100000.
do $p$
declare
  v_def text := pg_get_functiondef('public.allergen_menu_save(uuid, uuid, text, uuid[])'::regprocedure);
  c_head constant text := 'p_recipes uuid[])';
  c_vars constant text := '  v_menu uuid := p_menu;';
  c_place constant text := '    update public.allergen_menus set name = v_name, updated_at = now()';
  c_end constant text := '  return v_menu;';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_vars, ''))) <> length(c_vars)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place)
     or (length(v_def) - length(replace(v_def, c_end, ''))) <> length(c_end) then
    raise exception 'public.allergen_menu_save has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_recipes uuid[], p_seen jsonb DEFAULT NULL::jsonb)');
  v_def := replace(v_def, c_vars, c_vars || '
  v_old text;
  v_dishes jsonb;');
  v_def := replace(v_def, c_place, '    select m.name into v_old from public.allergen_menus m
    where m.id = v_menu and m.organisation_id = p_org and m.archived_at is null for update;
    if not found then
      raise exception ''Menu not found.'' using errcode = ''P0001'';
    end if;
    if jsonb_typeof(p_seen -> ''dishes'') is distinct from ''array'' then
      raise exception ''%'', private.seen_missing_text() using errcode = ''P0001'';
    end if;
    select coalesce(jsonb_agg(d.recipe_id), ''[]''::jsonb) into v_dishes
    from public.allergen_menu_dishes d where d.menu_id = v_menu;
    -- The same dishes in any order.
    if (p_seen ->> ''name'') is distinct from v_old
       or not (p_seen -> ''dishes'' @> v_dishes and p_seen -> ''dishes'' <@ v_dishes) then
      raise exception ''%'', private.changed_since_text(p_org, ''allergen_menus'', v_menu) using errcode = ''P0001'';
    end if;
' || c_place);
  v_def := replace(v_def, c_end, '  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), case when p_menu is null then ''insert'' else ''update'' end, ''allergen_menus'', v_menu,
          jsonb_build_object(''name'', v_name, ''dishes'', to_jsonb(v_ids)));
' || c_end);
  drop function public.allergen_menu_save(uuid, uuid, text, uuid[]);
  execute v_def;
end;
$p$;
revoke all on function public.allergen_menu_save(uuid, uuid, text, uuid[], jsonb) from public, anon;
grant execute on function public.allergen_menu_save(uuid, uuid, text, uuid[], jsonb) to authenticated;
