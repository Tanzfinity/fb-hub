-- Two-step sign-in must be finished (security audit, 25/12/2026): someone with an authenticator app
-- who has given only their password could skip the code page and open the workspace.
-- * private.two_step_pending(): the caller has a finished authenticator app, but this session's
--   token (its signed `aal` claim) has not passed it. People without an app, and demo visitors,
--   are never pending. Only `totp` factors count: the app offers no other kind to verify with.
-- * public.my_two_step_pending(): the same answer for the account pages and the Console.
-- * workspace_context() returns it too, so workspace pages need no extra call. Same signature,
--   SECURITY INVOKER; the body is copied from 20261217090000_workspace_context_shell_reads.sql
--   with one key added at the end.
-- This is what the app's pages, actions and route handlers go by. It adds nothing to table
-- policies: HR and pay keep their own aal2 checks.

create or replace function private.two_step_pending()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not private.session_is_aal2() and exists (
    select 1 from auth.mfa_factors f
    where f.user_id = (select auth.uid()) and f.factor_type = 'totp' and f.status = 'verified');
$$;
revoke all on function private.two_step_pending() from public, anon;
grant execute on function private.two_step_pending() to authenticated;

create or replace function public.my_two_step_pending()
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.two_step_pending();
$$;
revoke all on function public.my_two_step_pending() from public, anon;
grant execute on function public.my_two_step_pending() to authenticated;

create or replace function public.workspace_context(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with me as (
    select (select auth.uid()) as uid
  ),
  org as (
    select o.* from public.organisations o
    where o.slug = lower(p_slug) and o.archived_at is null
  ),
  membership as (
    select m.id, m.role_id, r.key as role_key, r.name as role_name
    from public.memberships m
    join org on org.id = m.organisation_id
    join me on m.user_id = me.uid
    join public.roles r on r.id = m.role_id and r.organisation_id = m.organisation_id
    where m.status = 'active'
  ),
  mods as (
    select private.workspace_modules(org.id) as j from org
  ),
  perms as (
    select array_agg(rp.permission_key) as keys
    from public.role_permissions rp join membership on rp.role_id = membership.role_id
  ),
  assignments as (
    select ea.location_id, ea.department_id, ea.job_position_id
    from public.employee_assignments ea join membership on ea.membership_id = membership.id
  ),
  -- Departments this person can see (departments RLS), not archived.
  visible_departments as (
    select d.id, d.location_id from public.departments d join org on d.organisation_id = org.id
    where d.archived_at is null
  ),
  -- 20261210600200: the departments the person runs, by the single level rule (empty below
  -- department level; private.workspace_managed_departments, under the caller's RLS).
  managed as (
    select x.id from org, private.workspace_managed_departments(org.id) as x(id)
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((select to_jsonb(keys) from perms where keys is not null), '[]'::jsonb),
    'modules', coalesce((select j -> 'modules' from mods), '[]'::jsonb),
    'org_modules', coalesce((select j -> 'org_modules' from mods), '[]'::jsonb),
    'granted_modules', coalesce((select j -> 'granted_modules' from mods), '[]'::jsonb),
    'plan', (select j -> 'plan' from mods),
    'profile', (
      select jsonb_build_object('full_name', p.full_name, 'preferred_name', p.preferred_name)
      from public.profiles p join me on p.id = me.uid),
    'organisations', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug) order by o.name)
      from public.organisations o where o.archived_at is null), '[]'::jsonb),
    'unread', (
      select count(*) from public.notifications n join org on org.id = n.organisation_id
      join me on n.recipient_id = me.uid where n.read_at is null),
    'assigned_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a), '[]'::jsonb),
    'department_ids', coalesce((
      select jsonb_agg(distinct a.department_id) from assignments a
      join visible_departments vd on vd.id = a.department_id), '[]'::jsonb),
    'department_kinds', coalesce((
      select jsonb_agg(distinct d.kind) from assignments a
      join public.departments d on d.id = a.department_id
      join visible_departments vd on vd.id = d.id), '[]'::jsonb),
    'whole_property_location_ids', coalesce((
      select jsonb_agg(distinct a.location_id) from assignments a where a.department_id is null), '[]'::jsonb),
    'managed_department_ids', coalesce((select jsonb_agg(id order by id) from managed), '[]'::jsonb),
    'job_positions', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name, p.id)
      from public.job_positions p
      where p.id in (select a.job_position_id from assignments a)), '[]'::jsonb),
    -- 20261210600200: the single level rule (private.workspace_level).
    'workspace_level', (select private.workspace_level(org.id) from org),
    -- 20261217090000: properties and policy acceptances for the shell.
    'locations', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'created_at', l.created_at)
                       order by l.name, l.id)
      from public.locations l join org on l.organisation_id = org.id
      where l.archived_at is null), '[]'::jsonb),
    'aup_versions', coalesce((
      select jsonb_agg(distinct la.version)
      from public.legal_acceptances la join me on la.user_id = me.uid
      where la.document = 'acceptable-use-policy'), '[]'::jsonb),
    -- 20270105100000: this session still has to pass two-step sign-in.
    'two_step_pending', (select private.two_step_pending())
  ) end;
$$;
