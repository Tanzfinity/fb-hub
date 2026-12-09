-- Holiday and unavailability requests v2 (stream L), review fixes M1 and M7.
-- * M1: a manager asking a question may add an internal note, as when deciding. The note is
--   kept on the request (internal_note, hidden by column grants and left out of the audit
--   log) and in the history as an internal event the person never sees.
--   public.request_clarification gains p_internal_note (the three-argument form is replaced).
-- * M7: notification titles sent to managers no longer name the type of leave (a type such as
--   sickness or maternity could show on a lock screen); they say "leave". The person's own
--   notifications and the pages still show the type.

create or replace function private.request_set_status(
  p_kind text, p_id uuid, p_status text, p_visible text, p_internal text, p_decision boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_internal boolean := p_internal is not null and (p_decision or p_status = 'clarification_requested');
begin
  perform set_config('fbhub.request_fn', 'on', true);
  perform set_config('fbhub.request_note', coalesce(p_visible, ''), true);
  perform set_config('fbhub.request_internal', coalesce(p_internal, ''), true);
  if p_kind = 'leave' then
    update public.leave_requests
      set status = p_status,
          decision_note = case when p_decision then p_visible else decision_note end,
          internal_note = case when v_internal then p_internal else internal_note end
      where id = p_id;
  else
    update public.availability
      set status = p_status,
          decision_note = case when p_decision then p_visible else decision_note end,
          internal_note = case when v_internal then p_internal else internal_note end,
          decided_by = case when p_decision then (select auth.uid()) else decided_by end,
          decided_at = case when p_decision then now() else decided_at end
      where id = p_id;
  end if;
  perform set_config('fbhub.request_fn', '', true);
  perform set_config('fbhub.request_note', '', true);
  perform set_config('fbhub.request_internal', '', true);
end;
$$;
revoke all on function private.request_set_status(text, uuid, text, text, text, boolean) from public, anon, authenticated;

drop function public.request_clarification(text, uuid, text);
create function public.request_clarification(p_kind text, p_id uuid, p_note text, p_internal_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  select * into r from private.request_row(p_kind, p_id);
  if not coalesce(private.request_manager_ok(r.organisation_id, r.membership_id), false) then
    raise exception 'You cannot ask about this request.' using errcode = '42501';
  end if;
  if r.status <> 'pending' then
    raise exception 'Only a request waiting for a decision can be queried.' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_note), '') = '' or char_length(p_note) > 300 then
    raise exception 'Write your question (up to 300 characters).' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_internal_note, '')) > 500 then
    raise exception 'Keep the internal note to 500 characters.' using errcode = 'P0001';
  end if;
  perform private.request_set_status(p_kind, p_id, 'clarification_requested', btrim(p_note),
    nullif(btrim(coalesce(p_internal_note, '')), ''), false);
end;
$$;
revoke all on function public.request_clarification(text, uuid, text, text) from public, anon;
grant execute on function public.request_clarification(text, uuid, text, text) to authenticated;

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
      format('Leave request from %s: %s', v_name, v_dates), '', '/approvals/requests');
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
      format('%s withdrew a leave request: %s', v_name, v_dates), '', '/approvals/requests');
  elsif new.status = 'cancelled' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'leave', new.id, 'cancelled', v_actor);
    if v_actor is not distinct from new.membership_id then
      perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'leave.withdrawn',
        case when old.status = 'approved'
             then format('%s cancelled approved leave: %s', v_name, v_dates)
             else format('%s withdrew a leave request: %s', v_name, v_dates) end,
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

revoke all on function private.leave_after_write() from public;
