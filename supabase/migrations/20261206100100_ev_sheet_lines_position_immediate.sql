-- Taventra Hub · Events: the line position constraint is checked per statement again (06/12/2026).
--
-- 20261205203000 made ev_sheet_lines_event_id_position_key deferrable INITIALLY DEFERRED, which
-- changed the default for every writer and left it immediate for the rest of the caller's
-- transaction once ev_save_sheet forced the check. It is now DEFERRABLE INITIALLY IMMEDIATE:
-- ev_save_sheet and ev_apply_template still defer it inside their own save (SET CONSTRAINTS ...
-- DEFERRED, then IMMEDIATE before they return, which is the default again). Postgres 17 can only
-- ALTER CONSTRAINT a foreign key, so it is dropped and added under the same name in one statement.

alter table public.ev_sheet_lines
  drop constraint ev_sheet_lines_event_id_position_key,
  add constraint ev_sheet_lines_event_id_position_key unique (event_id, position) deferrable initially immediate;
