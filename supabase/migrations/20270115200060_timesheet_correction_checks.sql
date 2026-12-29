-- Taventra Hub · Correcting a timesheet: the checks that adding time already had (29/12/2026).
-- 09:00-12:00 could be corrected to 09:00-17:00 beside 13:00-17:00, and both were paid. A correction now may
-- not overlap other time of the same person, finish in the future, last over 24 hours or have a break as
-- long as the time worked. Adding time refuses such a break too. Clocking in and out, approving, and rows
-- that nobody corrects are not touched. Test: supabase/tests/time_corrections_test.sql.
-- Rollback: docs/rollback/2026-12-29-timesheet-correction-checks.sql.

-- Refuses time that overlaps another entry of the same person, at any property. Whole minutes: the forms
-- have no seconds, so 09:00-12:00 beside 12:00:40-17:00 is not an overlap. One person's changes take
-- turns, so two managers cannot both pass the check.
create function private.time_no_overlap(p_membership uuid, p_entry uuid, p_in timestamptz, p_out timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('time:' || p_membership::text, 0));
  if exists (select 1
             from public.time_entries t
             cross join lateral (select private.time_entry_range(t) as span) r
             where t.membership_id = p_membership and t.id is distinct from p_entry
               and tstzrange(date_trunc('minute', lower(r.span)), date_trunc('minute', upper(r.span)))
                   && tstzrange(date_trunc('minute', p_in), date_trunc('minute', p_out))) then
    raise exception 'This overlaps time they already have.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.time_no_overlap(uuid, uuid, timestamptz, timestamptz) from public;

create or replace function private.time_entry_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_breaks int;
begin
  if old.status = 'approved' then
    raise exception 'This timesheet entry has been approved and cannot be changed.' using errcode = 'P0001';
  end if;
  -- Clocking functions run with this flag; everything else is a manager's correction.
  if coalesce(current_setting('fbhub.clocking', true), '') = 'on' then
    if old.clock_out_at is null and new.clock_out_at is not null and private.auto_approvable(new) then
      new.status := 'approved';
      new.auto_approved := true;
      new.approved_by := null;
      new.approved_at := now();
    end if;
    return new;
  end if;
  if new.status = 'open' and old.status <> 'open' then
    raise exception 'That change is not allowed.' using errcode = 'P0001';
  end if;
  if new.clock_in_at is distinct from old.clock_in_at or new.clock_out_at is distinct from old.clock_out_at
     or new.break_minutes_override is distinct from old.break_minutes_override then
    if old.clock_out_at is null and new.clock_out_at is null then
      raise exception 'Wait until they clock out before correcting this entry.' using errcode = 'P0001';
    end if;
    if new.clock_out_at is null or new.clock_out_at <= new.clock_in_at then
      raise exception 'The finish time must be after the start time.' using errcode = 'P0001';
    end if;
    if new.clock_out_at - new.clock_in_at > interval '24 hours' then
      raise exception 'That is more than 24 hours. Check the start and finish times.' using errcode = 'P0001';
    end if;
    if new.clock_out_at > now() then
      raise exception 'The finish time cannot be in the future.' using errcode = 'P0001';
    end if;
    -- A break without an end counts for nothing in pay, so it has to be put in by hand.
    if new.break_minutes_override is null and exists (
         select 1 from public.time_breaks b where b.entry_id = new.id and b.ended_at is null) then
      raise exception 'They did not end their break. Enter the break in minutes.' using errcode = 'P0001';
    end if;
    v_breaks := coalesce(new.break_minutes_override,
      (select coalesce(sum(round(extract(epoch from b.ended_at - b.started_at) / 60)), 0)::int
         from public.time_breaks b where b.entry_id = new.id));
    if v_breaks > 0 and v_breaks >= round(extract(epoch from new.clock_out_at - new.clock_in_at) / 60) then
      raise exception 'The break must be shorter than the time worked.' using errcode = 'P0001';
    end if;
    if new.clock_in_at is distinct from old.clock_in_at or new.clock_out_at is distinct from old.clock_out_at then
      perform private.time_no_overlap(new.membership_id, new.id, new.clock_in_at, new.clock_out_at);
    end if;
    new.original_clock_in_at := coalesce(old.original_clock_in_at, old.clock_in_at);
    new.original_clock_out_at := coalesce(old.original_clock_out_at, old.clock_out_at);
    new.edited_by := (select auth.uid());
    new.edited_at := now();
    if new.status = 'open' then new.status := 'completed'; end if;
  end if;
  if new.status = 'approved' then
    if new.clock_out_at is null then
      raise exception 'Only finished entries can be approved.' using errcode = 'P0001';
    end if;
    if new.membership_id = private.my_membership(new.organisation_id) then
      raise exception 'Someone else must approve your own timesheet.' using errcode = 'P0001';
    end if;
    new.approved_by := (select auth.uid());
    new.approved_at := now();
  end if;
  return new;
