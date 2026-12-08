-- Taventra Hub · Integration framework: stricter settings check and two-step delete
-- (review M5, M6, M9).
--
--  * private.integration_config_ok: settings (config) are refused when, at any depth,
--      - a key looks like a secret: contains secret, password, passwd, pwd, token, api_key /
--        apikey, private_key, credential, signature or auth_header; or is exactly "key"; or
--        ends in "_key" or "Key";
--      - a string value looks like one: starts with "Bearer " or "Basic ", or is a URL with
--        user information (scheme://user[:pass]@host).
--    This is defence in depth: secrets belong in Vault (integration_set_credential), and the
--    provider's own settings schema is the first check. src/core/integrations/registry.ts
--    (configHasSecrets) applies the same rule in the app.
--  * integration_delete_connection needs a two-step sign-in (aal2), like setting a credential
--    or rotating the signing secret, because it destroys the connection's Vault secrets.
--  * Who manages which connection (unchanged, now stated and tested): a holder of
--    integrations.manage manages every business-wide connection (location_id null) in their
--    business, and a property connection only when they can reach the property
--    (locations.access_all or an assignment there). See private.require_integration_connection
--    (20261209400200) and suite T14.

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
       where keys.k ~* '(secret|password|passwd|pwd|token|api_?key|private_?key|credential|signature|auth_?header)'
          or lower(keys.k) = 'key'
          or keys.k ~ '(_[Kk][Ee][Yy]|Key)$'
     )
     and not exists (
       select 1
       from jsonb_path_query(p_config, 'strict $.**') as v(val)
       where jsonb_typeof(v.val) = 'string'
         and ((v.val #>> '{}') ~* '^\s*(bearer|basic)\s'
              or (v.val #>> '{}') ~* '^[a-z][a-z0-9+.-]*://[^/?#\s]*@')
     );
$$;
revoke all on function private.integration_config_ok(jsonb) from public, anon, authenticated;

create or replace function public.integration_delete_connection(p_connection uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.integration_connections := private.require_integration_connection(p_connection);
begin
  if not private.session_is_aal2() then
    raise exception 'Sign in with two-step verification to remove a connection.' using errcode = '42501';
  end if;
  delete from vault.secrets s where s.id in (v.credential_secret_id, v.webhook_secret_id);
  delete from public.integration_connections where id = v.id;
  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (v.organisation_id, (select auth.uid()), 'event', 'integration_connection', v.id,
          jsonb_build_object('what', 'deleted', 'provider', v.provider));
end;
$$;
revoke all on function public.integration_delete_connection(uuid) from public, anon;
grant execute on function public.integration_delete_connection(uuid) to authenticated;
