-- Taventra Hub · access-rule helpers with saved plans (09/12/2026).
-- The eight set-based helpers behind the access rules (private.rls_member_orgs,
-- rls_my_memberships, rls_permission_orgs, rls_all_department_orgs, rls_assigned_locations,
-- rls_department_assignments, rls_manageable_members, rls_viewable_members) run as PL/pgSQL so
-- each connection keeps their plans. They must give exactly the rows of their earlier SQL
-- definitions (recreated below as temporary copies, word for word) for an owner, a department
-- manager, a supervisor in another department, a team member, a member at a second property,
-- the owner of another business and someone with no membership, for every permission key; also
-- after a business is suspended. Self-rolling-back.
-- success → "RLS HELPERS TESTS PASSED (6/6)". Development database only.
do $t$
declare
  ua uuid := gen_random_uuid(); um uuid := gen_random_uuid(); usup uuid := gen_random_uuid();
  us uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; d_kitchen uuid; d_bar uuid;
  passed int := 0; u uuid; p text; n int; diffs int;
  users uuid[];
  perms text[] := array(select key from public.permissions order by key);
  helpers text[] := array['rls_member_orgs', 'rls_my_memberships', 'rls_permission_orgs',
                          'rls_all_department_orgs', 'rls_assigned_locations',
                          'rls_department_assignments', 'rls_manageable_members',
                          'rls_viewable_members'];