end;
$function$;

create or replace function public.add_time_entry(p_membership uuid, p_location uuid, p_in timestamp with time zone, p_out timestamp with time zone, p_break_minutes integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.require_time_worker(p_location);
  v_id uuid;
begin
  if not (private.can_manage_member(p_membership, 'time.manage')
          or private.can_manage_visitor(p_membership, 'time.manage', p_location))
     or not private.time_in_scope(p_membership, p_location, null, private.time_departments(v_org, p_location))
     or not private.member_at_location(p_membership, p_location) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if p_out <= p_in or p_out - p_in > interval '24 hours' or p_out > now() then
    raise exception 'Check the start and finish times.' using errcode = 'P0001';
  end if;
  if coalesce(p_break_minutes, 0) > 0 and p_break_minutes >= round(extract(epoch from p_out - p_in) / 60) then
    raise exception 'The break must be shorter than the time worked.' using errcode = 'P0001';
  end if;
  perform private.time_no_overlap(p_membership, null, p_in, p_out);
  insert into public.time_entries (organisation_id, location_id, membership_id, clock_in_at, clock_out_at, method,
    status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, p_location, p_membership, p_in, p_out, 'manager', 'completed',
    greatest(0, least(coalesce(p_break_minutes, 0), 600)), nullif(trim(coalesce(p_note, '')), ''),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.add_time_for_shift(p_shift uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_shift public.shifts;
  v_org uuid;
  v_id uuid;
begin
  select * into v_shift from public.shifts where id = p_shift;
  if v_shift.id is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_org := private.require_time_worker(v_shift.location_id);
  if v_shift.status <> 'published' or v_shift.membership_id is null then
    raise exception 'Only published shifts with someone on them can be added.' using errcode = 'P0001';
  end if;
  if v_shift.ends_at > now() then
    raise exception 'Wait until the shift has finished.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.time_entries t where t.shift_id = v_shift.id) then
    raise exception 'This shift already has time recorded.' using errcode = 'P0001';
  end if;
  if not (private.can_manage_member(v_shift.membership_id, 'time.manage')
          or private.can_manage_visitor(v_shift.membership_id, 'time.manage', v_shift.location_id))
     or not private.time_in_scope(v_shift.membership_id, v_shift.location_id, v_shift.department_id,
                                  private.time_departments(v_org, v_shift.location_id)) then
    raise exception 'You cannot add time for this person here.' using errcode = 'P0001';
  end if;
  if v_shift.membership_id = private.my_membership(v_org) then
    raise exception 'Someone else must add your own time.' using errcode = 'P0001';
  end if;
  perform private.time_no_overlap(v_shift.membership_id, null, v_shift.starts_at, v_shift.ends_at);
  insert into public.time_entries (organisation_id, location_id, membership_id, shift_id, clock_in_at, clock_out_at,
    method, status, break_minutes_override, manager_note, edited_by, edited_at)
  values (v_org, v_shift.location_id, v_shift.membership_id, v_shift.id, v_shift.starts_at, v_shift.ends_at,
    'manager', 'completed', v_shift.break_minutes,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Worked as rostered (added by a manager)'),
    (select auth.uid()), now())
  returning id into v_id;
  return v_id;
end;
$function$;
