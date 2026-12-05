-- Phase 8B follow-up: a built-in check on the public request-access form, with no
-- outside service. The page gets a signed challenge; the browser must find a number
-- whose SHA-256 with the challenge starts with 17 zero bits (about a second or two
-- of work, done while the person types). request_access() then checks the signature,
-- the work, that at least 3 seconds passed since the page loaded, that the challenge
-- is under 2 hours old and that it was not used before. Scripts that post the form
-- without running the page's code are refused, and each request costs a sender work.

-- Signing key: one random value, only readable by the functions below.
create table private.access_challenge_key (
  id boolean primary key default true check (id),
  key bytea not null default extensions.gen_random_bytes(32)
);
alter table private.access_challenge_key enable row level security;
insert into private.access_challenge_key default values;

-- Challenges already used (kept 3 hours, longer than a challenge lives, to refuse a second use).
create table private.access_challenge_uses (
  challenge_hash text primary key,
  used_at timestamptz not null default now()
);
alter table private.access_challenge_uses enable row level security;
create index access_challenge_uses_used_at_idx on private.access_challenge_uses (used_at);

create or replace function private.access_challenge_bits()
returns int language sql immutable set search_path = '' as $$ select 17 $$;
revoke all on function private.access_challenge_bits() from public, anon, authenticated;

create or replace function private.access_challenge_sign(p_challenge text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(extensions.hmac(convert_to(p_challenge, 'UTF8'), k.key, 'sha256'), 'hex')
  from private.access_challenge_key k
$$;
revoke all on function private.access_challenge_sign(text) from public, anon, authenticated;

-- Public: a new signed challenge for the request-access page.
create or replace function public.access_challenge()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_challenge text := 'v1.' || floor(extract(epoch from now()))::bigint || '.'
                      || encode(extensions.gen_random_bytes(16), 'hex');
begin
  return jsonb_build_object(
    'challenge', v_challenge,
    'signature', private.access_challenge_sign(v_challenge),
    'bits', private.access_challenge_bits()
  );
end;
$$;
revoke all on function public.access_challenge() from public;
grant execute on function public.access_challenge() to anon, authenticated;

-- True when sha256(challenge || ':' || solution) starts with p_bits zero bits.
create or replace function private.access_challenge_solved(p_challenge text, p_solution text, p_bits int)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  h bytea := extensions.digest(convert_to(p_challenge || ':' || p_solution, 'UTF8'), 'sha256');
  i int := 0;
  rest int := p_bits;
begin
  while rest >= 8 loop
    if get_byte(h, i) <> 0 then return false; end if;
    i := i + 1; rest := rest - 8;
  end loop;
  return rest = 0 or get_byte(h, i) < (256 >> rest);
end;
$$;
revoke all on function private.access_challenge_solved(text, text, int) from public, anon, authenticated;

-- The old five-argument version (no challenge) is removed, so the check cannot be skipped.
drop function public.request_access(text, text, text, text, text);

create function public.request_access(
  p_business_name text, p_contact_name text, p_email text, p_phone text,
  p_message text, p_challenge text, p_signature text, p_solution text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(coalesce(p_challenge, ''), '.');
  v_issued timestamptz;
  v_hash text;
begin
  -- The challenge: well formed, signed by us, 3 seconds to 2 hours old, solved, unused.
  if array_length(v_parts, 1) is distinct from 3 or v_parts[1] <> 'v1'
     or v_parts[2] !~ '^[0-9]{9,11}$' or v_parts[3] !~ '^[0-9a-f]{32}$'
     or coalesce(p_solution, '') !~ '^[0-9]{1,12}$'
     or coalesce(p_signature, '') <> private.access_challenge_sign(p_challenge) then
    raise exception 'The form check did not pass.' using errcode = '22023';
  end if;
  v_issued := to_timestamp(v_parts[2]::bigint);
  if v_issued > now() - interval '3 seconds' or v_issued < now() - interval '2 hours'
     or not private.access_challenge_solved(p_challenge, p_solution, private.access_challenge_bits()) then
    raise exception 'The form check did not pass.' using errcode = '22023';
  end if;
  delete from private.access_challenge_uses where used_at < now() - interval '3 hours';
  v_hash := encode(extensions.digest(p_challenge, 'sha256'), 'hex');
  insert into private.access_challenge_uses (challenge_hash) values (v_hash)
  on conflict do nothing;
  if not found then
    raise exception 'The form check did not pass.' using errcode = '22023';
  end if;

  if (select count(*) from public.access_requests where created_at > now() - interval '1 day') >= 100
     or (select count(*) from public.access_requests
         where email = lower(btrim(p_email))::extensions.citext and created_at > now() - interval '1 day') >= 3 then
    raise exception 'We have already received your request. We will be in touch.' using errcode = 'P0001';
  end if;
  insert into public.access_requests (business_name, contact_name, email, phone, message)
  values (btrim(p_business_name), btrim(p_contact_name), lower(btrim(p_email)),
          nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_message, '')), ''));
end;
$$;
revoke all on function public.request_access(text, text, text, text, text, text, text, text) from public;
grant execute on function public.request_access(text, text, text, text, text, text, text, text) to anon, authenticated;
