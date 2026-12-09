-- Holiday and unavailability requests v2 (stream L), 6/6: the request functions.
-- Each checks the caller itself (security definer, search_path ''):
--   request_leave            the person, rota module; type rules, part days and overlap in the trigger
--   request_unavailability   the person, rota module; weekly (weekday) or one-off (dates)
--   withdraw_request         the person: pending/clarification → withdrawn;
--                            approved → cancelled (leave: not yet started, not recorded by a manager)
--   decide_request           a rota manager who can manage the person, never their own;
--                            a note for the person and an internal note
--   request_clarification    the same managers; a question (required) for the person
--   respond_clarification    the person answers; the request returns to pending
-- p_kind is 'leave' or 'unavailability'. Unknown, foreign or out-of-scope ids all get the
-- same refusal, so nothing about other people's requests leaks.

create or replace function public.request_leave(
  p_org uuid, p_type uuid, p_from date, p_to date,
  p_start_time time default null, p_end_time time default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.module_member(p_org, 'rota') or private.my_membership(p_org) is null then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_type is null or p_from is null or p_to is null or p_to < p_from then
    raise exception 'Check the dates.' using errcode = 'P0001';
  end if;
  if p_to - p_from > 60 then
    raise exception 'Ask for up to 61 days at a time.' using errcode = 'P0001';
  end if;
  if (p_start_time is null) <> (p_end_time is null) then
    raise exception 'Give a start and an end time, or neither for whole days.' using errcode = 'P0001';
  end if;
  if p_start_time is not null and (p_to <> p_from or p_end_time <= p_start_time) then
    raise exception 'Part of a day is one date, ending after it starts.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 300 then
    raise exception 'Keep the note to 300 characters.' using errcode = 'P0001';
  end if;
  perform set_config('fbhub.leave_for', '', true);
  perform set_config('fbhub.leave_pending', '', true);
  insert into public.leave_requests (organisation_id, leave_type_id, starts_on, ends_on, note, start_time, end_time)
  values (p_org, p_type, p_from, p_to, nullif(btrim(coalesce(p_note, '')), ''), p_start_time, p_end_time)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.request_unavailability(
  p_org uuid, p_weekday smallint, p_from date, p_to date,
  p_start_time time default null, p_end_time time default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.module_member(p_org, 'rota') or private.my_membership(p_org) is null then
    raise exception 'You do not have permission to do that.' using errcode = '42501';
  end if;
  if p_weekday is null and (p_from is null or p_to is null) then
    raise exception 'Choose the dates you cannot work.' using errcode = 'P0001';
  end if;
  if p_weekday is not null and p_weekday not between 1 and 7 then
    raise exception 'Choose a day of the week.' using errcode = 'P0001';
  end if;
  if p_from is not null and p_to is not null and p_to < p_from then
    raise exception 'Check the dates.' using errcode = 'P0001';
  end if;
  if p_weekday is null and p_to - p_from > 60 then
    raise exception 'Choose up to 61 days at a time.' using errcode = 'P0001';
  end if;
  if (p_start_time is null) <> (p_end_time is null)
     or (p_start_time is not null and p_end_time <= p_start_time) then
    raise exception 'Give a start and an end time, or neither for the whole day.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 300 then
    raise exception 'Keep the note to 300 characters.' using errcode = 'P0001';
  end if;
  insert into public.availability (organisation_id, weekday, starts_on, ends_on, start_time, end_time, note)
  values (p_org, p_weekday, p_from, p_to, p_start_time, p_end_time, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- The request behind (kind, id), locked; null fields when there is none.
create or replace function private.request_row(p_kind text, p_id uuid,
  out organisation_id uuid, out membership_id uuid, out status text, out recorded_by uuid, out starts_on date)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind = 'leave' then
    select l.organisation_id, l.membership_id, l.status, l.recorded_by, l.starts_on
      into organisation_id, membership_id, status, recorded_by, starts_on
    from public.leave_requests l where l.id = p_id for update;
  elsif p_kind = 'unavailability' then
    select a.organisation_id, a.membership_id, a.status, null::uuid, a.starts_on
      into organisation_id, membership_id, status, recorded_by, starts_on
    from public.availability a where a.id = p_id for update;
  else
    raise exception 'Unknown kind of request.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.request_row(text, uuid) from public, anon, authenticated;

-- Whether the caller manages this person's requests (rota managers in scope, never their own).
create or replace function private.request_manager_ok(p_org uuid, p_membership uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_org is not null
    and private.module_member(p_org, 'rota')
    and private.has_permission(p_org, 'rota.manage')
    and private.can_manage_member(p_membership, 'rota.manage')
    and p_membership is distinct from private.my_membership(p_org);
$$;
revoke all on function private.request_manager_ok(uuid, uuid) from public, anon, authenticated;

-- Applies a status change through the triggers, with the notes they log.
create or replace function private.request_set_status(
  p_kind text, p_id uuid, p_status text, p_visible text, p_internal text, p_decision boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('fbhub.request_fn', 'on', true);
  perform set_config('fbhub.request_note', coalesce(p_visible, ''), true);
  perform set_config('fbhub.request_internal', coalesce(p_internal, ''), true);
  if p_kind = 'leave' then
    update public.leave_requests
      set status = p_status,
          decision_note = case when p_decision then p_visible else decision_note end,
          internal_note = case when p_decision and p_internal is not null then p_internal else internal_note end
      where id = p_id;
  else
    update public.availability
      set status = p_status,
          decision_note = case when p_decision then p_visible else decision_note end,
          internal_note = case when p_decision and p_internal is not null then p_internal else internal_note end,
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

create or replace function public.withdraw_request(p_kind text, p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_status text;
begin
  select * into r from private.request_row(p_kind, p_id);
  if r.organisation_id is null or not private.module_member(r.organisation_id, 'rota')
     or r.membership_id is distinct from private.my_membership(r.organisation_id) then
    raise exception 'You cannot change this request.' using errcode = '42501';
  end if;
  if r.status in ('pending', 'clarification_requested') then
    if r.recorded_by is not null then
      raise exception 'A manager recorded this; ask them to change it.' using errcode = 'P0001';
    end if;
    v_status := 'withdrawn';
  elsif r.status = 'approved' then
    if p_kind = 'leave' and r.recorded_by is not null then
      raise exception 'A manager recorded this; ask them to change it.' using errcode = 'P0001';
    end if;
    if p_kind = 'leave' and r.starts_on <= private.org_today(r.organisation_id) then
      raise exception 'This leave has started; ask a manager to change it.' using errcode = 'P0001';
    end if;
    v_status := 'cancelled';
  else
    raise exception 'This request can no longer be withdrawn.' using errcode = 'P0001';
  end if;
  perform private.request_set_status(p_kind, p_id, v_status, null, null, false);
  return v_status;
end;
$$;

create or replace function public.decide_request(
  p_kind text, p_id uuid, p_approve boolean, p_note text default null, p_internal_note text default null)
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
    raise exception 'You cannot decide this request.' using errcode = '42501';
  end if;
  if r.status not in ('pending', 'clarification_requested') then
    raise exception 'This request has already been decided.' using errcode = 'P0001';
  end if;
  if p_approve is null then
    raise exception 'Approve or decline the request.' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_note, '')) > 300 or char_length(coalesce(p_internal_note, '')) > 500 then
    raise exception 'Keep the notes shorter.' using errcode = 'P0001';
  end if;
  perform private.request_set_status(p_kind, p_id, case when p_approve then 'approved' else 'declined' end,
    nullif(btrim(coalesce(p_note, '')), ''), nullif(btrim(coalesce(p_internal_note, '')), ''), true);
end;
$$;

create or replace function public.request_clarification(p_kind text, p_id uuid, p_note text)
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
  perform private.request_set_status(p_kind, p_id, 'clarification_requested', btrim(p_note), null, false);
end;
$$;

create or replace function public.respond_clarification(p_kind text, p_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  select * into r from private.request_row(p_kind, p_id);
  if r.organisation_id is null or not private.module_member(r.organisation_id, 'rota')
     or r.membership_id is distinct from private.my_membership(r.organisation_id) then
    raise exception 'You cannot change this request.' using errcode = '42501';
  end if;
  if r.status <> 'clarification_requested' then
    raise exception 'Nobody has asked about this request.' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_note), '') = '' or char_length(p_note) > 300 then
    raise exception 'Write your answer (up to 300 characters).' using errcode = 'P0001';
  end if;
  perform private.request_set_status(p_kind, p_id, 'pending', btrim(p_note), null, false);
end;
$$;

revoke all on function public.request_leave(uuid, uuid, date, date, time, time, text) from public, anon;
revoke all on function public.request_unavailability(uuid, smallint, date, date, time, time, text) from public, anon;
revoke all on function public.withdraw_request(text, uuid) from public, anon;
revoke all on function public.decide_request(text, uuid, boolean, text, text) from public, anon;
revoke all on function public.request_clarification(text, uuid, text) from public, anon;
revoke all on function public.respond_clarification(text, uuid, text) from public, anon;
grant execute on function public.request_leave(uuid, uuid, date, date, time, time, text) to authenticated;
grant execute on function public.request_unavailability(uuid, smallint, date, date, time, time, text) to authenticated;
grant execute on function public.withdraw_request(text, uuid) to authenticated;
grant execute on function public.decide_request(text, uuid, boolean, text, text) to authenticated;
grant execute on function public.request_clarification(text, uuid, text) to authenticated;
grant execute on function public.respond_clarification(text, uuid, text) to authenticated;
