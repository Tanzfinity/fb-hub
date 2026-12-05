-- Taventra Hub · Events: sheet line positions may swap within one save (05/12/2026).
--
-- ev_save_sheet now keeps line ids and updates lines in place, so two lines can swap places in
-- one statement. The unique (event_id, position) constraint becomes deferrable, initially
-- deferred, so it is checked once the save is complete (ev_save_sheet also forces the check
-- before it returns). The constraint name was looked up in pg_constraint:
-- ev_sheet_lines_event_id_position_key. Postgres 17 can only ALTER CONSTRAINT a foreign key,
-- so the constraint is dropped and added again under the same name in one statement. No
-- ON CONFLICT clause or foreign key uses it.

alter table public.ev_sheet_lines
  drop constraint ev_sheet_lines_event_id_position_key,
  add constraint ev_sheet_lines_event_id_position_key unique (event_id, position) deferrable initially deferred;
