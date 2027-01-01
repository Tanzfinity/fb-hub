-- Rollback of 20270206100010_former_colleagues.sql: a person who is erased takes their hours, shifts, leave and pay rates along again, and reports of old years shrink.
-- The colleagues without a name made so far stay, with their records.
CREATE OR REPLACE FUNCTION private.purge_deleted_members()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
  v_state text;
begin
  for r in
    select d.id, d.membership_id, d.user_id
    from public.deleted_members d
    join public.memberships m on m.id = d.membership_id
    where d.retain_until <= (now() at time zone 'Europe/London')::date
      and d.restored_at is null and m.deleted_at is not null
      -- a person whose records are kept for a claim stays until the hold ends
      and not exists (select 1 from private.hr_holds h where h.membership_id = m.id and h.released_at is null)
    order by d.retain_until, d.id
  loop
    begin
      delete from public.memberships where id = r.membership_id; -- cascades to the archive row
      if not exists (select 1 from public.memberships where user_id = r.user_id)
         and not exists (select 1 from private.platform_admins where user_id = r.user_id) then
        delete from auth.users where id = r.user_id;
      end if;
      n := n + 1;
    exception when others then
      v_state := sqlstate;
      raise warning 'a deleted person could not be erased (%)', v_state;
      insert into private.app_faults as f (on_day, kind, route, digest, release, seen)
      values ((now() at time zone 'Europe/London')::date, 'part', 'Erasing deleted people', v_state, 'database', 1)
      on conflict (on_day, kind, route, digest) do update set seen = f.seen + 1, last_at = clock_timestamp();
    end;
  end loop;
  -- Archive rows of people who came back are history only; drop them on the same clock.
  delete from public.deleted_members
  where restored_at is not null and retain_until <= (now() at time zone 'Europe/London')::date;
  return n;
end;
$function$;
drop function private.keep_nameless(uuid);
drop function private.blank_person_audit(uuid, uuid, uuid, uuid[]);
drop function private.shift_details_nameless(jsonb, uuid, uuid);
drop index public.audit_logs_membership_idx;
CREATE OR REPLACE FUNCTION private.audit_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  org_column text := tg_argv[0];
  redact text[] := coalesce(tg_argv[1:tg_nargs - 1], '{}'::text[]);
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_data jsonb := coalesce(new_row, old_row);
  diff jsonb := '{}'::jsonb;
  k text;
