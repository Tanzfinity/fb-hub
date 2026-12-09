-- Taventra Hub · Role-based workspaces (stream U): the staff AI tools join the AI Core's tool list.
--
-- The assistant's registry now offers a staff-level person exactly the four staff tools
-- (my_shifts, my_tasks, my_requests, procedures_for_me; src/core/ai/tools/staff.ts) and offers
-- managers the operational tools plus these. An audited run may only record a tool this list
-- names, so the four are added here.
--
-- The list also records, for every tool, the permission key the code checks before the tool
-- runs and the lowest workspace level it is offered to (mirrored by the code's registry; a
-- Vitest test keeps them equal). ai_run_tool_call() now refuses to record an "ok" result for a
-- tool whose permission the caller does not hold, so the audit can never show a read the person
-- was not allowed; a refusal ("not_permitted") can always be recorded. The level is recorded for
-- reference only: it is derived in the app (src/core/ai/scope.ts) on top of the permission.
--
-- Unchanged: ai_run_begin() still needs assistant.copilot (opening the Copilot to people who
-- hold only assistant.ask is an owner decision; see docs/AI_CORE.md). No HR, pay or health data.

alter table private.ai_core_tools
  add column permission text references public.permissions (key),
  add column min_level text check (min_level is null or min_level in ('staff', 'department', 'management'));
create index ai_core_tools_permission_idx on private.ai_core_tools (permission);

insert into private.ai_core_tools (name, sensitivity, access, permission, min_level) values
  ('action_centre_items', 'personal', 'read', 'assistant.copilot', 'department'),
  ('checklists_today', 'operational', 'read', 'checklists.complete', 'staff'),
  ('food_safety_today', 'operational', 'read', 'reports.view', 'department'),
  ('maintenance_open_jobs', 'operational', 'read', 'maintenance.report', 'staff'),
  ('certificates_expiring', 'personal', 'read', 'staff.view', 'management'),
  ('labour_summary', 'operational', 'read', 'reports.view', 'management'),
  ('approvals_waiting', 'operational', 'read', 'assistant.copilot', 'department'),
  ('incidents_open', 'personal', 'read', 'incidents.report', 'staff'),
  ('my_shifts', 'personal', 'read', 'rota.view', 'staff'),
  ('my_tasks', 'personal', 'read', 'assistant.ask', 'staff'),
  ('my_requests', 'personal', 'read', 'assistant.ask', 'staff'),
  ('procedures_for_me', 'operational', 'read', 'assistant.ask', 'staff')
on conflict (name) do update
  set sensitivity = excluded.sensitivity, access = excluded.access,
      permission = excluded.permission, min_level = excluded.min_level;

-- Every real tool names its permission and level; only the unknown-tool placeholder has none.
alter table private.ai_core_tools
  add constraint ai_core_tools_permission_level check (
    (name = 'unknown_tool') = (permission is null and min_level is null));

create or replace function public.ai_run_tool_call(
  p_organisation_id uuid, p_run_id uuid, p_run_key text, p_seq integer, p_tool text,
  p_status text, p_reason text, p_input jsonb, p_sources jsonb, p_duration_ms integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.ai_core_tools;
  v_next integer;
begin
  if not (private.module_member(p_organisation_id, 'assistant')
          and private.has_permission(p_organisation_id, 'assistant.copilot'))
     or not exists (
       select 1 from public.ai_runs r
       where r.id = p_run_id and r.organisation_id = p_organisation_id
         and r.user_id = auth.uid() and r.status = 'running')
     or not private.ai_run_key_ok(p_run_id, p_run_key) then
    raise exception 'That assistant run cannot be updated.' using errcode = '42501';
  end if;
  select * into t from private.ai_core_tools where name = p_tool;
  if not found then
    raise exception 'Unknown assistant tool.' using errcode = 'P0001';
  end if;
  if t.name = 'unknown_tool' and p_status <> 'not_permitted' then
    raise exception 'An unknown tool can only be recorded as refused.' using errcode = 'P0001';
  end if;
  -- A result can only be recorded for a tool the person may use (the code checked the same key).
  if p_status = 'ok' and not private.has_permission(p_organisation_id, t.permission) then
    raise exception 'That assistant tool is not available to you.' using errcode = '42501';
  end if;
  select coalesce(max(c.seq), 0) + 1 into v_next from public.ai_tool_calls c where c.run_id = p_run_id;
  if p_seq is distinct from v_next then
    raise exception 'Tool calls must be recorded in order.' using errcode = 'P0001';
  end if;
  insert into public.ai_tool_calls (organisation_id, run_id, user_id, seq, tool, status, reason,
                                    sensitivity, access, input, sources, duration_ms)
  values (p_organisation_id, p_run_id, auth.uid(), p_seq, t.name, p_status, left(p_reason, 40),
          t.sensitivity, t.access,
          case when jsonb_typeof(p_input) = 'object' then p_input else '{}'::jsonb end,
          case when jsonb_typeof(p_sources) = 'array' then p_sources else '[]'::jsonb end,
          least(greatest(coalesce(p_duration_ms, 0), 0), 600000));
end;
$$;
revoke all on function public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer) from public, anon;
grant execute on function public.ai_run_tool_call(uuid, uuid, text, integer, text, text, text, jsonb, jsonb, integer) to authenticated;
