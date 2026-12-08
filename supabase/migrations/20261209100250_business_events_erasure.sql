-- Taventra Hub · Business events follow the deleted-people rules (09/12/2026).
--
-- A membership row is removed when a deleted person's retention period ends
-- (private.purge_deleted_members(), 20261204135541), which also removes their leave requests
-- and takes them off their shifts. Their business events must go the same way:
--   * personal and restricted events about them (leave.approved, leave.cancelled) are deleted;
--   * other events keep the business fact but lose the link to them: subject_membership_id and
--     actor_membership_id are set to null (for example "a shift was published", "a task was done").
-- Done by an AFTER DELETE trigger on memberships, so every path that removes a membership
-- (the purge, or a business being deleted) applies it. Before the purge, a deleted person's
-- events stay readable under the same rules as their other records.

create function private.tg_business_events_forget_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.business_events
   where organisation_id = old.organisation_id and subject_membership_id = old.id
     and sensitivity in ('personal', 'restricted');
  update public.business_events set subject_membership_id = null
   where organisation_id = old.organisation_id and subject_membership_id = old.id;
  update public.business_events set actor_membership_id = null
   where organisation_id = old.organisation_id and actor_membership_id = old.id;
  return null;
end;
$$;
revoke all on function private.tg_business_events_forget_member() from public, anon, authenticated;

create trigger memberships_forget_business_events after delete on public.memberships
  for each row execute function private.tg_business_events_forget_member();
