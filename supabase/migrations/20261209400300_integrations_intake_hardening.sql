-- Taventra Hub · Integration framework: webhook intake hardening (review I1, M1, M2, M3).
--
--  * Kill switch in SQL. private.app_settings 'integrations_enabled' must be 'on' or the intake
--    stores nothing and answers 'disabled'. This, not the app's INTEGRATIONS_ENABLED flag, is
--    the switch that stops intake: the function is callable by anon through the API directly,
--    so the app flags are only a second layer. Absent means off.
--  * Mock providers in SQL. A provider with is_mock is refused ('disabled') unless
--    private.app_settings 'integrations_allow_mocks' is 'on'. Absent means refused.
--  * Signing scheme v2. The signed string is
--        <timestamp> LF <delivery id> LF <event type or empty> LF <body>
--    (LF = newline). Timestamp, delivery id and event type cannot contain a newline, so every
--    field boundary is fixed; the event type is now signed. Delivery ids are restricted to
--    ^[A-Za-z0-9_-]{1,128}$ (no dots), here and in the table.
--  * One answer for every failure that would tell an anonymous caller whether a connection
--    exists: unknown connection, wrong provider, inactive connection, no signing secret and a
--    bad signature all return 'rejected'. The precise reason goes to the server log only
--    (RAISE LOG: connection id and reason, never a secret, signature or body).
--    Answers: stored, duplicate, disabled, rejected, stale, bad_request. Format and time
--    checks run before any lookup, so they reveal nothing about connections.

alter table public.integration_webhook_events
  drop constraint integration_webhook_events_delivery_id_check;
alter table public.integration_webhook_events
  add constraint integration_webhook_events_delivery_id_check check (delivery_id ~ '^[A-Za-z0-9_-]{1,128}$');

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
  v_reason text;
begin
  -- 1. the platform switch, then the provider switch and the mock rule
  if coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') <> 'on'
     or not exists (select 1 from private.integration_providers p
                    where p.key = p_provider and p.enabled and p.supports_webhooks
                      and (not p.is_mock
                           or coalesce((select s.value from private.app_settings s
                                        where s.key = 'integrations_allow_mocks'), 'off') = 'on')) then
    return 'disabled';
  end if;
  -- 2. format and time, before anything about the connection is looked up
  if p_connection is null
     or p_delivery_id is null or p_delivery_id !~ '^[A-Za-z0-9_-]{1,128}$'
     or (p_event_type is not null and p_event_type !~ '^[A-Za-z0-9._:-]{1,80}$')
     or p_body is null or octet_length(p_body) > 262144 or p_timestamp is null
     or v_given !~ '^[0-9a-f]{64}$' then
    return 'bad_request';
  end if;
  if abs(extract(epoch from now()) - p_timestamp) > 300 then
    return 'stale';
  end if;
  -- 3. the connection and its secret; every failure from here looks the same to the caller
  select * into c from public.integration_connections x where x.id = p_connection;
  if c.id is null then
    v_reason := 'no_connection';
  elsif c.provider <> p_provider then
    v_reason := 'wrong_provider';
  elsif c.status not in ('active', 'error') then
    v_reason := 'inactive';
  elsif c.webhook_secret_id is null then
    v_reason := 'no_secret';
  else
    select ds.decrypted_secret into v_secret from vault.decrypted_secrets ds where ds.id = c.webhook_secret_id;
    if v_secret is null then
      v_reason := 'no_secret';
    else
      v_expected := encode(extensions.hmac(
        p_timestamp::text || E'\n' || p_delivery_id || E'\n' || coalesce(p_event_type, '') || E'\n' || p_body,
        v_secret, 'sha256'), 'hex');
      -- compare digests, so the comparison time says nothing about the secret
      if extensions.digest(v_expected, 'sha256') <> extensions.digest(v_given, 'sha256') then
        v_reason := 'bad_signature';
      end if;
    end if;
  end if;
  if v_reason is not null then
    raise log 'integration_webhook_intake rejected: provider=% connection=% reason=%', p_provider, p_connection, v_reason;
    return 'rejected';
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
