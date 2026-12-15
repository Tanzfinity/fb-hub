-- Taventra Hub · Spa & Wellness v0 (1/3 of Task 1): the module and its permissions.
-- Design: docs/superpowers/specs/2026-12-15-spa-wellness-design.md §7 (owner approved 15/12/2026).
--
--  * Module "spa" (Spa & Wellness), an optional operations module, limited by department.
--    No business gets it switched on or granted here: grants come from the platform admin
--    (subscription_entitlements through admin_* functions), as for every module.
--  * spa.view / spa.book: every template that completes checklists. Department scope (the
--    property's Spa department, spa_settings.department_id) decides whose diary they see.
--    There is no Reception template: a business adds the Spa department to reception staff.
--  * spa.manage: Owner, Admin, General Manager.
--  * spa.consult: nobody by default (owner, 15/12/2026). The business ticks it per role for
--    therapists; it also needs a two-step sign-in (aal2) at every call.
-- Tests: supabase/tests/spa_test.sql (S1).

insert into public.modules (key, name, description, category, depends_on, status, sort_order, department_scoped)
values ('spa', 'Spa & Wellness',
        'A spa diary by therapist and room with clash and rota checks, a consent record, protected health consultations and bookings from an outside spa system.',
        'operations', '{}', 'available', 126, true)
on conflict (key) do update
  set status = 'available', name = excluded.name, description = excluded.description,
      category = excluded.category, department_scoped = excluded.department_scoped;

insert into public.permissions (key, module_key, description) values
  ('spa.view', 'spa', 'See the spa diary, appointment statuses and the Spa dashboard'),
  ('spa.book', 'spa', 'Book, move, cancel and check in spa appointments, and record consent'),
  ('spa.manage', 'spa', 'Set up spa rooms, treatments, forms, the DPIA sign-off and retention'),
  ('spa.consult', 'spa', 'Enter and read guests'' health consultations (needs two-step sign-in)')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'spa.view' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'spa.book' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select key, 'spa.manage' from public.role_templates where key in ('owner', 'admin', 'general_manager')
on conflict do nothing;

-- Existing businesses' system roles follow their templates (spa.consult is in none).
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key like 'spa.%'
on conflict do nothing;
