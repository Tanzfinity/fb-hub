-- Taventra Hub · First business events from existing tables (09/12/2026).
--
-- AFTER ROW triggers write a business event in the same transaction as the change, so an event
-- exists exactly when the change commits. Each trigger fires only on the transition named
-- (a WHEN clause keeps every other write free). The payloads copy only the fields listed here:
-- identifiers, codes, times and counts. No titles, notes, descriptions, names or leave types.
--
--   kind                        source                          sensitivity   payload
--   checklist.completed         checklist_runs → completed      operational   template_id, run_date, is_scheduled, out_of_range
--   temperature.out_of_range    fs_temperature_logs, not in range operational equipment_id, reading_c, min_c, max_c, corrective_action_id
--   incident.reported           incident_reports insert         operational   kind, severity, food_category
--   task.completed              tasks → done                    operational   priority, source_type, due_at, on_time
--   shift.published             shifts → published              operational   starts_at, ends_at, break_minutes, open, is_training
--   leave.approved              leave_requests → approved       personal      starts_on, ends_on, days, part_day
--   shift.unpublished           shifts published → draft/deleted operational  starts_at, ends_at, deleted
--   leave.cancelled             leave_requests approved → other personal      starts_on, ends_on
--
-- The last two supersede an earlier event: a consumer treats the entity's latest event as current.
-- Who can read each kind is set by the policy in 20261209100100, which applies the source table's
-- module and permission rules to the event's own columns (property, department, person).
--
-- Known behaviour:
--   * An event outlives its source row. Events for a published shift that was later deleted stay
--     readable to the person who was on it and to rota.view holders in scope, although the shift
--     itself is gone; the rules are "who could read the record as it was", not "as it is now".
--   * Editing a published shift (times, person, property) writes no event; only publishing,
--     unpublishing and deleting do. So the planned-minutes metric in metrics_daily picks up such
--     edits only at the nightly recompute (20261209100300).
--   * The nightly metrics run (private.metrics_nightly) runs in one transaction and holds each
--     business's refresh lock until it finishes; event-driven refreshes for those businesses wait.
--
-- The trigger functions are SECURITY DEFINER (the caller has no right to write events) with
-- search_path '' and no grants.

create function private.tg_event_checklist_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'completed' then
    return null;
  end if;
  perform private.emit_business_event(
    new.organisation_id, 'checklist.completed', 'checklist_run', new.id, new.location_id, null,
    coalesce(new.completed_at, now()),
    jsonb_build_object(
      'template_id', new.template_id, 'run_date', new.run_date, 'is_scheduled', new.is_scheduled,
      'out_of_range', (select count(*) from public.checklist_responses r
                       where r.run_id = new.id and r.is_out_of_range)));
  return null;
end;
$$;

create trigger checklist_runs_event_insert after insert on public.checklist_runs
  for each row when (new.status = 'completed') execute function private.tg_event_checklist_completed();
create trigger checklist_runs_event_update after update of status on public.checklist_runs
  for each row when (new.status = 'completed' and old.status is distinct from new.status)
  execute function private.tg_event_checklist_completed();

create function private.tg_event_temperature_out_of_range()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(
    new.organisation_id, 'temperature.out_of_range', 'fs_temperature_log', new.id, new.location_id, null,
    new.recorded_at,
    jsonb_build_object('equipment_id', new.equipment_id, 'reading_c', new.reading_c, 'min_c', new.min_c,
                       'max_c', new.max_c, 'corrective_action_id', new.corrective_action_id));
  return null;
end;
$$;

create trigger fs_temperature_logs_event after insert on public.fs_temperature_logs
  for each row when (not new.in_range) execute function private.tg_event_temperature_out_of_range();

create function private.tg_event_incident_reported()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(
    new.organisation_id, 'incident.reported', 'incident_report', new.id, new.location_id, new.department_id,
    new.reported_at,
    jsonb_build_object('kind', new.kind, 'severity', new.severity, 'food_category', new.food_category));
  return null;
end;
$$;

create trigger incident_reports_event after insert on public.incident_reports
  for each row execute function private.tg_event_incident_reported();

