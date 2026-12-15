-- Taventra Hub · Integration framework tests (20261209400000–20261209400600).
-- Anonymous visitors get no table and only the webhook intake; organisations are isolated;
-- only integrations.manage holders see or change connections; nobody writes the tables
-- directly; settings never hold secrets; credentials and signing secrets live in Vault, need a
-- two-step sign-in and are never readable; a provider stays off until switched on
-- platform-wide; sync runs are claimed once, recorded with counts and retried only when it
-- makes sense; external references never duplicate; webhook deliveries are verified (signing
-- scheme v2: timestamp, delivery id, event type and body), stored once and lose their payload
-- when processed; the SQL kill switch and the mock rule stop intake; stuck runs are swept;
-- the business-wide management rule holds; deleting a connection needs aal2 and removes its
-- secrets.
-- Self-rolling-back. success → "INTEGRATIONS FRAMEWORK TESTS PASSED (18/18)". Development database only.
do $t$
declare
  -- uo: owner of org A; us: team member at site A1; ub: owner of org B;
  -- um: org A member whose custom role holds only integrations.manage
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  um uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ms uuid; ms_m uuid; rid uuid;
  conn uuid; conn_b uuid; conn_w uuid; run uuid; run2 uuid; ev uuid; cred_id uuid; hook_id uuid;
  n int; ok boolean; npass int := 0; bad text; v text; secret text; secret_b text; ts bigint;
  body text; sig text; sig2 text; cfg jsonb;
  r record;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_m text := json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  -- T01 Anonymous visitors: no table privilege, and of the integration functions only the
  -- webhook intake; the worker functions are closed to signed-in users too
  select string_agg(t, ', ') into bad
  from unnest(array['public.integration_connections', 'public.integration_sync_runs',
                    'public.integration_external_refs', 'public.integration_webhook_events',
                    'private.integration_providers']) t
  where has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger');
  if bad is not null then raise exception 'INTEGRATIONS TEST FAILED: T01 anon can use %', bad; end if;
  select string_agg(n2.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname in ('public', 'private') and p.proname like 'integration\_%'
    and p.proname <> 'integration_webhook_intake'
    and has_function_privilege('anon', p.oid, 'execute');
  if bad is not null then raise exception 'INTEGRATIONS TEST FAILED: T01 anon can execute %', bad; end if;
  select string_agg(p.proname, ', ') into bad
  from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname = 'public'
    and p.proname in ('integration_claim_run', 'integration_finish_run', 'integration_retry_run',
                      'integration_upsert_ref', 'integration_finish_webhook')
    and has_function_privilege('authenticated', p.oid, 'execute');
  if bad is not null then raise exception 'INTEGRATIONS TEST FAILED: T01 signed-in users can execute %', bad; end if;
  if has_table_privilege('authenticated', 'private.integration_providers', 'select')
     or has_column_privilege('authenticated', 'public.integration_connections', 'credential_secret_id', 'select')
     or has_column_privilege('authenticated', 'public.integration_connections', 'webhook_secret_id', 'select')
     or has_column_privilege('authenticated', 'public.integration_webhook_events', 'payload', 'select') then
    raise exception 'INTEGRATIONS TEST FAILED: T01 secret ids, payloads or the provider list are readable';
  end if;
  if exists (select 1 from private.integration_providers where enabled) then
    raise exception 'INTEGRATIONS TEST FAILED: T01 a provider is switched on by default';
  end if;
  if has_function_privilege('authenticated', 'private.integration_sweep_runs()', 'execute') then
    raise exception 'INTEGRATIONS TEST FAILED: T01 signed-in users can run the sweep';
  end if;
  if coalesce((select value from private.app_settings where key = 'integrations_enabled'), 'off') = 'on'
     or coalesce((select value from private.app_settings where key = 'integrations_allow_mocks'), 'off') = 'on' then
    raise exception 'INTEGRATIONS TEST FAILED: T01 the SQL switch or the mock rule is on by default';
  end if;
  npass := npass + 1;

  -- Fixture: integrations switched on in SQL with mocks allowed (rolled back at the end);
  -- two organisations; a team member at org A's site
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on')
  on conflict (key) do update set value = excluded.value;
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'intg-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, ub, um]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Integrations Org A', 'intg-a-' || sfx, '{hotel}', 'Site A1');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Integrations Org B', 'intg-b-' || sfx, '{hotel}', 'Site B1');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r2.id from public.roles r2 where r2.organisation_id = org_a and r2.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc);

  -- T02 Role templates: owner and admin hold integrations.manage; the team member does not
  if exists (select 1 from public.roles r2 where r2.organisation_id = org_a and r2.key in ('owner', 'admin')
             and not exists (select 1 from public.role_permissions rp where rp.role_id = r2.id
                             and rp.permission_key = 'integrations.manage'))
     or exists (select 1 from public.roles r2 join public.role_permissions rp on rp.role_id = r2.id
                where r2.organisation_id = org_a and r2.key = 'team_member' and rp.permission_key = 'integrations.manage') then
    raise exception 'INTEGRATIONS TEST FAILED: T02 role templates do not carry integrations.manage as ruled';
  end if;
  npass := npass + 1;

  -- Connections for both organisations (mock PMS, property-level)
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  conn := public.integration_save_connection(org_a, loc, 'mock_pms', '{"property_code": "A1"}'::jsonb);
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  conn_b := public.integration_save_connection(org_b, loc_b, 'mock_pms', '{"property_code": "B1"}'::jsonb);
  reset role;
  if (select status from public.integration_connections where id = conn) <> 'configured'
     or (select kind from public.integration_connections where id = conn) <> 'pms' then
    raise exception 'INTEGRATIONS TEST FAILED: fixture connection not configured as a pms connection';
  end if;

  -- T03 Cross-tenant: org A's owner sees nothing of org B and cannot act on its connection
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  select count(*) into n from public.integration_connections where organisation_id = org_b;
  if n <> 0 then reset role; raise exception 'INTEGRATIONS TEST FAILED: T03 org B connection visible'; end if;
  select count(*) into n from public.integration_connections where id = conn;
  if n <> 1 then reset role; raise exception 'INTEGRATIONS TEST FAILED: T03 own connection not visible'; end if;
  ok := false;
  begin perform public.integration_set_status(conn_b, 'disabled');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T03 changed org B''s connection'; end if;
  ok := false;
  begin perform public.integration_save_connection(org_b, loc_b, 'mock_epos', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T03 saved a connection in org B'; end if;
  ok := false;
  begin perform public.integration_save_connection(org_a, loc_b, 'mock_epos', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T03 saved on org B''s property'; end if;
  ok := false;
  begin perform public.integration_rotate_webhook_secret(conn_b);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T03 rotated org B''s secret'; end if;
  npass := npass + 1;

  -- T04 A team member (no integrations.manage) sees nothing and changes nothing
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  select count(*) into n from public.integration_connections;
  if n <> 0 then reset role; raise exception 'INTEGRATIONS TEST FAILED: T04 team member sees % connections', n; end if;
  ok := false;
  begin perform public.integration_save_connection(org_a, loc, 'mock_epos', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T04 team member saved a connection'; end if;
  ok := false;
  begin perform public.integration_request_sync(conn);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T04 team member requested a sync'; end if;
  npass := npass + 1;

  -- T05 Nobody writes the tables directly, not even a manager
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin
    insert into public.integration_connections (organisation_id, provider, kind) values (org_a, 'mock_epos', 'epos');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T05 direct insert into connections'; end if;
  ok := false;
  begin update public.integration_connections set status = 'active' where id = conn;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T05 direct update of connections'; end if;
  ok := false;
  begin
    insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (org_a, conn, 'manual');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T05 direct insert into sync runs'; end if;
  ok := false;
  begin delete from public.integration_external_refs;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T05 direct delete of references'; end if;
  ok := false;
  begin perform 1 from public.integration_webhook_events where payload is not null;
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T05 webhook payload readable'; end if;
  npass := npass + 1;

  -- T06 Settings refuse anything that looks like a secret (at any depth); unknown providers refused
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin perform public.integration_save_connection(org_a, loc, 'mock_pms', '{"api_key": "x"}'::jsonb);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T06 api_key accepted in settings'; end if;
  ok := false;
  begin perform public.integration_save_connection(org_a, loc, 'mock_pms', '{"auth": {"Password": "x"}}'::jsonb);
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T06 nested password accepted'; end if;
  ok := false;
  begin perform public.integration_save_connection(org_a, loc, 'not_a_provider', '{}'::jsonb);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T06 unknown provider accepted'; end if;
  if (select config from public.integration_connections where id = conn) <> '{"property_code": "A1"}'::jsonb then
    raise exception 'INTEGRATIONS TEST FAILED: T06 refused settings were saved';
  end if;
  npass := npass + 1;

  -- T07 A provider that is off cannot be switched on; once on, Sync now is limited to once a minute
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin perform public.integration_set_status(conn, 'active');
  exception when raise_exception then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T07 switched on a provider that is off'; end if;
  ok := false;
  begin perform public.integration_request_sync(conn);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T07 synced a connection that is not on'; end if;
  update private.integration_providers set enabled = true where key = 'mock_pms';
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.integration_set_status(conn, 'active');
  run := public.integration_request_sync(conn);
  ok := false;
  begin perform public.integration_request_sync(conn);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T07 second sync within a minute accepted'; end if;
  if (select status from public.integration_sync_runs where id = run) <> 'queued' then
    raise exception 'INTEGRATIONS TEST FAILED: T07 requested run not queued';
  end if;
  npass := npass + 1;

  -- T08 The credential needs a two-step sign-in, goes to Vault and never into the audit log
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.integration_set_credential(conn, 'cred-' || sfx);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T08 credential stored without aal2'; end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.integration_set_credential(conn, 'cred-' || sfx);
  reset role;
  select credential_secret_id into cred_id from public.integration_connections where id = conn;
  if cred_id is null
     or (select decrypted_secret from vault.decrypted_secrets where id = cred_id) <> 'cred-' || sfx then
    raise exception 'INTEGRATIONS TEST FAILED: T08 credential not in Vault';
  end if;
  if exists (select 1 from public.audit_logs where organisation_id = org_a and changes::text like '%cred-' || sfx || '%') then
    raise exception 'INTEGRATIONS TEST FAILED: T08 credential written to the audit log';
  end if;
  npass := npass + 1;

  -- T09 A run is claimed once, hands over the credential, records counts and closes
  set local role service_role;
  select * into r from public.integration_claim_run(run);
  if r.run_id is distinct from run or r.credential is distinct from 'cred-' || sfx or r.provider <> 'mock_pms' then
    reset role; raise exception 'INTEGRATIONS TEST FAILED: T09 claim did not return the run';
  end if;
  select count(*) into n from public.integration_claim_run(run);
  if n <> 0 then reset role; raise exception 'INTEGRATIONS TEST FAILED: T09 run claimed twice'; end if;
  perform public.integration_finish_run(run, 'succeeded', 12, 4, 6, 2, null, null);
  ok := false;
  begin perform public.integration_finish_run(run, 'succeeded', 1, 1, 0, 0, null, null);
  exception when raise_exception then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T09 finished a closed run'; end if;
  if not exists (select 1 from public.integration_sync_runs where id = run and status = 'succeeded'
                   and records_in = 12 and records_created = 4 and records_updated = 6 and records_skipped = 2
                   and finished_at is not null)
     or (select last_synced_at from public.integration_connections where id = conn) is null then
    raise exception 'INTEGRATIONS TEST FAILED: T09 outcome not recorded';
  end if;
  -- an overdue queued run (over 5 minutes) cannot be claimed
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, queued_at)
  values (org_a, conn, 'schedule', now() - interval '6 minutes') returning id into run2;
  set local role service_role;
  select count(*) into n from public.integration_claim_run(run2);
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS TEST FAILED: T09 overdue run claimed'; end if;
  delete from public.integration_sync_runs where id = run2;
  npass := npass + 1;

  -- T10 Failures: a timeout is retried after its back-off (not claimable before it); an auth
  -- failure marks the connection and is not retried
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (org_a, conn, 'schedule')
  returning id into run;
  set local role service_role;
  perform 1 from public.integration_claim_run(run);
  perform public.integration_finish_run(run, 'failed', 0, 0, 0, 0, 'timeout', 'no reply in 20 s');
  run2 := public.integration_retry_run(run, 60);
  select count(*) into n from public.integration_claim_run(run2);
  reset role;
  if run2 is null or n <> 0
     or (select attempt from public.integration_sync_runs where id = run2) <> 2
     or (select status from public.integration_connections where id = conn) <> 'error' then
    raise exception 'INTEGRATIONS TEST FAILED: T10 timeout retry wrong';
  end if;
  update public.integration_sync_runs set not_before = now() where id = run2;
  set local role service_role;
  select count(*) into n from public.integration_claim_run(run2);
  perform public.integration_finish_run(run2, 'failed', 0, 0, 0, 0, 'auth', null);
  run := public.integration_retry_run(run2, 60);
  reset role;
  if n <> 1 or run is not null then
    raise exception 'INTEGRATIONS TEST FAILED: T10 retry claim (%) or auth retry (%)', n, run;
  end if;
  -- a manager can still ask for a sync on a connection in error (once the minute has passed)
  update public.integration_connections set last_sync_requested_at = now() - interval '2 minutes' where id = conn;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  run := public.integration_request_sync(conn);
  reset role;
  if run is null then raise exception 'INTEGRATIONS TEST FAILED: T10 no sync on a connection in error'; end if;
  delete from public.integration_sync_runs where id = run;
  npass := npass + 1;

  -- T11 External references: the same external id maps to the first record, once
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, claimed_at)
  values (org_a, conn, 'manual', 'running', now()) returning id into run;
  set local role service_role;
  ev := gen_random_uuid();
  if public.integration_upsert_ref(run, 'reservation', 'R-1001', 'pms_booking', ev) <> ev
     or public.integration_upsert_ref(run, 'reservation', 'R-1001', 'pms_booking', gen_random_uuid()) <> ev then
    reset role; raise exception 'INTEGRATIONS TEST FAILED: T11 reference not stable';
  end if;
  reset role;
  select count(*) into n from public.integration_external_refs where connection_id = conn and external_id = 'R-1001';
  if n <> 1 then raise exception 'INTEGRATIONS TEST FAILED: T11 % references for one external id', n; end if;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select count(*) into n from public.integration_external_refs where organisation_id = org_a;
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS TEST FAILED: T11 org B sees org A references'; end if;
  npass := npass + 1;

  -- T12 Webhook intake (signing scheme v2): verified, stored once; stale, tampered (body or
  -- event type) or wrongly signed deliveries refused; one 'rejected' answer for an unknown,
  -- inactive or other-provider connection and for a bad signature; dotted delivery ids refused
  -- (the p6.1/23 vs p6/1.23 replay); a connection in another organisation does not accept this
  -- connection's signature; the payload is dropped when processed
  update private.integration_providers set enabled = true where key = 'mock_reservations';
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  secret := public.integration_rotate_webhook_secret(conn);
  reset role;
  ts := extract(epoch from now())::bigint;
  body := '{"type": "reservation.updated", "count": 3}';
  sig := 'sha256=' || encode(extensions.hmac(
           ts::text || E'\n' || 'd-1' || E'\n' || 'reservation.updated' || E'\n' || body, secret, 'sha256'), 'hex');
  sig2 := 'sha256=' || encode(extensions.hmac(
           ts::text || E'\n' || 'd-2' || E'\n' || 'reservation.updated' || E'\n' || body, secret, 'sha256'), 'hex');
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  v := public.integration_webhook_intake('mock_epos', conn, 'd-1', ts, sig, 'reservation.updated', body);
  if v <> 'disabled' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 off provider gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-1', ts, 'sha256=' || repeat('0', 64), 'reservation.updated', body);
  if v <> 'rejected' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 bad signature gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-1', ts - 600,
         'sha256=' || encode(extensions.hmac((ts - 600)::text || E'\n' || 'd-1' || E'\n' || 'reservation.updated'
                                             || E'\n' || body, secret, 'sha256'), 'hex'), 'reservation.updated', body);
  if v <> 'stale' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 stale delivery gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-1', ts, sig, 'reservation.updated', body);
  if v <> 'stored' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 good delivery gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-1', ts, sig, 'reservation.updated', body);
  if v <> 'duplicate' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 repeat delivery gave %', v; end if;
  -- tampered body, then tampered event type, under a signature that is valid for the original
  v := public.integration_webhook_intake('mock_pms', conn, 'd-2', ts, sig2, 'reservation.updated',
                                         '{"type": "reservation.updated", "count": 4}');
  if v <> 'rejected' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 tampered body gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-2', ts, sig2, 'reservation.cancelled', body);
  if v <> 'rejected' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 tampered event type gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-2', ts, sig2, 'reservation.updated', body);
  if v <> 'stored' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 untampered second delivery gave %', v; end if;
  -- the boundary replay: p6 + 1.23 is genuine; p6.1 + 23 with the same signature must fail
  v := public.integration_webhook_intake('mock_pms', conn, 'p6', ts,
         'sha256=' || encode(extensions.hmac(ts::text || E'\n' || 'p6' || E'\n' || '' || E'\n' || '1.23', secret, 'sha256'), 'hex'),
         null, '1.23');
  if v <> 'stored' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 p6 delivery gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'p6.1', ts,
         'sha256=' || encode(extensions.hmac(ts::text || E'\n' || 'p6' || E'\n' || '' || E'\n' || '1.23', secret, 'sha256'), 'hex'),
         null, '23');
  if v <> 'bad_request' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 dotted delivery id gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-9', ts, sig, 'a' || E'\n' || 'b', body);
  if v <> 'bad_request' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 event type with a newline gave %', v; end if;
  -- the same answer whatever is wrong with the connection
  v := public.integration_webhook_intake('mock_pms', conn_b, 'd-1', ts, sig, 'reservation.updated', body);
  if v <> 'rejected' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 inactive connection gave %', v; end if;
  v := public.integration_webhook_intake('mock_pms', gen_random_uuid(), 'd-1', ts, sig, 'reservation.updated', body);
  if v <> 'rejected' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 unknown connection gave %', v; end if;
  v := public.integration_webhook_intake('mock_reservations', conn, 'd-3', ts, sig, 'reservation.updated', body);
  reset role;
  if v <> 'rejected' then raise exception 'INTEGRATIONS TEST FAILED: T12 wrong provider gave %', v; end if;
  -- an active connection in org B, with its own secret, refuses org A's signature
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  secret_b := public.integration_rotate_webhook_secret(conn_b);
  perform public.integration_set_status(conn_b, 'active');
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  v := public.integration_webhook_intake('mock_pms', conn_b, 'd-1', ts, sig, 'reservation.updated', body);
  if v <> 'rejected' then reset role; raise exception 'INTEGRATIONS TEST FAILED: T12 org B accepted org A''s signature (%)', v; end if;
  v := public.integration_webhook_intake('mock_pms', conn_b, 'd-1', ts,
         'sha256=' || encode(extensions.hmac(ts::text || E'\n' || 'd-1' || E'\n' || 'reservation.updated' || E'\n' || body,
                                             secret_b, 'sha256'), 'hex'), 'reservation.updated', body);
  reset role;
  if v <> 'stored' then raise exception 'INTEGRATIONS TEST FAILED: T12 org B''s own signature gave %', v; end if;
  select count(*) into n from public.integration_webhook_events where connection_id = conn;
  if n <> 3 then raise exception 'INTEGRATIONS TEST FAILED: T12 % deliveries stored for org A', n; end if;
  select id into ev from public.integration_webhook_events where connection_id = conn and delivery_id = 'd-1';
  if (select payload->>'count' from public.integration_webhook_events where id = ev) <> '3'
     or (select event_type from public.integration_webhook_events where id = ev) <> 'reservation.updated' then
    raise exception 'INTEGRATIONS TEST FAILED: T12 stored delivery wrong';
  end if;
  set local role service_role;
  perform public.integration_finish_webhook(ev, null);
  reset role;
  if (select payload from public.integration_webhook_events where id = ev) is not null then
    raise exception 'INTEGRATIONS TEST FAILED: T12 payload kept after processing';
  end if;
  npass := npass + 1;

  -- T13 The SQL kill switch and the mock rule: with either off, a correctly signed delivery
  -- answers 'disabled' and nothing is stored
  sig := 'sha256=' || encode(extensions.hmac(ts::text || E'\n' || 'd-4' || E'\n' || '' || E'\n' || body, secret, 'sha256'), 'hex');
  update private.app_settings set value = 'off' where key = 'integrations_enabled';
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-4', ts, sig, null, body);
  reset role;
  if v <> 'disabled' then raise exception 'INTEGRATIONS TEST FAILED: T13 switch off gave %', v; end if;
  delete from private.app_settings where key = 'integrations_enabled';
  set local role anon;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-4', ts, sig, null, body);
  reset role;
  if v <> 'disabled' then raise exception 'INTEGRATIONS TEST FAILED: T13 switch absent gave %', v; end if;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on');
  update private.app_settings set value = 'off' where key = 'integrations_allow_mocks';
  set local role anon;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-4', ts, sig, null, body);
  reset role;
  if v <> 'disabled' then raise exception 'INTEGRATIONS TEST FAILED: T13 mocks refused gave %', v; end if;
  if exists (select 1 from public.integration_webhook_events where connection_id = conn and delivery_id = 'd-4') then
    raise exception 'INTEGRATIONS TEST FAILED: T13 a delivery was stored while switched off';
  end if;
  update private.app_settings set value = 'on' where key = 'integrations_allow_mocks';
  set local role anon;
  v := public.integration_webhook_intake('mock_pms', conn, 'd-4', ts, sig, null, body);
  reset role;
  if v <> 'stored' then raise exception 'INTEGRATIONS TEST FAILED: T13 switched back on gave %', v; end if;
  npass := npass + 1;

  -- T14 Who manages which connection (business-wide rule): a custom role holding only
  -- integrations.manage, with no assignment, manages business-wide connections but no property
  -- connection; once assigned to the property it sees and manages that property's connections
  insert into public.roles (organisation_id, key, name) values (org_a, 'intg_only_' || sfx, 'Integrations only')
  returning id into rid;
  insert into public.role_permissions (organisation_id, role_id, permission_key) values (org_a, rid, 'integrations.manage');
  insert into public.memberships (organisation_id, user_id, role_id) values (org_a, um, rid) returning id into ms_m;
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  conn_w := public.integration_save_connection(org_a, null, 'mock_epos', '{}'::jsonb);
  select count(*) into n from public.integration_connections where id in (conn, conn_w);
  if conn_w is null or n <> 1 then
    reset role; raise exception 'INTEGRATIONS TEST FAILED: T14 business-wide connection not managed (% visible)', n;
  end if;
  perform public.integration_set_status(conn_w, 'disabled');
  ok := false;
  begin perform public.integration_set_status(conn, 'disabled');
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS TEST FAILED: T14 managed a property connection without access'; end if;
  ok := false;
  begin perform public.integration_save_connection(org_a, loc, 'mock_epos', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS TEST FAILED: T14 saved at a property without access'; end if;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms_m, loc);
  perform set_config('request.jwt.claims', c_m, true);
  set local role authenticated;
  select count(*) into n from public.integration_connections where id = conn;
  perform public.integration_save_connection(org_a, loc, 'mock_epos', '{}'::jsonb);
  ok := false;
  begin perform public.integration_save_connection(org_b, loc_b, 'mock_epos', '{}'::jsonb);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if n <> 1 or not ok then
    raise exception 'INTEGRATIONS TEST FAILED: T14 assigned member sees % property connections, or reached org B', n;
  end if;
  npass := npass + 1;

  -- T15 Settings: secret-like keys (pwd, key, secret, token, *_key, auth_header, apiKey) and
  -- secret-like values (Bearer / Basic, URLs with user information) are refused; near misses pass
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  bad := null;
  foreach cfg in array array[
    '{"pwd": "x"}', '{"key": "x"}', '{"Secret": "x"}', '{"access_token": "x"}', '{"hotel_key": "x"}',
    '{"apiKey": "x"}', '{"auth_header": "x"}', '{"a": {"url": "https://user:pass@pms.example.test/x"}}',
    '{"h": "Bearer abc"}', '{"list": [{"h": "basic dXNlcjpwYXNz"}]}', '{"u": "ftp://user@files.example.test"}',
    -- re-review N2: separators and case normalised; more schemes; NBSP and zero-width spaces;
    -- user information without a scheme; JWTs
    '{"x-api-key": "s"}', '{"X-API-KEY": "s"}', '{"accesskey": "s"}', '{"ACCESSKEY": "s"}', '{"access-key": "s"}',
    '{"pass": "s"}', '{"passphrase": "s"}', '{"authorization": "s"}', '{"auth": "s"}', '{"X-Auth": "s"}',
    '{"cookie": "s"}', '{"session": "s"}', '{"sessionId": "s"}', '{"jwt": "s"}', '{"clientKey": "s"}',
    '{"to\u200bken": "s"}',
    '{"h": "Token abc"}', '{"h": "Digest abc"}', '{"h": "Negotiate abc"}', '{"h": "Bearer\u00a0abc"}',
    '{"h": "Basic\u202fabc"}', '{"h": "Bearer\u200babc"}', '{"h": "\u00a0Bearer abc"}',
    '{"u": "//u:p@pms.example.test"}', '{"u": "//u@pms.example.test"}', '{"u": "u:p@pms.example.test"}',
    '{"u": "HTTPS://u:p@pms.example.test"}', '{"t": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig"}'
  ]::jsonb[] loop
    ok := false;
    begin perform public.integration_save_connection(org_a, loc, 'mock_accounting', cfg);
    exception when raise_exception then ok := true; end;
    if not ok then bad := coalesce(bad || '; ', '') || cfg::text; end if;
  end loop;
  if bad is not null then reset role; raise exception 'INTEGRATIONS TEST FAILED: T15 accepted %', bad; end if;
  foreach cfg in array array[
    '{"property_code": "A1", "monkey": "x", "keyboard_layout": "uk", "keys_total": 3}',
    '{"base_url": "https://pms.example.test/a@b", "note": "basically fine", "passenger_count": 2}',
    '{"contact": "ops@hotel.example.test", "keyboard": "uk", "keys": ["a", "b"]}'
  ]::jsonb[] loop
    begin perform public.integration_save_connection(org_a, loc, 'mock_accounting', cfg);
    exception when raise_exception then bad := coalesce(bad || '; ', '') || cfg::text; end;
  end loop;
  reset role;
  if bad is not null then raise exception 'INTEGRATIONS TEST FAILED: T15 refused harmless settings %', bad; end if;
  npass := npass + 1;

  -- T16 Stuck runs: a retry is not blocked by runs that can no longer be claimed or finished;
  -- the sweep closes them with a reason and marks an active connection as in error, and
  -- leaves live runs alone
  update public.integration_sync_runs set status = 'succeeded', finished_at = now()
  where connection_id = conn and status in ('queued', 'running');
  update public.integration_connections set status = 'active' where id = conn;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, error_code, finished_at)
  values (org_a, conn, 'schedule', 'failed', 'timeout', now()) returning id into run;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, queued_at)
  values (org_a, conn, 'schedule', now() - interval '6 minutes') returning id into run2;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, claimed_at)
  values (org_a, conn, 'schedule', 'running', now() - interval '20 minutes') returning id into ev;
  set local role service_role;
  hook_id := public.integration_retry_run(run, 0);
  reset role;
  if hook_id is null then raise exception 'INTEGRATIONS TEST FAILED: T16 stuck runs blocked the retry'; end if;
  set local role service_role;
  cred_id := public.integration_retry_run(run, 0);
  reset role;
  if cred_id is not null then raise exception 'INTEGRATIONS TEST FAILED: T16 retried while a live retry was queued'; end if;
  n := private.integration_sweep_runs();
  if n < 2
     or not exists (select 1 from public.integration_sync_runs where id = run2 and status = 'cancelled'
                      and finished_at is not null and error_detail = 'not claimed in time')
     or not exists (select 1 from public.integration_sync_runs where id = ev and status = 'failed'
                      and error_code = 'timeout' and error_detail = 'worker did not finish')
     or (select status from public.integration_sync_runs where id = hook_id) <> 'queued'
     or (select status from public.integration_connections where id = conn) <> 'error' then
    raise exception 'INTEGRATIONS TEST FAILED: T16 sweep closed % runs wrongly', n;
  end if;
  -- re-review N1: once its retry has finished, the same failed run is never retried again,
  -- however often a worker asks, so a failure chain cannot grow beyond 5 runs
  update public.integration_sync_runs set status = 'cancelled', finished_at = now() where id = hook_id;
  set local role service_role;
  cred_id := public.integration_retry_run(run, 0);
  reset role;
  if cred_id is not null
     or (select count(*) from public.integration_sync_runs where retry_of = run) <> 1
     or (select retry_of from public.integration_sync_runs where id = hook_id) is distinct from run then
    raise exception 'INTEGRATIONS TEST FAILED: T16 a failed run was retried twice';
  end if;
  -- the attempt cap: a run at attempt 5 (with no retry yet) is never retried
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, status, error_code, finished_at, attempt)
  values (org_a, conn, 'retry', 'failed', 'timeout', now(), 5) returning id into run;
  set local role service_role;
  cred_id := public.integration_retry_run(run, 0);
  reset role;
  if cred_id is not null then raise exception 'INTEGRATIONS TEST FAILED: T16 retried past 5 attempts'; end if;
  npass := npass + 1;

  -- T17 Housekeeping is scheduled: the sweep every 10 minutes (from :08) and the purge daily
  if not exists (select 1 from cron.job where jobname = 'integrations-sweep' and schedule = '8,18,28,38,48,58 * * * *'
                   and command = 'select private.integration_sweep_runs()')
     or not exists (select 1 from cron.job where jobname = 'integrations-purge'
                      and command = 'select private.integration_purge()') then
    raise exception 'INTEGRATIONS TEST FAILED: T17 sweep or purge not scheduled';
  end if;
  npass := npass + 1;

  -- T18 Deleting a connection needs a two-step sign-in, then removes its Vault secrets and history
  select credential_secret_id, webhook_secret_id into cred_id, hook_id from public.integration_connections where id = conn;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  ok := false;
  begin perform public.integration_delete_connection(conn);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from public.integration_connections where id = conn)
     or not exists (select 1 from vault.secrets where id = hook_id) then
    raise exception 'INTEGRATIONS TEST FAILED: T18 deleted at a one-step sign-in';
  end if;
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.integration_delete_connection(conn);
  reset role;
  if exists (select 1 from vault.secrets where id in (cred_id, hook_id))
     or exists (select 1 from public.integration_sync_runs where connection_id = conn)
     or exists (select 1 from public.integration_webhook_events where connection_id = conn)
     or exists (select 1 from public.integration_external_refs where connection_id = conn) then
    raise exception 'INTEGRATIONS TEST FAILED: T18 secrets or history left behind';
  end if;
  npass := npass + 1;

  raise exception 'INTEGRATIONS FRAMEWORK TESTS PASSED (%/18)', npass;
end;
$t$;
