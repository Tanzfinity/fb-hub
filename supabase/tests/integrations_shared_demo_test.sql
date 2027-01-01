-- Taventra Hub · The connections of the example business that visitors share are read-only for them (20270201100060).
-- LOCAL HARNESS AND CI ONLY: it moves the mark of the shared demo (rolled back); never run it on live.
-- Every check runs; the message lists all that fail.
-- Self-rolling-back. success → "INTEGRATIONS SHARED DEMO TESTS PASSED (7/7)".
do $t$
declare
  -- Vera is the shared sign-in, Dora has a demo of her own, Rob a real business
  uv uuid := gen_random_uuid(); ud uuid := gen_random_uuid(); ur uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  o_shared uuid; o_demo uuid; o_real uuid; c1 uuid; c2 uuid; c3 uuid; c uuid; o uuid; u uuid; s uuid; q text; v text; r text; was text;
  passed int := 0; fails text[] := '{}';
  no constant text := 'ERR P0001 This example business is shared by many visitors, so this can''t be changed here.%';
begin
  if exists (select 1 from private.showcase_demo d join auth.users x on x.id = d.login_user_id where x.email not like '%.test') then
    raise exception 'INTEGRATIONS SHARED DEMO TESTS FAILED: this database has a real demo sign-in; run it on the local harness';
  end if;
  execute $f$
    create function pg_temp.r(p_user uuid, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $b$
    declare o text;
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role, 'aal', 'aal2')::text, true), set_config('role', p_role, true);
      begin execute p_sql into o; exception when others then o := 'ERR ' || sqlstate || ' ' || sqlerrm; end;
      perform set_config('role', 'none', true), set_config('request.jwt.claims', '', true);
      return coalesce(o, '');
    end $b$;
    -- everything of one business that a person could have changed there
    create function pg_temp.all_of(p_org uuid) returns text language sql as $b$
      select concat_ws(' / ', (select string_agg(x::text, ';' order by x.id) from public.integration_connections x where x.organisation_id = p_org), (select string_agg(x::text, ';' order by x.id) from public.integration_sync_runs x where x.organisation_id = p_org),
        (select count(*) from vault.secrets d join public.integration_connections x on d.name in ('integration_credential_' || x.id, 'integration_webhook_' || x.id) where x.organisation_id = p_org),
        (select count(*) from public.audit_logs a where a.organisation_id = p_org and a.entity_type = 'integration_connection')) $b$;
  $f$;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'is-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now() from unnest(array[uv, ud, ur]) x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  o_shared := pg_temp.r(uv, format('select id from public.create_organisation(''IS Shared'', %L, ''{hotel}'', ''Shared hotel'')', 'is-shared-' || sfx))::uuid;
  o_demo := pg_temp.r(ud, format('select id from public.create_organisation(''IS Demo'', %L, ''{hotel}'', ''Demo hotel'')', 'is-demo-' || sfx))::uuid;
  o_real := pg_temp.r(ur, format('select id from public.create_organisation(''IS Real'', %L, ''{hotel}'', ''Real hotel'')', 'is-real-' || sfx))::uuid;
  update public.organisations set is_demo = true where id in (o_shared, o_demo);
  update private.integration_providers set enabled = true where key in ('mock_pms', 'mock_epos');
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on') on conflict (key) do update set value = 'on';
  -- the builder: no person is signed in, and the mark is on the business already
  insert into private.showcase_demo (login_user_id, organisation_id) values (uv, o_shared) on conflict (singleton) do update set login_user_id = excluded.login_user_id, organisation_id = excluded.organisation_id;

  -- I1 the builder makes the connections
  v := '';
  begin
    insert into public.integration_connections (organisation_id, provider, kind, status) values (o_shared, 'mock_pms', 'pms', 'active') returning id into c1;
    insert into public.integration_connections (organisation_id, provider, kind, status) values (o_shared, 'mock_epos', 'epos', 'active') returning id into c2;
    update public.integration_connections set config = '{"site": "1"}' where id = c1;
  exception when others then v := ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('I1' || v); end if;

  -- I2 a visitor changes nothing, whichever way, and leaves nothing behind
  v := ''; was := pg_temp.all_of(o_shared);
  foreach c in array array[c1, c2] loop
    foreach q in array array[format('select public.integration_set_status(%L, ''disabled'')', c), format('select public.integration_set_status(%L, ''active'')', c), format('select public.integration_set_credential(%L, ''MINE'')', c), format('select public.integration_rotate_webhook_secret(%L)', c),
        format('select public.integration_request_sync(%L)', c), format('select public.integration_delete_connection(%L)', c), format('select public.integration_save_connection(%L, null, ''mock_pms'', ''{"site": "2"}'')', o_shared), format('select public.integration_save_connection(%L, null, ''mock_reservations'', ''{}'')', o_shared)] loop
      r := pg_temp.r(uv, q); if r not like no then v := v || E'\n     ' || substr(q, 8, 45) || ' said: ' || case when r = '' then 'done' else left(r, 70) end; end if;
    end loop;
  end loop;
  if pg_temp.all_of(o_shared) is distinct from was then v := v || E'\n     changed: ' || left(was, 400) || E'\n     to: ' || left(pg_temp.all_of(o_shared), 600); end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I2' || v); end if;

  if v <> '' then
    -- the rest needs both connections as they were
    raise exception E'INTEGRATIONS SHARED DEMO TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n');
  end if;

  -- I3 a visitor still sees them
  v := '';
  r := pg_temp.r(uv, format('select count(*) from public.integration_connection_secrets(%L)', o_shared)); if r <> '2' then v := v || ' ' || r; end if;
  r := pg_temp.r(uv, format('select count(*) > 0 from public.integration_overview(%L)', o_shared)); if r <> 'true' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I3' || v); end if;

  -- I4 a job of the service role still runs them, and a system may still tell us something
  v := '';
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (o_shared, c1, 'schedule');
  r := pg_temp.r(null, format('update public.integration_connections set last_synced_at = now(), status = ''error'', last_error_code = ''timeout'' where id = %L returning status', c1), 'service_role'); if r <> 'error' then v := v || ' ' || r; end if;
  r := pg_temp.r(null, format('insert into public.integration_webhook_events (organisation_id, connection_id, provider, delivery_id, signature_verified, payload_sha256) values (%L, %L, ''mock_pms'', ''d-1'', true, repeat(''a'', 64)) returning delivery_id', o_shared, c1), 'service_role'); if r <> 'd-1' then v := v || ' ' || r; end if;
  if v = '' then passed := passed + 1; else fails := fails || ('I4' || v); end if;

  -- I5 a demo of one's own, and I6 a real business: everything as before
  for q, o, u in select * from (values ('I5', o_demo, ud), ('I6', o_real, ur)) x(q, o, u) loop
    v := '';
    r := pg_temp.r(u, format('select public.integration_save_connection(%L, null, ''mock_pms'', ''{}'')', o)); if r like 'ERR%' then v := v || ' save ' || r; else c3 := r::uuid; end if;
    r := pg_temp.r(u, format('select public.integration_set_status(%L, ''active'')', c3)); if r <> '' then v := v || ' on ' || r; end if;
    -- no demo holds a key (private.demo_stays_inside); a real business replaces one that it has
    r := concat_ws('|', pg_temp.r(u, format('select public.integration_set_credential(%L, ''A'')', c3)), pg_temp.r(u, format('select public.integration_set_credential(%L, ''B'')', c3)), pg_temp.r(u, format('select public.integration_rotate_webhook_secret(%L)', c3)));
    if o = o_real and r !~ '^\|\|[0-9a-f]{64}$' or o = o_demo and r !~ '^(ERR P0001 A demo can''t be connected[^|]*(\||$)){3}$' then v := v || ' keys ' || r; end if;
    r := pg_temp.r(u, format('select public.integration_request_sync(%L)', c3)); if r like 'ERR%' then v := v || ' sync ' || r; end if;
    r := pg_temp.r(u, format('select public.integration_delete_connection(%L)', c3)); if r <> '' or exists (select 1 from public.integration_connections x where x.id = c3) then v := v || ' delete ' || r; end if;
    if v = '' then passed := passed + 1; else fails := fails || (q || v); end if;
  end loop;

  -- I7 the business is removed or built anew: its connections go along
  v := '';
  begin
    update private.showcase_demo set organisation_id = null; r := pg_temp.r(uv, format('select public.integration_set_status(%L, ''disabled'')', c2)); if r <> '' then v := v || ' no mark ' || r; end if;
    update private.showcase_demo set organisation_id = o_shared; delete from public.integration_connections where id = c2; if exists (select 1 from public.integration_connections where id = c2) then v := v || ' stays'; end if;
  exception when others then v := v || ' ' || sqlerrm; end;
  if v = '' then passed := passed + 1; else fails := fails || ('I7' || v); end if;

  if array_length(fails, 1) > 0 then raise exception E'INTEGRATIONS SHARED DEMO TESTS: % passed, % failed\n%', passed, array_length(fails, 1), array_to_string(fails, E'\n'); end if;
  raise exception 'INTEGRATIONS SHARED DEMO TESTS PASSED (%/7)', passed;
end $t$;
