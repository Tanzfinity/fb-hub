-- Taventra Hub · Integration framework: the two reads behind Settings → Integrations →
-- Connections.
--
-- The provider catalogue and the Vault secret ids are not granted to signed-in users (and
-- stay that way). The settings screen needs to label each system honestly ("Not available
-- yet", "Disabled", "Mock (test only)", "Awaiting credentials"), so two definer functions
-- give integrations.manage holders of the named business exactly that, and nothing more:
--
--  * integration_overview(org) → per provider: key, kind, is_mock, supports_webhooks, its
--    platform switch (provider_enabled), the kill switch (platform_on) and whether mocks are
--    allowed (mocks_allowed). No business data.
--  * integration_connection_secrets(org) → per connection the caller can see (the same rule
--    as the connections' select policy): whether a credential and a signing secret are
--    stored. Never the secret or its Vault id.
--
-- Both raise 42501 for anyone without integrations.manage in that business. Granted to
-- authenticated only; nothing to anon.

create or replace function public.integration_overview(p_org uuid)
returns table (provider text, kind text, is_mock boolean, supports_webhooks boolean,
               provider_enabled boolean, platform_on boolean, mocks_allowed boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_org is null or not coalesce(p_org in (select private.rls_permission_orgs('integrations.manage')), false) then
    raise exception 'You do not have permission to manage connections here.' using errcode = '42501';
  end if;
  return query
    select p.key, p.kind, p.is_mock, p.supports_webhooks, p.enabled,
           coalesce((select s.value from private.app_settings s where s.key = 'integrations_enabled'), 'off') = 'on',
           coalesce((select s.value from private.app_settings s where s.key = 'integrations_allow_mocks'), 'off') = 'on'
    from private.integration_providers p
    order by p.is_mock, p.kind, p.key;
end;
$$;
revoke all on function public.integration_overview(uuid) from public, anon;
grant execute on function public.integration_overview(uuid) to authenticated;

create or replace function public.integration_connection_secrets(p_org uuid)
returns table (connection_id uuid, has_credential boolean, has_signing_secret boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_org is null or not coalesce(p_org in (select private.rls_permission_orgs('integrations.manage')), false) then
    raise exception 'You do not have permission to manage connections here.' using errcode = '42501';
  end if;
  return query
    select c.id, c.credential_secret_id is not null, c.webhook_secret_id is not null
    from public.integration_connections c
    where c.organisation_id = p_org
      and (c.location_id is null
           or coalesce(p_org in (select private.rls_permission_orgs('locations.access_all')), false)
           or coalesce((p_org, c.location_id) in
                         (select a.organisation_id, a.location_id from private.rls_assigned_locations() a), false));
end;
$$;
revoke all on function public.integration_connection_secrets(uuid) from public, anon;
grant execute on function public.integration_connection_secrets(uuid) to authenticated;
