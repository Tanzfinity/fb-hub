-- Taventra Hub · The personal link of a demo (owner decision of 30/12/2026).
-- The link carries 256 random bits after a "#", which no browser sends to a server by itself, so it is in no address, log or referrer.
-- The database keeps its hash. There is nothing to guess: a wrong link gets the same answer as one that has ended, and is not looked
-- up unless it has the right form. A new link stops the old one, and the end of the demo stops them all.
-- own: the first opening makes the contact's own account with a password they choose; an email that has an account signs in to it.
-- sample: the link signs in to the copy, on any device, for as long as the demo lasts. Its password comes from the link and is
-- replaced with it; nobody chooses or sees it.
-- Roll back: docs/rollback/2027-01-20-console-demos.sql

create function private.demo_by_token(p_token text) returns private.demos
language sql stable security definer set search_path = ''
as $function$
  select d.* from private.demos d
  where p_token ~ '^[A-Za-z0-9_-]{43}$' and d.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
$function$;
create function private.demo_link_password(p_token text) returns text
language sql immutable set search_path = ''
as $function$ select encode(extensions.digest('taventra-demo-link:' || p_token, 'sha256'), 'hex'); $function$;

-- The account somebody signs in to with an email address. One that was started and never confirmed can't be signed in to.
create function private.demo_account(p_email extensions.citext) returns uuid
language sql stable security definer set search_path = ''
as $function$
  select u.id from auth.users u where lower(u.email) = lower(p_email::text) and u.email_confirmed_at is not null and u.deleted_at is null and not u.is_anonymous
  order by u.created_at limit 1;
$function$;

-- Makes an account with a password, confirmed: the owner of Taventra Hub gave the link to this person.
create function private.demo_make_user(p_email text, p_name text, p_password text) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare v_id uuid;
begin
  -- an account that nobody could ever sign in to is taken over, not doubled
  select u.id into v_id from auth.users u where lower(u.email) = lower(p_email) and u.email_confirmed_at is null and u.deleted_at is null and not u.is_sso_user
    and not exists (select 1 from public.memberships m where m.user_id = u.id) order by u.created_at limit 1 for update;
  if v_id is not null then
    update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), email_confirmed_at = now(), confirmation_token = '', recovery_token = '',
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}') || jsonb_build_object('full_name', p_name), updated_at = now() where id = v_id;
    update public.profiles set full_name = p_name where id = v_id;
  else
    v_id := gen_random_uuid();
    -- Supabase Auth reads the text columns of a sign-in as text: empty, never null
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', lower(p_email), extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(), '', '', '', '',
      '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', p_name), now(), now());
  end if;
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', lower(p_email), 'email_verified', true), 'email', now(), now(), now())
  on conflict do nothing;
  return v_id;
end;
$function$;

-- A new secret for a demo; the only moment at which it is known. A copy's sign-in gets the matching password and its open sessions end.
create function private.demo_new_link(p_demo uuid) returns text
language plpgsql security definer set search_path = ''
as $function$
declare
  v_token text := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  d private.demos;
begin
  update private.demos set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex') where id = p_demo returning * into d;
  if d.kind = 'sample' and d.login_user_id is null then
    update private.demos set login_user_id = private.demo_make_user('demo@' || private.demo_copy_name(p_demo) || '.oakmere-demo.test', 'Alex Taylor', private.demo_link_password(v_token)) where id = p_demo;
  elsif d.kind = 'sample' then
    update auth.users set encrypted_password = extensions.crypt(private.demo_link_password(v_token), extensions.gen_salt('bf', 10)), updated_at = now() where id = d.login_user_id;
    delete from auth.sessions where user_id = d.login_user_id;
  end if;
  return v_token;
end;
$function$;
revoke all on function private.demo_by_token(text), private.demo_link_password(text), private.demo_account(extensions.citext), private.demo_make_user(text, text, text), private.demo_new_link(uuid)
  from public, anon, authenticated;

