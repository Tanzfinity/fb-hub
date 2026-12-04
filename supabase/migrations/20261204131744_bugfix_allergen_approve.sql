-- Bug fixes: allergen approval must approve exactly what the approver saw.
--
-- 1. The screen blocks approval while any allergen is "not checked" (including
--    allergens with no data at all, e.g. a dish whose only line is an empty
--    sub-recipe). allergen_approve only checked tree rows, so that case passed
--    and was approved as "none recorded". It now applies the screen's rule.
-- 2. The approval form now sends a fingerprint of the allergen summary the
--    approver looked at (public.allergen_fingerprint). If an ingredient changed
--    in the meantime, approval is refused and the person reviews it again.

create or replace function public.allergen_fingerprint(p_recipe uuid)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(string_agg(s.allergen_key || ':' || s.status || ':' || array_to_string(s.kinds, ','),
                             ';' order by a.sort_order), '')
  from public.allergen_suggestion(p_recipe) s
  join public.allergens a on a.key = s.allergen_key;
$$;

revoke all on function public.allergen_fingerprint(uuid) from public, anon;
grant execute on function public.allergen_fingerprint(uuid) to authenticated;

drop function public.allergen_approve(uuid, text);

create or replace function public.allergen_approve(p_recipe uuid, p_note text default null,
                                                   p_expected text default null)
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
  -- Same rule as the screen: every one of the 14 allergens needs a recorded
  -- answer somewhere in the dish (an allergen with no data is not checked).
  if exists (select 1 from public.allergen_suggestion(v.id) s where s.status = 'not_checked') then
    raise exception 'Some allergens have not been checked for this dish yet.' using errcode = 'P0001';
  end if;
  if p_expected is not null and p_expected is distinct from public.allergen_fingerprint(v.id) then
    raise exception 'The allergen information changed while you were checking it. Review it again before approving.'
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

revoke all on function public.allergen_approve(uuid, text, text) from public, anon;
grant execute on function public.allergen_approve(uuid, text, text) to authenticated;
