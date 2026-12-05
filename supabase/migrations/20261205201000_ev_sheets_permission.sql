-- Taventra Hub · Events: the "Write function sheets" permission (05/12/2026).
--
-- events.sheets lets a team lead edit the working function sheet of events at their
-- properties (lines, extra field answers, dietary needs, templates applied) without being an
-- events manager: no organiser details, no prices, no issuing. Managers keep everything.
-- Added to every role template that holds events.manage, plus Duty Manager and Supervisor
-- (the leads that hold events.view). Owners can change this in Roles.
-- The write functions and policies that use it arrive in the following migrations.

insert into public.permissions (key, module_key, description) values
  ('events.sheets', 'events', 'Edit the working function sheet of events at their properties: lines, extra field answers and dietary needs, and apply templates')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'events.sheets' from public.role_template_permissions where permission_key = 'events.manage'
union
select unnest(array['duty_manager', 'supervisor']), 'events.sheets'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key = 'events.sheets'
on conflict do nothing;
