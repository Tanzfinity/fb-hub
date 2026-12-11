-- Taventra Hub · Regulatory Intelligence R1 (1/5): the module, its permissions and the property nation.
-- Design: docs/superpowers/specs/2026-12-11-regulatory-intelligence-design.md.
--
--  * Module "regulatory_intelligence": the Library of official regulations, the Feed of changes and
--    the business's own licences register. Not limited by department. No business gets it granted
--    or switched on here: grants come from the platform admin as for every module.
--  * regulatory.view: read the Library, the Feed and the licences register.
--    Owner, admin, general manager, manager, department manager.
--  * regulatory.assess: decide whether an item applies, add obligations and link checks.
--    Owner, admin, general manager.
--  * regulatory.licences: add and change the business's licences and their conditions.
--    Owner, admin, general manager.
--  * locations.nation: which UK nation a property is in (law is devolved). Null until someone with
--    locations.manage sets it; nothing assumes a nation when it is null.
-- Tests: supabase/tests/regulatory_test.sql.

insert into public.modules (key, name, description, category, depends_on, status, sort_order, department_scoped)
values ('regulatory_intelligence', 'Regulatory Intelligence',
        'Official UK regulations, guidance and changes for hospitality in one place, sorted by area, with your own decisions, obligations and licences. Not legal advice.',
        'safety', '{}', 'available', 135, false)
on conflict (key) do update
  set status = 'available', name = excluded.name, description = excluded.description,
      category = excluded.category, department_scoped = excluded.department_scoped;

insert into public.permissions (key, module_key, description) values
  ('regulatory.view', 'regulatory_intelligence', 'Read the regulations Library, the Feed of changes and the licences register'),
  ('regulatory.assess', 'regulatory_intelligence', 'Decide whether a regulation applies, add obligations and link checks'),
  ('regulatory.licences', 'regulatory_intelligence', 'Add and change the business''s licences and their conditions')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select k, 'regulatory.view' from unnest(array['owner', 'admin', 'general_manager', 'manager', 'department_manager']) k
union
select k, p from unnest(array['owner', 'admin', 'general_manager']) k
  cross join unnest(array['regulatory.assess', 'regulatory.licences']) p
on conflict do nothing;

-- Existing businesses' system roles follow their templates.
insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key like 'regulatory.%'
on conflict do nothing;

alter table public.locations
  add column nation text null
  check (nation in ('england', 'wales', 'scotland', 'northern_ireland'));
comment on column public.locations.nation is
  'UK nation the property is in (england, wales, scotland, northern_ireland). Null = not set: nothing is assumed.';
grant insert (nation), update (nation) on public.locations to authenticated;
