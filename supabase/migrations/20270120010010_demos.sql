-- Taventra Hub · Demos given only by the owner of Taventra Hub (owner decision of 30/12/2026): the record of each demo.
-- Two kinds. 'own': an empty workspace that the business fills; it is paused at the end and can be bought with everything in it.
-- 'sample': a private copy of the Oakmere example business, deleted at the end. A demo without a record here is either the shared
-- example business (private.showcase_demo) or a visitor's demo from before this day, which runs out as it did.
-- The personal link is kept as a hash only. Reached through functions; nobody has a grant on the table.
-- Roll back: docs/rollback/2027-01-20-console-demos.sql

create table private.demos (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('own', 'sample')),
  business_name text not null check (char_length(btrim(business_name)) between 2 and 120),
  contact_name text not null check (char_length(btrim(contact_name)) between 2 and 120),
  contact_email extensions.citext not null check (contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(contact_email) <= 254),
  modules text[] not null,
  -- the first moment after the last day (UK time); the business carries the same moment in demo_expires_at
  ends_at timestamptz not null,
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  organisation_id uuid unique references public.organisations (id) on delete set null,
  -- own: the contact's account once the link is opened; sample: the account that only the link signs in to
  login_user_id uuid references auth.users (id) on delete set null,
  build_state text check (build_state in ('waiting', 'ready', 'failed')),
  build_tries smallint not null default 0,
  request_id uuid references public.access_requests (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  opened_at timestamptz,
  last_opened_at timestamptz,
  paused_at timestamptz,
  bought_at timestamptz,
  delete_asked_at timestamptz,
  constraint demos_build check ((kind = 'sample') = (build_state is not null)),
  constraint demos_bought check (bought_at is null or kind = 'own')
);
create index demos_login_idx on private.demos (login_user_id);
create index demos_request_idx on private.demos (request_id);
create index demos_created_by_idx on private.demos (created_by);
create index demos_email_idx on private.demos (contact_email);
alter table private.demos enable row level security;
revoke all on table private.demos from public, anon, authenticated;

-- What kind of demo a business is: 'own', 'sample', 'shared', 'visitor' (from before), or null for a real business.
create function private.demo_kind(p_org uuid) returns text
language sql stable security definer set search_path = ''
as $function$
  select case when not o.is_demo then null
    else coalesce((select d.kind from private.demos d where d.organisation_id = o.id),
                  case when exists (select 1 from private.showcase_demo s where s.organisation_id = o.id) then 'shared' else 'visitor' end) end
  from public.organisations o where o.id = p_org;
$function$;
revoke all on function private.demo_kind(uuid) from public, anon, authenticated;
-- The same for the app, which asks with the rights of the person: only about a business of theirs.
create function private.app_kind(p_org uuid) returns text
language sql stable security definer set search_path = ''
as $function$ select case when exists (select 1 from public.memberships m where m.organisation_id = p_org and m.user_id = (select auth.uid())) then private.demo_kind(p_org) end; $function$;
revoke all on function private.app_kind(uuid) from public, anon;
grant execute on function private.app_kind(uuid) to authenticated;

-- Two-step sign-in -----------------------------------------------------------------------------------------------------
-- Still one rule. A demo doesn't ask for the code; only somebody who has added an authenticator app of their own, in a business's
-- own workspace with real people in it, is asked for it as in a real business.
create or replace function private.two_step_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = ''
as $function$
  select private.session_is_aal2() or case private.demo_kind(p_org) when 'own' then not private.two_step_pending() else private.demo_kind(p_org) is not null end;
$function$;

create or replace function private.two_step_owed() returns boolean
language sql stable security definer set search_path = ''
as $function$
  select private.two_step_pending() and (
    exists (select 1 from private.platform_admins a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and coalesce(private.demo_kind(m.organisation_id), 'own') = 'own')
    or not (exists (select 1 from public.memberships m where m.user_id = (select auth.uid()))
            or exists (select 1 from private.showcase_demo d where d.login_user_id = (select auth.uid()))));
$function$;

-- A sign-in that the link opens, or that visitors share: the account page doesn't offer an authenticator app there.
create or replace function public.my_sign_in_is_shared() returns boolean
language sql stable security definer set search_path = ''
as $function$
  select exists (select 1 from private.showcase_demo d where d.login_user_id = (select auth.uid()))
    or exists (select 1 from private.demos d where d.kind = 'sample' and d.login_user_id = (select auth.uid()));
$function$;

-- Such a sign-in never joins a real business, nor another demo.
create or replace function private.keep_demo_login_out() returns trigger
language plpgsql security definer set search_path = ''
as $function$
begin
  if exists (select 1 from private.showcase_demo d where d.login_user_id = new.user_id)
    and not exists (select 1 from public.organisations o where o.id = new.organisation_id and o.is_demo)
    or exists (select 1 from private.demos d where d.kind = 'sample' and d.login_user_id = new.user_id and d.organisation_id is not null and d.organisation_id <> new.organisation_id) then
    raise exception 'This is the sign-in of the example business, which many people use. It cannot join a real business. Use your own email address.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

-- The app is told the kind, and a pending code counts in a business's own workspace.
do $$
declare
  v_def text := pg_get_functiondef('public.workspace_context(text)'::regprocedure);
  v_old text := $q$    'two_step_pending', (select not org.is_demo and private.two_step_pending() from org),$q$;
  v_new text := $q$    'two_step_pending', (select coalesce(private.app_kind(org.id), 'own') = 'own' and private.two_step_pending() from org),
    'demo_kind', (select private.app_kind(org.id) from org),$q$;
begin
  if strpos(v_def, v_old) = 0 then raise exception 'workspace_context has changed: look at it before running this'; end if;
  execute replace(v_def, v_old, v_new);
end $$;
