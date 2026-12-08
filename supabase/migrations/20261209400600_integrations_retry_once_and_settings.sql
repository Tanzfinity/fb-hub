-- Taventra Hub · Integration framework: one retry per failed run, and a wider settings check
-- (re-review N1, N2).
--
-- Apply 20261209400000–20261209400600 together, in one go (re-review N3): 400300 adds the
-- delivery-id constraint as validated, which fails if deliveries with old-format ids were
-- stored by 400000–400200 alone. Nothing has been applied to a remote database yet.
--
--  * N1: integration_sync_runs.retry_of names the failed run a retry was queued for, with a
--    unique index, so a failed run has at most one successor however often
--    integration_retry_run is called (two concurrent calls included: the second insert does
--    nothing). With attempt < 5 per run, a failure chain is at most 5 runs, and the runner makes
--    exactly one provider call per run (src/core/integrations/runner.ts, MAX_CALLS_PER_RUN),
--    so at most 5 provider attempts per failure. on delete set null: purging an old failed run
--    (integration_purge, 90 days) keeps its newer retry.
--  * N2: private.integration_config_ok, at any depth, refuses
--      - keys that, squashed (lower case, every character but a-z and 0-9 removed), contain
--        secret, password, passwd, passphrase, pwd, token, apikey, privatekey, accesskey,
--        credential, signature, authheader, authorization, cookie, jwt or bearer
--        (so X-API-KEY, access-key and a zero-width-joined to<ZWSP>ken are caught);
--      - keys with a word (split on camelCase and any separator) key, pass, auth or session
--        (so clientKey, X-Auth and sessionId are caught; passenger and monkey are not);
--      - string values that start with an HTTP auth scheme (Bearer, Basic, Token, Digest,
--        Negotiate, NTLM, HOBA, Mutual, OAuth, vapid, SCRAM-SHA-1/256, AWS4-HMAC-SHA256)
--        followed by whitespace, non-breaking and zero-width spaces included, and a
--        credential; user information in a URL with or without a scheme (scheme://u:p@h,
--        //u:p@h, u:p@h); or a JWT (eyJ….….).
--    It errs on refusing ("Basic plan" is refused). A heuristic and defence in depth only:
--    secrets belong in Vault. src/core/integrations/registry.ts (configHasSecrets) applies the
--    same rule in the app, and the settings server action (src/core/integrations/actions.ts)
--    refuses before calling the database.

alter table public.integration_sync_runs
  add column retry_of uuid references public.integration_sync_runs (id) on delete set null;
create unique index integration_sync_runs_retry_of_key on public.integration_sync_runs (retry_of);
comment on column public.integration_sync_runs.retry_of is
  'The failed run this retry was queued for; unique, so a failed run is retried at most once.';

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
     or exists (select 1 from public.integration_sync_runs c where c.retry_of = r.id)
     or exists (select 1 from public.integration_sync_runs n
                where n.connection_id = r.connection_id
                  and ((n.status = 'queued'
                        and coalesce(n.not_before, n.queued_at) > now() - interval '5 minutes')
                       or (n.status = 'running' and n.claimed_at > now() - interval '15 minutes'))) then
    return null;
  end if;
  insert into public.integration_sync_runs (organisation_id, connection_id, trigger, attempt, requested_by,
                                            not_before, retry_of)
  values (r.organisation_id, r.connection_id, 'retry', r.attempt + 1, r.requested_by,
          now() + make_interval(secs => p_delay_seconds), r.id)
  on conflict (retry_of) do nothing
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.integration_retry_run(uuid, integer) from public, anon, authenticated;
grant execute on function public.integration_retry_run(uuid, integer) to service_role;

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
       where regexp_replace(lower(keys.k), '[^a-z0-9]', '', 'g')
               ~ '(secret|password|passwd|passphrase|pwd|token|apikey|privatekey|accesskey|credential|signature|authheader|authorization|cookie|jwt|bearer)'
          or regexp_split_to_array(lower(regexp_replace(keys.k, '([a-z0-9])([A-Z])', '\1 \2', 'g')), '[^a-z0-9]+')
               && array['key', 'pass', 'auth', 'session']
     )
     and not exists (
       select 1
       from jsonb_path_query(p_config, 'strict $.**') as v(val)
       cross join lateral (select v.val #>> '{}' as s where jsonb_typeof(v.val) = 'string') str
       where str.s ~* ('^[[:space:]   -‍    ⁠　﻿]*'
                       || '(bearer|basic|token|digest|negotiate|ntlm|hoba|mutual|oauth|vapid|scram-sha-1|scram-sha-256|aws4-hmac-sha256)'
                       || '[[:space:]   -‍    ⁠　﻿]+'
                       || '[^[:space:]   -‍    ⁠　﻿]')
          or str.s ~* ('^[[:space:]   -‍    ⁠　﻿]*'
                       || '([a-z][a-z0-9+.-]*:)?//[^/?#[:space:]]*@')
          or str.s ~ ('^[[:space:]   -‍    ⁠　﻿]*'
                      || '[^[:space:]/?#@:]+:[^[:space:]/?#@]*@[^[:space:]/?#@]')
          or str.s ~ ('^[[:space:]   -‍    ⁠　﻿]*'
                      || 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.')
     );
$$;
revoke all on function private.integration_config_ok(jsonb) from public, anon, authenticated;
