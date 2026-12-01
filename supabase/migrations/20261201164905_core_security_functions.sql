-- F&B Hub · Phase 1 · Security helper functions used by RLS
--
-- SECURITY DEFINER so they can read memberships without recursive RLS.
-- Every function: empty search_path, fully-qualified names, decides only for
-- the calling user (auth.uid()), never for an arbitrary user id.

create or replace function private.is_org_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
  );
$$;

create or replace function private.has_permission(org uuid, perm text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    join public.organisations o on o.id = m.organisation_id
    join public.role_permissions rp on rp.role_id = m.role_id
    where m.organisation_id = org
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and o.archived_at is null
      and rp.permission_key = perm
  );
$$;

create or replace function private.module_enabled(org uuid, module text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organisation_modules om
    where om.organisation_id = org
      and om.module_key = module
      and om.disabled_at is null
  );
$$;

-- Location scope: members with locations.access_all see every location; other
-- members see the locations they are assigned to.
create or replace function private.can_access_location(org uuid, loc uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_org_member(org)
    and (
      private.has_permission(org, 'locations.access_all')
      or exists (
        select 1
        from public.employee_assignments ea
        join public.memberships m on m.id = ea.membership_id
        where ea.organisation_id = org
          and ea.location_id = loc
          and m.user_id = (select auth.uid())
          and m.status = 'active'
      )
    );
$$;

-- True when the calling user holds every permission of the given role.
-- Prevents privilege escalation: you cannot assign, edit or remove a role that
-- is more powerful than your own.
create or replace function private.holds_all_role_permissions(role uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = role
      and not private.has_permission(rp.organisation_id, rp.permission_key)
  );
$$;

-- True when the calling user and the given user share an active organisation.
create or replace function private.shares_organisation_with(other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.organisation_id = mine.organisation_id
    where mine.user_id = (select auth.uid())
      and mine.status = 'active'
      and theirs.user_id = other_user
  );
$$;

revoke all on function private.is_org_member(uuid) from public;
revoke all on function private.has_permission(uuid, text) from public;
revoke all on function private.module_enabled(uuid, text) from public;
revoke all on function private.can_access_location(uuid, uuid) from public;
revoke all on function private.holds_all_role_permissions(uuid) from public;
revoke all on function private.shares_organisation_with(uuid) from public;

grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.has_permission(uuid, text) to authenticated;
grant execute on function private.module_enabled(uuid, text) to authenticated;
grant execute on function private.can_access_location(uuid, uuid) to authenticated;
grant execute on function private.holds_all_role_permissions(uuid) to authenticated;
grant execute on function private.shares_organisation_with(uuid) to authenticated;

-- Guard: an organisation must always keep at least one active owner.
create or replace function private.protect_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_role uuid;
begin
  select id into owner_role
  from public.roles
  where organisation_id = old.organisation_id and key = 'owner' and is_system;

  if old.role_id = owner_role and old.status = 'active'
     and (tg_op = 'DELETE' or new.role_id <> owner_role or new.status <> 'active')
     and not exists (
       select 1 from public.memberships
       where organisation_id = old.organisation_id
         and role_id = owner_role
         and status = 'active'
         and id <> old.id
     )
     -- allow cascades when the whole organisation is being deleted
     and exists (select 1 from public.organisations where id = old.organisation_id)
  then
    raise exception 'An organisation must keep at least one active owner.'
      using errcode = 'P0001';
  end if;

  return coalesce(new, old);
end;
$$;

revoke all on function private.protect_last_owner() from public;

create trigger memberships_protect_last_owner
  before update of role_id, status or delete on public.memberships
  for each row execute function private.protect_last_owner();
