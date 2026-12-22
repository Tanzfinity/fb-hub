-- ROLLBACK ORDER for the department home work of 22/12/2026. Put the previous version of the app back
-- first, then run only as far down this list as needed, always from the top:
--   0. 2026-12-22-action-centre-one-part-at-a-time.sql (only if that migration is live)
--   1. 2026-12-22-department-home-audits-food-safety.sql
--   2. 2026-12-22-department-home-rota-templates.sql
--   3. 2026-12-22-department-home-security-fixes.sql
--   4. 2026-12-22-department-home-alerts.sql
--   5. 2026-12-22-department-home-checklists.sql
--   6. 2026-12-22-spa-diary-board.sql
--   7. 2026-12-22-department-home-other-limits.sql
--   8. 2026-12-22-department-home-action-centre.sql
--   9. 2026-12-22-department-home-events-housekeeping.sql
--  10. 2026-12-22-department-home-rota-privacy.sql
--  11. 2026-12-22-department-home-spa.sql
-- This file is number 11.
--
-- Reverses 20261222200000, 20261222200010 and 20261222200020 (department home, task 1: spa access by department).
-- WARNING: this reopens the leak those migrations closed: while a property has no spa department, everyone there with
-- spa.view or spa.book reads and changes its bookings. Use it only if the new rules lock out people who need the spa and
-- choosing the department on the spa set-up page does not help.
--
-- The policies and functions below are the exact previous definitions, as PostgreSQL printed them.
-- Departments chosen by the backfill are kept: under the old rules an empty link is the open one.
-- Afterwards remove the three versions from supabase_migrations.schema_migrations if they are to be applied again.
begin;

alter policy "Spa users can view appointments at their properties and departm" on public.spa_appointments
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)) AND ((department_id IS NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_all_department_orgs() AS rls_all_department_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, location_id, department_id) IN ( SELECT a.organisation_id,
    a.location_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false) OR ((location_id IS NULL) AND (COALESCE((organisation_id IN ( SELECT a.organisation_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, department_id) IN ( SELECT a.organisation_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false))))));

alter policy "Spa users can view bookings at their properties and departments" on public.spa_bookings
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)) AND ((department_id IS NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_all_department_orgs() AS rls_all_department_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, location_id, department_id) IN ( SELECT a.organisation_id,
    a.location_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false) OR ((location_id IS NULL) AND (COALESCE((organisation_id IN ( SELECT a.organisation_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, department_id) IN ( SELECT a.organisation_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false))))));

alter policy "Spa users can view spa_closures at their properties" on public.spa_closures
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_consent_form_versions at their propertie" on public.spa_consent_form_versions
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_consult_form_versions at their propertie" on public.spa_consult_form_versions
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_equipment at their properties" on public.spa_equipment
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_opening_hours at their properties" on public.spa_opening_hours
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_packages at their properties" on public.spa_packages
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_rooms at their properties" on public.spa_rooms
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_settings at their properties" on public.spa_settings
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa users can view spa_treatments at their properties" on public.spa_treatments
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.consult'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false))));

alter policy "Spa staff can view vouchers for all properties or theirs" on public.spa_vouchers
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false)) AND ((location_id IS NULL) OR ((COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)) AND ((department_id IS NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_all_department_orgs() AS rls_all_department_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, location_id, department_id) IN ( SELECT a.organisation_id,
    a.location_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false))))));

alter policy "Spa staff can view the waitlist at their properties and departm" on public.spa_waitlist
  using ((COALESCE((organisation_id IN ( SELECT private.rls_module_orgs('spa'::text) AS rls_module_orgs)), false) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.view'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.book'::text) AS rls_permission_orgs)), false) OR COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('spa.manage'::text) AS rls_permission_orgs)), false)) AND (COALESCE((organisation_id IN ( SELECT private.rls_permission_orgs('locations.access_all'::text) AS rls_permission_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_assigned_locations() a(organisation_id, location_id))), false)) AND ((department_id IS NULL) OR COALESCE((organisation_id IN ( SELECT private.rls_all_department_orgs() AS rls_all_department_orgs)), false) OR COALESCE(((organisation_id, location_id) IN ( SELECT a.organisation_id,
    a.location_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id)
  WHERE (a.department_id IS NULL))), false) OR COALESCE(((organisation_id, location_id, department_id) IN ( SELECT a.organisation_id,
    a.location_id,
    a.department_id
   FROM private.rls_department_assignments() a(organisation_id, location_id, department_id))), false))));


