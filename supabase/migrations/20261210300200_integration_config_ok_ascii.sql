-- Taventra Hub - Integration framework: private.integration_config_ok with ASCII-only source.
--
-- 20261209400600 wrote the Unicode spaces of its whitespace class (U+00A0, U+1680,
-- U+2000-U+200D, U+2028, U+2029, U+202F, U+205F, U+2060, U+3000, U+FEFF) as literal
-- characters. Copying that file into a database by hand turned some of them into ASCII
-- spaces, which silently changes the class (a range that starts at a plain space covers
-- almost every character). This version writes the same class with regex escapes
-- (\uXXXX, valid inside bracket expressions in PostgreSQL advanced regular expressions),
-- so the source is pure ASCII and behaves as the original file intended. No other change.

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
       where str.s ~* ('^[[:space:]\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]*'
                       || '(bearer|basic|token|digest|negotiate|ntlm|hoba|mutual|oauth|vapid|scram-sha-1|scram-sha-256|aws4-hmac-sha256)'
                       || '[[:space:]\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]+'
                       || '[^[:space:]\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]')
          or str.s ~* ('^[[:space:]\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]*'
                       || '([a-z][a-z0-9+.-]*:)?//[^/?#[:space:]]*@')
          or str.s ~ ('^[[:space:]\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]*'
                      || '[^[:space:]/?#@:]+:[^[:space:]/?#@]*@[^[:space:]/?#@]')
          or str.s ~ ('^[[:space:]\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]*'
                      || 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.')
     );
$$;
revoke all on function private.integration_config_ok(jsonb) from public, anon, authenticated;
