-- Taventra Hub · A manager limited to one property and the departments of another (code audit M3).
-- Self-rolling-back. success → "DEPARTMENT PROPERTY SCOPE TESTS PASSED (5/5)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  org uuid; loc uuid; loc2 uuid; d1 uuid; d2 uuid; d0 uuid; rl uuid; v text; passed int := 0;
  k constant text := 'DEPARTMENT PROPERTY SCOPE TEST FAILED: ';
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text) returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal1')::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate;
      end;
    end $b$ $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'dp-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uo, um, u2]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  org := pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, ''{hotel}'', ''Hotel A'')', 'DP A', 'dp-a-' || sfx))::uuid;
  select id into loc from public.locations where organisation_id = org;
  insert into public.locations (organisation_id, name) values (org, 'Inn A') returning id into loc2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Kitchen', 'kitchen') returning id into d1;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc2, 'Inn kitchen', 'kitchen') returning id into d2;
  insert into public.departments (organisation_id, location_id, name, kind) values (org, null, 'Head office', 'other') returning id into d0;
  -- A role of the business's own that may change modules and manage actions, for one property.
  insert into public.roles (organisation_id, key, name) values (org, 'site_' || sfx, 'Site manager') returning id into rl;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org, rl, 'modules.manage'), (org, rl, 'actions.manage');
  insert into public.memberships (organisation_id, user_id, role_id) values (org, um, rl), (org, u2, rl);
  insert into public.employee_assignments (organisation_id, membership_id, location_id)
  select org, m.id, case when m.user_id = um then loc else loc2 end from public.memberships m where m.organisation_id = org and m.user_id in (um, u2);

  -- P1 Their own property's department: yes
  v := pg_temp.as_user(um, format('select public.set_department_modules(%L, %L, ''{food_safety}'')', org, d1));
  if v <> '' or (select count(*) from public.department_modules where department_id = d1) <> 1 then raise exception '%P1 %', k, v; end if;
  passed := passed + 1;
  -- P2 Another property's, and one of no property: no
  if pg_temp.as_user(um, format('select public.set_department_modules(%L, %L, ''{food_safety}'')', org, d2)) <> 'ERR:42501'
     or pg_temp.as_user(um, format('select public.set_department_modules(%L, %L, ''{food_safety}'')', org, d0)) <> 'ERR:42501' then
    raise exception '%P2 changed a department elsewhere', k; end if;
  passed := passed + 1;
  -- P3 Several at once: one wrong department and nothing changes
  if pg_temp.as_user(um, format('select public.set_departments_modules(%L, array[%L, %L]::uuid[], ''{}'')', org, d1, d2)) <> 'ERR:42501'
     or (select count(*) from public.department_modules where organisation_id = org) <> 1 then
    raise exception '%P3 a list with another property''s department went through', k; end if;
  passed := passed + 1;
  -- P4 The owner still changes all of them
  if pg_temp.as_user(uo, format('select public.set_departments_modules(%L, array[%L, %L, %L]::uuid[], ''{food_safety}'')', org, d1, d2, d0)) <> '3' then
    raise exception '%P4 the owner was refused', k; end if;
  passed := passed + 1;
  -- P5 Who an action can be given to, at their own property and not at another
  if pg_temp.as_user(um, format('select count(*) from public.action_assignees(%L, %L)', org, loc)) <> '2'
     or pg_temp.as_user(um, format('select count(*) from public.action_assignees(%L, %L)', org, loc2)) <> '0'
     or pg_temp.as_user(uo, format('select count(*) from public.action_assignees(%L, %L)', org, loc2)) <> '2' then
    raise exception '%P5 names at another property', k; end if;
  passed := passed + 1;
  raise exception 'DEPARTMENT PROPERTY SCOPE TESTS PASSED (%/5)', passed;
end;
$t$;
