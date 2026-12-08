-- Taventra Hub · Integration framework 1/3: the integrations.manage permission.
--
--  * integrations.manage: see and change the business's integration connections, their sync
--    history, external references and webhook deliveries; store a connection's credential
--    (two-step sign-in needed) and rotate its webhook signing secret.
--  * A Core permission (no module): the framework belongs to the Core Platform. Each
--    provider is also switched off platform-wide until a reviewed migration or the platform
--    admin turns it on (private.integration_providers.enabled, 20261209400100).
--  * Given to every role template holding modules.manage (Owner, Admin), as pms.manage was.
--    Existing businesses' system roles follow their templates.

insert into public.permissions (key, description) values
  ('integrations.manage', 'Set up, switch on or off and review connections to other systems (PMS, tills, accounting, payroll)')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'integrations.manage' from public.role_template_permissions
where permission_key = 'modules.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key = 'integrations.manage'
on conflict do nothing;
