-- Taventra Hub · Staff roles a business can change (owner, 21/12/2026)
--
-- The owner asked that businesses can add, change and remove every staff role. Until now the
-- standard roles (Admin, General manager, Supervisor, Team member, ...) were read-only and a role
-- or job position could be archived but never removed. These functions let a business:
--   * rename, describe and change the permissions of any role, standard roles included;
--   * archive and restore any role except the owner role (people must be moved off first);
--   * move everyone on one role to another in one step;
--   * delete a role or job position nothing uses (otherwise archive it, so history keeps it).
-- Safeguards kept: the owner role always holds every permission and cannot be archived, deleted
-- or emptied (protect_last_owner); you may only grant permissions you hold yourself and only
-- change roles whose permissions you fully hold; nobody changes the permissions of their own role;
-- a role's key (used by migrations to add new module permissions) never changes; allergen
-- manage/approve stay on the Head Chef role only.
-- Direct table writes on standard roles stay refused by the existing RLS policies: these
-- functions are the only way in. Writes are audited by the existing roles / role_permissions /
-- job_positions audit triggers.

-- Can the caller manage this role? roles.manage in its business and every permission it holds.
create or replace function private.can_manage_role(p_role uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.roles where id = p_role;
  if v_org is null or (select auth.uid()) is null
     or not private.has_permission(v_org, 'roles.manage')
     or not private.holds_all_role_permissions(p_role) then
    raise exception 'You do not have permission to change this role.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function private.can_manage_role(uuid) from public, anon, authenticated;

-- Name, description and (unless p_permissions is null) the full permission list of a role.
-- Permissions the caller does not hold are left exactly as they are.
create or replace function public.role_save(
  p_role uuid, p_name text, p_description text, p_permissions text[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.can_manage_role(p_role);
  r public.roles;
  v_name text := btrim(coalesce(p_name, ''));
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_wanted text[];
  v_bad text;
begin
  select * into r from public.roles where id = p_role;
  if char_length(v_name) not between 1 and 60 then
    raise exception 'Give the role a name of up to 60 characters.' using errcode = 'P0001';
  end if;
  if v_desc is not null and char_length(v_desc) > 300 then
    raise exception 'Keep the description to 300 characters.' using errcode = 'P0001';
  end if;
  update public.roles set name = v_name, description = v_desc where id = p_role;

  if p_permissions is null then return; end if;
  v_wanted := array(select distinct unnest(p_permissions));
  select k into v_bad from unnest(v_wanted) k
  where not exists (select 1 from public.permissions p where p.key = k) limit 1;
  if v_bad is not null then
    raise exception 'Unknown permission.' using errcode = 'P0001';
  end if;
  -- Nothing to change: done (lets the owner role be saved with its own list).
  if v_wanted @> array(select permission_key from public.role_permissions where role_id = p_role)
     and v_wanted <@ array(select permission_key from public.role_permissions where role_id = p_role) then
    return;
  end if;
  if r.is_system and r.key = 'owner' then
    raise exception 'The owner role always keeps every permission.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.memberships m
             where m.organisation_id = v_org and m.user_id = (select auth.uid()) and m.role_id = p_role) then
    raise exception 'You can''t change the permissions of your own role. Ask someone else who manages roles.'
      using errcode = 'P0001';
  end if;
  -- Allergen manage/approve belong to the Head Chef role only (owner decision 03/12/2026).
  if not (r.is_system and r.key = 'head_chef') and exists (
       select 1 from unnest(v_wanted) k
       where k in ('allergens.manage', 'allergens.approve')
         and not exists (select 1 from public.role_permissions rp where rp.role_id = p_role and rp.permission_key = k)) then
    raise exception 'Allergen editing and approval belong to the Head Chef role only.' using errcode = 'P0001';
  end if;
  -- Adding a permission needs the permission itself.
  if exists (select 1 from unnest(v_wanted) k
             where not exists (select 1 from public.role_permissions rp where rp.role_id = p_role and rp.permission_key = k)
               and not private.has_permission(v_org, k)) then
    raise exception 'You can only give permissions you hold yourself.' using errcode = '42501';
  end if;
  delete from public.role_permissions rp
  where rp.role_id = p_role
    and rp.permission_key <> all (v_wanted)
    and private.has_permission(v_org, rp.permission_key);
  insert into public.role_permissions (organisation_id, role_id, permission_key)
  select v_org, p_role, k from unnest(v_wanted) k
  on conflict (role_id, permission_key) do nothing;
end;
$$;

-- Archive (or restore) any role but the owner role. The existing roles_protect_in_use trigger
-- refuses while active members hold it and withdraws its open invitations.
create or replace function public.role_set_archived(p_role uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid := private.can_manage_role(p_role);
begin
  if exists (select 1 from public.roles where id = p_role and is_system and key = 'owner') then
    raise exception 'The owner role can''t be archived.' using errcode = 'P0001';
  end if;
  update public.roles
  set archived_at = case when p_archived then coalesce(archived_at, now()) end
  where id = p_role and organisation_id = v_org;
end;
$$;

-- Move everyone (active and suspended) on one role to another role of the same business.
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
  update public.memberships set role_id = p_to where role_id = p_from and organisation_id = v_org;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Delete a role nothing has used. A role held by anyone (including suspended people), named on
-- an invitation or a task must be archived instead, so records keep pointing at it.
create or replace function public.role_delete(p_role uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid := private.can_manage_role(p_role);
begin
  if exists (select 1 from public.roles where id = p_role and is_system and key = 'owner') then
    raise exception 'The owner role can''t be deleted.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.memberships where role_id = p_role)
     or exists (select 1 from public.invitations where role_id = p_role)
     or exists (select 1 from public.tasks where assigned_role_id = p_role) then
    raise exception 'This role is in use or has been used. Archive it instead.' using errcode = 'P0001';
  end if;
  delete from public.roles where id = p_role and organisation_id = v_org;
end;
$$;

-- Delete a job position no assignment uses (otherwise archive it).
create or replace function public.job_position_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.job_positions where id = p_id;
  if v_org is null or (select auth.uid()) is null or not private.has_permission(v_org, 'people.manage') then
    raise exception 'You do not have permission to manage job positions.' using errcode = '42501';
  end if;
  if exists (select 1 from public.employee_assignments where job_position_id = p_id) then
    raise exception 'Someone has this job position. Archive it instead.' using errcode = 'P0001';
  end if;
  delete from public.job_positions where id = p_id;
end;
$$;

-- Now that a standard role (Head Chef included) can be given roles.manage, keep the Head Chef
-- rule on direct writes too: no direct grant of the allergen permissions to any role. Column
-- check only (no helper call per row). Definer functions and migrations are not affected.
create policy "Allergen permissions are never granted directly"
  on public.role_permissions as restrictive for insert to authenticated
  with check (permission_key not in ('allergens.manage', 'allergens.approve'));

do $grants$
declare f text;
begin
  foreach f in array array[
    'public.role_save(uuid, text, text, text[])', 'public.role_set_archived(uuid, boolean)',
    'public.role_reassign_members(uuid, uuid)', 'public.role_delete(uuid)',
    'public.job_position_delete(uuid)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $grants$;
