-- Taventra Hub · Hotel PMS (Guestline RezLynx): the sync queue, the single-use job claim,
-- the figure writer, failures and failure alerts.
--
--  * private.pms_sync_jobs: one row per requested live sync. The pms-sync Edge Function gets
--    only the job id (through pg_net) and must claim it: a job can be claimed once, only while
--    it is unclaimed, queued under 5 minutes ago, and its connection is still enabled and live
--    with a stored password. Disconnecting deletes the connection, and its jobs with it.
--  * private.pms_sync_log: when, which connection, result and counts. No guest data, no XML,
--    never the password. Kept 30 days (pms-purge, 20261206150200).
--  * private.pms_sync_alerts: one row per connection whose failure alert has been sent. A good
--    sync (live or practice) deletes it, so the alert is not repeated until after a success.
--  * private.pms_queue_sync(): practice connections are filled straight away in SQL; live ones
--    get a job and a pg_net call to functions_base_url || '/pms-sync' (skipped while the
--    setting is missing, leaving the job queued).
--  * public.pms_claim_job / pms_write_figures / pms_fail_job: for the service role only
--    (ruling R3: in public so the Edge Function can reach them through the API; execute is
--    revoked from public, anon and authenticated). The claim is the only place the password is
--    decrypted; it is never logged or stored anywhere else.
--  * private.pms_alert_failures(): after 3 hours without a good sync, one notification per
--    pms.manage holder who can reach the property.
--  * public.pms_request_sync: Sync now now queues the sync (still at most once a minute).

-- Queue -------------------------------------------------------------------------------------
create table private.pms_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.pms_connections (id) on delete cascade,
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
comment on table private.pms_sync_jobs is
  'Hotel system sync jobs. Claimed once by the pms-sync Edge Function within 5 minutes of queueing.';
create index pms_sync_jobs_connection_id_idx on private.pms_sync_jobs (connection_id, queued_at desc);
alter table private.pms_sync_jobs enable row level security;
revoke all on private.pms_sync_jobs from public, anon, authenticated;

-- Log ---------------------------------------------------------------------------------------
create table private.pms_sync_log (
  id bigint generated always as identity primary key,
  connection_id uuid not null references public.pms_connections (id) on delete cascade,
  ran_at timestamptz not null default now(),
  status text not null check (status in ('ok', 'partial', 'error')),
  error_code text check (error_code is null or error_code in ('auth', 'timeout', 'fault')),
  rows_seen integer not null default 0 check (rows_seen >= 0),
  partial boolean not null default false
);
comment on table private.pms_sync_log is
  'Hotel system sync results: when, which connection, result and counts only. No guest data. Kept 30 days.';
create index pms_sync_log_connection_id_idx on private.pms_sync_log (connection_id);
create index pms_sync_log_ran_at_idx on private.pms_sync_log (ran_at);
alter table private.pms_sync_log enable row level security;
revoke all on private.pms_sync_log from public, anon, authenticated;

-- Alerts sent (cleared by the next good sync) -----------------------------------------------
create table private.pms_sync_alerts (
  connection_id uuid primary key references public.pms_connections (id) on delete cascade,
  alerted_at timestamptz not null default now()
);
comment on table private.pms_sync_alerts is
  'Connections whose sync-failure alert has been sent; deleted by the next good sync.';
alter table private.pms_sync_alerts enable row level security;
revoke all on private.pms_sync_alerts from public, anon, authenticated;

-- Sync-failure notifications only reach people who can open the pms module
insert into private.notification_kind_modules (kind_prefix, module_key)
values ('pms_sync_failed', 'pms')
on conflict (kind_prefix) do nothing;

-- Queue a sync ------------------------------------------------------------------------------
-- With no argument (hourly cron): every enabled connection, with the module on, not synced in
-- the last 55 minutes and with no live job still open from the last 15 minutes. With a
-- connection (Sync now): that connection if it is enabled. Returns how many were handled.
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

