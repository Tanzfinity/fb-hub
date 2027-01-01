-- Taventra Hub · Finance 1/6: the module, its permissions and who may use it.
-- Plan: docs/superpowers/plans/2026-12-26-finance-part-1.md, task 1.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "FINANCE MODULE TESTS PASSED (8/8)". Development database only.
do $t$
declare
  sfx text := substr(md5(random()::text), 1, 8);
  org uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; d_kt uuid; v text; r text; k text; t text; q text; r_plain uuid; r_money uuid; r_gm uuid; passed int := 0; fails text[] := '{}';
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
  if v = 'admin:approve_bills,approve_budget,approve_capex,bills,budget,capex,cash,close_day,count_till,manage,send_bill,view department_manager:send_bill duty_manager:send_bill general_manager:approve_bills,bills,budget,capex,close_day,count_till,send_bill,view head_chef:send_bill manager:count_till,send_bill owner:approve_bills,approve_budget,approve_capex,bills,budget,capex,cash,close_day,count_till,manage,send_bill,view,wage_totals supervisor:send_bill'
     and (select count(*) from public.role_permissions rp join public.roles r on r.id = rp.role_id
          where r.organisation_id = org and rp.permission_key like 'finance.%') = 39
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

  -- M6 anonymous visitors run none of it, and signed-in people nothing in private, except the line of My work, which checks for itself
  select string_agg(n.nspname || '.' || p.proname, ', ') into v
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where p.proname ~ '^(fin_|require_finance)' and n.nspname in ('public', 'private')
    and (has_function_privilege('anon', p.oid, 'execute')
         or (n.nspname = 'private' and p.proname <> 'fin_days_attention' and has_function_privilege('authenticated', p.oid, 'execute')));
  if v is null and exists (select 1 from pg_proc where proname = 'fin_can') then passed := passed + 1;
  else fails := fails || ('M6 ' || coalesce(v, 'no functions')); end if;

  -- M7 "See wage totals" is given by somebody with full owner access only, on every way in. ug is made a role manager who
  -- holds the permission (the owner gave it) and everything else the roles below hold, but not everything an owner holds.
  v := '';
  perform set_config('request.jwt.claims', '', true);
  insert into public.roles (organisation_id, key, name) values (org, 'cook_x', 'Cook X') returning id into r_plain;
  insert into public.roles (organisation_id, key, name) values (org, 'money_x', 'Money X') returning id into r_money;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, x.r, p from (values (r_plain, array['finance.view']), (r_money, array['finance.view'])) x(r, ps), unnest(x.ps) p;
  select role_id into r_gm from public.memberships where organisation_id = org and user_id = ug;
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_gm, p from unnest(array['roles.manage', 'people.manage', 'people.view', 'locations.access_all']) p on conflict do nothing;
  -- the owner can add it and give the role
  r := pg_temp.as_user(uo, format('select public.role_save(%L, %L, null, %L)', r_money, 'Money X', array['finance.view', 'finance.wage_totals'])); if r like 'ERR%' then v := v || ' owner adds ' || r; end if;
  -- without the permission ug can do neither
  k := 'Only somebody with full owner access can give "See wage totals", or a role that has it.';
  foreach t in array array['without', 'with'] loop
    if t = 'with' then
      r := pg_temp.as_user(uo, format('select public.role_save(%L, null, null, %L)', r_gm, array(select permission_key from public.role_permissions where role_id = r_gm union select 'finance.wage_totals')));
      if r not like 'ERR%' then v := v || ' no name;'; end if;
      r := pg_temp.as_user(uo, format('select public.role_save(%L, %L, null, %L)', r_gm, 'General Manager', array(select permission_key from public.role_permissions where role_id = r_gm union select 'finance.wage_totals')));
      if r like 'ERR%' then v := v || ' owner gives it to ug ' || r; end if;
    end if;
    foreach q in array array[
      format('select public.role_save(%L, %L, null, %L)', r_plain, 'Cook X', array['finance.view', 'finance.wage_totals']),
      format('insert into public.role_permissions (organisation_id, role_id, permission_key) values (%L, %L, %L) returning 1', org, r_plain, 'finance.wage_totals'),
      format('select public.create_invitation(%L, %L, %L, %L, %L)', org, 'one-' || sfx || '@example.test', r_money, loc, encode(sha256(convert_to('one' || sfx, 'UTF8')), 'hex')),
      format('select public.invite_import(%L, %L)', org, jsonb_build_array(jsonb_build_object('email', 'two-' || sfx || '@example.test', 'role_id', r_money, 'location_id', loc, 'token_hash', encode(sha256(convert_to('two' || sfx, 'UTF8')), 'hex')))),
      format('update public.memberships set role_id = %L where user_id = %L returning 1', r_money, ud),
      format('select public.role_reassign_members(%L, %L)', (select role_id from public.memberships where user_id = ud), r_money)] loop
      r := pg_temp.as_user(ug, q);
      if (t = 'with' and r <> 'ERR:P0001:' || k) or (t = 'without' and r not like 'ERR%' and r <> '') then v := v || ' ' || t || ' [' || left(q, 60) || '] ' || r; end if;
      if exists (select 1 from public.role_permissions where role_id = r_plain and permission_key = 'finance.wage_totals')
         or exists (select 1 from public.invitations where role_id = r_money) or exists (select 1 from public.memberships where role_id = r_money) then v := v || ' ' || t || ' went in: ' || left(q, 60); end if;
    end loop;
  end loop;
  -- a role manager who holds it can take it off a role, and then cannot put it back
  r := pg_temp.as_user(ug, format('select public.role_save(%L, %L, null, %L)', r_money, 'Money X', array['finance.view'])); if r like 'ERR%' then v := v || ' take off ' || r; end if;
  if exists (select 1 from public.role_permissions where role_id = r_money and permission_key = 'finance.wage_totals') then v := v || ' still there;'; end if;
  r := pg_temp.as_user(ug, format('select public.role_save(%L, %L, null, %L)', r_money, 'Money X', array['finance.view', 'finance.wage_totals'])); if r <> 'ERR:P0001:' || k then v := v || ' put back ' || r; end if;
  r := pg_temp.as_user(uo, format('select public.role_save(%L, %L, null, %L)', r_money, 'Money X', array['finance.view', 'finance.wage_totals'])); if r like 'ERR%' then v := v || ' owner puts back ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M7' || v); end if;

  -- M8 the owner gives the role in the same ways, and the person who was invited can take it up; somebody whose access was
  -- stopped is not brought back into it by anybody else; other roles are not in the way
  v := '';
  k := 'tok' || md5(sfx) || 'aaaaaaaa';
  r := pg_temp.as_user(uo, format('select public.create_invitation(%L, %L, %L, %L, %L)', org, (select email from auth.users where id = ub), r_money, loc, encode(sha256(convert_to(k, 'UTF8')), 'hex'))); if r like 'ERR%' then v := v || ' invite ' || r; end if;
  r := pg_temp.as_user(ub, format('select public.accept_invitation(%L)', k)); if r like 'ERR%' then v := v || ' accept ' || r; end if;
  if not exists (select 1 from public.memberships where user_id = ub and role_id = r_money and status = 'active') then v := v || ' not in the role;'; end if;
  r := pg_temp.as_user(uo, format('update public.memberships set role_id = %L where user_id = %L returning 1', r_money, ud)); if r <> '1' then v := v || ' change ' || r; end if;
  perform pg_temp.as_user(uo, format('update public.memberships set status = %L where user_id = %L and organisation_id = %L returning 1', 'suspended', ub, org));
  r := pg_temp.as_user(ug, format('update public.memberships set status = %L where user_id = %L and organisation_id = %L returning 1', 'active', ub, org));
  if r <> 'ERR:P0001:Only somebody with full owner access can give "See wage totals", or a role that has it.' then v := v || ' brought back ' || r; end if;
  r := pg_temp.as_user(ug, format('update public.memberships set role_id = %L where user_id = %L returning 1', r_plain, ud)); if r <> '1' then v := v || ' plain role ' || r; end if;
  -- somebody who holds everything an owner holds, whatever their role is called, may; an aal2 session is not asked here
  perform set_config('request.jwt.claims', '', true);
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select org, r_gm, rp.permission_key from public.role_permissions rp join public.roles o on o.id = rp.role_id where o.organisation_id = org and o.key = 'owner' on conflict do nothing;
  r := pg_temp.as_user(ug, format('update public.memberships set role_id = %L where user_id = %L returning 1', r_money, ud)); if r <> '1' then v := v || ' full access ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('M8' || v); end if;

  if cardinality(fails) > 0 then raise exception 'FINANCE MODULE TESTS FAILED (%/8): %', passed, array_to_string(fails, ' | '); end if;
  raise exception 'FINANCE MODULE TESTS PASSED (%/8)', passed;
end;
$t$;
