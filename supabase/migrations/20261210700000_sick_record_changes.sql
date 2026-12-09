-- Leave by contract type, review C fixes (1/5): confirmed sickness records (I1), one return-date
-- limit (minor 1) and sick reports when the sick type needs a reason (minor 2).
-- Decided by the coordinator on 10/12/2026:
-- * Staff never change the start or end of a sickness record. Their only action is "I'm back":
--   it sets the end once, while the end is still open (a record made by "I'm off sick today"),
--   and the last day off may not be after today. Anything else they try is refused (42501).
-- * A rota manager who can manage the person (never their own) may still set or change the
--   return date of a waiting or confirmed sickness record.
-- * Every change is logged in leave_request_events as 'dates_changed' (who, and the new return
--   date in the note), the same history the person and their managers already see.
-- * One limit: a record covers at most 61 days (the table's check); longer sickness is recorded
--   as a further record, which the SSP estimate links (20261210500950). Friendly message.
-- leave_requests.sick_open: true from "I'm off sick today" until the return date is set.
-- private.leave_before_write is rebuilt from its latest version (20261210600100) with the
-- changes marked "Review C"; nothing else changes.

alter table public.leave_requests add column sick_open boolean not null default false;
comment on column public.leave_requests.sick_open is
  'A sick report whose end is still open: the person may set the return date once ("I''m back").';
grant select (sick_open) on public.leave_requests to authenticated;

alter table public.leave_request_events drop constraint leave_request_events_event_check;
alter table public.leave_request_events add constraint leave_request_events_event_check check (event in (
  'submitted', 'auto_approved', 'recorded', 'approved', 'declined', 'clarification_requested',
  'clarification_answered', 'withdrawn', 'cancelled', 'internal_note', 'dates_changed'));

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
    -- Review C (20261210700000): "I'm off sick today" never asks for a reason (minor 2).
    if v_type.reason_required and coalesce(btrim(new.note), '') = '' and not v_sick then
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
      new.sick_open := false;  -- Review C: only a sick report has an open end.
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
    -- Review C: a sick report's end stays open until the person says "I'm back" (I1).
    new.sick_open := v_sick;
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
  -- an open or approved sick-type record (review C: and closes its open end).
  if v_sick_return then
    if to_jsonb(new) - array['ends_on', 'sick_open'] <> to_jsonb(old) - array['ends_on', 'sick_open']
       or new.sick_open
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

create or replace function public.set_sick_return(p_id uuid, p_back_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.leave_requests;
  v_me uuid;
  v_mine boolean;
  v_manager boolean;
  v_today date;
  v_name text;
  v_user uuid;
begin
  select * into r from public.leave_requests where id = p_id;
  if r.id is null or not private.module_member(r.organisation_id, 'rota') then
    raise exception 'You cannot change this record.' using errcode = '42501';
  end if;
  v_me := private.my_membership(r.organisation_id);
  v_mine := r.membership_id = v_me;
  v_manager := not v_mine and coalesce(private.request_manager_ok(r.organisation_id, r.membership_id), false);
  if not v_mine and not v_manager then
    raise exception 'You cannot change this record.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.leave_types t where t.id = r.leave_type_id and t.system_key = 'sick')
     or r.status not in ('pending', 'approved') then
    raise exception 'Only an open sickness record takes a return date.' using errcode = 'P0001';
  end if;
  if p_back_on is null or p_back_on <= r.starts_on then
    raise exception 'The return date must be after the first day off.' using errcode = 'P0001';
  end if;
  v_today := private.org_today(r.organisation_id);
  if v_mine then
    -- "I'm back": once, while the end is open, and the last day off is not after today.
    if not r.sick_open or p_back_on - 1 > v_today then
      raise exception 'Your manager records any other change to this absence.' using errcode = '42501';
    end if;
  elsif p_back_on - r.starts_on > 61 then
    raise exception 'A record covers up to 61 days. Record a further absence for the days after that.'
      using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('leave_request:' || r.membership_id::text, 0));
  if private.leave_overlaps(r.organisation_id, r.membership_id, r.starts_on, p_back_on - 1, null, null, r.id) then
    raise exception 'That overlaps other leave; ask a manager to change it.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.sick_return', 'on', true);
  update public.leave_requests set ends_on = p_back_on - 1, sick_open = false where id = r.id;
  perform set_config('fbhub.sick_return', '', true);
  insert into public.leave_request_events (organisation_id, membership_id, request_kind, request_id, event,
                                           actor_membership_id, note)
  values (r.organisation_id, r.membership_id, 'leave', r.id, 'dates_changed', v_me,
          format('Back on %s', to_char(p_back_on, 'DD/MM/YYYY')));
  if v_mine then
    select coalesce(p.preferred_name, p.full_name, p.email) into v_name
    from public.memberships m join public.profiles p on p.id = m.user_id where m.id = r.membership_id;
    perform private.leave_request_tell_managers(r.organisation_id, r.membership_id, 'leave.updated',
      format('%s is back on %s', coalesce(v_name, 'A team member'), to_char(p_back_on, 'DD/MM/YYYY')),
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
