-- Taventra Hub · Action Centre speed: permissions and modules worked out once (09/12/2026).
-- private.my_permission_keys(org) and private.my_modules(org, modules) must give exactly the
-- answers of the helpers they stand for (private.has_permission and private.module_member) for
-- an owner, a department manager, team members in departments with and without a module list, a
-- member of another business and someone with no membership; with a module switched off, a
-- module not granted and a suspended business. action_items_for must no longer call the
-- per-key helpers. Self-rolling-back. success → "ACTION CENTRE SPEED TESTS PASSED (8/8)".
-- Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  uf uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; d_kitchen uuid; d_bar uuid;
  passed int := 0; c text; got text[]; want text[]; n int;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated')::text;
  c_f text := json_build_object('sub', uf, 'role', 'authenticated')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated')::text;
  all_perms text[] := array(select key from public.permissions order by key);
  all_mods text[] := array(select key from public.modules order by key);
  callers text[];
begin
  callers := array[c_a, c_m, c_s, c_f, c_b, c_x];
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'acs-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, us, uf, ub, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('ACS Org A', 'acs-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('ACS Org B', 'acs-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  -- Module plans: grant every available module and switch them on (fixture only)
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules cross join unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, m.key from public.modules m cross join unnest(array[org_a, org_b]) o where m.status = 'available'
  on conflict do nothing;
  -- Kitchen has no module list (every module); Bar may use only audits
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into d_kitchen;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Bar', 'bar') returning id into d_bar;
  insert into public.department_modules (organisation_id, department_id, module_key) values (org_a, d_bar, 'audits');
  -- um: department manager (Kitchen); us: team member (Kitchen); uf: team member (Bar)
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, um, r.id from public.roles r where r.organisation_id = org_a and r.key = 'department_manager';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, uf, r.id from public.roles r where r.organisation_id = org_a and r.key = 'team_member';
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id, loc, case when m.user_id = uf then d_bar else d_kitchen end
  from public.memberships m where m.organisation_id = org_a and m.user_id in (um, us, uf);

  -- T1 Permission keys: exactly the keys private.has_permission() allows, for every caller
  foreach c in array callers loop
    perform set_config('request.jwt.claims', c, true);
    set local role authenticated;
    got := private.my_permission_keys(org_a);
    want := array(select p from unnest(all_perms) p where private.has_permission(org_a, p) order by p);
    reset role;
    if got is distinct from want then
      raise exception 'ACTION CENTRE SPEED TEST FAILED: T1 permissions differ for % (got %, want %)', c, got, want;
    end if;
  end loop;
  passed := passed + 1;

  -- T2 Modules: exactly the modules private.module_member() allows, for every caller (Bar's
  --    member gets audits but not the other department-scoped modules)
  foreach c in array callers loop
    perform set_config('request.jwt.claims', c, true);
    set local role authenticated;
    got := private.my_modules(org_a, all_mods);
    want := array(select m from unnest(all_mods) m where private.module_member(org_a, m) order by m);
    reset role;
    if got is distinct from want then
      raise exception 'ACTION CENTRE SPEED TEST FAILED: T2 modules differ for % (got %, want %)', c, got, want;
    end if;
  end loop;
  perform set_config('request.jwt.claims', c_f, true);
  set local role authenticated;
  got := private.my_modules(org_a, array['audits', 'tasks', 'rota']);
  reset role;
  if got is distinct from array['audits', 'rota'] then
    raise exception 'ACTION CENTRE SPEED TEST FAILED: T2 Bar member modules are %', got;
  end if;
  passed := passed + 1;

  -- T3 A module switched off and a module no longer granted drop out, as module_member says
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'stock';
  delete from public.subscription_entitlements where organisation_id = org_a and module_key = 'maintenance';
  foreach c in array callers loop
    perform set_config('request.jwt.claims', c, true);
    set local role authenticated;
    got := private.my_modules(org_a, all_mods);
    want := array(select m from unnest(all_mods) m where private.module_member(org_a, m) order by m);
    reset role;
    if got is distinct from want or 'stock' = any (got) or 'maintenance' = any (got) then
      raise exception 'ACTION CENTRE SPEED TEST FAILED: T3 modules differ for % (got %, want %)', c, got, want;
    end if;
  end loop;
  passed := passed + 1;

  -- T4 Another business: nothing (no permission keys, no modules)
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  if cardinality(private.my_permission_keys(org_b)) <> 0 or cardinality(private.my_modules(org_b, all_mods)) <> 0 then
    raise exception 'ACTION CENTRE SPEED TEST FAILED: T4 owner of A sees permissions or modules in B';
  end if;
  reset role;
  passed := passed + 1;

  -- T5 A suspended business: nothing, as has_permission and module_member say
  update public.organisations set suspended_at = now() where id = org_a;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  if cardinality(private.my_permission_keys(org_a)) <> 0 or cardinality(private.my_modules(org_a, all_mods)) <> 0
     or private.has_permission(org_a, 'actions.resolve') or private.module_member(org_a, 'rota') then
    raise exception 'ACTION CENTRE SPEED TEST FAILED: T5 suspended business still gives permissions or modules';
  end if;
  reset role;
  update public.organisations set suspended_at = null where id = org_a;
  passed := passed + 1;

  -- T6 Anonymous callers cannot run either helper; signed-in callers can
  if has_function_privilege('anon', 'private.my_permission_keys(uuid)', 'execute')
     or has_function_privilege('anon', 'private.my_modules(uuid, text[])', 'execute')
     or not has_function_privilege('authenticated', 'private.my_permission_keys(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'private.my_modules(uuid, text[])', 'execute') then
    raise exception 'ACTION CENTRE SPEED TEST FAILED: T6 wrong execute grants';
  end if;
  passed := passed + 1;

  -- T7 Both helpers are SECURITY DEFINER with an empty search_path
  select count(*) into n from pg_proc
  where oid in ('private.my_permission_keys(uuid)'::regprocedure, 'private.my_modules(uuid, text[])'::regprocedure)
    and prosecdef and proconfig @> array['search_path=""'];
  if n <> 2 then
    raise exception 'ACTION CENTRE SPEED TEST FAILED: T7 % of 2 helpers are definer with search_path ''''', n;
  end if;
  passed := passed + 1;

  -- T8 action_items_for asks once: no per-key permission or module calls remain, and it is
  --    still SECURITY INVOKER for signed-in callers only
  select count(*) into n from pg_proc
  where oid = 'private.action_items_for(uuid, text[])'::regprocedure
    and prosrc not like '%has_permission(%' and prosrc not like '%module_member(%'
    and prosrc like '%my_permission_keys(%' and prosrc like '%my_modules(%' and not prosecdef;
  if n <> 1 or has_function_privilege('anon', 'private.action_items_for(uuid, text[])', 'execute') then
    raise exception 'ACTION CENTRE SPEED TEST FAILED: T8 action_items_for still calls the per-key helpers';
  end if;
  passed := passed + 1;

  raise exception 'ACTION CENTRE SPEED TESTS PASSED (%/8)', passed;
end
$t$;
