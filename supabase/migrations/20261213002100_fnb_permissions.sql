-- Taventra Hub · Food & Beverage tools 1/6: permission keys, role defaults and the access helper.
-- Design: docs/superpowers/specs/2026-12-11-fnb-prep-86-refusals-design.md §4 (approved 11/12/2026).
--
-- The prep list, 86 board and refusals log live inside Daily Operations (module daily_operations).
--   fnb.prep             see prep lists and tick tasks           every role with checklists.complete
--   fnb.prep_manage      prep library, build/close lists, assign every role with checklists.manage
--   fnb.eighty_six       mark items 86 and bring them back      every role with checklists.complete
--   fnb.refusals_record  record a refusal, see their own        every role with checklists.complete
--   fnb.refusals_view    see all refusals, review, notes, download   owner, admin, general manager,
--                                                                    manager, department and duty manager
-- Existing businesses' system roles follow their templates.
-- private.fnb_can(org, location, permission): module on, the permission, and access to the property.
-- Tests: supabase/tests/fnb_test.sql (F1).

insert into public.permissions (key, module_key, description) values
  ('fnb.prep', 'daily_operations', 'See the kitchen prep list and tick off prep tasks'),
  ('fnb.prep_manage', 'daily_operations', 'Edit the prep library, build and close prep lists and assign prep tasks'),
  ('fnb.eighty_six', 'daily_operations', 'Mark dishes and drinks as 86 (run out) and bring them back'),
  ('fnb.refusals_record', 'daily_operations', 'Record a refused sale of alcohol or an age-restricted product and see their own records'),
  ('fnb.refusals_view', 'daily_operations', 'See, review, add notes to and download every refusal record')
on conflict (key) do nothing;

insert into public.role_template_permissions (role_key, permission_key)
select role_key, 'fnb.prep' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'fnb.eighty_six' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'fnb.refusals_record' from public.role_template_permissions where permission_key = 'checklists.complete'
union
select role_key, 'fnb.prep_manage' from public.role_template_permissions where permission_key = 'checklists.manage'
union
select rk, 'fnb.refusals_view'
from unnest(array['owner', 'admin', 'general_manager', 'manager', 'department_manager', 'duty_manager']) rk
where exists (select 1 from public.role_template_permissions t where t.role_key = rk)
on conflict do nothing;

insert into public.role_permissions (organisation_id, role_id, permission_key)
select r.organisation_id, r.id, rtp.permission_key
from public.roles r
join public.role_template_permissions rtp on rtp.role_key = r.key
where r.is_system and rtp.permission_key like 'fnb.%'
on conflict do nothing;

create function private.fnb_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select auth.uid()) is not null
     and private.module_member(p_org, 'daily_operations')
     and private.has_permission(p_org, p_perm)
     and exists (select 1 from public.locations l
                 where l.id = p_location and l.organisation_id = p_org and l.archived_at is null)
     and private.can_access_location(p_org, p_location);
end;
$$;
revoke all on function private.fnb_can(uuid, uuid, text) from public, anon, authenticated;
