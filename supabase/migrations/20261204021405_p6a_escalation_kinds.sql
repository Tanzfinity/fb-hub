-- Phase 6A follow-up: only day-to-day operational items rise in priority with age
-- and send escalation alerts. Leave, shift claims and swaps already become urgent
-- as their start date nears, and timesheets as they age, so raising them by age
-- as well made them urgent too early.
create or replace function private.action_operational_kinds()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['checklist_overdue', 'checklist_countersign', 'corrective_action', 'task_overdue',
               'handover_unacknowledged', 'incident_open', 'cleaning_missed', 'temperature_missing',
               'allergen_review', 'clock_in_missing', 'open_shift_soon'];
$$;
