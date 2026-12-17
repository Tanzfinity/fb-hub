-- Owner, 17/12/2026: weather was missing or half-shown on some rota days. The Met Office daily
-- feed repeats yesterday with its daytime values (picture, high, wind) left out, and the upsert
-- replaced the values stored earlier with those blanks. A partial day (no picture and no high)
-- now keeps the stored daytime values and only takes what it does send; a full day still
-- replaces everything. Same function otherwise (20261213004700_weather_wind.sql).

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
  insert into public.weather_forecasts
    (organisation_id, location_id, day, symbol_code, max_c, min_c, wind_mph, gust_mph, fetched_at)
  select v_org, p_location, (d ->> 'day')::date, (d ->> 'symbol')::smallint,
         round((d ->> 'max')::numeric, 1), round((d ->> 'min')::numeric, 1),
         round((d ->> 'wind')::numeric)::smallint, round((d ->> 'gust')::numeric)::smallint, now()
  from jsonb_array_elements(p_days) d
  on conflict (location_id, day) do update
    set symbol_code = case when excluded.symbol_code is null and excluded.max_c is null
                           then public.weather_forecasts.symbol_code else excluded.symbol_code end,
        max_c = case when excluded.symbol_code is null and excluded.max_c is null
                     then public.weather_forecasts.max_c else excluded.max_c end,
        min_c = case when excluded.symbol_code is null and excluded.max_c is null
                     then coalesce(excluded.min_c, public.weather_forecasts.min_c) else excluded.min_c end,
        wind_mph = case when excluded.symbol_code is null and excluded.max_c is null
                        then coalesce(excluded.wind_mph, public.weather_forecasts.wind_mph) else excluded.wind_mph end,
        gust_mph = case when excluded.symbol_code is null and excluded.max_c is null
                        then coalesce(excluded.gust_mph, public.weather_forecasts.gust_mph) else excluded.gust_mph end,
        fetched_at = excluded.fetched_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.weather_store(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.weather_store(uuid, uuid, jsonb) to service_role;
