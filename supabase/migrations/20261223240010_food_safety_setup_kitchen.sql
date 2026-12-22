-- Taventra Hub · Food-safety set-up belongs to the kitchen (22/12/2026).
-- Before: food_safety.manage at the property was enough, and every department manager has it, so the
-- spa's manager could rename the kitchen's fridges, publish its HACCP plan and approve its suppliers.
-- Now, for equipment, the cleaning schedule, HACCP plans and supplier approval, the permission counts for:
--  * people who cover the whole business or the whole property;
--  * people who work in a kitchen department at that property;
--  * at a property with no live kitchen department: whoever holds the permission there, as before.
-- Suppliers are shared by the business: the rule at any one property is enough. Stock's own right to the
-- supplier list (stock.manage) does not change, so the bar keeps it.
-- Not changed: reading; recording temperatures, deliveries and cleaning; the HACCP monitoring report
-- (fs_can_at with food_safety.record); storage policies. The rule does not depend on daily operations.
-- Changed through the helpers: fs_haccp_start, _save_draft, _publish, _new_draft and _record_change
-- (private.fs_can_at); fs_set_supplier_status, fs_add_supplier_document and fs_remove_supplier_document
-- (private.fs_can_manage); st_save_supplier and st_set_supplier_archived (private.can_manage_suppliers).
-- Previous definitions: private.fs_can_at 20261213001200_fs_haccp, private.fs_can_manage
-- 20261213001100_fs_supplier_approval, private.can_manage_suppliers 20261213001000_core_suppliers,
-- the four policies 20261203112400_p5b_food_safety.
-- Rollback: docs/rollback/2026-12-22-department-home-audits-food-safety.sql.

create or replace function private.fs_can_at(p_org uuid, p_location uuid, p_perm text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_member(p_org, 'food_safety')
     and (private.has_permission(p_org, p_perm)
          or (p_perm = 'food_safety.record' and private.has_permission(p_org, 'food_safety.manage')))
     and private.can_access_location(p_org, p_location)
     -- Set-up is the kitchen's; recording is everyone's.
     and (p_perm <> 'food_safety.manage' or exists (
            select 1 from private.rls_department_kind_or_absent_locations('kitchen') k
            where k.organisation_id = p_org and k.location_id = p_location));
$$;
revoke all on function private.fs_can_at(uuid, uuid, text) from public, anon, authenticated;

create or replace function private.fs_can_manage(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.module_member(p_org, 'food_safety') and private.has_permission(p_org, 'food_safety.manage')
     and (private.has_permission(p_org, 'locations.access_all') or exists (
            select 1 from private.rls_department_kind_or_absent_locations('kitchen') k
            where k.organisation_id = p_org));
$$;
revoke all on function private.fs_can_manage(uuid) from public, anon, authenticated;

create or replace function private.can_manage_suppliers(p_org uuid)
returns boolean
language sql stable security definer set search_path = '' as $$
  select private.st_can(p_org, null, 'stock.manage') or private.fs_can_manage(p_org);
$$;
revoke all on function private.can_manage_suppliers(uuid) from public, anon;

-- The set already holds every property for people who work at all of them, so it replaces the property test.
alter policy "Food safety managers can add equipment" on public.fs_equipment
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce((organisation_id, location_id) in (
      select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k), false));

alter policy "Food safety managers can change equipment" on public.fs_equipment
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce((organisation_id, location_id) in (
      select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k), false))
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce((organisation_id, location_id) in (
      select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k), false));

alter policy "Food safety managers can add cleaning tasks" on public.fs_cleaning_tasks
  with check (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce((organisation_id, location_id) in (
      select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k), false));

alter policy "Food safety managers can change cleaning tasks" on public.fs_cleaning_tasks
  using (
    coalesce(organisation_id in (select private.rls_module_orgs('food_safety')), false)
    and coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce((organisation_id, location_id) in (
      select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k), false))
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('food_safety.manage')), false)
    and coalesce((organisation_id, location_id) in (
      select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k), false));
