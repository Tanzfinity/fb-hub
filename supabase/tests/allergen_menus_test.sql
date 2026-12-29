-- Taventra Hub · Allergens: staff menus (named lists of dishes that narrow the Allergy check).
-- Tables are read-only to signed-in users; writes go through allergen_menu_save / _archive,
-- which need allergens.manage. Staff in the module can read menus; nobody else can.
-- Self-rolling-back. success → "ALLERGEN MENU TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; kitchen uuid; mk uuid; ms uuid;
  r_pie uuid; r_soup uuid; r_sub uuid; r_old uuid; r_b uuid; menu uuid; menu2 uuid;
  n int; ok boolean; v text; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_k text := json_build_object('sub', uk, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'am-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, uk, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('AM Org B', 'am-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('AM Org A', 'am-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  -- Module plans: grant every available module (fixture only), then switch on allergens
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from public.modules m cross join unnest(array[org_a, org_b]) o
  where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'allergens' from unnest(array[org_a, org_b]) o on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into kitchen;
  -- uk: Head Chef (allergens.manage); us: team member (no allergens.manage)
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (uk, 'head_chef'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mk from public.memberships where organisation_id = org_a and user_id = uk;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mk, loc, kitchen), (org_a, ms, loc, kitchen);

  insert into public.allergen_recipes (organisation_id, name, category) values (org_a, 'Apple pie', 'Desserts') returning id into r_pie;
  insert into public.allergen_recipes (organisation_id, name, category) values (org_a, 'Pea soup', 'Starters') returning id into r_soup;
  insert into public.allergen_recipes (organisation_id, name, is_sub_recipe) values (org_a, 'Shortcrust', true) returning id into r_sub;
  insert into public.allergen_recipes (organisation_id, name, archived_at) values (org_a, 'Old dish', now()) returning id into r_old;
  insert into public.allergen_recipes (organisation_id, name) values (org_b, 'B dish') returning id into r_b;

  -- M1 Privileges: tables read-only to signed-in users with RLS on; nothing for anon
  foreach v in array array['allergen_menus', 'allergen_menu_dishes'] loop
    if not has_table_privilege('authenticated', 'public.' || v, 'select')
       or has_table_privilege('authenticated', 'public.' || v, 'insert')
       or has_table_privilege('authenticated', 'public.' || v, 'update')
       or has_table_privilege('authenticated', 'public.' || v, 'delete')
       or has_table_privilege('anon', 'public.' || v, 'select') then
      raise exception 'ALLERGEN MENU TEST FAILED: M1 table privileges on %', v;
    end if;
    select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public' and c.relname = v and c.relrowsecurity;
    if n <> 1 then raise exception 'ALLERGEN MENU TEST FAILED: M1 RLS off on %', v; end if;
  end loop;
  if has_function_privilege('anon', 'public.allergen_menu_save(uuid, uuid, text, uuid[], jsonb)', 'execute')
     or has_function_privilege('anon', 'public.allergen_menu_archive(uuid, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.allergen_menu_save(uuid, uuid, text, uuid[], jsonb)', 'execute') then
    raise exception 'ALLERGEN MENU TEST FAILED: M1 function privileges';
  end if;
  passed := passed + 1;

  -- M2 A kitchen manager saves a menu with dishes; the name is checked and unique per business
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  menu := public.allergen_menu_save(org_a, null, '  Lunch  ', array[r_pie, r_soup, r_pie]);
  select count(*) into n from public.allergen_menu_dishes where menu_id = menu;
  select name into v from public.allergen_menus where id = menu;
  ok := false;
  begin perform public.allergen_menu_save(org_a, null, 'lunch', array[r_pie]);
  exception when unique_violation or raise_exception then ok := true; end;
  if ok then
    ok := false;
    begin perform public.allergen_menu_save(org_a, null, 'L', array[r_pie]);
    exception when raise_exception or check_violation then ok := true; end;
  end if;
  reset role;
  if n <> 2 or v <> 'Lunch' or not ok then
    raise exception 'ALLERGEN MENU TEST FAILED: M2 save (% dishes, name %, checks %)', n, v, ok;
  end if;
  passed := passed + 1;

  -- M3 Saving again replaces the dish list
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  if public.allergen_menu_save(org_a, menu, 'Lunch menu', array[r_soup],
      jsonb_build_object('name', 'Lunch', 'dishes', jsonb_build_array(r_pie, r_soup))) <> menu then
    reset role; raise exception 'ALLERGEN MENU TEST FAILED: M3 resave returned another id';
  end if;
  select string_agg(recipe_id::text, ',') into v from public.allergen_menu_dishes where menu_id = menu;
  reset role;
  if v is distinct from r_soup::text then raise exception 'ALLERGEN MENU TEST FAILED: M3 dishes not replaced (%)', v; end if;
  passed := passed + 1;

  -- M4 Only live, top-level dishes of the same business can be on a menu
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  foreach v in array array[r_sub::text, r_old::text, r_b::text, gen_random_uuid()::text] loop
    ok := false;
    begin perform public.allergen_menu_save(org_a, menu, 'Lunch menu', array[v::uuid]);
    exception when raise_exception then ok := true; end;
    if not ok then reset role; raise exception 'ALLERGEN MENU TEST FAILED: M4 dish % accepted', v; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- M5 Staff in the module read menus but cannot change them, directly or through the functions
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.allergen_menus where organisation_id = org_a;
  select n + count(*) into n from public.allergen_menu_dishes where organisation_id = org_a;
  ok := false;
  begin perform public.allergen_menu_save(org_a, null, 'Staff menu', array[r_pie]);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin perform public.allergen_menu_archive(org_a, menu);
    exception when insufficient_privilege then ok := true; end;
  end if;
  if ok then
    ok := false;
    begin insert into public.allergen_menus (organisation_id, name) values (org_a, 'Direct');
    exception when insufficient_privilege then ok := true; end;
  end if;
  reset role;
  if n <> 2 or not ok then raise exception 'ALLERGEN MENU TEST FAILED: M5 staff saw % rows or changed a menu', n; end if;
  passed := passed + 1;

  -- M6 Another business sees nothing and cannot save to or archive org A's menus
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.allergen_menus where organisation_id = org_a;
  select n + count(*) into n from public.allergen_menu_dishes where organisation_id = org_a;
  ok := false;
  begin perform public.allergen_menu_save(org_a, menu, 'Hijack', array[r_pie]);
  exception when insufficient_privilege or raise_exception then ok := true; end;
  if ok then
    ok := false;
    begin perform public.allergen_menu_save(org_b, menu, 'Hijack', array[r_b]);
    exception when insufficient_privilege or raise_exception then ok := true; end;
  end if;
  if ok then
    ok := false;
    begin perform public.allergen_menu_archive(org_b, menu);
    exception when insufficient_privilege or raise_exception then ok := true; end;
  end if;
  reset role;
  if n <> 0 or not ok then raise exception 'ALLERGEN MENU TEST FAILED: M6 another business reached org A (% rows)', n; end if;
  if (select name from public.allergen_menus where id = menu) <> 'Lunch menu' then
    raise exception 'ALLERGEN MENU TEST FAILED: M6 menu renamed by another business';
  end if;
  passed := passed + 1;

  -- M7 Archiving hides nothing from reads but frees the name; an archived menu cannot be saved
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  perform public.allergen_menu_archive(org_a, menu);
  menu2 := public.allergen_menu_save(org_a, null, 'Lunch menu', array[r_pie]);
  ok := false;
  begin perform public.allergen_menu_save(org_a, menu, 'Lunch again', array[r_pie]);
  exception when raise_exception then ok := true; end;
  reset role;
  if menu2 = menu or not ok or (select archived_at from public.allergen_menus where id = menu) is null then
    raise exception 'ALLERGEN MENU TEST FAILED: M7 archive';
  end if;
  passed := passed + 1;

  -- M8 With the module switched off, staff see no menus and managers cannot save
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'allergens';
  perform set_config('request.jwt.claims', c_k, true);
  set local role authenticated;
  select count(*) into n from public.allergen_menus where organisation_id = org_a;
  ok := false;
  begin perform public.allergen_menu_save(org_a, null, 'Dinner', array[r_pie]);
  exception when insufficient_privilege or raise_exception then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'ALLERGEN MENU TEST FAILED: M8 module off (% rows)', n; end if;
  passed := passed + 1;

  raise exception 'ALLERGEN MENU TESTS PASSED (%/8)', passed;
end;
$t$;
