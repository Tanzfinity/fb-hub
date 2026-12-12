-- Owner, 12/12/2026: show windy days on the rota. Store the midday wind speed and the day's
-- strongest gust (mph, from the Met Office daily forecast). Older rows and days without wind
-- keep nulls; public.weather_store() accepts the optional "wind" and "gust" keys.

alter table public.weather_forecasts
  add column wind_mph smallint check (wind_mph is null or wind_mph between 0 and 200),
  add column gust_mph smallint check (gust_mph is null or gust_mph between 0 and 200);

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
    set symbol_code = excluded.symbol_code, max_c = excluded.max_c, min_c = excluded.min_c,
        wind_mph = excluded.wind_mph, gust_mph = excluded.gust_mph,
        fetched_at = excluded.fetched_at;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.weather_store(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.weather_store(uuid, uuid, jsonb) to service_role;
