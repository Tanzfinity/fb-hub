-- Taventra Hub · Department home, task 1 (3/3): choose the spa department for existing businesses, only where it is certain.
--
-- private.spa_department_candidate(property): the one active department (at the property, or a business-wide one) that
-- every named therapist of that property's spa is assigned to there; null when there is no named therapist, no such
-- department or more than one. A department whose own module list leaves the spa out cannot be the spa's.
-- Only departments of kind 'other' count: the remaining kinds (kitchen, foh, bar, housekeeping, reception, maintenance,
-- events, management) belong to another area, so the owner is asked instead, even when one holds every therapist.
-- People whose membership is no longer active are ignored. It never looks at names.
--
-- The update fills empty links only and never replaces one. Every change is in the audit log (spa_settings, no actor).
-- Where nothing is chosen the spa stays closed to other departments and its set-up page asks for the department.
-- Reverse: a wrong choice is put right on the spa set-up page. The rollback script keeps the links, because emptying one
-- under the old rules would open that spa again: docs/rollback/2026-12-22-department-home-spa.sql.
-- Tests: supabase/tests/spa_department_access_test.sql (B).

create function private.spa_department_candidate(p_location uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  with therapists as (
    select distinct m.id
    from public.spa_therapist_treatments l
    join public.spa_treatments t on t.id = l.treatment_id and t.location_id = p_location
    join public.memberships m on m.id = l.membership_id and m.status = 'active'
  ), candidates as (
    select d.id
    from public.locations loc
    join public.departments d on d.organisation_id = loc.organisation_id and d.archived_at is null
      and (d.location_id is null or d.location_id = loc.id)
    where loc.id = p_location
      and d.kind = 'other'
      and exists (select 1 from therapists)
      and not exists (select 1 from therapists th
                      where not exists (select 1 from public.employee_assignments ea
                                        where ea.membership_id = th.id and ea.location_id = p_location
                                          and ea.department_id = d.id))
      and (not exists (select 1 from public.department_modules dm where dm.department_id = d.id)
           or exists (select 1 from public.department_modules dm where dm.department_id = d.id and dm.module_key = 'spa'))
  )
  select c.id from candidates c where (select count(*) from candidates) = 1;
$$;
revoke all on function private.spa_department_candidate(uuid) from public, anon, authenticated;

update public.spa_settings s
set department_id = c.department_id, updated_at = now()
from (select x.location_id, private.spa_department_candidate(x.location_id) as department_id
      from public.spa_settings x where x.department_id is null) c
where s.location_id = c.location_id and s.department_id is null and c.department_id is not null;
