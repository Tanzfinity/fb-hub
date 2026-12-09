-- Holiday and unavailability requests v2 (stream L), 4/6: leave request rules, history and
-- notifications (replaces private.leave_before_write / private.leave_after_write).
-- * A staff request may not overlap the same person's pending, clarification-requested or
--   approved leave (part days on the same date may sit side by side when their times do not
--   overlap). Leave a manager records is unchanged (record_leave).
-- * The new statuses are reached only through the request functions (they set
--   fbhub.request_fn): withdrawn (the person, before a decision), clarification_requested (a
--   manager who can manage the person, never their own) and back to pending (the person
--   answering). Decisions may also be taken on a request waiting for an answer.
-- * Every change is appended to leave_request_events; internal notes are logged as internal
--   events and never go into the requester's notifications.
-- * Notifications: the person gets a confirmation on submission and withdrawal, a question,
--   and the decision; the managers from private.leave_request_managers get new requests,
--   answers, withdrawals and cancellations.

create or replace function private.leave_overlaps(
  p_org uuid, p_membership uuid, p_from date, p_to date, p_start time, p_end time, p_except uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.leave_requests l
    where l.organisation_id = p_org and l.membership_id = p_membership
      and l.id is distinct from p_except
      and l.status in ('pending', 'clarification_requested', 'approved')
      and l.starts_on <= p_to and l.ends_on >= p_from
      and (l.start_time is null or p_start is null or (l.start_time < p_end and p_start < l.end_time))
  );
$$;
revoke all on function private.leave_overlaps(uuid, uuid, date, date, time, time, uuid) from public, anon, authenticated;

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
      return new;
    end if;
    new.membership_id := private.my_membership(new.organisation_id);
    if new.membership_id is null then
      raise exception 'You are not a member of this organisation.' using errcode = '42501';
    end if;
    if not v_type.staff_can_request then
      raise exception 'A manager records this type of absence.' using errcode = 'P0001';
    end if;
    if private.leave_overlaps(new.organisation_id, new.membership_id, new.starts_on, new.ends_on,
                              new.start_time, new.end_time, null) then
      raise exception 'You already have leave booked or requested on these dates.' using errcode = 'P0001';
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
     or new.department_id is distinct from old.department_id
     or (new.internal_note is distinct from old.internal_note and not v_fn) then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  v_mine := old.membership_id = private.my_membership(old.organisation_id);
  v_manager := not v_mine
    and private.has_permission(old.organisation_id, 'rota.manage')
    and private.can_manage_member(old.membership_id, 'rota.manage');
  if new.status = old.status then
    raise exception 'Nothing to change.' using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' then
    if old.status not in ('pending', 'approved', 'clarification_requested') then
      raise exception 'This leave can no longer be cancelled.' using errcode = 'P0001';
    end if;
    if not v_mine or old.recorded_by is not null then
      -- A manager deletes leave for someone they manage (whoever asked for it).
      -- Leave a manager recorded (for example a no-show) can't be withdrawn by the person.
      if not v_manager then
        raise exception 'Only a manager can delete this leave.' using errcode = 'P0001';
      end if;
    end if;
  elsif new.status = 'withdrawn' then
    if not v_fn or not v_mine or old.recorded_by is not null
       or old.status not in ('pending', 'clarification_requested') then
      raise exception 'Only the person who asked can withdraw a request before it is decided.' using errcode = 'P0001';
    end if;
  elsif new.status = 'clarification_requested' then
    if not v_fn or not v_manager or old.status <> 'pending' then
      raise exception 'You cannot ask about this request.' using errcode = 'P0001';
    end if;
  elsif new.status = 'pending' then
    if not v_fn or not v_mine or old.status <> 'clarification_requested' then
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
  v_actor uuid := private.my_membership(new.organisation_id);
  v_note text := nullif(btrim(coalesce(current_setting('fbhub.request_note', true), '')), '');
  v_internal text := nullif(btrim(coalesce(current_setting('fbhub.request_internal', true), '')), '');
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select name into v_type from public.leave_types where id = new.leave_type_id;
  select user_id into v_user from public.memberships where id = new.membership_id;
  select coalesce(p.preferred_name, p.full_name, p.email) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
  v_name := coalesce(v_name, 'A team member');

  if tg_op = 'INSERT' then
    if new.recorded_by is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'recorded', v_actor);
      perform private.notify(new.organisation_id, v_user, 'leave.decided',
        format('%s recorded: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests');
      return new;
    end if;
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'submitted',
                                      new.membership_id);
    if new.status = 'approved' then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'auto_approved', null);
      perform private.notify(new.organisation_id, v_user, 'leave.submitted',
        format('%s booked: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests', true);
      return new;
    end if;
    perform private.notify(new.organisation_id, v_user, 'leave.submitted',
      format('%s request sent: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.requested',
      format('%s request from %s: %s', coalesce(v_type, 'Leave'), v_name, v_dates), '', '/approvals/requests');
    return new;
  end if;

  if new.status in ('approved', 'declined') then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, new.status,
                                      v_actor, new.decision_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'internal_note',
                                        v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'leave.decided',
      case when new.status = 'approved' then 'Leave approved: ' else 'Leave not approved: ' end || v_dates,
      coalesce(new.decision_note, ''), '/requests');
  elsif new.status = 'clarification_requested' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id,
                                      'clarification_requested', v_actor, v_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'internal_note',
                                        v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'leave.clarification',
      format('Question about your %s request: %s', lower(coalesce(v_type, 'leave')), v_dates),
      coalesce(v_note, ''), '/requests');
  elsif new.status = 'pending' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id,
                                      'clarification_answered', v_actor, v_note);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.changed',
      format('%s answered your question: %s', v_name, v_dates), coalesce(v_note, ''), '/approvals/requests');
  elsif new.status = 'withdrawn' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'withdrawn', v_actor);
    perform private.notify(new.organisation_id, v_user, 'leave.withdrawn',
      format('%s request withdrawn: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.withdrawn',
      format('%s withdrew a %s request: %s', v_name, lower(coalesce(v_type, 'leave')), v_dates), '', '/approvals/requests');
  elsif new.status = 'cancelled' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'cancelled', v_actor);
    if v_actor is not distinct from new.membership_id then
      perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.withdrawn',
        case when old.status = 'approved'
             then format('%s cancelled approved %s: %s', v_name, lower(coalesce(v_type, 'leave')), v_dates)
             else format('%s withdrew a %s request: %s', v_name, lower(coalesce(v_type, 'leave')), v_dates) end,
        '', '/approvals/requests');
    else
      -- A manager deleted it: tell the person.
      perform private.notify(new.organisation_id, v_user, 'leave.decided',
        format('%s deleted by a manager: %s', coalesce(v_type, 'Leave'), v_dates), '', '/requests');
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.leave_before_write() from public;
revoke all on function private.leave_after_write() from public;
