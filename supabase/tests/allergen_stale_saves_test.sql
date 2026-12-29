-- Taventra Hub · Allergen information saved from an out-of-date page is refused (code audit M1 and L2).
-- Two kitchen managers open the same page; the first records an allergen; the second save must not remove it, and
-- says who changed it and when. The same for product details, dish details, cross-contact notes, staff menus and the
-- dietary needs of an event. A save that does not say what its page showed is refused.
-- Self-rolling-back. success → "ALLERGEN STALE SAVES TESTS PASSED (11/11)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; ing uuid; dish uuid; dish2 uuid; menu uuid; ev uuid;
  seen jsonb; now_seen jsonb; v text; n int; passed int := 0;
  k constant text := 'ALLERGEN STALE SAVES TEST FAILED: ';
  plain constant text := '(select jsonb_agg(jsonb_build_object(''key'', key, ''status'', case when key = %L then ''contains'' else ''not_present'' end)) from public.allergens)';
begin
  -- Runs one statement as a signed-in person: its value, or 'ERR:<sqlstate>:<message>'.
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ss-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, u1, u2, us, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org_a := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site A'')', 'SS A', 'ss-a-' || sfx))::uuid;
  org_b := pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Site B'')', 'SS B', 'ss-b-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m from unnest(array[org_a, org_b]) o, unnest(array['allergens', 'events']) m on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (u1, 'head_chef'), (u2, 'head_chef'), (us, 'team_member')) x(u, r)
  join public.roles r on r.organisation_id = org_a and r.key = x.r;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, kitchen from public.memberships m where m.organisation_id = org_a and m.user_id in (u1, u2, us);
  insert into public.profiles (id, full_name) values (u1, 'Priya Shah'), (u2, 'Sam Cole')
  on conflict (id) do update set full_name = excluded.full_name, preferred_name = null;

  -- S1 Two people open the same ingredient. The first records milk; the second save, from the old page, is refused,
  -- names the first person with the day, and milk stays.
  ing := pg_temp.as_user(u1, format('insert into public.allergen_ingredients (organisation_id, name) values (%L, ''Butter'') returning id', org_a))::uuid;
  seen := private.allergen_ingredient_seen(ing);
  v := pg_temp.as_user(u1, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'milk') || ', %L)', ing, seen));
  if v like 'ERR%' then raise exception '%S1 first save %', k, v; end if;
  v := pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', %L)', ing, seen));
  if v not like 'ERR:P0001:Priya Shah changed this on ' || to_char(now() at time zone 'Europe/London', 'DD/MM/YYYY') || ' at %'
     or (select status from public.allergen_ingredient_allergens where ingredient_id = ing and allergen_key = 'milk') <> 'contains' then
    raise exception '%S1 an old page removed milk, or the message is wrong: %', k, v; end if;
  passed := passed + 1;

  -- S2 A save that does not say what it showed, or says something else than an object, is refused
  if pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ')', ing)) not like 'ERR:P0001:This page is out of date%'
     or pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', ''null'')', ing)) not like 'ERR:P0001:This page is out of date%'
     or pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', ''[]'')', ing)) not like 'ERR:P0001:This page is out of date%'
     or pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', ''{}'')', ing)) not like 'ERR:P0001:Priya Shah changed%'
     or (select status from public.allergen_ingredient_allergens where ingredient_id = ing and allergen_key = 'milk') <> 'contains' then
    raise exception '%S2 a save without what it showed went through', k; end if;
  passed := passed + 1;

  -- S3 From the page as it is now, the second person can save; your own save in another tab says "You"
  seen := private.allergen_ingredient_seen(ing);
  v := pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'soybeans') || ', %L)', ing, seen));
  if v like 'ERR%' or (select status from public.allergen_ingredient_allergens where ingredient_id = ing and allergen_key = 'soybeans') <> 'contains' then
    raise exception '%S3 a current page could not save: %', k, v; end if;
  if pg_temp.as_user(u2, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', %L)', ing, seen)) not like 'ERR:P0001:You changed this on%' then
    raise exception '%S3 own change not named', k; end if;
  passed := passed + 1;

  -- S4 Who may save is as before: not staff, and another business learns nothing
  if pg_temp.as_user(us, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', %L)', ing, seen)) not like 'ERR:42501:%'
     or pg_temp.as_user(ub, format('select public.allergen_save_ingredient(%L, ' || format(plain, 'none') || ', %L)', ing, seen)) <> 'ERR:P0001:Ingredient not found.'
     or pg_temp.as_user(us, format('select public.allergen_update_ingredient(%L, ''{"name":"xx"}'', ''{}'')', ing)) not like 'ERR:42501:%'
     or pg_temp.as_user(ub, format('select public.allergen_update_ingredient(%L, ''{"name":"xx"}'', ''{}'')', ing)) <> 'ERR:P0001:Ingredient not found.' then
    raise exception '%S4 who may save changed', k; end if;
  for v in select unnest(array['public.allergen_save_ingredient(uuid,jsonb,jsonb)', 'public.allergen_update_ingredient(uuid,jsonb,jsonb)',
      'public.allergen_update_recipe(uuid,jsonb,jsonb)', 'public.allergen_write_cross_contact(uuid,text,text[],text,jsonb,boolean)',
      'public.allergen_menu_save(uuid,uuid,text,uuid[],jsonb)', 'public.ev_save_sheet(uuid,uuid,jsonb,jsonb,uuid[],jsonb,jsonb)',
      'private.changed_since_text(uuid,text,uuid,text[])', 'private.allergen_ingredient_seen(uuid)', 'private.ev_dietary_seen(uuid)']) loop
    if has_function_privilege('anon', v, 'execute') or has_function_privilege('authenticated', v, 'execute') <> (v like 'public.%') then
      raise exception '%S4 privileges on %', k, v; end if;
  end loop;
  passed := passed + 1;

  -- S5 Product details: the label text a colleague added is kept; an allergen save in between is no conflict
  seen := '{"name":"Butter","supplier_id":null,"product_code":null,"source":null,"ingredients_text":null}';
  v := pg_temp.as_user(u1, format('select public.allergen_update_ingredient(%L, ''{"name":"Butter","ingredients_text":"Cream (milk), salt","source":"label"}'', %L)', ing, seen));
  if v like 'ERR%' then raise exception '%S5 current page refused: %', k, v; end if;
  v := pg_temp.as_user(u2, format('select public.allergen_update_ingredient(%L, ''{"name":"Butter, salted"}'', %L)', ing, seen));
  if v not like 'ERR:P0001:Priya Shah changed this on%'
     or (select ingredients_text from public.allergen_ingredients where id = ing) is distinct from 'Cream (milk), salt'
     or pg_temp.as_user(u2, format('select public.allergen_update_ingredient(%L, ''{"name":"Butter, salted"}'')', ing)) not like 'ERR:P0001:This page is out of date%' then
    raise exception '%S5 old page replaced the details: %', k, v; end if;
  passed := passed + 1;

  -- S6 Dish details
  dish := pg_temp.as_user(u1, format('insert into public.allergen_recipes (organisation_id, name) values (%L, ''Shortbread'') returning id', org_a))::uuid;
  seen := '{"name":"Shortbread","category":null,"description":null}';
  v := pg_temp.as_user(u1, format('select public.allergen_update_recipe(%L, ''{"name":"Shortbread","description":"With almond flour"}'', %L)', dish, seen));
  if v like 'ERR%' then raise exception '%S6 current page refused: %', k, v; end if;
  if pg_temp.as_user(u2, format('select public.allergen_update_recipe(%L, ''{"name":"Shortbread biscuit"}'', %L)', dish, seen)) not like 'ERR:P0001:Priya Shah changed%'
     or pg_temp.as_user(u2, format('select public.allergen_update_recipe(%L, ''{"name":"Shortbread biscuit"}'')', dish)) not like 'ERR:P0001:This page is out of date%'
     or pg_temp.as_user(us, format('select public.allergen_update_recipe(%L, ''{"name":"Shortbread biscuit"}'', %L)', dish, seen)) not like 'ERR:42501:%'
     or (select description from public.allergen_recipes where id = dish) is distinct from 'With almond flour' then
    raise exception '%S6 old page replaced the dish', k; end if;
  passed := passed + 1;

  -- S7 Cross-contact: a note added since is not overwritten, a changed note is not removed, another allergen is no conflict
  v := pg_temp.as_user(u1, format('select public.allergen_write_cross_contact(%L, ''tree_nuts'', ''{almond}'', ''Almond cake on the same bench'', ''{}'')', dish));
  if v like 'ERR%' then raise exception '%S7 first note: %', k, v; end if;
  if pg_temp.as_user(u2, format('select public.allergen_write_cross_contact(%L, ''tree_nuts'', ''{hazelnut}'', ''Praline nearby'', ''{}'')', dish)) not like 'ERR:P0001:Priya Shah changed%'
     or pg_temp.as_user(u2, format('select public.allergen_write_cross_contact(%L, ''tree_nuts'', null, null, ''{"tree_nuts":[["hazelnut"],"Praline nearby"]}'', true)', dish)) not like 'ERR:P0001:Priya Shah changed%'
     or pg_temp.as_user(u2, format('select public.allergen_write_cross_contact(%L, ''tree_nuts'', null, null, null, true)', dish)) not like 'ERR:P0001:This page is out of date%'
     or pg_temp.as_user(us, format('select public.allergen_write_cross_contact(%L, ''milk'', null, ''Same bench'', ''{}'')', dish)) not like 'ERR:42501:%'
     or pg_temp.as_user(ub, format('select public.allergen_write_cross_contact(%L, ''milk'', null, ''Same bench'', ''{}'')', dish)) <> 'ERR:P0001:Dish not found.'
     or (select kinds from public.allergen_recipe_cross_contact where recipe_id = dish and allergen_key = 'tree_nuts') <> '{almond}' then
    raise exception '%S7 a cross-contact note was replaced or removed', k; end if;
  v := pg_temp.as_user(u2, format('select public.allergen_write_cross_contact(%L, ''milk'', null, ''Same bench'', ''{}'')', dish));
  if v like 'ERR%' then raise exception '%S7 another allergen refused: %', k, v; end if;
  v := pg_temp.as_user(u2, format('select public.allergen_write_cross_contact(%L, ''tree_nuts'', null, null, ''{"tree_nuts":[["almond"],"Almond cake on the same bench"]}'', true)', dish));
  if v like 'ERR%' or exists (select 1 from public.allergen_recipe_cross_contact where recipe_id = dish and allergen_key = 'tree_nuts') then
    raise exception '%S7 a current page could not remove: %', k, v; end if;
  passed := passed + 1;

  -- S8 Staff menus: a dish a colleague added stays on the menu
  dish2 := pg_temp.as_user(u1, format('insert into public.allergen_recipes (organisation_id, name) values (%L, ''Pea soup'') returning id', org_a))::uuid;
  menu := pg_temp.as_user(u1, format('select public.allergen_menu_save(%L, null, ''Lunch'', array[%L]::uuid[])', org_a, dish))::uuid;
  seen := jsonb_build_object('name', 'Lunch', 'dishes', jsonb_build_array(dish));
  v := pg_temp.as_user(u1, format('select public.allergen_menu_save(%L, %L, ''Lunch'', array[%L, %L]::uuid[], %L)', org_a, menu, dish, dish2, seen));
  if v like 'ERR%' then raise exception '%S8 current page refused: %', k, v; end if;
  if pg_temp.as_user(u2, format('select public.allergen_menu_save(%L, %L, ''Lunch menu'', array[%L]::uuid[], %L)', org_a, menu, dish, seen)) not like 'ERR:P0001:Priya Shah changed%'
     or pg_temp.as_user(u2, format('select public.allergen_menu_save(%L, %L, ''Lunch menu'', array[%L]::uuid[])', org_a, menu, dish)) not like 'ERR:P0001:This page is out of date%'
     or (select count(*) from public.allergen_menu_dishes where menu_id = menu) <> 2 then
    raise exception '%S8 an old page took a dish off the menu', k; end if;
  v := pg_temp.as_user(u2, format('select public.allergen_menu_save(%L, %L, ''Lunch menu'', array[%L]::uuid[], %L)', org_a, menu, dish,
    jsonb_build_object('name', 'Lunch', 'dishes', jsonb_build_array(dish2, dish))));
  if v like 'ERR%' then raise exception '%S8 the order of the dishes mattered: %', k, v; end if;
  passed := passed + 1;

  -- S9 Approval without what the approver saw is refused; with it, it goes through
  perform pg_temp.as_user(u1, format('insert into public.allergen_recipe_items (organisation_id, recipe_id, ingredient_id) values (%L, %L, %L) returning id', org_a, dish, ing));
  v := pg_temp.as_user(u1, format('select public.allergen_approve(%L, null)', dish));
  if v not like 'ERR:P0001:This page is out of date%'
     or (select approved_version_id from public.allergen_recipes where id = dish) is not null then
    raise exception '%S9 approved without what was seen: %', k, v; end if;
  v := pg_temp.as_user(u1, format('select public.allergen_approve(%L, null, public.allergen_fingerprint(%L))', dish, dish));
  if v <> '1' then raise exception '%S9 approval refused: %', k, v; end if;
  passed := passed + 1;

  -- S10 Event dietary needs: a need added by a colleague is not deleted by an old sheet, or by one that does not say
  insert into public.ev_events (organisation_id, location_id, title, event_type, starts_at, ends_at, guests)
  values (org_a, loc, 'Dinner', 'other', now() + interval '9 days', now() + interval '9 days 3 hours', 20) returning id into ev;
  v := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, ''[]'', ''[{"guest_label":"Table 1","guests":1,"requirement":"Nut allergy","allergens":["tree_nuts"]}]'', ''{}'', ''[]'')', org_a, ev));
  if v like 'ERR%' then raise exception '%S10 first need: %', k, v; end if;
  if pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, ''[]'', ''[]'', ''{}'', ''[]'')', org_a, ev)) not like 'ERR:P0001:The guests'' dietary needs changed%'
     or pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, ''[]'', ''[]'')', org_a, ev)) not like 'ERR:P0001:The guests'' dietary needs changed%'
     or (select count(*) from public.ev_dietary where event_id = ev) <> 1 then
    raise exception '%S10 a dietary need was deleted unseen', k; end if;
  v := pg_temp.as_user(uo, format('select public.ev_save_sheet(%L, %L, ''[]'', ''[]'', ''{}'', ''[["Table 1",1,"Nut allergy",["tree_nuts"]]]'')', org_a, ev));
  if v like 'ERR%' or exists (select 1 from public.ev_dietary where event_id = ev) then
    raise exception '%S10 a current page could not remove a need: %', k, v; end if;
  passed := passed + 1;

  -- S11 The changes are in the audit log with who made them, so the message can name them
  select count(*) into n from public.audit_logs where organisation_id = org_a and actor_id = u1
    and (entity_type, entity_id) in (('allergen_ingredient_allergens', ing), ('allergen_recipe_cross_contact', dish), ('allergen_menus', menu));
  if n <> 4 then raise exception '%S11 % audit rows, expected 4', k, n; end if;
  passed := passed + 1;

  raise exception 'ALLERGEN STALE SAVES TESTS PASSED (%/11)', passed;
end;
$t$;
