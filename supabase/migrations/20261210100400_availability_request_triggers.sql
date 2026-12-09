-- Holiday and unavailability requests v2 (stream L), 5/6: unavailability rules, history and
-- notifications. Unavailability never touches leave or the leave allowance. It is approved
-- at once only when the organisation's policy (rota_settings.availability_needs_approval)
-- says it needs no approval, as before. Status changes happen only through the request
-- functions (and the existing bulk public.decide_availability), which set fbhub.request_fn.
-- Notifications now go to the person's department managers (private.leave_request_managers)
-- instead of everyone at the location; public.decide_availability no longer notifies itself
-- (the trigger does, once).

create or replace function private.availability_describe(p_weekday smallint, p_from date, p_to date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_weekday is null then
      to_char(p_from, 'DD/MM/YYYY') || case when p_to <> p_from then ' – ' || to_char(p_to, 'DD/MM/YYYY') else '' end
    else
      'every ' || btrim(to_char(date '2024-01-01' + (p_weekday - 1), 'FMDay'))
      || case when p_from is not null then ' from ' || to_char(p_from, 'DD/MM/YYYY') else '' end
      || case when p_to is not null then ' until ' || to_char(p_to, 'DD/MM/YYYY') else '' end
  end;
$$;
revoke all on function private.availability_describe(smallint, date, date) from public, anon, authenticated;

create or replace function private.availability_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.membership_id := private.my_membership(new.organisation_id);
  if new.membership_id is null then
    raise exception 'You are not a member of this organisation.' using errcode = '42501';
  end if;
  new.status := case when coalesce((select rs.availability_needs_approval from public.rota_settings rs
                                    where rs.organisation_id = new.organisation_id), false)
                     then 'pending' else 'approved' end;
  new.decided_by := null;
  new.decided_at := null;
  new.decision_note := null;
  new.internal_note := null;
  return new;
end;
$$;

create or replace function private.availability_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('fbhub.request_fn', true), '') <> 'on' then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  if new.membership_id <> old.membership_id or new.organisation_id <> old.organisation_id
     or new.weekday is distinct from old.weekday or new.starts_on is distinct from old.starts_on
     or new.ends_on is distinct from old.ends_on or new.start_time is distinct from old.start_time
     or new.end_time is distinct from old.end_time or new.note is distinct from old.note then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.availability_before_update() from public;
create trigger availability_before_update before update on public.availability
  for each row execute function private.availability_before_update();

-- One trigger function for the history and notifications after insert and status changes.
create or replace function private.availability_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_name text;
  v_what text := private.availability_describe(new.weekday, new.starts_on, new.ends_on);
  v_actor uuid := private.my_membership(new.organisation_id);
  v_note text := nullif(btrim(coalesce(current_setting('fbhub.request_note', true), '')), '');
  v_internal text := nullif(btrim(coalesce(current_setting('fbhub.request_internal', true), '')), '');
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select user_id into v_user from public.memberships where id = new.membership_id;
  select coalesce(p.preferred_name, p.full_name, p.email) into v_name
  from public.memberships m join public.profiles p on p.id = m.user_id where m.id = new.membership_id;
  v_name := coalesce(v_name, 'A team member');

  if tg_op = 'INSERT' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      'submitted', new.membership_id);
    if new.status = 'approved' then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                        'auto_approved', null);
      perform private.notify(new.organisation_id, v_user, 'availability.submitted',
        'Unavailability saved: ' || v_what, '', '/requests', true);
      return new;
    end if;
    perform private.notify(new.organisation_id, v_user, 'availability.submitted',
      'Unavailability request sent: ' || v_what, '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'availability.requested',
      format('Unavailability to approve from %s: %s', v_name, v_what), coalesce(new.note, ''), '/approvals/requests');
    return new;
  end if;

  if new.status in ('approved', 'declined') then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      new.status, v_actor, new.decision_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                        'internal_note', v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'availability.decided',
      case when new.status = 'approved' then 'Unavailability approved: ' else 'Unavailability not approved: ' end || v_what,
      coalesce(new.decision_note, ''), '/requests');
  elsif new.status = 'clarification_requested' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      'clarification_requested', v_actor, v_note);
    if v_internal is not null then
      perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                        'internal_note', v_actor, v_internal, true);
    end if;
    perform private.notify(new.organisation_id, v_user, 'availability.clarification',
      'Question about your unavailability: ' || v_what, coalesce(v_note, ''), '/requests');
  elsif new.status = 'pending' then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      'clarification_answered', v_actor, v_note);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'availability.changed',
      format('%s answered your question: %s', v_name, v_what), coalesce(v_note, ''), '/approvals/requests');
  elsif new.status in ('withdrawn', 'cancelled') then
    perform private.leave_request_log(new.organisation_id, new.membership_id, 'unavailability', new.id,
                                      new.status, v_actor);
    perform private.notify(new.organisation_id, v_user, 'availability.withdrawn',
      case when new.status = 'withdrawn' then 'Unavailability request withdrawn: ' else 'Unavailability ended: ' end
      || v_what, '', '/requests', true);
    perform private.leave_request_tell_managers(new.organisation_id, new.membership_id, 'availability.withdrawn',
      case when new.status = 'withdrawn'
           then format('%s withdrew an unavailability request: %s', v_name, v_what)
           else format('%s is available again: %s', v_name, v_what) end,
      '', '/approvals/requests');
  end if;
  return new;
end;
$$;

drop trigger availability_after_insert on public.availability;
create trigger availability_after_insert after insert or update on public.availability
  for each row execute function private.availability_after_insert();

-- The bulk decision used by the Approvals page: same checks; history and the person's
-- notification now come from the trigger.
create or replace function public.decide_availability(p_ids uuid[], p_approve boolean, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_count int := 0;
begin
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 200 then
    raise exception 'Choose up to 200 entries.' using errcode = 'P0001';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'Keep the note to 300 characters.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.request_fn', 'on', true);
  for r in select a.* from public.availability a
           where a.id = any (p_ids) and a.status in ('pending', 'clarification_requested') for update loop
    if not (private.module_member(r.organisation_id, 'rota')
            and private.has_permission(r.organisation_id, 'rota.manage')
            and private.can_manage_member(r.membership_id, 'rota.manage'))
       or r.membership_id = private.my_membership(r.organisation_id) then
      raise exception 'You cannot decide this availability.' using errcode = '42501';
    end if;
    update public.availability
      set status = case when p_approve then 'approved' else 'declined' end,
          decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
      where id = r.id;
    v_count := v_count + 1;
  end loop;
  perform set_config('fbhub.request_fn', '', true);
  return v_count;
end;
$$;
