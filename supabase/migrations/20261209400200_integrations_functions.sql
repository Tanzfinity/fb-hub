-- Taventra Hub · Integration framework 3/3: the functions that write the integration tables.
--
-- Nothing here calls another system: there is no pg_net call and no dispatcher. A queued sync
-- run waits until a worker (not built yet) claims it, as pms-sync claims a pms_sync_jobs row.
-- Every function is SECURITY DEFINER with an empty search_path.
--
-- Signed-in managers (integrations.manage, able to reach the property):
--  * integration_save_connection: create (status configured) or update a connection's
--    non-secret settings. Secrets are refused in config (keys that look like secrets).
--  * integration_set_status: disabled, configured or active. Active needs the provider to be
--    switched on platform-wide (private.integration_providers.enabled, off by default).
--  * integration_set_credential: stores a credential in Vault (two-step sign-in needed). The
--    value is never returned, logged or audited.
--  * integration_rotate_webhook_secret: makes a new signing secret, stores it in Vault and
--    returns it once (two-step sign-in needed).
--  * integration_delete_connection: removes the connection, its Vault secrets and its
--    history, references and deliveries.
--  * integration_request_sync: queues a manual sync, at most once a minute, for a
--    connection that is on (active, or in error after a failed sync).
-- Service role only (a future worker; execute revoked from public, anon and authenticated):
--  * integration_claim_run: the single-use claim (pms_claim_job pattern): a queued run, not
--    claimed, due and under 5 minutes overdue, on an active connection whose provider is on.
--    The only place a credential is read from Vault.
--  * integration_finish_run: records the outcome and counts of a claimed run (open 15 min).
--  * integration_retry_run: queues the next attempt of a failed run after a back-off.
--  * integration_upsert_ref: maps an external id to a record for a running sync.
--  * integration_finish_webhook: marks a delivery processed and drops its payload.
-- Anonymous (the webhook intake route; listed in catalogue_test.sql):
--  * integration_webhook_intake: checks the provider and connection are on, verifies the
--    HMAC-SHA256 signature with the connection's Vault secret, and stores the delivery once.
-- Housekeeping:
--  * private.integration_purge: deliveries after 30 days, sync runs after 90 days (not
--    scheduled here).

