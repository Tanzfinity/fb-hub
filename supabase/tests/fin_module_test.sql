-- Taventra Hub · Finance 1/6: the module, its permissions and who may use it.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 1.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE MODULE TESTS PASSED (6/6)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; v text; passed int := 0; fails text[] := '{}';
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
begin
  execute $f$
    create function pg_temp.as_user(p_uid uuid, p_sql text, p_aal text default 'aal2') returns text language plpgsql as $b$
    declare r text;
    begin
      perform set_config('request.jwt.claims',
        json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      begin
        perform set_config('role', 'authenticated', true);
        execute p_sql into r;
        perform set_config('role', 'none', true);
        return coalesce(r, '');
      exception when others then
        perform set_config('role', 'none', true);
        return 'ERR:' || sqlstate || ':' || sqlerrm;
      end;
    end $b$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'fin-' || substr(u::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, ud, ub]) u;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform pg_temp.as_user(uo, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org A', 'fin-a-' || sfx, '{hotel}', 'Site A'));
  perform pg_temp.as_user(ub, format('select id from public.create_organisation(%L, %L, %L, %L)', 'Fin Org B', 'fin-b-' || sfx, '{hotel}', 'Site B'));
  select id into org from public.organisations where slug = 'fin-a-' || sfx;
  select id into org_b from public.organisations where slug = 'fin-b-' || sfx;
  select id into loc from public.locations where organisation_id = org;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org, 'Site Two') returning id into loc2;
  delete from public.departments where organisation_id in (org, org_b);
  insert into public.departments (organisation_id, location_id, name, kind) values (org, loc, 'Fin kitchen', 'kitchen') returning id into d_kt;

  -- People: ug is the general manager of Site A only; ud is a department manager in its kitchen.
  insert into public.memberships (organisation_id, user_id, role_id)
  select org, x.u, r.id from (values (ug, 'general_manager'), (ud, 'department_manager')) x(u, k)
  join public.roles r on r.organisation_id = org and r.key = x.k;
  insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
  select org, m.id, loc, case when m.user_id = ud then d_kt end
  from public.memberships m where m.organisation_id = org and m.user_id in (ug, ud);
  execute $f$
    create function pg_temp.fin_can(p_uid uuid, p_org uuid, p_perm text, p_aal text default 'aal2') returns boolean language plpgsql as $b$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', p_aal)::text, true);
      return private.fin_can(p_org, p_perm);
    end $b$;
    create function pg_temp.fin_places(p_uid uuid, p_org uuid) returns uuid[] language plpgsql as $b$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      return array(select x from private.fin_locations(p_org) x order by x);
    end $b$;
    create function pg_temp.fin_whole(p_uid uuid, p_org uuid) returns boolean language plpgsql as $b$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      return private.fin_whole_business(p_org);
    end $b$ $f$;

  -- M1 the business needs both the grant and the switch, and Finance needs no other module
  v := '';
  if pg_temp.fin_can(uo, org, 'finance.view') then v := v || ' neither;'; end if;
  begin
    insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance');
    v := v || ' switched on without a grant;';
  exception when others then null; end;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org, 'module', 'finance', 'manual'), (org_b, 'module', 'finance', 'manual');
  if pg_temp.fin_can(uo, org, 'finance.view') then v := v || ' grant without switch;'; end if;
  insert into public.organisation_modules (organisation_id, module_key) values (org, 'finance'), (org_b, 'finance');
  if not pg_temp.fin_can(uo, org, 'finance.view') then v := v || ' both refused;'; end if;
  update public.organisation_modules set disabled_at = now() where organisation_id = org and module_key = 'finance';
  if pg_temp.fin_can(uo, org, 'finance.view') then v := v || ' switched off;'; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org and module_key = 'finance';
  delete from public.subscription_entitlements where organisation_id = org and module_key = 'finance';
  if pg_temp.fin_can(uo, org, 'finance.view') then v := v || ' grant ended;'; end if;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source) values (org, 'module', 'finance', 'manual');
  if not exists (select 1 from public.modules where key = 'finance' and category = 'operations' and depends_on = '{}'
                 and not department_scoped and status = 'available') then v := v || ' module row;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M1' || v); end if;

  -- M2 two-step sign-in
  v := '';
  if pg_temp.fin_can(uo, org, 'finance.view', 'aal1') then v := v || ' aal1 allowed;'; end if;
  if not pg_temp.fin_can(uo, org, 'finance.manage', 'aal2') then v := v || ' aal2 refused;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M2' || v); end if;

  -- M3 who has what to start with
  select string_agg(role_key || ':' || p, ' ' order by role_key) into v
  from (select role_key, string_agg(replace(permission_key, 'finance.', ''), ',' order by permission_key) as p
        from public.role_template_permissions where permission_key like 'finance.%' group by role_key) x;
  if v = 'admin:approve_budget,bills,budget,manage,view general_manager:bills,budget,view owner:approve_budget,bills,budget,manage,view'
     and (select count(*) from public.role_permissions rp join public.roles r on r.id = rp.role_id
          where r.organisation_id = org and rp.permission_key like 'finance.%') = 13
  then passed := passed + 1; else fails := fails || ('M3 ' || coalesce(v, 'none')); end if;

  -- M4 properties: the owner has both, the general manager one, a department manager none even with the permission
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r.id, 'finance.view' from public.roles r where r.organisation_id = org and r.key = 'department_manager';
  v := '';
  if not pg_temp.fin_can(ud, org, 'finance.view') then v := v || ' permission not given;'; end if;
  if pg_temp.fin_places(ud, org) <> '{}' then v := v || ' department manager has a property;'; end if;
  if pg_temp.fin_places(ug, org) <> array[loc] then v := v || ' general manager;'; end if;
  if cardinality(pg_temp.fin_places(uo, org)) <> 2 then v := v || ' owner;'; end if;
  if pg_temp.fin_whole(ud, org) or pg_temp.fin_whole(ug, org) or not pg_temp.fin_whole(uo, org) then v := v || ' whole business;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M4' || v); end if;

  -- M5 another business
  v := '';
  if pg_temp.fin_can(ub, org, 'finance.view') then v := v || ' permission;'; end if;
  if pg_temp.fin_places(ub, org) <> '{}' or pg_temp.fin_whole(ub, org) then v := v || ' places;'; end if;
  if pg_temp.fin_places(ub, org_b) <> array[loc_b] then v := v || ' own business;'; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M5' || v); end if;

  -- M6 anonymous visitors run none of it, and signed-in people nothing in private
  select string_agg(n.nspname || '.' || p.proname, ', ') into v
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname ~ '^(fin_|require_finance)' and n.nspname in ('public', 'private')
    and (has_function_privilege('anon', p.oid, 'execute')
         or (n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')));
  if v is null and exists (select 1 from pg_proc where proname = 'fin_can') then passed := passed + 1;
  else fails := fails || ('M6 ' || coalesce(v, 'no functions')); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE MODULE TESTS FAILED (%/6): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE MODULE TESTS PASSED (%/6)', passed;
end;
$t$;
