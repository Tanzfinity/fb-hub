-- Taventra Hub · AI Core second review fix (N4): tools whose titles can name people are personal.
--
-- action_centre_items passes free-text titles of tasks, corrective actions, events (often a
-- client's name), maintenance and audit actions; incidents_open passes maintenance and stock
-- report titles. Both can name a person, so both are labelled personal in the tool list the
-- audit takes its sensitivity from. (The code masks people's names, health-type kinds and
-- security and other incident titles; see src/core/ai/tools/operational.ts.) The code's
-- registry is checked against this list by a Vitest test (src/core/ai/gate.test.ts).

update private.ai_core_tools set sensitivity = 'personal'
where name in ('action_centre_items', 'incidents_open');
