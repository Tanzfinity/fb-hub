-- F&B Hub · Performance: one round trip to open a workspace page.
-- Replaces five sequential queries (profile, organisation, membership,
-- permissions, modules) plus the layout's organisation list, unread count and
-- assignment lookups. SECURITY INVOKER: it reads through the caller's RLS, so it
-- can return nothing the separate queries could not. Returns null when the
-- organisation does not exist or the caller is not an active member.

create or replace function public.workspace_context(p_slug text)
returns jsonb
language sql
stable
security invoker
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
  )
  select case when not exists (select 1 from membership) then null else jsonb_build_object(
    'organisation', (select to_jsonb(org) from org),
    'membership_id', (select id from membership),
    'role', (select jsonb_build_object('id', role_id, 'key', role_key, 'name', role_name) from membership),
    'permissions', coalesce((
      select jsonb_agg(rp.permission_key)
      from public.role_permissions rp join membership on rp.role_id = membership.role_id), '[]'::jsonb),
    'modules', coalesce((
      select jsonb_agg(om.module_key)
      from public.organisation_modules om join org on org.id = om.organisation_id
      where om.disabled_at is null), '[]'::jsonb),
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
      select jsonb_agg(distinct ea.location_id)
      from public.employee_assignments ea join membership on ea.membership_id = membership.id), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.workspace_context(text) from public, anon;
grant execute on function public.workspace_context(text) to authenticated;
