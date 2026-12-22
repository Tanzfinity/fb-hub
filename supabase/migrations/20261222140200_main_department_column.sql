-- Taventra Hub · Main department per property is its own column (review fix, 21/12/2026)
--
-- 20261222130000 used employee_assignments.is_primary for "main department at this property" and
-- set it at every property. But is_primary is the person's home row: sickness cost, performance
-- summary and new starters pick the home property with
-- `order by ea.is_primary desc, ea.created_at, ea.id limit 1`, so a second is_primary row could
-- move their figures to another property. Ruling: is_primary keeps its person-level meaning (home);
-- the main department at a property is is_main_department (at most one per person and property,
-- only on a department row). set_member_departments writes is_main_department and never changes
-- is_primary, except to give someone their first home row when they have none anywhere.

alter table public.employee_assignments
  add column is_main_department boolean not null default false,
  add constraint employee_assignments_main_needs_department
    check (not is_main_department or department_id is not null);
comment on column public.employee_assignments.is_main_department is
  'The person''s main department at this property (rota and people lists put it first). At most one per membership and property. Not the home property: that is is_primary.';
create unique index employee_assignments_one_main_department_idx
  on public.employee_assignments (membership_id, location_id) where is_main_department;

-- Backfill: where a person has an is_primary department row at a property, that row is the main
-- department there (one per property; before 20261222130000 nothing else set it).
update public.employee_assignments ea set is_main_department = true
from (select distinct on (membership_id, location_id) id
      from public.employee_assignments
      where is_primary and department_id is not null
      order by membership_id, location_id, created_at, id) x
where ea.id = x.id;

grant select (is_main_department), insert (is_main_department), update (is_main_department)
  on public.employee_assignments to authenticated;

-- Same function as 20261222130000; the main department is is_main_department and is_primary is
-- only set when the person has no home row anywhere.
create or replace function public.set_member_departments(
  p_membership uuid, p_location uuid, p_departments uuid[], p_primary uuid default null)
returns void
language plpgsql
set search_path = ''
as $$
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

  -- Remove what is no longer wanted (the guard trigger checks each row).
  delete from public.employee_assignments ea
  where ea.membership_id = p_membership and ea.location_id = p_location
    and (p_departments is null
         or (cardinality(v_depts) = 0 and ea.department_id is not null)
         or (cardinality(v_depts) > 0 and (ea.department_id is null or not ea.department_id = any (v_depts))));
  if p_departments is null then
    return;
  end if;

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
  if not exists (select 1 from public.employee_assignments ea
                 where ea.membership_id = p_membership and ea.is_primary) then
    update public.employee_assignments ea set is_primary = true
    where ea.id = (select x.id from public.employee_assignments x
                   where x.membership_id = p_membership and x.location_id = p_location
                   order by x.is_main_department desc, x.created_at, x.id
                   limit 1);
  end if;
end;
$$;
comment on function public.set_member_departments(uuid, uuid, uuid[], uuid) is
  'Replaces the departments a person works in at one property (null = not there, {} = whole property) and its main department (is_main_department). Never moves the home row (is_primary). Runs as the caller; assignment policies and the guard trigger apply.';
revoke all on function public.set_member_departments(uuid, uuid, uuid[], uuid) from public, anon;
grant execute on function public.set_member_departments(uuid, uuid, uuid[], uuid) to authenticated;
