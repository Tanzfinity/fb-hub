-- Taventra Hub · Hotel PMS (Guestline RezLynx) tests, Task 2: the sync queue, practice
-- figures, the single-use job claim, the figure writer, failures and failure alerts, and
-- Sync now. Practice connections are filled straight away in SQL; live connections get a
-- queued job that only the service role can claim, once, within 5 minutes, while the
-- connection is still enabled and live. Only the service role can claim, write or fail a
-- job. The Edge Function address setting is removed for the block, so no network call is
-- made. Unfinished jobs are expired into an error (T11-T12). Self-rolling-back.
-- success → "PMS SYNC TESTS PASSED (13/13)". Development database only.
do $t$
declare
  -- uo: owner of org A (practice property); ub: owner of org B (live property)
  uo uuid := gen_random_uuid(); ub uuid := gen_random_uuid();
  sfx text := substr(md5(random()::text), 1, 8);
  org_a uuid; org_b uuid; loc uuid; loc_b uuid; conn uuid; conn_b uuid; job uuid; job2 uuid;
  today date := (now() at time zone 'Europe/London')::date;
  n int; m int; ok boolean; npass int := 0; msg text; hnt text;
  pw text; ws date; we date; cid uuid; ts timestamptz;
  snap1 jsonb; snap2 jsonb; days jsonb;
  c_o text := json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal1')::text;
  c_b2 text := json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  -- No network calls from this block: the Edge Function address is unset (rolled back)
  delete from private.app_settings where key = 'functions_base_url';

  -- Fixture: two organisations with every available module granted and pms switched on
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select x, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
         'pmssync-' || substr(x::text, 1, 8) || '-' || sfx || '@example.test', now(), now(), now()
  from unnest(array[uo, ub]) as x;
  insert into public.access_grants (email) select email from auth.users where email like '%' || sfx || '%' on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  select id into org_a from public.create_organisation('PMS Sync Org A', 'pmssync-a-' || sfx, '{hotel}', 'Site A1');
  select id into loc from public.locations where organisation_id = org_a;
  reset role;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  select id into org_b from public.create_organisation('PMS Sync Org B', 'pmssync-b-' || sfx, '{hotel}', 'Site B1');
  select id into loc_b from public.locations where organisation_id = org_b;
  reset role;
  insert into public.subscription_entitlements (organisation_id, kind, module_key, source)
  select o, 'module', m2.key, 'manual' from unnest(array[org_a, org_b]) o cross join public.modules m2
  where m2.status = 'available';
  insert into public.organisation_modules (organisation_id, module_key)
  select o, 'pms' from unnest(array[org_a, org_b]) o on conflict do nothing;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  conn := public.pms_save_connection(loc, 'practice', null, null, null, null, null, 80);
  reset role;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  conn_b := public.pms_save_connection(loc_b, 'live', 'SITEB', 7, 'OPSB', 'Sekret-pms-2', 'rezlynx_gateway', 50);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);

  -- T01 The hourly queue fills a practice property straight away: 14 London days from today,
  -- source practice, status ok. A live property gets one queued job and no figures. A second
  -- run within 55 minutes changes nothing.
  perform private.pms_queue_sync();
  select count(*), min(day), max(day) into n, ws, we from public.pms_daily_figures
  where location_id = loc and source = 'practice';
  if n <> 14 or ws <> today or we <> today + 13 then
    raise exception 'PMS SYNC TEST FAILED: T01 practice rows % from % to %', n, ws, we;
  end if;
  if (select last_status from public.pms_connections where id = conn) is distinct from 'ok'
     or (select last_synced_at from public.pms_connections where id = conn) is null then
    raise exception 'PMS SYNC TEST FAILED: T01 practice connection not marked ok';
  end if;
  select count(*) into n from private.pms_sync_jobs where connection_id = conn_b and claimed_at is null;
  if n <> 1 or exists (select 1 from public.pms_daily_figures where location_id = loc_b) then
    raise exception 'PMS SYNC TEST FAILED: T01 live connection: % jobs, figures written', n;
  end if;
  if exists (select 1 from private.pms_sync_jobs where connection_id = conn) then
    raise exception 'PMS SYNC TEST FAILED: T01 practice connection got a job';
  end if;
  select jsonb_agg(to_jsonb(f) order by f.day) into snap1 from public.pms_daily_figures f where f.location_id = loc;
  update public.pms_connections set last_synced_at = now() - interval '30 minutes' where id = conn;
  perform private.pms_queue_sync();
  select jsonb_agg(to_jsonb(f) order by f.day) into snap2 from public.pms_daily_figures f where f.location_id = loc;
  if snap1 is distinct from snap2
     or (select last_synced_at from public.pms_connections where id = conn) <> now() - interval '30 minutes'
     or (select count(*) from private.pms_sync_jobs where connection_id = conn_b) <> 1 then
    raise exception 'PMS SYNC TEST FAILED: T01 a second run within 55 minutes changed something';
  end if;
  npass := npass + 1;

  -- T02 Practice figures are the same on every run, stay within rooms to sell, and peak on
  -- Friday and Saturday nights
  select jsonb_agg(to_jsonb(f) - 'synced_at' order by f.day) into snap1 from public.pms_daily_figures f where f.location_id = loc;
  perform private.pms_fill_practice(conn);
  select jsonb_agg(to_jsonb(f) - 'synced_at' order by f.day) into snap2 from public.pms_daily_figures f where f.location_id = loc;
  if snap1 is distinct from snap2 then
    raise exception 'PMS SYNC TEST FAILED: T02 practice figures differ between runs';
  end if;
  if exists (select 1 from public.pms_daily_figures where location_id = loc
             and (inhouse_rooms > 80 or inhouse_rooms < 1 or departures_left_rooms > departures_rooms
                  or occupancy_pct is distinct from least(round(100.0 * inhouse_rooms / 80, 1), 999.9))) then
    raise exception 'PMS SYNC TEST FAILED: T02 practice figures outside rooms to sell';
  end if;
  if (select avg(inhouse_rooms) from public.pms_daily_figures where location_id = loc and extract(isodow from day) in (5, 6))
     <= (select avg(inhouse_rooms) from public.pms_daily_figures where location_id = loc and extract(isodow from day) between 1 and 4) then
    raise exception 'PMS SYNC TEST FAILED: T02 no Friday and Saturday peak';
  end if;
  npass := npass + 1;

  -- T03 Only the service role can claim, write or fail a job: signed-in users and anonymous
  -- visitors get 42501; the queue, practice, alert and purge functions are not callable at all
  foreach msg in array array['authenticated', 'anon'] loop
    perform set_config('request.jwt.claims', c_b2, true);
    execute format('set local role %I', msg);
    ok := false;
    begin perform public.pms_claim_job(gen_random_uuid());
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'PMS SYNC TEST FAILED: T03 % claimed a job', msg; end if;
    ok := false;
    begin perform public.pms_write_figures(gen_random_uuid(), '[]'::jsonb, false);
    exception when insufficient_privilege then ok := true; end;
    if not ok then reset role; raise exception 'PMS SYNC TEST FAILED: T03 % wrote figures', msg; end if;
    ok := false;
    begin perform public.pms_fail_job(gen_random_uuid(), 'auth');
    exception when insufficient_privilege then ok := true; end;
    reset role;
    if not ok then raise exception 'PMS SYNC TEST FAILED: T03 % failed a job', msg; end if;
  end loop;
  perform set_config('request.jwt.claims', '{}', true);
  if not has_function_privilege('service_role', 'public.pms_claim_job(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.pms_write_figures(uuid, jsonb, boolean)', 'execute')
     or not has_function_privilege('service_role', 'public.pms_fail_job(uuid, text)', 'execute') then
    raise exception 'PMS SYNC TEST FAILED: T03 service role cannot run the job functions';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
             cross join unnest(array['anon', 'authenticated']) r(role_name)
             where ((s.nspname = 'public' and p.proname in ('pms_claim_job', 'pms_write_figures', 'pms_fail_job'))
                    or (s.nspname = 'private' and p.proname in ('pms_queue_sync', 'pms_fill_practice', 'pms_alert_failures', 'pms_purge', 'pms_expire_jobs')))
               and has_function_privilege(r.role_name, p.oid, 'execute')) then
    raise exception 'PMS SYNC TEST FAILED: T03 a sync function is executable by signed-in users or anon';
  end if;
  npass := npass + 1;

  -- T04 As the service role: an unknown job gives nothing; the queued job gives one row with
  -- the decrypted password and the 14-day window, once
  select id into job from private.pms_sync_jobs where connection_id = conn_b;
  set local role service_role;
  select count(*) into n from public.pms_claim_job(gen_random_uuid());
  if n <> 0 then reset role; raise exception 'PMS SYNC TEST FAILED: T04 unknown job claimed'; end if;
  select c.connection_id, c.password, c.window_start, c.window_end into cid, pw, ws, we from public.pms_claim_job(job) c;
  get diagnostics n = row_count;
  if n <> 1 or cid <> conn_b or pw is distinct from 'Sekret-pms-2' or ws <> today or we <> today + 13 then
    reset role; raise exception 'PMS SYNC TEST FAILED: T04 claim returned % rows (window % to %)', n, ws, we;
  end if;
  select count(*) into n from public.pms_claim_job(job);
  reset role;
  if n <> 0 then raise exception 'PMS SYNC TEST FAILED: T04 job claimed twice'; end if;
  if exists (select 1 from private.pms_sync_log l where to_jsonb(l)::text like '%Sekret-pms-2%') then
    raise exception 'PMS SYNC TEST FAILED: T04 password written to the sync log';
  end if;
  npass := npass + 1;

  -- T05 A job queued more than 5 minutes ago cannot be claimed
  insert into private.pms_sync_jobs (connection_id, queued_at) values (conn_b, now() - interval '6 minutes')
  returning id into job2;
  set local role service_role;
  select count(*) into n from public.pms_claim_job(job2);
  reset role;
  if n <> 0 then raise exception 'PMS SYNC TEST FAILED: T05 stale job claimed'; end if;
  npass := npass + 1;

  -- T06 Writing needs a claimed job and a valid list of days (a day outside the window or
  -- a repeated day is refused, 22023); with both, the window is replaced: days sent are
  -- upserted, window days left out lose their old row (a day with no bookings), days outside
  -- the window are kept; occupancy is computed (capped at 999.9), the status is partial, and
  -- the job is finished
  perform private.pms_queue_sync(conn_b);
  select id into job2 from private.pms_sync_jobs where connection_id = conn_b and claimed_at is null
  order by queued_at desc limit 1;
  select jsonb_agg(jsonb_build_object('day', today + d, 'arrivals_rooms', 3, 'arrivals_guests', 5,
           'departures_rooms', 2, 'departures_guests', 4, 'departures_left_rooms', 1,
           'inhouse_rooms', case when d = 13 then 600 else 20 + d end, 'inhouse_guests', 35))
  into days from generate_series(0, 13) d;
  select jsonb_agg(x) into snap1 from jsonb_array_elements(days) x where x ->> 'day' <> (today + 5)::text;
  insert into public.pms_daily_figures (organisation_id, location_id, day, arrivals_rooms, arrivals_guests,
    departures_rooms, departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests, occupancy_pct, source, synced_at)
  values (org_b, loc_b, today + 5, 9, 9, 9, 9, 9, 9, 9, null, 'rezlynx', now() - interval '1 day'),
         (org_b, loc_b, today - 1, 9, 9, 9, 9, 9, 9, 9, null, 'rezlynx', now() - interval '1 day');
  set local role service_role;
  ok := false;
  begin perform public.pms_write_figures(job2, snap1, true);
  exception when sqlstate 'P0001' then ok := true; end;
  if not ok then reset role; raise exception 'PMS SYNC TEST FAILED: T06 wrote without a claim'; end if;
  ok := false;
  begin perform public.pms_write_figures(job2, snap1 || jsonb_build_array((snap1 -> 0) || jsonb_build_object('day', today + 20)), true);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'PMS SYNC TEST FAILED: T06 day outside the window accepted'; end if;
  ok := false;
  begin perform public.pms_write_figures(job2, snap1 || jsonb_build_array(snap1 -> 0), true);
  exception when sqlstate '22023' then ok := true; end;
  if not ok then reset role; raise exception 'PMS SYNC TEST FAILED: T06 repeated day accepted'; end if;
  perform 1 from public.pms_claim_job(job2);
  perform public.pms_write_figures(job2, snap1, true);
  ok := false;
  begin perform public.pms_write_figures(job2, days, false);
  exception when sqlstate 'P0001' then ok := true; end;
  reset role;
  if not ok then raise exception 'PMS SYNC TEST FAILED: T06 wrote twice with one job'; end if;
  select count(*) into n from public.pms_daily_figures where location_id = loc_b and source = 'rezlynx'
    and day between today and today + 13 and organisation_id = org_b;
  if n <> 13 or exists (select 1 from public.pms_daily_figures where location_id = loc_b and day = today + 5) then
    raise exception 'PMS SYNC TEST FAILED: T06 window not replaced: % rows, left-out day kept %', n,
      exists (select 1 from public.pms_daily_figures where location_id = loc_b and day = today + 5);
  end if;
  if not exists (select 1 from public.pms_daily_figures where location_id = loc_b and day = today - 1) then
    raise exception 'PMS SYNC TEST FAILED: T06 a day before the window was deleted';
  end if;
  if (select occupancy_pct from public.pms_daily_figures where location_id = loc_b and day = today + 2) <> 44.0
     or (select occupancy_pct from public.pms_daily_figures where location_id = loc_b and day = today + 13) <> 999.9
     or (select inhouse_rooms from public.pms_daily_figures where location_id = loc_b and day = today + 2) <> 22 then
    raise exception 'PMS SYNC TEST FAILED: T06 counts or occupancy wrong';
  end if;
  if (select last_status from public.pms_connections where id = conn_b) is distinct from 'partial'
     or (select last_synced_at from public.pms_connections where id = conn_b) is null
     or (select finished_at from private.pms_sync_jobs where id = job2) is null
     or not exists (select 1 from private.pms_sync_log where connection_id = conn_b and partial and rows_seen = 13) then
    raise exception 'PMS SYNC TEST FAILED: T06 status, job or log not updated';
  end if;
  npass := npass + 1;

  -- T07 After disconnecting, a queued job can no longer be claimed
  perform private.pms_queue_sync(conn_b);
  select id into job2 from private.pms_sync_jobs where connection_id = conn_b and claimed_at is null
    and queued_at > now() - interval '5 minutes' order by queued_at desc limit 1;
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  perform public.pms_disconnect(loc_b);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  set local role service_role;
  select count(*) into n from public.pms_claim_job(job2);
  reset role;
  if job2 is null or n <> 0 then raise exception 'PMS SYNC TEST FAILED: T07 job claimable after disconnect'; end if;
  -- reconnect for the next tests (rooms to sell unknown, for T10)
  perform set_config('request.jwt.claims', c_b2, true);
  set local role authenticated;
  conn_b := public.pms_save_connection(loc_b, 'live', 'SITEB', 7, 'OPSB', 'Sekret-pms-2', 'rezlynx_gateway', null);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  npass := npass + 1;

  -- T08 A failure sets error with its code; an unknown code is refused; after 3 hours without
  -- a good sync each pms.manage holder gets one alert, not repeated until the next success
  perform private.pms_queue_sync(conn_b);
  select id into job from private.pms_sync_jobs where connection_id = conn_b order by queued_at desc limit 1;
  set local role service_role;
  perform 1 from public.pms_claim_job(job);
  ok := false;
  begin perform public.pms_fail_job(job, 'nonsense');
  exception when others then ok := true; end;
  if not ok then reset role; raise exception 'PMS SYNC TEST FAILED: T08 unknown failure code accepted'; end if;
  perform public.pms_fail_job(job, 'auth');
  reset role;
  if (select last_status || '/' || last_error_code from public.pms_connections where id = conn_b) is distinct from 'error/auth'
     or (select finished_at from private.pms_sync_jobs where id = job) is null then
    raise exception 'PMS SYNC TEST FAILED: T08 failure not recorded';
  end if;
  select count(*) into m from private.members_with_permission(org_b, 'pms.manage', loc_b);
  perform private.pms_alert_failures();
  select count(*) into n from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed';
  if n <> 0 then raise exception 'PMS SYNC TEST FAILED: T08 alert before 3 hours'; end if;
  update public.pms_connections set last_synced_at = now() - interval '4 hours' where id = conn_b;
  perform private.pms_alert_failures();
  select count(*) into n from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed'
    and recipient_id = ub and link = '/app/pmssync-b-' || sfx || '/settings/integrations';
  if m < 1 or n <> 1
     or (select count(*) from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed') <> m then
    raise exception 'PMS SYNC TEST FAILED: T08 alert after 3 hours: % for owner, % holders', n, m;
  end if;
  perform private.pms_alert_failures();
  if (select count(*) from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed') <> m then
    raise exception 'PMS SYNC TEST FAILED: T08 alert repeated';
  end if;
  -- a good sync re-arms the alert
  perform private.pms_queue_sync(conn_b);
  select id into job from private.pms_sync_jobs where connection_id = conn_b and claimed_at is null order by queued_at desc limit 1;
  set local role service_role;
  perform 1 from public.pms_claim_job(job);
  perform public.pms_write_figures(job, days, false);
  reset role;
  if (select last_status from public.pms_connections where id = conn_b) is distinct from 'ok'
     or (select last_error_code from public.pms_connections where id = conn_b) is not null then
    raise exception 'PMS SYNC TEST FAILED: T08 success did not clear the error';
  end if;
  update public.pms_connections set last_status = 'error', last_error_code = 'timeout',
    last_synced_at = now() - interval '4 hours' where id = conn_b;
  perform private.pms_alert_failures();
  if (select count(*) from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed') <> 2 * m then
    raise exception 'PMS SYNC TEST FAILED: T08 alert not re-armed by a good sync';
  end if;
  npass := npass + 1;

  -- T09 Sync now twice within a minute: the second is refused with the fixed message
  update public.pms_connections set last_synced_at = now() - interval '10 minutes' where id = conn;
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.pms_request_sync(loc);
  ok := false;
  begin perform public.pms_request_sync(loc);
  exception when sqlstate 'P0001' then
    get stacked diagnostics msg = message_text, hnt = pg_exception_hint;
    ok := true;
  end;
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  if not ok or msg is distinct from 'Wait a minute before syncing again' or hnt is distinct from 'pms_rate_limited' then
    raise exception 'PMS SYNC TEST FAILED: T09 second Sync now: % / %', msg, hnt;
  end if;
  if (select last_synced_at from public.pms_connections where id = conn) <> now() then
    raise exception 'PMS SYNC TEST FAILED: T09 Sync now did not refresh the practice figures';
  end if;
  npass := npass + 1;

  -- T10 (ruling R1/R4) With rooms to sell unknown, practice figures stay within 60 rooms and
  -- both practice and written figures leave occupancy empty
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.pms_set_rooms(loc, null);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  perform private.pms_fill_practice(conn);
  select count(*) into n from public.pms_daily_figures where location_id = loc and day >= today
    and (occupancy_pct is not null or inhouse_rooms > 60);
  if n <> 0 or (select count(*) from public.pms_daily_figures where location_id = loc and day >= today) <> 14 then
    raise exception 'PMS SYNC TEST FAILED: T10 practice with unknown rooms: % bad rows', n;
  end if;
  perform private.pms_queue_sync(conn_b);
  select id into job from private.pms_sync_jobs where connection_id = conn_b and claimed_at is null order by queued_at desc limit 1;
  set local role service_role;
  perform 1 from public.pms_claim_job(job);
  perform public.pms_write_figures(job, days, false);
  reset role;
  if exists (select 1 from public.pms_daily_figures where location_id = loc_b and occupancy_pct is not null)
     or (select count(*) from public.pms_daily_figures where location_id = loc_b and day >= today) <> 14 then
    raise exception 'PMS SYNC TEST FAILED: T10 written figures with unknown rooms have occupancy';
  end if;
  npass := npass + 1;

  -- T11 A claimed job not finished within 15 minutes (the worker was killed) is expired by the
  -- alert run: the job is finished, the connection shows error/timeout with a log row, and the
  -- 3-hour alert then fires. A job claimed 5 minutes ago is left open.
  update private.pms_sync_jobs set finished_at = now() where finished_at is null;
  delete from private.pms_sync_alerts where connection_id = conn_b;
  update public.pms_connections set last_status = 'ok', last_error_code = null,
    last_synced_at = now() - interval '4 hours' where id = conn_b;
  insert into private.pms_sync_jobs (connection_id, queued_at, claimed_at)
  values (conn_b, now() - interval '20 minutes', now() - interval '16 minutes') returning id into job;
  insert into private.pms_sync_jobs (connection_id, queued_at, claimed_at)
  values (conn_b, now() - interval '6 minutes', now() - interval '5 minutes') returning id into job2;
  select count(*) into n from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed';
  perform private.pms_alert_failures();
  if (select last_status || '/' || last_error_code from public.pms_connections where id = conn_b) is distinct from 'error/timeout'
     or (select finished_at from private.pms_sync_jobs where id = job) is null
     or (select finished_at from private.pms_sync_jobs where id = job2) is not null
     or (select count(*) from private.pms_sync_log where connection_id = conn_b and status = 'error'
           and error_code = 'timeout' and ran_at = now()) <> 1 then
    raise exception 'PMS SYNC TEST FAILED: T11 stale claimed job not expired as timeout';
  end if;
  if (select count(*) from public.notifications where organisation_id = org_b and kind = 'pms_sync_failed') <> n + m then
    raise exception 'PMS SYNC TEST FAILED: T11 no alert after an unfinished sync';
  end if;
  npass := npass + 1;

  -- T12 The hourly queue expires a job never claimed within 5 minutes (lost call, no function
  -- address) as error/fault. A connection that synced well since its job was queued keeps its
  -- status; practice and disabled connections are untouched; a job cannot be claimed for a
  -- disabled, practice or module-off connection.
  update private.pms_sync_jobs set finished_at = now() where finished_at is null;
  update public.pms_connections set last_status = 'ok', last_error_code = null,
    last_synced_at = now() - interval '4 hours' where id = conn_b;
  insert into private.pms_sync_jobs (connection_id, queued_at) values (conn_b, now() - interval '6 minutes')
  returning id into job;
  perform private.pms_queue_sync();
  if (select last_status || '/' || last_error_code from public.pms_connections where id = conn_b) is distinct from 'error/fault'
     or (select finished_at from private.pms_sync_jobs where id = job) is null
     or (select count(*) from private.pms_sync_log where connection_id = conn_b and status = 'error'
           and error_code = 'fault' and ran_at = now()) <> 1
     or (select count(*) from private.pms_sync_jobs where connection_id = conn_b and finished_at is null) <> 1 then
    raise exception 'PMS SYNC TEST FAILED: T12 stale unclaimed job not expired as fault';
  end if;
  -- synced well since the job was queued: not overwritten
  update private.pms_sync_jobs set finished_at = now() where finished_at is null;
  update public.pms_connections set last_status = 'ok', last_error_code = null,
    last_synced_at = now() - interval '1 minute' where id = conn_b;
  insert into private.pms_sync_jobs (connection_id, queued_at, claimed_at)
  values (conn_b, now() - interval '17 minutes', now() - interval '16 minutes') returning id into job;
  select count(*) into n from private.pms_sync_log where status = 'error' and connection_id in (conn, conn_b);
  perform private.pms_expire_jobs();
  if (select last_status from public.pms_connections where id = conn_b) is distinct from 'ok'
     or (select finished_at from private.pms_sync_jobs where id = job) is null then
    raise exception 'PMS SYNC TEST FAILED: T12 a later good sync was overwritten';
  end if;
  -- practice and disabled connections
  insert into private.pms_sync_jobs (connection_id, queued_at) values (conn, now() - interval '6 minutes');
  update public.pms_connections set enabled = false, last_synced_at = now() - interval '4 hours' where id = conn_b;
  insert into private.pms_sync_jobs (connection_id, queued_at) values (conn_b, now() - interval '6 minutes');
  perform private.pms_expire_jobs();
  if (select last_status from public.pms_connections where id = conn) is distinct from 'ok'
     or (select last_status from public.pms_connections where id = conn_b) is distinct from 'ok'
     or (select count(*) from private.pms_sync_log where status = 'error' and connection_id in (conn, conn_b)) <> n
     or exists (select 1 from private.pms_sync_jobs where connection_id in (conn, conn_b) and finished_at is null) then
    raise exception 'PMS SYNC TEST FAILED: T12 practice or disabled connection marked as failed';
  end if;
  -- claim refused: disabled, practice, module off
  insert into private.pms_sync_jobs (connection_id) values (conn_b) returning id into job;
  set local role service_role;
  select count(*) into n from public.pms_claim_job(job);
  reset role;
  update public.pms_connections set enabled = true, mode = 'practice' where id = conn_b;
  set local role service_role;
  select count(*) into m from public.pms_claim_job(job);
  reset role;
  update public.pms_connections set mode = 'live' where id = conn_b;
  update public.organisation_modules set disabled_at = now() where organisation_id = org_b and module_key = 'pms';
  set local role service_role;
  n := n + m + (select count(*) from public.pms_claim_job(job));
  reset role;
  update public.organisation_modules set disabled_at = null where organisation_id = org_b and module_key = 'pms';
  if n <> 0 or (select claimed_at from private.pms_sync_jobs where id = job) is not null then
    raise exception 'PMS SYNC TEST FAILED: T12 job claimed for a disabled, practice or module-off connection';
  end if;
  set local role service_role;
  select count(*) into n from public.pms_claim_job(job);
  reset role;
  if n <> 1 then raise exception 'PMS SYNC TEST FAILED: T12 control claim failed'; end if;
  npass := npass + 1;

  -- T13 Setting rooms to sell on a practice property refills its figures within the new
  -- ceiling, so occupancy never passes 100%
  perform set_config('request.jwt.claims', c_o, true);
  set local role authenticated;
  perform public.pms_set_rooms(loc, 48);
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  if exists (select 1 from public.pms_daily_figures where location_id = loc and day >= today
             and (occupancy_pct is null or occupancy_pct > 100 or inhouse_rooms > 48))
     or (select count(*) from public.pms_daily_figures where location_id = loc and day >= today) <> 14 then
    raise exception 'PMS SYNC TEST FAILED: T13 practice occupancy over 100%% after setting 48 rooms';
  end if;
  npass := npass + 1;

  raise exception 'PMS SYNC TESTS PASSED (%/13)', npass;
end;
$t$;