create function private.tg_event_task_completed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz := coalesce(new.completed_at, now());
begin
  perform private.emit_business_event(
    new.organisation_id, 'task.completed', 'task', new.id, new.location_id, new.department_id, v_at,
    jsonb_build_object('priority', new.priority, 'source_type', new.source_type, 'due_at', new.due_at,
                       'on_time', case when new.due_at is null then null else v_at <= new.due_at end));
  return null;
end;
$$;

create trigger tasks_event_completed after update of status on public.tasks
  for each row when (new.status = 'done' and old.status is distinct from 'done')
  execute function private.tg_event_task_completed();

create function private.tg_event_shift_published()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(
    new.organisation_id, 'shift.published', 'shift', new.id, new.location_id, new.department_id,
    coalesce(new.published_at, now()),
    jsonb_build_object('starts_at', new.starts_at, 'ends_at', new.ends_at, 'break_minutes', new.break_minutes,
                       'open', new.membership_id is null, 'is_training', new.is_training),
    'operational', new.membership_id);
  return null;
end;
$$;

create trigger shifts_event_insert after insert on public.shifts
  for each row when (new.status = 'published') execute function private.tg_event_shift_published();
create trigger shifts_event_update after update of status on public.shifts
  for each row when (new.status = 'published' and old.status is distinct from 'published')
  execute function private.tg_event_shift_published();

create function private.tg_event_leave_approved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Personal: readable only by the person and those with rota.manage over them (Rota module).
  -- The leave type is left out (it can reveal sickness).
  perform private.emit_business_event(
    new.organisation_id, 'leave.approved', 'leave_request', new.id, null, null,
    coalesce(new.decided_at, now()),
    jsonb_build_object('starts_on', new.starts_on, 'ends_on', new.ends_on,
                       'days', new.ends_on - new.starts_on + 1, 'part_day', new.start_time is not null),
    'personal', new.membership_id);
  return null;
end;
$$;

create trigger leave_requests_event_insert after insert on public.leave_requests
  for each row when (new.status = 'approved') execute function private.tg_event_leave_approved();
create trigger leave_requests_event_approved after update of status on public.leave_requests
  for each row when (new.status = 'approved' and old.status is distinct from 'approved')
  execute function private.tg_event_leave_approved();

create function private.tg_event_shift_unpublished()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Everything comes from OLD: the event describes the published shift that was withdrawn.
  -- A shift removed because its business is being deleted needs no event (and could not have one).
  if tg_op = 'DELETE' and not exists (select 1 from public.organisations o where o.id = old.organisation_id) then
    return null;
  end if;
  perform private.emit_business_event(
    old.organisation_id, 'shift.unpublished', 'shift', old.id, old.location_id, old.department_id, now(),
    jsonb_build_object('starts_at', old.starts_at, 'ends_at', old.ends_at, 'deleted', tg_op = 'DELETE'),
    'operational', old.membership_id);
  return null;
end;
$$;

create trigger shifts_event_unpublished after update of status on public.shifts
  for each row when (old.status = 'published' and new.status is distinct from 'published')
  execute function private.tg_event_shift_unpublished();
create trigger shifts_event_deleted after delete on public.shifts
  for each row when (old.status = 'published') execute function private.tg_event_shift_unpublished();

create function private.tg_event_leave_cancelled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.emit_business_event(
    new.organisation_id, 'leave.cancelled', 'leave_request', new.id, null, null, now(),
    jsonb_build_object('starts_on', new.starts_on, 'ends_on', new.ends_on),
    'personal', new.membership_id);
  return null;
end;
$$;

create trigger leave_requests_event_cancelled after update of status on public.leave_requests
  for each row when (old.status = 'approved' and new.status is distinct from 'approved')
  execute function private.tg_event_leave_cancelled();

do $grants$
declare f text;
begin
  foreach f in array array[
    'private.tg_event_checklist_completed()', 'private.tg_event_temperature_out_of_range()',
    'private.tg_event_incident_reported()', 'private.tg_event_task_completed()',
    'private.tg_event_shift_published()', 'private.tg_event_leave_approved()',
    'private.tg_event_shift_unpublished()', 'private.tg_event_leave_cancelled()']
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $grants$;
