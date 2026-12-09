-- Holiday and unavailability requests v2 (stream L), review fixes I2, M3, M4, M6: leave
-- requests change only through the request functions.
-- * Signed-in users lose the direct UPDATE grant on leave_requests. Managers cancel or delete
--   leave with the new public.cancel_leave(); everything else already goes through
--   withdraw_request / decide_request / request_clarification / respond_clarification.
-- * private.leave_before_write() enforces the same rules for any writer (defence in depth):
--   an update must come from a request function (fbhub.request_fn), may change only the
--   status, the notes and the decision fields, and:
--     - the person may withdraw an open request (never "cancel" it), cancel approved leave
--       only before it starts and only when they asked for it, and never set a manager's note;
--     - only a manager who can manage the person (never their own) decides, asks, cancels,
--       or writes the decision or internal note;
--     - decided_by / decided_at are set here on a decision, never by the caller.
--   Foreign-key actions (a deleted user or department) may still clear those references.
-- * Staff requests (insert) may not start before today in the organisation's time zone and
--   cover at most 61 days, whether made through request_leave or a direct insert.
-- * The overlap check takes a per-person transaction advisory lock, so two requests sent at
--   the same moment cannot both pass it.

revoke update on public.leave_requests from authenticated;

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

-- A manager cancels (deletes from the rota) leave of someone they manage, whoever asked for
-- it: a request, approved leave or leave a manager recorded. It is kept as cancelled and the
-- person is told.
create or replace function public.cancel_leave(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  select * into r from private.request_row('leave', p_id);
  if not coalesce(private.request_manager_ok(r.organisation_id, r.membership_id), false) then
    raise exception 'You cannot change this leave.' using errcode = '42501';
  end if;
  if r.status not in ('pending', 'approved', 'clarification_requested') then
    raise exception 'This leave can no longer be cancelled.' using errcode = 'P0001';
  end if;
  perform private.request_set_status('leave', p_id, 'cancelled', null, null, false);
end;
$$;
revoke all on function public.cancel_leave(uuid) from public, anon;
grant execute on function public.cancel_leave(uuid) to authenticated;
