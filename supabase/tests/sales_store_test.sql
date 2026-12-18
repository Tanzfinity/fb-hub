-- Taventra Hub · Sales store (takings): one place for sales per site, filled by connected
-- tills and hotel systems (integration_write_sales, service role only) and, where nothing is
-- connected, typed in by managers (takings_save, takings.manage). sales_daily() returns one
-- figure per site, day and type: connected systems win over typed figures.
-- Self-rolling-back. success → "SALES STORE TESTS PASSED (n/n)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc2 uuid; loc_b uuid; mg uuid; ms uuid; conn uuid; conn_all uuid; run uuid; run2 uuid;
  d date := (now() at time zone 'Europe/London')::date - 2;
  n int; ok boolean; v text; big bigint; passed int := 0;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_g text := json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'ss-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ug, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;

  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('SS Org B', 'ss-b-' || sfx, '{restaurant}', 'Site B');
  reset role;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('SS Org A', 'ss-a-' || sfx, '{restaurant}', 'Site A');
  reset role;
  select id into loc from public.locations where organisation_id = org_a;
  select id into loc_b from public.locations where organisation_id = org_b;
  insert into public.locations (organisation_id, name) values (org_a, 'Site A2') returning id into loc2;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m.key, 'manual' from public.modules m cross join unnest(array[org_a, org_b]) o
  where m.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'rota' from unnest(array[org_a, org_b]) o on conflict do nothing;

  -- ug: General Manager working at Site A only; us: team member at Site A
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, x.u, r.id from (values (ug, 'general_manager'), (us, 'team_member')) x(u, k)
  join public.roles r on r.organisation_id = org_a and r.key = x.k;
  select id into mg from public.memberships where organisation_id = org_a and user_id = ug;
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, mg, loc), (org_a, ms, loc);

  -- S1 Privileges: read-only tables with RLS; functions for the right roles only
  if not has_table_privilege('authenticated', 'public.sales_records', 'select')
     or has_table_privilege('authenticated', 'public.sales_records', 'insert')
     or has_table_privilege('authenticated', 'public.sales_records', 'update')
     or has_table_privilege('authenticated', 'public.sales_records', 'delete')
     or has_table_privilege('anon', 'public.sales_records', 'select') then
    raise exception 'SALES STORE TEST FAILED: S1 table privileges';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.sales_records'::regclass) then
    raise exception 'SALES STORE TEST FAILED: S1 RLS off';
  end if;
  if has_function_privilege('anon', 'public.takings_save(uuid, uuid, date, text, bigint, integer, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.takings_save(uuid, uuid, date, text, bigint, integer, text)', 'execute')
     or has_function_privilege('authenticated', 'public.integration_write_sales(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.integration_write_sales(uuid, jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.integration_write_sales(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.sales_daily(uuid, date, date)', 'execute') then
    raise exception 'SALES STORE TEST FAILED: S1 function privileges';
  end if;
  if not exists (select 1 from public.permissions where key = 'takings.manage' and module_key = 'rota')
     or not exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                    where r.organisation_id = org_a and r.key = 'general_manager' and rp.permission_key = 'takings.manage')
     or exists (select 1 from public.role_permissions rp join public.roles r on r.id = rp.role_id
                where r.organisation_id = org_a and r.key = 'team_member' and rp.permission_key = 'takings.manage') then
    raise exception 'SALES STORE TEST FAILED: S1 permission and role defaults';
  end if;
  passed := passed + 1;

  -- S2 A General Manager types takings for their site; who and when are kept, and audited
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  perform public.takings_save(org_a, loc, d, 'food_drink', 123456, 80, '  Quiet lunch  ');
  select count(*) into n from public.sales_records
  where location_id = loc and day = d and stream = 'food_drink' and source = 'manual'
    and net_pence = 123456 and covers = 80 and note = 'Quiet lunch' and entered_by = ug;
  reset role;
  if n <> 1 then raise exception 'SALES STORE TEST FAILED: S2 typed takings not saved'; end if;
  if not exists (select 1 from public.audit_logs where organisation_id = org_a and entity_type = 'sales_records') then
    raise exception 'SALES STORE TEST FAILED: S2 typed takings not audited';
  end if;
  -- saving again replaces the same row
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  perform public.takings_save(org_a, loc, d, 'food_drink', 130000, null, null);
  select count(*) into n from public.sales_records where location_id = loc and day = d and source = 'manual';
  select net_pence into big from public.sales_records where location_id = loc and day = d and source = 'manual';
  reset role;
  if n <> 1 or big <> 130000 then raise exception 'SALES STORE TEST FAILED: S2 second save did not replace'; end if;
  passed := passed + 1;

  -- S3 Bad values are refused: negative, future day, unknown type, too old, nothing at all
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  foreach v in array array['neg', 'future', 'stream', 'old', 'covers'] loop
    ok := false;
    begin
      case v
        when 'neg' then perform public.takings_save(org_a, loc, d, 'food_drink', -1, null, null);
        when 'future' then perform public.takings_save(org_a, loc, d + 5, 'food_drink', 100, null, null);
        when 'stream' then perform public.takings_save(org_a, loc, d, 'lottery', 100, null, null);
        when 'old' then perform public.takings_save(org_a, loc, d - 800, 'food_drink', 100, null, null);
        when 'covers' then perform public.takings_save(org_a, loc, d, 'food_drink', 100, -3, null);
      end case;
    exception when sqlstate 'P0001' then ok := true; end;
    if not ok then reset role; raise exception 'SALES STORE TEST FAILED: S3 % accepted', v; end if;
  end loop;
  reset role;
  passed := passed + 1;

  -- S4 Staff without takings.manage can neither save nor see takings
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.takings_save(org_a, loc, d, 'food_drink', 100, null, null);
  exception when insufficient_privilege then ok := true; end;
  select count(*) into n from public.sales_records;
  reset role;
  if not ok or n <> 0 then raise exception 'SALES STORE TEST FAILED: S4 team member saved or saw takings (%)', n; end if;
  passed := passed + 1;

  -- S5 Another business sees nothing and cannot write to this business's sites
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.sales_records where organisation_id = org_a;
  ok := false;
  begin perform public.takings_save(org_a, loc, d, 'food_drink', 100, null, null);
  exception when insufficient_privilege then ok := true; end;
  if ok then
    ok := false;
    begin perform public.takings_save(org_b, loc, d, 'food_drink', 100, null, null);
    exception when sqlstate 'P0001' or insufficient_privilege then ok := true; end;
  end if;
  select count(*) into n from public.sales_daily(org_a, d - 7, d) x;
  reset role;
  if not ok or n <> 0 then raise exception 'SALES STORE TEST FAILED: S5 cross-business access'; end if;
  passed := passed + 1;

  -- S6 A manager working at one site cannot type or see another site's takings
  insert into public.sales_records (organisation_id, location_id, day, stream, source, net_pence)
  values (org_a, loc2, d, 'food_drink', 'manual', 5000);
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  ok := false;
  begin perform public.takings_save(org_a, loc2, d, 'food_drink', 100, null, null);
  exception when insufficient_privilege then ok := true; end;
  select count(*) into n from public.sales_records where location_id = loc2;
  reset role;
  if not ok or n <> 0 then raise exception 'SALES STORE TEST FAILED: S6 other site reached'; end if;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select count(*) into n from public.sales_records where location_id = loc2;
  reset role;
  if n <> 1 then raise exception 'SALES STORE TEST FAILED: S6 owner cannot see every site'; end if;
  passed := passed + 1;

  -- S7 A till sync writes hourly sales for its site; a repeat replaces the same hours
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (org_a, loc, 'mock_epos', 'epos', 'active') returning id into conn;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, claimed_at)
  values (org_a, conn, 'manual', 'running', now()) returning id into run;
  set local role service_role;
  n := public.integration_write_sales(run, jsonb_build_array(
    jsonb_build_object('starts_at', (d::timestamp + interval '12 hours') at time zone 'Europe/London', 'net_pence', 48250, 'covers', 31, 'transactions', 22),
    jsonb_build_object('starts_at', (d::timestamp + interval '18 hours') at time zone 'Europe/London', 'net_pence', 92400, 'covers', 52, 'transactions', 34)));
  n := public.integration_write_sales(run, jsonb_build_array(
    jsonb_build_object('starts_at', (d::timestamp + interval '12 hours') at time zone 'Europe/London', 'net_pence', 50000, 'covers', 33, 'transactions', 23)));
  reset role;
  select count(*), sum(net_pence) into n, big from public.sales_records where location_id = loc and source = 'mock_epos';
  if n <> 2 or big <> 142400
     or exists (select 1 from public.sales_records where source = 'mock_epos' and (day <> d or stream <> 'food_drink' or connection_id <> conn)) then
    raise exception 'SALES STORE TEST FAILED: S7 till hours wrong (% rows, %)', n, big;
  end if;
  passed := passed + 1;

  -- S8 Writes need an open run, a site-level connection and sane values
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, finished_at)
  values (org_a, conn, 'manual', 'succeeded', now()) returning id into run2;
  insert into public.integration_connections (organisation_id, location_id, provider, kind, status)
  values (org_a, null, 'mock_epos', 'epos', 'active') returning id into conn_all;
  foreach v in array array['closed', 'nosite', 'neg', 'notjson', 'future'] loop
    ok := false;
    if v = 'nosite' then
      insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, claimed_at)
      values (org_a, conn_all, 'manual', 'running', now()) returning id into run2;
    end if;
    set local role service_role;
    begin
      case v
        when 'closed', 'nosite' then perform public.integration_write_sales(run2, '[{"day": "2026-01-01", "net_pence": 1}]'::jsonb);
        when 'neg' then perform public.integration_write_sales(run, '[{"day": "2026-01-01", "net_pence": -1}]'::jsonb);
        when 'notjson' then perform public.integration_write_sales(run, '{"day": "2026-01-01"}'::jsonb);
        when 'future' then perform public.integration_write_sales(run, jsonb_build_array(jsonb_build_object('day', d + 10, 'net_pence', 1)));
      end case;
    exception when sqlstate 'P0001' then ok := true; end;
    reset role;
    if not ok then raise exception 'SALES STORE TEST FAILED: S8 % accepted', v; end if;
  end loop;
  passed := passed + 1;

  -- S9 sales_daily: the connected system wins over typed figures; typed shows where nothing came in
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  select count(*) into n from public.sales_daily(org_a, d, d) x
  where x.location_id = loc and x.stream = 'food_drink' and x.net_pence = 142400 and x.covers = 85
    and x.sources = array['mock_epos'] and x.typed_ignored;
  perform public.takings_save(org_a, loc, d - 1, 'food_drink', 77700, 40, null);
  select count(*) + n into n from public.sales_daily(org_a, d - 1, d - 1) x
  where x.location_id = loc and x.net_pence = 77700 and x.sources = array['manual'] and not x.typed_ignored;
  -- typing over a day a connected system has filled is refused
  ok := false;
  begin perform public.takings_save(org_a, loc, d, 'food_drink', 1, null, null);
  exception when sqlstate 'P0001' then ok := true; end;
  -- empty values remove a typed figure
  perform public.takings_save(org_a, loc, d - 1, 'food_drink', null, null, null);
  select count(*) into big from public.sales_records where location_id = loc and day = d - 1;
  reset role;
  if n <> 2 or not ok or big <> 0 then raise exception 'SALES STORE TEST FAILED: S9 daily figures (%, %, %)', n, ok, big; end if;
  passed := passed + 1;

  -- S10 With the Rota module off, takings are hidden and cannot be typed
  delete from public.organisation_modules where organisation_id = org_a and module_key = 'rota';
  perform set_config('request.jwt.claims', c_g, true);
  set local role authenticated;
  select count(*) into n from public.sales_records;
  ok := false;
  begin perform public.takings_save(org_a, loc, d - 1, 'food_drink', 100, null, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 0 or not ok then raise exception 'SALES STORE TEST FAILED: S10 module off still reachable'; end if;
  passed := passed + 1;

  raise exception 'SALES STORE TESTS PASSED (%/10)', passed;
end;
$t$;
