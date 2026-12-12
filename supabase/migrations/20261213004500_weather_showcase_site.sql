-- Taventra Hub · weather: include the Oakmere showcase demo (owner approval 12/12/2026).
-- private.weather_sites() skipped every demo business. Demo sandboxes (anonymous "try the
-- demo" businesses) stay skipped so they cannot use up the free Met Office allowance; the one
-- business registered in private.showcase_demo is now included. Nothing else changes.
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
    and o.archived_at is null
    and (not o.is_demo
         or o.id in (select sd.organisation_id from private.showcase_demo sd))
    and private.module_enabled(cs.organisation_id, 'rota')
  order by cs.location_id
  limit 40;
$$;
revoke all on function private.weather_sites() from public, anon, authenticated;
