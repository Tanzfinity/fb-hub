-- Taventra Hub · Events: the "Attach event menus" permission (05/12/2026).
--
-- Owner request: the Head Chef attaches the menu for an event, kept with its function sheet.
-- events.menu lets someone upload menu files to events at their properties and withdraw the
-- versions they uploaded. Anyone with events.manage can attach and withdraw menus too (checked
-- in private.ev_can_attach_menu, next migration), so it is added only to the Head Chef role
-- template and back-filled to existing Head Chef system roles. Owners can give it to other
-- roles in Roles.

insert into public.permissions (key, module_key, description) values
  ('events.menu', 'events', 'Attach event menus: upload menu files to events at their properties and withdraw the versions they uploaded')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
values ('head_chef', 'events.menu')
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key = 'events.menu'
on conflict do nothing;
