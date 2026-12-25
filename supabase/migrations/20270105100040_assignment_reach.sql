-- Giving somebody a place of work no longer brings them within reach (security review 25/12/2026).
-- Who a manager may change depends on sharing a place of work (private.can_manage_member). The guard on
-- employee_assignments looked only at the place, so a manager of one property could add a person of
-- another one, or a person without a place of work, to their own property, and then suspend them, change
-- their role or delete them. A new assignment now needs locations.access_all, or a person the caller
-- already reaches. Changing or removing an assignment already needs the caller's own place, so there
-- the person is within reach.
-- Not concerned, because they run as their owner: accept_invitation (the person says yes themselves)
-- and the demo builders. assignment_set_job_position already asks can_manage_member.
-- set_member_departments removed the old rows before it added the new ones, which would put somebody
-- out of reach half-way through a change of department: it now adds first.
-- It also set the home row only after the early return for "no longer works here", so somebody moved to
-- another property was left without one. The step now comes first, for any workplace that remains.
-- Previous versions: 20261204132231_bugfix_assignment_guard, 20261222130000_multi_department.
create or replace function private.employee_assignment_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if tg_op = 'INSERT' and not private.can_manage_member(new.membership_id, 'people.manage') then
    raise exception 'This person does not work at a property or department you manage. Ask someone with access to all properties to add them.'
      using errcode = '42501', hint = 'person_out_of_reach';
  end if;
  return coalesce(new, old);
end;
$function$;

-- A person with places of work but no home row gets one: the property just edited first, then their main
-- department, then the oldest. Runs as its owner, because the workplace that remains can be out of the
-- caller's reach. It only fills a gap and never moves a home.
create function private.ensure_home_row(p_membership uuid, p_location uuid)
returns void
language sql
security definer
set search_path to ''
as $function$
  update public.employee_assignments ea set is_primary = true
  where ea.id = (select x.id from public.employee_assignments x
                 where x.membership_id = p_membership
                 order by (x.location_id = p_location) desc, x.is_main_department desc, x.created_at, x.id
                 limit 1)
    and private.has_permission(ea.organisation_id, 'people.manage')
    and not exists (select 1 from public.employee_assignments y
                    where y.membership_id = p_membership and y.is_primary);
$function$;
revoke all on function private.ensure_home_row(uuid, uuid) from public, anon;
grant execute on function private.ensure_home_row(uuid, uuid) to authenticated;

create or replace function public.set_member_departments(p_membership uuid, p_location uuid, p_departments uuid[], p_primary uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_org uuid;
  v_depts uuid[];
  v_position uuid;
  v_had_main boolean;
  v_new uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'You must be signed in.' using errcode = '42501';
  end if;
  -- Runs as the caller: someone in another business can't see the membership at all.
  select m.organisation_id into v_org from public.memberships m where m.id = p_membership;
  if v_org is null or not private.has_permission(v_org, 'people.manage') then
    raise exception 'You can''t change this person''s departments.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.locations l where l.id = p_location and l.organisation_id = v_org) then
    raise exception 'Choose one of your properties.' using errcode = 'P0001';
  end if;

  if p_departments is not null then
    if cardinality(p_departments) > 50 then
      raise exception 'Choose up to 50 departments.' using errcode = 'P0001';
    end if;
    -- Distinct, in the order given (the first is the main one when none is named).
    select coalesce(array_agg(x.d order by x.ord), '{}') into v_depts
    from (select u.d, min(u.ord) as ord
          from unnest(p_departments) with ordinality as u(d, ord)
          where u.d is not null group by u.d) x;
    -- Each a department at this property; an archived one only while they're still in it.
    if exists (
      select 1 from unnest(v_depts) as x(d)
      where not exists (
        select 1 from public.departments dp
        where dp.id = x.d and dp.organisation_id = v_org and dp.location_id = p_location
          and (dp.archived_at is null or exists (
                select 1 from public.employee_assignments ea
                where ea.membership_id = p_membership and ea.location_id = p_location
                  and ea.department_id = dp.id))))
    then
      raise exception 'Choose departments at that property.' using errcode = 'P0001';
    end if;
    if p_primary is not null and not p_primary = any (v_depts) then
      raise exception 'The main department must be one of the departments chosen.' using errcode = 'P0001';
    end if;
  elsif p_primary is not null then
    raise exception 'The main department must be one of the departments chosen.' using errcode = 'P0001';
  end if;

  -- What they had here before: their job position (a current one) and whether a main department.
  select ea.job_position_id into v_position
  from public.employee_assignments ea
  left join public.job_positions jp on jp.id = ea.job_position_id
  where ea.membership_id = p_membership and ea.location_id = p_location
    and ea.job_position_id is not null and jp.archived_at is null
  order by ea.is_main_department desc, ea.is_primary desc, ea.created_at, ea.id
  limit 1;
  select coalesce(bool_or(ea.is_main_department), false) into v_had_main
  from public.employee_assignments ea
  where ea.membership_id = p_membership and ea.location_id = p_location;

  -- Add what is missing.
  for v_new in
    insert into public.employee_assignments (organisation_id, membership_id, location_id, department_id)
    select v_org, p_membership, p_location, x.d
    from (select null::uuid as d where cardinality(v_depts) = 0
          union all select u.d from unnest(v_depts) as u(d)) x
    where not exists (
      select 1 from public.employee_assignments ea
      where ea.membership_id = p_membership and ea.location_id = p_location
        and ea.department_id is not distinct from x.d)
    returning id
  loop
    if v_position is not null then
      perform public.assignment_set_job_position(v_new, v_position);
    end if;
  end loop;

  -- Remove what is no longer wanted (the guard trigger checks each row). After adding, so that
  -- somebody who changes department stays within the caller's reach.
  delete from public.employee_assignments ea
  where ea.membership_id = p_membership and ea.location_id = p_location
    and (p_departments is null
         or (cardinality(v_depts) = 0 and ea.department_id is not null)
         or (cardinality(v_depts) > 0 and (ea.department_id is null or not ea.department_id = any (v_depts))));
  if p_departments is null then
    perform private.ensure_home_row(p_membership, p_location);
    return;
  end if;

  -- The main department at this property (two steps: the unique index is checked per row).
  if p_primary is null and v_had_main and cardinality(v_depts) > 0 and not exists (
       select 1 from public.employee_assignments ea
       where ea.membership_id = p_membership and ea.location_id = p_location and ea.is_main_department) then
    p_primary := v_depts[1];
  end if;
  if p_primary is not null then
    update public.employee_assignments ea set is_main_department = false
    where ea.membership_id = p_membership and ea.location_id = p_location
      and ea.is_main_department and ea.department_id is distinct from p_primary;
    update public.employee_assignments ea set is_main_department = true
    where ea.membership_id = p_membership and ea.location_id = p_location
      and ea.department_id = p_primary and not ea.is_main_department;
  end if;

  -- Home row: only when the person has none anywhere (first assignment, or the home row was the
  -- one just removed here). Never moved from another property.
  perform private.ensure_home_row(p_membership, p_location);
end;
$function$;
