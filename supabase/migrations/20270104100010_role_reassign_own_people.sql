-- Moving everyone on a role to another role follows the same reach as changing one person
-- (security check 25/12/2026, F1). It needs roles.manage, which the standard roles give only to people
-- with every property, but a business can give it to a role limited to one property.
-- All or nothing: refused when anyone on the role is outside the caller's reach.
-- Previous version: 20261222140000_staff_roles_reassign_skip_deleted.
create or replace function public.role_reassign_members(p_from uuid, p_to uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if exists (select 1 from public.memberships m
             where m.role_id = p_from and m.organisation_id = v_org and m.deleted_at is null
               and m.id not in (select private.rls_manageable_members('people.manage'))) then
    raise exception 'Some people with this role work outside the properties or departments you manage. Ask someone who manages the whole business to move them.'
      using errcode = 'P0001';
  end if;
  update public.memberships set role_id = p_to
  where role_id = p_from and organisation_id = v_org and deleted_at is null;
  get diagnostics n = row_count;
  return n;
end;
$function$;
