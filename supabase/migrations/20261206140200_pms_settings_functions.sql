-- Taventra Hub · Hotel PMS (Guestline RezLynx) 3/3: settings functions.
--
-- Every function is SECURITY DEFINER with an empty search_path and checks, through the
-- set-based helpers, that the caller holds pms.manage in the property's business, that the
-- module is granted and on for them, and that they can reach the property. Refusals raise
-- 42501. Nothing here returns or logs the password.
--
--  * pms_save_connection: create or update the property's connection. A null password keeps
--    the stored one; a new password needs a two-step sign-in (aal2) and is encrypted under
--    pms_credential_key. Live mode needs every detail and a password. The endpoint must be
--    on the allow-list.
--  * pms_set_rooms: rooms to sell (1..5000, or null for unknown). Occupancy for today and
--    later is recalculated from it (null when unknown).
--  * pms_disconnect: removes the connection and its credentials, and the figures from London
--    today onwards. Past figures stay for reports.
--  * pms_request_sync: Sync now, at most once a minute per property. This stage records the
--    request time only; the sync queue (Task 2) does the work.

-- Caller check shared by the functions: returns the property's business or raises 42501.
create or replace function private.require_pms_manage(p_location uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select l.organisation_id into v_org
  from public.locations l
  where l.id = p_location and l.archived_at is null;
  if v_org is null
     or not coalesce(v_org in (select private.rls_module_orgs('pms')), false)
     or not coalesce(v_org in (select private.rls_permission_orgs('pms.manage')), false)
     or not (coalesce(v_org in (select private.rls_permission_orgs('locations.access_all')), false)
             or coalesce((v_org, p_location) in
                           (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)) then
    raise exception 'You do not have permission to manage the hotel system connection for this property.'
      using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function private.require_pms_manage(uuid) from public, anon, authenticated;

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
  values (v_org, (select auth.uid()), 'pms.connection_saved', 'pms_connections', v_id,
          jsonb_build_object('location_id', p_location, 'mode', p_mode, 'site_id', v_site,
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
                           else round(100.0 * inhouse_rooms / p_rooms, 1) end
  where location_id = p_location and day >= (now() at time zone 'Europe/London')::date;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v_org, (select auth.uid()), 'pms.rooms_set', 'pms_connections', v_id,
          jsonb_build_object('location_id', p_location, 'rooms_to_sell', p_rooms));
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
  values (v_org, (select auth.uid()), 'pms.disconnected', 'pms_connections', v_id,
          jsonb_build_object('location_id', p_location));
end;
$$;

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
    raise exception 'A sync was asked for less than a minute ago. Try again shortly.'
      using errcode = 'P0001', hint = 'pms_rate_limited';
  end if;
end;
$$;

revoke all on function public.pms_save_connection(uuid, text, text, integer, text, text, text, integer) from public, anon;
revoke all on function public.pms_set_rooms(uuid, integer) from public, anon;
revoke all on function public.pms_disconnect(uuid) from public, anon;
revoke all on function public.pms_request_sync(uuid) from public, anon;
grant execute on function public.pms_save_connection(uuid, text, text, integer, text, text, text, integer) to authenticated;
grant execute on function public.pms_set_rooms(uuid, integer) to authenticated;
grant execute on function public.pms_disconnect(uuid) to authenticated;
grant execute on function public.pms_request_sync(uuid) to authenticated;
