-- Taventra Hub · Integration sync jobs and the mock-only sync worker (20261209410000–410200).
-- Every queued sync run puts one job of kind integration.sync.<provider> on the job queue
-- (private.jobs), in the run's own organisation; nobody signed in can reach the queue, so a
-- sync can be requested only through integration_request_sync, which checks the caller.
-- The worker's functions are for the service role only. They claim through
-- private.claim_jobs, and claim nothing (jobs untouched) while the integrations_enabled kill
-- switch is off, the provider is switched off, mocks are not allowed, or the provider is not
-- a mock. The settings screen's two read functions answer integrations.manage holders only.
-- Review fixes (20261209410300): Sync now is refused and nothing is queued while the kill
-- switch is off; the sweep and the claim retire queued jobs whose run is closed, overdue or gone.
-- Nothing is granted to anon.
-- Self-rolling-back. success → "INTEGRATIONS SYNC JOBS TESTS PASSED (13/13)". Development database only.
do $t$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; ms uuid;
  conn uuid; conn_b uuid; conn_r uuid; run uuid; run2 uuid; run_b uuid; run_r uuid; run_x uuid; run_y uuid;
  other bigint;
  n int; ok boolean; npass int := 0; bad text; v text;
  j private.jobs;
  r record;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_o2 text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_s text := json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text;
  c_b text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  -- S01 Nothing to anon; the worker functions are for the service role only; the queue is
  -- closed to everyone signed in
  select string_agg(n2.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname in ('public', 'private')
    and p.proname in ('integration_overview', 'integration_connection_secrets', 'integration_sync_worker_status',
                      'integration_claim_sync_jobs', 'integration_complete_sync_job', 'integration_fail_sync_job',
                      'integration_enqueue_sync_job', 'enqueue_job', 'claim_jobs', 'complete_job', 'fail_job')
    and has_function_privilege('anon', p.oid, 'execute');
  if bad is not null then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S01 anon can execute %', bad; end if;
  select count(*) into n from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname = 'public'
    and p.proname in ('integration_overview', 'integration_connection_secrets', 'integration_sync_worker_status',
                      'integration_claim_sync_jobs', 'integration_complete_sync_job', 'integration_fail_sync_job');
  if n <> 6 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S01 expected 6 new functions, found %', n; end if;
  select string_agg(n2.nspname || '.' || p.proname, ', ') into bad
  from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname in ('public', 'private')
    and p.proname in ('integration_sync_worker_status', 'integration_claim_sync_jobs', 'integration_complete_sync_job',
                      'integration_fail_sync_job', 'integration_enqueue_sync_job', 'enqueue_job', 'claim_jobs',
                      'complete_job', 'fail_job')
    and has_function_privilege('authenticated', p.oid, 'execute');
  if bad is not null then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S01 signed-in users can execute %', bad; end if;
  if not has_function_privilege('service_role', 'public.integration_claim_sync_jobs(text, integer, text[])', 'execute')
     or not has_function_privilege('service_role', 'public.integration_sync_worker_status()', 'execute') then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S01 the service role cannot run the worker';
  end if;
  if has_table_privilege('anon', 'private.jobs', 'select,insert,update,delete')
     or has_table_privilege('authenticated', 'private.jobs', 'select,insert,update,delete') then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S01 the job queue is reachable when signed in';
  end if;
  -- every definer function added here has an empty search_path
  select string_agg(p.proname, ', ') into bad
  from pg_proc p join pg_namespace n2 on n2.oid = p.pronamespace
  where n2.nspname in ('public', 'private') and p.prosecdef
    and p.proname in ('integration_overview', 'integration_connection_secrets', 'integration_sync_worker_status',
                      'integration_claim_sync_jobs', 'integration_complete_sync_job', 'integration_fail_sync_job',
                      'integration_enqueue_sync_job')
    and not coalesce(p.proconfig @> array['search_path=""'], false);
  if bad is not null then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S01 search_path not empty on %', bad; end if;
  npass := npass + 1;

  -- Fixture: two businesses, a team member at org A's site, mock PMS connections in both
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'isj-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, us, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('Sync Jobs Org A', 'isj-a-' || sfx, '{hotel}', 'Site A1');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('Sync Jobs Org B', 'isj-b-' || sfx, '{hotel}', 'Site B1');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.memberships (organisation_id, user_id, role_id)
  select org_a, us, r2.id from public.roles r2 where r2.organisation_id = org_a and r2.key = 'team_member';
  select id into ms from public.memberships where organisation_id = org_a and user_id = us;
  insert into public.employee_assignments (organisation_id, membership_id, location_id) values (org_a, ms, loc);

  insert into private.app_settings (key, value) values ('integrations_enabled', 'on'), ('integrations_allow_mocks', 'on')
  on conflict (key) do update set value = excluded.value;
  update private.integration_providers set enabled = true where key = 'mock_pms';
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  conn := public.integration_save_connection(org_a, loc, 'mock_pms', '{"reference": "A1"}'::jsonb);
  perform public.integration_set_status(conn, 'active');
  reset role;
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  conn_b := public.integration_save_connection(org_b, null, 'mock_pms', '{"reference": "B"}'::jsonb);
  perform public.integration_set_status(conn_b, 'active');
  reset role;

  -- S02 Sync now queues exactly one job, in the connection's own business, with ids only
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  run := public.integration_request_sync(conn);
  reset role;
  select * into j from private.jobs where idempotency_key = 'integration.sync:' || run;
  if j.id is null or j.kind <> 'integration.sync.mock_pms' or j.organisation_id is distinct from org_a
     or j.status <> 'queued' or j.attempts <> 0
     or j.payload <> jsonb_build_object('run_id', run, 'connection_id', conn) then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S02 job not queued as expected (%)', row_to_json(j);
  end if;
  select count(*) into n from private.jobs where payload ->> 'run_id' = run::text;
  if n <> 1 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S02 % jobs for one run', n; end if;
  npass := npass + 1;

  -- S03 Cross-tenant: org B's owner cannot queue a sync (or a job) for org A's connection; a
  -- team member cannot either; org B's own sync lands in org B
  perform set_config('request.jwt.claims', c_b, true);
  set local role authenticated;
  ok := false;
  begin perform public.integration_request_sync(conn);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S03 org B queued a sync for org A'; end if;
  run_b := public.integration_request_sync(conn_b);
  reset role;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform public.integration_request_sync(conn);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S03 a team member queued a sync'; end if;
  select count(*) into n from private.jobs where organisation_id = org_a and kind like 'integration.sync.%';
  if n <> 1 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S03 org A has % sync jobs, expected 1', n; end if;
  if (select organisation_id from private.jobs where idempotency_key = 'integration.sync:' || run_b) is distinct from org_b then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S03 org B''s job not in org B';
  end if;
  npass := npass + 1;

  -- S04 Signed-in users cannot reach the queue directly, even with integrations.manage
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  ok := false;
  begin perform 1 from private.jobs;
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S04 jobs readable'; end if;
  ok := false;
  begin perform private.enqueue_job('integration.sync.mock_pms', '{}'::jsonb, null, org_b);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S04 enqueue_job callable'; end if;
  ok := false;
  begin perform 1 from public.integration_claim_sync_jobs('intruder', 10, null);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S04 a signed-in user claimed jobs'; end if;
  npass := npass + 1;

  -- S05 Kill switch off: the worker reports it is off and claims nothing; jobs are untouched
  update private.app_settings set value = 'off' where key = 'integrations_enabled';
  set local role service_role;
  select * into r from public.integration_sync_worker_status();
  if r.enabled then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S05 worker on with the kill switch off'; end if;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 10, null);
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S05 claimed % jobs with the kill switch off', n; end if;
  if exists (select 1 from private.jobs where kind like 'integration.sync.%'
               and (status <> 'queued' or attempts <> 0 or locked_by is not null or locked_until is not null)) then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S05 a job was touched with the kill switch off';
  end if;
  -- absent counts as off too
  delete from private.app_settings where key = 'integrations_enabled';
  set local role service_role;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 10, null);
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S05 claimed with the kill switch absent'; end if;
  insert into private.app_settings (key, value) values ('integrations_enabled', 'on');
  npass := npass + 1;

  -- S06 Provider off, or mocks not allowed: nothing claimed, jobs untouched
  update private.integration_providers set enabled = false where key = 'mock_pms';
  set local role service_role;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 10, null);
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S06 claimed for a provider that is off'; end if;
  update private.integration_providers set enabled = true where key = 'mock_pms';
  update private.app_settings set value = 'off' where key = 'integrations_allow_mocks';
  set local role service_role;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 10, null);
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S06 claimed a mock while mocks are refused'; end if;
  update private.app_settings set value = 'on' where key = 'integrations_allow_mocks';
  -- a worker whose deployment allows only other providers claims none of these jobs
  set local role service_role;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 10, array['integration.sync.mock_epos']);
  reset role;
  if n <> 0 then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S06 claimed a provider the worker did not ask for'; end if;
  if exists (select 1 from private.jobs where kind like 'integration.sync.%'
               and (status <> 'queued' or attempts <> 0 or locked_by is not null)) then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S06 a job was touched while refused';
  end if;
  npass := npass + 1;

  -- S07 Mock providers only: a job for a real provider (here RezLynx, switched on just for this
  -- check) is never claimed by this worker
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  conn_r := public.integration_save_connection(org_a, null, 'rezlynx', '{"siteId": "S1"}'::jsonb);
  reset role;
  update private.integration_providers set enabled = true where key = 'rezlynx';
  update public.integration_connections set status = 'active' where id = conn_r;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger)
  values (org_a, conn_r, 'schedule') returning id into run_r;
  if (select kind from private.jobs where idempotency_key = 'integration.sync:' || run_r) <> 'integration.sync.rezlynx' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S07 no job for the scheduled run';
  end if;
  set local role service_role;
  select r2.kinds into v from (select array_to_string(kinds, ',') as kinds from public.integration_sync_worker_status()) r2;
  -- asking for the real provider by name claims nothing (and touches nothing)
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 50, array['integration.sync.rezlynx']);
  if n <> 0 then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S07 claimed RezLynx when asked by name'; end if;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 50, null) c where c.provider = 'rezlynx';
  reset role;
  if n <> 0 or v like '%rezlynx%' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S07 the mock worker took a real provider''s job (kinds %)', v;
  end if;
  if (select status from private.jobs where idempotency_key = 'integration.sync:' || run_r) <> 'queued' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S07 the RezLynx job was touched';
  end if;
  update private.integration_providers set enabled = false where key = 'rezlynx';
  -- the claim above (S07) took the two mock jobs; put them back for S08
  update private.jobs set status = 'queued', attempts = 0, locked_by = null, locked_until = null
  where kind = 'integration.sync.mock_pms';
  npass := npass + 1;

  -- S08 When everything is on, the worker claims the mock jobs through the queue (once), and
  -- can complete or fail only integration sync jobs
  set local role service_role;
  select * into r from public.integration_sync_worker_status();
  if not r.enabled or r.kinds <> array['integration.sync.mock_pms'] then
    reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 worker status % %', r.enabled, r.kinds;
  end if;
  select count(*) into n from public.integration_claim_sync_jobs('worker-1', 10, null) c
  where c.run_id in (run, run_b) and c.provider = 'mock_pms' and c.attempts = 1;
  if n <> 2 then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 claimed % of 2 mock jobs', n; end if;
  select count(*) into n from public.integration_claim_sync_jobs('worker-2', 10, null);
  if n <> 0 then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 a job was claimed twice'; end if;
  reset role;
  select id into j.id from private.jobs where idempotency_key = 'integration.sync:' || run;
  set local role service_role;
  if not public.integration_complete_sync_job(j.id, 'worker-1')
     or public.integration_complete_sync_job(j.id, 'worker-1') then
    reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 complete not single-use';
  end if;
  reset role;
  select id into j.id from private.jobs where idempotency_key = 'integration.sync:' || run_b;
  set local role service_role;
  v := public.integration_fail_sync_job(j.id, 'worker-1', 'store unavailable', true);
  if v <> 'queued' then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 failed job is %', v; end if;
  reset role;
  if (select run_after from private.jobs where id = j.id) <= now() then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 retry without back-off';
  end if;
  other := private.enqueue_job('metrics.rollup_test', '{}'::jsonb, 'isj-other-' || sfx, org_a);
  update private.jobs set status = 'running', locked_by = 'worker-1', attempts = 1 where id = other;
  set local role service_role;
  ok := public.integration_complete_sync_job(other, 'worker-1');
  v := public.integration_fail_sync_job(other, 'worker-1', 'x', false);
  reset role;
  if ok or v is not null or (select status from private.jobs where id = other) <> 'running' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S08 the worker touched a job of another kind';
  end if;
  npass := npass + 1;

  -- S09 A retry queued by integration_retry_run gets its own job, due after its back-off
  -- (the S02 run is closed first: an open run blocks a retry)
  update public.integration_sync_runs set status = 'cancelled', finished_at = now() where id = run;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (org_a, conn, 'schedule')
  returning id into run2;
  set local role service_role;
  perform 1 from public.integration_claim_run(run2);
  perform public.integration_finish_run(run2, 'failed', 0, 0, 0, 0, 'timeout', null);
  run := public.integration_retry_run(run2, 120);
  reset role;
  select * into j from private.jobs where idempotency_key = 'integration.sync:' || run;
  if j.id is null or j.run_after < now() + interval '119 seconds' or j.organisation_id <> org_a then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S09 retry job missing or due too early';
  end if;
  npass := npass + 1;

  -- S10 The settings screen's reads: integrations.manage holders of that business only
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  perform public.integration_set_credential(conn, 'cred-' || sfx);
  select count(*) into n from public.integration_overview(org_a);
  if n <> 13 then
    reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S10 overview lists % providers', n;
  end if;
  select * into r from public.integration_overview(org_a) o where o.provider = 'mock_pms';
  if not r.is_mock or not r.provider_enabled or not r.platform_on or not r.mocks_allowed then
    reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S10 overview flags wrong for mock_pms';
  end if;
  select count(*) into n from public.integration_connection_secrets(org_a) s
  where s.connection_id = conn and s.has_credential and not s.has_signing_secret;
  if n <> 1 then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S10 credential flag wrong'; end if;
  ok := false;
  begin perform 1 from public.integration_overview(org_b);
  exception when insufficient_privilege then ok := true; end;
  if not ok then reset role; raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S10 overview of another business'; end if;
  ok := false;
  begin perform 1 from public.integration_connection_secrets(org_b);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S10 secret flags of another business'; end if;
  perform set_config('request.jwt.claims', c_s, true);
  set local role authenticated;
  ok := false;
  begin perform 1 from public.integration_overview(org_a);
  exception when insufficient_privilege then ok := true; end;
  reset role;
  if not ok then raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S10 a team member read the overview'; end if;
  npass := npass + 1;

  -- S11 Kill switch off (review I1): Sync now is refused with its own hint and queues
  -- nothing, and a run queued any other way puts no job on the queue
  update public.integration_connections set last_sync_requested_at = now() - interval '2 minutes' where id = conn;
  update private.app_settings set value = 'off' where key = 'integrations_enabled';
  select count(*) into n from private.jobs where organisation_id = org_a and kind like 'integration.sync.%';
  perform set_config('request.jwt.claims', c_o2, true);
  set local role authenticated;
  v := null;
  begin perform public.integration_request_sync(conn);
  exception when raise_exception then get stacked diagnostics v = pg_exception_hint; end;
  reset role;
  if v is distinct from 'integration_platform_off' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S11 Sync now accepted with the kill switch off (hint %)', v;
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (org_a, conn, 'schedule')
  returning id into run_x;
  if exists (select 1 from private.jobs where idempotency_key = 'integration.sync:' || run_x)
     or (select count(*) from private.jobs where organisation_id = org_a and kind like 'integration.sync.%') <> n then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S11 a job was queued with the kill switch off';
  end if;
  delete from public.integration_sync_runs where id = run_x;
  update private.app_settings set value = 'on' where key = 'integrations_enabled';
  npass := npass + 1;

  -- S12 The sweep retires queued sync jobs whose run is closed, overdue or gone (connection
  -- deleted); a job whose run can still run is left alone; retired jobs are then purged
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (org_a, conn, 'schedule')
  returning id into run_x;
  update public.integration_sync_runs set status = 'cancelled', finished_at = now() where id = run_x;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, queued_at)
  values (org_a, conn, 'schedule', now() - interval '6 minutes') returning id into run_y;
  delete from public.integration_connections where id = conn_b;
  perform private.integration_sweep_runs();
  select string_agg(r2.k || '=' || coalesce(j2.status, 'missing'), ', ') into bad
  from (values (run_x::text), (run_y::text), (run_b::text)) r2(k)
  left join private.jobs j2 on j2.idempotency_key = 'integration.sync:' || r2.k
  where j2.status is distinct from 'done';
  if bad is not null then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S12 jobs not retired: %', bad;
  end if;
  if (select status from private.jobs where idempotency_key = 'integration.sync:' || run) <> 'queued'
     or (select status from private.jobs where idempotency_key = 'integration.sync:' || run_r) <> 'queued' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S12 a job whose run can still run was retired';
  end if;
  update private.jobs set finished_at = now() - interval '15 days'
  where idempotency_key in ('integration.sync:' || run_x, 'integration.sync:' || run_y, 'integration.sync:' || run_b);
  perform private.purge_jobs();
  if exists (select 1 from private.jobs
             where idempotency_key in ('integration.sync:' || run_x, 'integration.sync:' || run_y, 'integration.sync:' || run_b)) then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S12 retired jobs not purged';
  end if;
  npass := npass + 1;

  -- S13 The claim retires (never returns) a due job whose run has already closed, so a slower
  -- worker schedule cannot leave such jobs behind (review I2)
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger) values (org_a, conn, 'schedule')
  returning id into run_x;
  update public.integration_sync_runs set status = 'cancelled', finished_at = now() where id = run_x;
  set local role service_role;
  select count(*) into n from public.integration_claim_sync_jobs('worker-3', 10, null) c where c.run_id = run_x;
  reset role;
  if n <> 0 or (select status from private.jobs where idempotency_key = 'integration.sync:' || run_x) <> 'done' then
    raise exception 'INTEGRATIONS SYNC JOBS TEST FAILED: S13 a closed run''s job was claimed or left queued (%)', n;
  end if;
  npass := npass + 1;

  raise exception 'INTEGRATIONS SYNC JOBS TESTS PASSED (%/13)', npass;
end;
$t$;
