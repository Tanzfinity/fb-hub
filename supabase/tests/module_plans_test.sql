-- Taventra Hub · Module plans tests: platform-admin grants (plan bundle + extra modules
-- with contract dates), businesses switching only granted modules, department access
-- for department-scoped modules, the Action Centre and workspace context following the
-- person rule, dependencies, end dates in UK time and isolation between organisations.
-- Self-rolling-back. success → "MODULE PLANS TESTS PASSED (15/15)". Development database only.
do $t$
declare
  -- uadm: platform admin (not a member); uo: owner A; uchef: head chef in Kitchen;
  -- ukb: team member in Kitchen and Bar; uarc: team member whose only department is
  -- archived; umgr: manager (departments.access_all) placed in Kitchen; ux: team member
  -- with no placement-specific rights; ub: owner of business B
  uadm uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); uchef uuid := gen_random_uuid();
  ukb uuid := gen_random_uuid(); uarc uuid := gen_random_uuid(); umgr uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; slug_a text; loc uuid; loc_b uuid; dk uuid; dbar uuid; darc uuid; dk_b uuid;
  m_chef uuid; m_kb uuid; m_arc uuid; m_mgr uuid;
  g_stock uuid; g_stock2 uuid; g_staff uuid; g_events uuid; g_extra uuid;
  n int; n_before int; ok boolean; npass int := 0; ws jsonb; ts timestamptz;
  -- The next 29 June after today: always British Summer Time.
  summer date := make_date(extract(year from current_date + 186)::int, 6, 29);
  c_adm text := json_build_object('sub', uadm, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_chef text := json_build_object('sub', uchef, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_kb text := json_build_object('sub', ukb, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_arc text := json_build_object('sub', uarc, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_mgr text := json_build_object('sub', umgr, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_x text := json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'mp-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uadm, uo, uchef, ukb, uarc, umgr, ux, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into private.platform_admins (user_id) values (uadm);

  slug_a := 'mp-a-' || sfx;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('MP Org A', slug_a, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('MP Org B', 'mp-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  -- Start both businesses with nothing switched on and nothing granted
  delete from public.organisation_modules where organisation_id in (org_a, org_b);
  delete from public.subscription_entitlements where organisation_id in (org_a, org_b);

  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Kitchen', 'kitchen') returning id into dk;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Bar', 'bar') returning id into dbar;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_a, loc, 'Old pastry', 'kitchen') returning id into darc;
  insert into public.departments (organisation_id, location_id, name, kind) values (org_b, loc_b, 'Kitchen', 'kitchen') returning id into dk_b;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (uchef, 'head_chef'), (ukb, 'team_member'), (uarc, 'team_member'), (umgr, 'manager'), (ux, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into m_chef from public.memberships where organisation_id = org_a and user_id = uchef;
  select id into m_kb from public.memberships where organisation_id = org_a and user_id = ukb;
  select id into m_arc from public.memberships where organisation_id = org_a and user_id = uarc;
  select id into m_mgr from public.memberships where organisation_id = org_a and user_id = umgr;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, m_chef, loc, dk), (org_a, m_kb, loc, dk), (org_a, m_kb, loc, dbar),
         (org_a, m_arc, loc, darc), (org_a, m_mgr, loc, dk),
         (org_a, (select id from public.memberships where organisation_id = org_a and user_id = ux), loc, dbar);
  update public.departments set archived_at = now() where id = darc;
  insert into public.st_items (organisation_id, location_id, name, on_hand, reorder_level)
  values (org_a, loc, 'Oat milk', 0, 5), (org_a, loc, 'Coffee beans', 1, 3);
  insert into public.st_items (organisation_id, location_id, name, on_hand, reorder_level)
  values (org_b, loc_b, 'B milk', 0, 5);
  insert into public.shifts (organisation_id, location_id, department_id, membership_id, starts_at, ends_at, status, published_at)
  values (org_a, loc, dk, m_chef, now() + interval '1 day', now() + interval '1 day 8 hours', 'published', now());

  -- M1 Anonymous visitors get nothing
  set local role anon;
  ok := false;
  begin perform 1 from public.plans limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M1 anon read plans'; end if;
  ok := false;
  begin perform 1 from public.department_modules limit 1; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M1 anon read department_modules'; end if;
  ok := false;
  begin perform public.admin_grant_module(org_a, 'stock', current_date, null, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M1 anon granted a module'; end if;
  ok := false;
  begin perform public.set_department_modules(org_a, dk, '{food_safety}');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M1 anon set department modules'; end if;
  reset role;
  npass := npass + 1;

  -- M2 A business cannot grant itself anything
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org_a, 'module', 'stock', 'manual');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M2 owner inserted an entitlement'; end if;
  ok := false;
  begin update public.plans set module_keys = '{stock}' where key = 'base';
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M2 owner edited a plan'; end if;
  ok := false;
  begin perform public.admin_grant_module(org_a, 'stock', current_date, null, null);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M2 owner called admin_grant_module'; end if;
  ok := false;
  begin perform public.admin_save_plan('base', 'Base plan', '{stock}');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M2 owner saved a plan'; end if;
  reset role;
  npass := npass + 1;

  -- M3 An ungranted module cannot be switched on
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin insert into public.organisation_modules (organisation_id, module_key) values (org_a, 'stock');
  exception when others then ok := sqlerrm = 'This module is not in your plan.'; end;
  reset role;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M3 ungranted module switched on'; end if;
  npass := npass + 1;

  -- M4 Granting switches the module on and opens the data, for that business only
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  g_stock := public.admin_grant_module(org_a, 'stock', current_date, null, 'Contract MP-1');
  perform public.admin_grant_module(org_a, 'rota', current_date, null, null);
  perform public.admin_grant_module(org_a, 'food_safety', current_date, null, null);
  reset role;
  if not exists (select 1 from public.organisation_modules where organisation_id = org_a and module_key = 'stock' and disabled_at is null) then
    raise exception 'MODULE PLANS TEST FAILED: M4 grant did not switch the module on';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 2 then raise exception 'MODULE PLANS TEST FAILED: M4 owner sees % items, expected 2', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id in (org_a, org_b);
  if n <> 0 then raise exception 'MODULE PLANS TEST FAILED: M4 business B sees % items', n; end if;
  reset role;
  npass := npass + 1;

  -- M5 A business's own "off" survives the grant ending and being granted again
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'stock';
  reset role;
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_end_grant(g_stock);
  g_stock2 := public.admin_grant_module(org_a, 'stock', current_date, null, null);
  reset role;
  if not exists (select 1 from public.organisation_modules where organisation_id = org_a and module_key = 'stock' and disabled_at is not null) then
    raise exception 'MODULE PLANS TEST FAILED: M5 regrant overrode the business''s choice';
  end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'stock';
  reset role;
  npass := npass + 1;

  -- M6 Ending a grant hides the data but keeps it
  select count(*) into n_before from public.st_items where organisation_id = org_a;
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_end_grant(g_stock2);
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'MODULE PLANS TEST FAILED: M6 owner still sees % items after the grant ended', n; end if;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> n_before then raise exception 'MODULE PLANS TEST FAILED: M6 items were deleted'; end if;
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  g_stock := public.admin_grant_module(org_a, 'stock', current_date, null, null);
  reset role;
  npass := npass + 1;

  -- M7 Kitchen restricted to Food Safety: no stock for the head chef, own shifts still
  -- visible (Rota is not department-scoped), the access-all manager unaffected
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.set_department_modules(org_a, dk, '{food_safety}');
  reset role;
  perform set_config('request.jwt.claims', c_chef, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 0 then raise exception 'MODULE PLANS TEST FAILED: M7 restricted head chef sees % items', n; end if;
  select count(*) into n from public.shifts where organisation_id = org_a and membership_id = m_chef;
  if n <> 1 then raise exception 'MODULE PLANS TEST FAILED: M7 head chef lost their own shift (%)', n; end if;
  reset role;
  perform set_config('request.jwt.claims', c_mgr, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 2 then raise exception 'MODULE PLANS TEST FAILED: M7 access-all manager sees % items', n; end if;
  reset role;
  npass := npass + 1;

  -- M8 Kitchen and Bar (Bar unrestricted): the person gets both departments' modules
  perform set_config('request.jwt.claims', c_kb, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 2 then raise exception 'MODULE PLANS TEST FAILED: M8 Kitchen+Bar member sees % items', n; end if;
  reset role;
  npass := npass + 1;

  -- M9 Only department archived: treated as no department, so everything switched on
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.set_department_modules(org_a, darc, '{food_safety}');
  reset role;
  perform set_config('request.jwt.claims', c_arc, true);
  set local role authenticated;
  select count(*) into n from public.st_items where organisation_id = org_a;
  if n <> 2 then raise exception 'MODULE PLANS TEST FAILED: M9 archived-department member sees % items', n; end if;
  reset role;
  npass := npass + 1;

  -- M10 Action Centre and workspace context follow the person rule
  perform set_config('request.jwt.claims', c_chef, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'stock_low';
  if n <> 0 then raise exception 'MODULE PLANS TEST FAILED: M10 restricted head chef has stock alerts'; end if;
  ws := public.workspace_context(slug_a);
  if ws -> 'modules' ? 'stock' then raise exception 'MODULE PLANS TEST FAILED: M10 person modules include stock'; end if;
  if not (ws -> 'org_modules' ? 'stock') then raise exception 'MODULE PLANS TEST FAILED: M10 org_modules lacks stock'; end if;
  if not (ws -> 'modules' ? 'rota') then raise exception 'MODULE PLANS TEST FAILED: M10 person modules lack rota'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_mgr, true);
  set local role authenticated;
  select count(*) into n from public.action_items(org_a) where kind = 'stock_low';
  if n = 0 then raise exception 'MODULE PLANS TEST FAILED: M10 manager has no stock alert (test not sensitive)'; end if;
  reset role;
  npass := npass + 1;

  -- M11 In the plan and also an extra: either one keeps access
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_save_plan('base', 'Base plan', '{events}');
  perform public.admin_grant_plan(org_a, 'base', current_date, null, null);
  g_extra := public.admin_grant_module(org_a, 'events', current_date, null, null);
  perform public.admin_save_plan('base', 'Base plan', '{}');
  reset role;
  if not private.module_enabled(org_a, 'events') then
    raise exception 'MODULE PLANS TEST FAILED: M11 extra grant lost when the plan changed';
  end if;
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_end_grant(g_extra);
  reset role;
  if private.module_enabled(org_a, 'events') then
    raise exception 'MODULE PLANS TEST FAILED: M11 events still enabled with no grant';
  end if;
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_save_plan('base', 'Base plan', '{events}');
  reset role;
  if not private.module_enabled(org_a, 'events') then
    raise exception 'MODULE PLANS TEST FAILED: M11 plan grant did not give events';
  end if;
  npass := npass + 1;

  -- M12 Dependencies: HR & Pay needs Staff granted, and Staff cannot end under it
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  ok := false;
  begin perform public.admin_grant_module(org_a, 'hr_pay', current_date, null, null);
  exception when others then ok := sqlerrm like 'Grant % first.'; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M12 hr_pay granted without staff'; end if;
  g_staff := public.admin_grant_module(org_a, 'staff', current_date, null, null);
  perform public.admin_grant_module(org_a, 'hr_pay', current_date, null, null);
  ok := false;
  begin perform public.admin_end_grant(g_staff);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M12 staff grant ended under hr_pay'; end if;
  reset role;
  npass := npass + 1;

  -- M13 An end date includes the whole day, UK time (29 June is BST)
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  g_events := public.admin_grant_module(org_a, 'maintenance', current_date, summer, null);
  reset role;
  select valid_to into ts from public.subscription_entitlements where id = g_events;
  if ts <> (summer + time '23:00') at time zone 'UTC' then
    raise exception 'MODULE PLANS TEST FAILED: M13 valid_to is %', ts;
  end if;
  npass := npass + 1;

  -- M14 An expired grant drops the business from the module's RLS set
  update public.subscription_entitlements set valid_from = now() - interval '2 days', valid_to = now() - interval '1 day'
  where id = g_events;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  if org_a in (select private.rls_module_orgs('maintenance')) then
    raise exception 'MODULE PLANS TEST FAILED: M14 expired grant still opens maintenance';
  end if;
  reset role;
  npass := npass + 1;

  -- M15 Only modules.manage, and only for the business's own departments
  perform set_config('request.jwt.claims', c_x, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_department_modules(org_a, dbar, '{food_safety}');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M15 team member set department modules'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.set_department_modules(org_a, dk_b, '{food_safety}');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'MODULE PLANS TEST FAILED: M15 owner set another business''s department'; end if;
  reset role;
  npass := npass + 1;

  raise exception 'MODULE PLANS TESTS PASSED (%/15)', npass;
end;
$t$;