-- Caller check: returns the connection or raises 42501 -------------------------------------
create or replace function private.require_integration_connection(p_connection uuid)
returns public.integration_connections
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.integration_connections;
begin
  select * into v from public.integration_connections c where c.id = p_connection;
  if v.id is null
     or not coalesce(v.organisation_id in (select private.rls_permission_orgs('integrations.manage')), false)
     or not (v.location_id is null
             or coalesce(v.organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
             or coalesce((v.organisation_id, v.location_id) in
                           (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false)) then
    raise exception 'You do not have permission to manage this connection.' using errcode = '42501';
  end if;
  return v;
end;
$$;
revoke all on function private.require_integration_connection(uuid) from public, anon, authenticated;

-- Config must not carry secrets: refuse keys that look like one, at any depth -------------
create or replace function private.integration_config_ok(p_config jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_config) = 'object'
     and pg_column_size(p_config) <= 8192
     and not exists (
       select 1
       from jsonb_path_query(p_config, 'strict $.**') as v(val)
       cross join lateral (select jsonb_object_keys(v.val) as k where jsonb_typeof(v.val) = 'object') keys
       where keys.k ~* '(secret|password|passwd|token|api_?key|private_?key|credential|signature)'
     );
$$;
revoke all on function private.integration_config_ok(jsonb) from public, anon, authenticated;

-- Save a connection ---------------------------------------------------------------------
create or replace function public.integration_save_connection(
  p_org uuid, p_location uuid, p_provider text, p_config jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_id uuid;
  v_config jsonb := coalesce(p_config, '{}'::jsonb);
begin
  if p_org is null
     or not coalesce(p_org in (select private.rls_permission_orgs('integrations.manage')), false)
     or (p_location is not null
         and not exists (select 1 from public.locations l
                         where l.id = p_location and l.organisation_id = p_org and l.archived_at is null))
     or (p_location is not null
         and not (coalesce(p_org in (select private.rls_permission_orgs('locations.access_all')), false)
                  or coalesce((p_org, p_location) in
                                (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false))) then
    raise exception 'You do not have permission to manage connections here.' using errcode = '42501';
  end if;
  select p.kind into v_kind from private.integration_providers p where p.key = p_provider;
  if v_kind is null then
    raise exception 'Choose a system from the list.' using errcode = 'P0001';
  end if;
  if not private.integration_config_ok(v_config) then
    raise exception 'Settings must not include passwords, keys or tokens. Store those as the credential.'
      using errcode = 'P0001';
  end if;

  select c.id into v_id from public.integration_connections c
  where c.organisation_id = p_org and c.provider = p_provider
    and c.location_id is not distinct from p_location
  for update;
  if v_id is null then
    insert into public.integration_connections (organisation_id, location_id, provider, kind, status, config, created_by)
    values (p_org, p_location, p_provider, v_kind, 'configured', v_config, (select auth.uid()))
    returning id into v_id;
  else
    update public.integration_connections set config = v_config where id = v_id;
  end if;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (p_org, (select auth.uid()), 'event', 'integration_connection', v_id,
          jsonb_build_object('what', 'saved', 'provider', p_provider, 'location_id', p_location,
                             'config_keys', (select coalesce(jsonb_agg(k order by k), '[]'::jsonb)
                                             from jsonb_object_keys(v_config) k)));
  return v_id;
end;
$$;
revoke all on function public.integration_save_connection(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.integration_save_connection(uuid, uuid, text, jsonb) to authenticated;

-- Switch a connection on or off ---------------------------------------------------------
create or replace function public.integration_set_status(p_connection uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
begin
  if p_status is null or p_status not in ('disabled', 'configured', 'active') then
    raise exception 'Choose on or off.' using errcode = 'P0001';
  end if;
  if p_status = 'active'
     and not exists (select 1 from private.integration_providers p where p.key = v.provider and p.enabled) then
    raise exception 'This integration is not available yet.' using errcode = 'P0001', hint = 'integration_provider_off';
  end if;
  update public.integration_connections
  set status = p_status, last_error_code = case when p_status = 'active' then null else last_error_code end
  where id = v.id;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'status', 'from', v.status, 'to', p_status));
end;
$$;
revoke all on function public.integration_set_status(uuid, text) from public, anon;
grant execute on function public.integration_set_status(uuid, text) to authenticated;

-- Store the connection's credential in Vault (never returned) ---------------------------
create or replace function public.integration_set_credential(p_connection uuid, p_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
  v_name text := 'integration_credential_' || p_connection::text;
  v_secret uuid;
begin
  if not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to store a credential.' using errcode = '42501';
  end if;
  if p_secret is null or char_length(p_secret) not between 1 and 4000 then
    raise exception 'Enter the credential.' using errcode = 'P0001';
  end if;
  if v.credential_secret_id is not null
     and exists (select 1 from vault.secrets s where s.id = v.credential_secret_id) then
    perform vault.update_secret(v.credential_secret_id, p_secret);
  else
    v_secret := vault.create_secret(p_secret, v_name, 'Taventra Hub: integration connection credential');
    update public.integration_connections set credential_secret_id = v_secret where id = v.id;
  end if;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'credential_set'));
end;
$$;
revoke all on function public.integration_set_credential(uuid, text) from public, anon;
grant execute on function public.integration_set_credential(uuid, text) to authenticated;

-- New webhook signing secret, returned once --------------------------------------------
create or replace function public.integration_rotate_webhook_secret(p_connection uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
  v_value text := encode(extensions.gen_random_bytes(32), 'hex');
  v_secret uuid;
begin
  if not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to change the signing secret.' using errcode = '42501';
  end if;
  if not exists (select 1 from private.integration_providers p where p.key = v.provider and p.supports_webhooks) then
    raise exception 'This system does not send updates to Taventra Hub.' using errcode = 'P0001';
  end if;
  if v.webhook_secret_id is not null
     and exists (select 1 from vault.secrets s where s.id = v.webhook_secret_id) then
    perform vault.update_secret(v.webhook_secret_id, v_value);
  else
    v_secret := vault.create_secret(v_value, 'integration_webhook_' || p_connection::text,
                                    'Taventra Hub: integration webhook signing secret');
    update public.integration_connections set webhook_secret_id = v_secret where id = v.id;
  end if;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'webhook_secret_rotated'));
  return v_value;
end;
$$;
revoke all on function public.integration_rotate_webhook_secret(uuid) from public, anon;
grant execute on function public.integration_rotate_webhook_secret(uuid) to authenticated;

-- Remove a connection and its secrets ---------------------------------------------------
create or replace function public.integration_delete_connection(p_connection uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
begin
  delete from vault.secrets s where s.id in (v.credential_secret_id, v.webhook_secret_id);
  delete from public.integration_connections where id = v.id;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'deleted', 'provider', v.provider));
end;
$$;
revoke all on function public.integration_delete_connection(uuid) from public, anon;
grant execute on function public.integration_delete_connection(uuid) to authenticated;

-- Sync now: at most once a minute, active connections only ------------------------------
create or replace function public.integration_request_sync(p_connection uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
  v_id uuid;
  v_run uuid;
begin
  if v.status not in ('active', 'error')
     or not exists (select 1 from private.integration_providers p where p.key = v.provider and p.enabled) then
    raise exception 'Switch the connection on first.' using errcode = 'P0001';
  end if;
  update public.integration_connections
  set last_sync_requested_at = now()
  where id = v.id
    and (last_sync_requested_at is null or last_sync_requested_at <= now() - interval '1 minute')
  returning id into v_id;
  if v_id is null then
    raise exception 'Wait a minute before syncing again' using errcode = 'P0001', hint = 'integration_rate_limited';
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, requested_by)
  values (v.organisation_id, v.id, 'manual', (select auth.uid()))
  returning id into v_run;
  return v_run;
end;
$$;
revoke all on function public.integration_request_sync(uuid) from public, anon;
grant execute on function public.integration_request_sync(uuid) to authenticated;

-- Claim a queued run (service role only) ------------------------------------------------
create or replace function public.integration_claim_run(p_run uuid)
returns table (
  run_id uuid, connection_id uuid, organisation_id uuid, location_id uuid, provider text,
  kind text, config jsonb, credential text, attempt integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conn uuid;
begin
  update public.integration_sync_runs r
  set status = 'running', claimed_at = now()
  where r.id = p_run
    and r.status = 'queued'
    and r.claimed_at is null
    and coalesce(r.not_before, r.queued_at) <= now()
    and coalesce(r.not_before, r.queued_at) > now() - interval '5 minutes'
    and exists (select 1 from public.integration_connections c
                join private.integration_providers p on p.key = c.provider
                where c.id = r.connection_id and c.status in ('active', 'error') and p.enabled)
  returning r.connection_id into v_conn;
  if v_conn is null then
    return;
  end if;
  return query
    select r.id, c.id, c.organisation_id, c.location_id, c.provider, c.kind, c.config,
           (select ds.decrypted_secret from vault.decrypted_secrets ds where ds.id = c.credential_secret_id),
           r.attempt
    from public.integration_sync_runs r
    join public.integration_connections c on c.id = r.connection_id
    where r.id = p_run;
end;
$$;
revoke all on function public.integration_claim_run(uuid) from public, anon, authenticated;
grant execute on function public.integration_claim_run(uuid) to service_role;

-- Record the outcome of a claimed run (service role only) -------------------------------
create or replace function public.integration_finish_run(
  p_run uuid, p_status text, p_records_in integer, p_created integer, p_updated integer,
  p_skipped integer, p_error_code text, p_error_detail text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn uuid;
begin
  if p_status is null or p_status not in ('succeeded', 'partial', 'failed') then
    raise exception 'Unknown sync outcome.' using errcode = '22023';
  end if;
  if (p_status = 'failed') <> (p_error_code is not null)
     or (p_error_code is not null and p_error_code not in ('auth', 'timeout', 'rate_limited', 'fault', 'config', 'validation'))
     or least(coalesce(p_records_in, 0), coalesce(p_created, 0), coalesce(p_updated, 0), coalesce(p_skipped, 0)) < 0 then
    raise exception 'The sync outcome is not valid.' using errcode = '22023';
  end if;
  update public.integration_sync_runs r
  set status = p_status, finished_at = now(),
      records_in = coalesce(p_records_in, 0), records_created = coalesce(p_created, 0),
      records_updated = coalesce(p_updated, 0), records_skipped = coalesce(p_skipped, 0),
      error_code = p_error_code, error_detail = left(p_error_detail, 200)
  where r.id = p_run and r.status = 'running' and r.claimed_at > now() - interval '15 minutes'
  returning r.connection_id into v_conn;
  if v_conn is null then
    raise exception 'This sync run is not open.' using errcode = 'P0001';
  end if;
  if p_status = 'failed' then
    update public.integration_connections
    set status = case when status = 'active' then 'error' else status end, last_error_code = p_error_code
    where id = v_conn;
  else
    update public.integration_connections
    set status = case when status = 'error' then 'active' else status end,
        last_synced_at = now(), last_error_code = null
    where id = v_conn;
  end if;
end;
$$;
revoke all on function public.integration_finish_run(uuid, text, integer, integer, integer, integer, text, text)
  from public, anon, authenticated;
grant execute on function public.integration_finish_run(uuid, text, integer, integer, integer, integer, text, text)
  to service_role;

-- Queue the next attempt of a failed run (service role only) ----------------------------
-- Auth and config failures are not retried: they need a person to fix the connection.
create or replace function public.integration_retry_run(p_run uuid, p_delay_seconds integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.integration_sync_runs;
  v_id uuid;
begin
  if p_delay_seconds is null or p_delay_seconds not between 0 and 3600 then
    raise exception 'The retry delay is not valid.' using errcode = '22023';
  end if;
  select * into r from public.integration_sync_runs x where x.id = p_run;
  if r.id is null or r.status <> 'failed' or r.error_code in ('auth', 'config', 'validation') or r.attempt >= 5
     or exists (select 1 from public.integration_sync_runs n
                where n.connection_id = r.connection_id and n.status in ('queued', 'running')) then
    return null;
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, attempt, requested_by, not_before)
  values (r.organisation_id, r.connection_id, 'retry', r.attempt + 1, r.requested_by,
          now() + make_interval(secs => p_delay_seconds))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.integration_retry_run(uuid, integer) from public, anon, authenticated;
grant execute on function public.integration_retry_run(uuid, integer) to service_role;

-- Map an external id to a record during a running sync (service role only) --------------
-- Returns the record the external id is (now) mapped to: the existing one when it was seen
-- before, so a caller never creates a second copy.
create or replace function public.integration_upsert_ref(
  p_run uuid, p_external_type text, p_external_id text, p_entity_type text, p_entity_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conn uuid;
  v_org uuid;
  v_provider text;
  v_entity uuid;
begin
  select c.id, c.organisation_id, c.provider into v_conn, v_org, v_provider
  from public.integration_sync_runs r
  join public.integration_connections c on c.id = r.connection_id
  where r.id = p_run and r.status = 'running';
  if v_conn is null then
    raise exception 'This sync run is not open.' using errcode = 'P0001';
  end if;
  insert into public.integration_external_refs as x (organisation_id, connection_id, provider, external_type,
                                                     external_id, entity_type, entity_id)
  values (v_org, v_conn, v_provider, p_external_type, p_external_id, p_entity_type, p_entity_id)
  on conflict (connection_id, external_type, external_id) do update set last_seen_at = now()
  returning x.entity_id into v_entity;
  return v_entity;
end;
$$;
revoke all on function public.integration_upsert_ref(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.integration_upsert_ref(uuid, text, text, text, uuid) to service_role;

-- Webhook intake (anonymous: the sending system has no Taventra Hub session) -------------
-- Returns one of: stored, duplicate, disabled, not_found, bad_signature, stale, bad_request.
-- The signature is hex HMAC-SHA256 of "<timestamp>.<delivery id>.<body>" with the
-- connection's secret; the timestamp (Unix seconds) must be within 5 minutes. Unsigned or
-- wrongly signed deliveries are not stored.
create or replace function public.integration_webhook_intake(
  p_provider text, p_connection uuid, p_delivery_id text, p_timestamp bigint, p_signature text,
  p_event_type text, p_body text
)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c public.integration_connections;
  v_secret text;
  v_expected text;
  v_given text := lower(regexp_replace(coalesce(p_signature, ''), '^sha256=', '', 'i'));
  v_payload jsonb;
  v_id uuid;
begin
  if not exists (select 1 from private.integration_providers p
                 where p.key = p_provider and p.enabled and p.supports_webhooks) then
    return 'disabled';
  end if;
  select * into c from public.integration_connections x
  where x.id = p_connection and x.provider = p_provider and x.status in ('active', 'error');
  if c.id is null or c.webhook_secret_id is null then
    return 'not_found';
  end if;
  if p_delivery_id is null or p_delivery_id !~ '^[A-Za-z0-9._:-]{1,120}$'
     or (p_event_type is not null and p_event_type !~ '^[A-Za-z0-9._:-]{1,80}$')
     or p_body is null or octet_length(p_body) > 262144 or p_timestamp is null
     or v_given !~ '^[0-9a-f]{64}$' then
    return 'bad_request';
  end if;
  if abs(extract(epoch from now()) - p_timestamp) > 300 then
    return 'stale';
  end if;
  select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.id = c.webhook_secret_id;
  if v_secret is null then
    return 'not_found';
  end if;
  v_expected := encode(extensions.hmac(p_timestamp::text || '.' || p_delivery_id || '.' || p_body, v_secret, 'sha256'), 'hex');
  -- compare digests rather than the strings, so the comparison time says nothing about the secret
  if extensions.digest(v_expected, 'sha256') <> extensions.digest(v_given, 'sha256') then
    return 'bad_signature';
  end if;
  begin
    v_payload := p_body::jsonb;
  exception when others then
    return 'bad_request';
  end;
  insert into public.integration_webhook_events (organisation_id, connection_id, provider, delivery_id, event_type,
                                                 signature_verified, payload, payload_sha256)
  values (c.organisation_id, c.id, c.provider, p_delivery_id, p_event_type, true, v_payload,
          encode(extensions.digest(p_body, 'sha256'), 'hex'))
  on conflict (connection_id, delivery_id) do nothing
  returning id into v_id;
  return case when v_id is null then 'duplicate' else 'stored' end;
end;
$$;
revoke all on function public.integration_webhook_intake(text, uuid, text, bigint, text, text, text) from public;
grant execute on function public.integration_webhook_intake(text, uuid, text, bigint, text, text, text)
  to anon, authenticated;

-- Mark a delivery processed and drop its payload (service role only) --------------------
create or replace function public.integration_finish_webhook(p_event uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.integration_webhook_events
  set processed_at = now(), payload = null, error = left(p_error, 200)
  where id = p_event and processed_at is null;
  if not found then
    raise exception 'This delivery is not open.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function public.integration_finish_webhook(uuid, text) from public, anon, authenticated;
grant execute on function public.integration_finish_webhook(uuid, text) to service_role;

-- Housekeeping (not scheduled yet) ------------------------------------------------------
create or replace function private.integration_purge()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.integration_webhook_events where received_at < now() - interval '30 days';
  delete from public.integration_sync_runs
  where finished_at is not null and finished_at < now() - interval '90 days';
$$;
revoke all on function private.integration_purge() from public, anon, authenticated;
