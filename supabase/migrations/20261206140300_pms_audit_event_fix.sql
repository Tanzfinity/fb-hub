-- Taventra Hub · Hotel PMS (Guestline RezLynx): audit entries use the 'event' action.
--
-- audit_logs.action only accepts insert, update, delete and event (the p8a_assistant fix
-- found the same). The three settings functions from 20261206140200 wrote pms.* actions,
-- which the check refuses, so every call failed. They are recreated unchanged except that
-- the entry is action 'event' with entity_type 'pms_connection' and the change kind in
-- changes.what. pms_set_rooms also caps recalculated occupancy at 999.9 so that a small
-- rooms-to-sell figure cannot overflow numeric(5,1).

create or replace function public.pms_save_connection(
  p_location uuid, p_mode text, p_site_id text, p_interface_id integer, p_operator_code text,
  p_password text, p_endpoint_key text, p_rooms_to_sell integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_pms_manage(p_location);
  v_id uuid;
  v_site text := nullif(btrim(p_site_id), '');
  v_operator text := nullif(btrim(p_operator_code), '');
  v_endpoint text := nullif(btrim(p_endpoint_key), '');
  v_has_password boolean;
begin
  if p_password is not null and not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to set the hotel system password.' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('practice', 'live') then
    raise exception 'Choose practice or live.' using errcode = 'P0001';
  end if;
  if p_rooms_to_sell is not null and p_rooms_to_sell not between 1 and 5000 then
    raise exception 'Rooms to sell must be between 1 and 5,000.' using errcode = 'P0001';
  end if;
  if v_endpoint is not null and not exists (select 1 from private.pms_endpoints e where e.key = v_endpoint) then
    raise exception 'Choose an endpoint from the list.' using errcode = 'P0001';
  end if;
  if (v_site is not null and char_length(v_site) > 40)
     or (v_operator is not null and char_length(v_operator) > 40)
     or (p_interface_id is not null and p_interface_id < 1)
     or (p_password is not null and char_length(p_password) not between 1 and 200) then
    raise exception 'Check the connection details and try again.' using errcode = 'P0001';
  end if;

  select c.id into v_id from public.pms_connections c where c.location_id = p_location for update;
  v_has_password := p_password is not null
    or (v_id is not null and exists (select 1 from private.pms_credentials pc where pc.connection_id = v_id));
  if p_mode = 'live' and (v_site is null or p_interface_id is null or v_operator is null
                          or v_endpoint is null or not v_has_password) then
    raise exception 'Live mode needs the site, interface, operator code, password and endpoint.' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.pms_connections (organisation_id, location_id, provider, mode, site_id, interface_id,
                                        operator_code, endpoint_key, rooms_to_sell, created_by)
    values (v_org, p_location, 'rezlynx', p_mode, v_site, p_interface_id, v_operator, v_endpoint,
            p_rooms_to_sell, (select auth.uid()))
    returning id into v_id;
  else
    update public.pms_connections
    set mode = p_mode, site_id = v_site, interface_id = p_interface_id, operator_code = v_operator,
        endpoint_key = v_endpoint, rooms_to_sell = p_rooms_to_sell, enabled = true,
        last_status = null, last_error_code = null
    where id = v_id;
  end if;

  if p_password is not null then
    insert into private.pms_credentials (connection_id, password_enc, updated_at)
    values (v_id, extensions.pgp_sym_encrypt(p_password, private.pms_key()), now())
    on conflict (connection_id) do update
      set password_enc = excluded.password_enc, updated_at = now();
  end if;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v_org, (select auth.uid()), 'event', 'pms_connection', v_id,
          jsonb_build_object('what', 'saved', 'location_id', p_location, 'mode', p_mode, 'site_id', v_site,
                             'interface_id', p_interface_id, 'endpoint_key', v_endpoint,
                             'rooms_to_sell', p_rooms_to_sell, 'password_changed', p_password is not null));
  return v_id;
end;
$$;

create or replace function public.pms_set_rooms(p_location uuid, p_rooms integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_pms_manage(p_location);
  v_id uuid;
begin
  if p_rooms is not null and p_rooms not between 1 and 5000 then
    raise exception 'Rooms to sell must be between 1 and 5,000.' using errcode = 'P0001';
  end if;
  update public.pms_connections set rooms_to_sell = p_rooms
  where location_id = p_location
  returning id into v_id;
  if v_id is null then
    raise exception 'Set up the hotel system connection first.' using errcode = 'P0001';
  end if;
  update public.pms_daily_figures
  set occupancy_pct = case when p_rooms is null then null
                           else least(round(100.0 * inhouse_rooms / p_rooms, 1), 999.9) end
  where location_id = p_location and day >= (now() at time zone 'Europe/London')::date;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v_org, (select auth.uid()), 'event', 'pms_connection', v_id,
          jsonb_build_object('what', 'rooms_set', 'location_id', p_location, 'rooms_to_sell', p_rooms));
end;
$$;

create or replace function public.pms_disconnect(p_location uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.require_pms_manage(p_location);
  v_id uuid;
begin
  -- credentials go with the connection (on delete cascade)
  delete from public.pms_connections where location_id = p_location returning id into v_id;
  delete from public.pms_daily_figures
  where location_id = p_location and day >= (now() at time zone 'Europe/London')::date;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v_org, (select auth.uid()), 'event', 'pms_connection', v_id,
          jsonb_build_object('what', 'disconnected', 'location_id', p_location));
end;
$$;

