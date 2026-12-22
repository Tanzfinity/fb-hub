-- Taventra Hub · A person can work in one, two or more departments (owner request, 21/12/2026).
--
-- employee_assignments already holds one row per person, property and department
-- (unique nulls not distinct (membership_id, location_id, department_id)), and every
-- department rule (private.can_access_department, rls_department_assignments,
-- rls_manageable_members / rls_viewable_members, can_view_member, can_change_assignment)
-- already looks at all of a person's rows. Only the ways in were limited to one department
-- per property. This migration adds:
--   1. set_member_departments(): replaces the departments someone works in at one property
--      in one step, as the caller, so the assignment policies and the guard trigger
--      (employee_assignment_guard) apply to every row it adds, removes or changes;
--   2. invitations.additional_department_ids: an invitation can carry more than one
--      department (department_id stays the main one), checked like department_id;
--   3. create_invitation() takes the departments; accept_invitation() adds each one.
-- is_primary marks the main department at a property (rota and reports put it first).
-- Tests: supabase/tests/multi_department_test.sql.

-- 1. Departments at one property --------------------------------------------------------------
-- p_departments: null = not working at the property; '{}' = the whole property (no department);
-- otherwise exactly these departments. p_primary: the main one (must be in p_departments);
-- null keeps the current main department, or moves it to the first one chosen when the main
-- department was taken away. Rows that stay are left untouched (their job position too); new
-- rows get the job position the person already held at the property.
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
  v_had_primary boolean;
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
  order by ea.is_primary desc, ea.created_at, ea.id
  limit 1;
  select coalesce(bool_or(ea.is_primary), false) into v_had_primary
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

  -- The main department at this property.
  if p_primary is null and v_had_primary and cardinality(v_depts) > 0 and not exists (
       select 1 from public.employee_assignments ea
       where ea.membership_id = p_membership and ea.location_id = p_location and ea.is_primary) then
    p_primary := v_depts[1];
  end if;
  if p_primary is not null then
    update public.employee_assignments ea set is_primary = (ea.department_id = p_primary)
    where ea.membership_id = p_membership and ea.location_id = p_location
      and ea.is_primary is distinct from (ea.department_id = p_primary);
  elsif v_had_primary and cardinality(v_depts) = 0 then
    update public.employee_assignments ea set is_primary = true
    where ea.membership_id = p_membership and ea.location_id = p_location
      and ea.department_id is null and not ea.is_primary;
  end if;
end;
$$;
comment on function public.set_member_departments(uuid, uuid, uuid[], uuid) is
  'Replaces the departments a person works in at one property (null = not there, {} = whole property). Runs as the caller; assignment policies and the guard trigger apply.';
revoke all on function public.set_member_departments(uuid, uuid, uuid[], uuid) from public, anon;
grant execute on function public.set_member_departments(uuid, uuid, uuid[], uuid) to authenticated;

-- 2. Invitations with more than one department ------------------------------------------------
alter table public.invitations
  add column additional_department_ids uuid[] not null default '{}'
    check (cardinality(additional_department_ids) <= 50 and array_position(additional_department_ids, null) is null);
comment on column public.invitations.additional_department_ids is
  'More departments at location_id besides department_id (the main one), added on acceptance.';
grant select (additional_department_ids) on public.invitations to authenticated;
grant insert (additional_department_ids) on public.invitations to authenticated;

-- Body from 20261218120000, plus the additional departments.
create or replace function private.invitation_details_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_dept uuid;
begin
  if cardinality(new.additional_department_ids) > 0 then
    if new.department_id is null then
      raise exception 'Choose the main department first.' using errcode = 'P0001';
    end if;
    if (select count(distinct x) from unnest(new.department_id || new.additional_department_ids) x)
       <> 1 + cardinality(new.additional_department_ids) then
      raise exception 'Each department can be chosen once.' using errcode = 'P0001';
    end if;
  end if;
  foreach v_dept in array (case when new.department_id is null then '{}'::uuid[]
                                else new.department_id || new.additional_department_ids end) loop
    if new.location_id is null or not exists (
      select 1 from public.departments d
      where d.id = v_dept and d.organisation_id = new.organisation_id
        and d.location_id = new.location_id and d.archived_at is null) then
      raise exception 'Choose a current department at the chosen property.' using errcode = 'P0001';
    end if;
    if not private.can_access_department(new.organisation_id, new.location_id, v_dept) then
      raise exception 'You can''t invite people into that department.' using errcode = '42501';
    end if;
  end loop;
  if new.job_position_id is not null and new.location_id is null then
    raise exception 'Choose a property for the job position.' using errcode = 'P0001';
  end if;
  if new.job_position_id is not null and not exists (
    select 1 from public.job_positions p
    where p.id = new.job_position_id and p.organisation_id = new.organisation_id and p.archived_at is null) then
    raise exception 'Choose a current job position.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.invitation_details_check() from public, anon, authenticated;

