-- Leave by contract type (stream C), 4/7: "I'm off sick today" and the return date.
-- The owner decided on 03/12/2026 to record THAT someone is off sick, never why, and no fit
-- notes. This is still health data under UK GDPR (COMPLIANCE_CHECKLIST §17).
-- * public.report_sick(org): the person, today only (organisation time zone), no reason and no
--   note. Creates a pending leave request of the `sick` type through the normal staff insert,
--   so the existing trigger logs it and tells the person's managers (private.notify via
--   private.leave_request_tell_managers). Refused when they already have leave that day.
-- * public.set_sick_return(id, back_on): the person, or a rota manager who can manage them
--   (never their own), adds the day they are back; the record ends the day before. Only a sick
--   record that is waiting or confirmed; never overlapping other leave.
-- * A manager confirms with decide_request or records sickness with record_leave, as before.
--
-- private.leave_before_write is recreated from its latest version (20261210101000, which adds
-- the leave v3 overlap check on recorded leave) with three
-- small additions marked "Stream C": the sick report may use the manager-recorded sick type, it
-- is always pending, and set_sick_return may change ends_on only. Nothing else changes.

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
  -- Stream C (20261210500300): set only by public.report_sick / public.set_sick_return.
  v_sick boolean := coalesce(current_setting('fbhub.sick_report', true), '') = 'on';
  v_sick_return boolean := coalesce(current_setting('fbhub.sick_return', true), '') = 'on';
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
    -- Stream C: "I'm off sick today" (report_sick) may use the manager-recorded sick type.
    if not v_type.staff_can_request and not (v_sick and v_type.system_key = 'sick') then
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
    -- Stream C: a sick report waits for a manager to confirm it.
    if v_type.needs_approval or v_sick then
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
  -- Stream C: public.set_sick_return (which checks the caller) changes only the end date of
  -- an open or approved sick-type record.
  if v_sick_return then
    if to_jsonb(new) - 'ends_on'::text <> to_jsonb(old) - 'ends_on'::text
       or old.status not in ('pending', 'approved')
       or not exists (select 1 from public.leave_types t where t.id = old.leave_type_id and t.system_key = 'sick')
       or new.ends_on < old.starts_on then
      raise exception 'That change is not allowed.' using errcode = 'P0001';
    end if;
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

create or replace function public.report_sick(p_org uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type uuid;
  v_today date;
  v_id uuid;
begin
  if not private.module_member(p_org, 'rota') or private.my_membership(p_org) is null then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  select t.id into v_type from public.leave_types t
    where t.organisation_id = p_org and t.system_key = 'sick' and t.archived_at is null;
  if v_type is null then
    raise exception 'Ask your manager to record your absence.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(p_org);
  perform set_config('fbhub.leave_for', '', true);
  perform set_config('fbhub.leave_pending', '', true);
  perform set_config('fbhub.sick_report', 'on', true);
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on)
  values (p_org, v_type, v_today, v_today)
  returning id into v_id;
  perform set_config('fbhub.sick_report', '', true);
  return v_id;
end;
$$;
revoke all on function public.report_sick(uuid) from public, anon;
grant execute on function public.report_sick(uuid) to authenticated;

create or replace function public.set_sick_return(p_id uuid, p_back_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.leave_requests;
  v_mine boolean;
  v_name text;
  v_user uuid;
begin
  select * into r from public.leave_requests where id = p_id;
  if r.id is null or not private.module_member(r.organisation_id, 'rota') then
    raise exception 'You cannot change this record.' using errcode = '42501';
  end if;
  v_mine := r.membership_id = private.my_membership(r.organisation_id);
  if not v_mine and not coalesce(private.request_manager_ok(r.organisation_id, r.membership_id), false) then
    raise exception 'You cannot change this record.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.leave_types t where t.id = r.leave_type_id and t.system_key = 'sick')
     or r.status not in ('pending', 'approved') then
    raise exception 'Only an open sickness record takes a return date.' using errcode = 'P0001';
  end if;
  if p_back_on is null or p_back_on <= r.starts_on then
    raise exception 'The return date must be after the first day off.' using errcode = 'P0001';
  end if;
  if p_back_on - r.starts_on > 183 then
    raise exception 'Choose a return date within six months.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave_request:' || r.membership_id::text, 0));
  if private.leave_overlaps(r.organisation_id, r.membership_id, r.starts_on, p_back_on - 1, null, null, r.id) then
    raise exception 'That overlaps other leave; ask a manager to change it.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.sick_return', 'on', true);
  update public.leave_requests set ends_on = p_back_on - 1 where id = r.id;
  perform set_config('fbhub.sick_return', '', true);
  if v_mine then
    select coalesce(p.preferred_name, p.full_name, p.email) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = r.membership_id;
    perform private.leave_request_tell_managers(r.organisation_id, r.membership_id, 'leave.updated',
      format('%s expects to be back on %s', coalesce(v_name, 'A team member'), to_char(p_back_on, 'DD/MM/YYYY')),
      '', '/approvals/requests');
  else
    select user_id into v_user from public.memberships where id = r.membership_id;
    perform private.notify(r.organisation_id, v_user, 'leave.updated',
      format('Return date recorded: %s', to_char(p_back_on, 'DD/MM/YYYY')), '', '/requests');
  end if;
end;
$$;
revoke all on function public.set_sick_return(uuid, date) from public, anon;
grant execute on function public.set_sick_return(uuid, date) to authenticated;
