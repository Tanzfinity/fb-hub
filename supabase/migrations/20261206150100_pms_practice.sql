-- Taventra Hub · Hotel PMS (Guestline RezLynx): practice figures.
--
-- private.pms_fill_practice fills a practice connection's 14 London days (today to +13)
-- without calling RezLynx. The figures are believable and deterministic per (property, day):
-- every number comes from hashtext(location id, day, field), so two runs give the same
-- figures. Friday and Saturday nights peak around 90% of the rooms, other nights sit around
-- 65% (each within ±5 points). The ceiling is rooms_to_sell, or 60 when it is unknown
-- (ruling R4), in which case occupancy_pct stays null. Departures still to leave are about
-- half of today's departures and all departures on later days.

create or replace function private.pms_fill_practice(p_connection uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.pms_connections%rowtype;
  v_today date := (now() at time zone 'Europe/London')::date;
  v_cap integer;
begin
  select * into c from public.pms_connections
  where id = p_connection and enabled and mode = 'practice'
  for update;
  if not found then
    return;
  end if;
  v_cap := coalesce(c.rooms_to_sell, 60);

  insert into public.pms_daily_figures as f (organisation_id, location_id, day, arrivals_rooms, arrivals_guests,
    departures_rooms, departures_guests, departures_left_rooms, inhouse_rooms, inhouse_guests,
    occupancy_pct, source, synced_at)
  select c.organisation_id, c.location_id, g.day,
         a.arr, round(a.arr * h.gpr)::integer,
         a.dep, round(a.dep * h.gpr)::integer,
         case when g.day = v_today then floor(a.dep * (0.3 + h.u_left * 0.4))::integer else a.dep end,
         o.inh, round(o.inh * h.gpr)::integer,
         case when c.rooms_to_sell is null then null
              else least(round(100.0 * o.inh / c.rooms_to_sell, 1), 999.9) end,
         'practice', now()
  from (select v_today + d as day from generate_series(0, 13) d) g
  cross join lateral (
    select (abs(hashtext(c.location_id::text || ':' || g.day::text || ':occ')::bigint) % 1000) / 1000.0 as u_occ,
           (abs(hashtext(c.location_id::text || ':' || g.day::text || ':arr')::bigint) % 1000) / 1000.0 as u_arr,
           (abs(hashtext(c.location_id::text || ':' || g.day::text || ':dep')::bigint) % 1000) / 1000.0 as u_dep,
           (abs(hashtext(c.location_id::text || ':' || g.day::text || ':left')::bigint) % 1000) / 1000.0 as u_left,
           1.5 + (abs(hashtext(c.location_id::text || ':' || g.day::text || ':gpr')::bigint) % 1000) / 1000.0 * 0.4 as gpr
  ) h
  cross join lateral (
    select least(v_cap, greatest(1, round(v_cap * (case when extract(isodow from g.day) in (5, 6) then 0.90 else 0.65 end
                                                    + (h.u_occ - 0.5) * 0.10))))::integer as inh
  ) o
  cross join lateral (
    select round(o.inh * (0.25 + h.u_arr * 0.20))::integer as arr,
           round(o.inh * (0.25 + h.u_dep * 0.20))::integer as dep
  ) a
  on conflict (location_id, day) do update
    set arrivals_rooms = excluded.arrivals_rooms, arrivals_guests = excluded.arrivals_guests,
        departures_rooms = excluded.departures_rooms, departures_guests = excluded.departures_guests,
        departures_left_rooms = excluded.departures_left_rooms, inhouse_rooms = excluded.inhouse_rooms,
        inhouse_guests = excluded.inhouse_guests, occupancy_pct = excluded.occupancy_pct,
        source = excluded.source, synced_at = excluded.synced_at;

  update public.pms_connections
  set last_synced_at = now(), last_status = 'ok', last_error_code = null
  where id = c.id;
  delete from private.pms_sync_alerts where connection_id = c.id;
  insert into private.pms_sync_log (connection_id, status, rows_seen, partial)
  values (c.id, 'ok', 14, false);
end;
$$;
revoke all on function private.pms_fill_practice(uuid) from public, anon, authenticated;
