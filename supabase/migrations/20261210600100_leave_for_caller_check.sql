-- Taventra Hub · Stream S review fix M2 (09/12/2026): the manager path of
-- private.leave_before_write re-checks the caller.
--
-- When fbhub.leave_for is set (public.record_leave, and through it record_leave_with_shifts and
-- the rota leave window), the trigger writes leave for that membership, approved or pending, and
-- staff keep a direct INSERT grant on leave_requests. The trigger trusted the setting. No exposed
-- function lets a client run set_config today, so this is defence in depth: the trigger now also
-- requires that the membership is in the same business and active, that the caller can manage it
-- for rota.manage (private.can_manage_member, which includes has_permission), and that it is not
-- the caller's own membership (as record_leave already refuses).
--
-- Rebuilt from its latest version (20261210500300_sick_reports.sql, stream C, which itself was
-- built from 20261210101000). The only change is the block marked "Review M2" at the start of the
-- manager path. Nothing else changes, so a merge with other leave work stays mechanical.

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
      -- Review M2 (20261210600100): the caller must be able to manage this person (never
      -- themselves), in this business, whoever set fbhub.leave_for.
      if not exists (select 1 from public.memberships t
                     where t.id = v_for::uuid and t.organisation_id = new.organisation_id
                       and t.status = 'active')
         or not private.can_manage_member(v_for::uuid, 'rota.manage')
         or v_for::uuid = private.my_membership(new.organisation_id) then
        raise exception 'You cannot record leave for this person.' using errcode = '42501';
      end if;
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
