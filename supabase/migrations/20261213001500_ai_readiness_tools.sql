-- Taventra Hub · AI readiness sweep, task 3 (10/12/2026): the ten new read tools in the AI Core
-- catalogue, so ai_run_tool_call() records an "ok" call only when the caller could have run it
-- (permission, modules switched on, workspace level). Read-only, Level 1, department level and up.
-- Design: docs/superpowers/specs/2026-12-10-ai-readiness-sweep-design.md §5.1.
--   * Eight "needs attention" tools read the caller's Action Centre (assistant.copilot) and keep one
--     module's kinds. Personal where item titles are free text that can name a person.
--   * housekeeping_rooms: room counts per property from hk_board (never assignee or notes).
--   * hotel_figures: today's and tomorrow's PMS counts (no guest data).
-- Tests: supabase/tests/ai_readiness_test.sql (T1-T3); parity with the code's registry in
-- src/core/ai/eval/staff-wiring.test.ts and src/core/ai/gate.test.ts.

insert into private.ai_core_tools (name, sensitivity, access, permission, min_level) values
  ('allergens_attention', 'operational', 'read', 'assistant.copilot', 'department'),
  ('audits_attention', 'personal', 'read', 'assistant.copilot', 'department'),
  ('briefings_attention', 'personal', 'read', 'assistant.copilot', 'department'),
  ('events_attention', 'personal', 'read', 'assistant.copilot', 'department'),
  ('handovers_attention', 'personal', 'read', 'assistant.copilot', 'department'),
  ('stock_attention', 'operational', 'read', 'assistant.copilot', 'department'),
  ('sops_attention', 'operational', 'read', 'assistant.copilot', 'department'),
  ('time_attention', 'operational', 'read', 'assistant.copilot', 'department'),
  ('housekeeping_rooms', 'operational', 'read', 'housekeeping.view', 'department'),
  ('hotel_figures', 'operational', 'read', 'pms.view', 'department');

update private.ai_core_tools t set modules = v.modules
from (values
  ('allergens_attention', array['allergens']),
  ('audits_attention', array['audits']),
  ('briefings_attention', array['briefings']),
  ('events_attention', array['events']),
  ('handovers_attention', array['handovers']),
  ('stock_attention', array['stock']),
  ('sops_attention', array['sop_library']),
  ('time_attention', array['time_attendance']),
  ('housekeeping_rooms', array['housekeeping']),
  ('hotel_figures', array['pms'])
) as v(name, modules)
where t.name = v.name;
