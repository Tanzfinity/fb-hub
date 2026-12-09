-- Leave requests v3 (owner decision 09/12/2026): leave a manager records runs the same overlap
-- check as a staff request.
-- * private.leave_before_write(): the manager path (public.record_leave, and through it
--   public.record_leave_with_shifts, the rota leave window) now refuses leave that overlaps the
--   person's pending, clarification-requested or approved leave, exactly as the staff path does
--   (part days side by side are fine when their times do not overlap), under the same
--   per-person advisory lock. Nothing else blocks, as for staff.
-- * public.leave_record_warnings(org, membership, from, to, start, end): what a manager should
--   see before recording, never a block: whether the person already has leave there (the
--   block above), the person's open or approved unavailability on those dates and times, and
--   how many colleagues in the same department already have open or approved leave
--   (coverage, as on the review page). Rota managers who can manage the person only, never
--   for themselves. The app asks the manager to confirm explicitly when there is a warning.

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
  v_fn boolean := coalesce(current_setting('fbhub.request_fn', true), '') = 'on';
  v_type public.leave_types;
  v_manager boolean;
  v_keep constant text[] := array['status', 'decision_note', 'internal_note', 'decided_by', 'decided_at'];
  v_refs constant text[] := array['decided_by', 'recorded_by', 'department_id'];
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
    new.internal_note := null;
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
      -- The same overlap check as a staff request, serialised per person the same way.
      perform pg_advisory_xact_lock(hashtextextended('leave_request:' || new.membership_id::text, 0));
      if private.leave_overlaps(new.organisation_id, new.membership_id, new.starts_on, new.ends_on,
                                new.start_time, new.end_time, null) then
        raise exception 'This person already has leave booked or requested on these dates. Decide or cancel that first.'
          using errcode = 'P0001';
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
    if new.starts_on is null or new.ends_on is null or new.ends_on < new.starts_on then
      raise exception 'Check the dates.' using errcode = 'P0001';
    end if;
    if new.starts_on < private.org_today(new.organisation_id) then
      raise exception 'Leave cannot start in the past; ask a manager to record it.' using errcode = 'P0001';
    end if;
    if new.ends_on - new.starts_on > 60 then
      raise exception 'Ask for up to 61 days at a time.' using errcode = 'P0001';
    end if;
    -- One person's requests are checked one at a time (held until the transaction ends).
    perform pg_advisory_xact_lock(hashtextextended('leave_request:' || new.membership_id::text, 0));
    if private.leave_overlaps(new.organisation_id, new.membership_id, new.starts_on, new.ends_on,
                              new.start_time, new.end_time, null) then
      raise exception 'You already have leave booked or requested on these dates.' using errcode = 'P0001';
    end if;
    new.recorded_by := null;
    -- Paid hours come from the request, never from the requester: the length of a part day,
    -- otherwise null so the person's normal leave day applies (private.paid_leave_days).
    new.hours_per_day := case when new.start_time is not null
      then round(extract(epoch from (new.end_time - new.start_time)) / 3600.0, 2) end;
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

  -- UPDATE. Foreign-key actions only clear references (a deleted user or department).
  if new.status = old.status
     and to_jsonb(new) - v_refs = to_jsonb(old) - v_refs
     and (new.decided_by is null or new.decided_by = old.decided_by)
     and (new.recorded_by is null or new.recorded_by = old.recorded_by)
     and (new.department_id is null or new.department_id = old.department_id) then
    return new;
  end if;
  if not v_fn then
    raise exception 'Change requests through the request functions.' using errcode = '42501';
  end if;
  if to_jsonb(new) - v_keep is distinct from to_jsonb(old) - v_keep then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  v_mine := old.membership_id = private.my_membership(old.organisation_id);
  v_manager := not v_mine
    and private.has_permission(old.organisation_id, 'rota.manage')
    and private.can_manage_member(old.membership_id, 'rota.manage');
  if new.decision_note is distinct from old.decision_note
     and not (v_manager and new.status in ('approved', 'declined')) then
    raise exception 'Only a manager deciding the request writes its note.' using errcode = 'P0001';
  end if;
  if new.internal_note is distinct from old.internal_note
     and not (v_manager and new.status in ('approved', 'declined', 'clarification_requested')) then
    raise exception 'Only a manager writes an internal note.' using errcode = 'P0001';
  end if;
  if new.decided_by is distinct from old.decided_by or new.decided_at is distinct from old.decided_at then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;

  if new.status = 'cancelled' then
    if old.status not in ('pending', 'approved', 'clarification_requested') then
      raise exception 'This leave can no longer be cancelled.' using errcode = 'P0001';
    end if;
    if not v_manager then
      -- The person cancels only approved leave they asked for, before it starts.
      if not v_mine or old.recorded_by is not null then
        raise exception 'Only a manager can delete this leave.' using errcode = 'P0001';
      end if;
      if old.status <> 'approved' then
        raise exception 'Withdraw a request that has not been decided.' using errcode = 'P0001';
      end if;
      if old.starts_on <= private.org_today(old.organisation_id) then
        raise exception 'This leave has started; ask a manager to change it.' using errcode = 'P0001';
      end if;
    end if;
  elsif new.status = 'withdrawn' then
    if not v_mine or old.recorded_by is not null
       or old.status not in ('pending', 'clarification_requested') then
      raise exception 'Only the person who asked can withdraw a request before it is decided.' using errcode = 'P0001';
    end if;
  elsif new.status = 'clarification_requested' then
    if not v_manager or old.status <> 'pending' then
      raise exception 'You cannot ask about this request.' using errcode = 'P0001';
    end if;
  elsif new.status = 'pending' then
    if not v_mine or old.status <> 'clarification_requested' then
      raise exception 'That change is not allowed.' using errcode = 'P0001';
    end if;
  elsif new.status in ('approved', 'declined') then
    if not v_manager or old.status not in ('pending', 'clarification_requested') then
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
revoke all on function private.leave_before_write() from public;

