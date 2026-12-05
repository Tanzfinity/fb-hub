-- F&B Hub · Platform admin (businesses dashboard) security tests
-- Self-rolling-back. success → "PLATFORM ADMIN TESTS PASSED". Development database only.
do $t$
declare
  uadm uuid := gen_random_uuid(); uown uuid := gen_random_uuid(); ustf uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; g_rota uuid; g_ta uuid; slug text; n int; ok boolean; r jsonb; passed int := 0;
  c_adm text := json_build_object('sub', uadm, 'role', 'authenticated')::text;
  c_own text := json_build_object('sub', uown, 'role', 'authenticated')::text;
  c_stf text := json_build_object('sub', ustf, 'role', 'authenticated')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'pa-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uadm, uown, ustf]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  insert into private.platform_admins (user_id) values (uadm);

  -- Fixture: a business with an owner and a team member (the admin is not a member)
  slug := 'pa-' || sfx;
  perform set_config('request.jwt.claims', c_own, true);
  set local role authenticated;
  select id into org from public.create_organisation('PA Bistro', slug, '{restaurant}', 'Main site');
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, ustf, r.id from public.roles r where r.organisation_id = org and r.key = 'team_member';

  -- P1 Only platform admins can use the admin functions; anonymous visitors cannot call them at all
  perform set_config('request.jwt.claims', c_own, true);
  set local role authenticated;
  ok := false;
  begin perform public.admin_businesses();
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P1 owner listed businesses'; end if;
  ok := false;
  begin perform public.admin_set_suspension(org, true, 'test');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P1 owner suspended a business'; end if;
  reset role;
  set local role anon;
  ok := false;
  begin perform public.admin_overview();
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P1 anon read the overview'; end if;
  reset role;
  passed := passed + 1;

  -- P2 The admin sees metadata and counts, but cannot read the business's own records directly
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  select count(*) into n from public.admin_businesses() b where b.id = org and b.members = 2 and b.properties = 1
    and b.owner_email like 'pa-%';
  if n <> 1 then raise exception 'PLATFORM ADMIN TEST FAILED: P2 business row wrong'; end if;
  r := public.admin_business(org);
  if jsonb_array_length(r -> 'owners') <> 1 or r ->> 'name' <> 'PA Bistro' then
    raise exception 'PLATFORM ADMIN TEST FAILED: P2 detail wrong %', r;
  end if;
  select (select count(*) from public.locations where organisation_id = org)
       + (select count(*) from public.memberships where organisation_id = org) into n;
  if n <> 0 then raise exception 'PLATFORM ADMIN TEST FAILED: P2 admin reads % rows of the business', n; end if;
  passed := passed + 1;

  -- P3 Suspending needs a reason and locks every member out (data, permissions, membership)
  ok := false;
  begin perform public.admin_set_suspension(org, true, '  ');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P3 suspended without a reason'; end if;
  perform public.admin_set_suspension(org, true, 'Unpaid invoice');
  reset role;
  perform set_config('request.jwt.claims', c_stf, true);
  set local role authenticated;
  select (select count(*) from public.organisations where id = org)
       + (select count(*) from public.locations where organisation_id = org) into n;
  if n <> 0 then raise exception 'PLATFORM ADMIN TEST FAILED: P3 member still sees % rows', n; end if;
  if public.workspace_context(slug) is not null then raise exception 'PLATFORM ADMIN TEST FAILED: P3 workspace still opens'; end if;
  r := public.my_suspended_workspace(slug);
  if r ->> 'reason' <> 'Unpaid invoice' then raise exception 'PLATFORM ADMIN TEST FAILED: P3 no suspension notice %', r; end if;
  reset role;
  perform set_config('request.jwt.claims', c_own, true);
  set local role authenticated;
  ok := false;
  begin insert into public.locations (organisation_id, name) values (org, 'Sneaky');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P3 suspended owner added a property'; end if;
  reset role;
  passed := passed + 1;

  -- P4 Reactivating restores access; someone outside the business never sees the notice
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  if public.my_suspended_workspace(slug) is not null then raise exception 'PLATFORM ADMIN TEST FAILED: P4 outsider saw the notice'; end if;
  perform public.admin_set_suspension(org, false, null);
  reset role;
  perform set_config('request.jwt.claims', c_stf, true);
  set local role authenticated;
  if public.workspace_context(slug) is null then raise exception 'PLATFORM ADMIN TEST FAILED: P4 access not restored'; end if;
  reset role;
  passed := passed + 1;

  -- P5 Module grants follow the module rules, ending one switches the module off, and every action is logged
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  ok := false;
  begin perform public.admin_grant_module(org, 'time_attendance', null, null, 'Test');   -- time_attendance depends on rota
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P5 dependency rule ignored'; end if;
  g_rota := public.admin_grant_module(org, 'rota', null, null, 'Test');
  g_ta := public.admin_grant_module(org, 'time_attendance', null, null, 'Test');
  ok := false;
  begin perform public.admin_end_grant(g_rota);   -- time_attendance still depends on rota
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P5 ended a grant another module depends on'; end if;
  reset role;
  if not private.module_enabled(org, 'time_attendance') then raise exception 'PLATFORM ADMIN TEST FAILED: P5 granted module not enabled'; end if;
  perform set_config('request.jwt.claims', c_own, true);
  set local role authenticated;
  ok := false;
  begin perform public.admin_end_grant(g_ta);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P5 owner ended a grant'; end if;
  reset role;
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  perform public.admin_end_grant(g_ta);
  select count(*) into n from public.admin_activity(50) a where a.organisation_name = 'PA Bistro';
  if n <> 5 then raise exception 'PLATFORM ADMIN TEST FAILED: P5 % actions logged (expected 5)', n; end if;
  ok := false;
  begin perform public.admin_set_demo(org, 'extend');
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P5 extended a real business as a demo'; end if;
  reset role;
  if private.module_enabled(org, 'time_attendance') or not private.module_enabled(org, 'rota') then
    raise exception 'PLATFORM ADMIN TEST FAILED: P5 ending the grant did not switch the module off';
  end if;
  passed := passed + 1;

  -- P6 The platform audit log cannot be read or changed directly
  perform set_config('request.jwt.claims', c_adm, true);
  set local role authenticated;
  ok := false;
  begin select count(*) into n from private.platform_audit_log;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'PLATFORM ADMIN TEST FAILED: P6 audit log readable directly'; end if;
  reset role;
  passed := passed + 1;

  raise exception 'PLATFORM ADMIN TESTS PASSED: % of 6 checks (all changes rolled back)', passed;
end $t$;
