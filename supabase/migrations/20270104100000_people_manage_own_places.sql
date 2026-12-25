-- People managers change only the people they can reach (security check 25/12/2026, F1).
-- The UPDATE policy on memberships looked at people.manage and at the strength of the role, not at
-- where the person works, so a manager of one property could suspend or re-role staff of another
-- with a direct update. delete_member and set_member_dates already asked can_manage_member.
-- Same rule here, set-based: locations.access_all reaches everybody; anyone else reaches people who
-- share a property (and a department, unless they hold departments.access_all).
-- Previous version: 20261201164945_core_rls_policies (rewritten set-based since).
-- Gives up after three seconds instead of making everybody wait behind a long query; run it again then.
set local lock_timeout = '3s';
alter policy "People managers can change roles they fully hold" on public.memberships
  using (
    user_id <> (select auth.uid())
    and coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false)
    and coalesce(id in (select private.rls_manageable_members('people.manage')), false)
    and (select private.holds_all_role_permissions(memberships.role_id))
  )
  with check (
    user_id <> (select auth.uid())
    and coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false)
    and coalesce(id in (select private.rls_manageable_members('people.manage')), false)
    and (select private.holds_all_role_permissions(memberships.role_id))
  );
