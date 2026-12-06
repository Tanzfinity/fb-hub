-- Taventra Hub · Events: Owners hold "Attach event menus" (06/12/2026).
--
-- The Owner role should hold every Events permission. events.menu (20261205210000) was added
-- only to the Head Chef template, so the Owner template and every existing Owner system role
-- get it here, as 20261205201000 did for events.sheets. (Owners could already attach menus
-- through events.manage; this makes the Roles screen show it.) Allergen permissions are not
-- added to Owner roles (owner decision 06/12/2026).

insert into public.role_template_permissions (role_key, permission_key)
values ('owner', 'events.menu')
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'events.menu'
from public.roles r
where r.is_system and r.key = 'owner'
on conflict do nothing;
