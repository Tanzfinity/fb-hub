-- Taventra Hub · Demos in the Taventra Console (owner decision of 30/12/2026).
-- Every function asks for a platform administrator who has passed two-step sign-in, and writes down who did what (never the link).
-- Two administrators at once: each function holds the demo's row, so the second sees what the first did.
-- Roll back: docs/rollback/2027-01-20-console-demos.sql

create function private.require_demo_admin() returns void
language plpgsql stable security definer set search_path = ''
as $function$
begin
  perform private.require_platform_admin();
  if not private.session_is_aal2() then
    raise exception 'Giving demos needs two-step sign-in.' using errcode = '42501', hint = 'two_step';
  end if;
end;
$function$;

-- How many copies of the example business may be there at once. private.app_settings can hold another number.
create function private.demo_copies_max() returns integer
language sql stable security definer set search_path = ''
as $function$
  select coalesce((select s.value::integer from private.app_settings s where s.key = 'demo_copies_max' and s.value ~ '^[0-9]{1,3}$'), 10);
$function$;
create function private.demo_copies_now() returns integer
language sql stable security definer set search_path = ''
as $function$
  select count(*)::integer from private.demos d where d.kind = 'sample' and (d.organisation_id is not null or d.ends_at > now() and d.build_state = 'waiting');
$function$;

create function private.require_demo(p_demo uuid) returns private.demos
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos;
begin
  perform private.require_demo_admin();
  select * into d from private.demos where id = p_demo for update;
  if d.id is null then raise exception 'This demo is not there any more.' using errcode = 'P0001'; end if;
  if d.bought_at is not null then raise exception 'This business has bought Taventra Hub. Look after it under Businesses.' using errcode = 'P0001'; end if;
  if d.delete_asked_at is not null then raise exception 'This demo is being deleted.' using errcode = 'P0001'; end if;
  return d;
end;
$function$;

-- The end of the last day, UK time.
create function private.demo_last_day(p_last_day date) returns timestamptz
language plpgsql stable set search_path = ''
as $function$
declare v_today date := (now() at time zone 'Europe/London')::date;
begin
  if p_last_day is null or p_last_day < v_today or p_last_day > v_today + 365 then
    raise exception 'Choose a last day from today, up to a year ahead.' using errcode = 'P0001';
  end if;
  return private.uk_day_start(p_last_day, true);
end;
$function$;

create function private.demo_check_modules(p_modules text[]) returns text[]
language plpgsql stable security definer set search_path = ''
as $function$
declare v text[] := private.demo_modules_with_needs(p_modules);
begin
  if cardinality(v) = 0 then raise exception 'Choose at least one module.' using errcode = 'P0001'; end if;
  return v;
end;
$function$;
revoke all on function private.require_demo_admin(), private.demo_copies_max(), private.demo_copies_now(), private.require_demo(uuid), private.demo_last_day(date), private.demo_check_modules(text[])
  from public, anon, authenticated;

create function public.admin_demos() returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
begin
  perform private.require_demo_admin();
  return jsonb_build_object('copies', private.demo_copies_now(), 'copies_max', private.demo_copies_max(), 'demos', coalesce((
    select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'business', d.business_name, 'contact', d.contact_name, 'email', d.contact_email, 'modules', d.modules,
        'ends_at', d.ends_at, 'created_at', d.created_at, 'organisation_id', d.organisation_id, 'opened_at', d.opened_at,
        'last_opened_at', greatest(d.last_opened_at, (select max(u.last_sign_in_at) from public.memberships m join auth.users u on u.id = m.user_id where m.organisation_id = d.organisation_id)),
        'has_account', d.kind = 'own' and d.login_user_id is not null,
        'state', case when d.delete_asked_at is not null then 'deleting' when d.bought_at is not null then 'bought' when d.ends_at <= now() then 'ended'
                      when d.build_state = 'failed' then 'failed' when d.build_state = 'waiting' then 'preparing' when d.opened_at is null then 'not_opened' else 'running' end,
        'bought_at', d.bought_at) order by d.bought_at is not null, d.ends_at <= now(), d.created_at desc)
    from private.demos d), '[]'::jsonb));
end;
$function$;

