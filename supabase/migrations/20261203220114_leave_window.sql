-- Taventra Hub · The rota's leave window (owner request 03/12/2026)
--
-- A manager records leave for someone in two steps (details, then review and
-- submit). This adds what that window needs:
--   * part-day leave (a start and finish time on one day);
--   * the department the leave's hours are counted against;
--   * recording it as approved (as before) or as pending, to decide later;
--   * a reason when the type asks for one;
--   * what to do with shifts the leave overlaps: keep them, make them open
--     shifts, or delete them, in the same transaction as the leave;
--   * managers can delete (cancel) leave for people they manage, whoever asked
--     for it; the person is told. Cancelled leave stays in the history.

-- Part day and department ------------------------------------------------------------------
alter table public.leave_requests
  add column start_time time,
  add column end_time time,
  add column department_id uuid,
  add constraint leave_requests_part_day_check check (
    (start_time is null and end_time is null)
    or (start_time is not null and end_time is not null and end_time > start_time and starts_on = ends_on)),
  add constraint leave_requests_department_fk foreign key (department_id, organisation_id)
    references public.departments (id, organisation_id) on delete set null (department_id);
comment on column public.leave_requests.start_time is 'Part-day leave: the time it starts (London time). Null for whole days.';
comment on column public.leave_requests.department_id is 'The department the leave''s hours are counted against (optional).';
create index leave_requests_department_idx on public.leave_requests (department_id);

-- Write rules ------------------------------------------------------------------------------
create or replace function private.leave_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mine boolean;
  v_for text := nullif(current_setting('fbhub.leave_for', true), '');
  v_pending boolean := coalesce(nullif(current_setting('fbhub.leave_pending', true), ''), 'false')::boolean;
  v_type public.leave_types;
begin
  if tg_op = 'INSERT' then
    select * into v_type from public.leave_types
      where id = new.leave_type_id and organisation_id = new.organisation_id;
    if v_type.id is null or v_type.archived_at is not null then
      raise exception 'Choose a type of leave.' using errcode = 'P0001';
    end if;
    if v_type.reason_required and coalesce(btrim(new.note), '') = '' then
      raise exception 'Give a reason for this type of leave.' using errcode = 'P0001';
    end if;
    new.kind := case when v_type.uses_allowance then 'annual_leave'
                     when v_type.pay_type = 'unpaid' then 'unpaid' else 'other' end;
    new.decision_note := null;
    if v_for is not null then
      -- Recorded by a manager through public.record_leave(): approved, or pending to decide later.
      new.membership_id := v_for::uuid;
      new.recorded_by := (select auth.uid());
      if v_pending then
        new.status := 'pending';
        new.decided_by := null;
        new.decided_at := null;
      else
        new.status := 'approved';
        new.decided_by := (select auth.uid());
        new.decided_at := now();
      end if;
      return new;
    end if;
    new.membership_id := private.my_membership(new.organisation_id);
    if new.membership_id is null then
      raise exception 'You are not a member of this organisation.' using errcode = '42501';
    end if;
    if not v_type.staff_can_request then
      raise exception 'A manager records this type of absence.' using errcode = 'P0001';
    end if;
    new.recorded_by := null;
    if v_type.needs_approval then
      new.status := 'pending';
      new.decided_by := null;
      new.decided_at := null;
    else
      new.status := 'approved';
      new.decided_by := null;
      new.decided_at := now();
    end if;
    return new;
  end if;
  if new.leave_type_id is distinct from old.leave_type_id or new.hours_per_day is distinct from old.hours_per_day
     or new.start_time is distinct from old.start_time or new.end_time is distinct from old.end_time
     or new.department_id is distinct from old.department_id then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  v_mine := old.membership_id = private.my_membership(old.organisation_id);
  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    if old.status not in ('pending', 'approved') then
      raise exception 'This leave can no longer be cancelled.' using errcode = 'P0001';
    end if;
    if not v_mine or old.recorded_by is not null then
      -- A manager deletes leave for someone they manage (whoever asked for it).
      -- Leave a manager recorded (for example a no-show) can't be withdrawn by the person.
      if v_mine or not private.has_permission(old.organisation_id, 'rota.manage')
         or not private.can_manage_member(old.membership_id, 'rota.manage') then
        raise exception 'Only a manager can delete this leave.' using errcode = 'P0001';
      end if;
    end if;
  elsif new.status in ('approved', 'declined') then
    if v_mine or old.status <> 'pending'
       or not private.has_permission(old.organisation_id, 'rota.manage')
       or not private.can_manage_member(old.membership_id, 'rota.manage') then
      raise exception 'You cannot decide this request.' using errcode = 'P0001';
    end if;
    new.decided_by := (select auth.uid());
    new.decided_at := now();
  else
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function private.leave_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_dates text := to_char(new.starts_on, 'DD/MM/YYYY') ||
    case when new.ends_on <> new.starts_on then ' – ' || to_char(new.ends_on, 'DD/MM/YYYY') else '' end;
  v_name text;
  v_type text;
