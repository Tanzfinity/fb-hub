-- Invitations follow the same rule as assignments (security check 25/12/2026, F5): private.can_change_assignment
-- in set-based form, for creating, seeing and withdrawing.
--   locations.access_all: any property, or none;
--   a whole property (no department on the assignment, or departments.access_all): that property;
--   otherwise: that property and the person's own department.
-- Before, an invitation needed only access to the property, or no property at all, and every people
-- manager saw and could withdraw all of them. Extra departments on an invitation are still checked by
-- private.invitation_details_check.
-- Previous versions: 20261201164945_core_rls_policies, 20261201173548_phase2_invitations and
-- 20261204132859_bugfix_invitation_revoke (rewritten set-based since).
-- Gives up after three seconds instead of making everybody wait behind a long query; run it again then.
set local lock_timeout = '3s';
alter policy "People managers can invite into roles they fully hold" on public.invitations
  with check (
    coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false)
    and (select private.holds_all_role_permissions(invitations.role_id))
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (
           select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
      or coalesce((organisation_id, location_id, department_id) in (
           select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false))
  );
alter policy "People managers can view invitations" on public.invitations
  using (
    coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (
           select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
      or coalesce((organisation_id, location_id, department_id) in (
           select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false))
  );
alter policy "People managers can withdraw open invitations" on public.invitations
  using (
    accepted_at is null and revoked_at is null
    and coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (
           select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
      or coalesce((organisation_id, location_id, department_id) in (
           select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false))
  )
  with check (
    revoked_at is not null
    and coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false)
    and (coalesce(organisation_id in (select private.rls_permission_orgs('locations.access_all')), false)
      or coalesce((organisation_id, location_id) in (
           select w.organisation_id, w.location_id from private.rls_whole_property_locations() w), false)
      or coalesce((organisation_id, location_id, department_id) in (
           select a.organisation_id, a.location_id, a.department_id from private.rls_department_assignments() a), false))
  );
