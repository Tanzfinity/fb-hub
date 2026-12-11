-- Taventra Hub · Regulatory Intelligence tests (R1)
-- Self-rolling-back. success → "REGULATORY TESTS PASSED (n/n)". Development database only.
-- Org A: owner A, M (manager), T (team member). Org B: owner B.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); ut uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ma uuid; mm uuid; mt uuid; mb uuid;
  v text; n int; ok boolean; passed int := 0;
  c_a text := json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_t text := json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'reg-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[ua, um, ut, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('REG Org A', 'reg-a-' || sfx, '{restaurant}', 'Site A');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('REG Org B', 'reg-b-' || sfx, '{restaurant}', 'Site B');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from public.modules m cross join unnest(array[org_a, org_b]) o
  where m.status = 'available';
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (um, 'manager'), (ut, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ma from public.memberships where organisation_id = org_a and user_id = ua;
  select id into mm from public.memberships where organisation_id = org_a and user_id = um;
  select id into mt from public.memberships where organisation_id = org_a and user_id = ut;
  select id into mb from public.memberships where organisation_id = org_b and user_id = ub;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  values (org_a, mm, loc, null), (org_a, mt, loc, null);

  -- G1 The module exists and is available
  select count(*) into n from public.modules where key = 'regulatory_intelligence' and status = 'available'
    and not department_scoped;
  if n <> 1 then raise exception 'REGULATORY TEST FAILED: G1 module row'; end if;
  passed := passed + 1;

  -- G2 Permission keys and default holders
  select count(*) into n from public.permissions
  where module_key = 'regulatory_intelligence'
    and key in ('regulatory.view', 'regulatory.assess', 'regulatory.licences');
  if n <> 3 then raise exception 'REGULATORY TEST FAILED: G2 permission keys (%)', n; end if;
  select count(*) into n from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'owner' and rp.permission_key like 'regulatory.%';
  if n <> 3 then raise exception 'REGULATORY TEST FAILED: G2 owner has % of 3', n; end if;
  select string_agg(rp.permission_key, ',' order by rp.permission_key) into v
  from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'manager' and rp.permission_key like 'regulatory.%';
  if v is distinct from 'regulatory.view' then raise exception 'REGULATORY TEST FAILED: G2 manager has %', v; end if;
  select count(*) into n from public.role_permissions rp join public.roles r on r.id = rp.role_id
  where r.organisation_id = org_a and r.key = 'team_member' and rp.permission_key like 'regulatory.%';
  if n <> 0 then raise exception 'REGULATORY TEST FAILED: G2 team member has %', n; end if;
  select count(*) into n from public.role_template_permissions
  where permission_key = 'regulatory.assess' and role_key in ('owner', 'admin', 'general_manager');
  if n <> 3 or exists (select 1 from public.role_template_permissions where permission_key in ('regulatory.assess', 'regulatory.licences')
                        and role_key not in ('owner', 'admin', 'general_manager')) then
    raise exception 'REGULATORY TEST FAILED: G2 assess/licences template holders';
  end if;
  passed := passed + 1;

  -- G3 Property nation: allowed values, null by default
  select nation into v from public.locations where id = loc;
  if v is not null then raise exception 'REGULATORY TEST FAILED: G3 nation not null by default'; end if;
  update public.locations set nation = 'scotland' where id = loc;
  ok := false;
  begin
    update public.locations set nation = 'france' where id = loc;
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'REGULATORY TEST FAILED: G3 france accepted'; end if;
  passed := passed + 1;

  -- G4 Only locations.manage can set the nation; another business cannot
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  update public.locations set nation = 'wales' where id = loc;
  reset role;
  select nation into v from public.locations where id = loc;
  if v <> 'scotland' then raise exception 'REGULATORY TEST FAILED: G4 manager changed nation'; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  update public.locations set nation = 'wales' where id = loc;
  reset role;
  select nation into v from public.locations where id = loc;
  if v <> 'scotland' then raise exception 'REGULATORY TEST FAILED: G4 other business changed nation'; end if;
  perform set_config('request.jwt.claims', c_a, true);
  set local role authenticated;
  update public.locations set nation = 'wales' where id = loc;
  reset role;
  select nation into v from public.locations where id = loc;
  if v <> 'wales' then raise exception 'REGULATORY TEST FAILED: G4 owner could not set nation'; end if;
  passed := passed + 1;

  raise exception 'REGULATORY TESTS PASSED (%/%)', passed, passed;
end
$t$;