begin
  users := array[ua, um, usup, us, u2, ub, ux];

  -- H1 All eight are PL/pgSQL, SECURITY DEFINER, STABLE, with an empty search_path
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  join pg_language l on l.oid = p.prolang
  where s.nspname = 'private' and p.proname = any (helpers)
    and l.lanname = 'plpgsql' and p.prosecdef and p.provolatile = 's'
    and p.proconfig @> array['search_path=""'];
  if n <> 8 then
    raise exception 'RLS HELPERS TEST FAILED: H1 % of 8 helpers are PL/pgSQL definer stable with search_path ''''', n;
  end if;
  passed := passed + 1;

  -- H2 Signed-in users can run them; anonymous visitors cannot
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'private' and p.proname = any (helpers)
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
    and not has_function_privilege('public', p.oid, 'execute');
  if n <> 8 then
    raise exception 'RLS HELPERS TEST FAILED: H2 % of 8 helpers have the right grants', n;
  end if;
  passed := passed + 1;

  -- The earlier SQL definitions, word for word, as temporary copies calling each other.
  create function pg_temp.o_rls_member_orgs() returns setof uuid language sql stable security definer set search_path = '' as $f$
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
  $f$;
  create function pg_temp.o_rls_my_memberships() returns table (organisation_id uuid, membership_id uuid) language sql stable security definer set search_path = '' as $f$
  select m.organisation_id, m.id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null;
  $f$;
  create function pg_temp.o_rls_permission_orgs(p_perm text) returns setof uuid language sql stable security definer set search_path = '' as $f$
  select m.organisation_id
  from public.memberships m
  join public.organisations o on o.id = m.organisation_id
  join public.role_permissions rp on rp.role_id = m.role_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and o.archived_at is null and o.suspended_at is null
    and rp.permission_key = p_perm;
  $f$;
  create function pg_temp.o_rls_all_department_orgs() returns setof uuid language sql stable security definer set search_path = '' as $f$
  select m.organisation_id
  from public.memberships m
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and exists (select 1 from public.role_permissions rp where rp.role_id = m.role_id
                and rp.permission_key in ('locations.access_all', 'departments.access_all'));
  $f$;
  create function pg_temp.o_rls_assigned_locations() returns table (organisation_id uuid, location_id uuid) language sql stable security definer set search_path = '' as $f$
  select ea.organisation_id, ea.location_id
  from public.employee_assignments ea
  join public.memberships m on m.id = ea.membership_id
  where m.user_id = (select auth.uid()) and m.status = 'active'
    and ea.organisation_id in (select pg_temp.o_rls_member_orgs());
  $f$;
  create function pg_temp.o_rls_department_assignments() returns table (organisation_id uuid, location_id uuid, department_id uuid) language sql stable security definer set search_path = '' as $f$
  select m.organisation_id, ea.location_id, ea.department_id
  from public.memberships m
  join public.employee_assignments ea on ea.membership_id = m.id
  where m.user_id = (select auth.uid()) and m.status = 'active';
  $f$;
  create function pg_temp.o_rls_manageable_members(p_perm text) returns setof uuid language sql stable security definer set search_path = '' as $f$
  select target.id
  from public.memberships target
  where target.organisation_id in (select pg_temp.o_rls_permission_orgs(p_perm))
    and (
      target.organisation_id in (select pg_temp.o_rls_permission_orgs('locations.access_all'))
      or exists (
        select 1
        from public.employee_assignments mine
        join public.memberships me on me.id = mine.membership_id
          and me.user_id = (select auth.uid()) and me.status = 'active'
        join public.employee_assignments theirs on theirs.location_id = mine.location_id
        where theirs.membership_id = target.id
          and (mine.department_id is null
               or theirs.department_id = mine.department_id
               or target.organisation_id in (select pg_temp.o_rls_permission_orgs('departments.access_all')))
      )
    );
  $f$;
  create function pg_temp.o_rls_viewable_members(p_perm text) returns setof uuid language sql stable security definer set search_path = '' as $f$
  select m.id from public.memberships m where m.user_id = (select auth.uid())
  union
  select pg_temp.o_rls_manageable_members(p_perm);
  $f$;

  -- Fixture: business A with two properties and two departments; business B.
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'rlh-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(users) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('RLH Org A', 'rlh-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('RLH Org B', 'rlh-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  select id into loc from public.locations where organisation_id = org_a;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Kitchen', 'kitchen') returning id into d_kitchen;
  insert into public.departments (organisation_id, location_id, name, kind)
  values (org_a, loc, 'Bar', 'bar') returning id into d_bar;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, v.u, r.id
  from (values (um, 'department_manager'), (usup, 'supervisor'), (us, 'team_member'), (u2, 'manager')) v(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = v.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org_a, m.id,
         case when m.user_id = u2 then loc2 else loc end,
         case when m.user_id = usup then d_bar when m.user_id in (um, us) then d_kitchen end
  from public.memberships m where m.organisation_id = org_a and m.user_id in (um, usup, us, u2);

  -- H3 Helpers without arguments: identical rows for every caller
  foreach u in array users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    select count(*) into diffs from (
      (select 'mo', x::text from private.rls_member_orgs() x except all select 'mo', x::text from pg_temp.o_rls_member_orgs() x)
      union all (select 'mo', x::text from pg_temp.o_rls_member_orgs() x except all select 'mo', x::text from private.rls_member_orgs() x)
      union all (select 'mm', x::text from private.rls_my_memberships() x except all select 'mm', x::text from pg_temp.o_rls_my_memberships() x)
      union all (select 'mm', x::text from pg_temp.o_rls_my_memberships() x except all select 'mm', x::text from private.rls_my_memberships() x)
      union all (select 'ad', x::text from private.rls_all_department_orgs() x except all select 'ad', x::text from pg_temp.o_rls_all_department_orgs() x)
      union all (select 'ad', x::text from pg_temp.o_rls_all_department_orgs() x except all select 'ad', x::text from private.rls_all_department_orgs() x)
      union all (select 'al', x::text from private.rls_assigned_locations() x except all select 'al', x::text from pg_temp.o_rls_assigned_locations() x)
      union all (select 'al', x::text from pg_temp.o_rls_assigned_locations() x except all select 'al', x::text from private.rls_assigned_locations() x)
      union all (select 'da', x::text from private.rls_department_assignments() x except all select 'da', x::text from pg_temp.o_rls_department_assignments() x)
      union all (select 'da', x::text from pg_temp.o_rls_department_assignments() x except all select 'da', x::text from private.rls_department_assignments() x)
    ) d;
    if diffs <> 0 then
      raise exception 'RLS HELPERS TEST FAILED: H3 % row differences for caller %', diffs, u;
    end if;
  end loop;
  passed := passed + 1;

  -- H4 Helpers with a permission key: identical rows for every caller and every key
  foreach u in array users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    foreach p in array perms loop
      select count(*) into diffs from (
        (select x from private.rls_permission_orgs(p) x except all select x from pg_temp.o_rls_permission_orgs(p) x)
        union all (select x from pg_temp.o_rls_permission_orgs(p) x except all select x from private.rls_permission_orgs(p) x)
        union all (select x from private.rls_manageable_members(p) x except all select x from pg_temp.o_rls_manageable_members(p) x)
        union all (select x from pg_temp.o_rls_manageable_members(p) x except all select x from private.rls_manageable_members(p) x)
        union all (select x from private.rls_viewable_members(p) x except all select x from pg_temp.o_rls_viewable_members(p) x)
        union all (select x from pg_temp.o_rls_viewable_members(p) x except all select x from private.rls_viewable_members(p) x)
      ) d;
      if diffs <> 0 then
        raise exception 'RLS HELPERS TEST FAILED: H4 % row differences for caller %, key %', diffs, u, p;
      end if;
    end loop;
  end loop;
  passed := passed + 1;

  -- H5 The fixture gives the comparisons something to compare: the department manager manages
  --    only the Kitchen team at Site A, the manager at Site A2 only that property's people
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true);
  select count(*) into n from private.rls_manageable_members('rota.manage') x
  join public.memberships m on m.id = x where m.user_id in (um, us);
  if n <> 2 or exists (select 1 from private.rls_manageable_members('rota.manage') x
                       join public.memberships m on m.id = x where m.user_id in (usup, u2, ua)) then
    raise exception 'RLS HELPERS TEST FAILED: H5 department manager manages the wrong people';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  if exists (select 1 from private.rls_manageable_members('rota.manage') x
             join public.memberships m on m.id = x where m.user_id in (um, usup, us)) then
    raise exception 'RLS HELPERS TEST FAILED: H5 the Site A2 manager manages Site A people';
  end if;
  passed := passed + 1;

  -- H6 A suspended business: still identical, and nothing for its members
  update public.organisations set suspended_at = now() where id = org_a;
  foreach u in array users loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    select count(*) into diffs from (
      (select x::text from private.rls_member_orgs() x except all select x::text from pg_temp.o_rls_member_orgs() x)
      union all (select x::text from pg_temp.o_rls_member_orgs() x except all select x::text from private.rls_member_orgs() x)
      union all (select x::text from private.rls_assigned_locations() x except all select x::text from pg_temp.o_rls_assigned_locations() x)
      union all (select x::text from pg_temp.o_rls_assigned_locations() x except all select x::text from private.rls_assigned_locations() x)
      union all (select x::text from private.rls_manageable_members('rota.manage') x except all select x::text from pg_temp.o_rls_manageable_members('rota.manage') x)
      union all (select x::text from pg_temp.o_rls_manageable_members('rota.manage') x except all select x::text from private.rls_manageable_members('rota.manage') x)
    ) d;
    if diffs <> 0 then
      raise exception 'RLS HELPERS TEST FAILED: H6 % row differences for caller % (suspended)', diffs, u;
    end if;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  if org_a in (select private.rls_member_orgs()) or org_a in (select private.rls_permission_orgs('rota.manage')) then
    raise exception 'RLS HELPERS TEST FAILED: H6 a suspended business is still listed';
  end if;
  passed := passed + 1;

  raise exception 'RLS HELPERS TESTS PASSED (%/6)', passed;
end
$t$;