CREATE OR REPLACE FUNCTION private.spa_attention(p_org uuid, p_now timestamp with time zone)
 RETURNS TABLE(kind text, appointment_id uuid, location_id uuid, department_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with appts as (
    select a.id, a.organisation_id, a.location_id, a.department_id, a.treatment_id, a.starts_at,
           a.clash, a.unmapped_code
    from public.spa_appointments a
    where a.organisation_id = p_org
      and p_org in (select private.rls_module_orgs('spa'))
      and (p_org in (select private.rls_permission_orgs('spa.view'))
           or p_org in (select private.rls_permission_orgs('spa.book'))
           or p_org in (select private.rls_permission_orgs('spa.manage'))
           or p_org in (select private.rls_permission_orgs('spa.consult')))
      and a.status in ('booked', 'checked_in')
      and a.ends_at > p_now
  )
  select 'spa_consent_missing'::text, a.id, a.location_id, a.department_id
  from appts a
  where a.starts_at <= p_now + interval '15 minutes'
    and exists (select 1 from public.spa_consent_form_versions f
                where f.location_id = a.location_id and f.organisation_id = a.organisation_id)
    and not coalesce((select c.given from public.spa_consents c
                      where c.appointment_id = a.id
                      order by c.recorded_at desc, c.id desc limit 1), false)
  union all
  select 'spa_consult_undecided', a.id, a.location_id, a.department_id
  from appts a
  join public.spa_treatments t on t.id = a.treatment_id and t.needs_consultation
  join public.spa_settings s on s.location_id = a.location_id and s.consult_enabled
  where a.starts_at <= p_now + interval '15 minutes'
    and not exists (select 1 from private.spa_consultations c
                    where c.appointment_id = a.id and c.decision is not null)
  union all
  select 'spa_clash', a.id, a.location_id, a.department_id
  from appts a
  where a.clash
  union all
  select 'spa_unmapped_code', a.id, a.location_id, a.department_id
  from appts a
  where a.unmapped_code is not null;
$function$;

CREATE OR REPLACE FUNCTION private.spa_can(p_org uuid, p_location uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_org is not null and p_location is not null
    and private.module_member(p_org, 'spa')
    and private.has_permission(p_org, p_perm)
    and private.can_access_location(p_org, p_location)
    and private.can_access_department(p_org, p_location,
          (select s.department_id from public.spa_settings s where s.location_id = p_location and s.organisation_id = p_org));
$function$;

CREATE OR REPLACE FUNCTION private.spa_can_at(p_org uuid, p_location uuid, p_department uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_org is not null and p_location is not null
    and private.module_member(p_org, 'spa')
    and private.has_permission(p_org, p_perm)
    and private.can_access_location(p_org, p_location)
    and private.can_access_department(p_org, p_location, p_department);
$function$;

CREATE OR REPLACE FUNCTION private.spa_voucher_can(p_org uuid, p_location uuid, p_perm text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when p_location is null
              then p_org is not null and private.module_member(p_org, 'spa') and private.has_permission(p_org, p_perm)
              else coalesce(private.spa_can(p_org, p_location, p_perm), false) end;
$function$;

CREATE OR REPLACE FUNCTION public.spa_consult_log(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(at timestamp with time zone, action text, appointment_id uuid, actor_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.module_member(p_org, 'spa') and private.has_permission(p_org, 'audit.view')
          and private.session_is_aal2()) then
    raise exception 'You cannot read the consultation log.' using errcode = '42501';
  end if;
  return query
    select l.at, l.action, l.appointment_id, coalesce(p.full_name, '')
    from private.spa_access_log l
    left join public.profiles p on p.id = l.actor_id
    where l.organisation_id = p_org
      and (l.at at time zone 'Europe/London')::date between p_from and p_to
    order by l.at desc, l.id desc
    limit 1000;
end;
$function$;

drop function public.spa_my_locations(uuid);
drop function private.rls_spa_locations();
drop function private.spa_department_candidate(uuid);

commit;
