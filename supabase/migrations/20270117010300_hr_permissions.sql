-- Taventra Hub · Four new permissions for HR (plan "HR: the 7 pillars", "Who can do what").
--  * hr.approve: approve vacancies, pay changes and bonuses, never one they asked for or their own.
--  * hr.hire: ask for vacancies, see and move applicants, interview, for their properties and departments.
--  * hr.cases: be chosen to handle cases and change plans. Alone it opens nothing.
--  * staff.reviews: goals, one-to-ones and development of the people they manage. Starts where staff.new_starters starts.
-- System roles get them as their templates say; roles a business made itself never gain one.
-- Test: supabase/tests/hr_setup_test.sql (S6).
insert into public.permissions (key, module_key, description) values
  ('hr.approve', 'hr_pay', 'Approve vacancies, pay changes and bonuses, never their own or one they asked for'),
  ('hr.hire', 'hr_pay', 'Ask for vacancies, see applicants and interview, for their own properties and departments'),
  ('hr.cases', 'hr_pay', 'Can be chosen to handle confidential reports and cases. Opens no case by itself'),
  ('staff.reviews', 'staff', 'Goals, one-to-ones and development plans of the people they manage')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select k, 'hr.approve' from unnest(array['owner', 'admin']) k
union all select k, 'hr.hire' from unnest(array['owner', 'admin', 'hr_payroll', 'general_manager', 'department_manager', 'head_chef']) k
union all select k, 'hr.cases' from unnest(array['owner', 'hr_payroll']) k
union all select role_key, 'staff.reviews' from public.role_template_permissions where permission_key = 'staff.new_starters'
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key in ('hr.approve', 'hr.hire', 'hr.cases', 'staff.reviews')
on conflict do nothing;