begin
  old_row := old_row - redact;
  new_row := new_row - redact;
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_row) loop
      if k <> 'updated_at' and (new_row -> k) is distinct from (old_row -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_object('old', old_row -> k, 'new', new_row -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then
      return new;
    end if;
  elsif tg_op = 'INSERT' then
    diff := new_row;
  else
    diff := old_row;
  end if;

  insert into public.audit_logs (organisation_id, actor_id, action, entity_type, entity_id, changes)
  values (
    (row_data ->> org_column)::uuid,
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    case when row_data ? 'id' then (row_data ->> 'id')::uuid end,
    diff
  );

  return coalesce(new, old);
end;
$function$;
CREATE OR REPLACE FUNCTION private.shift_week_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Somebody was erased: only their name leaves the record.
  if tg_op = 'UPDATE' and private.only_person_gone(to_jsonb(old), to_jsonb(new), '{membership_id,created_by}') then return new; end if;
  if tg_op = 'DELETE' then
    -- The property (or organisation) itself is being removed.
    if not exists (select 1 from public.locations where id = old.location_id) then
      return old;
    end if;
    if private.rota_week_is_locked(old.location_id, old.starts_at) then
      raise exception 'This week is locked. Ask someone who can lock the rota to unlock it first.'
        using errcode = 'P0001';
    end if;
    return old;
  end if;
  if private.rota_week_is_locked(new.location_id, new.starts_at)
     or (tg_op = 'UPDATE' and private.rota_week_is_locked(old.location_id, old.starts_at)) then
    raise exception 'This week is locked. Ask someone who can lock the rota to unlock it first.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.shift_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid;
begin
  -- Somebody was erased: only their name leaves the record.
  if tg_op = 'UPDATE' and private.only_person_gone(to_jsonb(old), to_jsonb(new), '{membership_id,created_by}') then return new; end if;
  if new.membership_id is not null and not private.member_at_location(new.membership_id, new.location_id) then
    raise exception 'That person does not work at this property.' using errcode = 'P0001';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.departments d where d.id = new.department_id and d.location_id = new.location_id
  ) then
    raise exception 'That department is not at the chosen property.' using errcode = 'P0001';
  end if;
  -- A department-limited manager can only rota people from that department.
  if new.membership_id is not null and new.department_id is not null
     and (select auth.uid()) is not null
     and (tg_op = 'INSERT' or new.membership_id is distinct from old.membership_id
          or new.department_id is distinct from old.department_id)
     and private.has_permission(new.organisation_id, 'rota.manage')
     and not private.manages_all_departments(new.organisation_id, new.location_id) then
    select user_id into v_user from public.memberships where id = new.membership_id;
    if not private.person_can_access_department(new.organisation_id, v_user, new.location_id, new.department_id) then
      raise exception 'That person is not in this department''s team.' using errcode = 'P0001';
    end if;
  end if;
  if new.membership_id is not null and exists (
    select 1 from public.shifts s
    where s.membership_id = new.membership_id and s.id <> new.id
      and tstzrange(s.starts_at, s.ends_at) && tstzrange(new.starts_at, new.ends_at)
  ) then
    raise exception 'This person already has a shift at that time.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' and coalesce(current_setting('fbhub.rota_restore', true), '') <> 'on' then
    new.status := 'draft';
    new.published_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.shift_track_changes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(current_setting('fbhub.rota_restore', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.published_version := null;
    new.previous_version := null;
    new.changed_since_publish := false;
    return new;
  end if;
  -- Claims and swaps are announced by their own flows: the published version follows them.
  if coalesce(current_setting('fbhub.rota_quiet', true), '') = 'on' and new.status = 'published' then
    new.published_version := private.shift_version(new);
  end if;
  if new.published_version is not null then
    new.changed_since_publish := private.shift_version(new) is distinct from new.published_version;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.shift_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_action text := nullif(current_setting('fbhub.rota_action', true), '');
begin
  if tg_op = 'INSERT' then
    insert into public.shift_history (organisation_id, location_id, shift_id, action, after, membership_id, shift_starts_at, was_published)
    values (new.organisation_id, new.location_id, new.id,
            case when coalesce(current_setting('fbhub.rota_restore', true), '') = 'on' then 'restored' else 'created' end,
            private.shift_version(new), new.membership_id, new.starts_at, new.status = 'published');
  elsif tg_op = 'UPDATE' then
    if private.shift_version(old) is distinct from private.shift_version(new) then
      insert into public.shift_history (organisation_id, location_id, shift_id, action, before, after, membership_id, shift_starts_at, was_published)
      values (new.organisation_id, new.location_id, new.id, coalesce(v_action, 'changed'),
              private.shift_version(old), private.shift_version(new), coalesce(new.membership_id, old.membership_id),
              new.starts_at, old.status = 'published');
    end if;
  else
    -- The property (or the whole organisation) is being removed: nothing to keep.
    if not exists (select 1 from public.locations l where l.id = old.location_id) then
      return old;
    end if;
    insert into public.shift_history (organisation_id, location_id, shift_id, action, before, membership_id, shift_starts_at, was_published, announced_at)
    values (old.organisation_id, old.location_id, old.id, coalesce(v_action, 'cancelled'),
            private.shift_version(old) || jsonb_build_object('status', old.status, 'published_at', old.published_at,
              'published_version', old.published_version, 'previous_version', old.previous_version),
            coalesce(old.published_version ->> 'membership_id', old.membership_id::text)::uuid, old.starts_at,
            old.status = 'published',
            -- Only removals people already saw need announcing at the next publication.
            case when old.status = 'published' and coalesce(v_action, '') <> 'reverted' then null else now() end);
  end if;
  return coalesce(new, old);
end;
$function$;
CREATE OR REPLACE FUNCTION private.record_shift_notice()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pv jsonb := old.published_version;
  nv jsonb := new.published_version;
  pm uuid;
  nm uuid;
  pd uuid;
  nd uuid;
begin
  if old.status = 'draft' and new.status = 'published' then
    if new.membership_id is not null then
      insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                              shift_starts_at, shift_ends_at)
      values (new.organisation_id, new.location_id, new.department_id, new.id, new.membership_id, 'new',
              new.starts_at, new.ends_at);
    end if;
    return new;
  end if;
  -- A change to a published shift is announced when publishing moves its published version on.
  -- Claims and swaps move it too, quietly (fbhub.rota_quiet): the person asked for those.
  if coalesce(current_setting('fbhub.rota_quiet', true), '') = 'on' then
    return new;
  end if;
  if pv is null or nv is null or pv = nv then
    return new;
  end if;
  pm := nullif(pv ->> 'membership_id', '')::uuid;
  nm := nullif(nv ->> 'membership_id', '')::uuid;
  -- A published version can name a department deleted since: keep only ones that still exist.
  select d.id into pd from public.departments d
  where d.id = nullif(pv ->> 'department_id', '')::uuid and d.organisation_id = new.organisation_id;
  select d.id into nd from public.departments d
  where d.id = nullif(nv ->> 'department_id', '')::uuid and d.organisation_id = new.organisation_id;
  if pm is distinct from nm then
    if pm is not null then
      insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                              shift_starts_at, shift_ends_at)
      values (new.organisation_id, new.location_id, pd, new.id, pm, 'removed',
              (pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz);
    end if;
    if nm is not null then
      insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                              shift_starts_at, shift_ends_at)
      values (new.organisation_id, new.location_id, nd, new.id, nm, 'added',
              (nv ->> 'starts_at')::timestamptz, (nv ->> 'ends_at')::timestamptz);
    end if;
  elsif pm is not null
        and ((pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz)
            is distinct from ((nv ->> 'starts_at')::timestamptz, (nv ->> 'ends_at')::timestamptz) then
    insert into public.rota_change_notices (organisation_id, location_id, department_id, shift_id, membership_id, kind,
                                            shift_starts_at, shift_ends_at, new_starts_at, new_ends_at)
    values (new.organisation_id, new.location_id, nd, new.id, pm, 'changed',
            (pv ->> 'starts_at')::timestamptz, (pv ->> 'ends_at')::timestamptz,
            (nv ->> 'starts_at')::timestamptz, (nv ->> 'ends_at')::timestamptz);
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.time_entry_before_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_breaks int;
begin
  -- Somebody was erased: only their name leaves the record.
  if tg_op = 'UPDATE' and private.only_person_gone(to_jsonb(old), to_jsonb(new), '{approved_by,edited_by}') then return new; end if;
  -- public.reopen_timesheet_entry() takes back one approval and nothing else.
  if old.status = 'approved' and current_setting('fbhub.reopen', true) = old.id::text then
    new := old;
    new.status := 'completed';
    new.approved_by := null;
    new.approved_at := null;
    new.auto_approved := false;
    return new;
  end if;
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
CREATE OR REPLACE FUNCTION private.leave_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION private.ensure_role_assignable()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.roles where id = new.role_id and archived_at is not null) then
    raise exception 'This role has been archived and cannot be assigned.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.team_leavers(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(left_at timestamp with time zone, full_name text, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  if not (private.module_member(p_org, 'staff')
          and private.has_permission(p_org, 'staff.view')
          and private.has_permission(p_org, 'locations.access_all')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'Choose a period of up to a year.' using errcode = 'P0001';
  end if;
  return query
  with gone as (
    select (x.last_day::timestamp at time zone 'Europe/London') as gone_at, x.user_id, x.joined
    from (select m.user_id, m.joined_at as joined,
                 coalesce(m.ends_on, (m.deleted_at at time zone 'Europe/London')::date) as last_day
          from public.memberships m where m.organisation_id = p_org) x
    where x.last_day between p_from and least(p_to, private.org_today(p_org))
    union all
    -- Rows removed outright, before deleted people were kept.
    select al.occurred_at, private.try_uuid(al.changes ->> 'user_id'), nullif(al.changes ->> 'joined_at', '')::timestamptz
    from public.audit_logs al
    where al.organisation_id = p_org and al.entity_type = 'memberships' and al.action = 'delete'
      and (al.occurred_at at time zone 'Europe/London')::date between p_from and p_to
  )
  select g.gone_at,
    case when p.id is null then 'Former team member' else private.person_name(p.preferred_name, p.full_name) end,
    g.joined
  from gone g
  left join public.profiles p on p.id = g.user_id
  order by g.gone_at desc, g.user_id;
end;
$function$;
drop function private.erasing_person();