begin
  select name into v_type from public.leave_types where id = new.leave_type_id;
  if tg_op = 'INSERT' then
    if new.recorded_by is not null then
      select user_id into v_user from public.memberships where id = new.membership_id;
      perform private.notify(new.organisation_id, v_user, 'leave.decided',
        format('%s recorded: %s', coalesce(v_type, 'Leave'), v_dates), '', '/rota/me');
      return new;
    end if;
    if new.status <> 'pending' then
      return new;
    end if;
    select coalesce(p.preferred_name, p.full_name, p.email) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
    for v_user in
      select distinct m.user_id from public.memberships m
      join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'rota.manage'
      where m.organisation_id = new.organisation_id and m.status = 'active' and m.id <> new.membership_id
        and (exists (select 1 from public.role_permissions a where a.role_id = m.role_id and a.permission_key = 'locations.access_all')
             or exists (select 1 from public.employee_assignments mine
                        join public.employee_assignments theirs on theirs.location_id = mine.location_id
                        where mine.membership_id = m.id and theirs.membership_id = new.membership_id))
    loop
      perform private.notify(new.organisation_id, v_user, 'leave.requested',
        format('%s request from %s: %s', coalesce(v_type, 'Leave'), coalesce(v_name, 'a team member'), v_dates),
        '', '/approvals');
    end loop;
  elsif new.status in ('approved', 'declined') and old.status = 'pending' then
    select user_id into v_user from public.memberships where id = new.membership_id;
    perform private.notify(new.organisation_id, v_user, 'leave.decided',
      case when new.status = 'approved' then 'Leave approved: ' else 'Leave not approved: ' end || v_dates,
      coalesce(new.decision_note, ''), '/rota/me');
  elsif new.status = 'cancelled' and old.status <> 'cancelled'
        and new.membership_id is distinct from private.my_membership(new.organisation_id) then
    -- A manager deleted it: tell the person.
    select user_id into v_user from public.memberships where id = new.membership_id;
    perform private.notify(new.organisation_id, v_user, 'leave.decided',
      format('%s deleted by a manager: %s', coalesce(v_type, 'Leave'), v_dates), '', '/rota/me');
  end if;
  return new;
end;
$$;

-- Recording leave --------------------------------------------------------------------------
drop function public.record_leave(uuid, uuid, uuid, date, date, numeric, text);

create function public.record_leave(
  p_org uuid,
  p_membership uuid,
  p_type uuid,
  p_from date,
  p_to date,
  p_hours numeric default null,
  p_note text default null,
  p_start_time time default null,
  p_end_time time default null,
  p_department uuid default null,
  p_pending boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage') then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships where id = p_membership and organisation_id = p_org and status = 'active')
     or not private.can_manage_member(p_membership, 'rota.manage') then
    raise exception 'You cannot record leave for this person.' using errcode = '42501';
  end if;
  if p_membership = private.my_membership(p_org) then
    raise exception 'Ask someone else to record your own leave.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.leave_for', p_membership::text, true);
  perform set_config('fbhub.leave_pending', coalesce(p_pending, false)::text, true);
  insert into public.leave_requests
    (organisation_id, leave_type_id, starts_on, ends_on, hours_per_day, note, start_time, end_time, department_id)
  values (p_org, p_type, p_from, p_to, p_hours, nullif(btrim(coalesce(p_note, '')), ''),
          p_start_time, p_end_time, p_department)
  returning id into v_id;
  perform set_config('fbhub.leave_for', '', true);
  perform set_config('fbhub.leave_pending', '', true);
  return v_id;
end;
$$;
revoke all on function public.record_leave(uuid, uuid, uuid, date, date, numeric, text, time, time, uuid, boolean)
  from public, anon;
grant execute on function public.record_leave(uuid, uuid, uuid, date, date, numeric, text, time, time, uuid, boolean)
  to authenticated;

-- Leave plus what happens to the shifts it overlaps, in one transaction. Runs as the
-- caller, so the shift changes follow the same rules (department, locked weeks,
-- history) as editing the rota.
create or replace function public.record_leave_with_shifts(
  p_org uuid,
  p_membership uuid,
  p_type uuid,
  p_from date,
  p_to date,
  p_hours numeric,
  p_note text,
  p_start_time time,
  p_end_time time,
  p_department uuid,
  p_pending boolean,
  p_overlap text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_tz text;
  v_n int := 0;
begin
  if p_overlap not in ('keep', 'vacate', 'delete') then
    raise exception 'Choose what to do with the shifts.' using errcode = '22023';
  end if;
  v_id := public.record_leave(p_org, p_membership, p_type, p_from, p_to, p_hours, p_note,
                              p_start_time, p_end_time, p_department, p_pending);
  select coalesce(timezone, 'Europe/London') into v_tz from public.organisations where id = p_org;
  if p_overlap <> 'keep' then
    with hit as (
      select s.id from public.shifts s
      where s.organisation_id = p_org and s.membership_id = p_membership
        and (s.starts_at at time zone v_tz)::date between p_from and p_to
        and (p_start_time is null
             or (s.starts_at < ((p_from + p_end_time)::timestamp at time zone v_tz)
                 and s.ends_at > ((p_from + p_start_time)::timestamp at time zone v_tz)))
    ),
    vacated as (
      update public.shifts s set membership_id = null
      where p_overlap = 'vacate' and s.id in (select id from hit)
      returning s.id
    ),
    deleted as (
      delete from public.shifts s
      where p_overlap = 'delete' and s.id in (select id from hit)
      returning s.id
    )
    select (select count(*) from vacated) + (select count(*) from deleted) into v_n;
  end if;
  -- A day off marked on those days is replaced by the leave.
  if p_start_time is null then
    delete from public.rota_days_off
    where organisation_id = p_org and membership_id = p_membership and day between p_from and p_to;
  end if;
  return jsonb_build_object('id', v_id, 'shifts', v_n);
end;
$$;
revoke all on function public.record_leave_with_shifts(uuid, uuid, uuid, date, date, numeric, text, time, time, uuid, boolean, text)
  from public, anon;
grant execute on function public.record_leave_with_shifts(uuid, uuid, uuid, date, date, numeric, text, time, time, uuid, boolean, text)
  to authenticated;
