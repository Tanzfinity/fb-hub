-- Taventra Hub · Role-based workspaces (stream U review, 10/12/2026): an "ok" AI tool call is
-- recorded only when the caller could have run the tool.
--
-- 20261210400000 made ai_run_tool_call() refuse an "ok" result without the tool's permission.
-- The code also checks each tool's modules and minimum workspace level before it runs a tool
-- (src/core/ai/tools/policy.ts), so the audit now checks them too:
--   - private.ai_core_tools.modules: the modules the tool needs (mirrored by the code's registry;
--     a Vitest test keeps them equal); each must be switched on for the business.
--   - private.ai_caller_level(): the caller's level the way the code's deriveDepartmentScope()
--     works it out (src/core/ai/scope.ts; a Vitest test keeps the key lists equal). The code
--     takes the lower of that and workspace_context()'s level, so this is never stricter than the
--     code: a call the code allowed always passes here.
-- A refusal ("not_permitted") can always be recorded. No HR, pay or health data.

alter table private.ai_core_tools add column modules text[] not null default '{}';

update private.ai_core_tools t set modules = v.modules
from (values
  ('action_centre_items', array[]::text[]),
  ('checklists_today', array['daily_operations']),
  ('food_safety_today', array['reporting', 'food_safety']),
  ('maintenance_open_jobs', array['maintenance']),
  ('certificates_expiring', array['staff']),
  ('labour_summary', array['reporting', 'rota']),
  ('approvals_waiting', array[]::text[]),
  ('incidents_open', array['incidents']),
  ('my_shifts', array['rota']),
  ('my_tasks', array['tasks']),
  ('my_requests', array['rota']),
  ('procedures_for_me', array['sop_library'])
) as v (name, modules)
where t.name = v.name;

-- The caller's AI workspace level in a business (mirrors deriveDepartmentScope()):
--   management: reports.view, a management-grade manage key, and not limited to departments
--               (locations.access_all, or an assignment with no department);
--   department: reports.view, a manage or lead key, and assigned to a department or unscoped;
--   staff:      everyone else.
create function private.ai_caller_level(p_organisation_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with a as (
    select ea.department_id
    from public.employee_assignments ea
    join public.memberships m on m.id = ea.membership_id
    where m.organisation_id = p_organisation_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  ),
  f as (
    select
      private.has_permission(p_organisation_id, 'reports.view') as reports,
      exists (select 1 from unnest(array['org.manage', 'people.manage', 'staff.manage', 'rota.manage',
                                         'checklists.manage', 'food_safety.manage',
                                         'maintenance.manage', 'housekeeping.manage']) k
              where private.has_permission(p_organisation_id, k)) as manages,
      exists (select 1 from unnest(array['tasks.manage', 'incidents.manage', 'actions.manage',
                                         'actions.resolve', 'briefings.publish',
                                         'handovers.acknowledge']) k
              where private.has_permission(p_organisation_id, k)) as leads,
      private.has_permission(p_organisation_id, 'locations.access_all')
        or exists (select 1 from a where a.department_id is null) as unscoped,
      exists (select 1 from a where a.department_id is not null) as has_department
  )
  select case
    when reports and manages and unscoped then 'management'
    when reports and (manages or leads) and (has_department or unscoped) then 'department'
    else 'staff'
  end
  from f;
$$;
revoke all on function private.ai_caller_level(uuid) from public, anon, authenticated;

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
  v_levels constant text[] := array['staff', 'department', 'management'];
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
  -- A result can only be recorded for a tool the person could run: its permission, its modules
  -- and its minimum level (the code checked the same before running it).
  if p_status = 'ok' and (
       not private.has_permission(p_organisation_id, t.permission)
       or exists (select 1 from unnest(t.modules) m
                  where not private.module_member(p_organisation_id, m))
       or array_position(v_levels, private.ai_caller_level(p_organisation_id))
          < array_position(v_levels, t.min_level)) then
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
