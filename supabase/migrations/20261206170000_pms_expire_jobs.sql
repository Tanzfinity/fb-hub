-- Taventra Hub · Hotel PMS (Guestline RezLynx): a sync that never finishes becomes an error.
--
-- pms_alert_failures only alerts on last_status = 'error', and only the pms-sync Edge Function
-- set that. When the worker was killed after claiming, the pg_net call was lost, the
-- functions_base_url setting was missing, or the function failed before claiming, the job
-- stayed open, the connection stayed 'ok' and no alert was ever sent.
--
-- private.pms_expire_jobs() finishes every open job that can no longer complete:
--  * never claimed and queued 5 minutes ago or more (it can no longer be claimed): 'fault';
--  * claimed 15 minutes ago or more (pms_write_figures and pms_fail_job refuse it): 'timeout'.
-- For each such connection (latest expired job only) that is still enabled and live, and has
-- had no good sync since that job was queued, it sets last_status 'error' with that code and
-- logs an error row. A later good sync is never overwritten; practice and disabled
-- connections are left alone (their jobs are simply closed).
--
-- It runs at the start of pms_alert_failures() (hourly at :20) and of the hourly
-- pms_queue_sync() (no argument). Both are recreated exactly as in 20261206150000 apart from
-- that call.

create or replace function private.pms_expire_jobs()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  with expired as (
    update private.pms_sync_jobs j
    set finished_at = now()
    where j.finished_at is null
      and ((j.claimed_at is null and j.queued_at <= now() - interval '5 minutes')
           or j.claimed_at <= now() - interval '15 minutes')
    returning j.connection_id, j.queued_at,
              case when j.claimed_at is null then 'fault' else 'timeout' end as code
  ), latest as (
    select distinct on (e.connection_id) e.connection_id, e.queued_at, e.code
    from expired e
    order by e.connection_id, e.queued_at desc
  ), marked as (
    update public.pms_connections c
    set last_status = 'error', last_error_code = l.code
    from latest l
    where c.id = l.connection_id
      and c.enabled
      and c.mode = 'live'
      and (c.last_synced_at is null or c.last_synced_at < l.queued_at)
    returning c.id, l.code
  )
  insert into private.pms_sync_log (connection_id, status, error_code)
  select m.id, 'error', m.code from marked m;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function private.pms_expire_jobs() from public, anon, authenticated;

create or replace function private.pms_queue_sync(p_connection uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url');
  r record;
  v_job uuid;
  v_n integer := 0;
begin
  -- the hourly run first closes jobs that will never finish (20261206170000)
  if p_connection is null then
    perform private.pms_expire_jobs();
  end if;
  for r in
    select c.id, c.mode
    from public.pms_connections c
    where c.enabled
      and private.module_enabled(c.organisation_id, 'pms')
      and case
            when p_connection is not null then c.id = p_connection
            else (c.last_synced_at is null or c.last_synced_at <= now() - interval '55 minutes')
                 and not exists (select 1 from private.pms_sync_jobs j
                                 where j.connection_id = c.id and j.finished_at is null
                                   and j.queued_at > now() - interval '15 minutes')
          end
    order by c.id
  loop
    begin
      if r.mode = 'practice' then
        perform private.pms_fill_practice(r.id);
      else
        insert into private.pms_sync_jobs (connection_id) values (r.id) returning id into v_job;
        if v_url is not null then
          perform net.http_post(
            url := v_url || '/pms-sync',
            body := jsonb_build_object('job_id', v_job),
            headers := '{"Content-Type": "application/json"}'::jsonb,
            timeout_milliseconds := 5000
          );
        end if;
      end if;
      v_n := v_n + 1;
    exception when others then
      -- one property's failure must not stop the hourly run for the others; Sync now reports it
      if p_connection is not null then
        raise;
      end if;
      raise warning 'pms_queue_sync: connection % failed (%)', r.id, sqlstate;
    end;
  end loop;
  return v_n;
end;
$$;
revoke all on function private.pms_queue_sync(uuid) from public, anon, authenticated;

create or replace function private.pms_alert_failures()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_user uuid;
begin
  -- a sync that never finished counts as a failure (20261206170000)
  perform private.pms_expire_jobs();
  for r in
    select c.id, c.organisation_id, c.location_id, l.name
    from public.pms_connections c
    join public.locations l on l.id = c.location_id
    where c.enabled
      and c.last_status = 'error'
      and coalesce(c.last_synced_at, c.created_at) <= now() - interval '3 hours'
      and private.module_enabled(c.organisation_id, 'pms')
      and not exists (select 1 from private.pms_sync_alerts a where a.connection_id = c.id)
  loop
    insert into private.pms_sync_alerts (connection_id) values (r.id);
    for v_user in select u from private.members_with_permission(r.organisation_id, 'pms.manage', r.location_id) u loop
      perform private.notify(r.organisation_id, v_user, 'pms_sync_failed',
        'Hotel figures are not updating',
        format('Room and guest figures for %s have not updated from RezLynx for over 3 hours. Check the hotel system connection.', r.name),
        '/settings/integrations');
    end loop;
  end loop;
end;
$$;
revoke all on function private.pms_alert_failures() from public, anon, authenticated;
