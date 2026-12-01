-- F&B Hub · Phase 3 · Module permissions, availability and helpers

insert into public.permissions (key, module_key, description) values
  ('checklists.complete', 'daily_operations', 'Complete checklists and record checks'),
  ('checklists.manage', 'daily_operations', 'Create and edit checklist templates'),
  ('actions.resolve', 'daily_operations', 'Resolve corrective actions'),
  ('tasks.manage', 'tasks', 'Create, assign and edit tasks for anyone'),
  ('sops.edit', 'sop_library', 'Write procedures and submit them for approval'),
  ('sops.approve', 'sop_library', 'Approve and publish procedures'),
  ('handovers.write', 'handovers', 'Write shift handovers'),
  ('handovers.acknowledge', 'handovers', 'Acknowledge handovers as the incoming manager');

insert into public.role_template_permissions (role_key, permission_key)
select r.role_key, p.key
from (values
  ('owner', array['checklists.complete','checklists.manage','actions.resolve','tasks.manage','sops.edit','sops.approve','handovers.write','handovers.acknowledge']),
  ('admin', array['checklists.complete','checklists.manage','actions.resolve','tasks.manage','sops.edit','sops.approve','handovers.write','handovers.acknowledge']),
  ('manager', array['checklists.complete','checklists.manage','actions.resolve','tasks.manage','sops.edit','sops.approve','handovers.write','handovers.acknowledge']),
  ('supervisor', array['checklists.complete','actions.resolve','tasks.manage','handovers.write','handovers.acknowledge']),
  ('team_member', array['checklists.complete','handovers.write'])
) as r(role_key, keys)
cross join lateral unnest(r.keys) as k(key)
join public.permissions p on p.key = k.key;

-- Existing organisations' standard roles receive the same new permissions.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
join public.permissions p on p.key = rtp.permission_key and p.module_key is not null
where r.is_system
on conflict do nothing;

update public.modules set status = 'available'
where key in ('daily_operations', 'tasks', 'sop_library', 'handovers');

-- Member of the organisation AND the module is switched on.
create or replace function private.module_member(org uuid, module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_org_member(org) and private.module_enabled(org, module);
$$;

-- Safe uuid parse for storage paths.
create or replace function private.try_uuid(value text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return value::uuid;
exception when others then
  return null;
end;
$$;

-- Current local date for an organisation.
create or replace function private.org_today(org uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce((select timezone from public.organisations where id = org), 'Europe/London'))::date;
$$;

-- In-app notification helper (used by triggers and RPCs).
create or replace function private.notify(
  p_org uuid, p_recipient uuid, p_kind text, p_title text, p_body text, p_path text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slug text;
begin
  if p_recipient is null or p_recipient = (select auth.uid()) then
    return;
  end if;
  select slug into v_slug from public.organisations where id = p_org;
  insert into public.notifications (organisation_id, recipient_id, kind, title, body, link)
  values (p_org, p_recipient, p_kind, left(p_title, 200), left(p_body, 2000),
          case when p_path is null then null else '/app/' || v_slug || p_path end);
end;
$$;

-- Active members holding a permission who can access a location (null = any).
create or replace function private.members_with_permission(org uuid, perm text, loc uuid default null)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct m.user_id
  from public.memberships m
  join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = perm
  where m.organisation_id = org
    and m.status = 'active'
    and (
      loc is null
      or exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
      or exists (select 1 from public.employee_assignments ea where ea.membership_id = m.id and ea.location_id = loc)
    );
$$;

revoke all on function private.module_member(uuid, text) from public;
revoke all on function private.try_uuid(text) from public;
revoke all on function private.org_today(uuid) from public;
revoke all on function private.notify(uuid, uuid, text, text, text, text) from public;
revoke all on function private.members_with_permission(uuid, text, uuid) from public;
grant execute on function private.module_member(uuid, text) to authenticated;
grant execute on function private.try_uuid(text) to authenticated;
grant execute on function private.org_today(uuid) to authenticated;

-- New organisations get their recommended, available modules switched on.
create or replace function private.enable_recommended_modules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Only for a brand-new organisation (its first membership is the owner's).
  if (select count(*) from public.memberships where organisation_id = new.organisation_id) <> 1 then
    return new;
  end if;
  insert into public.organisation_modules (organisation_id, module_key)
  select new.organisation_id, m.key
  from public.modules m
  where m.status = 'available'
    and m.key in (
      select unnest(bt.recommended_modules) from public.business_templates bt
      join public.organisations o on o.id = new.organisation_id
      where bt.business_type = any (case when cardinality(o.business_types) = 0 then array['other'] else o.business_types end)
    )
  order by m.sort_order
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function private.enable_recommended_modules() from public;

-- Fires once, when the owner's membership is created by create_organisation().
create trigger memberships_enable_recommended_modules
  after insert on public.memberships
  for each row
  execute function private.enable_recommended_modules();