-- What the page of a link shows. Only somebody with the link gets more than "none".
create function public.demo_link(p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  d private.demos := private.demo_by_token(p_token);
  v_user uuid := (select auth.uid());
  v_account uuid;
begin
  if d.id is null or d.bought_at is not null then return jsonb_build_object('state', 'none'); end if;
  if d.ends_at <= now() or d.delete_asked_at is not null then return jsonb_build_object('state', 'ended', 'kind', d.kind); end if;
  if d.kind = 'sample' then
    return jsonb_build_object('kind', d.kind, 'ends_at', d.ends_at,
      'state', case d.build_state when 'ready' then 'open' when 'failed' then 'failed' else 'preparing' end,
      -- whoever is signed in as somebody else is asked before the link signs them out
      'signed_in', v_user is not null and v_user is distinct from d.login_user_id);
  end if;
  v_account := coalesce(d.login_user_id, private.demo_account(d.contact_email));
  return jsonb_build_object('kind', d.kind, 'ends_at', d.ends_at, 'business', d.business_name, 'name', d.contact_name, 'email', d.contact_email,
    'state', case when v_account is null then 'account' when v_user = v_account then 'open' else 'sign_in' end,
    'signed_in', v_user is not null and v_user is distinct from v_account);
end;
$function$;

-- The sign-in of a copy, for whoever has its link.
create function public.demo_open_sample(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.demo_by_token(p_token);
begin
  if d.id is null or d.kind <> 'sample' or d.build_state <> 'ready' or d.ends_at <= now() or d.delete_asked_at is not null or d.organisation_id is null then
    raise exception 'This link does not open a demo.' using errcode = 'P0002';
  end if;
  update private.demos set opened_at = coalesce(opened_at, now()), last_opened_at = now() where id = d.id;
  return (select jsonb_build_object('email', u.email, 'password', private.demo_link_password(p_token), 'slug', o.slug)
          from auth.users u, public.organisations o where u.id = d.login_user_id and o.id = d.organisation_id);
end;
$function$;

-- An own workspace: the contact's account, with the password they chose. Once, and never over an account that exists.
create function public.demo_make_account(p_token text, p_name text, p_password text) returns text
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos;
begin
  select * into d from private.demos where id = (private.demo_by_token(p_token)).id for update;
  if d.id is null or d.kind <> 'own' or d.ends_at <= now() or d.delete_asked_at is not null or d.bought_at is not null then
    raise exception 'This link does not open a demo.' using errcode = 'P0002';
  end if;
  if d.login_user_id is not null or private.demo_account(d.contact_email) is not null then
    raise exception 'There is already an account with this email. Sign in instead.' using errcode = 'P0001', hint = 'has_account';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 120 then raise exception 'Enter your name.' using errcode = 'P0001'; end if;
  -- 72 bytes is all that the hash looks at
  if char_length(coalesce(p_password, '')) < 10 or octet_length(p_password) > 72 or p_password !~ '[A-Za-z]' or p_password !~ '[0-9]' then
    raise exception 'Use at least 10 characters, with letters and numbers.' using errcode = 'P0001';
  end if;
  update private.demos set login_user_id = private.demo_make_user(d.contact_email::text, btrim(p_name), p_password), opened_at = now(), last_opened_at = now() where id = d.id;
  return d.contact_email::text;
end;
$function$;

-- An own workspace, by somebody signed in with the email it was given to. Answers with its address, or null while it is still to be set up.
create function public.demo_claim(p_token text) returns text
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos; v_user uuid := (select auth.uid());
begin
  select * into d from private.demos where id = (private.demo_by_token(p_token)).id for update;
  if d.id is null or d.kind <> 'own' or d.ends_at <= now() or d.delete_asked_at is not null or d.bought_at is not null or v_user is null
     or v_user is distinct from coalesce(d.login_user_id, private.demo_account(d.contact_email)) then
    raise exception 'This link does not open a demo.' using errcode = 'P0002';
  end if;
  update private.demos set login_user_id = v_user, opened_at = coalesce(opened_at, now()), last_opened_at = now() where id = d.id;
  return (select o.slug from public.organisations o where o.id = d.organisation_id);
end;
$function$;

-- For the set-up form: the demo that this person is about to set up.
create function public.my_demo_to_set_up() returns jsonb
language sql stable security definer set search_path = ''
as $function$
  select jsonb_build_object('business', d.business_name, 'ends_at', d.ends_at) from private.demos d where d.id = private.demo_to_set_up() and (select auth.uid()) is not null;
$function$;

-- A demo of mine that is over: closes it at once if the job hasn't yet. Without an address, the first of mine.
create function public.my_ended_demo(p_slug text default null) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare v_org uuid; v_out jsonb;
begin
  select o.id, jsonb_build_object('slug', o.slug, 'name', o.name, 'kind', d.kind, 'ended_at', o.demo_expires_at) into v_org, v_out
  from public.organisations o join public.memberships m on m.organisation_id = o.id join private.demos d on d.organisation_id = o.id
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.deleted_at is null and o.is_demo and o.archived_at is null and o.demo_expires_at <= now()
    and (p_slug is null or o.slug = lower(p_slug))
  order by o.demo_expires_at desc limit 1;
  if v_org is not null then perform private.demo_pause_ended(v_org); end if;
  return v_out;
end;
$function$;

revoke all on function public.demo_link(text), public.demo_open_sample(text), public.demo_make_account(text, text, text), public.demo_claim(text), public.my_demo_to_set_up(), public.my_ended_demo(text) from public, anon, authenticated;
grant execute on function public.demo_link(text), public.demo_open_sample(text), public.demo_make_account(text, text, text) to anon, authenticated;
grant execute on function public.demo_claim(text), public.my_demo_to_set_up(), public.my_ended_demo(text) to authenticated;
