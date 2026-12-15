-- Taventra Hub · Housekeeping v0 finish tests (15/12/2026): the occupancy and lost-property
-- disposal permissions (O1–O3).
-- Plan: docs/superpowers/plans/2026-12-15-housekeeping-v0-finish.md.
-- Self-rolling-back. success → "HOUSEKEEPING OPS TESTS PASSED (3/3)". Development database only.
do $t$
declare
  -- uo: owner; ur: front desk with a custom role (view + occupancy only); uv: custom role with
  -- view only; ub: owner of another business
  uo uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; hk uuid; rt uuid; r101 uuid; r_b uuid;
  role_r uuid; role_v uuid; mr uuid; mv uuid;
  n int; ok boolean; npass int := 0; s text;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_r text := json_build_object('sub', ur, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_v text := json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'hko-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ur, uv, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('HKO Org A', 'hko-a-' || sfx, '{hotel}', 'Inn A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('HKO Org B', 'hko-b-' || sfx, '{hotel}', 'Inn B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', key, 'manual' from public.modules, unnest(array[org_a, org_b]) o where status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'housekeeping' from unnest(array[org_a, org_b]) o on conflict do nothing;

  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Housekeeping', 'housekeeping') returning id into hk;
  insert into public.roles (organisation_id, key, name) values (org_a, 'front_desk_' || sfx, 'Front desk')
  returning id into role_r;
  insert into public.roles (organisation_id, key, name) values (org_a, 'viewer_' || sfx, 'Room viewer')
  returning id into role_v;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, role_r, 'housekeeping.view'), (org_a, role_v, 'housekeeping.view');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, ur, role_r) returning id into mr;
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, uv, role_v) returning id into mv;
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  values (org_a, mr, loc), (org_a, mv, loc);

  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  rt := public.hk_save_room_type(org_a, null, loc, 'Double', null, null, 30);
  r101 := public.hk_save_room(org_a, null, loc, rt, '101', 'First', 'East', hk);
  reset role;

  -- O1 The two keys exist in the Housekeeping module and the templates hold them as agreed
  select count(*) into n from public.permissions
  where module_key = 'housekeeping' and key in ('housekeeping.occupancy', 'housekeeping.lost_dispose');
  if n <> 2 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O1 permissions (%)', n; end if;
  select string_agg(t.key || ':' || p.k, ',') into s
  from public.role_templates t
  cross join (values ('housekeeping.occupancy'), ('housekeeping.lost_dispose')) p(k)
  where (exists (select 1 from public.role_template_permissions x where x.role_key = t.key and x.permission_key = p.k))
     <> (case p.k
           when 'housekeeping.occupancy' then t.key in ('owner', 'admin', 'general_manager', 'manager', 'duty_manager')
           else t.key in ('owner', 'admin', 'general_manager') end
         or exists (select 1 from public.role_template_permissions x
                    where x.role_key = t.key and x.permission_key = 'housekeeping.manage'));
  if s is not null then raise exception 'HOUSEKEEPING OPS TEST FAILED: O1 template grants wrong: %', s; end if;
  if exists (select 1 from public.role_template_permissions
             where role_key = 'team_member' and permission_key in ('housekeeping.occupancy', 'housekeeping.lost_dispose')) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O1 team members hold a new key';
  end if;
  npass := npass + 1;

  -- O2 A custom role with view + occupancy sets occupancy (occupancy_by_view off); view alone cannot
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  values (org_a, role_r, 'housekeeping.occupancy');
  perform set_config('request.jwt.claims', c_r, true);
  set local role authenticated;
  perform public.hk_set_occupancy(org_a, r101, 'arriving');
  reset role;
  if (select occupancy from public.hk_room_status where room_id = r101) <> 'arriving' then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O2 occupancy holder could not set arriving';
  end if;
  perform set_config('request.jwt.claims', c_v, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_occupancy(org_a, r101, 'occupied');
  exception when insufficient_privilege then ok := sqlerrm = 'You cannot change who is in this room.'; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O2 view-only changed occupancy'; end if;
  npass := npass + 1;

  -- O3 Existing businesses' system roles were backfilled; another business cannot use them on org A
  select count(*) into n from public.roles r
  where r.organisation_id = org_a and r.is_system and r.key in ('owner', 'admin', 'general_manager')
    and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'housekeeping.lost_dispose')
    and exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'housekeeping.occupancy');
  if n <> 3 then raise exception 'HOUSEKEEPING OPS TEST FAILED: O3 system roles hold % of 3', n; end if;
  if exists (select 1 from public.roles r
             join public.role_template_permissions rtp on rtp.role_key = r.key
             where r.is_system and rtp.permission_key in ('housekeeping.occupancy', 'housekeeping.lost_dispose')
               and not exists (select 1 from public.role_permissions rp
                               where rp.role_id = r.id and rp.permission_key = rtp.permission_key)) then
    raise exception 'HOUSEKEEPING OPS TEST FAILED: O3 a system role is missing a template key';
  end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.hk_set_occupancy(org_a, r101, 'occupied');
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'HOUSEKEEPING OPS TEST FAILED: O3 another business changed occupancy'; end if;
  npass := npass + 1;

  raise exception 'HOUSEKEEPING OPS TESTS PASSED (%/3)', npass;
end;
$t$;