-- Makes the demo and answers with the secret of its link, once. The id comes from the form: a second click changes the link of the
-- same demo instead of making another one.
create function public.admin_create_demo(p_id uuid, p_kind text, p_business text, p_contact text, p_email text, p_modules text[], p_last_day date, p_request uuid default null) returns text
language plpgsql security definer set search_path = ''
as $function$
declare
  v_ends timestamptz;
  v_modules text[];
  v_email extensions.citext := lower(btrim(p_email));
  v_token text;
begin
  perform private.require_demo_admin();
  if p_id is null or p_kind is null or p_kind not in ('own', 'sample') then raise exception 'Choose the kind of demo.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_business, ''))) not between 2 and 120 then raise exception 'Enter the name of the business.' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_contact, ''))) not between 2 and 120 then raise exception 'Enter the name of the contact.' using errcode = 'P0001'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then raise exception 'Enter a valid email address.' using errcode = 'P0001'; end if;
  -- one administrator at a time from here: the limit and the "already has one" look at the other demos
  perform pg_advisory_xact_lock(hashtextextended('demo_create', 0));
  if exists (select 1 from private.demos d where d.id = p_id) then
    if not exists (select 1 from private.demos d where d.id = p_id and d.created_by = (select auth.uid()) and d.opened_at is null and d.created_at > now() - interval '10 minutes') then
      raise exception 'This demo has already been made. It is in the list.' using errcode = 'P0001';
    end if;
    return private.demo_new_link(p_id);
  end if;
  v_ends := private.demo_last_day(p_last_day);
  v_modules := private.demo_check_modules(p_modules);
  if exists (select 1 from private.demos d where d.contact_email = v_email and d.kind = p_kind and d.bought_at is null and d.delete_asked_at is null and d.ends_at > now()) then
    raise exception 'This email already has a demo like this one that is still running. Extend that one, or end it first.' using errcode = 'P0001';
  end if;
  if p_kind = 'sample' and private.demo_copies_now() >= private.demo_copies_max() then
    raise exception 'There are already % example demos, the most at once. End one first.', private.demo_copies_max() using errcode = 'P0001';
  end if;
  insert into private.demos (id, kind, business_name, contact_name, contact_email, modules, ends_at, build_state, created_by, request_id)
  values (p_id, p_kind, btrim(p_business), btrim(p_contact), v_email, v_modules, v_ends, case when p_kind = 'sample' then 'waiting' end, (select auth.uid()),
    (select r.id from public.access_requests r where r.id = p_request));
  v_token := private.demo_new_link(p_id);
  update public.access_requests set status = 'granted', handled_by = (select auth.uid()), handled_at = now() where id = p_request and status = 'new';
  perform private.platform_log('demo.created', null, jsonb_build_object('business', btrim(p_business), 'kind', p_kind, 'last_day', p_last_day));
  return v_token;
end;
$function$;

create function public.admin_demo_new_link(p_demo uuid) returns text
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo); v_token text;
begin
  if d.ends_at <= now() then raise exception 'This demo has ended. Extend it first.' using errcode = 'P0001'; end if;
  v_token := private.demo_new_link(p_demo);
  perform private.platform_log('demo.link', d.organisation_id, jsonb_build_object('business', d.business_name));
  return v_token;
end;
$function$;

-- Extends or shortens. An own workspace that has ended opens again; a copy that has ended is gone.
create function public.admin_demo_set_end(p_demo uuid, p_last_day date) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo);
begin
  if d.kind = 'sample' and d.ends_at <= now() then raise exception 'This example demo has ended and is deleted. Make a new one.' using errcode = 'P0001'; end if;
  perform private.demo_set_end(p_demo, private.demo_last_day(p_last_day));
  perform private.platform_log('demo.dates', d.organisation_id, jsonb_build_object('business', d.business_name, 'last_day', p_last_day));
end;
$function$;

create function public.admin_demo_end(p_demo uuid) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo);
begin
  if d.ends_at <= now() then return; end if;
  perform private.demo_set_end(p_demo, now());
  if d.kind = 'sample' then delete from auth.sessions where user_id = d.login_user_id; end if;
  perform private.platform_log('demo.end', d.organisation_id, jsonb_build_object('business', d.business_name));
end;
$function$;

create function public.admin_demo_set_modules(p_demo uuid, p_modules text[]) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo);
begin
  update private.demos set modules = private.demo_check_modules(p_modules) where id = p_demo;
  perform private.demo_apply_modules(p_demo);
  perform private.platform_log('demo.modules', d.organisation_id, jsonb_build_object('business', d.business_name));
