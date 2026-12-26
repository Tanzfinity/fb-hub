-- Taventra Hub · Hotel PMS (Guestline RezLynx) tests, Task 1: the pms module, its tables and
-- the settings functions. Anonymous visitors get nothing, organisations are isolated, the
-- figures are readable with pms.view and the connection only with pms.manage, nobody writes
-- the tables directly, rooms to sell stay within 1..5000, the password needs a two-step
-- sign-in, is stored encrypted and is never readable, the endpoint comes from the allow-list,
-- the module must be granted and on, and disconnecting removes the credentials and future
-- figures but keeps past ones.
-- Self-rolling-back. success → "PMS TESTS PASSED (10/10)". Development database only.
do $t$
declare
  -- uo: owner of org A; ud: duty manager at site A1 (pms.view only); us: team member at
  -- site A1 (no pms permission); ub: owner of org B
  uo uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ms uuid; md uuid; conn uuid; conn_b uuid;
  today date := (now() at time zone 'Europe/London')::date;
  n int; ok boolean; npass int := 0; bad text; enc bytea;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_d text := json_build_object('sub', ud, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  -- T01 Anonymous visitors have no privilege on either table or on any pms_* function
  if has_table_privilege('anon', 'public.pms_connections', 'select,insert,update,delete,truncate,references,trigger')
     or has_table_privilege('anon', 'public.pms_daily_figures', 'select,insert,update,delete,truncate,references,trigger') then
    raise exception 'PMS TEST FAILED: T01 anon can use a pms table';
  end if;
  select string_agg(n2.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname in ('public', 'private') and p.proname like 'pms\_%'
    and has_function_privilege('anon', p.oid, 'execute');
  if bad is not null then raise exception 'PMS TEST FAILED: T01 anon can execute %', bad; end if;
  if (select count(*) from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
      where n2.nspname = 'public' and p.proname in ('pms_save_connection', 'pms_set_rooms', 'pms_disconnect', 'pms_request_sync')) <> 4 then
    raise exception 'PMS TEST FAILED: T01 settings functions missing';
  end if;
  npass := npass + 1;

  -- Fixture: two organisations with every available module granted and pms switched on
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'pms-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ud, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('PMS Org A', 'pms-a-' || sfx, '{hotel}', 'Site A1');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('PMS Org B', 'pms-b-' || sfx, '{hotel}', 'Site B1');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  -- Module plans: grant every available module (fixture only), then switch pms on
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from unnest(array[org_a, org_b]) o cross join public.modules m
  where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'pms' from unnest(array[org_a, org_b]) o on conflict do nothing;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (us, 'team_member'), (ud, 'duty_manager')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  select id into md from public.memberships where organisation_id = org_a and user_id = ud;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc), (org_a, md, loc);
  -- Template grants (ruling R2 amended): owner, admin and GM manage; pms.view only on roles
  -- holding pms.manage or rota.manage; team member, supervisor and HR & Payroll get neither
  if exists (select 1 from public.roles r where r.organisation_id = org_a and r.key in ('owner', 'admin', 'general_manager')
             and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'pms.manage'))
     or exists (select 1 from public.roles r join public.role_permissions rp on rp.role_id = r.id
                where r.organisation_id = org_a and r.key not in ('owner', 'admin', 'general_manager')
                  and rp.permission_key = 'pms.manage')
     or exists (select 1 from public.roles r where r.organisation_id = org_a
                and exists (select 1 from public.role_permissions rp where rp.role_id = r.id
                            and rp.permission_key in ('pms.manage', 'rota.manage'))
                and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.permission_key = 'pms.view'))
     or exists (select 1 from public.roles r join public.role_permissions rp on rp.role_id = r.id
                where r.organisation_id = org_a and rp.permission_key = 'pms.view'
                  and (r.key in ('team_member', 'supervisor', 'hr_payroll')
                       or not exists (select 1 from public.role_permissions rp2 where rp2.role_id = r.id
                                      and rp2.permission_key in ('pms.manage', 'rota.manage'))))
     or not exists (select 1 from public.roles r join public.role_permissions rp on rp.role_id = r.id
                    where r.organisation_id = org_a and r.key = 'duty_manager' and rp.permission_key = 'pms.view') then
    raise exception 'PMS TEST FAILED: fixture role templates do not carry the pms permissions as ruled';
  end if;
  -- Connections and figures for both organisations
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  conn := public.pms_save_connection(loc, 'practice', null, null, null, null, null, 80);
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  conn_b := public.pms_save_connection(loc_b, 'practice', null, null, null, null, null, 40);
  reset role;
  insert into public.pms_daily_figures (organisation_id, location_id, day, arrivals_rooms, arrivals_guests,
    departures_rooms, departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests, occupancy_pct, source, synced_at)
  select o, l, today + d, 5, 9, 4, 7, 2, 40, 70, null, 'practice', now()
  from (values (org_a, loc), (org_b, loc_b)) x(o, l) cross join generate_series(-1, 2) d;

  -- T02 Cross-tenant: org A's manager cannot read org B's connection or figures, or save on its property
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.pms_connections where organisation_id = org_b or location_id = loc_b;
  if n <> 0 then reset role; raise exception 'PMS TEST FAILED: T02 org B connection visible'; end if;
  select count(*) into n from public.pms_daily_figures where organisation_id = org_b or location_id = loc_b;
  if n <> 0 then reset role; raise exception 'PMS TEST FAILED: T02 org B figures visible'; end if;
  select count(*) into n from public.pms_connections where id = conn;
  if n <> 1 then reset role; raise exception 'PMS TEST FAILED: T02 own connection not visible'; end if;
  select count(*) into n from public.pms_daily_figures where location_id = loc;
  if n <> 4 then reset role; raise exception 'PMS TEST FAILED: T02 own figures not visible (%)', n; end if;
  ok := false;
  begin perform public.pms_save_connection(loc_b, 'practice', null, null, null, null, null, 10);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS TEST FAILED: T02 saved on another organisation''s property'; end if;
  npass := npass + 1;

  -- T03 A pms.view-only person (duty manager) reads figures but not the connection, and
  -- cannot write; a team member at the same property reads no figures at all
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.pms_daily_figures;
  reset role;
  if n <> 0 then raise exception 'PMS TEST FAILED: T03 team member reads % figures', n; end if;
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  select count(*) into n from public.pms_daily_figures where location_id = loc;
  if n <> 4 then reset role; raise exception 'PMS TEST FAILED: T03 viewer cannot read figures (%)', n; end if;
  select count(*) into n from public.pms_connections;
  if n <> 0 then reset role; raise exception 'PMS TEST FAILED: T03 viewer reads the connection'; end if;
  ok := false;
  begin perform public.pms_save_connection(loc, 'practice', null, null, null, null, null, 10);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T03 viewer saved a connection'; end if;
  ok := false;
  begin perform public.pms_set_rooms(loc, 10);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T03 viewer set rooms'; end if;
  ok := false;
  begin perform public.pms_disconnect(loc);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T03 viewer disconnected'; end if;
  ok := false;
  begin perform public.pms_request_sync(loc);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS TEST FAILED: T03 viewer requested a sync'; end if;
  npass := npass + 1;

  -- T04 Signed-in users cannot insert, update or delete either table directly
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.pms_connections (organisation_id, location_id, provider, mode) values (org_a, loc, 'rezlynx', 'practice');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T04 direct connection insert'; end if;
  ok := false;
  begin update public.pms_connections set rooms_to_sell = 1 where id = conn;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T04 direct connection update'; end if;
  ok := false;
  begin delete from public.pms_connections where id = conn;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T04 direct connection delete'; end if;
  ok := false;
  begin
    insert into public.pms_daily_figures (organisation_id, location_id, day, arrivals_rooms, arrivals_guests, departures_rooms,
      departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests, source, synced_at)
    values (org_a, loc, today + 10, 1, 1, 1, 1, 1, 1, 1, 'practice', now());
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T04 direct figures insert'; end if;
  ok := false;
  begin update public.pms_daily_figures set inhouse_rooms = 1 where location_id = loc;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T04 direct figures update'; end if;
  ok := false;
  begin delete from public.pms_daily_figures where location_id = loc;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS TEST FAILED: T04 direct figures delete'; end if;
  npass := npass + 1;

  -- T05 (ruling R1) rooms_to_sell outside 1..5000 is rejected; pms_set_rooms accepts null
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.pms_save_connection(loc, 'practice', null, null, null, null, null, 0);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T05 rooms 0 accepted'; end if;
  ok := false;
  begin perform public.pms_set_rooms(loc, 5001);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T05 rooms 5001 accepted'; end if;
  perform public.pms_set_rooms(loc, 5000);
  select count(*) into n from public.pms_connections where id = conn and rooms_to_sell = 5000;
  if n <> 1 then reset role; raise exception 'PMS TEST FAILED: T05 rooms 5000 not stored'; end if;
  perform public.pms_set_rooms(loc, null);
  select count(*) into n from public.pms_connections where id = conn and rooms_to_sell is null;
  reset role;
  if n <> 1 then raise exception 'PMS TEST FAILED: T05 rooms null not stored'; end if;
  ok := false;
  begin update public.pms_connections set rooms_to_sell = 5001 where id = conn;
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'PMS TEST FAILED: T05 table accepts 5001 rooms'; end if;
  npass := npass + 1;

  -- T06 A password needs a two-step sign-in; with one it is stored encrypted
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.pms_save_connection(loc, 'live', 'SITE1', 1, 'OPS', 'Sekret-pms-1', 'rezlynx_gateway', 80);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS TEST FAILED: T06 password saved on an aal1 session'; end if;
  if exists (select 1 from private.pms_credentials where connection_id = conn) then
    raise exception 'PMS TEST FAILED: T06 credentials stored on an aal1 session';
  end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  if public.pms_save_connection(loc, 'live', 'SITE1', 1, 'OPS', 'Sekret-pms-1', 'rezlynx_gateway', 80) <> conn then
    reset role; raise exception 'PMS TEST FAILED: T06 save made a second connection';
  end if;
  reset role;
  select password_enc into enc from private.pms_credentials where connection_id = conn;
  if enc is null or enc = convert_to('Sekret-pms-1', 'UTF8')
     or position(convert_to('Sekret-pms-1', 'UTF8') in enc) > 0
     or extensions.pgp_sym_decrypt(enc, private.pms_key()) <> 'Sekret-pms-1' then
    raise exception 'PMS TEST FAILED: T06 password not stored encrypted';
  end if;
  -- a later save without a password keeps it, even on an aal1 session
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.pms_save_connection(loc, 'live', 'SITE1', 2, 'OPS', null, 'rezlynx_gateway', 80);
  reset role;
  if (select password_enc from private.pms_credentials where connection_id = conn) is distinct from enc then
    raise exception 'PMS TEST FAILED: T06 null password did not keep the stored one';
  end if;
  npass := npass + 1;

  -- T07 Nothing returns the password: no column, no function result, no access to the store
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name in ('pms_connections', 'pms_daily_figures')
             and (column_name ilike '%pass%' or column_name ilike '%secret%' or column_name ilike '%cred%')) then
    raise exception 'PMS TEST FAILED: T07 a password column is exposed';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
             where n2.nspname = 'public' and p.proname like 'pms\_%'
               and has_function_privilege('authenticated', p.oid, 'execute')
               and pg_get_function_result(p.oid) not in ('uuid', 'void', 'TABLE(from_day date, rooms integer)')) then
    raise exception 'PMS TEST FAILED: T07 a signed-in pms function returns data';
  end if;
  if has_table_privilege('authenticated', 'private.pms_credentials', 'select')
     or has_table_privilege('authenticated', 'private.pms_endpoints', 'select,insert,update,delete')
     or has_function_privilege('authenticated', 'private.pms_key()', 'execute') then
    raise exception 'PMS TEST FAILED: T07 signed-in users reach the credential store or key';
  end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin perform 1 from private.pms_credentials;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS TEST FAILED: T07 credentials readable'; end if;
  npass := npass + 1;

  -- T08 An endpoint outside the allow-list is refused
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.pms_save_connection(loc, 'live', 'SITE1', 1, 'OPS', null, 'https://evil.example.test/', 80);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS TEST FAILED: T08 endpoint outside the allow-list accepted'; end if;
  if (select endpoint_key from public.pms_connections where id = conn) <> 'rezlynx_gateway' then
    raise exception 'PMS TEST FAILED: T08 endpoint changed';
  end if;
  npass := npass + 1;

  -- T09 With the module off, or on but not granted, saving fails and reads return nothing
  update public.organisation_modules set disabled_at = now() where organisation_id = org_a and module_key = 'pms';
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.pms_save_connection(loc, 'practice', null, null, null, null, null, 80);
  exception when insufficient_privilege then ok := true; end;
  select count(*) into n from public.pms_connections;
  select n + count(*) into n from public.pms_daily_figures;
  reset role;
  if not ok or n <> 0 then raise exception 'PMS TEST FAILED: T09 module off: save % reads %', ok, n; end if;
  update public.organisation_modules set disabled_at = null where organisation_id = org_a and module_key = 'pms';
  delete from public.subscription_entitlements where organisation_id = org_a and kind = 'module' and module_key = 'pms';
  perform set_config('request.jwt.claims', c_d, true);
  set local role authenticated;
  select count(*) into n from public.pms_daily_figures;
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.pms_request_sync(loc);
  exception when insufficient_privilege then ok := true; end;
  select n + count(*) into n from public.pms_connections;
  reset role;
  if not ok or n <> 0 then raise exception 'PMS TEST FAILED: T09 not granted: sync % reads %', ok, n; end if;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  values (org_a, 'module', 'pms', 'manual');
  npass := npass + 1;

  -- T10 Sync now at most once a minute; disconnecting removes the credentials and the
  -- figures from London today onwards, and keeps past figures
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.pms_request_sync(loc);
  ok := false;
  begin perform public.pms_request_sync(loc);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'PMS TEST FAILED: T10 second sync within a minute accepted'; end if;
  perform public.pms_disconnect(loc);
  reset role;
  if exists (select 1 from private.pms_credentials where connection_id = conn)
     or exists (select 1 from public.pms_connections where location_id = loc) then
    raise exception 'PMS TEST FAILED: T10 credentials or connection kept';
  end if;
  if exists (select 1 from public.pms_daily_figures where location_id = loc and day >= today)
     or (select count(*) from public.pms_daily_figures where location_id = loc and day = today - 1) <> 1 then
    raise exception 'PMS TEST FAILED: T10 figures not trimmed to the past';
  end if;
  if (select count(*) from public.pms_daily_figures where location_id = loc_b) <> 4
     or not exists (select 1 from public.pms_connections where id = conn_b) then
    raise exception 'PMS TEST FAILED: T10 disconnect touched another organisation';
  end if;
  npass := npass + 1;

  raise exception 'PMS TESTS PASSED (%/10)', npass;
end;
$t$;
