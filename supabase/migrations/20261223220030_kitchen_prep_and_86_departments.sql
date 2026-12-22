-- Taventra Hub · Who changes the prep lists and the 86 board (22/12/2026).
-- Before: the permissions alone decided, and every role that completes checklists has them, so
-- housekeeping, spa, maintenance and reception could change the kitchen's lists and the 86 board.
-- Now:
--  * prep (build, close, items, tasks): the property's kitchen department and whole-property people;
--  * the 86 board: the kitchen, bar and restaurant (front of house) departments and whole-property
--    people: chefs, supervisors and bar staff all mark items, and the bar and restaurant home screens
--    have an 86 card;
--  * at a property with no kitchen department: whoever holds the permission there, as before.
-- Somebody given a prep task can still mark that task done, whatever their department: the list
-- lets the kitchen pick anyone on the team. Reading does not change (table policies untouched).
-- Previous definitions: private.fnb_can 20261213002100_fnb_permissions,
-- fnb_prep_task_set_status 20261213002200_fnb_prep.
-- Rollback: docs/rollback/2026-12-22-department-home-security-fixes.sql.

create function private.rls_eighty_six_locations()
returns table (organisation_id uuid, location_id uuid)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
  select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k
  union
  select b.organisation_id, b.location_id from private.rls_department_kind_locations('bar') b
  union
  select f.organisation_id, f.location_id from private.rls_department_kind_locations('foh') f;
end;
$$;
revoke all on function private.rls_eighty_six_locations() from public, anon;
grant execute on function private.rls_eighty_six_locations() to authenticated;

-- Holds the permission at the property, whatever the department.
create function private.fnb_holds(p_org uuid, p_location uuid, p_perm text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return coalesce((select auth.uid()) is not null
     and private.module_member(p_org, 'daily_operations')
     and private.has_permission(p_org, p_perm)
     and exists (select 1 from public.locations l
                 where l.id = p_location and l.organisation_id = p_org and l.archived_at is null)
     and private.can_access_location(p_org, p_location), false);
end;
$$;
revoke all on function private.fnb_holds(uuid, uuid, text) from public, anon, authenticated;

create or replace function private.fnb_can(p_org uuid, p_location uuid, p_perm text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.fnb_holds(p_org, p_location, p_perm) then
    return false;
  end if;
  return case
    when p_perm in ('fnb.prep', 'fnb.prep_manage') then exists (
      select 1 from private.rls_department_kind_or_absent_locations('kitchen') k
      where k.organisation_id = p_org and k.location_id = p_location)
    when p_perm = 'fnb.eighty_six' then exists (
      select 1 from private.rls_eighty_six_locations() e
      where e.organisation_id = p_org and e.location_id = p_location)
    else true end;
end;
$$;

do $p$
declare
  v_def text := pg_get_functiondef('public.fnb_prep_task_set_status(uuid, uuid, text, text)'::regprocedure);
  c_old constant text := '          or private.fnb_can(p_org, v_task.location_id, ''fnb.prep_manage'')) then';
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) <> length(c_old) then
    raise exception 'public.fnb_prep_task_set_status has changed: its guard was not found once';
  end if;
  execute replace(v_def, c_old, '          or private.fnb_can(p_org, v_task.location_id, ''fnb.prep_manage'')
          -- Given to them: they may mark it, whatever their department.
          or (coalesce(v_task.assigned_to = private.my_membership(p_org), false)
              and private.fnb_holds(p_org, v_task.location_id, ''fnb.prep''))) then');
end;
$p$;

-- For the screens: where the signed-in person may change prep and the 86 board.
create function public.my_kitchen_board_locations(p_org uuid)
returns table (location_id uuid, prep boolean, eighty_six boolean)
language sql stable security invoker set search_path = '' as $$
  select e.location_id,
         (e.organisation_id, e.location_id) in (
           select k.organisation_id, k.location_id from private.rls_department_kind_or_absent_locations('kitchen') k),
         true
  from private.rls_eighty_six_locations() e
  where e.organisation_id = p_org;
$$;
comment on function public.my_kitchen_board_locations(uuid) is
  'Properties where the caller''s departments let them change the 86 board, and whether prep too. Permissions are checked separately.';
revoke all on function public.my_kitchen_board_locations(uuid) from public, anon;
grant execute on function public.my_kitchen_board_locations(uuid) to authenticated, service_role;