end;
$function$;

create function public.admin_demo_retry(p_demo uuid) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo);
begin
  if d.build_state <> 'failed' or d.ends_at <= now() then raise exception 'There is nothing to try again.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('demo_create', 0));
  if private.demo_copies_now() >= private.demo_copies_max() then
    raise exception 'There are already % example demos, the most at once. End one first.', private.demo_copies_max() using errcode = 'P0001';
  end if;
  update private.demos set build_state = 'waiting', build_tries = 0 where id = p_demo;
end;
$function$;

-- They bought it: the same business from this moment a real one. No record is touched; the modules lose their end and the usual
-- rules of a real business count, two-step sign-in included. For good: nobody can turn it back (trigger bought_is_for_good).
create function public.admin_demo_bought(p_demo uuid) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos;
begin
  perform private.require_demo_admin();
  select * into d from private.demos where id = p_demo for update;
  if d.bought_at is not null then return d.organisation_id; end if; -- a second click
  d := private.require_demo(p_demo);
  if d.kind <> 'own' then raise exception 'Only a business''s own workspace can be bought. Make one for them.' using errcode = 'P0001'; end if;
  if d.organisation_id is null then raise exception 'They have not opened their workspace yet, so there is nothing to buy.' using errcode = 'P0001'; end if;
  -- the modules of the demo go on without an end, also when it had already ended
  update public.subscription_entitlements e set valid_to = null, source = 'manual', note = 'From the demo'
  where e.organisation_id = d.organisation_id and e.kind = 'module' and e.source = 'trial' and e.module_key = any (d.modules) and e.valid_to is not distinct from d.ends_at;
  update public.organisations o set is_demo = false, demo_expires_at = null,
    suspended_at = case when d.paused_at is null then o.suspended_at end, suspended_reason = case when d.paused_at is null then o.suspended_reason end
  where o.id = d.organisation_id;
  update private.demos set bought_at = now(), paused_at = null, token_hash = null where id = p_demo;
  perform private.platform_log('demo.bought', d.organisation_id, jsonb_build_object('business', d.business_name));
  return d.organisation_id;
end;
$function$;

-- Only after the end and with the business's name typed. The job deletes it within a quarter of an hour (a large one takes too long here).
create function public.admin_demo_delete(p_demo uuid, p_confirm text) returns void
language plpgsql security definer set search_path = ''
as $function$
declare d private.demos := private.require_demo(p_demo);
begin
  if d.ends_at > now() then raise exception 'End the demo first.' using errcode = 'P0001'; end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(d.business_name) then raise exception 'Type the name of the business exactly as shown.' using errcode = 'P0001'; end if;
  update private.demos set delete_asked_at = now(), token_hash = null where id = p_demo;
  perform private.platform_log('demo.deleted', d.organisation_id, jsonb_build_object('business', d.business_name));
end;
$function$;

-- The older controls under Businesses leave these demos to the page Demos.
do $$
declare c record; v_def text;
begin
  for c in select * from (values
      ('public.admin_set_demo(uuid,text)', E'  update public.organisations\n', E'  if exists (select 1 from private.demos d where d.organisation_id = p_org) then\n    raise exception ''Change this demo under Demos.'' using errcode = ''P0001'';\n  end if;\n  update public.organisations\n'),
      ('public.admin_set_suspension(uuid,boolean,text)', E'  update public.organisations\n', E'  if exists (select 1 from private.demos d where d.organisation_id = p_org and d.paused_at is not null) then\n    raise exception ''This demo has ended, so it is closed. Extend it under Demos.'' using errcode = ''P0001'';\n  end if;\n  update public.organisations\n')) x(fn, old, new)
  loop
    v_def := pg_get_functiondef(c.fn::regprocedure);
    if cardinality(string_to_array(v_def, c.old)) <> 2 then raise exception 'demo console: "%" is not once in %', c.old, c.fn; end if;
    execute replace(v_def, c.old, c.new);
  end loop;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_demos()', 'admin_create_demo(uuid, text, text, text, text, text[], date, uuid)', 'admin_demo_new_link(uuid)', 'admin_demo_set_end(uuid, date)', 'admin_demo_end(uuid)',
    'admin_demo_set_modules(uuid, text[])', 'admin_demo_retry(uuid)', 'admin_demo_bought(uuid)', 'admin_demo_delete(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