create or replace function public.leave_record_warnings(
  p_org uuid, p_membership uuid, p_from date, p_to date,
  p_start_time time default null, p_end_time time default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_leave boolean;
  v_unavailability jsonb;
  v_team int;
begin
  if not private.module_member(p_org, 'rota') or not private.has_permission(p_org, 'rota.manage')
     or not exists (select 1 from public.memberships m where m.id = p_membership and m.organisation_id = p_org)
     or not private.can_manage_member(p_membership, 'rota.manage')
     or p_membership = private.my_membership(p_org) then
    raise exception 'You cannot record leave for this person.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Check the dates.' using errcode = 'P0001';
  end if;
  if (p_start_time is null) <> (p_end_time is null) or p_end_time <= p_start_time then
    raise exception 'Check the times.' using errcode = 'P0001';
  end if;

  v_leave := private.leave_overlaps(p_org, p_membership, p_from, p_to, p_start_time, p_end_time, null);

  select coalesce(jsonb_agg(jsonb_build_object(
           'weekday', a.weekday, 'starts_on', a.starts_on, 'ends_on', a.ends_on,
           'start_time', to_char(a.start_time, 'HH24:MI'), 'end_time', to_char(a.end_time, 'HH24:MI'),
           'status', a.status, 'note', a.note)
         order by a.weekday nulls first, a.starts_on, a.start_time), '[]'::jsonb)
    into v_unavailability
  from public.availability a
  where a.organisation_id = p_org and a.membership_id = p_membership
    and a.status in ('pending', 'clarification_requested', 'approved')
    and (a.start_time is null or p_start_time is null
         or (a.start_time < p_end_time and p_start_time < a.end_time))
    and exists (
      select 1 from generate_series(p_from, p_to, interval '1 day') g(day)
      where (a.weekday is null and g.day::date between a.starts_on and a.ends_on)
         or (a.weekday = extract(isodow from g.day)::int
             and (a.starts_on is null or g.day::date >= a.starts_on)
             and (a.ends_on is null or g.day::date <= a.ends_on)));

  select count(distinct l.membership_id) into v_team
  from public.leave_requests l
  where l.organisation_id = p_org and l.membership_id <> p_membership
    and l.status in ('pending', 'clarification_requested', 'approved')
    and l.starts_on <= p_to and l.ends_on >= p_from
    and exists (
      select 1 from public.employee_assignments mine
      join public.employee_assignments theirs on theirs.department_id = mine.department_id
      where mine.membership_id = p_membership and mine.department_id is not null
        and theirs.membership_id = l.membership_id);

  return jsonb_build_object('leave', v_leave, 'unavailability', v_unavailability, 'team_off', v_team);
end;
$$;
revoke all on function public.leave_record_warnings(uuid, uuid, date, date, time, time) from public, anon;
grant execute on function public.leave_record_warnings(uuid, uuid, date, date, time, time) to authenticated;
