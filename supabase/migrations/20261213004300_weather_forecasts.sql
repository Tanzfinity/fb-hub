-- Taventra Hub · Met Office weather on the rota (rota plan Stage D).
--
--  * public.weather_forecasts: one row per site and day (symbol, max and min °C), read by members
--    at that site. No direct writes: rows come only from the weather-sync Edge Function through
--    public.weather_store(), which only the service role can run.
--  * private.weather_jobs: one row per sync run. private.weather_queue() adds a job and calls the
--    function through pg_net with the job ID only; the function claims it (weather_claim_job, a
--    queued, unclaimed job under 5 minutes old) and closes it (weather_finish_job).
--  * Free Met Office plan (Global Spot, 360 calls a day): at most 40 sites a run, real businesses
--    only (no demo sandboxes, nothing archived), rota switched on, a saved Clock-in position.
--    After a 429 the queue adds nothing more that London day.
--  * The cron job is in the next migration, applied separately once the key is saved.

create table public.weather_forecasts (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  location_id uuid not null,
  day date not null,
  symbol_code smallint check (symbol_code is null or symbol_code between -1 and 30),
  max_c numeric(4, 1) check (max_c is null or max_c between -60 and 60),
  min_c numeric(4, 1) check (min_c is null or min_c between -60 and 60),
  fetched_at timestamptz not null default now(),
  primary key (location_id, day),
  foreign key (location_id, organisation_id) references public.locations (id, organisation_id) on delete cascade
);
comment on table public.weather_forecasts is
  'Met Office daily forecast per site (Global Spot). Written only by public.weather_store().';
create index weather_forecasts_org_idx on public.weather_forecasts (organisation_id, day);
create index weather_forecasts_location_org_idx on public.weather_forecasts (location_id, organisation_id);
alter table public.weather_forecasts enable row level security;
revoke all on public.weather_forecasts from public, anon, authenticated;
grant select on public.weather_forecasts to authenticated;

create policy "Members see the forecast for their sites"
  on public.weather_forecasts for select to authenticated
  using (
    coalesce(organisation_id in (select private.rls_member_orgs()), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
         or coalesce((organisation_id, location_id) in
                       (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))
  );

create table private.weather_jobs (
  id uuid primary key default gen_random_uuid(),
  queued_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  outcome text check (outcome in ('ok', 'partial', 'rate_limited', 'no_key', 'fault'))
);
comment on table private.weather_jobs is
  'Met Office sync runs. Claimed once by the weather-sync Edge Function within 5 minutes of queueing.';
create index weather_jobs_queued_idx on private.weather_jobs (queued_at desc);
alter table private.weather_jobs enable row level security;
revoke all on private.weather_jobs from public, anon, authenticated;

-- Queue a run (cron only) ------------------------------------------------------------------
create or replace function private.weather_queue()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text := (select s.value from private.app_settings s where s.key = 'functions_base_url');
  v_today date := (now() at time zone 'Europe/London')::date;
  v_job uuid;
begin
  delete from private.weather_jobs where queued_at < now() - interval '2 days';
  delete from public.weather_forecasts where day < v_today - 14;
  -- the free plan said "too many requests" today: wait for tomorrow
  if exists (select 1 from private.weather_jobs j
             where j.outcome = 'rate_limited'
               and (j.finished_at at time zone 'Europe/London')::date = v_today) then
    return null;
  end if;
  if exists (select 1 from private.weather_jobs j
             where j.finished_at is null and j.queued_at > now() - interval '15 minutes') then
    return null;
  end if;
  insert into private.weather_jobs default values returning id into v_job;
  if v_url is not null then
    perform net.http_post(
      url := v_url || '/weather-sync',
      body := jsonb_build_object('job_id', v_job),
      headers := '{"Content-Type": "application/json"}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
  return v_job;
end;
$$;
revoke all on function private.weather_queue() from public, anon, authenticated;

-- The sites a run fetches --------------------------------------------------------------------
create or replace function private.weather_sites()
returns table (location_id uuid, latitude double precision, longitude double precision)
language sql
stable
security definer
set search_path = ''
as $$
  select cs.location_id, cs.latitude, cs.longitude
  from public.clock_settings cs
  join public.organisations o on o.id = cs.organisation_id
  where cs.latitude is not null and cs.longitude is not null
    and not o.is_demo and o.archived_at is null
    and private.module_enabled(cs.organisation_id, 'rota')
  order by cs.location_id
  limit 40;
$$;
revoke all on function private.weather_sites() from public, anon, authenticated;

-- Claim a job (service role only) -------------------------------------------------------------
create or replace function public.weather_claim_job(p_job uuid)
returns table (location_id uuid, latitude double precision, longitude double precision)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.weather_jobs j
  set claimed_at = now()
  where j.id = p_job and j.claimed_at is null and j.finished_at is null
    and j.queued_at > now() - interval '5 minutes';
  if not found then
    return;
  end if;
  return query select s.location_id, s.latitude, s.longitude from private.weather_sites() s;
end;
$$;
revoke all on function public.weather_claim_job(uuid) from public, anon, authenticated;
grant execute on function public.weather_claim_job(uuid) to service_role;

-- Store one site's days (service role only) ---------------------------------------------------
-- p_days: [{"day": "2026-12-14", "symbol": 7, "max": 9.4, "min": 3.6}, …]
create or replace function public.weather_store(p_job uuid, p_location uuid, p_days jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_n integer;
begin
  if not exists (select 1 from private.weather_jobs j
                 where j.id = p_job and j.claimed_at is not null and j.finished_at is null
                   and j.claimed_at > now() - interval '15 minutes') then
    raise exception 'weather job is not open' using errcode = 'P0001';
  end if;
  select cs.organisation_id into v_org
  from public.clock_settings cs
  where cs.location_id = p_location and cs.latitude is not null;
  if v_org is null then
    raise exception 'unknown site' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) > 14 then
    raise exception 'days must be an array of at most 14' using errcode = '22023';
  end if;
  insert into public.weather_forecasts (organisation_id, location_id, day, symbol_code, max_c, min_c, fetched_at)
  select v_org, p_location, (d ->> 'day')::date, (d ->> 'symbol')::smallint,
         round((d ->> 'max')::numeric, 1), round((d ->> 'min')::numeric, 1), now()
  from jsonb_array_elements(p_days) d
  on conflict (location_id, day) do update
    set symbol_code = excluded.symbol_code, max_c = excluded.max_c, min_c = excluded.min_c,
        fetched_at = excluded.fetched_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.weather_store(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.weather_store(uuid, uuid, jsonb) to service_role;

-- Close a job (service role only) -------------------------------------------------------------
create or replace function public.weather_finish_job(p_job uuid, p_outcome text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_outcome is null or p_outcome not in ('ok', 'partial', 'rate_limited', 'no_key', 'fault') then
    raise exception 'unknown outcome' using errcode = '22023';
  end if;
  update private.weather_jobs j
  set finished_at = now(), outcome = p_outcome
  where j.id = p_job and j.finished_at is null;
end;
$$;
revoke all on function public.weather_finish_job(uuid, text) from public, anon, authenticated;
grant execute on function public.weather_finish_job(uuid, text) to service_role;
