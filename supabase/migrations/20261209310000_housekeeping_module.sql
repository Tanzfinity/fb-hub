-- Taventra Hub · Housekeeping & Rooms v0 (1/4): the module and its permissions.
-- Design: docs/superpowers/specs/2026-12-09-housekeeping-rooms-design.md §5.
--
--  * Module "housekeeping" (Housekeeping & Rooms), an optional operations module, limited by
--    department like the other operational modules. No business gets it switched on or
--    granted here: grants come from the platform admin (subscription_entitlements through
--    admin_* functions) as for every module.
--  * housekeeping.view: see the room board. Everyone who completes checklists (front office,
--    housekeeping, managers); department scope decides which rooms they see.
--  * housekeeping.clean: start and finish cleans of rooms assigned to them or unassigned.
--    Everyone who completes checklists.
--  * housekeeping.inspect: inspect, send back, assign rooms and set priorities. Supervisors,
--    duty managers and everyone with housekeeping.manage.
--  * housekeeping.manage: rooms, room types, property settings, occupancy and out-of-order.
--    The templates that hold checklists.manage (as maintenance.manage).
-- Tests: supabase/tests/housekeeping_test.sql.

insert into public.modules (key, name, description, category, depends_on, status, sort_order, department_scoped)
values ('housekeeping', 'Housekeeping & Rooms',
        'Every room''s state for today on one board: cleaning with your own checklists, inspection, assignment and out-of-order rooms. Works without a hotel system.',
        'operations', '{}', 'available', 125, true)
on conflict (key) do update
  set status = 'available', name = excluded.name, description = excluded.description,
      category = excluded.category, department_scoped = excluded.department_scoped;

insert into public.permissions (key, module_key, description) values
  ('housekeeping.view', 'housekeeping', 'See the room board at their properties'),
  ('housekeeping.clean', 'housekeeping', 'Start and finish cleaning rooms assigned to them or to nobody'),
  ('housekeeping.inspect', 'housekeeping', 'Inspect rooms, send them back, assign rooms and set priorities'),
  ('housekeeping.manage', 'housekeeping', 'Set up rooms, room types and property settings, set occupancy and take rooms out of order')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'housekeeping.view' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'housekeeping.clean' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'housekeeping.manage' from public.role_template_permissions where permission_key = 'checklists.manage'
union
select role_key, 'housekeeping.inspect' from public.role_template_permissions where permission_key = 'checklists.manage'
union
select key, 'housekeeping.inspect' from public.role_templates where key in ('supervisor', 'duty_manager')
on conflict do nothing;

-- Existing businesses' system roles follow their templates.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key like 'housekeeping.%'
on conflict do nothing;
