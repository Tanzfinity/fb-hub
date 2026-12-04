-- Bug fix (security): people managers could change their own property access.
--
-- The insert/update/delete policies on employee_assignments only required
-- people.manage. The General Manager and Manager roles hold people.manage but
-- not locations.access_all, so they could assign themselves (or anyone) to
-- another property, clear their own department, or change the assignments of
-- more senior people, and every location/department-scoped rule then followed.
--
-- A trigger now checks each change made by a signed-in user (not changes made
-- inside our own SECURITY DEFINER functions, such as accepting an invitation,
-- creating an organisation or cascades):
--   * without locations.access_all: only at properties you are assigned to,
--     never your own assignments, and within your own department unless you
--     hold departments.access_all;
--   * always: only for people whose role you fully hold (no editing seniors).

create or replace function private.can_change_assignment(
  p_org uuid, p_membership uuid, p_location uuid, p_department uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(p_org, 'people.manage')
    and private.holds_all_role_permissions(
          (select m.role_id from public.memberships m
           where m.id = p_membership and m.organisation_id = p_org))
    and (
      private.has_permission(p_org, 'locations.access_all')
      or (
        not exists (select 1 from public.memberships me
                    where me.id = p_membership and me.user_id = (select auth.uid()))
        and exists (
          select 1
          from public.employee_assignments mine
          join public.memberships me on me.id = mine.membership_id
          where me.user_id = (select auth.uid()) and me.status = 'active'
            and me.organisation_id = p_org
            and mine.location_id = p_location
            and (mine.department_id is null
                 or mine.department_id is not distinct from p_department
                 or private.has_permission(p_org, 'departments.access_all'))
        )
      )
    );
$$;

revoke all on function private.can_change_assignment(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function private.can_change_assignment(uuid, uuid, uuid, uuid) to authenticated;

-- SECURITY INVOKER on purpose: current_user tells a direct change by a signed-in
-- user (authenticated) apart from one made by our own definer functions.
create or replace function private.employee_assignment_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE')
     and not private.can_change_assignment(old.organisation_id, old.membership_id, old.location_id, old.department_id) then
    raise exception 'You can''t change this person''s access here.' using errcode = '42501';
  end if;
  if tg_op in ('INSERT', 'UPDATE')
     and not private.can_change_assignment(new.organisation_id, new.membership_id, new.location_id, new.department_id) then
    raise exception 'You can''t give access to that property or department.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

revoke all on function private.employee_assignment_guard() from public, anon;
grant execute on function private.employee_assignment_guard() to authenticated;

create trigger employee_assignments_guard
  before insert or update or delete on public.employee_assignments
  for each row execute function private.employee_assignment_guard();
