-- Bug fix (security): a withdrawn invitation could be reinstated.
-- The update policy only required accepted_at is null, so revoked_at (the one
-- updatable column) could be set back to null, including on invitations that
-- were withdrawn because their role was archived. Withdrawing is now one-way.

drop policy "People managers can withdraw open invitations" on public.invitations;
create policy "People managers can withdraw open invitations" on public.invitations
  for update to authenticated
  using (accepted_at is null and revoked_at is null
         and coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false))
  with check (revoked_at is not null
              and coalesce(organisation_id in (select private.rls_permission_orgs('people.manage')), false));
