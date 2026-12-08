-- Taventra Hub · AI Core v0 (1/5): the AI audit permission.
--
--   assistant.audit  read the AI Core's run and tool-call audit for the whole business
--                    (everyone can always read their own runs).
--
-- Seeded to the role templates and system roles that already hold assistant.manage.

insert into public.permissions (key, module_key, description) values
  ('assistant.audit', 'assistant', 'Read the assistant''s audit of runs and tool calls for the whole business')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'assistant.audit' from public.role_template_permissions
where permission_key = 'assistant.manage'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, 'assistant.audit'
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key = 'assistant.audit'
on conflict do nothing;
