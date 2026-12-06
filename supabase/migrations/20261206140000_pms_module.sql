-- Taventra Hub · Hotel PMS (Guestline RezLynx) 1/3: the module and its permissions.
--
--  * Module "pms" (Hotel PMS), an optional management module. It is not limited by
--    department: the figures belong to the whole property (like the rota, which shows them).
--  * pms.manage: set up or remove a connection, switch practice mode, enter rooms to sell,
--    Sync now. Given to every template holding modules.manage (Owner, Admin) and to the
--    General Manager template (plan ruling R2).
--  * pms.view: see the figures. Given to every template holding rota.view or pms.manage
--    (plan ruling R2).
-- No business gets the module switched on or granted here: grants come from the platform
-- admin (subscription_entitlements through admin_* functions) as for every module.

insert into public.modules (key, name, description, category, depends_on, status, sort_order, department_scoped)
values ('pms', 'Hotel PMS',
        'Bring arrivals, departures, in-house guests and occupancy in from your hotel system. Practice figures work without a connection.',
        'management', '{}', 'available', 160, false)
on conflict (key) do update
  set status = 'available', name = excluded.name, description = excluded.description,
      category = excluded.category, department_scoped = excluded.department_scoped;

insert into public.permissions (key, module_key, description) values
  ('pms.manage', 'pms', 'Set up or remove the hotel system connection, enter rooms to sell and sync figures'),
  ('pms.view', 'pms', 'See arrivals, departures, in-house guests and occupancy from the hotel system')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'pms.manage' from public.role_template_permissions where permission_key = 'modules.manage'
union
select key, 'pms.manage' from public.role_templates where key = 'general_manager'
on conflict do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'pms.view' from public.role_template_permissions
where permission_key in ('rota.view', 'pms.manage')
on conflict do nothing;

-- Existing businesses' system roles follow their templates.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('pms.manage', 'pms.view')
on conflict do nothing;
