-- Taventra Hub · Undoes 20270121020010 to 20270121020060 (what the owner decided about the demos on 30/12/2026).
-- Old app first. Run it in one transaction, and before 2027-01-20-demos-review.sql if that one is needed too.
-- After it no own workspace is deleted by itself any more. Lost: which demos were kept longer, and the colours of own demos
-- that were not bought (the old rule allows none).
select cron.unschedule('demo-run-out');
drop trigger organisations_demo_colours on public.organisations;
update public.organisations set app_colours = null where is_demo and app_colours is not null;
alter table public.organisations add constraint organisations_app_colours_not_demo check (app_colours is null or not is_demo);
drop trigger demos_end_moved on private.demos;

CREATE OR REPLACE FUNCTION public.admin_demo_retry(p_demo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
revoke all on function admin_demo_retry(uuid) from public, anon, authenticated;
grant execute on function admin_demo_retry(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.demo_delete_business(p_demo uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d private.demos;
  v_people uuid[];
begin
  select * into d from private.demos where id = p_demo for update;
  if d.id is null or d.bought_at is not null or not (d.delete_asked_at is not null or d.kind = 'sample' and d.ends_at <= now()) then
    raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
  end if;
  if d.organisation_id is not null then
    if not exists (select 1 from public.organisations o where o.id = d.organisation_id and o.is_demo) then
      raise exception 'This demo is not to be deleted.' using errcode = 'P0001';
    end if;
    select coalesce(array_agg(m.user_id), '{}') into v_people from public.memberships m where m.organisation_id = d.organisation_id;
    insert into private.storage_purge_queue (bucket_id, path)
    select s.bucket_id, s.name from storage.objects s where split_part(s.name, '/', 1) = d.organisation_id::text on conflict do nothing;
    delete from public.organisations where id = d.organisation_id;
    delete from public.audit_logs where organisation_id = d.organisation_id;
  end if;
  v_people := coalesce(v_people, '{}') || case when d.login_user_id is null then '{}'::uuid[] else array[d.login_user_id] end;
  delete from auth.users u where u.id = any (v_people)
    and (d.kind = 'own' or u.id = d.login_user_id or u.email like '%.oakmere-demo.test')
    and not exists (select 1 from public.memberships m where m.user_id = u.id)
    and not exists (select 1 from private.platform_admins a where a.user_id = u.id)
    and not exists (select 1 from public.access_grants g where g.email = u.email::extensions.citext)
    and not exists (select 1 from private.demos o where o.login_user_id = u.id and o.id <> d.id);
  if d.kind = 'own' or d.delete_asked_at is not null then
    delete from private.demos where id = d.id;
  end if;
end;
$function$;
revoke all on function private.demo_delete_business(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.admin_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_platform_admin();
  return jsonb_build_object(
    'businesses', (select count(*) from public.organisations where archived_at is null and not is_demo),
    'demos', (select count(*) from public.organisations where archived_at is null and is_demo),
    'suspended', (select count(*) from public.organisations where suspended_at is not null and archived_at is null and not is_demo),
    'new_this_month', (select count(*) from public.organisations
                       where not is_demo and created_at >= date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London'),
    'active_this_week', (select count(distinct a.organisation_id) from public.audit_logs a
                         join public.organisations o on o.id = a.organisation_id and not o.is_demo
                         where a.occurred_at > now() - interval '7 days'),
    'people', (select count(*) from public.memberships m join public.organisations o on o.id = m.organisation_id
               where m.status = 'active' and not o.is_demo and o.archived_at is null),
    'requests_waiting', (select count(*) from public.access_requests where status = 'new'));
end;
$function$;
revoke all on function admin_overview() from public, anon, authenticated;
grant execute on function admin_overview() to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.demo_link(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
revoke all on function demo_link(text) from public, anon, authenticated;
grant execute on function demo_link(text) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.demo_copies_max()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select s.value::integer from private.app_settings s where s.key = 'demo_copies_max' and s.value ~ '^[0-9]{1,3}$'), 10);
$function$;
revoke all on function private.demo_copies_max() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_ended_demo(p_slug text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_org uuid; v_out jsonb;
begin
  select o.id, jsonb_build_object('slug', o.slug, 'name', o.name, 'kind', d.kind, 'ended_at', o.demo_expires_at) into v_org, v_out
  from public.organisations o join public.memberships m on m.organisation_id = o.id join private.demos d on d.organisation_id = o.id
  where m.user_id = (select auth.uid()) and m.status = 'active' and m.deleted_at is null and o.is_demo and o.archived_at is null and o.demo_expires_at <= now()
    and (p_slug is null or o.slug = lower(p_slug))
  order by o.demo_expires_at desc limit 1;
  if v_org is not null then
    perform 1 from private.demos d join public.organisations o on o.id = d.organisation_id where o.id = v_org for update of d, o skip locked;
    if found then perform private.demo_pause_ended(v_org); end if;
  end if;
  return v_out;
end;
$function$;
revoke all on function my_ended_demo(text) from public, anon, authenticated;
grant execute on function my_ended_demo(text) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_demos()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
revoke all on function admin_demos() from public, anon, authenticated;
grant execute on function admin_demos() to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_create_demo(p_id uuid, p_kind text, p_business text, p_contact text, p_email text, p_modules text[], p_last_day date, p_request uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if not exists (select 1 from private.demos d where d.id = p_id and d.created_by = (select auth.uid()) and d.opened_at is null and d.created_at > now() - interval '10 minutes'
        and d.kind = p_kind and d.business_name = btrim(p_business) and d.contact_name = btrim(p_contact) and d.contact_email = v_email and d.ends_at = private.uk_day_start(p_last_day, true)
        and d.modules @> private.demo_modules_with_needs(p_modules) and d.modules <@ private.demo_modules_with_needs(p_modules)) then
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
revoke all on function admin_create_demo(uuid,text,text,text,text,text[],date,uuid) from public, anon, authenticated;
grant execute on function admin_create_demo(uuid,text,text,text,text,text[],date,uuid) to authenticated, service_role;

-- What the migrations added.
drop function admin_demo_keep(uuid);
drop function private.demo_delete_due(private.demos);
drop function private.demo_end_moved();
drop function private.demo_keeps_colours();
drop function private.demo_run_out();
drop function private.uk_last_day(timestamp with time zone);
alter table private.demos drop constraint demos_kept, drop column delete_warned_at, drop column keep_until, drop column delete_tried_at;
