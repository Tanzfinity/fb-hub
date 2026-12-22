-- Taventra Hub · Standard roles can be archived but never deleted (review fix, 21/12/2026)
--
-- role_delete (20261222120000) refused only the owner role, so an unused standard role such as
-- Head Chef could be deleted. Standard roles cannot be recreated (the roles insert policy forces
-- is_system = false) and allergens.manage / allergens.approve may only sit on the standard
-- head_chef role, so deleting it would leave the business unable to approve allergens ever again;
-- new module permissions are also added to standard roles by key in migrations. Every standard
-- role is now archive-only; custom roles nothing has used can still be deleted.
create or replace function public.role_delete(p_role uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid := private.can_manage_role(p_role);
begin
  if exists (select 1 from public.roles where id = p_role and is_system) then
    raise exception 'Standard roles can''t be deleted. Archive it instead.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.memberships where role_id = p_role)
     or exists (select 1 from public.invitations where role_id = p_role)
     or exists (select 1 from public.tasks where assigned_role_id = p_role) then
    raise exception 'This role is in use or has been used. Archive it instead.' using errcode = 'P0001';
  end if;
  delete from public.roles where id = p_role and organisation_id = v_org;
end;
$$;
revoke all on function public.role_delete(uuid) from public, anon;
grant execute on function public.role_delete(uuid) to authenticated;
