-- Taventra Hub · Hotel PMS (Guestline RezLynx): a sync replaces the whole window (review fix).
--
-- Spec §8.1: rows are replaced on each sync for the 14-day window. pms_write_figures only
-- upserted the days it was sent, so a day left out (most likely a day with no bookings) kept
-- its old counts under a fresh last_synced_at. It now also deletes, in the same transaction,
-- the property's rows for window days (London today to +13) that are not in p_days. Days
-- outside the window, and the 1-31 day input rule, are unchanged. Otherwise the function is
-- recreated as in 20261206150000.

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

  -- The window is replaced: a window day the sync did not send (no bookings) loses its old row
  delete from public.pms_daily_figures f
  using public.pms_connections c
  where c.id = v_conn
    and f.location_id = c.location_id
    and f.day between v_today and v_today + 13
    and f.day not in (select x.day from jsonb_to_recordset(p_days) as x(day date));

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
