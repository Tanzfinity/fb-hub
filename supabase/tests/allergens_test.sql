-- F&B Hub · Phase 5a tests: allergen management. Who can see and change what,
-- the 14 allergens per ingredient, suggested allergens through sub-recipes,
-- approval rules (Head Chef only, nothing unchecked), immutable versions, change
-- control, read confirmations, loops, isolation between organisations, and the
-- owner appointing the Head Chef without being able to change allergens.
-- Self-rolling-back. success → "ALLERGEN TESTS PASSED". Development database only.
do $t$
declare
  -- uk: Head Chef (Kitchen); ubar: Department Manager (Bar); us: team member
  uo uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); ubar uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; bar uuid; mk uuid; mbar uuid; ms uuid;
  i_flour uuid; i_butter uuid; i_new uuid; r_pastry uuid; r_pie uuid; v1 uuid; v2 uuid; custom uuid;
  n int; ok boolean; passed int := 0; rec record; items jsonb; v_path text; v_claims text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_bar text := json_build_object('sub', ubar, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  -- What an up-to-date page shows, which a save has to send.
  execute 'create function pg_temp.seen(p uuid) returns jsonb language sql security definer as $s$ select private.allergen_ingredient_seen(p) $s$';
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'al-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uk, ubar, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AL Org A', 'al-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_a, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_a, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_a
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AL Org B', 'al-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select org_b, 'module', key, 'manual' from public.modules where status = 'available';
  -- Switch on the recommended modules that create_organisation used to switch on
  insert into public.organisation_modules (organisation_id, module_key)
  select org_b, m.key from public.modules m
  where m.status = 'available' and m.key in (
    select unnest(bt.recommended_modules) from public.business_templates bt
    join public.organisations o on o.id = org_b
    where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end))
  order by m.sort_order
  on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'allergens' from unnest(array[org_a, org_b]) o on conflict do nothing;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into bar;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (uk, 'head_chef'), (ubar, 'department_manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into mbar from public.memberships where organisation_id = org_a and user_id = ubar;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mk, loc, kitchen), (org_a, mbar, loc, bar), (org_a, ms, loc, kitchen);

  -- A1 A new ingredient starts with all 14 allergens "not checked"; the 14 are seeded
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  insert into public.allergen_ingredients (organisation_id, name, source) values (org_a, 'Plain flour', 'label') returning id into i_flour;
  insert into public.allergen_ingredients (organisation_id, name, source) values (org_a, 'Butter', 'spec_sheet') returning id into i_butter;
  select count(*) into n from public.allergen_ingredient_allergens where ingredient_id = i_flour and status = 'not_checked';
  reset role;
  if n <> 14 or (select count(*) from public.allergens) <> 14 then
    raise exception 'ALLERGEN TEST FAILED: A1 expected 14 unchecked allergens, got %', n;
  end if;
  passed := passed + 1;

  -- A2 Recording allergens: a named cereal is required, "may contain" needs a reason,
  --    and the ingredient counts as checked only when all 14 are recorded
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  items := (select jsonb_agg(jsonb_build_object('key', key, 'status', case when key = 'gluten' then 'contains' else 'not_present' end)) from public.allergens);
  ok := false;
  begin perform public.allergen_save_ingredient(i_flour, items, pg_temp.seen(i_flour)); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A2 gluten saved without naming the cereal'; end if;
  items := (select jsonb_agg(jsonb_build_object('key', key, 'status', case when key = 'eggs' then 'may_contain' else 'not_present' end)) from public.allergens);
  ok := false;
  begin perform public.allergen_save_ingredient(i_flour, items, pg_temp.seen(i_flour)); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A2 "may contain" saved without a reason'; end if;
  items := (select jsonb_agg(jsonb_build_object(
      'key', key,
      'status', case when key = 'gluten' then 'contains' when key = 'sesame' then 'may_contain' else 'not_present' end,
      'kinds', case when key = 'gluten' then '["wheat"]'::jsonb else '[]'::jsonb end,
      'note', case when key = 'sesame' then 'Supplier label: made in a factory that handles sesame' end)) from public.allergens);
  perform public.allergen_save_ingredient(i_flour, items, pg_temp.seen(i_flour));
  select checked_at is not null into ok from public.allergen_ingredients where id = i_flour;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A2 fully recorded ingredient not marked checked'; end if;
  passed := passed + 1;

  -- A3 Staff and other organisations: a team member can read but not change; org B sees nothing
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.allergen_ingredients where organisation_id = org_a;
  ok := false;
  begin insert into public.allergen_ingredients (organisation_id, name) values (org_a, 'Staff added');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A3 team member added an ingredient'; end if;
  ok := false;
  begin perform public.allergen_save_ingredient(i_flour, items, pg_temp.seen(i_flour)); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or n <> 2 then raise exception 'ALLERGEN TEST FAILED: A3 team member changed allergens or saw % ingredients', n; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.allergen_ingredients where organisation_id = org_a;
  select n + count(*) into n from public.allergen_ingredient_allergens where organisation_id = org_a;
  ok := false;
  begin insert into public.allergen_recipes (organisation_id, name) values (org_a, 'Intruder');
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin perform public.allergen_save_ingredient(i_flour, items, pg_temp.seen(i_flour)); exception when raise_exception then ok := true; end;
  end if;
  reset role;
  if n <> 0 or not ok then raise exception 'ALLERGEN TEST FAILED: A3 another organisation reached org A (% rows)', n; end if;
  passed := passed + 1;

  -- A4 Suggested allergens come through sub-recipes, with cross-contact as "may contain";
  --    approval is blocked while an ingredient is not checked
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  insert into public.allergen_recipes (organisation_id, name, is_sub_recipe) values (org_a, 'Shortcrust pastry', true) returning id into r_pastry;
  insert into public.allergen_recipe_items (organisation_id, recipe_id, ingredient_id) values (org_a, r_pastry, i_flour), (org_a, r_pastry, i_butter);
  insert into public.allergen_recipes (organisation_id, name, category) values (org_a, 'Apple pie', 'Desserts') returning id into r_pie;
  insert into public.allergen_recipe_items (organisation_id, recipe_id, sub_recipe_id, component) values (org_a, r_pie, r_pastry, 'Pastry');
  insert into public.allergen_recipe_cross_contact (organisation_id, recipe_id, allergen_key, kinds, note)
  values (org_a, r_pie, 'tree_nuts', '{almond}', 'Almond frangipane made on the same bench');
  ok := false;
  begin perform public.allergen_approve(r_pie, null, public.allergen_fingerprint(r_pie)); exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A4 approved with butter unchecked'; end if;
  items := (select jsonb_agg(jsonb_build_object('key', key, 'status', case when key = 'milk' then 'contains' else 'not_present' end)) from public.allergens);
  perform public.allergen_save_ingredient(i_butter, items, pg_temp.seen(i_butter));
  select * into rec from public.allergen_suggestion(r_pie) where allergen_key = 'gluten';
  ok := rec.status = 'contains' and rec.kinds = '{wheat}';
  select ok and status = 'contains' into ok from public.allergen_suggestion(r_pie) where allergen_key = 'milk';
  select ok and status = 'may_contain' and kinds = '{almond}' into ok from public.allergen_suggestion(r_pie) where allergen_key = 'tree_nuts';
  select ok and status = 'may_contain' into ok from public.allergen_suggestion(r_pie) where allergen_key = 'sesame';
  select ok and status = 'not_present' into ok from public.allergen_suggestion(r_pie) where allergen_key = 'peanuts';
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A4 suggestion wrong'; end if;
  passed := passed + 1;

  -- A5 Only the Head Chef approves; a department manager, the owner and staff cannot
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.allergen_approve(r_pie, null, public.allergen_fingerprint(r_pie)); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A5 owner approved a dish'; end if;
  perform set_config('request.jwt.claims', c_bar, true);
  set local role authenticated;
  ok := false;
  begin perform public.allergen_approve(r_pie, null, public.allergen_fingerprint(r_pie)); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A5 department manager approved a dish'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.allergen_approve(r_pie, null, public.allergen_fingerprint(r_pie)); exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A5 team member approved a dish'; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  n := public.allergen_approve(r_pie, 'First approval', public.allergen_fingerprint(r_pie));
  select approved_version_id into v1 from public.allergen_recipes where id = r_pie;
  select jsonb_array_length(allergens) into n from public.allergen_dish_versions where id = v1;
  reset role;
  if v1 is null or n <> 4 then raise exception 'ALLERGEN TEST FAILED: A5 Head Chef approval (% allergens)', n; end if;
  if (select components -> 0 ->> 'label' from public.allergen_dish_versions where id = v1) <> 'Pastry' then
    raise exception 'ALLERGEN TEST FAILED: A5 component breakdown missing';
  end if;
  passed := passed + 1;

  -- A6 Approved versions are immutable and approval state can't be set from the app
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin update public.allergen_dish_versions set allergens = '[]' where id = v1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A6 approved version changed'; end if;
  ok := false;
  begin delete from public.allergen_dish_versions where id = v1;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A6 approved version deleted'; end if;
  ok := false;
  begin update public.allergen_recipes set approved_version_id = null where id = r_pie;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A6 approval state written directly'; end if;
  passed := passed + 1;

  -- A7 Change control: a changed ingredient marks the dish for review, the approved
  --    version stays live, and re-approval tells staff and clears the flag
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  items := (select jsonb_agg(jsonb_build_object('key', key,
      'status', case when key in ('milk', 'soybeans') then 'contains' else 'not_present' end)) from public.allergens);
  perform public.allergen_save_ingredient(i_butter, items, pg_temp.seen(i_butter));
  select review_since is not null and review_reason = 'ingredient_allergens' and approved_version_id = v1 into ok
  from public.allergen_recipes where id = r_pie;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A7 dish not flagged for review'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'allergen_review';
  reset role;
  if n <> 0 then raise exception 'ALLERGEN TEST FAILED: A7 staff see review items'; end if;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'allergen_review';
  if n <> 1 then reset role; raise exception 'ALLERGEN TEST FAILED: A7 approver has % review items', n; end if;
  perform public.allergen_approve(r_pie, 'Butter now contains soya', public.allergen_fingerprint(r_pie));
  select approved_version_id into v2 from public.allergen_recipes where id = r_pie;
  select review_since is null into ok from public.allergen_recipes where id = r_pie;
  reset role;
  if v2 = v1 or not ok or not exists (select 1 from public.notifications where recipient_id = us and kind = 'allergen.updated') then
    raise exception 'ALLERGEN TEST FAILED: A7 re-approval did not publish or notify';
  end if;
  passed := passed + 1;

  -- A8 Read confirmations: only the current version, only as yourself
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'allergen_unread';
  if n <> 1 then reset role; raise exception 'ALLERGEN TEST FAILED: A8 staff unread items %', n; end if;
  ok := false;
  begin insert into public.allergen_acknowledgements (organisation_id, version_id) values (org_a, v1);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A8 confirmed an old version'; end if;
  ok := false;
  begin insert into public.allergen_acknowledgements (organisation_id, version_id, user_id) values (org_a, v2, uk);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A8 confirmed for someone else'; end if;
  insert into public.allergen_acknowledgements (organisation_id, version_id) values (org_a, v2);
  select count(*) into n from public.action_items(org_a) where kind = 'allergen_unread';
  reset role;
  if n <> 0 then raise exception 'ALLERGEN TEST FAILED: A8 confirmation not recorded'; end if;
  passed := passed + 1;

  -- A9 No loops, and ingredients or sub-recipes in use can't be archived
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  insert into public.allergen_recipes (organisation_id, name, is_sub_recipe) values (org_a, 'Crumble mix', true) returning id into i_new;
  insert into public.allergen_recipe_items (organisation_id, recipe_id, sub_recipe_id) values (org_a, i_new, r_pastry);
  ok := false;
  begin insert into public.allergen_recipe_items (organisation_id, recipe_id, sub_recipe_id) values (org_a, r_pastry, i_new);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A9 recipe loop allowed'; end if;
  ok := false;
  begin update public.allergen_ingredients set archived_at = now() where id = i_flour;
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A9 archived an ingredient in use'; end if;
  ok := false;
  begin update public.allergen_recipes set archived_at = now() where id = r_pastry;
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A9 archived a sub-recipe in use'; end if;
  passed := passed + 1;

  -- A10 Spec sheets: private bucket, uploads only into an ingredient's folder in your organisation
  if (select public from storage.buckets where id = 'allergen-specs') then
    raise exception 'ALLERGEN TEST FAILED: A10 spec bucket is public';
  end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('allergen-specs', org_a || '/' || i_flour || '/x.pdf', us);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A10 team member uploaded a spec sheet'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin
    insert into storage.objects (bucket_id, name, owner) values ('allergen-specs', org_a || '/' || i_flour || '/x.pdf', ub);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A10 another organisation uploaded a spec sheet'; end if;
  -- A Head Chef can upload into the ingredient's own folder, and nowhere else
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  n := 0;
  begin
    insert into storage.objects (bucket_id, name, owner)
    values ('allergen-specs', org_a || '/' || i_flour || '/' || gen_random_uuid() || '.pdf', uk) returning 1 into n;
  exception when insufficient_privilege then n := 0; end;
  reset role;
  if n <> 1 then raise exception 'ALLERGEN TEST FAILED: A10 a Head Chef cannot upload a spec sheet'; end if;
  foreach v_path in array array[org_a || '/' || gen_random_uuid() || '/x.pdf', org_b || '/' || i_flour || '/x.pdf',
                                org_a || '/x.pdf', 'x.pdf'] loop
    set local role authenticated;
    ok := false;
    begin
      insert into storage.objects (bucket_id, name, owner) values ('allergen-specs', v_path, uk);
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'ALLERGEN TEST FAILED: A10 a spec sheet was stored outside its ingredient folder'; end if;
  end loop;
  -- A sheet in use is kept; once no ingredient refers to it, only an allergen manager there can delete it
  v_path := org_a || '/' || i_flour || '/' || gen_random_uuid() || '.pdf';
  perform set_config('storage.allow_delete_query', 'true', true); -- as the Storage API does
  insert into storage.objects (bucket_id, name, owner)
  values ('allergen-specs', v_path, uk), ('evidence', v_path, uk);
  set local role authenticated;
  update public.allergen_ingredients set spec_path = v_path where id = i_flour;
  delete from storage.objects where bucket_id = 'allergen-specs' and name = v_path;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'ALLERGEN TEST FAILED: A10 a spec sheet in use was deleted'; end if;
  update public.allergen_ingredients set spec_path = null where id = i_flour;
  reset role;
  -- The team member manages allergens in the other organisation, which gives nothing here
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_b, us, id from public.roles where organisation_id = org_b and key = 'head_chef';
  foreach v_claims in array array[c_s, c_b, c_o] loop
    perform set_config('request.jwt.claims', v_claims, true);
    set local role authenticated;
    delete from storage.objects where bucket_id = 'allergen-specs' and name = v_path;
    get diagnostics n = row_count;
    reset role;
    if n <> 0 then raise exception 'ALLERGEN TEST FAILED: A10 someone without allergens.manage deleted a spec sheet'; end if;
  end loop;
  delete from public.memberships where organisation_id = org_b and user_id = us;
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  delete from storage.objects where bucket_id in ('allergen-specs', 'evidence') and name = v_path;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 or not exists (select 1 from storage.objects where bucket_id = 'evidence' and name = v_path) then
    raise exception 'ALLERGEN TEST FAILED: A10 a Head Chef deleted % files instead of the one unused spec sheet', n;
  end if;
  passed := passed + 1;

  -- A11 Only the Head Chef changes allergen information. The owner reads it and
  --     can appoint a Head Chef, but cannot change ingredients or dishes, and
  --     cannot give the allergen permissions to any other role.
  if exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
             where r.organisation_id = org_a and rp.permission_key in ('allergens.manage', 'allergens.approve')
               and r.key <> 'head_chef') then
    raise exception 'ALLERGEN TEST FAILED: A11 a role other than Head Chef can change allergens';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.allergen_ingredients where organisation_id = org_a;
  ok := false;
  begin insert into public.allergen_ingredients (organisation_id, name) values (org_a, 'Owner added');
  exception when insufficient_privilege then ok := true; end;
  if not ok or n <> 2 then reset role; raise exception 'ALLERGEN TEST FAILED: A11 owner added an ingredient or saw %', n; end if;
  ok := false;
  begin perform public.allergen_save_ingredient(i_flour, items, pg_temp.seen(i_flour)); exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A11 owner changed allergens'; end if;
  update public.allergen_recipes set name = 'Renamed by owner' where id = r_pie;
  get diagnostics n = row_count;
  if n <> 0 then reset role; raise exception 'ALLERGEN TEST FAILED: A11 owner renamed a dish'; end if;
  -- Appointing: move the Bar manager to Head Chef, and invite one
  update public.memberships set role_id = (select id from public.roles where organisation_id = org_a and key = 'head_chef')
  where id = mbar;
  get diagnostics n = row_count;
  if n <> 1 then reset role; raise exception 'ALLERGEN TEST FAILED: A11 owner could not appoint a Head Chef'; end if;
  insert into public.invitations (organisation_id, email, role_id, token_hash)
  values (org_a, 'chef-' || sfx || '@example.test', (select id from public.roles where organisation_id = org_a and key = 'head_chef'), encode(sha256(convert_to(sfx, 'UTF8')), 'hex'));
  -- ... but not hand the allergen permissions to a custom role
  insert into public.roles (organisation_id, key, name) values (org_a, 'sous_' || sfx, 'Sous chef') returning id into custom;
  ok := false;
  begin insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, custom, 'allergens.manage');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A11 owner granted allergens.manage to a custom role'; end if;
  perform set_config('request.jwt.claims', c_bar, true);
  set local role authenticated;
  ok := private.can_approve_allergens(org_a);
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A11 appointed Head Chef cannot approve'; end if;
  passed := passed + 1;

  -- A12 Approval refuses what the approver didn't see: an allergen summary that
  -- changed since the page loaded, and a dish with no allergen data at all
  -- (its only line is an empty sub-recipe).
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  ok := false;
  begin perform public.allergen_approve(r_pie, null, 'celery:not_present:');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'ALLERGEN TEST FAILED: A12 approved a stale summary'; end if;
  n := public.allergen_approve(r_pie, 'Rechecked', public.allergen_fingerprint(r_pie));
  if n is null then reset role; raise exception 'ALLERGEN TEST FAILED: A12 matching fingerprint refused'; end if;
  insert into public.allergen_recipes (organisation_id, name, is_sub_recipe) values (org_a, 'Stock ' || sfx, true) returning id into custom;
  insert into public.allergen_recipes (organisation_id, name) values (org_a, 'Soup ' || sfx) returning id into v2;
  insert into public.allergen_recipe_items (organisation_id, recipe_id, sub_recipe_id) values (org_a, v2, custom);
  ok := false;
  begin perform public.allergen_approve(v2, null, public.allergen_fingerprint(v2)); exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'ALLERGEN TEST FAILED: A12 dish with no allergen data approved'; end if;
  passed := passed + 1;

  raise exception 'ALLERGEN TESTS PASSED (%/12)', passed;
end;
$t$;