-- 3. Creating an invitation takes the departments (the first is the main one) -----------------
-- Replaces the five-argument version; calls without p_departments work as before.
drop function public.create_invitation(uuid, text, uuid, uuid, text);
create function public.create_invitation(
  p_org uuid, p_email text, p_role uuid, p_location uuid, p_token_hash text,
  p_departments uuid[] default null
) returns uuid
language plpgsql
set search_path = ''
as $$
declare v_id uuid;
begin
  if cardinality(p_departments) > 50 then
    raise exception 'Choose up to 50 departments.' using errcode = 'P0001';
  end if;
  -- Runs as the caller: the invitations policies and triggers apply to both steps.
  update public.invitations set revoked_at = now()
  where organisation_id = p_org and email = p_email::extensions.citext
    and accepted_at is null and revoked_at is null;
  insert into public.invitations
    (organisation_id, email, role_id, location_id, token_hash, department_id, additional_department_ids)
  values (p_org, p_email, p_role, p_location, p_token_hash,
          p_departments[1], coalesce(p_departments[2:], '{}'))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_invitation(uuid, text, uuid, uuid, text, uuid[]) from public, anon;
grant execute on function public.create_invitation(uuid, text, uuid, uuid, text, uuid[]) to authenticated;

-- 4. Accepting adds every department (body from 20261218120000, plus step "additional") ------
create or replace function public.accept_invitation(p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_inv public.invitations;
  v_existing public.memberships;
  v_membership uuid;
  v_slug text;
begin
  if v_user is null then
    raise exception 'You must be signed in to accept an invitation.' using errcode = '28000';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{32,128}$' then
    raise exception 'This invitation link is invalid.' using errcode = '22023';
  end if;

  select * into v_inv from public.invitations
  where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  for update;

  if not found or v_inv.revoked_at is not null then
    raise exception 'This invitation link is invalid or has been withdrawn.' using errcode = '22023';
  end if;
  if v_inv.accepted_at is not null then
    raise exception 'This invitation has already been used.' using errcode = '22023';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'This invitation has expired. Ask your manager for a new link.' using errcode = '22023';
  end if;

  select u.email into v_email from auth.users u
  where u.id = v_user and u.email_confirmed_at is not null;
  if v_email is null or lower(v_email) <> lower(v_inv.email::text) then
    raise exception 'This invitation was sent to a different email address.' using errcode = '42501';
  end if;

  select slug into v_slug from public.organisations
  where id = v_inv.organisation_id and archived_at is null;
  if v_slug is null then
    raise exception 'This organisation is no longer available.' using errcode = '22023';
  end if;

  select * into v_existing from public.memberships
  where organisation_id = v_inv.organisation_id and user_id = v_user
  for update;

  if found then
    if v_existing.deleted_at is not null then
      -- Re-joining after being deleted: same membership (records stay linked), new role.
      -- Dates are left as they are (a manager changes them with set_member_dates).
      update public.memberships
      set status = 'active', deleted_at = null, role_id = v_inv.role_id, joined_at = now()
      where id = v_existing.id;
      update public.deleted_members set restored_at = now()
      where membership_id = v_existing.id and restored_at is null;
    elsif v_existing.status <> 'active' then
      raise exception 'Your access to this organisation is suspended.' using errcode = '42501';
    end if;
    v_membership := v_existing.id;
  else
    insert into public.profiles (id) values (v_user) on conflict (id) do nothing;
    insert into public.memberships (organisation_id, user_id, role_id, starts_on)
    values (v_inv.organisation_id, v_user, v_inv.role_id,
            coalesce(v_inv.starts_on, (now() at time zone 'Europe/London')::date))
    returning id into v_membership;
  end if;

  if v_inv.full_name is not null then
    update public.profiles set full_name = v_inv.full_name
    where id = v_user and (full_name is null or btrim(full_name) = '');
  end if;

  if v_inv.location_id is not null then
    insert into public.employee_assignments
      (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary)
    values (v_inv.organisation_id, v_membership, v_inv.location_id, v_inv.department_id, v_inv.job_position_id, true)
    on conflict do nothing;
    -- additional: the other departments (still current and at that property).
    if v_inv.department_id is not null then
      insert into public.employee_assignments
        (organisation_id, membership_id, location_id, department_id, job_position_id, is_primary)
      select v_inv.organisation_id, v_membership, v_inv.location_id, d.id, v_inv.job_position_id, false
      from public.departments d
      where d.id = any (v_inv.additional_department_ids)
        and d.organisation_id = v_inv.organisation_id and d.location_id = v_inv.location_id
        and d.archived_at is null
      on conflict do nothing;
    end if;
  end if;

  update public.invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;

  return v_slug;
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
