-- Taventra Hub · Module plans: the smaller review findings.
--   M1 An Action Centre item given to someone who cannot open its module sends no notification.
--   M2 Only people who manage modules see the business's plan and granted modules.
--   M3 Plans (names and module lists) are readable by platform admins only.
--   M4 A placement at an archived property no longer limits a person's department modules.
--   M5 A grant dated to start later is switched on once it starts.
--   M6 Saving modules for several departments at once is all or nothing.
-- Self-rolling-back. success → "MODULE PLANS MINORS TESTS PASSED (6/6)". Development database only.
do $t$
declare
  uadm uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_x uuid; loc uuid; dept uuid; dept2 uuid; dept_x uuid; mem uuid; v_slug text;
  n int; ok boolean; r jsonb; failed text := '';
  c_adm text := json_build_object('sub', uadm, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mpm-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uadm, uo, us, ux]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into private.platform_admins (user_id) values (uadm);
  insert into public.plans (key, name, module_keys) values ('mpm_' || sfx, 'MPM plan', '{food_safety,stock}');

  v_slug := 'mpm-' || sfx;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org from public.create_organisation('MPM Org', v_slug, '{restaurant}', 'Site');
  reset role;
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  select id into org_x from public.create_organisation('MPM Other', 'mpm-x-' || sfx, '{restaurant}', 'Other site');
  reset role;
  perform set_config('request.jwt.claims', '', true);

  -- Fixture: the plan (food safety, stock), both switched on; a Kitchen limited to Food Safety;
  -- a department manager placed only in the Kitchen.
  insert into public.subscription_entitlements (organisation_id, kind, package_key, source)
  values (org, 'package', 'mpm_' || sfx, 'manual');
  insert into public.organisation_modules (organisation_id, module_key)
  values (org, 'food_safety'), (org, 'stock') on conflict do nothing;
  select id into loc from public.locations where organisation_id = org limit 1;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Kitchen') returning id into dept;
  insert into public.departments (organisation_id, location_id, name) values (org, loc, 'Bar') returning id into dept2;
  insert into public.departments (organisation_id, location_id, name)
  select org_x, l.id, 'Kitchen' from public.locations l where l.organisation_id = org_x limit 1
  returning id into dept_x;
  insert into public.department_modules (organisation_id, department_id, module_key) values (org, dept, 'food_safety');
  insert into public.memberships (organisation_id, user_id, role_id)
  -- a manager role limited to their departments (can be given Action Centre items)
  select org, us, r.id from public.roles r where r.organisation_id = org
    and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'actions.manage')
    and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id
                    and rp.permission_key in ('locations.access_all', 'departments.access_all', 'modules.manage'))
  order by r.key limit 1
  returning id into mem;
  if mem is null then raise exception 'MODULE PLANS MINORS TEST FAILED: no department-limited manager role'; end if;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org, mem, loc, dept);

  -- M1 Stock item given to the Kitchen manager: no notification; a food safety item: one
  begin
    insert into public.action_item_states (organisation_id, kind, ref_id, title, owner_id)
    values (org, 'stock_low', gen_random_uuid(), 'Low stock', us),
           (org, 'temperature_missing', gen_random_uuid(), 'Fridge reading', us);
    select count(*) into n from public.notifications where recipient_id = us and kind = 'action.assigned';
    if n <> 1 then failed := failed || ' M1(' || n || ')'; end if;
  exception when others then failed := failed || ' M1[' || sqlerrm || ']';
  end;

  -- M2 The Kitchen manager's workspace has no plan or granted list; the owner's has both
  begin
    perform set_config('request.jwt.claims', c_s, true);
    set local role authenticated;
    r := public.workspace_context(v_slug);
    reset role;
    ok := r -> 'plan' = 'null'::jsonb or r -> 'plan' is null;
    ok := ok and coalesce(jsonb_array_length(r -> 'granted_modules'), 0) = 0;
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    r := public.workspace_context(v_slug);
    reset role;
    ok := ok and r -> 'plan' ->> 'name' = 'MPM plan' and jsonb_array_length(r -> 'granted_modules') = 2;
    if not ok then failed := failed || ' M2'; end if;
  exception when others then reset role; failed := failed || ' M2[' || sqlerrm || ']';
  end;

  -- M3 The owner cannot read plans; the platform admin can
  begin
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    select count(*) into n from public.plans;
    reset role;
    perform set_config('request.jwt.claims', c_adm, true);
    set local role authenticated;
    ok := n = 0 and exists (select 1 from public.plans where key = 'mpm_' || sfx);
    reset role;
    if not ok then failed := failed || ' M3(' || n || ')'; end if;
  exception when others then reset role; failed := failed || ' M3[' || sqlerrm || ']';
  end;

  -- M4 Archiving the property drops the Kitchen limit for the Kitchen manager
  begin
    ok := not private.person_module_ok(org, us, 'stock');
    update public.locations set archived_at = now() where id = loc;
    ok := ok and private.person_module_ok(org, us, 'stock');
    update public.locations set archived_at = null where id = loc;
    if not ok then failed := failed || ' M4'; end if;
  exception when others then failed := failed || ' M4[' || sqlerrm || ']';
  end;

  -- M5 A grant that starts later is switched on by the sweep once it has started
  begin
    insert into public.subscription_entitlements (organisation_id, kind, module_key, source, valid_from)
    values (org, 'module', 'events', 'manual', now() + interval '1 day');
    perform private.switch_on_started_grants();
    ok := not private.module_enabled(org, 'events');
    update public.subscription_entitlements set valid_from = now() - interval '1 minute'
    where organisation_id = org and module_key = 'events';
    perform private.switch_on_started_grants();
    ok := ok and private.module_enabled(org, 'events');
    if not ok then failed := failed || ' M5'; end if;
  exception when others then failed := failed || ' M5[' || sqlerrm || ']';
  end;

  -- M6 Saving for two departments where one belongs to another business changes neither
  begin
    perform set_config('request.jwt.claims', c_o, true);
    set local role authenticated;
    ok := false;
    begin
      perform public.set_departments_modules(org, array[dept2, dept_x], array['stock']);
    exception when insufficient_privilege then ok := true;
    end;
    perform public.set_departments_modules(org, array[dept, dept2], array['stock']);
    reset role;
    ok := ok and (select array_agg(module_key) from public.department_modules where department_id = dept2) = array['stock']
         and (select array_agg(module_key) from public.department_modules where department_id = dept) = array['stock'];
    if not ok then failed := failed || ' M6'; end if;
  exception when others then reset role; failed := failed || ' M6[' || sqlerrm || ']';
  end;

  if failed <> '' then
    raise exception 'MODULE PLANS MINORS TEST FAILED:%', failed;
  end if;
  raise exception 'MODULE PLANS MINORS TESTS PASSED (6/6)';
end;
$t$;
