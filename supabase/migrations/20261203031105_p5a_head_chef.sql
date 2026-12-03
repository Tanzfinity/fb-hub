-- F&B Hub · Phase 5a change (owner decision 03/12/2026): only the Head Chef
-- keeps and approves allergen information.
--
--  * New system role "Head Chef" (Department Manager permissions for the
--    kitchen, plus allergens.manage and allergens.approve).
--  * allergens.manage / allergens.approve are removed from every other role,
--    system or custom. Everyone else reads the approved information, confirms
--    they have read it and prints the chart.
--  * Owners and admins get allergens.assign: they can appoint (invite or move)
--    people into a role holding allergen permissions without being able to
--    change allergen information themselves.
--  * Approval no longer needs a Kitchen department assignment: the permission
--    itself is now limited to the Head Chef.

insert into public.permissions (key, module_key, description) values
  ('allergens.assign', 'allergens', 'Appoint the head chef (does not allow changing allergen information)');

update public.permissions
  set description = 'Keep ingredients, suppliers, dishes and sub-recipes up to date (Head Chef)'
  where key = 'allergens.manage';
update public.permissions
  set description = 'Approve dish allergen information for staff (Head Chef)'
  where key = 'allergens.approve';

insert into public.role_templates (key, name, description, sort_order) values
  ('head_chef', 'Head Chef',
   'Runs the kitchen. The only role that adds dishes and ingredients and approves allergen information.', 36);

-- Head Chef: the Department Manager's permissions plus the allergen ones.
insert into public.role_template_permissions (role_key, permission_key)
select 'head_chef', rtp.permission_key
from public.role_template_permissions rtp
where rtp.role_key = 'department_manager'
  and rtp.permission_key not like 'allergens.%'
union
select 'head_chef', k from unnest(array['allergens.manage', 'allergens.approve']) as k;

delete from public.role_template_permissions
  where permission_key in ('allergens.manage', 'allergens.approve') and role_key <> 'head_chef';

insert into public.role_template_permissions (role_key, permission_key) values
  ('owner', 'allergens.assign'),
  ('admin', 'allergens.assign');

-- Existing organisations: add the Head Chef role, then bring system roles in
-- line with the templates for the allergen permissions.
insert into public.roles (organisation_id, key, name, description, is_system)
select o.id, rt.key, rt.name, rt.description, true
from public.organisations o
cross join public.role_templates rt
where rt.key = 'head_chef'
on conflict (organisation_id, key) do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system
  and (r.key = 'head_chef' or rtp.permission_key = 'allergens.assign')
on conflict do nothing;

-- Every role except Head Chef loses the allergen write permissions, custom roles
-- included.
delete from public.role_permissions rp
using public.roles r
where r.id = rp.role_id
  and rp.permission_key in ('allergens.manage', 'allergens.approve')
  and not (r.is_system and r.key = 'head_chef');

-- Appointing: a person with allergens.assign counts as holding the allergen
-- permissions when assigning a role or sending an invitation. Granting them to
-- a custom role still needs the permission itself (role_permissions policy).
create or replace function private.holds_all_role_permissions(role uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = role
      and not private.has_permission(rp.organisation_id, rp.permission_key)
      and not (
        rp.permission_key in ('allergens.manage', 'allergens.approve')
        and private.has_permission(rp.organisation_id, 'allergens.assign')
      )
  );
$$;

-- Approval: the permission alone (held only by the Head Chef).
create or replace function private.can_approve_allergens(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(org, 'allergens.approve');
$$;
