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
-- This file is number 2.
--
-- Taventra Hub · Rollback of 20261223240000 (saved rota templates and staff tags follow the department).
-- WARNING: any rota manager can again see, rename and delete every saved template at the property, and
-- change or delete tags worn in other teams. No data is changed.

begin;
drop policy "Rota managers save templates at their properties" on public.rota_templates;
drop policy "Rota managers see templates with their departments" on public.rota_templates;
drop policy "Rota managers rename templates they plan all of" on public.rota_templates;
drop policy "Rota managers delete templates they plan all of" on public.rota_templates;
create policy "Rota managers use templates for their properties" on public.rota_templates
  for all to authenticated using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (
        select a.organisation_id, a.location_id from private.rls_assigned_locations() a (organisation_id, location_id)), false))
  ) with check (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (
        select a.organisation_id, a.location_id from private.rls_assigned_locations() a (organisation_id, location_id)), false))
  );
alter policy "Rota planners change tags" on public.rota_tags
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false))
  with check (coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false));
alter policy "Rota planners remove tags" on public.rota_tags
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('rota')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('rota.manage')), false));
drop function private.rls_rota_templates(boolean);
drop function private.rls_rota_tags_to_change();
commit;
