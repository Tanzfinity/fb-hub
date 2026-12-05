-- Taventra Hub · Module checks stay fast and keep the same rules (05/12/2026).
--   S1 The module-check helpers are PL/pgSQL, so their query plans are cached per session
--      (as LANGUAGE sql security definer functions they were re-planned on every call, about 2.5 ms).
--      Five were changed by 20261205170000; org_granted_modules already was PL/pgSQL and is
--      checked so it stays that way (six in all).
--   S2 They stay security definer with an empty search_path.
--   S3 rls_module_orgs(k) and module_member(org, k) agree for every module, for the owner and for
--      a person whose department is limited to some modules.
--   S4 A module granted through a plan, plus one it depends on, is open; one not granted is closed.
--   S5 A department limited to Food Safety closes Stock to the person placed there only.
--   S6 Switching a granted module off closes it.
-- Self-rolling-back. success → "MODULE CHECK SPEED TESTS PASSED (6/6)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; loc uuid; dept uuid; mem uuid; k text;
  n int; ok boolean; failed text := '';
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mcs-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into public.plans (key, name, module_keys) values ('mcs_' || sfx, 'MCS plan', '{food_safety,stock,time_attendance}');

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org from public.create_organisation('MCS Org', 'mcs-' || sfx, '{restaurant}', 'Site');
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- Fixture: a plan with Food Safety, Stock and Time and Attendance (which needs Rota, granted
  -- separately); all switched on; a Kitchen limited to Food Safety; a manager placed only there.
  insert into public.subscription_entitlements (organisation_id, kind, package_key, source)
  values (org, 'package', 'mcs_' || sfx, 'manual');
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org, 'module', 'rota', 'manual');
  insert into public.organisation_modules (organisation_id, module_key)
  values (org, 'rota') on conflict do nothing;
  insert into public.organisation_modules (organisation_id, module_key)
  values (org, 'food_safety'), (org, 'stock'), (org, 'time_attendance') on conflict do nothing;
  -- Events switched on, then its grant ended: the row stays, the grant does not.
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org, 'module', 'events', 'manual');
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'events') on conflict do nothing;
  update public.subscription_entitlements set valid_from = now() - interval '1 day', valid_to = now() - interval '1 second'
  where organisation_id = org and module_key = 'events';
  update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = 'events';
  select id into loc from public.locations where organisation_id = org limit 1;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Kitchen') returning id into dept;
  insert into public.department_modules (organisation_id, department_id, module_key) values (org, dept, 'food_safety');
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, us, r.id from public.roles r where r.organisation_id = org
    and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id
                    and rp.permission_key in ('locations.access_all', 'departments.access_all'))
  order by r.key limit 1
  returning id into mem;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org, mem, loc, dept);

  -- S1 PL/pgSQL
  begin
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang
    where s.nspname = 'private' and l.lanname = 'plpgsql'
      and p.proname in ('rls_module_orgs', 'module_enabled', 'module_member', 'person_module_ok',
                        'org_granted_modules_raw', 'org_granted_modules');
    if n <> 6 then failed := failed || ' S1(' || n || ')'; end if;
  exception when others then failed := failed || ' S1[' || sqlerrm || ']';
  end;

  -- S2 security definer, search_path = ''
  begin
    select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'private' and p.prosecdef and p.proconfig @> array['search_path=""']
      and p.proname in ('rls_module_orgs', 'module_enabled', 'module_member', 'person_module_ok',
                        'org_granted_modules_raw', 'org_granted_modules');
    if n <> 6 then failed := failed || ' S2(' || n || ')'; end if;
  exception when others then failed := failed || ' S2[' || sqlerrm || ']';
  end;

  -- S3 the set-based and per-business checks agree for every module and both people
  begin
    ok := true;
    for k in select key from public.modules loop
      perform set_config('request.jwt.claims', c_o, true);
      ok := ok and (org in (select private.rls_module_orgs(k))) = private.module_member(org, k);
      perform set_config('request.jwt.claims', c_s, true);
      ok := ok and (org in (select private.rls_module_orgs(k))) = private.module_member(org, k);
    end loop;
    perform set_config('request.jwt.claims', '', true);
    if not ok then failed := failed || ' S3'; end if;
  exception when others then failed := failed || ' S3[' || sqlerrm || ']';
  end;

  -- S4 plan modules and their dependency open; a switched-on module not granted stays closed
  begin
    perform set_config('request.jwt.claims', c_o, true);
    ok := private.module_member(org, 'time_attendance') and private.module_member(org, 'rota')
      and private.module_member(org, 'stock') and not private.module_member(org, 'events')
      and not private.module_enabled(org, 'events');
    perform set_config('request.jwt.claims', '', true);
    if not ok then failed := failed || ' S4'; end if;
  exception when others then failed := failed || ' S4[' || sqlerrm || ']';
  end;

  -- S5 the Kitchen person: Food Safety yes, Stock no (department limit); Rota yes (not department-scoped)
  begin
    perform set_config('request.jwt.claims', c_s, true);
    ok := private.module_member(org, 'food_safety') and not private.module_member(org, 'stock')
      and private.module_member(org, 'rota')
      and org not in (select private.rls_module_orgs('stock'))
      and private.person_module_ok(org, us, 'food_safety') and not private.person_module_ok(org, us, 'stock');
    perform set_config('request.jwt.claims', '', true);
    if not ok then failed := failed || ' S5'; end if;
  exception when others then failed := failed || ' S5[' || sqlerrm || ']';
  end;

  -- S6 switched off → closed
  begin
    update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = 'stock';
    perform set_config('request.jwt.claims', c_o, true);
    ok := not private.module_member(org, 'stock') and org not in (select private.rls_module_orgs('stock'));
    perform set_config('request.jwt.claims', '', true);
    if not ok then failed := failed || ' S6'; end if;
  exception when others then failed := failed || ' S6[' || sqlerrm || ']';
  end;

  if failed <> '' then
    raise exception 'MODULE CHECK SPEED TEST FAILED:%', failed;
  end if;
  raise exception 'MODULE CHECK SPEED TESTS PASSED (6/6)';
end
$t$;