-- Claim a job (service role only) -----------------------------------------------------------
create or replace function public.pms_claim_job(p_job uuid)
returns table (
  connection_id uuid, site_id text, interface_id integer, operator_code text, password text,
  endpoint_url text, window_start date, window_end date
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conn uuid;
  v_today date := (now() at time zone 'Europe/London')::date;
begin
  update private.pms_sync_jobs j
  set claimed_at = now()
  where j.id = p_job
    and j.claimed_at is null
    and j.finished_at is null
    and j.queued_at > now() - interval '5 minutes'
    and exists (select 1 from public.pms_connections c
                join private.pms_credentials pc on pc.connection_id = c.id
                where c.id = j.connection_id and c.enabled and c.mode = 'live' and c.endpoint_key is not null
                  and private.module_enabled(c.organisation_id, 'pms'))
  returning j.connection_id into v_conn;
  if v_conn is null then
    return;
  end if;
  return query
    select c.id, c.site_id, c.interface_id, c.operator_code,
           extensions.pgp_sym_decrypt(pc.password_enc, private.pms_key()),
           e.url, v_today, v_today + 13
    from public.pms_connections c
    join private.pms_credentials pc on pc.connection_id = c.id
    join private.pms_endpoints e on e.key = c.endpoint_key
    where c.id = v_conn;
end;
$$;
revoke all on function public.pms_claim_job(uuid) from public, anon, authenticated;
grant execute on function public.pms_claim_job(uuid) to service_role;

-- Finish a claimed job: returns its connection (still enabled and live) or raises. Claimed
-- jobs stay open for 15 minutes.
create or replace function private.pms_finish_job(p_job uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn uuid;
begin
  update private.pms_sync_jobs j
  set finished_at = now()
  where j.id = p_job
    and j.claimed_at is not null
    and j.claimed_at > now() - interval '15 minutes'
    and j.finished_at is null
  returning j.connection_id into v_conn;
  if v_conn is null
     or not exists (select 1 from public.pms_connections c where c.id = v_conn and c.enabled and c.mode = 'live') then
    raise exception 'This sync job is not open.' using errcode = 'P0001';
  end if;
  return v_conn;
end;
$$;
revoke all on function private.pms_finish_job(uuid) from public, anon, authenticated;

-- Write the counts of a claimed job (service role only) -------------------------------------
create or replace function public.pms_write_figures(p_job uuid, p_days jsonb, p_partial boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/London')::date;
  v_conn uuid;
  v_rows integer;
begin
  if p_days is null or jsonb_typeof(p_days) <> 'array'
     or jsonb_array_length(p_days) not between 1 and 31 then
    raise exception 'The figures must be a list of days.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_days) x where jsonb_typeof(x) <> 'object') then
    raise exception 'The figures must be a list of days.' using errcode = '22023';
  end if;
  -- a day just outside the claimed window is allowed in case midnight passes during the sync
  if exists (select 1 from jsonb_to_recordset(p_days) as x(day date)
             where x.day is null or x.day not between v_today - 1 and v_today + 14)
     or (select count(*) from jsonb_to_recordset(p_days) as x(day date))
        <> (select count(distinct x.day) from jsonb_to_recordset(p_days) as x(day date)) then
    raise exception 'The figures are outside the sync window.' using errcode = '22023';
  end if;

  v_conn := private.pms_finish_job(p_job);
  v_rows := jsonb_array_length(p_days);

  insert into public.pms_daily_figures as f (organisation_id, location_id, day, arrivals_rooms, arrivals_guests,
    departures_rooms, departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests,
    occupancy_pct, source, synced_at)
  select c.organisation_id, c.location_id, x.day, x.arrivals_rooms, x.arrivals_guests,
         x.departures_rooms, x.departures_guests, x.departures_left_rooms, x.inhouse_rooms, x.inhouse_guests,
         case when c.rooms_to_sell is null then null
              else least(round(100.0 * x.inhouse_rooms / c.rooms_to_sell, 1), 999.9) end,
         'rezlynx', now()
  from public.pms_connections c
  cross join jsonb_to_recordset(p_days) as x(day date, arrivals_rooms integer, arrivals_guests integer,
    departures_rooms integer, departures_guests integer, departures_left_rooms integer,
    inhouse_rooms integer, inhouse_guests integer)
  where c.id = v_conn
  on conflict (location_id, day) do update
    set arrivals_rooms = excluded.arrivals_rooms, arrivals_guests = excluded.arrivals_guests,
        departures_rooms = excluded.departures_rooms, departures_guests = excluded.departures_guests,
        departures_left_rooms = excluded.departures_left_rooms, inhouse_rooms = excluded.inhouse_rooms,
        inhouse_guests = excluded.inhouse_guests, occupancy_pct = excluded.occupancy_pct,
        source = excluded.source, synced_at = excluded.synced_at;

  update public.pms_connections
  set last_synced_at = now(),
      last_status = case when coalesce(p_partial, false) then 'partial' else 'ok' end,
      last_error_code = null
  where id = v_conn;
  delete from private.pms_sync_alerts where connection_id = v_conn;
  insert into private.pms_sync_log (connection_id, status, rows_seen, partial)
  values (v_conn, case when coalesce(p_partial, false) then 'partial' else 'ok' end, v_rows, coalesce(p_partial, false));
end;
$$;
revoke all on function public.pms_write_figures(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.pms_write_figures(uuid, jsonb, boolean) to service_role;

-- Record a failed job (service role only) ---------------------------------------------------
create or replace function public.pms_fail_job(p_job uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn uuid;
begin
  if p_code is null or p_code not in ('auth', 'timeout', 'fault') then
    raise exception 'Unknown failure code.' using errcode = '22023';
  end if;
  v_conn := private.pms_finish_job(p_job);
  -- last_synced_at is left alone: the figures from the last good sync stay, marked with their age
  update public.pms_connections
  set last_status = 'error', last_error_code = p_code
  where id = v_conn;
  insert into private.pms_sync_log (connection_id, status, error_code)
  values (v_conn, 'error', p_code);
end;
$$;
revoke all on function public.pms_fail_job(uuid, text) from public, anon, authenticated;
grant execute on function public.pms_fail_job(uuid, text) to service_role;

-- Failure alerts ----------------------------------------------------------------------------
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

-- Sync now: at most once a minute, then queue --------------------------------------------
create or replace function public.pms_request_sync(p_location uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_pms_manage(p_location);
  v_id uuid;
begin
  if not exists (select 1 from public.pms_connections c where c.location_id = p_location and c.enabled) then
    raise exception 'Set up the hotel system connection first.' using errcode = 'P0001';
  end if;
  update public.pms_connections
  set last_sync_requested_at = now()
  where location_id = p_location and enabled
    and (last_sync_requested_at is null or last_sync_requested_at <= now() - interval '1 minute')
  returning id into v_id;
  if v_id is null then
    raise exception 'Wait a minute before syncing again' using errcode = 'P0001', hint = 'pms_rate_limited';
  end if;
  perform private.pms_queue_sync(v_id);
end;
$$;
