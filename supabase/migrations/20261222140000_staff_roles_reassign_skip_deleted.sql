-- Taventra Hub · Moving everyone off a role leaves deleted people alone (review fix, 21/12/2026)
--
-- role_reassign_members (20261222120000) moved every membership on the role, including people who
-- were deleted (GDPR delete keeps the membership row, suspended + deleted_at). A deleted person's
-- record should keep the role they had; re-inviting them sets a role from the invitation anyway.
-- Same function as before with `deleted_at is null` on the update.
create or replace function public.role_reassign_members(p_from uuid, p_to uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.can_manage_role(p_from);
  v_to_org uuid := private.can_manage_role(p_to);
  n integer;
begin
  if v_to_org <> v_org or not private.has_permission(v_org, 'people.manage') then
    raise exception 'You do not have permission to move people between these roles.' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'Choose a different role to move people to.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.roles where id = p_from and is_system and key = 'owner') then
    raise exception 'People can''t be moved off the owner role all at once. Change owners one at a time.'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.roles where id = p_to and archived_at is not null) then
    raise exception 'This role has been archived and cannot be assigned.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.memberships
             where role_id = p_from and user_id = (select auth.uid())) then
    raise exception 'You hold this role yourself. Ask someone else to move you first.' using errcode = 'P0001';
  end if;
  update public.memberships set role_id = p_to
  where role_id = p_from and organisation_id = v_org and deleted_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.role_reassign_members(uuid, uuid) from public, anon;
grant execute on function public.role_reassign_members(uuid, uuid) to authenticated;
