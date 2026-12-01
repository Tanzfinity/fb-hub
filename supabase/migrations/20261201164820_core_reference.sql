-- F&B Hub · Phase 1 · Global reference data
-- Catalogues shared by all organisations: modules, permissions, role templates
-- and business templates. Read-only for clients; changed only by migrations.

-- Modules ---------------------------------------------------------------------
create table public.modules (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  description text not null,
  category text not null check (category in ('operations', 'people', 'knowledge', 'safety', 'management', 'commercial')),
  depends_on text[] not null default '{}',
  -- coming_soon: listed in catalogue, cannot be enabled yet; available: can be enabled.
  status text not null default 'coming_soon' check (status in ('coming_soon', 'available', 'retired')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

comment on table public.modules is 'Catalogue of optional product modules. Core Platform is not a module.';

insert into public.modules (key, name, description, category, depends_on, sort_order) values
  ('daily_operations', 'Daily Operations', 'Opening and closing checklists, recurring checks, evidence and escalations.', 'operations', '{}', 10),
  ('sop_library', 'SOP Library', 'Standard operating procedures with versions, approval and staff acknowledgement.', 'knowledge', '{}', 20),
  ('training', 'Staff Training Academy', 'Onboarding, courses, quizzes, certificates and the skills matrix.', 'people', '{}', 30),
  ('food_safety', 'Food Safety', 'Temperature records, cleaning schedules, incidents and corrective actions.', 'safety', '{}', 40),
  ('allergens', 'Allergen Management', 'The 14 UK allergens, ingredients, recipes and controlled allergen changes.', 'safety', '{menu_knowledge}', 50),
  ('staff', 'Staff Management', 'Employee profiles, roles, documents and onboarding status.', 'people', '{}', 60),
  ('tasks', 'Task Management', 'Individual and team tasks with deadlines, priorities and escalation.', 'operations', '{}', 70),
  ('handovers', 'Shift Handovers', 'Structured shift notes, issues and manager acknowledgement.', 'operations', '{}', 80),
  ('menu_knowledge', 'Menu and Product Knowledge', 'Menu items, ingredients, descriptions and preparation guidance.', 'knowledge', '{}', 90),
  ('stock', 'Stock and Inventory', 'Stock items, suppliers, deliveries, waste and variance.', 'commercial', '{}', 100),
  ('events', 'Events and Banqueting', 'Event records, function sheets and setup checklists.', 'operations', '{}', 110),
  ('maintenance', 'Equipment and Maintenance', 'Equipment register, fault reporting and maintenance history.', 'operations', '{}', 120),
  ('audits', 'Audits and Inspections', 'Inspection templates, findings and corrective actions.', 'safety', '{}', 130),
  ('reporting', 'Reporting and Analytics', 'Completion, training and safety reporting across locations.', 'management', '{}', 140);

-- Permissions -----------------------------------------------------------------
create table public.permissions (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'),
  module_key text references public.modules (key),
  description text not null,
  created_at timestamptz not null default now()
);

comment on table public.permissions is 'Permission catalogue. Code checks permission keys, never role names.';

insert into public.permissions (key, description) values
  ('org.manage', 'Edit the organisation profile and settings'),
  ('org.delete', 'Delete the organisation'),
  ('billing.manage', 'Manage subscription and billing'),
  ('locations.manage', 'Create and edit locations, departments and outlets'),
  ('locations.access_all', 'See every location, not only assigned locations'),
  ('people.view', 'See the people directory'),
  ('people.manage', 'Invite people, change roles and suspend access'),
  ('roles.manage', 'Create and edit custom roles'),
  ('modules.manage', 'Enable and disable modules'),
  ('audit.view', 'View the audit log');

-- Role templates (copied into each organisation on creation) ------------------
create table public.role_templates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  description text not null,
  sort_order int not null default 0
);

create table public.role_template_permissions (
  role_key text not null references public.role_templates (key) on delete cascade,
  permission_key text not null references public.permissions (key) on delete cascade,
  primary key (role_key, permission_key)
);

insert into public.role_templates (key, name, description, sort_order) values
  ('owner', 'Owner', 'Full control, including billing and deleting the organisation.', 10),
  ('admin', 'Admin', 'Full control except billing and deleting the organisation.', 20),
  ('manager', 'Manager', 'Runs a location: people, approvals and reporting.', 30),
  ('supervisor', 'Supervisor', 'Runs a shift: assigns and reviews work.', 40),
  ('team_member', 'Team member', 'Completes assigned work, reads procedures and takes training.', 50);

insert into public.role_template_permissions (role_key, permission_key)
select 'owner', key from public.permissions
union all
select 'admin', key from public.permissions where key not in ('org.delete', 'billing.manage')
union all
select 'manager', key from public.permissions where key in ('people.view', 'people.manage')
union all
select 'supervisor', key from public.permissions where key in ('people.view');

-- Business templates ------------------------------------------------------------
create table public.business_templates (
  business_type text primary key check (business_type ~ '^[a-z][a-z0-9_]*$'),
  name text not null,
  recommended_modules text[] not null default '{}',
  dashboard_widgets jsonb not null default '[]'::jsonb,
  sort_order int not null default 0
);

comment on table public.business_templates is 'Business type → recommended modules and default dashboard. Guidance only; never restricts the customer.';

insert into public.business_templates (business_type, name, recommended_modules, dashboard_widgets, sort_order) values
  ('restaurant', 'Restaurant', '{daily_operations,handovers,menu_knowledge,allergens,food_safety,training,stock,sop_library}', '["action_centre","todays_checks","handovers","allergen_changes","training_due"]', 10),
  ('coffee_shop', 'Coffee shop', '{daily_operations,tasks,food_safety,stock,menu_knowledge,training}', '["action_centre","todays_checks","cleaning","training_due"]', 20),
  ('cafe', 'Café', '{daily_operations,tasks,food_safety,stock,menu_knowledge,training}', '["action_centre","todays_checks","cleaning","training_due"]', 30),
  ('pub', 'Pub', '{daily_operations,maintenance,stock,tasks,food_safety,training}', '["action_centre","todays_checks","maintenance","training_due"]', 40),
  ('bar', 'Bar', '{daily_operations,maintenance,stock,tasks,training}', '["action_centre","todays_checks","maintenance","training_due"]', 50),
  ('hotel', 'Hotel', '{daily_operations,handovers,events,staff,sop_library,training,food_safety,audits,maintenance,reporting}', '["action_centre","departments","handovers","events","audits","maintenance"]', 60),
  ('bnb', 'Bed and breakfast', '{daily_operations,tasks,food_safety,maintenance,training}', '["action_centre","todays_checks","maintenance","training_due"]', 70),
  ('catering', 'Catering business', '{daily_operations,events,food_safety,allergens,menu_knowledge,training}', '["action_centre","events","todays_checks","allergen_changes"]', 80),
  ('group', 'Hospitality group', '{daily_operations,sop_library,training,reporting,audits}', '["action_centre","location_comparison","training_due","audits"]', 90),
  ('other', 'Other', '{daily_operations,tasks,sop_library}', '["action_centre","todays_checks"]', 100);

-- Access ------------------------------------------------------------------------
alter table public.modules enable row level security;
alter table public.permissions enable row level security;
alter table public.role_templates enable row level security;
alter table public.role_template_permissions enable row level security;
alter table public.business_templates enable row level security;

revoke all on public.modules, public.permissions, public.role_templates,
  public.role_template_permissions, public.business_templates from anon, authenticated;
grant select on public.modules, public.permissions, public.role_templates,
  public.role_template_permissions, public.business_templates to authenticated;

create policy "Reference data is readable by signed-in users" on public.modules for select to authenticated using (true);
create policy "Reference data is readable by signed-in users" on public.permissions for select to authenticated using (true);
create policy "Reference data is readable by signed-in users" on public.role_templates for select to authenticated using (true);
create policy "Reference data is readable by signed-in users" on public.role_template_permissions for select to authenticated using (true);
create policy "Reference data is readable by signed-in users" on public.business_templates for select to authenticated using (true);
